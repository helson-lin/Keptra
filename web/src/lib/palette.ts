/** Pure palette utilities, preset color catalog, and designer export formatters. */
import type { Locale } from './i18n'
import { publicUrl } from './publicBase'

const HEX_RE = /^#[0-9A-Fa-f]{6}$/
const RAW_HEX_RE = /^#?([0-9A-Fa-f]{6})$/

export interface PresetColor {
  key: string
  hex: string
  threshold: number
  labelZh: string
  labelEn: string
}

export const PRESET_COLORS: readonly PresetColor[] = [
  { key: 'crimson', hex: '#DC2626', threshold: 125, labelZh: '绯红', labelEn: 'Red' },
  { key: 'orange', hex: '#EA580C', threshold: 125, labelZh: '暖橙', labelEn: 'Orange' },
  { key: 'amber', hex: '#EAB308', threshold: 125, labelZh: '琥珀黄', labelEn: 'Yellow' },
  { key: 'emerald', hex: '#16A34A', threshold: 125, labelZh: '翠绿', labelEn: 'Green' },
  { key: 'teal', hex: '#0D9488', threshold: 125, labelZh: '青绿', labelEn: 'Teal' },
  { key: 'sky', hex: '#0284C7', threshold: 125, labelZh: '天蓝', labelEn: 'Sky' },
  { key: 'cobalt', hex: '#2563EB', threshold: 125, labelZh: '钴蓝', labelEn: 'Blue' },
  { key: 'violet', hex: '#7C3AED', threshold: 125, labelZh: '紫罗兰', labelEn: 'Purple' },
  { key: 'rose', hex: '#EC4899', threshold: 125, labelZh: '玫粉', labelEn: 'Pink' },
  { key: 'earth', hex: '#92400E', threshold: 125, labelZh: '焦糖棕', labelEn: 'Brown' },
  { key: 'charcoal', hex: '#18181B', threshold: 60, labelZh: '深炭黑', labelEn: 'Dark' },
  { key: 'ivory', hex: '#F4F4F5', threshold: 60, labelZh: '浅灰白', labelEn: 'Light' },
]

export function getPresetColorLabel(preset: PresetColor, locale: Locale): string {
  return locale === 'zh' ? preset.labelZh : preset.labelEn
}

export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const m = RAW_HEX_RE.exec(raw.trim())
  return m ? `#${m[1].toUpperCase()}` : null
}

export function normalizeSwatches(
  raw: readonly string[] | null | undefined,
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string' || !HEX_RE.test(item)) continue
    const upper = item.toUpperCase()
    if (!seen.has(upper)) {
      seen.add(upper)
      out.push(upper)
    }
  }
  return out
}

function rgbSaturation(hex: string): number {
  const r = Number.parseInt(hex.slice(1, 3), 16)
  const g = Number.parseInt(hex.slice(3, 5), 16)
  const b = Number.parseInt(hex.slice(5, 7), 16)
  const mx = Math.max(r, g, b)
  if (mx <= 0) return 0
  const mn = Math.min(r, g, b)
  return (mx - mn) / mx
}

/**
 * Picks the most visually distinctive default swatch (highest HSV saturation >= 0.12),
 * falling back to the middle tone for purely achromatic/grayscale palettes.
 */
export function pickDefaultActiveSwatch(
  raw: readonly string[] | null | undefined,
): string | null {
  const list = normalizeSwatches(raw)
  if (list.length === 0) return null
  let bestHex: string | null = null
  let bestSat = -1
  for (const hex of list) {
    const sat = rgbSaturation(hex)
    if (sat >= 0.12 && sat > bestSat) {
      bestSat = sat
      bestHex = hex
    }
  }
  return bestHex ?? list[Math.floor(list.length / 2)]
}

export function formatSwatchesAsCss(
  raw: readonly string[] | null | undefined,
  prefix = 'palette',
): string {
  const list = normalizeSwatches(raw)
  if (list.length === 0) return ''
  const lines = list.map((hex, i) => `  --${prefix}-${i + 1}: ${hex};`)
  return `:root {\n${lines.join('\n')}\n}`
}

export function formatSwatchesAsTailwind(
  raw: readonly string[] | null | undefined,
  prefix = 'palette',
): string {
  const list = normalizeSwatches(raw)
  if (list.length === 0) return ''
  const lines = list.map((hex, i) => `  --color-${prefix}-${i + 1}: ${hex};`)
  return `@theme {\n${lines.join('\n')}\n}`
}

export function formatSwatchesAsSvg(
  raw: readonly string[] | null | undefined,
  tileSize = 120,
): string {
  const list = normalizeSwatches(raw)
  if (list.length === 0) return ''
  const size = Math.max(16, Math.round(tileSize))
  const width = size * list.length
  const rects = list
    .map(
      (hex, i) =>
        `  <rect x="${i * size}" y="0" width="${size}" height="${size}" fill="${hex}" />`,
    )
    .join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${size}" width="${width}" height="${size}">\n${rects}\n</svg>`
}

const remoteSwatchCache = new Map<number, string[]>()

export function clearRemoteSwatchCache(): void {
  remoteSwatchCache.clear()
}

/**
 * Best-effort on-demand fetch for legacy media rows not yet backfilled.
 * Silently degrades to [] on 401/404/network errors without triggering auth handlers.
 */
export async function fetchMediaSwatchesQuiet(
  mediaId: number,
  signal?: AbortSignal,
): Promise<string[]> {
  const cached = remoteSwatchCache.get(mediaId)
  if (cached) return cached
  try {
    const res = await fetch(publicUrl(`/public/media/${encodeURIComponent(String(mediaId))}/swatches`), {
      signal,
    })
    if (!res.ok) return []
    const body = (await res.json()) as { swatches?: string[] }
    const cleaned = normalizeSwatches(body.swatches)
    if (cleaned.length > 0) {
      if (remoteSwatchCache.size >= 512) {
        const first = remoteSwatchCache.keys().next().value
        if (first !== undefined) remoteSwatchCache.delete(first)
      }
      remoteSwatchCache.set(mediaId, cleaned)
    }
    return cleaned
  } catch {
    return []
  }
}
