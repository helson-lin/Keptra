import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BoxSelect,
  GripHorizontal,
  Hand,
  MapPin,
  Maximize2,
  Minus,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react'

import { canvasApi } from '@/lib/canvasApi'
import {
  CANVAS_ZOOM_MAX,
  CANVAS_ZOOM_MIN,
  clampZoom,
  clusterByColor,
  clusterByTag,
  computeFitViewport,
  computeInitialCanvasPositions,
  cullVisibleRects,
  getCardSize,
  rectsIntersect,
  screenToWorld,
  type CanvasClusterGroup,
  type CanvasPoint,
  type CanvasRect,
} from '@/lib/canvasLayout'
import { isVideoMedia } from '@/lib/format'
import { useI18n } from '@/lib/i18n'
import type { CanvasNode, CanvasNodeInput, CanvasNote, Post } from '@/lib/types'
import { cn } from '@/lib/utils'

interface CanvasViewProps {
  posts: Post[]
  boardKey: string
  loading?: boolean
  onOpen: (post: Post, originRect?: DOMRect | null) => void
  tagColor: (name: string) => string | undefined
}

interface NodePosition extends CanvasPoint {
  z_index: number
}

const DEBOUNCE_MS = 400
const DRAG_CLICK_THRESHOLD = 5
const NOTE_WIDTH = 228
const NOTE_HEIGHT = 112

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-1 focus-visible:ring-offset-background'

function cleanText(text?: string | null): string {
  if (!text) return ''
  return text.replace(/(?:\s*https?:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/g, '').trim()
}

export function CanvasView({
  posts,
  boardKey,
  loading = false,
  onOpen,
  tagColor,
}: CanvasViewProps) {
  const { locale, t, formatTagName } = useI18n()
  const viewportRef = useRef<HTMLDivElement>(null)

  const [pan, setPan] = useState<CanvasPoint>({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 760 })
  const [spacePressed, setSpacePressed] = useState(false)
  const [interactionMode, setInteractionMode] = useState<'pan' | 'select'>('pan')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [marqueeRect, setMarqueeRect] = useState<CanvasRect | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null)
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null)

  const [savedNodes, setSavedNodes] = useState<CanvasNode[]>([])
  const [nodeMap, setNodeMap] = useState<Record<string, NodePosition>>({})
  const [clusterGroups, setClusterGroups] = useState<CanvasClusterGroup[]>([])
  const [activeCluster, setActiveCluster] = useState<'color' | 'tag' | null>(null)
  const [notes, setNotes] = useState<CanvasNote[]>([])
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [canvasLoadedKey, setCanvasLoadedKey] = useState<string | null>(null)

  const panRef = useRef(pan)
  const zoomRef = useRef(zoom)
  const maxZRef = useRef(10)
  const dirtyNodesRef = useRef<Map<string, CanvasNodeInput>>(new Map())
  const flushTimerRef = useRef<number | null>(null)
  const boardKeyRef = useRef(boardKey)
  const noteInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map())

  useEffect(() => {
    panRef.current = pan
  }, [pan])

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  useEffect(() => {
    boardKeyRef.current = boardKey
  }, [boardKey])

  // Track viewport size for world-space culling.
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height })
      }
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Track Spacebar for Space+drag canvas panning (ignored while typing in note/input).
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      if (!el) return false
      const tag = el.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !isEditable(e.target)) {
        e.preventDefault()
        setSpacePressed(true)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  // Flush queued node updates to PUT /api/canvas/nodes.
  const flushDirtyNodes = useCallback(async (targetBoardKey?: string) => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
    const batch = Array.from(dirtyNodesRef.current.values())
    if (batch.length === 0) return
    dirtyNodesRef.current.clear()
    try {
      await canvasApi.upsertNodes(targetBoardKey ?? boardKeyRef.current, batch)
    } catch {
      /* best-effort persistence; next drag retries */
    }
  }, [])

  const scheduleNodePersist = useCallback(
    (items: CanvasNodeInput[]) => {
      for (const item of items) {
        dirtyNodesRef.current.set(item.post_id, item)
      }
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current)
      }
      flushTimerRef.current = window.setTimeout(() => {
        void flushDirtyNodes()
      }, DEBOUNCE_MS)
    },
    [flushDirtyNodes],
  )

  // Flush any pending drags on unmount.
  useEffect(() => {
    const dirtyMap = dirtyNodesRef.current
    const currentKey = boardKey
    return () => {
      if (dirtyMap.size > 0) {
        void flushDirtyNodes(currentKey)
      }
    }
  }, [boardKey, flushDirtyNodes])

  // Load persisted nodes & notes for active boardKey.
  useEffect(() => {
    let alive = true
    void canvasApi
      .getCanvas(boardKey)
      .then((res) => {
        if (!alive) return
        setSavedNodes(res.nodes ?? [])
        setNotes(res.notes ?? [])
        const maxSavedZ = (res.nodes ?? []).reduce(
          (acc, n) => Math.max(acc, n.z_index ?? 0),
          10,
        )
        maxZRef.current = Math.max(maxZRef.current, maxSavedZ + 1)
        setCanvasLoadedKey(boardKey)
      })
      .catch(() => {
        if (!alive) return
        setSavedNodes([])
        setNotes([])
        setCanvasLoadedKey(boardKey)
      })
    return () => {
      alive = false
    }
  }, [boardKey])

  // Merge initial auto-clustered positions with persisted nodes whenever posts or savedNodes change.
  const mergedLayout = useMemo(() => {
    return computeInitialCanvasPositions(posts, savedNodes, 'color', tagColor)
  }, [posts, savedNodes, tagColor])

  const effectivePositions = useMemo(() => {
    const out: Record<string, NodePosition> = {}
    for (const post of posts) {
      out[post.id] = nodeMap[post.id] ??
        mergedLayout.positions[post.id] ?? { x: 80, y: 120, z_index: 0 }
    }
    return out
  }, [posts, nodeMap, mergedLayout.positions])

  // Focus newly created/edited note textarea.
  useEffect(() => {
    if (!editingNoteId) return
    const raf = requestAnimationFrame(() => {
      const input = noteInputRefs.current.get(editingNoteId)
      input?.focus()
    })
    return () => cancelAnimationFrame(raf)
  }, [editingNoteId])

  // Zoom around a viewport point (defaults to viewport center).
  const applyZoom = useCallback((nextZoomRaw: number, clientX?: number, clientY?: number) => {
    const el = viewportRef.current
    const prevZoom = zoomRef.current
    const nextZoom = clampZoom(Number(nextZoomRaw.toFixed(3)))
    if (Math.abs(nextZoom - prevZoom) < 0.001) return

    if (el) {
      const rect = el.getBoundingClientRect()
      const anchorX = clientX !== undefined ? clientX - rect.left : rect.width / 2
      const anchorY = clientY !== undefined ? clientY - rect.top : rect.height / 2
      const prevPan = panRef.current
      const worldX = (anchorX - prevPan.x) / prevZoom
      const worldY = (anchorY - prevPan.y) / prevZoom
      const nextPan = {
        x: anchorX - worldX * nextZoom,
        y: anchorY - worldY * nextZoom,
      }
      panRef.current = nextPan
      setPan(nextPan)
    }

    zoomRef.current = nextZoom
    setZoom(nextZoom)
  }, [])

  // Wheel / pinch zoom listener (non-passive so we prevent page scroll while zooming).
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest('textarea')) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.006)
        applyZoom(zoomRef.current * factor, e.clientX, e.clientY)
      } else {
        // Smooth wheel zoom toward cursor
        const step = e.deltaY > 0 ? 0.92 : 1.08
        applyZoom(zoomRef.current * step, e.clientX, e.clientY)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [applyZoom])

  // Panning on empty background (or Space+drag) & Marquee multi-select (select mode or Shift+drag).
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    if (target.closest('[data-canvas-ui]')) return
    if (!spacePressed && (target.closest('[data-canvas-node]') || target.closest('[data-canvas-note]'))) {
      return
    }
    e.preventDefault()

    const shouldMarquee = !spacePressed && (interactionMode === 'select' || e.shiftKey)
    if (shouldMarquee) {
      const el = viewportRef.current
      if (!el) return
      const box = el.getBoundingClientRect()
      const startX = e.clientX - box.left
      const startY = e.clientY - box.top
      const startWorld = screenToWorld(startX, startY, panRef.current, zoomRef.current)
      let currentScreenRect: CanvasRect = { x: startX, y: startY, width: 0, height: 0 }
      setMarqueeRect(currentScreenRect)

      const onMove = (ev: PointerEvent) => {
        const curX = ev.clientX - box.left
        const curY = ev.clientY - box.top
        currentScreenRect = {
          x: Math.min(startX, curX),
          y: Math.min(startY, curY),
          width: Math.abs(curX - startX),
          height: Math.abs(curY - startY),
        }
        setMarqueeRect(currentScreenRect)
      }

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setMarqueeRect(null)

        if (currentScreenRect.width < 6 && currentScreenRect.height < 6) {
          setSelectedIds([])
          return
        }
        const endWorld = screenToWorld(
          ev.clientX - box.left,
          ev.clientY - box.top,
          panRef.current,
          zoomRef.current,
        )
        const worldBox: CanvasRect = {
          x: Math.min(startWorld.x, endWorld.x),
          y: Math.min(startWorld.y, endWorld.y),
          width: Math.abs(endWorld.x - startWorld.x),
          height: Math.abs(endWorld.y - startWorld.y),
        }
        const hits: string[] = []
        for (const post of posts) {
          const pos = effectivePositions[post.id] ?? { x: 80, y: 120, z_index: 0 }
          const size = getCardSize(post)
          if (rectsIntersect(worldBox, { x: pos.x, y: pos.y, width: size.width, height: size.height })) {
            hits.push(post.id)
          }
        }
        setSelectedIds(hits)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }

    if (selectedIds.length > 0) setSelectedIds([])
    setIsPanning(true)
    const startX = e.clientX
    const startY = e.clientY
    const origPan = { ...panRef.current }

    const onMove = (ev: PointerEvent) => {
      const next = {
        x: origPan.x + (ev.clientX - startX),
        y: origPan.y + (ev.clientY - startY),
      }
      panRef.current = next
      setPan(next)
    }
    const onUp = () => {
      setIsPanning(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // Double-click empty canvas to create a persisted freeform text note.
  const handleViewportDoubleClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (
      target.closest('[data-canvas-node]') ||
      target.closest('[data-canvas-note]') ||
      target.closest('[data-canvas-ui]')
    ) {
      return
    }
    const el = viewportRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const world = screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      panRef.current,
      zoomRef.current,
    )
    const x = Math.round(world.x)
    const y = Math.round(world.y)

    try {
      const created = await canvasApi.createNote({
        board_key: boardKey,
        x,
        y,
        text: '',
      })
      setNotes((prev) => [...prev, created])
      setEditingNoteId(created.id)
    } catch {
      /* ignore transient creation errors */
    }
  }

  // Free drag card (or entire multi-selection group) with click disambiguation + 400ms debounced PUT /api/canvas/nodes.
  const handleCardPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    post: Post,
  ) => {
    if (e.button !== 0 || spacePressed) return
    e.stopPropagation()

    // Shift+click toggles card membership in selection without dragging.
    if (e.shiftKey) {
      setSelectedIds((prev) =>
        prev.includes(post.id) ? prev.filter((id) => id !== post.id) : [...prev, post.id],
      )
      return
    }

    const cardRect = e.currentTarget.getBoundingClientRect()
    const startClientX = e.clientX
    const startClientY = e.clientY
    const movingIds = selectedIds.includes(post.id) && selectedIds.length > 1 ? selectedIds : [post.id]
    const initialPositions = new Map<string, NodePosition>()
    for (const id of movingIds) {
      const base = effectivePositions[id] ?? { x: 80, y: 120, z_index: 0 }
      initialPositions.set(id, { ...base, z_index: ++maxZRef.current })
    }
    let moved = false
    let latestPositions = new Map(initialPositions)

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX
      const dy = ev.clientY - startClientY
      if (!moved && Math.hypot(dx, dy) > DRAG_CLICK_THRESHOLD) {
        moved = true
        setDraggingCardId(post.id)
      }
      if (!moved) return
      const curZoom = zoomRef.current
      const wdx = dx / curZoom
      const wdy = dy / curZoom
      const nextMap = new Map<string, NodePosition>()
      for (const [id, initPos] of initialPositions) {
        nextMap.set(id, {
          x: Math.round(initPos.x + wdx),
          y: Math.round(initPos.y + wdy),
          z_index: initPos.z_index,
        })
      }
      latestPositions = nextMap
      setNodeMap((prev) => {
        const merged = { ...prev }
        for (const [id, pos] of nextMap) merged[id] = pos
        return merged
      })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDraggingCardId(null)

      if (moved) {
        const nowIso = new Date().toISOString()
        const movingSet = new Set(movingIds)
        const persistBatch: CanvasNodeInput[] = []
        const updatedRecords: CanvasNode[] = []
        for (const [id, pos] of latestPositions) {
          persistBatch.push({
            post_id: id,
            x: pos.x,
            y: pos.y,
            z_index: pos.z_index,
          })
          updatedRecords.push({
            board_key: boardKey,
            post_id: id,
            x: pos.x,
            y: pos.y,
            z_index: pos.z_index,
            updated_at: nowIso,
          })
        }
        setSavedNodes((prev) => [
          ...prev.filter((n) => !movingSet.has(n.post_id)),
          ...updatedRecords,
        ])
        scheduleNodePersist(persistBatch)
      } else {
        onOpen(post, cardRect)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // Draggable freeform note repositioning.
  const handleNoteDragStart = (
    e: React.PointerEvent<HTMLDivElement>,
    note: CanvasNote,
  ) => {
    if (e.button !== 0 || spacePressed) return
    e.stopPropagation()
    const startClientX = e.clientX
    const startClientY = e.clientY
    const startX = note.x
    const startY = note.y
    let latestX = startX
    let latestY = startY
    let moved = false
    setDraggingNoteId(note.id)

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX
      const dy = ev.clientY - startClientY
      if (!moved && Math.hypot(dx, dy) > 2) moved = true
      if (!moved) return
      const curZoom = zoomRef.current
      latestX = Math.round(startX + dx / curZoom)
      latestY = Math.round(startY + dy / curZoom)
      setNotes((prev) =>
        prev.map((n) => (n.id === note.id ? { ...n, x: latestX, y: latestY } : n)),
      )
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDraggingNoteId(null)
      if (moved) {
        void canvasApi.updateNote(note.id, { x: latestX, y: latestY }).catch(() => undefined)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const handleNoteTextChange = (noteId: string, text: string) => {
    setNotes((prev) => prev.map((n) => (n.id === noteId ? { ...n, text } : n)))
  }

  const handleNoteBlur = (note: CanvasNote) => {
    setEditingNoteId((prev) => (prev === note.id ? null : prev))
    void canvasApi.updateNote(note.id, { text: note.text }).catch(() => undefined)
  }

  const handleDeleteNote = (noteId: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== noteId))
    void canvasApi.deleteNote(noteId).catch(() => undefined)
  }

  // Automatic clustering actions (persisted via debounced PUT /api/canvas/nodes).
  const applyClusterLayout = (mode: 'color' | 'tag') => {
    const layout =
      mode === 'color' ? clusterByColor(posts) : clusterByTag(posts, tagColor)
    const nextMap: Record<string, NodePosition> = {}
    const persistBatch: CanvasNodeInput[] = []
    posts.forEach((post, index) => {
      const pt = layout.positions[post.id]
      if (!pt) return
      nextMap[post.id] = { x: pt.x, y: pt.y, z_index: index }
      persistBatch.push({
        post_id: post.id,
        x: pt.x,
        y: pt.y,
        z_index: index,
      })
    })
    setNodeMap(nextMap)
    setClusterGroups(layout.groups)
    setActiveCluster(mode)
    setPan({ x: 0, y: 0 })
    panRef.current = { x: 0, y: 0 }
    setZoom(1)
    zoomRef.current = 1
    scheduleNodePersist(persistBatch)
  }

  const handleResetView = () => {
    setPan({ x: 0, y: 0 })
    panRef.current = { x: 0, y: 0 }
    setZoom(1)
    zoomRef.current = 1
  }

  const handleFitToScreen = useCallback(() => {
    const rects: CanvasRect[] = posts.map((post) => {
      const pos = effectivePositions[post.id] ?? { x: 80, y: 120, z_index: 0 }
      const size = getCardSize(post)
      return { x: pos.x, y: pos.y, width: size.width, height: size.height }
    })
    for (const note of notes) {
      rects.push({ x: note.x, y: note.y, width: NOTE_WIDTH, height: NOTE_HEIGHT })
    }
    const fit = computeFitViewport(rects, viewportSize.width, viewportSize.height, 72)
    panRef.current = fit.pan
    zoomRef.current = fit.zoom
    setPan(fit.pan)
    setZoom(fit.zoom)
  }, [posts, notes, effectivePositions, viewportSize.width, viewportSize.height])

  // Keyboard shortcuts inside Canvas: Cmd/Ctrl+0 Fit to screen, Escape clears multi-selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        e.preventDefault()
        handleFitToScreen()
      } else if (e.key === 'Escape' && selectedIds.length > 0) {
        setSelectedIds([])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleFitToScreen, selectedIds.length])

  // Visible world rectangle for viewport culling.
  const worldViewport = useMemo(
    () => ({
      x: -pan.x / zoom,
      y: -pan.y / zoom,
      width: viewportSize.width / zoom,
      height: viewportSize.height / zoom,
    }),
    [pan.x, pan.y, zoom, viewportSize.width, viewportSize.height],
  )

  const visibleCards = useMemo(() => {
    const rects = posts.map((post) => {
      const pos = effectivePositions[post.id] ?? { x: 80, y: 120, z_index: 0 }
      const size = getCardSize(post)
      return {
        post,
        x: pos.x,
        y: pos.y,
        z_index: pos.z_index,
        width: size.width,
        height: size.height,
      }
    })
    return cullVisibleRects(rects, worldViewport, 280)
  }, [posts, effectivePositions, worldViewport])

  const visibleNotes = useMemo(() => {
    const rects = notes.map((note) => ({
      note,
      x: note.x,
      y: note.y,
      width: NOTE_WIDTH,
      height: NOTE_HEIGHT,
    }))
    return cullVisibleRects(rects, worldViewport, 280)
  }, [notes, worldViewport])

  const shownClusterGroups = useMemo(() => {
    if (clusterGroups.length > 0) return clusterGroups
    if (savedNodes.length === 0 && canvasLoadedKey === boardKey && posts.length > 0) {
      return mergedLayout.groups
    }
    return []
  }, [clusterGroups, savedNodes.length, canvasLoadedKey, boardKey, posts.length, mergedLayout.groups])

  const zoomPercent = Math.round(zoom * 100)

  return (
    <div
      ref={viewportRef}
      data-canvas-viewport
      data-canvas-zoom={zoomPercent}
      onPointerDown={handleViewportPointerDown}
      onDoubleClick={(e) => void handleViewportDoubleClick(e)}
      className={cn(
        'spatial-dot-grid relative h-[calc(100svh-148px)] min-h-[520px] w-full overflow-hidden rounded-[16px] border border-border/80 bg-card/40 select-none dark:bg-[#111114]/80',
        isPanning || spacePressed
          ? 'cursor-grabbing'
          : interactionMode === 'select'
            ? 'cursor-crosshair'
            : 'cursor-grab',
      )}
    >
      {/* Infinite 2D World Layer */}
      <div
        data-canvas-world
        className="absolute inset-0 origin-top-left will-change-transform"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        {/* Subtle Cluster Group Headers */}
        {shownClusterGroups.map((group) => (
          <div
            key={group.key}
            className="pointer-events-none absolute flex items-center gap-2 whitespace-nowrap text-[12px] font-medium text-muted-foreground"
            style={{
              left: group.x,
              top: group.y,
            }}
          >
            {group.swatch ? (
              <span
                className="size-2.5 rounded-[3px] ring-1 ring-inset ring-black/15 dark:ring-white/20"
                style={{ backgroundColor: group.swatch }}
              />
            ) : null}
            <span className="text-foreground/85">
              {activeCluster === 'tag' && group.key !== '__untagged__'
                ? formatTagName(group.key)
                : locale === 'zh'
                  ? group.labelZh
                  : group.labelEn}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-subtle">
              {group.count}
            </span>
          </div>
        ))}

        {/* Draggable Post Cards */}
        {visibleCards.map(({ post, x, y, z_index, width, height }) => {
          const mediaList = (post.media ?? [])
            .filter((m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'gif')
            .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          const firstMedia = mediaList[0]
          const firstIsVideo = isVideoMedia(firstMedia)
          const thumbSrc = firstIsVideo
            ? post.poster_url || null
            : firstMedia?.url || null
          const handle = post.author_handle?.replace(/^@/, '')
          const authorLabel = handle ? `@${handle}` : post.author_name || t('common.unknownAuthor')
          const annotationCount = post.annotation_count ?? 0
          const isDragging =
            draggingCardId === post.id ||
            (draggingCardId !== null && selectedIds.includes(draggingCardId) && selectedIds.includes(post.id))
          const isSelected = selectedIds.includes(post.id)
          const snippet = cleanText(post.text)

          return (
            <div
              key={post.id}
              data-canvas-node={post.id}
              data-canvas-selected={isSelected ? 'true' : 'false'}
              data-canvas-x={x}
              data-canvas-y={y}
              onPointerDown={(e) => handleCardPointerDown(e, post)}
              style={{
                left: x,
                top: y,
                width,
                height,
                zIndex: isDragging ? 9999 : isSelected ? Math.max(z_index, 3000) : z_index,
              }}
              className={cn(
                'group absolute overflow-hidden rounded-[14px] bg-card ring-1 ring-inset ring-black/[0.08] transition-shadow dark:ring-white/[0.12]',
                isDragging
                  ? 'cursor-grabbing shadow-[0_22px_48px_-14px_rgba(0,0,0,0.34)] ring-2 ring-foreground/45'
                  : isSelected
                    ? 'cursor-grab shadow-[0_14px_32px_-10px_rgba(0,0,0,0.24)] ring-2 ring-foreground'
                    : 'spatial-card cursor-pointer hover:ring-foreground/25',
              )}
            >
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt={snippet || authorLabel}
                  draggable={false}
                  loading="lazy"
                  className="pointer-events-none size-full object-cover object-top"
                />
              ) : firstIsVideo && firstMedia ? (
                <video
                  src={firstMedia.url}
                  muted
                  playsInline
                  preload="metadata"
                  className="pointer-events-none size-full object-cover"
                />
              ) : (
                <div className="flex size-full flex-col justify-between bg-card p-3.5 text-left">
                  <p className="line-clamp-5 text-[12.5px] leading-relaxed text-foreground">
                    {snippet || t('post.textPostPlaceholder')}
                  </p>
                  <span className="truncate text-[10.5px] text-subtle">
                    {authorLabel}
                  </span>
                </div>
              )}

              {firstIsVideo ? (
                <span className="pointer-events-none absolute top-2 left-2 flex size-6 items-center justify-center rounded-full bg-black/38 text-white ring-1 ring-white/28 backdrop-blur-md">
                  <Play className="ml-0.5 size-2.5 fill-current" />
                </span>
              ) : null}

              {annotationCount > 0 ? (
                <span className="pointer-events-none absolute top-2 right-2 inline-flex items-center gap-0.5 rounded-full bg-white/90 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#161618] shadow-xs ring-1 ring-black/[0.08] backdrop-blur-md dark:bg-[#141418]/88 dark:text-[#f5f5f7] dark:ring-white/[0.15]">
                  <MapPin className="size-2.5" strokeWidth={2.2} />
                  {annotationCount}
                </span>
              ) : null}

              {/* Quiet hover author caption */}
              {thumbSrc || firstIsVideo ? (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent px-2.5 pt-6 pb-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                  <span className="block truncate text-[11px] font-medium text-white">
                    {authorLabel}
                  </span>
                </div>
              ) : null}
            </div>
          )
        })}

        {/* Freeform Borderless Editorial Canvas Notes */}
        {visibleNotes.map(({ note }) => {
          const isDragging = draggingNoteId === note.id
          const isEditing = editingNoteId === note.id
          const isEmpty = note.text.trim().length === 0
          const showChrome = isDragging || isEditing || isEmpty
          return (
            <div
              key={note.id}
              data-canvas-note={note.id}
              data-canvas-note-borderless={showChrome ? 'false' : 'true'}
              data-canvas-note-x={note.x}
              data-canvas-note-y={note.y}
              style={{
                left: note.x,
                top: note.y,
                width: NOTE_WIDTH,
                zIndex: isDragging ? 9998 : isEditing ? 6000 : 4000,
              }}
              className={cn(
                'group/note absolute flex flex-col rounded-[12px] p-1.5 text-foreground transition-[background-color,border-color,box-shadow] duration-150',
                showChrome
                  ? 'spatial-glass-strong shadow-md ring-1 ring-border-strong/60'
                  : 'border border-transparent bg-transparent hover:border-border/80 hover:bg-card/85 hover:shadow-sm hover:backdrop-blur-md dark:hover:bg-card/75',
                isDragging && 'shadow-xl ring-2 ring-foreground/25',
              )}
            >
              <div
                onPointerDown={(e) => handleNoteDragStart(e, note)}
                className={cn(
                  'mb-0.5 flex cursor-grab items-center justify-between gap-1 px-1 text-subtle transition-opacity duration-150 active:cursor-grabbing',
                  showChrome
                    ? 'opacity-100'
                    : 'opacity-0 group-hover/note:opacity-100 group-focus-within/note:opacity-100',
                )}
              >
                <span className="inline-flex items-center gap-1 text-[10px] font-medium">
                  <GripHorizontal className="size-3.5 opacity-70" />
                </span>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => handleDeleteNote(note.id)}
                  aria-label={t('canvas.deleteNote')}
                  title={t('canvas.deleteNote')}
                  className="flex size-5 items-center justify-center rounded-[5px] text-subtle transition-colors hover:bg-destructive/15 hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
              <textarea
                ref={(el) => {
                  if (el) noteInputRefs.current.set(note.id, el)
                  else noteInputRefs.current.delete(note.id)
                }}
                value={note.text}
                rows={isEmpty || isEditing ? 3 : Math.max(1, Math.min(5, note.text.split('\n').length))}
                placeholder={t('canvas.notePlaceholder')}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => handleNoteTextChange(note.id, e.target.value)}
                onFocus={() => setEditingNoteId(note.id)}
                onBlur={() => handleNoteBlur(note)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.currentTarget.blur()
                  }
                }}
                className="w-full resize-none rounded-[7px] bg-transparent px-1.5 py-0.5 text-[13.5px] font-medium leading-[1.45] tracking-[-0.01em] text-foreground/90 outline-none placeholder:font-normal placeholder:text-subtle/75 focus:bg-foreground/[0.03] dark:focus:bg-white/[0.04]"
              />
            </div>
          )
        })}
      </div>

      {/* Marquee Selection Rectangle Overlay */}
      {marqueeRect && (marqueeRect.width > 3 || marqueeRect.height > 3) ? (
        <div
          data-canvas-marquee="true"
          className="pointer-events-none absolute z-30 rounded-[6px] border border-foreground/70 bg-foreground/[0.08]"
          style={{
            left: marqueeRect.x,
            top: marqueeRect.y,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
        />
      ) : null}

      {/* Multi-selection floating pill (bottom-left to mirror bottom-right zoom pill with zero toolbar overlap) */}
      {selectedIds.length > 0 ? (
        <div
          data-canvas-ui
          data-canvas-selection-bar="true"
          className="spatial-glass-strong absolute bottom-3 left-3 z-20 flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-medium text-foreground shadow-md"
        >
          <span className="font-mono tabular-nums">
            {locale === 'zh' ? `已选 ${selectedIds.length} 项` : `${selectedIds.length} selected`}
          </span>
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            {locale === 'zh' ? '· 拖动任意卡片整体移动' : '· Drag any card to move group'}
          </span>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            aria-label={t('common.close')}
            className="flex size-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}

      {/* Top-Left Cluster, Interaction Mode & Fit Toolbar */}
      <div
        data-canvas-ui
        className="spatial-glass-strong absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1 rounded-[12px] p-1"
      >
        <button
          type="button"
          data-canvas-mode="pan"
          aria-pressed={interactionMode === 'pan'}
          onClick={() => setInteractionMode('pan')}
          title={locale === 'zh' ? '抓手平移' : 'Pan canvas'}
          className={cn(
            'inline-flex h-7.5 items-center gap-1 rounded-[8px] px-2 text-[12px] font-medium transition-colors',
            FOCUS_RING,
            interactionMode === 'pan'
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground',
          )}
        >
          <Hand className="size-3.5" strokeWidth={1.8} />
        </button>

        <button
          type="button"
          data-canvas-mode="select"
          aria-pressed={interactionMode === 'select'}
          onClick={() => setInteractionMode('select')}
          title={locale === 'zh' ? '框选多张卡片 (或按住 Shift 拖拽)' : 'Marquee select (or Shift+drag)'}
          className={cn(
            'inline-flex h-7.5 items-center gap-1 rounded-[8px] px-2 text-[12px] font-medium transition-colors',
            FOCUS_RING,
            interactionMode === 'select'
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground',
          )}
        >
          <BoxSelect className="size-3.5" strokeWidth={1.8} />
        </button>

        <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

        <button
          type="button"
          onClick={() => applyClusterLayout('color')}
          className={cn(
            'inline-flex h-7.5 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium transition-colors',
            FOCUS_RING,
            activeCluster === 'color'
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground',
          )}
        >
          <Palette className="size-3.5" strokeWidth={1.8} />
          <span>{t('canvas.clusterColor')}</span>
        </button>

        <button
          type="button"
          onClick={() => applyClusterLayout('tag')}
          className={cn(
            'inline-flex h-7.5 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium transition-colors',
            FOCUS_RING,
            activeCluster === 'tag'
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground',
          )}
        >
          <TagIcon className="size-3.5" strokeWidth={1.8} />
          <span>{t('canvas.clusterTag')}</span>
        </button>

        <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

        <button
          type="button"
          data-canvas-fit="true"
          onClick={handleFitToScreen}
          title={locale === 'zh' ? '适应全画布 (Ctrl+0)' : 'Fit to screen (Ctrl+0)'}
          className={cn(
            'inline-flex h-7.5 items-center gap-1 rounded-[8px] px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
            FOCUS_RING,
          )}
        >
          <Maximize2 className="size-3.5" strokeWidth={1.8} />
          <span className="hidden sm:inline">{locale === 'zh' ? '适应视图' : 'Fit'}</span>
        </button>

        <button
          type="button"
          onClick={handleResetView}
          className={cn(
            'inline-flex h-7.5 items-center gap-1 rounded-[8px] px-2 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
            FOCUS_RING,
          )}
          title={t('canvas.resetView')}
          aria-label={t('canvas.resetView')}
        >
          <RotateCcw className="size-3.5" strokeWidth={1.8} />
        </button>
      </div>

      {/* Subtle top-right hint */}
      <div
        data-canvas-ui
        className="pointer-events-none absolute top-3.5 right-3.5 z-10 hidden rounded-full bg-card/75 px-3 py-1 text-[11px] text-subtle ring-1 ring-border/70 backdrop-blur-md md:block"
      >
        {t('canvas.hint')}
      </div>

      {/* Bottom-Right Zoom Pill (− / % / +) */}
      <div
        data-canvas-ui
        className="spatial-glass-strong absolute right-3 bottom-3 z-20 inline-flex items-center gap-0.5 rounded-full p-1"
      >
        <button
          type="button"
          onClick={() => applyZoom(zoom - 0.25)}
          disabled={zoom <= CANVAS_ZOOM_MIN + 0.001}
          aria-label={t('canvas.zoomOut')}
          title={t('canvas.zoomOut')}
          className={cn(
            'flex size-7 items-center justify-center rounded-full text-foreground transition-colors hover:bg-foreground/[0.07] disabled:opacity-40',
            FOCUS_RING,
          )}
        >
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          title={t('canvas.resetView')}
          data-canvas-zoom-label
          className={cn(
            'min-w-[46px] rounded-full px-1.5 py-0.5 text-center font-mono text-[11.5px] font-semibold tabular-nums text-foreground transition-colors hover:bg-foreground/[0.06]',
            FOCUS_RING,
          )}
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          onClick={() => applyZoom(zoom + 0.25)}
          disabled={zoom >= CANVAS_ZOOM_MAX - 0.001}
          aria-label={t('canvas.zoomIn')}
          title={t('canvas.zoomIn')}
          className={cn(
            'flex size-7 items-center justify-center rounded-full text-foreground transition-colors hover:bg-foreground/[0.07] disabled:opacity-40',
            FOCUS_RING,
          )}
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      {!loading && posts.length === 0 && notes.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="spatial-glass-strong rounded-[14px] px-5 py-3 text-center text-xs text-muted-foreground">
            {t('canvas.emptyHint')}
          </div>
        </div>
      ) : null}
    </div>
  )
}
