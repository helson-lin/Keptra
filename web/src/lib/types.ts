/** Backend DTOs (auto-generated from core/schemas.py) + Web UI types. */

export type {
  AnnotationShape,
  AspectKey,
  Author,
  BulkPostsRequest,
  CanvasNode,
  CanvasNodeInput,
  CanvasNodesUpsertRequest,
  CanvasNote,
  CanvasNoteCreateRequest,
  CanvasNotePatchRequest,
  CanvasStateResponse,
  DeletedFilter,
  DeletePostResult,
  DownloadRequest,
  Job,
  LlmTestRequest,
  LlmTestResult,
  MediaAnnotation,
  MediaAnnotationCreateRequest,
  MediaAnnotationPatchRequest,
  MediaAnnotationsResponse,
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
  SinceFilter,
  SortKey,
  Stats,
  Tag,
  TagCreateRequest,
  TagRenameRequest,
  TrashEmptyResult,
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

import type {
  AspectKey,
  DeletedFilter,
  PlatformKey,
  SinceFilter,
  SortKey,
} from './api-types.generated'

export type PageKey = 'board' | 'tags' | 'jobs' | 'settings'
export type BoardViewMode = 'grid' | 'canvas' | 'depth'

export interface Filters {
  tag: string | null
  kind: string | null
  q: string
  author: string | null
  platform?: PlatformKey | null
  aspect?: AspectKey | null
  color?: string | null
  colorThreshold?: number | null
  deleted?: DeletedFilter
  since?: SinceFilter | null
  sort: SortKey
}
