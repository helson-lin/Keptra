/** Thin typed wrapper over the Keptra backend REST API. */
import { publicUrl } from './publicBase'
import {
  getApiBaseUrl,
  getAuthHeaders,
  getFetchCredentials,
  isDesktopRuntime,
  resolvePostMediaUrls,
  resolvePostsPageUrls,
} from './runtime'

import type {
  Author,
  DeletePostResult,
  Filters,
  Job,
  LlmTestRequest,
  LlmTestResult,
  PaletteRecomputeResult,
  PaletteStats,
  Post,
  PostsPage,
  Settings,
  Stats,
  Tag,
  TrashEmptyResult,
  TunnelConfig,
  TunnelProvider,
  TunnelStatus,
  VisualAnalyzeBatchRequest,
  VisualAnalyzeBatchStatus,
} from './types'

let onUnauthorized: (() => void) | null = null

/** Register a callback fired whenever any API call returns 401 (session
 *  expired / not authenticated). Used to flip the UI back to the login form. */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getApiBaseUrl()
  const authHeaders = getAuthHeaders()
  const initHeaders =
    init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
      ? (init.headers as Record<string, string>)
      : {}
  const res = await fetch(`${base}${path}`, {
    ...init,
    credentials: init?.credentials ?? getFetchCredentials(),
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...initHeaders,
    },
  })
  if (res.status === 401) {
    onUnauthorized?.()
  }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* keep the status line */
    }
    throw new Error(detail)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

const request = apiRequest

function query(params: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue
    sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const api = {
  login(username: string, password: string) {
    return request<{ username: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    })
  },

  logout() {
    return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
  },

  me() {
    return request<{ authenticated: boolean; username?: string }>('/api/auth/me')
  },

  apiToken() {
    return request<{ token: string }>('/api/auth/token')
  },

  rotateApiToken() {
    return request<{ token: string }>('/api/auth/token/rotate', {
      method: 'POST',
    })
  },

  mcpToken() {
    return request<{ token: string; env_override: boolean }>('/api/mcp/token')
  },

  rotateMcpToken() {
    return request<{ token: string; env_override: boolean }>('/api/mcp/token/rotate', {
      method: 'POST',
    })
  },

  pluginDownloadUrl() {
    return `${getApiBaseUrl()}/api/plugin/download`
  },

  async listPosts(filters: Filters, limit = 60, offset = 0) {
    const page = await request<PostsPage>(
      `/api/posts${query({
        tag: filters.tag,
        kind: filters.kind,
        q: filters.q,
        author: filters.author,
        platform: filters.platform,
        aspect: filters.aspect,
        color: filters.color,
        color_threshold: filters.color ? filters.colorThreshold : null,
        deleted: filters.deleted ?? 'exclude',
        since: filters.since ?? null,
        sort: filters.sort,
        limit,
        offset,
      })}`,
    )
    return resolvePostsPageUrls(page)
  },

  async getPost(id: string) {
    const post = await request<Post>(`/api/posts/${encodeURIComponent(id)}`)
    return resolvePostMediaUrls(post)
  },

  /** Direct browser-download URL for all of a post's media (single file or zip). */
  downloadPostUrl(id: string) {
    return `${getApiBaseUrl()}/api/posts/${encodeURIComponent(id)}/download`
  },

  async updatePost(id: string, patch: { note?: string; tags?: string[] }) {
    const post = await request<Post>(`/api/posts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
    return resolvePostMediaUrls(post)
  },

  retagPost(id: string) {
    return request<{ tags: string[] }>(`/api/posts/${encodeURIComponent(id)}/retag`, {
      method: 'POST',
    })
  },

  async analyzeVisualPost(id: string) {
    const post = await request<Post>(`/api/posts/${encodeURIComponent(id)}/analyze-visual`, {
      method: 'POST',
    })
    return resolvePostMediaUrls(post)
  },

  analyzeVisualBatch(payload?: VisualAnalyzeBatchRequest) {
    return request<VisualAnalyzeBatchStatus>('/api/posts/analyze-visual-batch', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    })
  },

  analyzeVisualBatchStatus() {
    return request<VisualAnalyzeBatchStatus>('/api/posts/analyze-visual-batch/status')
  },

  analyzeVisualBatchStop() {
    return request<VisualAnalyzeBatchStatus>('/api/posts/analyze-visual-batch/stop', {
      method: 'POST',
    })
  },

  testLlm(payload?: LlmTestRequest) {
    return request<LlmTestResult>('/api/settings/test-llm', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    })
  },

  retagAll() {
    return request<{ retagged: number }>('/api/posts/retag-all', { method: 'POST' })
  },

  paletteStats() {
    return request<PaletteStats>('/api/posts/palette-stats')
  },

  recomputePalettes(force = false, background = true) {
    return request<PaletteRecomputeResult>(
      `/api/posts/recompute-palettes${query({
        force: String(force),
        background: String(background),
      })}`,
      { method: 'POST' },
    )
  },

  deletePost(
    id: string,
    options?: { permanent?: boolean; deleteFiles?: boolean } | boolean,
  ) {
    let permanent = false
    let deleteFiles = true
    if (typeof options === 'boolean') {
      deleteFiles = options
    } else if (options) {
      permanent = Boolean(options.permanent)
      deleteFiles = options.deleteFiles ?? true
    }
    return request<DeletePostResult>(
      `/api/posts/${encodeURIComponent(id)}${query({
        permanent: permanent ? 'true' : undefined,
        delete_files: permanent ? String(deleteFiles) : undefined,
      })}`,
      { method: 'DELETE' },
    )
  },

  async restorePost(id: string) {
    const post = await request<Post>(`/api/posts/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    })
    return resolvePostMediaUrls(post)
  },

  emptyTrash() {
    return request<TrashEmptyResult>('/api/posts/trash/empty', {
      method: 'POST',
    })
  },

  bulk(ids: string[], action: 'delete' | 'retag' | 'add_tags', tags?: string[]) {
    return request<{ ok: boolean; affected: number }>('/api/posts/bulk', {
      method: 'POST',
      body: JSON.stringify({ ids, action, tags }),
    })
  },

  download(urls: string[], autoTag?: boolean) {
    const body: { urls: string[]; auto_tag?: boolean } = { urls }
    if (autoTag !== undefined) body.auto_tag = autoTag
    return request<{ queued: number; job_ids: string[]; rejected: string[] }>('/api/download', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  },

  listJobs(limit = 30) {
    return request<{ items: Job[] }>(`/api/jobs${query({ limit })}`)
  },

  retryJob(id: string) {
    return request<{ job_id: string }>(`/api/jobs/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    })
  },

  tags() {
    return request<{ items: Tag[]; untagged: number }>('/api/tags')
  },

  createTag(name: string, color?: string) {
    return request<{ id: number; name: string }>('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    })
  },

  renameTag(oldName: string, newName: string, color?: string) {
    const body: { old: string; new: string; color?: string } = {
      old: oldName,
      new: newName,
    }
    if (color) body.color = color
    return request<{ renamed: [string, string]; color?: string | null }>('/api/tags/rename', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  },

  deleteTag(id: number) {
    return request<{ deleted: number }>(`/api/tags/${id}`, { method: 'DELETE' })
  },

  authors() {
    return request<{ items: Author[] }>('/api/authors')
  },

  stats() {
    return request<Stats>('/api/stats')
  },

  settings() {
    return request<Settings>('/api/settings')
  },

  saveSettings(patch: Settings) {
    return request<Settings>('/api/settings', {
      method: 'POST',
      body: JSON.stringify(patch),
    })
  },

  rules() {
    return request<{ categories: Record<string, unknown>; [k: string]: unknown }>('/api/rules')
  },

  saveRules(rules: unknown) {
    return request<{ ok: boolean; categories: number }>('/api/rules', {
      method: 'POST',
      body: JSON.stringify({ rules }),
    })
  },

  tunnelStatus() {
    return request<TunnelStatus>('/api/tunnel/status')
  },

  saveTunnelConfig(patch: Partial<TunnelConfig>) {
    return request<TunnelStatus>('/api/tunnel/config', {
      method: 'POST',
      body: JSON.stringify(patch),
    })
  },

  startTunnel(patch?: Partial<TunnelConfig>) {
    return request<TunnelStatus>('/api/tunnel/start', {
      method: 'POST',
      body: JSON.stringify(patch ?? {}),
    })
  },

  stopTunnel() {
    return request<TunnelStatus>('/api/tunnel/stop', {
      method: 'POST',
    })
  },

  installTunnelBinary(provider: TunnelProvider) {
    return request<{ ok: boolean; provider: TunnelProvider; path: string; status: TunnelStatus }>(
      '/api/tunnel/install',
      {
        method: 'POST',
        body: JSON.stringify({ provider }),
      },
    )
  },
}

/** Trigger a browser download of all of a post's media via a hidden anchor. */
export function triggerDownload(postId: string) {
  const url = `${getApiBaseUrl()}/api/posts/${encodeURIComponent(postId)}/download`
  if (isDesktopRuntime()) {
    const headers = getAuthHeaders()
    if (headers.Authorization) {
      void fetch(url, { credentials: 'omit', headers })
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (!blob) return
          const blobUrl = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = blobUrl
          a.download = `keptra-${postId}`
          document.body.appendChild(a)
          a.click()
          a.remove()
          setTimeout(() => URL.revokeObjectURL(blobUrl), 5000)
        })
        .catch(() => undefined)
      return
    }
  }
  const a = document.createElement('a')
  a.href = url
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Trigger a browser download via the public (unauthenticated) endpoint. */
export function triggerPublicDownload(postId: string) {
  const a = document.createElement('a')
  a.href = publicUrl(`/public/posts/${encodeURIComponent(postId)}/download`)
  document.body.appendChild(a)
  a.click()
  a.remove()
}
