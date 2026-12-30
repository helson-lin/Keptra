"""Public read-only gallery endpoints backed by short TTL caching."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from core import db
from core.api.deps import PUBLIC_CACHE, invalidate_public_cache
from core.services import posts as posts_service

router = APIRouter(tags=["public"])


@router.get("/public/posts")
def public_list_posts(
    tag: str | None = None,
    q: str | None = None,
    kind: str | None = None,
    author: str | None = None,
    platform: str | None = Query(None, pattern="^(x|threads|xiaohongshu)$"),
    aspect: str | None = Query(None, pattern="^(landscape|portrait|square|tall)$"),
    color: str | None = Query(None, pattern="^#?[0-9A-Fa-f]{6}$"),
    color_threshold: float = Query(95.0, ge=20.0, le=260.0),
    sort: str | None = Query(None, pattern="^(new|old|added|size|duration|color)$"),
    limit: int = Query(60, ge=1, le=300),
    offset: int = Query(0, ge=0),
):
    platform_val = platform if isinstance(platform, str) else None
    aspect_val = aspect if isinstance(aspect, str) else None
    color_val = color if isinstance(color, str) else None
    threshold_val = (
        float(color_threshold) if isinstance(color_threshold, (int, float)) else 95.0
    )
    sort_val = sort if isinstance(sort, str) else None
    effective_sort = sort_val if sort_val is not None else ("color" if color_val else "new")
    key = f"list:{tag}:{q}:{kind}:{author}:{effective_sort}:{limit}:{offset}"
    if color_val is not None:
        key += f":c={color_val}:{threshold_val}"
    if platform_val is not None:
        key += f":p={platform_val}"
    if aspect_val is not None:
        key += f":a={aspect_val}"
    cached = PUBLIC_CACHE.get(key)
    if cached is not None:
        return cached
    result = posts_service.query_posts(
        tag,
        q,
        kind,
        author,
        effective_sort,
        limit,
        offset,
        only_ready=True,
        color=color_val,
        color_threshold=threshold_val,
        platform=platform_val,
        aspect=aspect_val,
    )
    PUBLIC_CACHE.set(key, result, 15.0)
    return result


@router.get("/public/posts/{post_id}")
def public_get_post(post_id: str):
    key = f"post:{post_id}"
    cached = PUBLIC_CACHE.get(key)
    if cached is not None:
        return cached
    row = db.get_post(post_id)
    if not row or row["status"] != "ready":
        raise HTTPException(404, "推文不存在")
    payload = posts_service.post_payload(row)
    payload.pop("note", None)
    payload.pop("visual_caption", None)
    payload.pop("vlm_analyzed_at", None)
    PUBLIC_CACHE.set(key, payload, 60.0)
    return payload


@router.get("/public/posts/{post_id}/download")
def public_download_post(post_id: str):
    return posts_service.download_post(post_id, require_ready=True)


@router.get("/public/media/{media_id}/swatches")
def public_media_swatches(media_id: int):
    swatches = posts_service.ensure_media_swatches(
        media_id,
        require_ready=True,
        on_change=invalidate_public_cache,
    )
    return {"id": media_id, "swatches": swatches}


@router.get("/public/tags")
def public_tags():
    cached = PUBLIC_CACHE.get("tags")
    if cached is not None:
        return cached
    result = {"items": posts_service.list_tags_with_rules()}
    PUBLIC_CACHE.set("tags", result, 60.0)
    return result
