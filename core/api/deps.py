"""Shared HTTP helpers, rate limiting and public cache instances."""
from __future__ import annotations

from fastapi import Request

from core.ratelimit import SlidingWindowLimiter, TTLCache

# Anonymous public surface protection: per-IP sliding-window rate limits
# (keyed on the Cloudflare client IP) and a short TTL cache for the read-only
# JSON endpoints, so scrapers can't hammer the feed or re-query the DB non-stop.
PUBLIC_LIMITER = SlidingWindowLimiter()
PUBLIC_CACHE = TTLCache()


def invalidate_public_cache() -> None:
    PUBLIC_CACHE.clear()


def public_rate_limit(path: str) -> tuple[str, int, float]:
    """Return ``(bucket, request_limit, window_seconds)`` for an anonymous request."""
    if path.endswith("/download"):
        return "download", 10, 60.0   # zip packaging is the most expensive path
    if path.startswith("/media/"):
        return "media", 600, 60.0     # media files: one page can load many images
    return "public", 120, 60.0        # public JSON list/detail/tags


def client_ip(request: Request | None) -> str:
    if request is None:
        return "unknown"
    # Cloudflare sets CF-Connecting-IP to the true client; the client cannot
    # spoof it (Cloudflare overwrites the header before proxying).
    cf = request.headers.get("cf-connecting-ip")
    if cf:
        return cf.strip()
    peer = request.client.host if request.client else ""
    # Only trust X-Forwarded-For when the direct peer is a trusted local proxy
    # (e.g. cloudflared/uvicorn on the same host). A direct internet client can
    # forge X-Forwarded-For, so ignore it in that case.
    if peer in ("127.0.0.1", "::1", "localhost"):
        xff = request.headers.get("x-forwarded-for")
        if xff:
            return xff.split(",")[0].strip()
    return peer or "unknown"


def is_https(request: Request | None) -> bool:
    """True when the request arrived over TLS (directly or via a TLS proxy)."""
    if request is None:
        return False
    if request.url.scheme == "https":
        return True
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return proto == "https"


def bearer_token(request: Request) -> str | None:
    header = request.headers.get("authorization") or ""
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return None
