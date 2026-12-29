/** Backend DTOs (auto-generated from core/schemas.py) + Web UI types. */

export type {
  Author,
  BulkPostsRequest,
  DownloadRequest,
  Job,
  MediaItem,
  MediaKind,
  MediaSignRequest,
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
} from './api-types.generated'

import type { SortKey } from './api-types.generated'

export type PageKey = 'board' | 'tags' | 'jobs' | 'settings'

export interface Filters {
  tag: string | null
  kind: string | null
  q: string
  author: string | null
  color?: string | null
  colorThreshold?: number | null
  sort: SortKey
}
