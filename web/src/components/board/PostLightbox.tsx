import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from 'react'
import { motion, useReducedMotion } from 'motion/react'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  GalleryVertical,
  MapPin,
  Maximize2,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Square,
  X,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { AnnotationNotesPanel, WaveShapeIcon } from '@/components/board/AnnotationNotesPanel'
import { LightboxZoomControls } from '@/components/board/LightboxZoomControls'
import { MediaAnnotationLayer } from '@/components/board/MediaAnnotationLayer'
import { MediaShelfStrip } from '@/components/board/MediaShelfStrip'
import { VideoPlayer } from '@/components/board/VideoPlayer'
import type { ImageZoomHandle } from '@/components/board/ZoomableImage'
import { useLightboxMedia } from '@/hooks/useLightboxMedia'
import {
  ANNOTATION_COLORS,
  DEFAULT_ANNOTATION_COLOR,
  getAnnotationStrings,
  type AnnotationCreatePayload,
  type AnnotationTool,
  type MediaAnnotation,
} from '@/lib/annotations'
import { annotationsApi } from '@/lib/annotationsApi'
import { triggerDownload, triggerPublicDownload } from '@/lib/api'
import { formatDate, humanizeError, isVideoMedia } from '@/lib/format'
import { useI18n } from '@/lib/i18n'
import type { MediaItem, Post, Tag } from '@/lib/types'
import { cn } from '@/lib/utils'

type ZoomView = { scale: number; x: number; y: number }
const INITIAL_ZOOM: ZoomView = { scale: 1, x: 0, y: 0 }

/** Zoomable image container that scales both the image and its SVG annotation overlay in lockstep. */
function AnnotatedZoomImage({
  src,
  mediaPosition,
  annotations,
  tool,
  strokeColor,
  activeId,
  selectedId,
  readOnly,
  onHover,
  onSelect,
  onCreateShape,
  onScaleChange,
  ref,
}: {
  src: string
  mediaPosition: number
  annotations: MediaAnnotation[]
  tool: AnnotationTool
  strokeColor: string
  activeId: string | null
  selectedId: string | null
  readOnly?: boolean
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
  onCreateShape: (payload: AnnotationCreatePayload) => void
  onScaleChange: (scale: number) => void
  ref?: Ref<ImageZoomHandle>
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<ZoomView>(INITIAL_ZOOM)
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null)
  const [view, setView] = useState<ZoomView>(INITIAL_ZOOM)
  const [dragging, setDragging] = useState(false)

  const drawing = !readOnly && tool !== 'browse'
  const drawingRef = useRef(drawing)
  useEffect(() => {
    drawingRef.current = drawing
  }, [drawing])

  const updateView = useCallback(
    (next: ZoomView) => {
      const box = containerRef.current
      const frame = frameRef.current
      if (!box || !frame) return
      const limitX = Math.max(0, (frame.offsetWidth * next.scale - box.clientWidth) / 2)
      const limitY = Math.max(0, (frame.offsetHeight * next.scale - box.clientHeight) / 2)
      const clamped: ZoomView = {
        scale: next.scale,
        x: Math.max(-limitX, Math.min(limitX, next.x)),
        y: Math.max(-limitY, Math.min(limitY, next.y)),
      }
      viewRef.current = clamped
      setView(clamped)
      onScaleChange(clamped.scale)
    },
    [onScaleChange],
  )

  const zoom = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const box = containerRef.current
      if (!box) return
      const current = viewRef.current
      const scale = Math.max(1, Math.min(8, current.scale * factor))
      const rect = box.getBoundingClientRect()
      const x = clientX === undefined ? 0 : clientX - rect.left - rect.width / 2
      const y = clientY === undefined ? 0 : clientY - rect.top - rect.height / 2
      const ratio = scale / current.scale
      updateView({
        scale,
        x: x - (x - current.x) * ratio,
        y: y - (y - current.y) * ratio,
      })
    },
    [updateView],
  )

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoom(1.25),
      zoomOut: () => zoom(1 / 1.25),
      reset: () => updateView(INITIAL_ZOOM),
    }),
    [zoom, updateView],
  )

  useEffect(() => {
    const box = containerRef.current
    if (!box) return
    const onWheel = (event: WheelEvent) => {
      if (drawingRef.current && !event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      event.stopPropagation()
      const delta =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.clientHeight : 1)
      zoom(Math.exp(-Math.max(-100, Math.min(100, delta)) * 0.002), event.clientX, event.clientY)
    }
    const resize = new ResizeObserver(() => updateView(viewRef.current))
    resize.observe(box)
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      resize.disconnect()
      box.removeEventListener('wheel', onWheel)
    }
  }, [zoom, updateView])

  return (
    <div
      ref={containerRef}
      data-zoomable-image
      className="relative flex size-full min-h-0 items-center justify-center overflow-hidden"
      style={{
        touchAction: view.scale > 1 || drawing ? 'none' : 'pan-x pan-y',
        cursor: drawing ? 'crosshair' : view.scale > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
      }}
      onDoubleClick={(event) => {
        if (drawing) return
        if (viewRef.current.scale <= 1.05) zoom(2.25, event.clientX, event.clientY)
        else updateView(INITIAL_ZOOM)
      }}
      onPointerDown={(event) => {
        if (drawing || viewRef.current.scale <= 1 || event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        setDragging(true)
      }}
      onPointerMove={(event) => {
        const start = dragRef.current
        if (!start || start.id !== event.pointerId) return
        updateView({
          ...viewRef.current,
          x: viewRef.current.x + event.clientX - start.x,
          y: viewRef.current.y + event.clientY - start.y,
        })
        dragRef.current = { id: start.id, x: event.clientX, y: event.clientY }
      }}
      onLostPointerCapture={() => {
        dragRef.current = null
        setDragging(false)
      }}
    >
      <div
        ref={frameRef}
        className="relative inline-flex max-h-full max-w-full items-center justify-center rounded-2xl ring-1 ring-black/[0.08] shadow-[0_14px_38px_-14px_rgba(0,0,0,0.18)] dark:ring-white/[0.12] dark:shadow-[0_18px_46px_-14px_rgba(0,0,0,0.7)]"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        }}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          className="block max-h-[calc(46svh-5.5rem)] max-w-full select-none rounded-2xl object-contain md:max-h-[calc(100svh-10.5rem)]"
        />
        <MediaAnnotationLayer
          annotations={annotations}
          mediaPosition={mediaPosition}
          tool={tool}
          strokeColor={strokeColor}
          activeId={activeId}
          selectedId={selectedId}
          readOnly={readOnly}
          onHover={onHover}
          onSelect={onSelect}
          onCreateShape={onCreateShape}
        />
      </div>
    </div>
  )
}

function AnnotatedMediaFocus({
  item,
  mediaPosition,
  poster,
  annotations,
  tool,
  strokeColor,
  activeId,
  selectedId,
  readOnly,
  zoomRef,
  onScaleChange,
  onHover,
  onSelect,
  onCreateShape,
}: {
  item: MediaItem
  mediaPosition: number
  poster?: string | null
  annotations: MediaAnnotation[]
  tool: AnnotationTool
  strokeColor: string
  activeId: string | null
  selectedId: string | null
  readOnly?: boolean
  zoomRef: RefObject<ImageZoomHandle | null>
  onScaleChange: (scale: number) => void
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
  onCreateShape: (payload: AnnotationCreatePayload) => void
}) {
  if (isVideoMedia(item)) {
    return (
      <div className="relative flex size-full min-h-0 items-center justify-center">
        <VideoPlayer item={item} poster={poster} />
        <MediaAnnotationLayer
          annotations={annotations}
          mediaPosition={mediaPosition}
          tool={tool}
          strokeColor={strokeColor}
          activeId={activeId}
          selectedId={selectedId}
          readOnly={readOnly}
          onHover={onHover}
          onSelect={onSelect}
          onCreateShape={onCreateShape}
          className="rounded-xl"
        />
      </div>
    )
  }

  return (
    <AnnotatedZoomImage
      key={`${item.url}-${mediaPosition}`}
      src={item.url}
      mediaPosition={mediaPosition}
      annotations={annotations}
      tool={tool}
      strokeColor={strokeColor}
      activeId={activeId}
      selectedId={selectedId}
      readOnly={readOnly}
      ref={zoomRef}
      onScaleChange={onScaleChange}
      onHover={onHover}
      onSelect={onSelect}
      onCreateShape={onCreateShape}
    />
  )
}

function AnnotationToolBar({
  tool,
  strokeColor,
  onSelectTool,
  onSelectColor,
  compact = false,
}: {
  tool: AnnotationTool
  strokeColor: string
  onSelectTool: (tool: AnnotationTool) => void
  onSelectColor: (hex: string) => void
  compact?: boolean
}) {
  const { locale } = useI18n()
  const s = getAnnotationStrings(locale)

  const items: { id: AnnotationTool; label: string; icon: React.ReactNode; keyHint: string }[] = [
    { id: 'browse', label: s.toolBrowse, icon: <MousePointer2 className="size-3.5" />, keyHint: 'V' },
    { id: 'pin', label: s.toolPin, icon: <MapPin className="size-3.5" />, keyHint: 'P' },
    { id: 'rect', label: s.toolRect, icon: <Square className="size-3.5" />, keyHint: 'R' },
    { id: 'wave', label: s.toolWave, icon: <WaveShapeIcon className="size-3.5" />, keyHint: 'W' },
  ]

  return (
    <div
      role="toolbar"
      data-annotation-toolbar="true"
      aria-label={s.toolBarAria}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-[10px] border border-border bg-secondary/75 p-0.5',
        !compact && 'shadow-2xs',
      )}
    >
      {items.map((item) => {
        const active = tool === item.id
        return (
          <button
            key={item.id}
            type="button"
            data-annotation-tool={item.id}
            aria-pressed={active}
            title={`${item.label} (${item.keyHint})`}
            onClick={() => onSelectTool(item.id)}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-xs font-medium transition-[background-color,color,box-shadow] duration-150 ease-out',
              active
                ? 'bg-foreground text-background shadow-2xs'
                : 'text-muted-foreground hover:bg-card/80 hover:text-foreground',
            )}
          >
            {item.icon}
            <span className="hidden lg:inline">{item.label}</span>
          </button>
        )
      })}

      {tool !== 'browse' ? (
        <div
          role="radiogroup"
          aria-label={s.colorPickerAria}
          className="ml-0.5 flex items-center gap-1 border-l border-border/80 pl-1.5 pr-1"
        >
          {ANNOTATION_COLORS.map((swatch) => {
            const active = strokeColor.toLowerCase() === swatch.hex
            return (
              <button
                key={swatch.hex}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={locale === 'zh' ? swatch.labelZh : swatch.labelEn}
                title={locale === 'zh' ? swatch.labelZh : swatch.labelEn}
                onClick={() => onSelectColor(swatch.hex)}
                className={cn(
                  'flex size-5 items-center justify-center rounded-full transition-transform hover:scale-110',
                  active && 'ring-2 ring-foreground ring-offset-1 ring-offset-card',
                )}
              >
                <span
                  className="size-3 rounded-full border border-black/25 dark:border-white/30"
                  style={{ backgroundColor: swatch.hex }}
                />
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function PostLightbox({
  posts,
  index,
  open,
  originRect,
  onClose,
  onNavigate,
  onDelete,
  onRetag,
  onAnalyzeVisual,
  onRetryPost,
  onSaveNote,
  onSaveTags,
  onFilterColor,
  tags = [],
  tagColor,
  busy,
  analyzingVisual = false,
  readOnly,
}: {
  posts: Post[]
  index: number
  open: boolean
  originRect?: DOMRect | null
  onClose: () => void
  onNavigate: (index: number) => void
  onDelete?: (post: Post) => void
  onRetag?: (post: Post) => void
  onAnalyzeVisual?: (post: Post) => void
  onRetryPost?: (post: Post) => void
  onSaveNote?: (post: Post, note: string) => void
  onSaveTags?: (post: Post, tags: string[]) => Promise<void>
  onFilterColor?: (hex: string) => void
  tags?: Tag[]
  tagColor: (name: string) => string | undefined
  busy: boolean
  analyzingVisual?: boolean
  readOnly?: boolean
}) {
  const { locale, t } = useI18n()
  const toast = useToast()
  const s = getAnnotationStrings(locale)
  const reduceMotion = useReducedMotion()

  const post = index >= 0 && index < posts.length ? posts[index] : null
  const postId = post?.id ?? null

  // Overall post note draft
  const noteKey = `${postId ?? ''}:${post?.note ?? ''}`
  const [noteDraft, setNoteDraft] = useState<{ key: string; value: string }>({
    key: '',
    value: '',
  })
  const note = noteDraft.key === noteKey ? noteDraft.value : (post?.note ?? '')
  const setNote = (value: string) => setNoteDraft({ key: noteKey, value })

  // Right panel collapse state (desktop)
  const [collapsedState, setCollapsedState] = useState<{ open: boolean; value: boolean }>({
    open: false,
    value: false,
  })
  const collapsed = collapsedState.open === open ? collapsedState.value : false
  const toggleCollapsed = () =>
    setCollapsedState((prev) => ({
      open,
      value: prev.open === open ? !prev.value : true,
    }))

  // Spatial annotation tool & interaction state, scoped cleanly to current open post session.
  const sessionKey = open ? (postId ?? '') : ''
  const [interaction, setInteraction] = useState<{
    key: string
    tool: AnnotationTool
    hoveredId: string | null
    selectedId: string | null
    editingId: string | null
    savingId: string | null
    multiLayout: 'stack' | 'focus'
  }>({
    key: '',
    tool: 'browse',
    hoveredId: null,
    selectedId: null,
    editingId: null,
    savingId: null,
    multiLayout: 'stack',
  })

  const currentInteraction =
    interaction.key === sessionKey
      ? interaction
      : {
          key: sessionKey,
          tool: 'browse' as AnnotationTool,
          hoveredId: null,
          selectedId: null,
          editingId: null,
          savingId: null,
          multiLayout: 'stack' as const,
        }

  const patchInteraction = useCallback(
    (
      updater: (prev: typeof currentInteraction) => Partial<typeof currentInteraction>,
    ) => {
      setInteraction((prev) => {
        const base =
          prev.key === sessionKey
            ? prev
            : {
                key: sessionKey,
                tool: 'browse' as AnnotationTool,
                hoveredId: null,
                selectedId: null,
                editingId: null,
                savingId: null,
                multiLayout: 'stack' as const,
              }
        return { ...base, ...updater(base), key: sessionKey }
      })
    },
    [sessionKey],
  )

  const tool = currentInteraction.tool
  const hoveredAnnotationId = currentInteraction.hoveredId
  const selectedAnnotationId = currentInteraction.selectedId
  const editingAnnotationId = currentInteraction.editingId
  const savingAnnotationId = currentInteraction.savingId
  const multiLayout = currentInteraction.multiLayout

  const setTool = useCallback(
    (nextTool: AnnotationTool) => patchInteraction(() => ({ tool: nextTool })),
    [patchInteraction],
  )
  const setHoveredAnnotationId = useCallback(
    (id: string | null) => patchInteraction(() => ({ hoveredId: id })),
    [patchInteraction],
  )
  const setSelectedAnnotationId = useCallback(
    (id: string | null) => patchInteraction(() => ({ selectedId: id })),
    [patchInteraction],
  )
  const setEditingAnnotationId = useCallback(
    (id: string | null) => patchInteraction(() => ({ editingId: id })),
    [patchInteraction],
  )
  const setMultiLayout = useCallback(
    (nextLayout: 'stack' | 'focus') => patchInteraction(() => ({ multiLayout: nextLayout })),
    [patchInteraction],
  )

  const [strokeColor, setStrokeColor] = useState<string>(DEFAULT_ANNOTATION_COLOR)
  const [annotationsReloadNonce, setAnnotationsReloadNonce] = useState(0)
  const fetchKey = open && postId && !readOnly ? `${postId}:${annotationsReloadNonce}` : ''
  const [annStore, setAnnStore] = useState<{
    key: string
    items: MediaAnnotation[]
    error: string | null
  }>({ key: '', items: [], error: null })

  const annotations = useMemo(
    () => (fetchKey && annStore.key === fetchKey ? annStore.items : []),
    [fetchKey, annStore],
  )
  const annotationsError = fetchKey && annStore.key === fetchKey ? annStore.error : null
  const annotationsLoading = Boolean(fetchKey) && annStore.key !== fetchKey

  const updateAnnotationsList = useCallback(
    (updater: (prev: MediaAnnotation[]) => MediaAnnotation[]) => {
      if (!fetchKey) return
      setAnnStore((prev) => {
        const items = prev.key === fetchKey ? prev.items : []
        return { key: fetchKey, items: updater(items), error: null }
      })
    },
    [fetchKey],
  )

  const frameRefs = useRef<Map<number, HTMLDivElement>>(new Map())

  const prev = useCallback(() => {
    if (index > 0) onNavigate(index - 1)
  }, [index, onNavigate])

  const next = useCallback(() => {
    if (index >= 0 && index < posts.length - 1) onNavigate(index + 1)
  }, [index, posts.length, onNavigate])

  const handleEscape = useCallback(() => {
    if (tool !== 'browse') {
      setTool('browse')
      return
    }
    onClose()
  }, [tool, setTool, onClose])

  const {
    media,
    mediaIndex,
    setMediaIndex,
    currentMedia,
    currentIsImage,
    zoomRef,
    zoomScale,
    setZoomScale,
    handleTouchStart,
    handleTouchEnd,
    handleWheel,
  } = useLightboxMedia({
    post,
    open,
    onPrev: prev,
    onNext: next,
    onEscape: handleEscape,
  })

  // Fetch persisted spatial annotations for the active post.
  useEffect(() => {
    if (!fetchKey || !postId) return
    const ctrl = new AbortController()
    void annotationsApi
      .list(postId, ctrl.signal)
      .then((list) => {
        if (!ctrl.signal.aborted) {
          setAnnStore({ key: fetchKey, items: list, error: null })
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return
        setAnnStore({
          key: fetchKey,
          items: [],
          error: err instanceof Error ? err.message : s.loadAnnotationsFailed,
        })
      })
    return () => ctrl.abort()
  }, [fetchKey, postId, s.loadAnnotationsFailed])

  // Single-key tool shortcuts (V/P/R/W) when not editing text.
  useEffect(() => {
    if (!open || readOnly || media.length === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const key = e.key.toLowerCase()
      if (key === 'v') setTool('browse')
      else if (key === 'p') setTool('pin')
      else if (key === 'r') setTool('rect')
      else if (key === 'w') setTool('wave')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, readOnly, media.length, setTool])

  const useVerticalStack = media.length > 1 && multiLayout === 'stack' && zoomScale <= 1

  const mediaPositions = useMemo(
    () => media.map((item, idx) => item.position ?? idx),
    [media],
  )

  const scrollToMediaPosition = useCallback(
    (mediaPosition: number) => {
      const idx = mediaPositions.indexOf(mediaPosition)
      if (idx >= 0) setMediaIndex(idx)
      const frame = frameRefs.current.get(mediaPosition)
      if (frame) {
        frame.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    },
    [mediaPositions, setMediaIndex],
  )

  const handleSelectShelfIndex = useCallback(
    (idx: number) => {
      setMediaIndex(idx)
      const pos = mediaPositions[idx]
      if (pos !== undefined) {
        const frame = frameRefs.current.get(pos)
        if (frame) frame.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    },
    [mediaPositions, setMediaIndex],
  )

  const handleCreateShape = useCallback(
    async (payload: AnnotationCreatePayload) => {
      if (!postId || readOnly) return
      try {
        const created = await annotationsApi.create(postId, payload)
        updateAnnotationsList((prevList) => [...prevList, created])
        setCollapsedState({ open: true, value: false })
        patchInteraction(() => ({
          selectedId: created.id,
          editingId: created.id,
        }))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : s.createAnnotationFailed)
      }
    },
    [postId, readOnly, updateAnnotationsList, patchInteraction, toast, s.createAnnotationFailed],
  )

  const handleUpdateAnnotation = useCallback(
    async (annId: string, text: string) => {
      if (!postId) return
      const previous = annotations
      patchInteraction(() => ({ savingId: annId }))
      updateAnnotationsList((prevList) =>
        prevList.map((item) => (item.id === annId ? { ...item, text } : item)),
      )
      try {
        const updated = await annotationsApi.update(postId, annId, { text })
        updateAnnotationsList((prevList) =>
          prevList.map((item) => (item.id === annId ? updated : item)),
        )
        patchInteraction((prev) => ({
          editingId: prev.editingId === annId ? null : prev.editingId,
        }))
      } catch (err) {
        updateAnnotationsList(() => previous)
        toast.error(err instanceof Error ? err.message : s.updateAnnotationFailed)
      } finally {
        patchInteraction((prev) => ({
          savingId: prev.savingId === annId ? null : prev.savingId,
        }))
      }
    },
    [postId, annotations, updateAnnotationsList, patchInteraction, toast, s.updateAnnotationFailed],
  )

  const handleDeleteAnnotation = useCallback(
    async (annId: string) => {
      if (!postId) return
      const previous = annotations
      updateAnnotationsList((prevList) => prevList.filter((item) => item.id !== annId))
      patchInteraction((prev) => ({
        selectedId: prev.selectedId === annId ? null : prev.selectedId,
        hoveredId: prev.hoveredId === annId ? null : prev.hoveredId,
        editingId: prev.editingId === annId ? null : prev.editingId,
      }))
      try {
        await annotationsApi.remove(postId, annId)
      } catch (err) {
        updateAnnotationsList(() => previous)
        toast.error(err instanceof Error ? err.message : s.deleteAnnotationFailed)
      }
    },
    [postId, annotations, updateAnnotationsList, patchInteraction, toast, s.deleteAnnotationFailed],
  )

  const handleHoverNote = useCallback(
    (ann: MediaAnnotation | null) => {
      setHoveredAnnotationId(ann ? ann.id : null)
      if (ann) {
        const idx = mediaPositions.indexOf(ann.media_position)
        if (idx >= 0 && idx !== mediaIndex) {
          setMediaIndex(idx)
        }
        if (useVerticalStack) {
          const frame = frameRefs.current.get(ann.media_position)
          if (frame) {
            const rect = frame.getBoundingClientRect()
            const inView = rect.top >= 48 && rect.bottom <= window.innerHeight - 48
            if (!inView) frame.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }
        }
      }
    },
    [setHoveredAnnotationId, mediaPositions, mediaIndex, setMediaIndex, useVerticalStack],
  )

  const handleSelectNote = useCallback(
    (ann: MediaAnnotation) => {
      setSelectedAnnotationId(ann.id)
      scrollToMediaPosition(ann.media_position)
    },
    [setSelectedAnnotationId, scrollToMediaPosition],
  )

  const handleSelectShape = useCallback(
    (annId: string) => {
      setSelectedAnnotationId(annId)
      setCollapsedState({ open: true, value: false })
    },
    [setSelectedAnnotationId],
  )

  const postError = post?.error
  const errInfo = useMemo(
    () => (postError ? humanizeError(postError, locale) : null),
    [postError, locale],
  )

  // Compute subtle FLIP-like spring origin vector from the clicked card rect.
  const mediaEnterInitial = useMemo(() => {
    if (reduceMotion) return { opacity: 1, x: 0, y: 0, scale: 1 }
    if (!originRect || typeof window === 'undefined') {
      return { opacity: 0, x: 0, y: 14, scale: 0.96 }
    }
    const stageCenterX = (window.innerWidth - (window.innerWidth >= 768 && !collapsed ? 392 : 0)) / 2
    const stageCenterY = window.innerHeight / 2
    const originCenterX = originRect.left + originRect.width / 2
    const originCenterY = originRect.top + originRect.height / 2
    const dx = Math.max(-220, Math.min(220, (originCenterX - stageCenterX) * 0.45))
    const dy = Math.max(-160, Math.min(160, (originCenterY - stageCenterY) * 0.45))
    return { opacity: 0.35, x: dx, y: dy, scale: 0.88 }
  }, [originRect, reduceMotion, collapsed])

  if (!open || !post) return null

  const activeAnnotationId = hoveredAnnotationId ?? selectedAnnotationId
  const currentMediaPosition = currentMedia ? (currentMedia.position ?? mediaIndex) : 0
  const drawHint =
    tool === 'pin'
      ? s.hintPin
      : tool === 'rect'
        ? s.hintRect
        : tool === 'wave'
          ? s.hintWave
          : null

  return (
    <motion.div
      data-lightbox-open="true"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="fixed inset-0 z-[60] flex flex-col bg-[#f6f6f4] text-foreground dark:bg-[#0d0d0f]"
      role="dialog"
      aria-modal="true"
      aria-label={t('post.detailTitle')}
    >
      {/* Clean top chrome toolbar with centered annotation tool bar (decoupled from bottom media shelf) */}
      <div
        className="relative flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border/75 bg-card/90 px-3 backdrop-blur-md sm:px-4"
        role="toolbar"
        aria-label={t('post.toolbarAria')}
      >
        <div className="flex items-center gap-1">
          {currentIsImage && !useVerticalStack ? (
            <LightboxZoomControls zoomRef={zoomRef} zoomScale={zoomScale} />
          ) : null}

          {media.length > 1 ? (
            <div className="ml-1 inline-flex items-center rounded-[10px] border border-border bg-secondary/70 p-0.5">
              <button
                type="button"
                onClick={() => {
                  zoomRef.current?.reset()
                  setZoomScale(1)
                  setMultiLayout('stack')
                }}
                aria-pressed={useVerticalStack}
                title={s.viewStack}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-xs font-medium transition-colors',
                  useVerticalStack
                    ? 'bg-card text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <GalleryVertical className="size-3.5" />
                <span className="hidden sm:inline">{s.viewStack}</span>
              </button>
              <button
                type="button"
                onClick={() => setMultiLayout('focus')}
                aria-pressed={!useVerticalStack}
                title={s.viewFocus}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-xs font-medium transition-colors',
                  !useVerticalStack
                    ? 'bg-card text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Maximize2 className="size-3.5" />
                <span className="hidden sm:inline">{s.viewFocus}</span>
              </button>
            </div>
          ) : null}
        </div>

        {/* Centered Annotation Tool Bar (never collides with bottom multi-image shelf) */}
        {!readOnly && media.length > 0 ? (
          <div className="hidden md:flex md:items-center md:justify-center">
            <AnnotationToolBar
              tool={tool}
              strokeColor={strokeColor}
              onSelectTool={setTool}
              onSelectColor={setStrokeColor}
            />
          </div>
        ) : null}

        <div className="flex items-center gap-1">
          {posts.length > 0 ? (
            <span className="mr-2 font-mono text-xs tabular-nums text-subtle">
              {index + 1} / {posts.length}
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="hidden md:inline-flex"
            onClick={toggleCollapsed}
            aria-label={collapsed ? t('post.expandPanel') : t('post.collapsePanel')}
            title={collapsed ? t('post.expandPanelTitle') : t('post.collapsePanelTitle')}
          >
            {collapsed ? <PanelRightOpen /> : <PanelRightClose />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => window.open(post.url, '_blank', 'noreferrer')}
            aria-label={t('post.openOriginal')}
            title={t('post.openOnX')}
          >
            <ExternalLink />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() =>
              readOnly ? triggerPublicDownload(post.id) : triggerDownload(post.id)
            }
            aria-label={t('post.downloadMedia')}
            title={t('post.downloadMedia')}
            disabled={post.status === 'failed' && media.length === 0}
          >
            <Download />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.closeEsc')}
          >
            <X />
          </Button>
        </div>
      </div>

      {/* Compact mobile annotation toolbar row (keeps bottom area clean on narrow screens too) */}
      {!readOnly && media.length > 0 ? (
        <div className="flex shrink-0 items-center justify-center border-b border-border/60 bg-card/85 px-3 py-1.5 backdrop-blur-md md:hidden">
          <AnnotationToolBar
            tool={tool}
            strokeColor={strokeColor}
            onSelectTool={setTool}
            onSelectColor={setStrokeColor}
            compact
          />
        </div>
      ) : null}

      {/* Responsive two-column spatial layout (stacks cleanly on mobile < 768px) */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Left column: Media canvas + SVG annotation overlay */}
        <motion.div
          key={post.id}
          initial={mediaEnterInitial}
          animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
          transition={
            reduceMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 340, damping: 32, mass: 0.85 }
          }
          className={cn(
            'relative flex min-h-0 min-w-0 flex-col overflow-hidden',
            collapsed ? 'flex-1' : 'h-[46svh] shrink-0 md:h-auto md:flex-1',
          )}
          onTouchStart={tool === 'browse' ? handleTouchStart : undefined}
          onTouchEnd={tool === 'browse' ? handleTouchEnd : undefined}
          onWheel={tool === 'browse' && !useVerticalStack ? handleWheel : undefined}
        >
          {/* Floating draw mode instruction pill at top of media canvas */}
          {drawHint ? (
            <div className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2">
              <div className="rounded-full border border-border/80 bg-card/92 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-sm backdrop-blur-md">
                {drawHint}
              </div>
            </div>
          ) : null}
          {media.length > 0 ? (
            useVerticalStack ? (
              <div className="custom-scrollbar flex min-h-0 flex-1 flex-col items-center gap-5 overflow-y-auto px-4 pt-5 pb-28 sm:px-14">
                {media.map((item, idx) => {
                  const pos = item.position ?? idx
                  const frameCount = annotations.filter((a) => a.media_position === pos).length
                  const isCurrentFrame = idx === mediaIndex

                  return (
                    <div
                      key={item.id ?? `${item.url}-${idx}`}
                      ref={(el) => {
                        if (el) frameRefs.current.set(pos, el)
                        else frameRefs.current.delete(pos)
                      }}
                      onClick={() => setMediaIndex(idx)}
                      className="relative flex w-full max-w-[min(100%,760px)] flex-col items-center"
                    >
                      <div
                        className={cn(
                          'relative inline-flex max-w-full overflow-hidden rounded-2xl bg-card ring-1 transition-shadow duration-150',
                          isCurrentFrame
                            ? 'ring-foreground/25 shadow-[0_14px_38px_-14px_rgba(0,0,0,0.2)] dark:shadow-[0_18px_46px_-14px_rgba(0,0,0,0.72)]'
                            : 'ring-black/[0.08] shadow-[0_8px_24px_-12px_rgba(0,0,0,0.14)] dark:ring-white/[0.1]',
                        )}
                      >
                        {isVideoMedia(item) ? (
                          <div className="relative aspect-video w-[min(86vw,680px)] md:w-[min(56vw,680px)]">
                            <VideoPlayer
                              item={item}
                              poster={post.poster_url}
                              active={isCurrentFrame}
                            />
                            <MediaAnnotationLayer
                              annotations={annotations}
                              mediaPosition={pos}
                              tool={tool}
                              strokeColor={strokeColor}
                              activeId={activeAnnotationId}
                              selectedId={selectedAnnotationId}
                              readOnly={readOnly}
                              onHover={setHoveredAnnotationId}
                              onSelect={handleSelectShape}
                              onCreateShape={(payload) => void handleCreateShape(payload)}
                            />
                          </div>
                        ) : (
                          <>
                            <img
                              src={item.url}
                              alt=""
                              draggable={false}
                              className="block max-h-[72svh] max-w-full select-none object-contain"
                            />
                            <MediaAnnotationLayer
                              annotations={annotations}
                              mediaPosition={pos}
                              tool={tool}
                              strokeColor={strokeColor}
                              activeId={activeAnnotationId}
                              selectedId={selectedAnnotationId}
                              readOnly={readOnly}
                              onHover={setHoveredAnnotationId}
                              onSelect={handleSelectShape}
                              onCreateShape={(payload) => void handleCreateShape(payload)}
                            />
                          </>
                        )}

                        {/* Subtle top-left frame counter pill */}
                        <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
                          <span>{s.frameBadge(idx + 1, media.length)}</span>
                          {frameCount > 0 ? (
                            <span className="inline-flex items-center gap-0.5 border-l border-white/25 pl-1.5">
                              <MapPin className="size-2.5" />
                              {frameCount}
                            </span>
                          ) : null}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-4 pt-4 pb-20 sm:px-14 sm:pt-6 sm:pb-24">
                <div className="flex min-h-0 w-full flex-1 items-center justify-center">
                  {currentMedia ? (
                    <AnnotatedMediaFocus
                      item={currentMedia}
                      mediaPosition={currentMediaPosition}
                      poster={post.poster_url}
                      annotations={annotations}
                      tool={tool}
                      strokeColor={strokeColor}
                      activeId={activeAnnotationId}
                      selectedId={selectedAnnotationId}
                      readOnly={readOnly}
                      zoomRef={zoomRef}
                      onScaleChange={setZoomScale}
                      onHover={setHoveredAnnotationId}
                      onSelect={handleSelectShape}
                      onCreateShape={(payload) => void handleCreateShape(payload)}
                    />
                  ) : null}
                </div>
              </div>
            )
          ) : post.status === 'failed' ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <div className="w-full max-w-md rounded-2xl border border-[#f4c7c9] bg-[#fdecec]/60 p-6 text-center dark:border-[#5c2b2b] dark:bg-[#2a1717] sm:p-8">
                <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-[#fdecec] text-[#a91d22] dark:bg-[#3b1c1c] dark:text-[#ff948e]">
                  <AlertTriangle className="size-5" />
                </span>
                <p className="mt-4 text-sm font-semibold text-[#7f1d1d] dark:text-[#fca5a5]">
                  {t('post.downloadFailedBadge')}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#a91d22] dark:text-[#ff948e]">
                  {errInfo?.summary || t('post.cannotParseLink')}
                </p>
                {!readOnly && onRetryPost ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-5 gap-1.5"
                    disabled={busy}
                    onClick={() => onRetryPost(post)}
                  >
                    <RefreshCw className="size-3.5" />
                    {t('post.retryDownload')}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6">
              <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-10">
                <p className="prose-reading whitespace-pre-wrap break-words text-[16px] leading-[1.75] text-foreground sm:text-[18px]">
                  {post.text || t('post.textPostPlaceholder')}
                </p>
                {post.created_at ? (
                  <p className="mt-5 font-mono text-xs tabular-nums text-subtle">
                    {formatDate(post.created_at)}
                  </p>
                ) : null}
              </div>
            </div>
          )}

          {/* Bottom floating dock: ONLY multi-image shelf switcher (annotation bar moved to top chrome) */}
          {media.length > 1 ? (
            <div
              data-detail-bottom-shelf="true"
              className="pointer-events-none absolute inset-x-0 bottom-3.5 z-20 flex justify-center px-3"
            >
              <div className="pointer-events-auto max-w-full">
                <MediaShelfStrip
                  media={media}
                  activeIndex={Math.min(mediaIndex, media.length - 1)}
                  onSelect={handleSelectShelfIndex}
                  posterUrl={post.poster_url}
                  motion="minimal"
                />
              </div>
            </div>
          ) : null}

          {/* Prev / Next post navigation anchored cleanly inside the left column */}
          <button
            type="button"
            onClick={prev}
            disabled={index <= 0}
            aria-label={t('post.prevPost')}
            title={t('post.prevPostTitle')}
            className="absolute left-2.5 top-1/2 z-20 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card/90 text-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-card disabled:pointer-events-none disabled:opacity-35 sm:left-4 sm:size-10"
          >
            <ChevronLeft className="size-5" />
          </button>
          <button
            type="button"
            onClick={next}
            disabled={index >= posts.length - 1}
            aria-label={t('post.nextPost')}
            title={t('post.nextPostTitle')}
            className="absolute right-2.5 top-1/2 z-20 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card/90 text-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-card disabled:pointer-events-none disabled:opacity-35 sm:right-4 sm:size-10"
          >
            <ChevronRight className="size-5" />
          </button>
        </motion.div>

        {/* Right column: Editorial notes, spatial annotations, collapsed metadata & Share with AI */}
        {!collapsed ? (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 0.22, delay: 0.05, ease: 'easeOut' }
            }
            className="flex min-h-0 flex-1 md:flex-none"
          >
            <AnnotationNotesPanel
              post={post}
              mediaCount={media.length}
              currentMedia={currentMedia}
              note={note}
              onNoteChange={setNote}
              onSaveNote={onSaveNote}
              annotations={annotations}
              annotationsLoading={annotationsLoading}
              annotationsError={annotationsError}
              onRetryLoadAnnotations={() => setAnnotationsReloadNonce((n) => n + 1)}
              activeAnnotationId={activeAnnotationId}
              selectedAnnotationId={selectedAnnotationId}
              editingAnnotationId={editingAnnotationId}
              savingAnnotationId={savingAnnotationId}
              onHoverAnnotation={handleHoverNote}
              onSelectAnnotation={handleSelectNote}
              onStartEditAnnotation={setEditingAnnotationId}
              onUpdateAnnotation={handleUpdateAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              onQuickPin={!readOnly && media.length > 0 ? () => setTool('pin') : undefined}
              onRetag={onRetag}
              onAnalyzeVisual={onAnalyzeVisual}
              onRetryPost={onRetryPost}
              onDelete={onDelete}
              onSaveTags={onSaveTags}
              onFilterColor={onFilterColor}
              onClose={onClose}
              tags={tags}
              tagColor={tagColor}
              busy={busy}
              analyzingVisual={analyzingVisual}
              readOnly={readOnly}
            />
          </motion.div>
        ) : null}
      </div>
    </motion.div>
  )
}
