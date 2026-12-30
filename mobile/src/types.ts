/** Backend DTOs (auto-generated from core/schemas.py) + Mobile UI types. */

export type {
  AspectKey,
  Author,
  BulkPostsRequest,
  DownloadRequest,
  Job,
  MediaItem,
  MediaKind,
  MediaSignRequest,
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
} from './api-types.generated';

import type { AspectKey, PlatformKey, SortKey } from './api-types.generated';

export interface Filters {
  tag: string | null;
  kind: string | null;
  q: string;
  author: string | null;
  platform?: PlatformKey | null;
  aspect?: AspectKey | null;
  color?: string | null;
  colorThreshold?: number | null;
  sort: SortKey;
}

export interface ServerProfile {
  id: string;
  name: string;
  baseUrl: string;
  remoteUrl?: string;
  apiToken?: string;
}

export type ActiveRouteKind = 'lan' | 'remote';

export type ThemeMode = 'system' | 'light' | 'dark';

export type Locale = 'en' | 'zh';

export type TabKey = 'feed' | 'discover' | 'ingest' | 'profile';

export interface AppConfig {
  servers: ServerProfile[];
  activeServerId: string | null;
  themeMode: ThemeMode;
  language: Locale;
  videoMutedDefault: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  tokenStatus: 'none' | 'valid' | 'invalid';
  message: string;
}
