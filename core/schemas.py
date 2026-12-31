"""Pydantic request and response schemas for Keptra HTTP endpoints.

These models act as the single source of truth for FastAPI request validation
and multi-client TypeScript type generation (``scripts/gen_ts_types.py``).
"""
from __future__ import annotations

import math
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


# ---------------------------------------------------------------- requests

class LoginRequest(BaseModel):
    username: str = ""
    password: str = ""


class DownloadRequest(BaseModel):
    urls: list[str] | str | None = None
    url: str | None = None
    text: str | None = None
    auto_tag: bool | None = None


class PostPatchRequest(BaseModel):
    note: str | None = None
    tags: list[str] | None = None


class BulkPostsRequest(BaseModel):
    ids: list[str] = Field(default_factory=list)
    action: str | None = None
    tags: list[str] = Field(default_factory=list)
    permanent: bool = False


class TagCreateRequest(BaseModel):
    name: str = ""
    color: str | None = None


class TagRenameRequest(BaseModel):
    old: str = ""
    new: str = ""
    color: str | None = None


class RulesUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="allow")
    rules: dict[str, Any] | None = None
    categories: dict[str, Any] | None = None


class SettingsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="allow")
    max_height: int | None = None
    concurrent_downloads: int | None = None
    concurrency: int | None = None
    write_thumbnail: bool | None = None
    keep_ytdlp_json: bool | None = None
    auto_tag: bool | None = None
    max_auto_tags: int | None = None
    llm_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str | None = None
    vlm_auto_analyze: bool | None = None
    vlm_only_sparse_text: bool | None = None
    vlm_tag_mode: VlmTagMode | None = None
    public_require_auth: bool | None = None
    mcp_enabled: bool | None = None


class LlmTestRequest(BaseModel):
    llm_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str | None = None


class VisualAnalyzeBatchRequest(BaseModel):
    limit: int = Field(default=20, ge=1, le=200)
    force: bool = False
    only_sparse_text: bool | None = None


class TunnelInstallRequest(BaseModel):
    provider: str = ""


class MediaSignRequest(BaseModel):
    paths: list[str] = Field(default_factory=list)
    ttl: int = Field(default=3600, ge=30, le=86400)


# ---------------------------------------------------------------- responses / shared DTOs

TunnelProvider = Literal["cloudflared", "frpc"]
TunnelRunStatus = Literal["stopped", "starting", "running", "error"]
SortKey = Literal["new", "old", "added", "size", "duration", "color"]
PlatformKey = Literal["x", "threads", "xiaohongshu"]
AspectKey = Literal["landscape", "portrait", "square", "tall"]
VlmTagMode = Literal["existing_only", "allow_new", "off"]
AnnotationShape = Literal["pin", "rect", "wave"]
DeletedFilter = Literal["exclude", "only"]
SinceFilter = Literal["today", "7d"]


_COORD_EPS = 0.001


def _validate_finite_float(value: float, field_name: str) -> float:
    if not math.isfinite(value):
        raise ValueError(f"{field_name} must be a finite number")
    return float(value)


def normalize_annotation_box(
    x: float,
    y: float,
    w: float = 0.0,
    h: float = 0.0,
) -> tuple[float, float, float, float]:
    """Validate and clamp normalized [0, 1] annotation geometry."""
    x = _validate_finite_float(x, "x")
    y = _validate_finite_float(y, "y")
    w = _validate_finite_float(w, "w")
    h = _validate_finite_float(h, "h")
    if x < -_COORD_EPS or x > 1.0 + _COORD_EPS:
        raise ValueError("x must be within [0, 1]")
    if y < -_COORD_EPS or y > 1.0 + _COORD_EPS:
        raise ValueError("y must be within [0, 1]")
    if w < -_COORD_EPS or w > 1.0 + _COORD_EPS:
        raise ValueError("w must be within [0, 1]")
    if h < -_COORD_EPS or h > 1.0 + _COORD_EPS:
        raise ValueError("h must be within [0, 1]")
    if x + w > 1.0 + _COORD_EPS:
        raise ValueError("x + w must be <= 1.0")
    if y + h > 1.0 + _COORD_EPS:
        raise ValueError("y + h must be <= 1.0")
    cx = max(0.0, min(1.0, x))
    cy = max(0.0, min(1.0, y))
    cw = max(0.0, min(1.0 - cx, w))
    ch = max(0.0, min(1.0 - cy, h))
    return cx, cy, cw, ch


class MediaItem(BaseModel):
    id: int | None = None
    post_id: str | None = None
    kind: str
    path: str | None = None
    url: str
    mime: str | None = None
    width: int | None = None
    height: int | None = None
    duration: float | None = None
    filesize: int | None = None
    position: int | None = None
    swatches: list[str] | None = None


class Post(BaseModel):
    id: str
    url: str
    author_name: str | None = None
    author_handle: str | None = None
    author_avatar: str | None = None
    author_verified: int | bool | None = None
    text: str | None = None
    lang: str | None = None
    created_at: str | None = None
    favorite_count: int | None = None
    reply_count: int | None = None
    media_kind: str | None = None
    duration: float | None = None
    width: int | None = None
    height: int | None = None
    poster_path: str | None = None
    poster_url: str | None = None
    note: str | None = None
    visual_caption: str | None = None
    vlm_analyzed_at: str | None = None
    status: str
    error: str | None = None
    source: str | None = None
    tagged_at: str | None = None
    added_at: str | None = None
    deleted_at: str | None = None
    annotation_count: int = 0
    total_size: int | None = None
    size_bytes: int | None = None
    has_video: bool | int | None = None
    tags: list[str]
    media: list[MediaItem]
    videos: list[MediaItem] | None = None
    images: list[MediaItem] | None = None


class PostsPage(BaseModel):
    items: list[Post]
    total: int
    limit: int
    offset: int
    color_applied: str | None = None


class Tag(BaseModel):
    id: int | None
    name: str
    color: str | None = None
    kind: str | None = None
    count: int


class Author(BaseModel):
    author_handle: str
    author_name: str | None = None
    author_avatar: str | None = None
    count: int


class Stats(BaseModel):
    posts: int
    ready: int
    failed: int
    videos: int
    images: int
    size: int
    pending_jobs: int
    tags: int
    last_added: str | None = None
    disk_free: int


class Job(BaseModel):
    id: str
    url: str
    post_id: str | None = None
    status: str
    stage: str | None = None
    progress: float | None = None
    message: str | None = None
    error: str | None = None
    auto_tag: int | bool | None = None
    created_at: str | None = None
    started_at: str | None = None
    finished_at: str | None = None
    updated_at: str | None = None


class Settings(BaseModel):
    model_config = ConfigDict(extra="allow")
    cookies_present: bool | None = None
    llm_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str | None = None
    vlm_auto_analyze: bool | None = None
    vlm_only_sparse_text: bool | None = None
    vlm_tag_mode: VlmTagMode | None = None
    vlm_configured: bool | None = None
    max_height: int | None = None
    concurrent_downloads: int | None = None
    concurrency: int | None = None
    auto_tag: bool | None = None
    public_require_auth: bool | None = None
    mcp_enabled: bool | None = None
    mcp_env_override: bool | None = None


class LlmTestResult(BaseModel):
    ok: bool
    latency_ms: int
    model: str
    endpoint: str
    message: str


class VisualAnalyzeBatchStatus(BaseModel):
    running: bool
    started: bool | None = None
    total: int
    processed: int
    updated: int
    skipped: int
    failed: int
    remaining: int
    error: str | None = None


class PaletteStats(BaseModel):
    total_media: int
    with_swatches: int
    empty_swatches: int
    missing_swatches: int
    running: bool
    total: int
    processed: int
    updated: int
    failed: int
    force: bool


class PaletteRecomputeResult(BaseModel):
    started: bool | None = None
    running: bool | None = None
    total: int | None = None
    processed: int
    updated: int
    failed: int
    force: bool | None = None


class TunnelBinaryInfo(BaseModel):
    installed: bool
    path: str
    installing: bool


class TunnelBinaries(BaseModel):
    cloudflared: TunnelBinaryInfo
    frpc: TunnelBinaryInfo


class TunnelConfig(BaseModel):
    provider: TunnelProvider
    auto_start: bool
    local_port: int
    cf_mode: Literal["quick", "named"]
    cf_token: str
    cf_public_url: str
    cf_protocol: Literal["auto", "http2", "quic"]
    cf_binary_path: str
    frp_mode: Literal["form", "toml"]
    frp_server_addr: str
    frp_server_port: int
    frp_auth_token: str
    frp_proxy_name: str
    frp_proxy_type: Literal["http", "https", "tcp"]
    frp_custom_domain: str
    frp_remote_port: int
    frp_public_url: str
    frp_raw_toml: str
    frp_binary_path: str
    has_cf_token: bool | None = None
    has_frp_token: bool | None = None


class TunnelStatus(BaseModel):
    status: TunnelRunStatus
    active_provider: TunnelProvider | None
    pid: int | None
    uptime_sec: int
    public_url: str
    error: str
    logs: list[str]
    lan_urls: list[str]
    binaries: TunnelBinaries
    config: TunnelConfig


class DeletePostResult(BaseModel):
    deleted: bool
    soft: bool
    id: str


class TrashEmptyResult(BaseModel):
    purged: int


class MediaAnnotation(BaseModel):
    id: str
    post_id: str
    media_position: int
    shape: AnnotationShape
    x: float
    y: float
    w: float
    h: float
    text: str
    color: str | None = None
    created_at: str
    updated_at: str


class MediaAnnotationsResponse(BaseModel):
    annotations: list[MediaAnnotation]


class MediaAnnotationCreateRequest(BaseModel):
    media_position: int = Field(default=0, ge=0)
    shape: AnnotationShape = "pin"
    x: float
    y: float
    w: float = 0.0
    h: float = 0.0
    text: str = Field(default="", max_length=1000)
    color: str | None = Field(default="#ffffff", max_length=32)

    @model_validator(mode="after")
    def _validate_bounds(self) -> "MediaAnnotationCreateRequest":
        self.x, self.y, self.w, self.h = normalize_annotation_box(
            self.x, self.y, self.w, self.h
        )
        return self


class MediaAnnotationPatchRequest(BaseModel):
    media_position: int | None = Field(default=None, ge=0)
    shape: AnnotationShape | None = None
    x: float | None = None
    y: float | None = None
    w: float | None = None
    h: float | None = None
    text: str | None = Field(default=None, max_length=1000)
    color: str | None = Field(default=None, max_length=32)

    @field_validator("x", "y", "w", "h")
    @classmethod
    def _finite_coord(cls, value: float | None, info) -> float | None:
        if value is None:
            return None
        return _validate_finite_float(value, info.field_name)


class CanvasNode(BaseModel):
    board_key: str
    post_id: str
    x: float
    y: float
    z_index: int
    updated_at: str


class CanvasNodeInput(BaseModel):
    post_id: str = Field(min_length=1)
    x: float
    y: float
    z_index: int = 0

    @field_validator("x", "y")
    @classmethod
    def _finite_xy(cls, value: float, info) -> float:
        return _validate_finite_float(value, info.field_name)


class CanvasNodesUpsertRequest(BaseModel):
    board_key: str = Field(default="all", min_length=1, max_length=128)
    nodes: list[CanvasNodeInput] = Field(default_factory=list, max_length=500)


class CanvasNote(BaseModel):
    id: str
    board_key: str
    x: float
    y: float
    text: str
    color: str | None = None
    created_at: str
    updated_at: str


class CanvasNoteCreateRequest(BaseModel):
    board_key: str = Field(default="all", min_length=1, max_length=128)
    x: float
    y: float
    text: str = Field(default="", max_length=2000)
    color: str | None = Field(default="#ffffff", max_length=32)

    @field_validator("x", "y")
    @classmethod
    def _finite_xy(cls, value: float, info) -> float:
        return _validate_finite_float(value, info.field_name)


class CanvasNotePatchRequest(BaseModel):
    x: float | None = None
    y: float | None = None
    text: str | None = Field(default=None, max_length=2000)
    color: str | None = Field(default=None, max_length=32)

    @field_validator("x", "y")
    @classmethod
    def _finite_xy(cls, value: float | None, info) -> float | None:
        if value is None:
            return None
        return _validate_finite_float(value, info.field_name)


class CanvasStateResponse(BaseModel):
    board_key: str
    nodes: list[CanvasNode]
    notes: list[CanvasNote]


# Explicit export list consumed by scripts/gen_ts_types.py
PUBLIC_DTO_MODELS: tuple[type[BaseModel], ...] = (
    MediaItem,
    Post,
    PostsPage,
    DeletePostResult,
    TrashEmptyResult,
    MediaAnnotation,
    MediaAnnotationsResponse,
    MediaAnnotationCreateRequest,
    MediaAnnotationPatchRequest,
    CanvasNode,
    CanvasNodeInput,
    CanvasNodesUpsertRequest,
    CanvasNote,
    CanvasNoteCreateRequest,
    CanvasNotePatchRequest,
    CanvasStateResponse,
    Tag,
    Author,
    Stats,
    Job,
    Settings,
    LlmTestResult,
    VisualAnalyzeBatchStatus,
    PaletteStats,
    PaletteRecomputeResult,
    TunnelBinaryInfo,
    TunnelBinaries,
    TunnelConfig,
    TunnelStatus,
    DownloadRequest,
    PostPatchRequest,
    BulkPostsRequest,
    TagCreateRequest,
    TagRenameRequest,
    MediaSignRequest,
    LlmTestRequest,
    VisualAnalyzeBatchRequest,
)
