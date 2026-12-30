"""Runtime settings, auto-tag rules and system stats endpoints."""
from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import APIRouter, HTTPException

from core import config as core_config, db, tagger, vlm
from core.api.deps import invalidate_public_cache
from core.schemas import LlmTestRequest, RulesUpdateRequest, SettingsUpdateRequest

router = APIRouter(tags=["settings"])


def _public_settings_view(raw: dict) -> dict:
    view = dict(raw)
    view["vlm_configured"] = vlm.is_vlm_configured(raw)
    view["llm_api_key"] = "***" if raw.get("llm_api_key") else ""
    view["cookies_present"] = (
        core_config.COOKIES_PATH.exists() and core_config.COOKIES_PATH.stat().st_size > 0
    )
    view["mcp_enabled"] = core_config.is_mcp_enabled(raw)
    view["mcp_env_override"] = core_config.mcp_env_override() is not None
    return view


@router.get("/api/settings")
def get_settings():
    return _public_settings_view(core_config.load_settings())


@router.post("/api/settings")
def post_settings(payload: SettingsUpdateRequest):
    data = payload.model_dump(exclude_unset=True)
    if data.get("llm_api_key") == "***":
        data.pop("llm_api_key")
    saved = core_config.save_settings(data)
    return _public_settings_view(saved)


@router.post("/api/settings/test-llm")
def test_llm_settings(payload: LlmTestRequest | None = None):
    saved = core_config.load_settings()
    merged = dict(saved)
    if payload is not None:
        draft = payload.model_dump(exclude_unset=True)
        if draft.get("llm_api_key") == "***":
            draft.pop("llm_api_key")
        for key in ("llm_base_url", "llm_api_key", "llm_model"):
            if key in draft and draft[key] is not None:
                merged[key] = draft[key]
    return vlm.test_vlm_connection(merged)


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
