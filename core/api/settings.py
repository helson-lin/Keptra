"""Runtime settings, auto-tag rules and system stats endpoints."""
from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import APIRouter, HTTPException

from core import config as core_config, db, tagger
from core.api.deps import invalidate_public_cache
from core.schemas import RulesUpdateRequest, SettingsUpdateRequest

router = APIRouter(tags=["settings"])


@router.get("/api/settings")
def get_settings():
    s = core_config.load_settings()
    s["llm_api_key"] = "***" if s.get("llm_api_key") else ""
    s["cookies_present"] = (
        core_config.COOKIES_PATH.exists() and core_config.COOKIES_PATH.stat().st_size > 0
    )
    return s


@router.post("/api/settings")
def post_settings(payload: SettingsUpdateRequest):
    data = payload.model_dump(exclude_unset=True)
    if data.get("llm_api_key") == "***":
        data.pop("llm_api_key")
    saved = core_config.save_settings(data)
    saved["cookies_present"] = (
        core_config.COOKIES_PATH.exists() and core_config.COOKIES_PATH.stat().st_size > 0
    )
    return saved


@router.get("/api/rules")
def get_rules():
    return tagger.load_rules()


@router.post("/api/rules")
def post_rules(payload: RulesUpdateRequest):
    raw = payload.model_dump(exclude_none=True)
    rules = payload.rules if payload.rules is not None else raw
    if "categories" not in rules:
        raise HTTPException(400, "规则必须包含 categories")
    tagger.save_rules(rules)
    invalidate_public_cache()
    return {"ok": True, "categories": len(rules["categories"])}


def build_stats(media_dir: Path | None = None) -> dict:
    summary = db.get_stats_summary()
    target = media_dir if media_dir is not None else core_config.MEDIA_DIR
    summary["disk_free"] = shutil.disk_usage(target).free
    return summary


@router.get("/api/stats")
def stats():
    return build_stats()
