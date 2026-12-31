import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AlertTriangle, Inbox, Layers, MapPin, Play, RotateCcw } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'
import {
  clampDepthOffset,
  computeVisibleDepthCards,
  formatDepthMeters,
  getDepthBounds,
  getDepthStrings,
  prefersReducedMotion,
} from '@/lib/depthLayout'
import { formatDuration, isVideoMedia } from '@/lib/format'
import { useI18n } from '@/lib/i18n'
import type { Post } from '@/lib/types'
import { cn } from '@/lib/utils'

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined
  }
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
  mq.addEventListener('change', onStoreChange)
  return () => mq.removeEventListener('change', onStoreChange)
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false)
}

function cleanText(text?: string | null): string {
  if (!text) return ''
  return text.replace(/(?:\s*https?:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/g, '').trim()
}

function resolveCardMedia(post: Post): {
  thumbUrl: string | null
  isVideo: boolean
  duration?: number | null
} {
  const mediaList = [...(post.media ?? [])]
    .filter((m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'gif')
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const first = mediaList[0]
  if (!first) return { thumbUrl: post.poster_url ?? null, isVideo: false }
  const video = isVideoMedia(first)
  return {
    thumbUrl: video ? (post.poster_url ?? null) : first.url,
    isVideo: video,
    duration: post.duration ?? first.duration,
  }
}

export function DepthView({
  posts,
  depthOffset,
  onDepthOffsetChange,
  onOpen,
  loading = false,
}: {
  posts: Post[]
  depthOffset: number
  onDepthOffsetChange: (next: number) => void
  onOpen: (post: Post, originRect?: DOMRect | null) => void
  loading?: boolean
}) {
  const { locale, t } = useI18n()
  const s = getDepthStrings(locale)
  const reducedMotion = usePrefersReducedMotion()

  const stageRef = useRef<HTMLDivElement>(null)
  const touchStartY = useRef<number | null>(null)
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 1120,
    height: 680,
  })
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [parallax, setParallax] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [showHint, setShowHint] = useState(true)

  const clampedOffset = useMemo(
    () => clampDepthOffset(depthOffset, posts.length),
    [depthOffset, posts.length],
  )
  const [smoothOffset, setSmoothOffset] = useState(clampedOffset)
  const smoothRef = useRef(clampedOffset)
  const offsetRef = useRef(clampedOffset)
  const countRef = useRef(posts.length)
  const changeRef = useRef(onDepthOffsetChange)

  // Auto-fade transient scroll hint after 2.5s so corners remain calm and gallery-like.
  useEffect(() => {
    const timer = window.setTimeout(() => setShowHint(false), 2500)
    return () => window.clearTimeout(timer)
  }, [])

  // Smooth spring-like rAF lerp toward target clampedOffset (bypassed when reducedMotion is active).
  useEffect(() => {
    if (reducedMotion) {
      smoothRef.current = clampedOffset
      return
    }
    let rafId = 0
    const tick = () => {
      const diff = clampedOffset - smoothRef.current
      if (Math.abs(diff) < 0.6) {
        smoothRef.current = clampedOffset
        setSmoothOffset(clampedOffset)
        return
      }
      const next = smoothRef.current + diff * 0.2
      smoothRef.current = next
      setSmoothOffset(next)
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [clampedOffset, reducedMotion])

  const renderedOffset = reducedMotion ? clampedOffset : smoothOffset

  useEffect(() => {
    offsetRef.current = clampedOffset
    countRef.current = posts.length
    changeRef.current = onDepthOffsetChange
  }, [clampedOffset, posts.length, onDepthOffsetChange])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const sync = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w > 0 && h > 0) {
        setStageSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h },
        )
      }
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Non-passive wheel listener so trackpad / mouse wheel flies smoothly along Z without page bounce.
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (countRef.current === 0) return
      e.preventDefault()
      const lineScale = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 220 : 1
      const rawDelta = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * lineScale
      const step = Math.max(-180, Math.min(180, rawDelta * 0.55))
      const next = clampDepthOffset(offsetRef.current + step, countRef.current)
      if (next !== offsetRef.current) {
        offsetRef.current = next
        changeRef.current(next)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const scene = useMemo(
    () =>
      computeVisibleDepthCards(posts, renderedOffset, {
        viewportWidth: stageSize.width,
        viewportHeight: stageSize.height,
        reducedMotion,
      }),
    [posts, renderedOffset, stageSize.width, stageSize.height, reducedMotion],
  )

  const { minOffset, maxOffset } = useMemo(() => getDepthBounds(posts.length), [posts.length])

  const nudgeDepth = useCallback(
    (delta: number) => {
      const next = clampDepthOffset(offsetRef.current + delta, countRef.current)
      if (next !== offsetRef.current) {
        offsetRef.current = next
        changeRef.current(next)
      }
    },
    [],
  )

  if (loading && posts.length === 0) {
    return (
      <div className="relative flex h-[calc(100svh-172px)] min-h-[460px] w-full items-center justify-center overflow-hidden rounded-[16px] border border-border/80 bg-card/50">
        <div className="grid grid-cols-3 gap-5 opacity-70">
          <Skeleton className="h-44 w-36 rounded-[14px]" />
          <Skeleton className="h-52 w-40 rounded-[14px]" />
          <Skeleton className="h-40 w-36 rounded-[14px]" />
        </div>
      </div>
    )
  }

  if (posts.length === 0) {
    return (
      <div className="flex h-[calc(100svh-172px)] min-h-[420px] flex-col items-center justify-center gap-3 rounded-[16px] border border-dashed border-border bg-card/40 px-6 text-center">
        <Inbox className="size-8 text-muted-foreground" strokeWidth={1.6} />
        <div className="max-w-sm">
          <p className="text-sm font-medium text-foreground">{s.emptyTitle}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.emptyDesc}</p>
        </div>
      </div>
    )
  }

  const focalPost = posts[scene.focusIndex] ?? posts[0]
  const focalHandle = focalPost?.author_handle?.replace(/^@/, '')
  const focalAuthor = focalHandle
    ? `@${focalHandle}`
    : focalPost?.author_name || t('common.unknownAuthor')

  return (
    <section
      ref={stageRef}
      tabIndex={0}
      aria-label={s.stageAria}
      data-depth-stage="true"
      data-depth-offset={clampedOffset}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'PageDown') {
          e.preventDefault()
          nudgeDepth(e.key === 'PageDown' ? 220 : 60)
        } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
          e.preventDefault()
          nudgeDepth(e.key === 'PageUp' ? -220 : -60)
        } else if (e.key === 'Home') {
          e.preventDefault()
          onDepthOffsetChange(0)
        }
      }}
      onTouchStart={(e) => {
        const touch = e.touches[0]
        touchStartY.current = touch ? touch.clientY : null
      }}
      onTouchMove={(e) => {
        const startY = touchStartY.current
        const touch = e.touches[0]
        if (startY === null || !touch) return
        const dy = startY - touch.clientY
        if (Math.abs(dy) >= 6) {
          touchStartY.current = touch.clientY
          nudgeDepth(dy * 1.1)
        }
      }}
      onTouchEnd={() => {
        touchStartY.current = null
      }}
      onMouseMove={(e) => {
        if (reducedMotion) return
        const rect = e.currentTarget.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
        setParallax({
          x: Math.max(-1, Math.min(1, nx)),
          y: Math.max(-1, Math.min(1, ny)),
        })
      }}
      onMouseLeave={() => {
        if (!reducedMotion) setParallax({ x: 0, y: 0 })
      }}
      className={cn(
        'relative h-[calc(100svh-172px)] min-h-[480px] w-full select-none overflow-hidden rounded-[16px] border border-border/80 outline-none focus-visible:ring-2 focus-visible:ring-ring/35',
        'bg-[radial-gradient(circle_at_50%_46%,#ffffff_0%,#f1f1ed_78%)] dark:bg-[radial-gradient(circle_at_50%_46%,#18181d_0%,#0c0c0f_82%)]',
      )}
      style={
        reducedMotion
          ? undefined
          : {
              perspective: '920px',
              perspectiveOrigin: `${(50 + parallax.x * 2.5).toFixed(2)}% ${(48 + parallax.y * 2.2).toFixed(2)}%`,
            }
      }
    >
      {/* Subtle radial depth rings for spatial orientation */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-40 dark:opacity-30"
      >
        <div className="size-[340px] rounded-full border border-border/40 sm:size-[520px]" />
        <div className="absolute size-[600px] rounded-full border border-border/25 sm:size-[880px]" />
      </div>

      {/* Top-left subtle focal context pill */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 z-[11000] flex max-w-[calc(100%-7rem)] items-center gap-2">
        <div className="spatial-glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11.5px] text-muted-foreground">
          <span className="font-mono font-semibold tabular-nums text-foreground">
            {scene.focusIndex + 1} / {scene.totalCount}
          </span>
          <span className="opacity-35">·</span>
          <span className="truncate font-medium text-foreground/90">{focalAuthor}</span>
          {reducedMotion ? (
            <span className="hidden rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline">
              {s.reducedMotionBadge}
            </span>
          ) : null}
        </div>
      </div>

      {/* 3D Z-Axis Windowed Cards Layer (strictly capped to ±24 cards around focusIndex) */}
      <div
        className="absolute inset-0"
        style={
          reducedMotion
            ? undefined
            : {
                transformStyle: 'preserve-3d',
                transform: `rotateY(${(parallax.x * 1.8).toFixed(2)}deg) rotateX(${(-parallax.y * 1.4).toFixed(2)}deg)`,
                transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
        }
      >
        {scene.cards.map((card) => {
          const { post, x, y, z, width, aspectRatio, visual } = card
          const { thumbUrl, isVideo, duration } = resolveCardMedia(post)
          const isHovered = hoveredId === post.id
          const annotationCount = post.annotation_count ?? 0
          const handle = post.author_handle?.replace(/^@/, '')
          const authorLabel = handle
            ? `@${handle}`
            : post.author_name || t('common.unknownAuthor')
          const cleaned = cleanText(post.text)
          const failed = post.status === 'failed'

          const hoverBoost = isHovered && visual.interactive ? 1.06 : 1
          const hoverZLift = isHovered && visual.interactive && !reducedMotion ? 26 : 0
          const transform = reducedMotion
            ? `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${(visual.scale * hoverBoost).toFixed(3)})`
            : `translate(-50%, -50%) translate3d(${x}px, ${y}px, ${z + hoverZLift}px) scale(${hoverBoost})`

          const appliedBlur = isHovered && visual.interactive ? 0 : visual.blur
          const appliedOpacity = isHovered && visual.interactive ? 1 : visual.opacity

          return (
            <button
              key={post.id}
              type="button"
              data-depth-card={post.id}
              data-depth-index={card.index}
              data-depth-z={Math.round(z)}
              data-depth-focal={visual.isFocal ? 'true' : 'false'}
              tabIndex={visual.interactive ? 0 : -1}
              aria-label={s.openPostAria(authorLabel)}
              onClick={(e) => onOpen(post, e.currentTarget.getBoundingClientRect())}
              onMouseEnter={() => setHoveredId(post.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === post.id ? null : prev))}
              className={cn(
                'group absolute top-[47%] left-1/2 overflow-hidden rounded-[14px] bg-card text-left outline-none',
                'ring-1 ring-black/[0.08] shadow-[0_18px_42px_-16px_rgba(0,0,0,0.24)] dark:ring-white/[0.12] dark:shadow-[0_22px_50px_-14px_rgba(0,0,0,0.78)]',
                'focus-visible:ring-2 focus-visible:ring-foreground',
                reducedMotion
                  ? 'transition-none'
                  : 'transition-[filter,opacity,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[transform,filter,opacity]',
                !visual.interactive && 'pointer-events-none',
              )}
              style={{
                width,
                transform,
                filter: appliedBlur > 0.1 ? `blur(${appliedBlur}px)` : 'none',
                opacity: appliedOpacity,
                zIndex: isHovered && visual.interactive ? 10800 : visual.zIndex,
              }}
            >
              {thumbUrl ? (
                <div
                  className="relative w-full overflow-hidden bg-secondary"
                  style={{ aspectRatio }}
                >
                  <img
                    src={thumbUrl}
                    alt={cleaned.slice(0, 60) || authorLabel}
                    loading="lazy"
                    draggable={false}
                    className="block size-full object-cover"
                  />
                  {isVideo ? (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="flex size-8 items-center justify-center rounded-full bg-black/38 text-white ring-1 ring-white/28 backdrop-blur-md">
                        <Play className="ml-0.5 size-3 fill-current" />
                      </span>
                      {duration ? (
                        <span className="absolute right-2 bottom-2 rounded-full bg-black/58 px-1.5 py-0.5 font-mono text-[9.5px] font-medium tabular-nums text-white">
                          {formatDuration(duration)}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </div>
              ) : failed ? (
                <div
                  className="flex w-full flex-col justify-between bg-[#fdecec]/85 p-3.5 text-[#a91d22] dark:bg-[#2a1717] dark:text-[#ff948e]"
                  style={{ aspectRatio: 1.15 }}
                >
                  <AlertTriangle className="size-4" />
                  <p className="line-clamp-3 text-[11.5px] font-medium leading-snug">
                    {t('post.downloadFailedBadge')}
                  </p>
                </div>
              ) : (
                <div
                  className="flex w-full flex-col justify-between bg-card p-3.5"
                  style={{ aspectRatio: 1.1 }}
                >
                  <p className="line-clamp-5 text-[12px] leading-relaxed text-foreground/90">
                    {cleaned || t('post.textPostPlaceholder')}
                  </p>
                  <span className="truncate text-[10.5px] font-medium text-muted-foreground">
                    {authorLabel}
                  </span>
                </div>
              )}

              {/* Annotation count badge when > 0 */}
              {annotationCount > 0 ? (
                <span className="pointer-events-none absolute top-2 right-2 z-20 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold leading-none tabular-nums text-[#161618] shadow-xs ring-1 ring-black/[0.08] backdrop-blur-md dark:bg-[#141418]/90 dark:text-[#f5f5f7] dark:ring-white/[0.16]">
                  <MapPin className="size-2.5 shrink-0" strokeWidth={2.3} />
                  <span>{annotationCount}</span>
                </span>
              ) : null}

              {/* Subtle author hover pill */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/68 via-black/20 to-transparent px-2.5 pt-6 pb-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
                <span className="block truncate text-[11px] font-medium text-white">
                  {authorLabel}
                </span>
              </div>
            </button>
          )
        })}
      </div>

      {/* Transient onboarding hint (fades out after 2.5s to keep corners calm) */}
      <div
        data-depth-hint="true"
        className={cn(
          'pointer-events-none absolute bottom-4 left-4 z-[11000] hidden transition-opacity duration-500 lg:block',
          showHint ? 'opacity-100' : 'opacity-0',
        )}
      >
        <span className="rounded-full bg-card/72 px-2.5 py-1 text-[11px] text-subtle backdrop-blur-sm">
          {s.scrollHint}
        </span>
      </div>

      {/* Floating Z-Axis Slider HUD — anchored cleanly at bottom-right (top-right on narrow mobile) to never collide with center search dock */}
      <div
        data-depth-hud="true"
        className="spatial-glass-strong absolute top-3.5 right-3.5 z-[11000] flex items-center gap-2 rounded-full px-3 py-1.5 text-[11.5px] text-muted-foreground sm:top-auto sm:right-4 sm:bottom-4"
      >
        <Layers className="size-3.5 shrink-0 text-foreground" strokeWidth={1.9} />
        <span className="hidden font-medium text-foreground sm:inline">{s.hudLabel}</span>
        <input
          type="range"
          min={minOffset}
          max={maxOffset}
          step={10}
          value={clampedOffset}
          aria-label={s.sliderAria}
          onChange={(e) => onDepthOffsetChange(Number(e.target.value))}
          className="h-1.5 w-24 cursor-pointer accent-foreground sm:w-32"
        />
        <span
          data-depth-value="true"
          className="min-w-11 text-right font-mono text-[11px] font-semibold tabular-nums text-foreground"
        >
          {formatDepthMeters(clampedOffset)}
        </span>
        <button
          type="button"
          onClick={() => onDepthOffsetChange(0)}
          disabled={clampedOffset === 0}
          aria-label={s.resetTitle}
          title={s.resetTitle}
          className="flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
        >
          <RotateCcw className="size-3" />
        </button>
      </div>
    </section>
  )
}
