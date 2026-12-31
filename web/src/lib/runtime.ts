/** Desktop (Tauri v2) runtime detection, connection persistence, and URL/auth resolution.
 *
 *  In standard browser deployments (same-origin web), all helpers are zero-overhead no-ops:
 *  API_BASE stays `""`, cookies are sent automatically, and media URLs stay untouched.
 *
 *  In Tauri desktop mode (`window.__TAURI_INTERNALS__` or `?desktop=1` override), requests
 *  target the configured remote Keptra `serverUrl` with `Authorization: Bearer <apiToken>`
 *  and rewrite relative `/media/...` paths against `serverUrl`.
 */

import type { MediaItem, Post, PostsPage } from './types'

export const DESKTOP_CONNECTION_STORAGE_KEY = 'keptra.desktop.connection'
export const QUICK_INGEST_EVENT = 'keptra:quick-ingest'
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'keptra.sidebar.collapsed'
export const FOLDERS_COLLAPSED_STORAGE_KEY = 'keptra.sidebar.foldersCollapsed'
export const KEPTRA_POST_DRAG_MIME = 'application/x-keptra-post-id'

const SUPPORTED_POST_URL_RE =
  /https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com|threads\.net|threads\.com|xiaohongshu\.com|xhslink\.com)\/[^\s"'<>]+/gi

/** Extract deduplicated supported X / Threads / Xiaohongshu URLs from dragged text or uri-list. */
export function extractSupportedPostUrls(raw: string): string[] {
  if (!raw) return []
  const matches = raw.match(SUPPORTED_POST_URL_RE) ?? []
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of matches) {
    const cleaned = m.replace(/[),.;]+$/, '')
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned)
      out.push(cleaned)
    }
  }
  return out
}

export function getSidebarShortcutLabel(): string {
  if (typeof navigator === 'undefined') return 'Ctrl+\\'
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘\\' : 'Ctrl+\\'
}

export interface DesktopConnection {
  serverUrl: string
  apiToken: string
}

export function isDesktopRuntime(): boolean {
  if (typeof window === 'undefined') return false
  if ('__TAURI_INTERNALS__' in window) return true
  try {
    const params = new URLSearchParams(window.location?.search ?? '')
    return params.get('desktop') === '1'
  } catch {
    return false
  }
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return ''
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

export function loadDesktopConnection(): DesktopConnection | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(DESKTOP_CONNECTION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<DesktopConnection>
    const serverUrl = normalizeServerUrl(parsed.serverUrl ?? '')
    const apiToken = (parsed.apiToken ?? '').trim()
    if (!serverUrl) return null
    return { serverUrl, apiToken }
  } catch {
    return null
  }
}

export function saveDesktopConnection(conn: DesktopConnection): DesktopConnection {
  const normalized: DesktopConnection = {
    serverUrl: normalizeServerUrl(conn.serverUrl),
    apiToken: conn.apiToken.trim(),
  }
  if (!normalized.serverUrl) {
    throw new Error('Invalid server URL')
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(
      DESKTOP_CONNECTION_STORAGE_KEY,
      JSON.stringify(normalized),
    )
  }
  return normalized
}

export function clearDesktopConnection(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(DESKTOP_CONNECTION_STORAGE_KEY)
  } catch {
    /* ignore storage errors */
  }
}

export function getApiBaseUrl(): string {
  if (!isDesktopRuntime()) return ''
  return loadDesktopConnection()?.serverUrl ?? ''
}

export function getAuthHeaders(): Record<string, string> {
  if (!isDesktopRuntime()) return {}
  const token = loadDesktopConnection()?.apiToken
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export function getFetchCredentials(): RequestCredentials {
  if (isDesktopRuntime() && getApiBaseUrl()) {
    return 'omit'
  }
  return 'same-origin'
}

export function resolveMediaUrl(url: string): string
export function resolveMediaUrl(url: string | null | undefined): string | null | undefined
export function resolveMediaUrl(url: string | null | undefined): string | null | undefined {
  if (!url) return url
  if (!isDesktopRuntime()) return url
  const base = getApiBaseUrl()
  if (!base) return url
  if (/^(?:https?:|data:|blob:)/i.test(url)) return url
  if (url.startsWith('/')) return `${base}${url}`
  return `${base}/${url}`
}

function resolveMediaItem(item: MediaItem): MediaItem {
  const nextUrl = resolveMediaUrl(item.url)
  return nextUrl === item.url ? item : { ...item, url: nextUrl }
}

export function resolvePostMediaUrls(post: Post): Post {
  if (!isDesktopRuntime() || !getApiBaseUrl()) return post
  return {
    ...post,
    poster_url: resolveMediaUrl(post.poster_url),
    author_avatar: resolveMediaUrl(post.author_avatar),
    media: Array.isArray(post.media) ? post.media.map(resolveMediaItem) : post.media,
    videos: Array.isArray(post.videos) ? post.videos.map(resolveMediaItem) : post.videos,
    images: Array.isArray(post.images) ? post.images.map(resolveMediaItem) : post.images,
  }
}

export function resolvePostsPageUrls(page: PostsPage): PostsPage {
  if (!isDesktopRuntime() || !getApiBaseUrl()) return page
  return {
    ...page,
    items: page.items.map(resolvePostMediaUrls),
  }
}

export async function testDesktopConnection(
  rawServerUrl: string,
  rawToken: string,
): Promise<{ ok: boolean; serverUrl: string; username?: string; error?: string }> {
  const serverUrl = normalizeServerUrl(rawServerUrl)
  const apiToken = rawToken.trim()
  if (!serverUrl) {
    return { ok: false, serverUrl: '', error: 'Please enter a valid http:// or https:// URL' }
  }
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (apiToken) headers.Authorization = `Bearer ${apiToken}`

  try {
    const res = await fetch(`${serverUrl}/api/auth/me`, {
      method: 'GET',
      credentials: 'omit',
      headers,
    })
    if (res.status === 401 || res.status === 403) {
      return { ok: false, serverUrl, error: 'Authentication failed — check your API token' }
    }
    if (!res.ok) {
      return { ok: false, serverUrl, error: `Server responded with ${res.status} ${res.statusText}` }
    }
    const data = (await res.json()) as { authenticated?: boolean; username?: string }
    if (data && data.authenticated === false) {
      return { ok: false, serverUrl, error: 'Not authenticated — provide a valid API token' }
    }
    return { ok: true, serverUrl, username: data?.username }
  } catch (err) {
    return {
      ok: false,
      serverUrl,
      error: err instanceof Error ? err.message : 'Unable to reach Keptra server',
    }
  }
}
