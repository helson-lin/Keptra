#!/usr/bin/env python3
"""Generate TypeScript API types for web/ and mobile/ from Pydantic OpenAPI JSON Schema.

Usage:
    python scripts/gen_ts_types.py          # write generated files
    python scripts/gen_ts_types.py --check  # exit 1 if out of sync (for CI/tests)
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

from pydantic.json_schema import models_json_schema

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.schemas import PUBLIC_DTO_MODELS  # noqa: E402

TARGETS: tuple[Path, ...] = (
    ROOT / "web" / "src" / "lib" / "api-types.generated.ts",
    ROOT / "mobile" / "src" / "api-types.generated.ts",
)

HEADER = """\
/* eslint-disable */
/**
 * AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.
 * Source of truth: core/schemas.py
 * Regenerate via: python scripts/gen_ts_types.py
 */

export type MediaKind = 'video' | 'image' | 'text' | 'gif' | string
export type SortKey = 'new' | 'old' | 'added' | 'size' | 'duration' | 'color'
export type PlatformKey = 'x' | 'threads' | 'xiaohongshu'
export type AspectKey = 'landscape' | 'portrait' | 'square' | 'tall'
export type VlmTagMode = 'existing_only' | 'allow_new' | 'off'
export type TunnelProvider = 'cloudflared' | 'frpc'
export type TunnelRunStatus = 'stopped' | 'starting' | 'running' | 'error'
export type AnnotationShape = 'pin' | 'rect' | 'wave'
export type DeletedFilter = 'exclude' | 'only'
export type SinceFilter = 'today' | '7d'
"""

# Optional semantic refinements for stringly-typed union fields so TS editors keep autocomplete.
FIELD_TYPE_OVERRIDES: dict[tuple[str, str], str] = {
    ("MediaItem", "kind"): "MediaKind",
    ("Post", "media_kind"): "MediaKind | null",
    ("Post", "status"): "'ready' | 'failed' | 'pending' | string",
    ("Job", "status"): "'queued' | 'running' | 'done' | 'failed' | string",
    ("TunnelConfig", "provider"): "TunnelProvider",
    ("TunnelStatus", "status"): "TunnelRunStatus",
    ("TunnelStatus", "active_provider"): "TunnelProvider | null",
    ("Settings", "vlm_tag_mode"): "VlmTagMode",
    ("MediaAnnotation", "shape"): "AnnotationShape",
    ("MediaAnnotationCreateRequest", "shape"): "AnnotationShape",
    ("MediaAnnotationPatchRequest", "shape"): "AnnotationShape | null",
}


def _ts_literal(val: Any) -> str:
    if isinstance(val, str):
        escaped = val.replace("\\", "\\\\").replace("'", "\\'")
        return f"'{escaped}'"
    if isinstance(val, bool):
        return "true" if val else "false"
    if val is None:
        return "null"
    return str(val)


def _schema_to_ts(schema: dict[str, Any]) -> str:
    if "$ref" in schema:
        return str(schema["$ref"]).rsplit("/", 1)[-1]
    if "enum" in schema:
        return " | ".join(_ts_literal(v) for v in schema["enum"])
    if "const" in schema:
        return _ts_literal(schema["const"])
    if "anyOf" in schema:
        parts = [_schema_to_ts(sub) for sub in schema["anyOf"]]
        deduped = list(dict.fromkeys(parts))
        return " | ".join(deduped)
    if "oneOf" in schema:
        parts = [_schema_to_ts(sub) for sub in schema["oneOf"]]
        return " | ".join(dict.fromkeys(parts))

    typ = schema.get("type")
    if typ == "string":
        return "string"
    if typ in ("integer", "number"):
        return "number"
    if typ == "boolean":
        return "boolean"
    if typ == "null":
        return "null"
    if typ == "array":
        item_ts = _schema_to_ts(schema.get("items") or {})
        if " | " in item_ts:
            return f"({item_ts})[]"
        return f"{item_ts}[]"
    if typ == "object":
        addl = schema.get("additionalProperties")
        if isinstance(addl, dict):
            return f"Record<string, {_schema_to_ts(addl)}>"
        return "Record<string, unknown>"
    return "unknown"


def _render_interface(name: str, definition: dict[str, Any]) -> str:
    required = set(definition.get("required") or [])
    props: dict[str, dict[str, Any]] = definition.get("properties") or {}
    lines = [f"export interface {name} {{"]
    if definition.get("additionalProperties") is True:
        lines.append("  [key: string]: unknown")
    for prop_name, prop_schema in props.items():
        is_req = prop_name in required
        override = FIELD_TYPE_OVERRIDES.get((name, prop_name))
        ts_type = override if override is not None else _schema_to_ts(prop_schema)
        # Optional fields with no explicit null needed on wire stay clean when non-nullable in TS
        if not is_req and ts_type.endswith(" | null") and prop_name in (
            "id", "post_id", "path", "mime", "videos", "images",
            "cookies_present", "llm_base_url", "llm_api_key", "llm_model",
            "vlm_auto_analyze", "vlm_only_sparse_text", "vlm_tag_mode", "vlm_configured",
            "max_height", "concurrent_downloads",
            "concurrency", "auto_tag", "public_require_auth",
            "mcp_enabled", "mcp_env_override",
            "has_cf_token", "has_frp_token", "color", "note", "urls", "url", "text",
        ) and name in ("MediaItem", "Post", "Settings", "TunnelConfig", "DownloadRequest", "PostPatchRequest", "TagCreateRequest", "TagRenameRequest"):
            if name == "Post" and prop_name in ("videos", "images"):
                ts_type = ts_type[: -len(" | null")]
            elif name != "Post":
                ts_type = ts_type[: -len(" | null")]
        opt = "" if is_req else "?"
        lines.append(f"  {prop_name}{opt}: {ts_type}")
    lines.append("}")
    return "\n".join(lines)


def generate_typescript() -> str:
    _, top_schema = models_json_schema(
        [(model, "validation") for model in PUBLIC_DTO_MODELS],
        ref_template="#/$defs/{model}",
    )
    defs: dict[str, dict[str, Any]] = top_schema.get("$defs") or {}
    blocks = [HEADER.rstrip()]
    emitted: set[str] = set()
    for model in PUBLIC_DTO_MODELS:
        name = model.__name__
        if name in defs and name not in emitted:
            blocks.append(_render_interface(name, defs[name]))
            emitted.add(name)
    for name, definition in defs.items():
        if name not in emitted:
            blocks.append(_render_interface(name, definition))
            emitted.add(name)
    return "\n\n".join(blocks) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify generated files are up to date without writing them.",
    )
    args = parser.parse_args(argv)
    expected = generate_typescript()

    if args.check:
        stale = []
        for target in TARGETS:
            if not target.exists() or target.read_text("utf-8") != expected:
                stale.append(target)
        if stale:
            for path in stale:
                print(f"Out of date: {path.relative_to(ROOT)}", file=sys.stderr)
            print("Run: python scripts/gen_ts_types.py", file=sys.stderr)
            return 1
        print("All generated TypeScript API types are up to date.")
        return 0

    for target in TARGETS:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(expected, "utf-8", newline="\n")
        print(f"Wrote {target.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
