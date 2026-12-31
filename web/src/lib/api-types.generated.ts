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

export interface MediaItem {
  id?: number
  post_id?: string
  kind: MediaKind
  path?: string
  url: string
  mime?: string
  width?: number | null
  height?: number | null
  duration?: number | null
  filesize?: number | null
  position?: number | null
  swatches?: string[] | null
}

export interface Post {
  id: string
  url: string
  author_name?: string | null
  author_handle?: string | null
  author_avatar?: string | null
  author_verified?: number | boolean | null
  text?: string | null
  lang?: string | null
  created_at?: string | null
  favorite_count?: number | null
  reply_count?: number | null
  media_kind?: MediaKind | null
  duration?: number | null
  width?: number | null
  height?: number | null
  poster_path?: string | null
  poster_url?: string | null
  note?: string | null
  visual_caption?: string | null
  vlm_analyzed_at?: string | null
  status: 'ready' | 'failed' | 'pending' | string
  error?: string | null
  source?: string | null
  tagged_at?: string | null
  added_at?: string | null
  deleted_at?: string | null
  annotation_count?: number
  total_size?: number | null
  size_bytes?: number | null
  has_video?: boolean | number | null
  tags: string[]
  media: MediaItem[]
  videos?: MediaItem[]
  images?: MediaItem[]
}

export interface PostsPage {
  items: Post[]
  total: number
  limit: number
  offset: number
  color_applied?: string | null
}

export interface DeletePostResult {
  deleted: boolean
  soft: boolean
  id: string
}

export interface TrashEmptyResult {
  purged: number
}

export interface MediaAnnotation {
  id: string
  post_id: string
  media_position: number
  shape: AnnotationShape
  x: number
  y: number
  w: number
  h: number
  text: string
  color?: string | null
  created_at: string
  updated_at: string
}

export interface MediaAnnotationsResponse {
  annotations: MediaAnnotation[]
}

export interface MediaAnnotationCreateRequest {
  media_position?: number
  shape?: AnnotationShape
  x: number
  y: number
  w?: number
  h?: number
  text?: string
  color?: string | null
}

export interface MediaAnnotationPatchRequest {
  media_position?: number | null
  shape?: AnnotationShape | null
  x?: number | null
  y?: number | null
  w?: number | null
  h?: number | null
  text?: string | null
  color?: string | null
}

export interface CanvasNode {
  board_key: string
  post_id: string
  x: number
  y: number
  z_index: number
  updated_at: string
}

export interface CanvasNodeInput {
  post_id: string
  x: number
  y: number
  z_index?: number
}

export interface CanvasNodesUpsertRequest {
  board_key?: string
  nodes?: CanvasNodeInput[]
}

export interface CanvasNote {
  id: string
  board_key: string
  x: number
  y: number
  text: string
  color?: string | null
  created_at: string
  updated_at: string
}

export interface CanvasNoteCreateRequest {
  board_key?: string
  x: number
  y: number
  text?: string
  color?: string | null
}

export interface CanvasNotePatchRequest {
  x?: number | null
  y?: number | null
  text?: string | null
  color?: string | null
}

export interface CanvasStateResponse {
  board_key: string
  nodes: CanvasNode[]
  notes: CanvasNote[]
}

export interface Tag {
  id: number | null
  name: string
  color?: string | null
  kind?: string | null
  count: number
}

export interface Author {
  author_handle: string
  author_name?: string | null
  author_avatar?: string | null
  count: number
}

export interface Stats {
  posts: number
  ready: number
  failed: number
  videos: number
  images: number
  size: number
  pending_jobs: number
  tags: number
  last_added?: string | null
  disk_free: number
}

export interface Job {
  id: string
  url: string
  post_id?: string | null
  status: 'queued' | 'running' | 'done' | 'failed' | string
  stage?: string | null
  progress?: number | null
  message?: string | null
  error?: string | null
  auto_tag?: number | boolean | null
  created_at?: string | null
  started_at?: string | null
  finished_at?: string | null
  updated_at?: string | null
}

export interface Settings {
  [key: string]: unknown
  cookies_present?: boolean
  llm_base_url?: string
  llm_api_key?: string
  llm_model?: string
  vlm_auto_analyze?: boolean
  vlm_only_sparse_text?: boolean
  vlm_tag_mode?: VlmTagMode
  vlm_configured?: boolean
  max_height?: number
  concurrent_downloads?: number
  concurrency?: number
  auto_tag?: boolean
  public_require_auth?: boolean
  mcp_enabled?: boolean
  mcp_env_override?: boolean
}

export interface LlmTestResult {
  ok: boolean
  latency_ms: number
  model: string
  endpoint: string
  message: string
}

export interface VisualAnalyzeBatchStatus {
  running: boolean
  started?: boolean | null
  total: number
  processed: number
  updated: number
  skipped: number
  failed: number
  remaining: number
  error?: string | null
}

export interface PaletteStats {
  total_media: number
  with_swatches: number
  empty_swatches: number
  missing_swatches: number
  running: boolean
  total: number
  processed: number
  updated: number
  failed: number
  force: boolean
}

export interface PaletteRecomputeResult {
  started?: boolean | null
  running?: boolean | null
  total?: number | null
  processed: number
  updated: number
  failed: number
  force?: boolean | null
}

export interface TunnelBinaryInfo {
  installed: boolean
  path: string
  installing: boolean
}

export interface TunnelBinaries {
  cloudflared: TunnelBinaryInfo
  frpc: TunnelBinaryInfo
}

export interface TunnelConfig {
  provider: TunnelProvider
  auto_start: boolean
  local_port: number
  cf_mode: 'quick' | 'named'
  cf_token: string
  cf_public_url: string
  cf_protocol: 'auto' | 'http2' | 'quic'
  cf_binary_path: string
  frp_mode: 'form' | 'toml'
  frp_server_addr: string
  frp_server_port: number
  frp_auth_token: string
  frp_proxy_name: string
  frp_proxy_type: 'http' | 'https' | 'tcp'
  frp_custom_domain: string
  frp_remote_port: number
  frp_public_url: string
  frp_raw_toml: string
  frp_binary_path: string
  has_cf_token?: boolean
  has_frp_token?: boolean
}

export interface TunnelStatus {
  status: TunnelRunStatus
  active_provider: TunnelProvider | null
  pid: number | null
  uptime_sec: number
  public_url: string
  error: string
  logs: string[]
  lan_urls: string[]
  binaries: TunnelBinaries
  config: TunnelConfig
}

export interface DownloadRequest {
  urls?: string[] | string
  url?: string
  text?: string
  auto_tag?: boolean
}

export interface PostPatchRequest {
  note?: string
  tags?: string[] | null
}

export interface BulkPostsRequest {
  ids?: string[]
  action?: string | null
  tags?: string[]
  permanent?: boolean
}

export interface TagCreateRequest {
  name?: string
  color?: string
}

export interface TagRenameRequest {
  old?: string
  new?: string
  color?: string
}

export interface MediaSignRequest {
  paths?: string[]
  ttl?: number
}

export interface LlmTestRequest {
  llm_base_url?: string | null
  llm_api_key?: string | null
  llm_model?: string | null
}

export interface VisualAnalyzeBatchRequest {
  limit?: number
  force?: boolean
  only_sparse_text?: boolean | null
}
