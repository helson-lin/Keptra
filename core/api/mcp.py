"""FastAPI Streamable HTTP endpoint for Keptra's read-only MCP server (/mcp)."""
from __future__ import annotations

import asyncio
import json
from urllib.parse import urlsplit

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response

from core import config as core_config, mcp as mcp_engine
from core.api.deps import bearer_token, client_ip
from core.auth import verify_api_token, verify_mcp_token
from core.ratelimit import SlidingWindowLimiter

router = APIRouter(tags=["mcp"])

MCP_LIMITER = SlidingWindowLimiter()
MCP_RPC_LIMIT = 60
MCP_RPC_WINDOW = 60.0
MCP_MEDIA_LIMIT = 20
MCP_MEDIA_WINDOW = 60.0
MAX_MCP_BODY_BYTES = 1 * 1024 * 1024  # 1 MiB

_LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


def _host_without_port(host_header: str) -> str:
    raw = (host_header or "").strip().lower()
    if not raw:
        return ""
    try:
        parsed = urlsplit(f"//{raw}")
        return (parsed.hostname or "").lower()
    except Exception:
        return raw.split(":")[0]


def _is_origin_allowed(request: Request) -> bool:
    origin = (request.headers.get("origin") or "").strip()
    if not origin:
        return True
    try:
        origin_host = (urlsplit(origin).hostname or "").lower()
    except Exception:
        return False
    if not origin_host:
        return False
    req_host = _host_without_port(request.headers.get("host") or "")
    if req_host and origin_host == req_host:
        return True
    if origin_host in _LOOPBACK_HOSTS and (not req_host or req_host in _LOOPBACK_HOSTS):
        return True
    return False


def _accepts_json(request: Request) -> bool:
    accept = (request.headers.get("accept") or "").strip().lower()
    if not accept:
        return True
    return "application/json" in accept or "*/*" in accept or "application/*" in accept


def _is_authorized(request: Request) -> bool:
    # Strictly Bearer-only (reject browser session cookies to eliminate CSRF).
    token = bearer_token(request)
    if not token:
        return False
    return verify_mcp_token(token) or verify_api_token(token)


def _disabled_response() -> JSONResponse:
    return JSONResponse({"detail": "not found"}, status_code=404)


def _rate_limited_response(req_id, retry: int) -> JSONResponse:
    return JSONResponse(
        mcp_engine.jsonrpc_error(req_id, -32029, "Too many MCP requests; please slow down"),
        status_code=429,
        headers={
            "Retry-After": str(retry),
            "Cache-Control": "no-store",
        },
    )


async def _read_bounded_body(request: Request) -> bytes | None:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_MCP_BODY_BYTES:
                return None
        except ValueError:
            pass
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > MAX_MCP_BODY_BYTES:
            return None
        chunks.append(chunk)
    return b"".join(chunks)


@router.get("/mcp")
def mcp_get(request: Request):
    if not core_config.is_mcp_enabled():
        return _disabled_response()
    if not _is_origin_allowed(request):
        return JSONResponse({"detail": "禁止跨站 Origin 访问 MCP"}, status_code=403)
    if not _is_authorized(request):
        return JSONResponse({"detail": "需要只读 MCP Token（Bearer 认证）"}, status_code=401)
    return JSONResponse(
        {"detail": "Stateless Streamable HTTP MCP server: use POST /mcp"},
        status_code=405,
        headers={"Allow": "POST, DELETE", "Cache-Control": "no-store"},
    )


@router.delete("/mcp")
def mcp_delete(request: Request):
    if not core_config.is_mcp_enabled():
        return _disabled_response()
    if not _is_origin_allowed(request):
        return JSONResponse({"detail": "禁止跨站 Origin 访问 MCP"}, status_code=403)
    if not _is_authorized(request):
        return JSONResponse({"detail": "需要只读 MCP Token（Bearer 认证）"}, status_code=401)
    return JSONResponse({"ok": True}, status_code=200, headers={"Cache-Control": "no-store"})


@router.post("/mcp")
async def mcp_post(request: Request):
    if not core_config.is_mcp_enabled():
        return _disabled_response()

    if not _is_origin_allowed(request):
        return JSONResponse({"detail": "禁止跨站 Origin 访问 MCP"}, status_code=403)

    if not _accepts_json(request):
        return JSONResponse(
            {"detail": "Client must accept application/json"},
            status_code=406,
            headers={"Cache-Control": "no-store"},
        )

    ip = client_ip(request)
    allowed, retry = MCP_LIMITER.allow(f"mcp_rpc:{ip}", MCP_RPC_LIMIT, MCP_RPC_WINDOW)
    if not allowed:
        return _rate_limited_response(None, retry)

    if not _is_authorized(request):
        return JSONResponse(
            {"detail": "需要只读 MCP Token（Authorization: Bearer <token>）"},
            status_code=401,
            headers={"Cache-Control": "no-store"},
        )

    raw_body = await _read_bounded_body(request)
    if raw_body is None:
        return JSONResponse(
            mcp_engine.jsonrpc_error(None, -32600, "Request body exceeds 1 MiB limit"),
            status_code=413,
            headers={"Cache-Control": "no-store"},
        )

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        return JSONResponse(
            mcp_engine.jsonrpc_error(None, -32700, "Parse error: invalid JSON"),
            status_code=400,
            headers={"Cache-Control": "no-store"},
        )

    # Secondary media-render rate limit bucket after auth & basic structure check.
    if (
        isinstance(payload, dict)
        and payload.get("method") == "tools/call"
        and isinstance(payload.get("params"), dict)
        and payload["params"].get("name") == "get_post_images"
    ):
        tool_args = payload["params"].get("arguments")
        has_valid_target = isinstance(tool_args, dict) and (
            (isinstance(tool_args.get("post_ids"), list) and len(tool_args["post_ids"]) > 0)
            or (isinstance(tool_args.get("media_ids"), list) and len(tool_args["media_ids"]) > 0)
        )
        if has_valid_target:
            m_allowed, m_retry = MCP_LIMITER.allow(
                f"mcp_media:{ip}", MCP_MEDIA_LIMIT, MCP_MEDIA_WINDOW
            )
            if not m_allowed:
                return _rate_limited_response(payload.get("id"), m_retry)

    status_code, body, negotiated = await asyncio.to_thread(
        mcp_engine.handle_rpc_message, payload
    )

    req_proto = (request.headers.get("mcp-protocol-version") or "").strip()
    header_proto = (
        negotiated
        if isinstance(payload, dict) and payload.get("method") == "initialize"
        else mcp_engine.negotiate_protocol_version(req_proto or None)
    )
    headers = {
        "Cache-Control": "no-store",
        "MCP-Protocol-Version": header_proto,
    }
    if body is None:
        return Response(status_code=status_code, headers=headers)
    return JSONResponse(body, status_code=status_code, headers=headers)
