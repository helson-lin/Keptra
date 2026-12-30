/** Backend DTOs (auto-generated from core/schemas.py) + Web UI types. */

export type {
  AspectKey,
  Author,
  BulkPostsRequest,
  DownloadRequest,
  Job,
  LlmTestRequest,
  LlmTestResult,
  MediaItem,
  MediaKind,
  MediaSignRequest,
  PaletteRecomputeResult,
  PaletteStats,
  PlatformKey,
  Post,
  PostPatchRequest,
  PostsPage,
  Settings,
  SortKey,
  Stats,
  Tag,
  TagCreateRequest,
  TagRenameRequest,
  TunnelBinaries,
  TunnelBinaryInfo,
  TunnelConfig,
  TunnelProvider,
  TunnelRunStatus,
  TunnelStatus,
  VisualAnalyzeBatchRequest,
  VisualAnalyzeBatchStatus,
  VlmTagMode,
} from './api-types.generated'

import type { AspectKey, PlatformKey, SortKey } from './api-types.generated'

export type PageKey = 'board' | 'tags' | 'jobs' | 'settings'

export interface Filters {
  tag: string | null
  kind: string | null
  q: string
  author: string | null
  platform?: PlatformKey | null
  aspect?: AspectKey | null
  color?: string | null
  colorThreshold?: number | null
  sort: SortKey
}
