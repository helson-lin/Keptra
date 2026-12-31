"""Keptra - FastAPI application factory and entrypoint."""
from __future__ import annotations

from contextlib import asynccontextmanager
import shutil
import threading

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from core import config as core_config, db, jobs, tunnel, vlm
from core.api import (
    auth as auth_router,
    canvas as canvas_router,
    events as events_router,
    jobs as jobs_router,
    mcp as mcp_router,
    posts as posts_router,
    public as public_router,
    settings as settings_router,
    tags as tags_router,
    tunnel as tunnel_router,
)
from core.api.deps import (
    PUBLIC_CACHE,
    PUBLIC_LIMITER,
    bearer_token,
    client_ip,
    invalidate_public_cache,
    public_rate_limit,
)
from core.auth import (
    COOKIE_NAME,
    auth as auth_manager,
    get_api_token,
    take_generated_api_token,
    verify_api_token,
    verify_media_token,
    verify_token,
)
from core.config import MEDIA_DIR, STATIC_DIR, load_settings
from core.services import posts as posts_service


def _init_runtime() -> None:
    """Initialize SQLite schema and bootstrap credentials on first launch."""
    db.init_db()

    auth_manager.configure()
    if auth_manager.generated_password:
        print(
            "[keptra] 首次启动，已生成登录凭据：\n"
            f"        用户名: {auth_manager.username}\n"
            f"        密码:   {auth_manager.generated_password}\n"
            "        (已保存到 config/auth.json，可用 KEPTRA_USERNAME / "
            "KEPTRA_PASSWORD 环境变量覆盖)",
            flush=True,
        )

    # Long-lived API token for automation (Chrome extension, scripts). CORS is
    # enabled below so the extension can POST cross-origin with the Bearer token.
    get_api_token()
    if take_generated_api_token():
        print(
            "[keptra] 已生成 API Token（用于插件/脚本调用，Bearer 认证）：\n"
            f"        {get_api_token()}\n"
            "        (已保存到 config/api_token.json，可用 KEPTRA_API_TOKEN "
            "环境变量覆盖；可用 /api/auth/token 查看或轮换)",
            flush=True,
        )


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    # Re-run anything that was mid-flight when the process stopped,
    # preserving each job's auto_tag preference.
    if db.requeue_stale_jobs():
        for job in db.list_queued_jobs():
            raw_auto_tag = job["auto_tag"]
            auto_tag = None if raw_auto_tag is None else bool(raw_auto_tag)
            jobs.runner.enqueue_existing(job["id"], job["url"], auto_tag=auto_tag)
    tunnel.manager.auto_start_if_enabled()
    backfill_stop = threading.Event()
    backfill_thread = threading.Thread(
        target=posts_service.backfill_swatches,
        kwargs={"stop_event": backfill_stop, "on_change": invalidate_public_cache},
        name="keptra-palette-backfill",
        daemon=True,
    )
    backfill_thread.start()
    try:
        yield
    finally:
        backfill_stop.set()
        vlm.manager.stop_batch()
        tunnel.manager.stop()


def create_app(*, init_runtime: bool = True, mount_static: bool = True) -> FastAPI:
    """Create and wire the FastAPI application instance."""
    if init_runtime:
        _init_runtime()

    application = FastAPI(
        title="Keptra",
        version="1.0.0",
        # Docs expose the full API schema (internal endpoints, settings, rules) on
        # the public internet, so disable them in production.
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=_lifespan,
    )

    jobs.runner.on_post_ready = invalidate_public_cache
    vlm.manager.on_change = invalidate_public_cache

    # The web app is same-origin (cookie auth). The Chrome extension calls from
    # x.com and uses a Bearer token (no credentials), so a wildcard origin is safe.
    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["MCP-Protocol-Version"],
    )

    @application.middleware("http")
    async def auth_middleware(request: Request, call_next):
        path = request.url.path
        # CORS preflight (OPTIONS) carries no credentials and must be answered by
        # CORSMiddleware, not rejected here — otherwise browser extensions can't
        # even attempt the cross-origin POST that carries the Bearer token.
        if request.method == "OPTIONS":
            return await call_next(request)
        if path in ("/api/auth/login", "/api/auth/logout", "/api/auth/me"):
            return await call_next(request)
        # Public read-only surface: anonymous visitors may browse ready posts and
        # view media files (GET/HEAD only) unless `public_require_auth` is enabled.
        if (path.startswith("/public/") or path.startswith("/media/")) and request.method in ("GET", "HEAD"):
            require_auth = bool(load_settings().get("public_require_auth"))
            if require_auth:
                authed = verify_token(request.cookies.get(COOKIE_NAME)) is not None
                if not authed:
                    authed = verify_api_token(bearer_token(request))
                if not authed and path.startswith("/media/"):
                    authed = verify_media_token(request.query_params.get("sig"), path)
                if not authed:
                    authed = verify_api_token(request.query_params.get("token"))
                if not authed:
                    return JSONResponse(
                        {"detail": "已开启公网访问鉴权，请登录后查看或携带 API Token"},
                        status_code=401,
                    )
            bucket, limit, window = public_rate_limit(path)
            allowed, retry = PUBLIC_LIMITER.allow(
                f"{bucket}:{client_ip(request)}", limit, window
            )
            if not allowed:
                return JSONResponse(
                    {"detail": "请求过于频繁，请稍后再试"},
                    status_code=429,
                    headers={"Retry-After": str(retry)},
                )
            response = await call_next(request)
            if require_auth:
                response.headers["Cache-Control"] = "private, no-store"
            elif path.startswith("/media/"):
                response.headers["Cache-Control"] = "public, max-age=86400"
            elif path.endswith("/download"):
                response.headers["Cache-Control"] = "no-store"
            else:
                response.headers["Cache-Control"] = "public, max-age=15"
            return response
        if path.startswith("/api/"):
            authed = verify_token(request.cookies.get(COOKIE_NAME)) is not None
            if not authed:
                authed = verify_api_token(bearer_token(request))
            if not authed:
                return JSONResponse({"detail": "未登录或会话已过期"}, status_code=401)
        return await call_next(request)

    if mount_static:
        application.mount(
            "/static",
            StaticFiles(directory=str(core_config.STATIC_DIR), check_dir=False),
            name="static",
        )
        application.mount(
            "/media",
            StaticFiles(directory=str(core_config.MEDIA_DIR), check_dir=False),
            name="media",
        )

    @application.get("/")
    def public_index():
        return FileResponse(str(core_config.STATIC_DIR / "public.html"))

    @application.get("/admin")
    def admin_index():
        return FileResponse(str(core_config.STATIC_DIR / "index.html"))

    @application.get("/healthz")
    def healthz():
        # Liveness probe only — do not leak internal metrics (e.g. post count).
        return {"ok": True}

    for router in (
        auth_router.router,
        canvas_router.router,
        jobs_router.router,
        mcp_router.router,
        posts_router.router,
        public_router.router,
        tags_router.router,
        settings_router.router,
        tunnel_router.router,
        events_router.router,
    ):
        application.include_router(router)

    @application.exception_handler(404)
    async def not_found(request, exc):
        path = request.url.path
        if path.startswith(("/api/", "/public/", "/media/")) or path == "/mcp" or path.startswith("/mcp/"):
            return JSONResponse({"detail": getattr(exc, "detail", "not found")}, 404)
        public_html = core_config.STATIC_DIR / "public.html"
        if not public_html.is_file():
            return JSONResponse({"detail": getattr(exc, "detail", "not found")}, 404)
        return FileResponse(str(public_html))

    return application


# ---------------------------------------------------------------- compatibility helpers

media_url = posts_service.media_url
post_payload = posts_service.post_payload
_query_posts = posts_service.query_posts
public_list_posts = public_router.public_list_posts
retag_post = posts_router.retag_post


def create_tag(payload):
    if isinstance(payload, dict):
        from core.schemas import TagCreateRequest
        payload = TagCreateRequest(**payload)
    return tags_router.create_tag(payload)


def _download_post(post_id: str, require_ready: bool = False):
    return posts_service.download_post(
        post_id, require_ready=require_ready, media_dir=MEDIA_DIR
    )


def delete_post(post_id: str, delete_files: bool = True):
    return posts_service.delete_post(
        post_id,
        delete_files=delete_files,
        media_dir=MEDIA_DIR,
        rmtree_fn=shutil.rmtree,
        on_change=invalidate_public_cache,
    )


def stats():
    return settings_router.build_stats(media_dir=MEDIA_DIR)


app = create_app()
