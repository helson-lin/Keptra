import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

import {
  buildWavePath,
  clamp01,
  DEFAULT_ANNOTATION_COLOR,
  MIN_DRAG_EXTENT,
  normalizeDragShape,
  type AnnotationCreatePayload,
  type AnnotationTool,
  type MediaAnnotation,
  type NormalizedPoint,
} from '@/lib/annotations'
import { cn } from '@/lib/utils'

interface DragState {
  pointerId: number
  start: NormalizedPoint
  end: NormalizedPoint
}

function getNormalizedPoint(el: Element, clientX: number, clientY: number): NormalizedPoint {
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
  return {
    x: clamp01((clientX - rect.left) / rect.width),
    y: clamp01((clientY - rect.top) / rect.height),
  }
}

function ShapeSvg({
  shape,
  x,
  y,
  w,
  h,
  color,
  width,
  height,
  highlighted,
  selected,
  preview = false,
}: {
  shape: MediaAnnotation['shape']
  x: number
  y: number
  w: number
  h: number
  color: string
  width: number
  height: number
  highlighted: boolean
  selected: boolean
  preview?: boolean
}) {
  const px = clamp01(x) * width
  const py = clamp01(y) * height
  const pw = clamp01(w) * width
  const ph = clamp01(h) * height
  const haloStroke = highlighted || selected ? 'rgba(15, 15, 18, 0.62)' : 'rgba(15, 15, 18, 0.42)'

  if (shape === 'pin') {
    const scale = highlighted || selected ? 1.12 : 1
    return (
      <g transform={`translate(${px.toFixed(1)}, ${py.toFixed(1)}) scale(${scale})`}>
        {highlighted || selected ? (
          <circle
            cx={0}
            cy={0}
            r={9}
            fill="none"
            stroke={color}
            strokeOpacity={0.6}
            strokeWidth={1.6}
          />
        ) : null}
        {/* Generous invisible hit area for effortless hover & click */}
        <circle cx={0} cy={-9} r={18} fill="transparent" />
        {/* Anchor dot */}
        <circle cx={0} cy={0} r={2.4} fill={color} stroke="#18181b" strokeWidth={1.2} />
        {/* Teardrop pin matching spatial design system */}
        <path
          d="M0 -1 C-7.5 -9.5 -7.5 -19 0 -19 C7.5 -19 7.5 -9.5 0 -1 Z"
          fill={color}
          stroke="#18181b"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <circle cx={0} cy={-11.5} r={2.7} fill="#18181b" />
      </g>
    )
  }

  if (shape === 'rect') {
    const rx = Math.min(8, pw / 4, ph / 4)
    return (
      <g>
        <rect
          x={px}
          y={py}
          width={Math.max(4, pw)}
          height={Math.max(4, ph)}
          rx={rx}
          fill={color}
          fillOpacity={preview ? 0.14 : highlighted ? 0.18 : 0.1}
          stroke={haloStroke}
          strokeWidth={highlighted ? 5 : 4.2}
        />
        <rect
          x={px}
          y={py}
          width={Math.max(4, pw)}
          height={Math.max(4, ph)}
          rx={rx}
          fill="none"
          stroke={color}
          strokeWidth={highlighted || selected ? 2.6 : 2.1}
          strokeDasharray={preview ? '5 4' : undefined}
        />
        {!preview ? (
          <>
            <circle cx={px} cy={py} r={3.6} fill={color} stroke="#18181b" strokeWidth={1.4} />
            <circle
              cx={px + Math.max(4, pw)}
              cy={py + Math.max(4, ph)}
              r={3.6}
              fill={color}
              stroke="#18181b"
              strokeWidth={1.4}
            />
          </>
        ) : null}
      </g>
    )
  }

  // Wave
  const x2 = px + pw
  const y2 = py + ph
  const d = buildWavePath(px, py, x2, y2, 4.4, 14)

  return (
    <g>
      {/* Wide transparent hit target */}
      <path d={d} fill="none" stroke="transparent" strokeWidth={18} strokeLinecap="round" />
      {/* High-contrast dark casing so white/bright waves read cleanly on light UI screenshots */}
      <path
        d={d}
        fill="none"
        stroke={haloStroke}
        strokeWidth={highlighted ? 5.6 : 4.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={highlighted || selected ? 3.2 : 2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={preview ? '6 4' : undefined}
      />
      <circle
        cx={x2}
        cy={y2}
        r={highlighted || selected ? 6 : 5}
        fill={color}
        stroke="#18181b"
        strokeWidth={1.8}
      />
    </g>
  )
}

export function MediaAnnotationLayer({
  annotations,
  mediaPosition,
  tool,
  strokeColor = DEFAULT_ANNOTATION_COLOR,
  activeId,
  selectedId,
  readOnly = false,
  onHover,
  onSelect,
  onCreateShape,
  className,
}: {
  annotations: MediaAnnotation[]
  mediaPosition: number
  tool: AnnotationTool
  strokeColor?: string
  activeId: string | null
  selectedId: string | null
  readOnly?: boolean
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
  onCreateShape: (payload: AnnotationCreatePayload) => void
  className?: string
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ width: number; height: number }>({ width: 400, height: 300 })
  const [drag, setDrag] = useState<DragState | null>(null)

  const drawing = !readOnly && tool !== 'browse'

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const sync = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w > 0 && h > 0) {
        setBox((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }))
      }
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const activeDrag = drawing ? drag : null

  useEffect(() => {
    if (!activeDrag) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrag(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeDrag])

  const localAnnotations = useMemo(
    () => annotations.filter((ann) => ann.media_position === mediaPosition),
    [annotations, mediaPosition],
  )

  const previewBox = useMemo(() => {
    if (!activeDrag || !drawing) return null
    return normalizeDragShape(tool, activeDrag.start, activeDrag.end)
  }, [activeDrag, drawing, tool])

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!drawing || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const pt = getNormalizedPoint(e.currentTarget, e.clientX, e.clientY)
    if (tool === 'pin') {
      onCreateShape({
        media_position: mediaPosition,
        shape: 'pin',
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
        text: '',
        color: strokeColor,
      })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ pointerId: e.pointerId, start: pt, end: pt })
  }

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!activeDrag || activeDrag.pointerId !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    const pt = getNormalizedPoint(e.currentTarget, e.clientX, e.clientY)
    setDrag((prev) => (prev ? { ...prev, end: pt } : null))
  }

  const finishDrag = (e: ReactPointerEvent<SVGSVGElement>, commit: boolean) => {
    if (!activeDrag || activeDrag.pointerId !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    const endPt = getNormalizedPoint(e.currentTarget, e.clientX, e.clientY)
    const startPt = activeDrag.start
    const currentTool = tool
    setDrag(null)
    if (!commit || currentTool === 'browse' || currentTool === 'pin') return

    const normalized = normalizeDragShape(currentTool, startPt, endPt)
    if (currentTool === 'rect') {
      if (normalized.w < MIN_DRAG_EXTENT && normalized.h < MIN_DRAG_EXTENT) return
      const safeW = Math.min(1 - normalized.x, Math.max(MIN_DRAG_EXTENT, normalized.w))
      const safeH = Math.min(1 - normalized.y, Math.max(MIN_DRAG_EXTENT, normalized.h))
      onCreateShape({
        media_position: mediaPosition,
        shape: 'rect',
        x: normalized.x,
        y: normalized.y,
        w: safeW,
        h: safeH,
        text: '',
        color: strokeColor,
      })
      return
    }

    if (Math.hypot(normalized.w, normalized.h) < MIN_DRAG_EXTENT) return
    onCreateShape({
      media_position: mediaPosition,
      shape: 'wave',
      x: normalized.x,
      y: normalized.y,
      w: normalized.w,
      h: normalized.h,
      text: '',
      color: strokeColor,
    })
  }

  const hasActive = Boolean(activeId)

  return (
    <div
      ref={wrapRef}
      data-annotation-layer={mediaPosition}
      className={cn(
        'pointer-events-none absolute inset-0 select-none overflow-hidden rounded-[inherit]',
        className,
      )}
    >
      <svg
        viewBox={`0 0 ${Math.max(1, box.width)} ${Math.max(1, box.height)}`}
        className={cn(
          'block size-full overflow-visible',
          drawing ? 'pointer-events-auto cursor-crosshair touch-none' : 'pointer-events-none',
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, true)}
        onPointerCancel={(e) => finishDrag(e, false)}
      >
        {localAnnotations.map((ann) => {
          const isHighlighted = activeId === ann.id
          const isSelected = selectedId === ann.id
          const dimmed = hasActive && !isHighlighted
          const color = ann.color || DEFAULT_ANNOTATION_COLOR

          return (
            <g
              key={ann.id}
              data-annotation-shape={ann.id}
              role="button"
              tabIndex={drawing ? -1 : 0}
              aria-label={ann.text || ann.shape}
              className={cn(
                'outline-none transition-[opacity,filter] duration-150 ease-out motion-reduce:transition-none',
                drawing ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer',
              )}
              style={{
                opacity: dimmed ? 0.25 : 1,
                filter: isHighlighted
                  ? 'drop-shadow(0 0 8px rgba(255, 255, 255, 0.92))'
                  : 'drop-shadow(0 1px 3px rgba(0, 0, 0, 0.45))',
              }}
              onPointerEnter={() => {
                if (!drawing) onHover(ann.id)
              }}
              onPointerLeave={() => {
                if (!drawing) onHover(null)
              }}
              onClick={(e) => {
                if (drawing) return
                e.stopPropagation()
                onSelect(ann.id)
              }}
              onKeyDown={(e) => {
                if (drawing) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  e.stopPropagation()
                  onSelect(ann.id)
                }
              }}
            >
              <ShapeSvg
                shape={ann.shape}
                x={ann.x}
                y={ann.y}
                w={ann.w}
                h={ann.h}
                color={color}
                width={box.width}
                height={box.height}
                highlighted={isHighlighted}
                selected={isSelected}
              />
            </g>
          )
        })}

        {previewBox && drawing && tool !== 'pin' ? (
          <g
            className="pointer-events-none"
            style={{ filter: 'drop-shadow(0 1px 4px rgba(0, 0, 0, 0.55))' }}
          >
            <ShapeSvg
              shape={tool}
              x={previewBox.x}
              y={previewBox.y}
              w={previewBox.w}
              h={previewBox.h}
              color={strokeColor}
              width={box.width}
              height={box.height}
              highlighted
              selected={false}
              preview
            />
          </g>
        ) : null}
      </svg>
    </div>
  )
}
