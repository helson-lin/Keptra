"""Central paths and runtime configuration for Keptra."""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("KEPTRA_DATA_DIR", BASE_DIR / "data"))
CONFIG_DIR = Path(os.environ.get("KEPTRA_CONFIG_DIR", BASE_DIR / "config"))
MEDIA_DIR = DATA_DIR / "media"
DB_PATH = DATA_DIR / "keptra.db"
TAG_RULES_PATH = CONFIG_DIR / "tag_rules.json"
SETTINGS_PATH = CONFIG_DIR / "settings.json"
COOKIES_PATH = CONFIG_DIR / "cookies.txt"
STATIC_DIR = BASE_DIR / "static"

for _d in (DATA_DIR, CONFIG_DIR, MEDIA_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def _migrate_legacy_db() -> None:
    """Rename the pre-rename SQLite database once when upgrading in place."""
    legacy = DATA_DIR / "xboard.db"
    if DB_PATH.exists() or not legacy.exists():
        return
    try:
        legacy.rename(DB_PATH)
        for suffix in ("-wal", "-shm"):
            old_side = DATA_DIR / f"xboard.db{suffix}"
            if old_side.exists():
                old_side.rename(DATA_DIR / f"keptra.db{suffix}")
    except OSError:
        pass


_migrate_legacy_db()

DEFAULT_SETTINGS = {
    # yt-dlp
    "max_height": 1080,          # cap video resolution
    "concurrent_downloads": 2,
    "write_thumbnail": True,
    "keep_ytdlp_json": True,
    # tagging
    "auto_tag": True,
    "max_auto_tags": 6,
    # optional LLM / VLM visual analysis (OpenAI-compatible). Empty base_url disables it.
    "llm_base_url": "",
    "llm_api_key": "",
    "llm_model": "",
    "vlm_auto_analyze": False,
    "vlm_only_sparse_text": False,
    "vlm_tag_mode": "existing_only",
    # privacy guard when exposing Keptra over public tunnel
    "public_require_auth": False,
    # optional read-only MCP Streamable HTTP endpoint (/mcp)
    "mcp_enabled": False,
}

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

_SETTINGS_LOCK = threading.Lock()
_SETTINGS_CACHE_KEY: tuple[str, int, int] | None = None
_SETTINGS_CACHE_VAL: dict | None = None


def clear_settings_cache() -> None:
    global _SETTINGS_CACHE_KEY, _SETTINGS_CACHE_VAL
    with _SETTINGS_LOCK:
        _SETTINGS_CACHE_KEY = None
        _SETTINGS_CACHE_VAL = None


def load_settings() -> dict:
    """Load runtime settings with stat-based caching to avoid per-request disk I/O."""
    global _SETTINGS_CACHE_KEY, _SETTINGS_CACHE_VAL
    path = SETTINGS_PATH
    try:
        st = path.stat()
        cache_key: tuple[str, int, int] | None = (str(path), st.st_mtime_ns, st.st_size)
    except OSError:
        cache_key = None

    with _SETTINGS_LOCK:
        if cache_key is not None and _SETTINGS_CACHE_KEY == cache_key and _SETTINGS_CACHE_VAL is not None:
            return dict(_SETTINGS_CACHE_VAL)

    settings = dict(DEFAULT_SETTINGS)
    if cache_key is not None:
        try:
            raw = json.loads(path.read_text("utf-8"))
            if isinstance(raw, dict):
                settings.update(raw)
        except Exception:
            pass

    with _SETTINGS_LOCK:
        _SETTINGS_CACHE_KEY = cache_key
        _SETTINGS_CACHE_VAL = dict(settings) if cache_key is not None else None
    return settings


def save_settings(settings: dict) -> dict:
    payload = dict(settings)
    if "concurrency" in payload and "concurrent_downloads" not in payload:
        payload["concurrent_downloads"] = payload["concurrency"]
    merged = load_settings()
    merged.update({k: v for k, v in payload.items() if k in DEFAULT_SETTINGS})
    try:
        merged["concurrent_downloads"] = max(1, min(8, int(merged["concurrent_downloads"])))
    except (TypeError, ValueError):
        merged["concurrent_downloads"] = DEFAULT_SETTINGS["concurrent_downloads"]
    try:
        merged["max_height"] = max(0, int(merged["max_height"]))
    except (TypeError, ValueError):
        merged["max_height"] = DEFAULT_SETTINGS["max_height"]
    merged["auto_tag"] = bool(merged.get("auto_tag"))
    merged["public_require_auth"] = bool(merged.get("public_require_auth"))
    merged["mcp_enabled"] = bool(merged.get("mcp_enabled"))
    merged["vlm_auto_analyze"] = bool(merged.get("vlm_auto_analyze"))
    merged["vlm_only_sparse_text"] = bool(merged.get("vlm_only_sparse_text"))
    tag_mode = str(merged.get("vlm_tag_mode") or "existing_only").strip()
    if tag_mode not in ("existing_only", "allow_new", "off"):
        tag_mode = "existing_only"
    merged["vlm_tag_mode"] = tag_mode
    merged["llm_base_url"] = str(merged.get("llm_base_url") or "").strip()
    merged["llm_model"] = str(merged.get("llm_model") or "").strip()
    merged["llm_api_key"] = str(merged.get("llm_api_key") or "").strip()
    SETTINGS_PATH.write_text(json.dumps(merged, indent=2, ensure_ascii=False), "utf-8")
    # settings.json may hold the LLM API key in plaintext — keep it private.
    try:
        os.chmod(SETTINGS_PATH, 0o600)
    except OSError:
        pass
    clear_settings_cache()
    return merged


def ytdlp_cookie_arg() -> dict:
    """Cookie file for yt-dlp when the user dropped one in config/."""
    if COOKIES_PATH.exists() and COOKIES_PATH.stat().st_size > 0:
        return {"cookiefile": str(COOKIES_PATH)}
    return {}


def mcp_env_override() -> bool | None:
    """Return forced MCP enabled state from KEPTRA_MCP_ENABLED, or None when unset."""
    raw = os.environ.get("KEPTRA_MCP_ENABLED")
    if raw is None:
        return None
    val = raw.strip().lower()
    if val in ("1", "true", "yes", "on"):
        return True
    if val in ("0", "false", "no", "off"):
        return False
    return None


def is_mcp_enabled(settings: dict | None = None) -> bool:
    """Return effective read-only MCP server enabled state."""
    override = mcp_env_override()
    if override is not None:
        return override
    cfg = settings if settings is not None else load_settings()
    return bool(cfg.get("mcp_enabled"))
