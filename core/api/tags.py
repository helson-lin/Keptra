"""Tag management endpoints."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException

from core import db, events
from core.api.deps import invalidate_public_cache
from core.schemas import TagCreateRequest, TagRenameRequest
from core.services import posts as posts_service

router = APIRouter(tags=["tags"])


@router.get("/api/tags")
def get_tags():
    rows = posts_service.list_tags_with_rules()
    untagged = db.query_one(
        "SELECT COUNT(*) c FROM posts WHERE deleted_at IS NULL AND id NOT IN (SELECT post_id FROM post_tags)"
    )["c"]
    return {"items": rows, "untagged": untagged}


@router.post("/api/tags")
def create_tag(payload: TagCreateRequest):
    name = payload.name.strip()
    if not name:
        raise HTTPException(400, "标签名不能为空")
    tag_id = db.ensure_tag(name, "manual", payload.color)
    invalidate_public_cache()
    events.bus.publish("tags", {"action": "created", "id": tag_id, "name": name})
    return {"id": tag_id, "name": name}


@router.delete("/api/tags/{tag_id}")
def remove_tag(tag_id: int):
    db.delete_tag(tag_id)
    invalidate_public_cache()
    events.bus.publish("tags", {"action": "deleted", "id": tag_id})
    return {"deleted": tag_id}


@router.post("/api/tags/rename")
def rename_tag(payload: TagRenameRequest):
    old = payload.old.strip()
    new = payload.new.strip()
    color = (payload.color or "").strip() or None
    if not old or not new:
        raise HTTPException(400, "需要 old 和 new")
    if color:
        cur = db.execute(
            "UPDATE tags SET name=?, color=? WHERE name=?", (new, color, old)
        )
    else:
        cur = db.execute("UPDATE tags SET name=? WHERE name=?", (new, old))
    if cur.rowcount == 0:
        raise HTTPException(404, "该标签尚未创建或属于归类规则预设，请在设置中修改")
    invalidate_public_cache()
    events.bus.publish("tags", {"action": "renamed", "old": old, "new": new})
    return {"renamed": [old, new], "color": color}
