/** Small display formatters shared across the board UI. */

import type { CSSProperties } from 'react'

import { getStoredLocale, tFor, type Locale } from './i18n'
import type { SortKey } from './types'

export const DEFAULT_SORT: SortKey = 'added'

export function getSortOptions(
  locale: Locale = getStoredLocale(),
  options: { includeColor?: boolean } = {},
): { value: SortKey; label: string }[] {
  const base: { value: SortKey; label: string }[] = [
    { value: 'added', label: tFor(locale, 'sort.added') },
    { value: 'new', label: tFor(locale, 'sort.new') },
    { value: 'old', label: tFor(locale, 'sort.old') },
    { value: 'size', label: tFor(locale, 'sort.size') },
    { value: 'duration', label: tFor(locale, 'sort.duration') },
  ]
  if (options.includeColor) {
    return [{ value: 'color', label: tFor(locale, 'sort.color') }, ...base]
  }
  return base
}

export const SORT_OPTIONS: { value: SortKey; label: string }[] = getSortOptions('en')

export function isVideoMedia(
  item?: { kind?: string | null; mime?: string | null } | null,
): boolean {
  if (!item) return false
  return (
    item.kind === 'video' ||
    (item.kind === 'gif' && Boolean(item.mime?.startsWith('video/')))
  )
}

const TWEET_URL_RE =
  /^https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/[^/?#]+\/status(?:es)?\/\d+(?:[/?#].*)?$/i

const THREADS_URL_RE =
  /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/(?:@[A-Za-z0-9._]+\/post|t|share)\/[A-Za-z0-9_-]+(?:\/(?:media)?)?(?:[/?#].*)?$/i

const XHS_NOTE_RE =
  /^https?:\/\/(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/[0-9a-f]{24}(?:[/?#].*)?$/i

const XHS_SHORT_RE =
  /^https?:\/\/(?:www\.)?xhslink\.com\/(?:[A-Za-z0-9]+\/)?[A-Za-z0-9_-]+(?:[/?#].*)?$/i

export function isValidTweetUrl(raw: string): boolean {
  const s = raw.trim()
  if (!s) return false
  if (/^\d+$/.test(s)) return true
  return (
    TWEET_URL_RE.test(s) ||
    THREADS_URL_RE.test(s) ||
    XHS_NOTE_RE.test(s) ||
    XHS_SHORT_RE.test(s)
  )
}

export function shortJobUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const m = /^\/([^/]+)\/status(?:es)?\/(\d+)/.exec(parsed.pathname)
    if (m && /(?:^|\.)(?:x|twitter)\.com$/i.test(parsed.hostname)) {
      const handle = m[1] === 'i' ? 'x.com' : `@${m[1]}`
      return `${handle} / status/${m[2]}`
    }
    if (/(?:^|\.)threads\.(?:net|com)$/i.test(parsed.hostname)) {
      const thUser = /^\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)/.exec(parsed.pathname)
      if (thUser) return `@${thUser[1]} / post/${thUser[2]}`
      const thShort = /^\/(t|share)\/([A-Za-z0-9_-]+)/.exec(parsed.pathname)
      if (thShort) return `threads.com / ${thShort[1]}/${thShort[2]}`
    }
    if (/(?:^|\.)xiaohongshu\.com$/i.test(parsed.hostname)) {
      const xhsNote = /^\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/([0-9a-f]{24})/i.exec(parsed.pathname)
      if (xhsNote) return `xiaohongshu / ${xhsNote[1].slice(0, 8)}…`
    }
    if (/(?:^|\.)xhslink\.com$/i.test(parsed.hostname)) {
      const xhsShort = /^\/(?:[A-Za-z0-9]+\/)?([A-Za-z0-9_-]+)/.exec(parsed.pathname)
      if (xhsShort) return `xhslink.com / ${xhsShort[1]}`
    }
    return `${parsed.host}${parsed.pathname}${parsed.search}`.replace(/\/$/, '')
  } catch {
    return url
  }
}

export function humanizeError(
  raw?: string | null,
  locale: Locale = getStoredLocale(),
): {
  summary: string
  detail: string
} {
  const detail = (raw ?? '').trim()
  if (!detail) return { summary: tFor(locale, 'error.downloadFailed'), detail: '' }
  if (/unsupported url/i.test(detail)) {
    return { summary: tFor(locale, 'error.unsupportedUrl'), detail }
  }
  if (/private|protected|login|cookie|nsfw|age[- ]restricted/i.test(detail)) {
    return { summary: tFor(locale, 'error.restricted'), detail }
  }
  if (/timeout|timed out|connection|network|urlopen|ssl/i.test(detail)) {
    return { summary: tFor(locale, 'error.networkTimeout'), detail }
  }
  if (/404|deleted|not found|suspended|no status found/i.test(detail)) {
    return { summary: tFor(locale, 'error.deletedOrUnavailable'), detail }
  }
  const firstLine = detail.split(/\r?\n/)[0].trim()
  const summary =
    firstLine.length > 90 ? `${firstLine.slice(0, 88)}…` : firstLine
  return { summary, detail }
}

/** Feed a tag's raw hex to the `.tag-ink` utility, which clamps its lightness
 *  until the label clears WCAG AA in either theme. */
export function tagInk(hex: string): CSSProperties {
  return { '--tag-hue': hex } as CSSProperties
}

export function formatSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i += 1
  }
  const digits = value >= 100 || i === 0 ? 0 : 1
  return `${value.toFixed(digits)} ${units[i]}`
}

export function formatCount(n?: number | null): string {
  if (n === null || n === undefined) return '0'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

export function formatDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return ''
  const total = Math.round(seconds)
  const m = Math.floor(total / 60)
  const s = total % 60
  if (m >= 60) {
    const h = Math.floor(m / 60)
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Render an X-style timestamp: "2022/01/13". */
export function formatDate(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const y = d.getFullYear()
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const da = String(d.getDate()).padStart(2, '0')
  return `${y}/${mo}/${da}`
}

/** Smart card date: "MM/DD" within current year, "YYYY/MM/DD" across years. */
export function formatSmartDate(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const da = String(d.getDate()).padStart(2, '0')
  if (d.getFullYear() === new Date().getFullYear()) {
    return `${mo}/${da}`
  }
  return `${d.getFullYear()}/${mo}/${da}`
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${formatDate(iso)} ${hh}:${mm}`
}

/** Relative time localized for the active locale. */
export function timeAgo(
  iso?: string | null,
  locale: Locale = getStoredLocale(),
): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  const min = Math.floor(diff / 60000)
  if (min < 1) return tFor(locale, 'time.justNow')
  if (min < 60) return tFor(locale, 'time.minutesAgo', { n: min })
  const h = Math.floor(min / 60)
  if (h < 24) return tFor(locale, 'time.hoursAgo', { n: h })
  const d = Math.floor(h / 24)
  if (d < 30) return tFor(locale, 'time.daysAgo', { n: d })
  return formatDate(iso)
}

/** Pick a readable foreground colour for a tag chip of the given hex colour. */
export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim())
  if (!m) return `rgba(148, 163, 184, ${alpha})`
  const r = parseInt(m[1], 16)
  const g = parseInt(m[2], 16)
  const b = parseInt(m[3], 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}