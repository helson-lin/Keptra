/** Pure 3D Z-axis layout, focal blur/opacity, and ±24 window culling math for DepthView. */
import type { Locale } from './i18n'
import type { Post } from './types'

export const DEPTH_STEP = 110
export const DEPTH_FOCAL_Z = 40
export const DEPTH_MAX_BLUR = 6
export const DEPTH_WINDOW_RADIUS = 24
export const DEPTH_MIN_OFFSET = -120

const GOLDEN_ANGLE = 2.399963229728653 // ~137.508 deg in radians

export interface DepthVisualState {
  blur: number
  opacity: number
  scale: number
  zIndex: number
  interactive: boolean
  isFocal: boolean
}

export interface DepthCardLayout {
  post: Post
  index: number
  x: number
  y: number
  baseZ: number
  z: number
  width: number
  aspectRatio: number
  visual: DepthVisualState
}

export interface DepthSceneResult {
  cards: DepthCardLayout[]
  focusIndex: number
  minOffset: number
  maxOffset: number
  totalCount: number
}

export interface DepthSceneOptions {
  viewportWidth?: number
  viewportHeight?: number
  reducedMotion?: boolean
  windowRadius?: number
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  if (value < min) return min
  if (value > max) return max
  return value
}

/** Deterministic unit hash in [-1, 1] derived from a post ID so card offsets never flicker across renders. */
export function hashPostId(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 2001) / 1000 - 1
}

/** Compute inclusive Z-axis offset bounds for a given post count. */
export function getDepthBounds(count: number): { minOffset: number; maxOffset: number } {
  if (count <= 0) return { minOffset: 0, maxOffset: 0 }
  const maxOffset = Math.max(240, (count - 1) * DEPTH_STEP)
  return { minOffset: DEPTH_MIN_OFFSET, maxOffset }
}

/** Clamp a Z-axis depth offset cleanly within valid bounds for the current post list. */
export function clampDepthOffset(offset: number, count: number): number {
  const { minOffset, maxOffset } = getDepthBounds(count)
  return Math.round(clamp(offset, minOffset, maxOffset))
}

/** Compute focal-distance blur (0..6px), opacity (0..1), flat scale, and interactivity for a Z coordinate. */
export function computeDepthVisuals(z: number, reducedMotion = false): DepthVisualState {
  const distance = Math.abs(z - DEPTH_FOCAL_Z)
  const isFocal = distance <= DEPTH_STEP * 0.52

  if (reducedMotion) {
    const behindFade = z > 220 ? clamp(1 - (z - 220) / 120, 0, 1) : 1
    const distFade = clamp(1 - Math.max(0, distance - 60) / 1500, 0.18, 1)
    const opacity = Number((behindFade * distFade).toFixed(3))
    const scale = Number(clamp(1 - (DEPTH_FOCAL_Z - z) / 1500, 0.52, 1.16).toFixed(3))
    return {
      blur: 0,
      opacity,
      scale,
      zIndex: Math.round(z + 10000),
      interactive: z <= 260 && opacity > 0.15,
      isFocal,
    }
  }

  // Sharp focal deadzone around DEPTH_FOCAL_Z, then smooth blur capped strictly at 6px.
  const blur =
    distance <= 68
      ? 0
      : Number(clamp(((distance - 68) / 560) * DEPTH_MAX_BLUR, 0, DEPTH_MAX_BLUR).toFixed(2))

  // Cards flying past the viewer lens fade quickly; distant cards gently recede with clean airiness.
  const opacity =
    z > 220
      ? Number(clamp(1 - (z - 220) / 120, 0, 1).toFixed(3))
      : Number(clamp(1 - Math.max(0, distance - 60) / 1650, 0.12, 1).toFixed(3))

  return {
    blur,
    opacity,
    scale: 1,
    zIndex: Math.round(z + 10000),
    interactive: z <= 275 && opacity > 0.14,
    isFocal,
  }
}

function resolveCardAspect(post: Post): number {
  const media = (post.media ?? []).find(
    (m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'gif',
  )
  const w = media?.width || post.width || 0
  const h = media?.height || post.height || 0
  if (w > 0 && h > 0) {
    return Number(clamp(w / h, 0.65, 1.65).toFixed(3))
  }
  return 0.85
}

/** Deterministic anti-occlusion 3D position for a post at a given index in the Z-axis tunnel. */
export function computeCardPosition(
  post: Post,
  index: number,
  viewportWidth = 1120,
  viewportHeight = 680,
): { x: number; y: number; baseZ: number; width: number; aspectRatio: number } {
  const spreadX = clamp((viewportWidth - 180) / 960, 0.38, 1.18)
  const spreadY = clamp((viewportHeight - 140) / 560, 0.45, 1.15)
  const cardScale = clamp(viewportWidth / 1080, 0.68, 1.08)

  const jitter = hashPostId(post.id)
  const aspectRatio = resolveCardAspect(post)
  const baseWidth = aspectRatio > 1.2 ? 246 : aspectRatio < 0.8 ? 196 : 218
  const width = Math.round(baseWidth * cardScale)
  const baseZ = DEPTH_FOCAL_Z - index * DEPTH_STEP

  // Hero front card sits cleanly near center so the initial focal frame is immediately balanced.
  if (index === 0) {
    return {
      x: Math.round(jitter * 14),
      y: Math.round(-10 + jitter * 8),
      baseZ,
      width,
      aspectRatio,
    }
  }

  // Golden-angle spiral alternating across 3 wider radial bands creates an airy Z-corridor around center.
  const band = (index - 1) % 3
  const bandRadiiX = [265, 420, 345]
  const bandRadiiY = [142, 218, 180]
  const theta = index * GOLDEN_ANGLE + jitter * 0.22

  const rx = bandRadiiX[band] * spreadX
  const ry = bandRadiiY[band] * spreadY

  const x = Math.round(Math.cos(theta) * rx)
  const y = Math.round(Math.sin(theta) * ry)

  return { x, y, baseZ, width, aspectRatio }
}

/** Compute only the visible ±windowRadius cards around the current Z focal index (default ±24 -> max 49 cards). */
export function computeVisibleDepthCards(
  posts: Post[],
  depthOffset: number,
  options: DepthSceneOptions = {},
): DepthSceneResult {
  const totalCount = posts.length
  const { minOffset, maxOffset } = getDepthBounds(totalCount)

  if (totalCount === 0) {
    return {
      cards: [],
      focusIndex: 0,
      minOffset,
      maxOffset,
      totalCount: 0,
    }
  }

  const viewportWidth = options.viewportWidth ?? 1120
  const viewportHeight = options.viewportHeight ?? 680
  const reducedMotion = options.reducedMotion ?? false
  const windowRadius = Math.max(0, Math.floor(options.windowRadius ?? DEPTH_WINDOW_RADIUS))

  const clampedOffset = clampDepthOffset(depthOffset, totalCount)
  const focusIndex = clamp(Math.round(clampedOffset / DEPTH_STEP), 0, totalCount - 1)
  const startIndex = Math.max(0, focusIndex - windowRadius)
  const endIndex = Math.min(totalCount - 1, focusIndex + windowRadius)

  const cards: DepthCardLayout[] = []
  for (let i = startIndex; i <= endIndex; i++) {
    const post = posts[i]
    const pos = computeCardPosition(post, i, viewportWidth, viewportHeight)
    const z = pos.baseZ + clampedOffset
    const visual = computeDepthVisuals(z, reducedMotion)
    cards.push({
      post,
      index: i,
      x: pos.x,
      y: pos.y,
      baseZ: pos.baseZ,
      z,
      width: pos.width,
      aspectRatio: pos.aspectRatio,
      visual,
    })
  }

  return {
    cards,
    focusIndex,
    minOffset,
    maxOffset,
    totalCount,
  }
}

/** Check whether the host environment prefers reduced motion. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Format numeric Z depth offset for the floating HUD (e.g. "+120m", "0m", "-60m"). */
export function formatDepthMeters(offset: number): string {
  const rounded = Math.round(Number.isFinite(offset) ? offset : 0)
  return `${rounded > 0 ? '+' : ''}${rounded}m`
}

export interface DepthStrings {
  stageAria: string
  hudLabel: string
  sliderAria: string
  resetTitle: string
  scrollHint: string
  reducedMotionBadge: string
  emptyTitle: string
  emptyDesc: string
  openPostAria: (author: string) => string
}

const DEPTH_EN: DepthStrings = {
  stageAria: '3D depth spatial view',
  hudLabel: 'Depth',
  sliderAria: 'Z-axis depth offset',
  resetTitle: 'Reset depth to 0m',
  scrollHint: 'Scroll to fly through · Click any card to inspect',
  reducedMotionBadge: 'Reduced motion',
  emptyTitle: 'No items in Depth space',
  emptyDesc: 'Archive posts or clear filters to explore your collection in 3D depth.',
  openPostAria: (author) => `Open post by ${author}`,
}

const DEPTH_ZH: DepthStrings = {
  stageAria: '3D 纵深空间视图',
  hudLabel: 'Z 轴穿梭',
  sliderAria: 'Z 轴纵深偏移',
  resetTitle: '复位到 0m',
  scrollHint: '滚轮或滑块前后穿梭 · 点击卡片进入详情',
  reducedMotionBadge: '减弱动态效果',
  emptyTitle: '纵深空间暂无内容',
  emptyDesc: '归档更多推文或清除筛选条件后，即可在 3D 纵深空间中漫游浏览。',
  openPostAria: (author) => `查看 ${author} 的收藏详情`,
}

export function getDepthStrings(locale: Locale): DepthStrings {
  return locale === 'zh' ? DEPTH_ZH : DEPTH_EN
}
