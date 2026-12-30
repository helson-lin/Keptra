"""Authentication, API token management, media signing and extension download."""
from __future__ import annotations

import io
import zipfile
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from core.api.deps import bearer_token, client_ip, is_https
from core.auth import (
    COOKIE_NAME,
    TOKEN_TTL,
    auth as auth_manager,
    create_token,
    get_api_token,
    get_mcp_token,
    is_mcp_token_env_override,
    limiter,
    rotate_api_token,
    rotate_mcp_token,
    sign_media_token,
    verify_api_token,
    verify_token,
)
from core.config import BASE_DIR
from core.schemas import LoginRequest, MediaSignRequest

router = APIRouter(tags=["auth"])


@router.post("/api/auth/login")
def login(payload: LoginRequest, request: Request):
    username = payload.username.strip()
    password = payload.password
    ip = client_ip(request)

    ip_key = f"ip:{ip}"
    user_key = f"user:{username}" if username else ip_key
    wait = max(limiter.blocked_for(ip_key), limiter.blocked_for(user_key))
    if wait:
        return JSONResponse(
            {"detail": f"尝试次数过多，请 {wait} 秒后再试"},
            status_code=429,
            headers={"Retry-After": str(wait)},
        )

    if not auth_manager.verify(username, password):
        limiter.record_failure(ip_key)
        if username:
            limiter.record_failure(user_key)
        return JSONResponse({"detail": "用户名或密码错误"}, status_code=401)

    limiter.clear(ip_key)
    limiter.clear(user_key)
    resp = JSONResponse({"username": auth_manager.username})
    resp.set_cookie(
        COOKIE_NAME,
        create_token(username),
        max_age=TOKEN_TTL,
        httponly=True,
        samesite="lax",
        secure=is_https(request),
        path="/",
    )
    return resp


@router.post("/api/auth/logout")
def logout():
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE_NAME, path="/")
    return resp


@router.get("/api/auth/me")
def me(request: Request):
    username = verify_token(request.cookies.get(COOKIE_NAME))
    if username is None:
        if verify_api_token(bearer_token(request)):
            return {"authenticated": True, "username": "api"}
        return JSONResponse({"authenticated": False}, status_code=401)
    return {"authenticated": True, "username": username}


@router.get("/api/auth/token")
def view_api_token(request: Request):
    """View the API token (requires a logged-in browser session)."""
    if verify_token(request.cookies.get(COOKIE_NAME)) is None:
        return JSONResponse({"detail": "需要登录"}, status_code=401)
    return JSONResponse(
        {"token": get_api_token()},
        headers={"Cache-Control": "no-store"},
    )


@router.post("/api/auth/token/rotate")
def rotate_api_token_endpoint(request: Request):
    """Rotate the API token (requires a logged-in browser session)."""
    if verify_token(request.cookies.get(COOKIE_NAME)) is None:
        return JSONResponse({"detail": "需要登录"}, status_code=401)
    return JSONResponse(
        {"token": rotate_api_token()},
        headers={"Cache-Control": "no-store"},
    )


@router.get("/api/mcp/token")
def view_mcp_token(request: Request):
    """View the read-only MCP token (requires a logged-in browser session)."""
    if verify_token(request.cookies.get(COOKIE_NAME)) is None:
        return JSONResponse({"detail": "需要登录"}, status_code=401)
    return JSONResponse(
        {"token": get_mcp_token(), "env_override": is_mcp_token_env_override()},
        headers={"Cache-Control": "no-store"},
    )


@router.post("/api/mcp/token/rotate")
def rotate_mcp_token_endpoint(request: Request):
    """Rotate the read-only MCP token (requires a logged-in browser session)."""
    if verify_token(request.cookies.get(COOKIE_NAME)) is None:
        return JSONResponse({"detail": "需要登录"}, status_code=401)
    if is_mcp_token_env_override():
        return JSONResponse(
            {"detail": "MCP Token 由环境变量 KEPTRA_MCP_TOKEN 管理，无法在线轮换"},
            status_code=409,
            headers={"Cache-Control": "no-store"},
        )
    return JSONResponse(
        {"token": rotate_mcp_token(), "env_override": False},
        headers={"Cache-Control": "no-store"},
    )


@router.post("/api/media/sign")
def sign_media_urls(payload: MediaSignRequest):
    """Mint short-lived, path-scoped signatures for local /media/* assets."""
    signed: dict[str, str] = {}
    for raw in payload.paths[:200]:
        path = raw.strip()
        if not path:
            continue
        sig = sign_media_token(path, ttl=payload.ttl)
        norm = path if path.startswith("/media/") else f"/media/{path.lstrip('/')}"
        sep = "&" if "?" in norm else "?"
        signed[raw] = f"{norm}{sep}sig={quote(sig, safe='.')}"
    return JSONResponse(
        {"items": signed, "ttl": payload.ttl},
        headers={"Cache-Control": "no-store"},
    )


@router.get("/api/plugin/download")
def download_browser_plugin():
    """Download the unpacked Chrome/Edge extension as a zip archive."""
    plugin_dir = BASE_DIR / "extension"
    files = sorted(path for path in plugin_dir.rglob("*") if path.is_file())
    if not files:
        raise HTTPException(404, "插件包尚未生成")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in files:
            relative = path.relative_to(plugin_dir)
            archive.write(path, arcname=str(Path("keptra-extension") / relative))

    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": "attachment; filename=keptra-browser-extension.zip",
            "Cache-Control": "no-store",
        },
    )
