/** Spatial media annotation types, coordinate normalization, Share-with-AI Markdown builder, and bilingual UI strings. */
import type { Locale } from './i18n'
import { normalizeSwatches } from './palette'
import type { Post } from './types'

export type AnnotationShape = 'pin' | 'rect' | 'wave'
export type AnnotationTool = 'browse' | AnnotationShape

export interface MediaAnnotation {
  id: string
  post_id: string
  media_position: number
  shape: AnnotationShape
  x: number
  y: number
  w: number
  h: number
  text: string
  color?: string | null
  created_at?: string
  updated_at?: string
}

export interface AnnotationCreatePayload {
  media_position: number
  shape: AnnotationShape
  x: number
  y: number
  w?: number
  h?: number
  text?: string
  color?: string
}

export interface AnnotationPatchPayload {
  media_position?: number
  shape?: AnnotationShape
  x?: number
  y?: number
  w?: number
  h?: number
  text?: string
  color?: string
}

export interface NormalizedPoint {
  x: number
  y: number
}

export interface NormalizedBox {
  x: number
  y: number
  w: number
  h: number
}

export const DEFAULT_ANNOTATION_COLOR = '#ffffff'

export const ANNOTATION_COLORS: readonly { hex: string; labelEn: string; labelZh: string }[] = [
  { hex: '#ffffff', labelEn: 'White', labelZh: '纯白' },
  { hex: '#a3e635', labelEn: 'Lime', labelZh: '荧光绿' },
  { hex: '#38bdf8', labelEn: 'Sky', labelZh: '天蓝' },
  { hex: '#fbbf24', labelEn: 'Amber', labelZh: '琥珀黄' },
  { hex: '#fb7185', labelEn: 'Rose', labelZh: '珊瑚粉' },
]

export const MIN_DRAG_EXTENT = 0.018

/** Clamp any number into the normalized [0, 1] coordinate range. */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

/** Round normalized coordinate cleanly to avoid floating-point noise in payloads. */
export function roundCoord(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(clamp01(value) * factor) / factor
}

/** Normalize raw coordinates for a given shape so x, y, w, h stay in [0, 1] with x+w <= 1 and y+h <= 1. */
export function normalizeAnnotationCoords(
  shape: AnnotationShape,
  raw: { x: number; y: number; w?: number; h?: number },
): NormalizedBox {
  const rawX = Number.isFinite(raw.x) ? raw.x : 0
  const rawY = Number.isFinite(raw.y) ? raw.y : 0
  const rawW = Number.isFinite(raw.w ?? 0) ? (raw.w ?? 0) : 0
  const rawH = Number.isFinite(raw.h ?? 0) ? (raw.h ?? 0) : 0

  if (shape === 'pin') {
    return {
      x: roundCoord(rawX),
      y: roundCoord(rawY),
      w: 0,
      h: 0,
    }
  }

  if (shape === 'rect') {
    const x1 = clamp01(Math.min(rawX, rawX + rawW))
    const x2 = clamp01(Math.max(rawX, rawX + rawW))
    const y1 = clamp01(Math.min(rawY, rawY + rawH))
    const y2 = clamp01(Math.max(rawY, rawY + rawH))
    const x = roundCoord(x1)
    const y = roundCoord(y1)
    const w = roundCoord(Math.min(1 - x, Math.max(0, x2 - x1)))
    const h = roundCoord(Math.min(1 - y, Math.max(0, y2 - y1)))
    return { x, y, w, h }
  }

  // Wave: supports horizontal or downward diagonal span within [0, 1] bounds.
  const startX = rawW < 0 ? rawX + rawW : rawX
  const endX = rawW < 0 ? rawX : rawX + rawW
  const startY = rawW < 0 ? rawY + rawH : rawY
  const endY = rawW < 0 ? rawY : rawY + rawH

  const cx1 = clamp01(startX)
  const cx2 = clamp01(endX)
  const cy1 = clamp01(startY)
  const cy2 = clamp01(endY)

  const x = roundCoord(cx1)
  const w = roundCoord(Math.min(1 - x, Math.max(0, cx2 - cx1)))
  const deltaY = cy2 - cy1

  // Snap nearly horizontal drags to crisp horizontal wave; keep positive diagonal slope within y+h <= 1.
  if (deltaY >= 0.025) {
    const y = roundCoord(cy1)
    const h = roundCoord(Math.min(1 - y, deltaY))
    return { x, y, w, h }
  }
  const y = roundCoord(Math.abs(deltaY) < 0.025 ? cy1 : (cy1 + cy2) / 2)
  return { x, y, w, h: 0 }
}

/** Normalize a pointer drag gesture (start -> end) into shape coordinates. */
export function normalizeDragShape(
  shape: AnnotationShape,
  start: NormalizedPoint,
  end: NormalizedPoint,
): NormalizedBox {
  if (shape === 'pin') {
    return normalizeAnnotationCoords('pin', { x: start.x, y: start.y, w: 0, h: 0 })
  }
  return normalizeAnnotationCoords(shape, {
    x: start.x,
    y: start.y,
    w: end.x - start.x,
    h: end.y - start.y,
  })
}

/** Build a smooth sinusoidal/quadratic wave SVG path in pixel coordinates between (x1, y1) and (x2, y2). */
export function buildWavePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  amplitude = 4.2,
  wavelength = 14,
): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const length = Math.hypot(dx, dy)
  if (!Number.isFinite(length) || length < 1) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)}`
  }

  const halfWaves = Math.max(2, Math.round(length / (wavelength / 2)))
  const ux = dx / length
  const uy = dy / length
  // Perpendicular unit vector
  const nx = -uy
  const ny = ux

  const parts: string[] = [`M ${x1.toFixed(1)} ${y1.toFixed(1)}`]
  const segLen = length / halfWaves

  for (let i = 0; i < halfWaves; i++) {
    const midDist = (i + 0.5) * segLen
    const endDist = (i + 1) * segLen
    const sign = i % 2 === 0 ? -1 : 1
    const cpx = x1 + ux * midDist + nx * amplitude * sign
    const cpy = y1 + uy * midDist + ny * amplitude * sign
    const ex = x1 + ux * endDist
    const ey = y1 + uy * endDist
    parts.push(`Q ${cpx.toFixed(1)} ${cpy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`)
  }
  return parts.join(' ')
}

function pct(v: number): string {
  return `${Math.round(clamp01(v) * 100)}%`
}

/** Format a human-readable coordinate region label for an annotation. */
export function formatAnnotationRegion(
  ann: Pick<MediaAnnotation, 'shape' | 'x' | 'y' | 'w' | 'h' | 'media_position'>,
  locale: Locale = 'en',
  showImageIndex = true,
): string {
  const s = getAnnotationStrings(locale)
  const shapeLabel =
    ann.shape === 'rect'
      ? s.shapeRect
      : ann.shape === 'wave'
        ? s.shapeWave
        : s.shapePin

  let coords: string
  if (ann.shape === 'rect') {
    coords = `(${pct(ann.x)}, ${pct(ann.y)} → ${pct(ann.x + ann.w)}, ${pct(ann.y + ann.h)})`
  } else if (ann.shape === 'wave') {
    coords = `(${pct(ann.x)}, ${pct(ann.y)} — ${pct(ann.x + ann.w)}, ${pct(ann.y + ann.h)})`
  } else {
    coords = `(${pct(ann.x)}, ${pct(ann.y)})`
  }

  if (!showImageIndex) return `${shapeLabel} ${coords}`
  const imgPrefix = locale === 'zh' ? `图 ${ann.media_position + 1}` : `Image #${ann.media_position + 1}`
  return `${imgPrefix} · ${shapeLabel} ${coords}`
}

/** Collect deduplicated normalized HEX swatches across explicit overrides and post media items. */
export function collectPostSwatches(post: Post, explicitSwatches?: string[] | null): string[] {
  const raw: string[] = []
  if (explicitSwatches?.length) raw.push(...explicitSwatches)
  for (const m of post.media ?? []) {
    if (m.swatches?.length) raw.push(...m.swatches)
  }
  for (const m of post.images ?? []) {
    if (m.swatches?.length) raw.push(...m.swatches)
  }
  return normalizeSwatches(raw)
}

export interface ShareWithAiInput {
  post: Post
  annotations: MediaAnnotation[]
  swatches?: string[] | null
  locale?: Locale
  noteOverride?: string
}

/** Build structured Markdown summarizing a post, its overall note, spatial annotations, VLM caption, and palette for pasting into an AI assistant. */
export function buildShareWithAiMarkdown({
  post,
  annotations,
  swatches,
  locale = 'en',
  noteOverride,
}: ShareWithAiInput): string {
  const isZh = locale === 'zh'
  const lines: string[] = []

  lines.push(isZh ? '# Keptra 视觉参考上下文' : '# Keptra Visual Reference')
  lines.push('')

  const authorHandle = post.author_handle ? `@${post.author_handle.replace(/^@/, '')}` : ''
  const authorDisplay =
    post.author_name && authorHandle
      ? `${post.author_name} (${authorHandle})`
      : post.author_name || authorHandle || (isZh ? '未知作者' : 'Unknown')

  lines.push(`- **${isZh ? '作者' : 'Author'}**: ${authorDisplay}`)
  if (post.url) {
    lines.push(`- **${isZh ? '原帖链接' : 'Source URL'}**: ${post.url}`)
  }
  if (post.created_at) {
    lines.push(`- **${isZh ? '发布时间' : 'Published'}**: ${post.created_at}`)
  }
  if (post.tags?.length) {
    lines.push(`- **${isZh ? '标签' : 'Tags'}**: ${post.tags.join(', ')}`)
  }

  const trimmedText = (post.text ?? '').trim()
  if (trimmedText) {
    lines.push('')
    lines.push(isZh ? '## 原帖正文' : '## Original Post')
    lines.push(trimmedText)
  }

  const trimmedCaption = (post.visual_caption ?? '').trim()
  if (trimmedCaption) {
    lines.push('')
    lines.push(isZh ? '## AI 视觉摘要' : '## AI Visual Summary')
    lines.push(trimmedCaption)
  }

  const effectiveNote = (noteOverride !== undefined ? noteOverride : (post.note ?? '')).trim()
  if (effectiveNote) {
    lines.push('')
    lines.push(isZh ? '## 为什么收藏这条' : '## Overall Note')
    lines.push(effectiveNote)
  }

  if (annotations.length > 0) {
    const sorted = [...annotations].sort((a, b) => {
      if (a.media_position !== b.media_position) return a.media_position - b.media_position
      return (a.created_at ?? '').localeCompare(b.created_at ?? '')
    })
    lines.push('')
    lines.push(isZh ? '## 图文局部标注' : '## Spatial Annotations')
    for (let i = 0; i < sorted.length; i++) {
      const ann = sorted[i]
      const region = formatAnnotationRegion(ann, locale, true)
      const body = ann.text.trim() || (isZh ? '（无文字批注）' : '(No note text)')
      lines.push(`${i + 1}. **[${region}]** ${body}`)
    }
  }

  const palette = collectPostSwatches(post, swatches)
  if (palette.length > 0) {
    lines.push('')
    lines.push(isZh ? '## 主色板 (HEX)' : '## Color Palette (HEX)')
    lines.push(palette.map((hex) => `\`${hex}\``).join(' · '))
  }

  return lines.join('\n')
}

export interface AnnotationStrings {
  toolBarAria: string
  toolBrowse: string
  toolPin: string
  toolRect: string
  toolWave: string
  shapePin: string
  shapeRect: string
  shapeWave: string
  hintPin: string
  hintRect: string
  hintWave: string
  colorPickerAria: string
  whySaveTitle: string
  whySavePlaceholder: string
  saveShortcutHint: string
  spatialNotesTitle: string
  spatialNotesEmpty: string
  spatialNotesSyncHint: string
  annotationPlaceholder: string
  emptyAnnotationLabel: string
  editAnnotationAria: string
  deleteAnnotationAria: string
  saveAnnotationAria: string
  cancelEditAria: string
  shareWithAi: string
  shareWithAiCopied: string
  shareWithAiToast: string
  shareWithAiFailed: string
  loadAnnotationsFailed: string
  createAnnotationFailed: string
  updateAnnotationFailed: string
  deleteAnnotationFailed: string
  viewStack: string
  viewFocus: string
  frameBadge: (index: number, total: number) => string
  imageChip: (index: number) => string
  postContentHeading: string
  quickPinCta: string
}

const STRINGS_EN: AnnotationStrings = {
  toolBarAria: 'Spatial annotation tools',
  toolBrowse: 'Browse',
  toolPin: 'Pin',
  toolRect: 'Rect',
  toolWave: 'Wave',
  shapePin: 'Pin',
  shapeRect: 'Rect',
  shapeWave: 'Wave',
  hintPin: 'Click anywhere on the media to place a pin · Esc to browse',
  hintRect: 'Drag on the media to frame a region · Esc to browse',
  hintWave: 'Drag horizontally or diagonally to draw a wave · Esc to browse',
  colorPickerAria: 'Annotation stroke color',
  whySaveTitle: 'Why this save?',
  whySavePlaceholder: 'Capture why this stood out — layout rhythm, color, typography, or motion…',
  saveShortcutHint: '⌘/Ctrl+Enter to save',
  spatialNotesTitle: 'Spatial Annotations',
  spatialNotesEmpty: 'Pick Pin, Rect, or Wave on the media to mark specific visual details.',
  spatialNotesSyncHint: 'Hover or click any note to highlight its region on the media',
  annotationPlaceholder: 'Describe what stands out in this region…',
  emptyAnnotationLabel: 'Untitled annotation — click to add note',
  editAnnotationAria: 'Edit annotation',
  deleteAnnotationAria: 'Delete annotation',
  saveAnnotationAria: 'Save annotation',
  cancelEditAria: 'Cancel editing',
  shareWithAi: 'Share with your AI',
  shareWithAiCopied: 'Copied for AI',
  shareWithAiToast: 'Copied structured Markdown context for AI',
  shareWithAiFailed: 'Failed to copy AI context',
  loadAnnotationsFailed: 'Unable to load spatial annotations',
  createAnnotationFailed: 'Failed to create annotation',
  updateAnnotationFailed: 'Failed to save annotation',
  deleteAnnotationFailed: 'Failed to delete annotation',
  viewStack: 'Vertical stack',
  viewFocus: 'Focus view',
  frameBadge: (index, total) => `${index} / ${total}`,
  imageChip: (index) => `Img ${index}`,
  postContentHeading: 'Original post & metadata',
  quickPinCta: 'Add Pin',
}

const STRINGS_ZH: AnnotationStrings = {
  toolBarAria: '图文局部标注工具',
  toolBrowse: '浏览',
  toolPin: '图钉',
  toolRect: '框选',
  toolWave: '波浪线',
  shapePin: '图钉',
  shapeRect: '框选',
  shapeWave: '波浪线',
  hintPin: '在画面任意位置单击放置图钉 · Esc 返回浏览',
  hintRect: '按住拖拽框选局部区域 · Esc 返回浏览',
  hintWave: '按住水平或斜向拖拽绘制波浪标记 · Esc 返回浏览',
  colorPickerAria: '标注线条颜色',
  whySaveTitle: '为什么收藏这条？',
  whySavePlaceholder: '写下这条灵感的整体亮点、排版节奏、配色或可复用思路…',
  saveShortcutHint: '⌘/Ctrl+Enter 保存',
  spatialNotesTitle: '局部标注',
  spatialNotesEmpty: '使用左侧 图钉 / 框选 / 波浪线 工具，在画面具体局部做标记。',
  spatialNotesSyncHint: '悬停或点击上方标注，左侧画面对应区域实时联动高亮',
  annotationPlaceholder: '输入这处细节的批注或拆解…',
  emptyAnnotationLabel: '未填写批注，点击输入内容',
  editAnnotationAria: '编辑标注',
  deleteAnnotationAria: '删除标注',
  saveAnnotationAria: '保存标注',
  cancelEditAria: '取消编辑',
  shareWithAi: '发给我的 AI',
  shareWithAiCopied: '已复制标注上下文',
  shareWithAiToast: '已复制结构化 Markdown，可直接粘贴给 AI',
  shareWithAiFailed: '复制 AI 上下文失败',
  loadAnnotationsFailed: '加载局部标注失败',
  createAnnotationFailed: '创建标注失败',
  updateAnnotationFailed: '保存标注失败',
  deleteAnnotationFailed: '删除标注失败',
  viewStack: '多图竖排',
  viewFocus: '单图缩放',
  frameBadge: (index, total) => `${index} / ${total}`,
  imageChip: (index) => `图 ${index}`,
  postContentHeading: '原帖内容与元信息',
  quickPinCta: '添加图钉',
}

export function getAnnotationStrings(locale: Locale): AnnotationStrings {
  return locale === 'zh' ? STRINGS_ZH : STRINGS_EN
}
