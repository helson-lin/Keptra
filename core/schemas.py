"""Pydantic request and response schemas for Keptra HTTP endpoints.

These models act as the single source of truth for FastAPI request validation
and multi-client TypeScript type generation (``scripts/gen_ts_types.py``).
"""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------- requests

class LoginRequest(BaseModel):
    username: str = ""
    password: str = ""


class DownloadRequest(BaseModel):
    urls: list[str] | str | None = None
    url: str | None = None
    auto_tag: bool | None = None


class PostPatchRequest(BaseModel):
    note: str | None = None
    tags: list[str] | None = None


class BulkPostsRequest(BaseModel):
    ids: list[str] = Field(default_factory=list)
    action: str | None = None
    tags: list[str] = Field(default_factory=list)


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


# Explicit export list consumed by scripts/gen_ts_types.py
PUBLIC_DTO_MODELS: tuple[type[BaseModel], ...] = (
    MediaItem,
    Post,
    PostsPage,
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
