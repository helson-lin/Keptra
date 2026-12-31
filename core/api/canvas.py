"""Authenticated infinite canvas layout and free-form note endpoints."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Query

from core import db, events
from core.schemas import (
    CanvasNodesUpsertRequest,
    CanvasNoteCreateRequest,
    CanvasNotePatchRequest,
)

router = APIRouter(tags=["canvas"])


@router.get("/api/canvas")
def get_canvas(board_key: str = Query("all", min_length=1, max_length=128)):
    key = board_key if isinstance(board_key, str) else "all"
    return {
        "board_key": key,
        "nodes": db.list_canvas_nodes(key),
        "notes": db.list_canvas_notes(key),
    }


@router.put("/api/canvas/nodes")
def upsert_canvas_nodes(payload: CanvasNodesUpsertRequest):
    updated = db.upsert_canvas_nodes(
        payload.board_key,
        [node.model_dump() for node in payload.nodes],
    )
    events.bus.publish(
        "canvas",
        {"action": "nodes_updated", "board_key": payload.board_key, "count": updated},
    )
    return {"updated": updated}


@router.post("/api/canvas/notes", status_code=201)
def create_canvas_note(payload: CanvasNoteCreateRequest):
    ts = db.now()
    note = db.create_canvas_note(
        {
            "id": f"note_{uuid.uuid4().hex[:12]}",
            "board_key": payload.board_key,
            "x": payload.x,
            "y": payload.y,
            "text": payload.text,
            "color": payload.color or "#ffffff",
            "created_at": ts,
            "updated_at": ts,
        }
    )
    events.bus.publish(
        "canvas",
        {"action": "note_created", "board_key": note["board_key"], "id": note["id"]},
    )
    return note


@router.patch("/api/canvas/notes/{note_id}")
def update_canvas_note(note_id: str, payload: CanvasNotePatchRequest):
    existing = db.get_canvas_note(note_id)
    if not existing:
        raise HTTPException(404, "便签不存在")
    fields = payload.model_dump(exclude_unset=True)
    updates = {k: v for k, v in fields.items() if v is not None}
    updated = db.update_canvas_note(note_id, updates)
    if updated is None:
        raise HTTPException(404, "便签不存在")
    events.bus.publish("canvas", {"action": "note_updated", "id": note_id})
    return updated


@router.delete("/api/canvas/notes/{note_id}")
def delete_canvas_note(note_id: str):
    if not db.delete_canvas_note(note_id):
        raise HTTPException(404, "便签不存在")
    events.bus.publish("canvas", {"action": "note_deleted", "id": note_id})
    return {"deleted": True, "id": note_id}
