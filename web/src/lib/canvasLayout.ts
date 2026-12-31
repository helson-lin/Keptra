/** Pure 2D spatial layout, color/tag clustering, and viewport culling for CanvasView. */

import { pickDefaultActiveSwatch } from './palette'
import type { CanvasNode, Post } from './types'

export const CANVAS_CARD_WIDTH = 204
export const CANVAS_TEXT_CARD_WIDTH = 216
export const CANVAS_CARD_MIN_HEIGHT = 132
export const CANVAS_CARD_MAX_HEIGHT = 296
export const CANVAS_ZOOM_MIN = 0.35
export const CANVAS_ZOOM_MAX = 2.0

export interface CanvasPoint {
  x: number
  y: number
}

export interface CanvasRect {
  x: number
  y: number
  width: number
  height: number
}

export interface CanvasClusterGroup {
  key: string
  labelEn: string
  labelZh: string
  swatch?: string
  x: number
  y: number
  count: number
}

export interface CanvasClusterLayout {
  positions: Record<string, CanvasPoint>
  groups: CanvasClusterGroup[]
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(CANVAS_ZOOM_MAX, Math.max(CANVAS_ZOOM_MIN, zoom))
}

export function screenToWorld(
  screenX: number,
  screenY: number,
  pan: CanvasPoint,
  zoom: number,
): CanvasPoint {
  const safeZoom = clampZoom(zoom)
  return {
    x: (screenX - pan.x) / safeZoom,
    y: (screenY - pan.y) / safeZoom,
  }
}

export function getCardSize(
  post: Pick<Post, 'width' | 'height' | 'media' | 'media_kind'>,
): { width: number; height: number } {
  const firstMedia = (post.media ?? []).find(
    (m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'gif',
  )
  if (!firstMedia) {
    return { width: CANVAS_TEXT_CARD_WIDTH, height: 172 }
  }
  const w = firstMedia.width ?? post.width ?? 0
  const h = firstMedia.height ?? post.height ?? 0
  if (w > 0 && h > 0) {
    const ratio = h / w
    // Organic moodboard sizing: landscape cards breathe wider, portraits stay sleek and tall.
    const width =
      ratio <= 0.72
        ? 252
        : ratio <= 0.9
          ? 226
          : ratio >= 1.25
            ? 178
            : CANVAS_CARD_WIDTH
    const computed = Math.round(width * ratio)
    return {
      width,
      height: Math.min(CANVAS_CARD_MAX_HEIGHT, Math.max(CANVAS_CARD_MIN_HEIGHT, computed)),
    }
  }
  return { width: CANVAS_CARD_WIDTH, height: 224 }
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { h: 0, s: 0, l: 0.5 }
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
  else if (max === g) h = ((b - r) / d + 2) * 60
  else h = ((r - g) / d + 4) * 60
  return { h, s, l }
}

interface ColorBucketMeta {
  key: string
  labelEn: string
  labelZh: string
  order: number
  swatch: string
}

const COLOR_BUCKETS: Record<string, ColorBucketMeta> = {
  warm: { key: 'warm', labelEn: 'Warm & Crimson', labelZh: '暖红 · 橙色系', order: 0, swatch: '#ea580c' },
  gold: { key: 'gold', labelEn: 'Amber & Lime', labelZh: '琥珀 · 黄绿色系', order: 1, swatch: '#eab308' },
  green: { key: 'green', labelEn: 'Emerald & Teal', labelZh: '翠绿 · 青色系', order: 2, swatch: '#16a34a' },
  blue: { key: 'blue', labelEn: 'Sky & Cobalt', labelZh: '天蓝 · 钴蓝色系', order: 3, swatch: '#2563eb' },
  violet: { key: 'violet', labelEn: 'Violet & Rose', labelZh: '紫罗兰 · 玫粉色系', order: 4, swatch: '#7c3aed' },
  dark: { key: 'dark', labelEn: 'Dark & Charcoal', labelZh: '深炭 · 暗黑系', order: 5, swatch: '#18181b' },
  light: { key: 'light', labelEn: 'Light & Minimal', labelZh: '浅白 · 极简中性', order: 6, swatch: '#d4d4d8' },
  other: { key: 'other', labelEn: 'Unanalyzed / Text', labelZh: '文字与未分析', order: 7, swatch: '#71717a' },
}

export function extractDominantSwatch(post: Pick<Post, 'media'>): string | null {
  for (const m of post.media ?? []) {
    const picked = pickDefaultActiveSwatch(m.swatches)
    if (picked) return picked
  }
  return null
}

export function getPostColorBucket(post: Pick<Post, 'media'>): ColorBucketMeta {
  const hex = extractDominantSwatch(post)
  if (!hex) return COLOR_BUCKETS.other
  const { h, s, l } = hexToHsl(hex)
  if (s < 0.14 || l < 0.14 || l > 0.9) {
    return l < 0.42 ? COLOR_BUCKETS.dark : COLOR_BUCKETS.light
  }
  if (h >= 335 || h < 45) return COLOR_BUCKETS.warm
  if (h < 95) return COLOR_BUCKETS.gold
  if (h < 175) return COLOR_BUCKETS.green
  if (h < 252) return COLOR_BUCKETS.blue
  return COLOR_BUCKETS.violet
}

interface BucketEntry {
  key: string
  labelEn: string
  labelZh: string
  swatch?: string
  items: Post[]
}

function packClusterGroups(buckets: BucketEntry[]): CanvasClusterLayout {
  const positions: Record<string, CanvasPoint> = {}
  const groups: CanvasClusterGroup[] = []

  const CARD_GAP_X = 24
  const CARD_GAP_Y = 24
  const CLUSTER_GAP_X = 120
  const CLUSTER_GAP_Y = 120
  const HEADER_OFFSET = 38
  const MAX_CLUSTERS_PER_ROW = 3

  let cursorX = 80
  let cursorY = 96
  let rowMaxHeight = 0
  let colIndex = 0

  for (const bucket of buckets) {
    if (bucket.items.length === 0) continue

    const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(bucket.items.length))))
    const colHeights = new Array<number>(cols).fill(0)
    const colWidths = new Array<number>(cols).fill(CANVAS_CARD_WIDTH)

    const placements: { id: string; col: number; localY: number; w: number; h: number }[] = []

    for (const post of bucket.items) {
      const size = getCardSize(post)
      // Place into shortest column for tight, zero-overlap masonry clustering
      let targetCol = 0
      for (let c = 1; c < cols; c++) {
        if (colHeights[c] < colHeights[targetCol]) targetCol = c
      }
      const localY = colHeights[targetCol]
      placements.push({
        id: post.id,
        col: targetCol,
        localY,
        w: size.width,
        h: size.height,
      })
      colWidths[targetCol] = Math.max(colWidths[targetCol], size.width)
      colHeights[targetCol] = localY + size.height + CARD_GAP_Y
    }

    const colOffsets: number[] = []
    let accX = 0
    for (let c = 0; c < cols; c++) {
      colOffsets.push(accX)
      accX += colWidths[c] + CARD_GAP_X
    }
    const clusterWidth = Math.max(CANVAS_CARD_WIDTH, accX - CARD_GAP_X)
    const clusterHeight = Math.max(180, ...colHeights) - CARD_GAP_Y + HEADER_OFFSET

    groups.push({
      key: bucket.key,
      labelEn: bucket.labelEn,
      labelZh: bucket.labelZh,
      swatch: bucket.swatch,
      x: cursorX,
      y: cursorY,
      count: bucket.items.length,
    })

    for (const p of placements) {
      positions[p.id] = {
        x: Math.round(cursorX + colOffsets[p.col]),
        y: Math.round(cursorY + HEADER_OFFSET + p.localY),
      }
    }

    rowMaxHeight = Math.max(rowMaxHeight, clusterHeight)
    colIndex += 1
    if (colIndex >= MAX_CLUSTERS_PER_ROW) {
      colIndex = 0
      cursorX = 80
      cursorY += rowMaxHeight + CLUSTER_GAP_Y
      rowMaxHeight = 0
    } else {
      cursorX += clusterWidth + CLUSTER_GAP_X
    }
  }

  return { positions, groups }
}

/** Cluster posts spatially by dominant media swatch hue & lightness. */
export function clusterByColor(posts: readonly Post[]): CanvasClusterLayout {
  const map = new Map<string, { meta: ColorBucketMeta; items: Post[] }>()
  for (const post of posts) {
    const meta = getPostColorBucket(post)
    const entry = map.get(meta.key)
    if (entry) entry.items.push(post)
    else map.set(meta.key, { meta, items: [post] })
  }
  const ordered = Array.from(map.values())
    .sort((a, b) => a.meta.order - b.meta.order)
    .map(({ meta, items }) => ({
      key: meta.key,
      labelEn: meta.labelEn,
      labelZh: meta.labelZh,
      swatch: meta.swatch,
      items,
    }))
  return packClusterGroups(ordered)
}

/** Cluster posts spatially by primary tag (untagged posts grouped last). */
export function clusterByTag(
  posts: readonly Post[],
  tagColor?: (name: string) => string | undefined,
): CanvasClusterLayout {
  const map = new Map<string, Post[]>()
  for (const post of posts) {
    const key = post.tags && post.tags.length > 0 ? post.tags[0] : '__untagged__'
    const list = map.get(key)
    if (list) list.push(post)
    else map.set(key, [post])
  }
  const ordered = Array.from(map.entries())
    .sort(([aKey, aItems], [bKey, bItems]) => {
      if (aKey === '__untagged__') return 1
      if (bKey === '__untagged__') return -1
      if (bItems.length !== aItems.length) return bItems.length - aItems.length
      return aKey.localeCompare(bKey)
    })
    .map(([key, items]) => ({
      key,
      labelEn: key === '__untagged__' ? 'Untagged' : key,
      labelZh: key === '__untagged__' ? '未归类' : key,
      swatch: key === '__untagged__' ? '#71717a' : (tagColor?.(key) ?? '#52525b'),
      items,
    }))
  return packClusterGroups(ordered)
}

/** Merge auto-clustered initial layout with server-persisted node coordinates. */
export function computeInitialCanvasPositions(
  posts: readonly Post[],
  savedNodes: readonly CanvasNode[],
  mode: 'color' | 'tag' = 'color',
  tagColor?: (name: string) => string | undefined,
): {
  positions: Record<string, CanvasPoint & { z_index: number }>
  groups: CanvasClusterGroup[]
} {
  const auto = mode === 'tag' ? clusterByTag(posts, tagColor) : clusterByColor(posts)
  const savedMap = new Map<string, CanvasNode>()
  for (const node of savedNodes) {
    savedMap.set(node.post_id, node)
  }

  const positions: Record<string, CanvasPoint & { z_index: number }> = {}
  posts.forEach((post, index) => {
    const saved = savedMap.get(post.id)
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      positions[post.id] = {
        x: saved.x,
        y: saved.y,
        z_index: saved.z_index ?? index,
      }
    } else {
      const pt = auto.positions[post.id] ?? { x: 80 + (index % 4) * 240, y: 120 + Math.floor(index / 4) * 260 }
      positions[post.id] = {
        x: pt.x,
        y: pt.y,
        z_index: index,
      }
    }
  })

  return { positions, groups: auto.groups }
}

/** Filter rectangles intersecting the visible world viewport (+ overscan margin). */
export function cullVisibleRects<T extends CanvasRect>(
  items: readonly T[],
  viewport: CanvasRect,
  margin = 260,
): T[] {
  const minX = viewport.x - margin
  const minY = viewport.y - margin
  const maxX = viewport.x + viewport.width + margin
  const maxY = viewport.y + viewport.height + margin

  return items.filter(
    (item) =>
      item.x + item.width >= minX &&
      item.x <= maxX &&
      item.y + item.height >= minY &&
      item.y <= maxY,
  )
}

/** Axis-aligned rectangle intersection test (used for marquee multi-select). */
export function rectsIntersect(a: CanvasRect, b: CanvasRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

/** Compute pan and zoom to neatly fit all world-space rects inside the viewport. */
export function computeFitViewport(
  rects: readonly CanvasRect[],
  viewportWidth: number,
  viewportHeight: number,
  padding = 72,
): { pan: CanvasPoint; zoom: number } {
  if (rects.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { pan: { x: 0, y: 0 }, zoom: 1 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const r of rects) {
    if (r.x < minX) minX = r.x
    if (r.y < minY) minY = r.y
    if (r.x + r.width > maxX) maxX = r.x + r.width
    if (r.y + r.height > maxY) maxY = r.y + r.height
  }
  const contentW = Math.max(1, maxX - minX)
  const contentH = Math.max(1, maxY - minY)
  const availW = Math.max(120, viewportWidth - padding * 2)
  const availH = Math.max(120, viewportHeight - padding * 2)
  const rawZoom = Math.min(availW / contentW, availH / contentH, 1.1)
  const zoom = Number(clampZoom(rawZoom).toFixed(3))
  const panX = Math.round((viewportWidth - contentW * zoom) / 2 - minX * zoom)
  const panY = Math.round((viewportHeight - contentH * zoom) / 2 - minY * zoom)
  return { pan: { x: panX, y: panY }, zoom }
}
