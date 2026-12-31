"""Authenticated post CRUD, bulk operations, authors and export endpoints."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

from fastapi import APIRouter, HTTPException, Query

from core import db, events, jobs, vlm
from core.api.deps import invalidate_public_cache
from core.schemas import (
    BulkPostsRequest,
    MediaAnnotationCreateRequest,
    MediaAnnotationPatchRequest,
    PostPatchRequest,
    VisualAnalyzeBatchRequest,
    normalize_annotation_box,
)
from core.services import posts as posts_service

router = APIRouter(tags=["posts"])


def _since_to_added_after(since: str | None) -> str | None:
    if since == "today":
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if since == "7d":
        return (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%S")
    return None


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
    deleted: str = Query("exclude", pattern="^(exclude|only)$"),
    since: str | None = Query(None, pattern="^(today|7d)$"),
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
    deleted_val = deleted if isinstance(deleted, str) else "exclude"
    since_val = since if isinstance(since, str) else None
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
        deleted=deleted_val,
        added_after=_since_to_added_after(since_val),
    )


@router.post("/api/posts/retag-all")
def retag_all():
    ids = [r["id"] for r in db.query("SELECT id FROM posts WHERE deleted_at IS NULL")]
    for post_id in ids:
        jobs.apply_auto_tags(post_id)
    invalidate_public_cache()
    events.bus.publish("post", {"action": "retagged_all", "count": len(ids)})
    return {"retagged": len(ids)}


@router.post("/api/posts/trash/empty")
def empty_trash():
    return posts_service.empty_trash(on_change=invalidate_public_cache)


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
            if payload.permanent:
                posts_service.delete_post(post_id, on_change=invalidate_public_cache)
            else:
                posts_service.soft_delete_post(post_id, on_change=invalidate_public_cache)
    elif action == "restore":
        for post_id in ids:
            posts_service.restore_post(post_id, on_change=invalidate_public_cache)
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
def delete_post(post_id: str, permanent: bool = False, delete_files: bool = True):
    permanent_val = permanent if isinstance(permanent, bool) else False
    if permanent_val:
        return posts_service.delete_post(
            post_id,
            delete_files=delete_files,
            on_change=invalidate_public_cache,
        )
    return posts_service.soft_delete_post(
        post_id,
        on_change=invalidate_public_cache,
    )


@router.post("/api/posts/{post_id}/restore")
def restore_post(post_id: str):
    return posts_service.restore_post(post_id, on_change=invalidate_public_cache)


@router.get("/api/posts/{post_id}/annotations")
def list_annotations(post_id: str):
    if not db.get_post(post_id):
        raise HTTPException(404, "推文不存在")
    return {"annotations": db.list_media_annotations(post_id)}


@router.post("/api/posts/{post_id}/annotations", status_code=201)
def create_annotation(post_id: str, payload: MediaAnnotationCreateRequest):
    if not db.get_post(post_id):
        raise HTTPException(404, "推文不存在")
    ts = db.now()
    ann = db.create_media_annotation(
        {
            "id": f"ann_{uuid.uuid4().hex[:12]}",
            "post_id": post_id,
            "media_position": payload.media_position,
            "shape": payload.shape,
            "x": payload.x,
            "y": payload.y,
            "w": payload.w,
            "h": payload.h,
            "text": payload.text,
            "color": payload.color or "#ffffff",
            "created_at": ts,
            "updated_at": ts,
        }
    )
    events.bus.publish("annotation", {"action": "created", "post_id": post_id, "id": ann["id"]})
    return ann


@router.patch("/api/posts/{post_id}/annotations/{ann_id}")
def update_annotation(post_id: str, ann_id: str, payload: MediaAnnotationPatchRequest):
    if not db.get_post(post_id):
        raise HTTPException(404, "推文不存在")
    existing = db.get_media_annotation(post_id, ann_id)
    if not existing:
        raise HTTPException(404, "标注不存在")
    fields = payload.model_dump(exclude_unset=True)
    x = fields["x"] if "x" in fields and fields["x"] is not None else float(existing["x"])
    y = fields["y"] if "y" in fields and fields["y"] is not None else float(existing["y"])
    w = fields["w"] if "w" in fields and fields["w"] is not None else float(existing["w"])
    h = fields["h"] if "h" in fields and fields["h"] is not None else float(existing["h"])
    try:
        cx, cy, cw, ch = normalize_annotation_box(x, y, w, h)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    updates: dict = {}
    if any(k in fields for k in ("x", "y", "w", "h")):
        updates.update({"x": cx, "y": cy, "w": cw, "h": ch})
    for key in ("media_position", "shape", "text", "color"):
        if key in fields and fields[key] is not None:
            updates[key] = fields[key]
    updated = db.update_media_annotation(post_id, ann_id, updates)
    if updated is None:
        raise HTTPException(404, "标注不存在")
    events.bus.publish("annotation", {"action": "updated", "post_id": post_id, "id": ann_id})
    return updated


@router.delete("/api/posts/{post_id}/annotations/{ann_id}")
def delete_annotation(post_id: str, ann_id: str):
    if not db.get_post(post_id):
        raise HTTPException(404, "推文不存在")
    if not db.delete_media_annotation(post_id, ann_id):
        raise HTTPException(404, "标注不存在")
    events.bus.publish("annotation", {"action": "deleted", "post_id": post_id, "id": ann_id})
    return {"deleted": True, "id": ann_id}


@router.get("/api/posts/{post_id}/download")
def download_post(post_id: str):
    return posts_service.download_post(post_id)


@router.get("/api/authors")
def authors(limit: int = Query(40, ge=1, le=200)):
    return {"items": db.list_authors(limit)}
