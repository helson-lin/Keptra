"""Authenticated post CRUD, bulk operations, authors and export endpoints."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from core import db, events, jobs, vlm
from core.api.deps import invalidate_public_cache
from core.schemas import (
    BulkPostsRequest,
    PostPatchRequest,
    VisualAnalyzeBatchRequest,
)
from core.services import posts as posts_service

router = APIRouter(tags=["posts"])


@router.get("/api/posts")
def list_posts(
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
    return posts_service.query_posts(
        tag,
        q,
        kind,
        author,
        effective_sort,
        limit,
        offset,
        color=color_val,
        color_threshold=threshold_val,
        platform=platform_val,
        aspect=aspect_val,
    )


@router.post("/api/posts/retag-all")
def retag_all():
    ids = [r["id"] for r in db.query("SELECT id FROM posts")]
    for post_id in ids:
        jobs.apply_auto_tags(post_id)
    invalidate_public_cache()
    events.bus.publish("post", {"action": "retagged_all", "count": len(ids)})
    return {"retagged": len(ids)}


@router.get("/api/posts/palette-stats")
def palette_stats():
    return posts_service.palette_manager.stats_with_status()


@router.post("/api/posts/recompute-palettes")
def recompute_palettes(force: bool = False, background: bool = False):
    force_val = force if isinstance(force, bool) else False
    background_val = background if isinstance(background, bool) else False
    if background_val:
        return posts_service.palette_manager.start_background(
            force=force_val,
            on_change=invalidate_public_cache,
        )
    summary = posts_service.backfill_swatches(
        force=force_val,
        on_change=invalidate_public_cache,
    )
    return summary


@router.post("/api/posts/analyze-visual-batch")
def analyze_visual_batch(payload: VisualAnalyzeBatchRequest | None = None):
    req = payload if payload is not None else VisualAnalyzeBatchRequest()
    try:
        return vlm.manager.start_batch(
            limit=req.limit,
            force=req.force,
            only_sparse_text=req.only_sparse_text,
            on_change=invalidate_public_cache,
        )
    except vlm.VlmConfigError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/api/posts/analyze-visual-batch/status")
def analyze_visual_batch_status():
    return vlm.manager.status()


@router.post("/api/posts/analyze-visual-batch/stop")
def analyze_visual_batch_stop():
    return vlm.manager.stop_batch()


@router.post("/api/posts/bulk")
def bulk(payload: BulkPostsRequest):
    ids = [str(i) for i in payload.ids if str(i).strip()]
    action = payload.action
    tags = [str(t).strip() for t in payload.tags if str(t).strip()]
    if not ids:
        raise HTTPException(400, "未选择任何推文")
    if action == "add_tags" and tags:
        for post_id in ids:
            existing = db.post_tag_names(post_id)
            merged = list(dict.fromkeys([*existing, *tags]))
            db.set_post_tags(post_id, [(n, 1.0) for n in merged], source="manual")
    elif action == "delete":
        for post_id in ids:
            posts_service.delete_post(post_id, on_change=invalidate_public_cache)
    elif action == "retag":
        for post_id in ids:
            jobs.apply_auto_tags(post_id)
    else:
        raise HTTPException(400, f"未知操作: {action}")
    invalidate_public_cache()
    events.bus.publish("post", {"action": f"bulk_{action}", "count": len(ids)})
    return {"ok": True, "affected": len(ids)}


@router.get("/api/posts/{post_id}")
def get_post(post_id: str):
    row = db.get_post(post_id)
    if not row:
        raise HTTPException(404, "推文不存在")
    return posts_service.post_payload(row)


@router.patch("/api/posts/{post_id}")
def update_post(post_id: str, payload: PostPatchRequest):
    row = db.get_post(post_id)
    if not row:
        raise HTTPException(404, "推文不存在")
    fields = payload.model_fields_set
    if "note" in fields:
        db.execute("UPDATE posts SET note=? WHERE id=?", (payload.note, post_id))
    if "tags" in fields and payload.tags is not None:
        names = [str(t).strip() for t in payload.tags if str(t).strip()]
        db.set_post_tags(
            post_id, [(n, 1.0) for n in names], source="manual", replace_all=True
        )
        invalidate_public_cache()
    events.bus.publish("post", {"action": "updated", "post_id": post_id})
    return posts_service.post_payload(db.get_post(post_id))


@router.post("/api/posts/{post_id}/retag")
def retag_post(post_id: str):
    if not db.get_post(post_id):
        raise HTTPException(404, "推文不存在")
    tags = jobs.apply_auto_tags(post_id)
    invalidate_public_cache()
    events.bus.publish("post", {"action": "updated", "post_id": post_id})
    return {"tags": tags}


@router.post("/api/posts/{post_id}/analyze-visual")
def analyze_visual_post(post_id: str):
    try:
        vlm.analyze_post_visual(post_id, on_change=invalidate_public_cache)
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc
    except vlm.VlmConfigError as exc:
        raise HTTPException(400, str(exc)) from exc
    except vlm.VlmError as exc:
        raise HTTPException(502, f"VLM 视觉分析失败: {exc}") from exc
    return posts_service.post_payload(db.get_post(post_id))


@router.delete("/api/posts/{post_id}")
def delete_post(post_id: str, delete_files: bool = True):
    return posts_service.delete_post(
        post_id,
        delete_files=delete_files,
        on_change=invalidate_public_cache,
    )


@router.get("/api/posts/{post_id}/download")
def download_post(post_id: str):
    return posts_service.download_post(post_id)


@router.get("/api/authors")
def authors(limit: int = Query(40, ge=1, le=200)):
    return {"items": db.list_authors(limit)}
