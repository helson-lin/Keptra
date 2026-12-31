import { useEffect, useMemo, useRef, useState } from 'react'
import {
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'

import { ColorFilterPicker } from '@/components/board/ColorFilterPicker'
import { getSortOptions } from '@/lib/format'
import { useI18n, type TranslationKey } from '@/lib/i18n'
import type {
  AspectKey,
  Filters,
  MediaKind,
  PlatformKey,
  SinceFilter,
  SortKey,
} from '@/lib/types'
import { cn } from '@/lib/utils'

interface FloatingSearchDockProps {
  visible: boolean
  sidebarCollapsed?: boolean
  filters: Filters
  busy: boolean
  onQ: (q: string) => void
  onKind: (kind: MediaKind | null) => void
  onSince: (since: SinceFilter | null) => void
  onPlatform: (platform: PlatformKey | null) => void
  onAspect: (aspect: AspectKey | null) => void
  onColor: (hex: string, threshold: number | null) => void
  onClearColor: () => void
  onSort: (sort: SortKey) => void
  onReset: () => void
  onRetagAll: () => void
  onFocusBoard?: () => void
}

const KINDS: { value: MediaKind | 'all'; labelKey: TranslationKey }[] = [
  { value: 'all', labelKey: 'kind.allTypes' },
  { value: 'video', labelKey: 'kind.videoOnly' },
  { value: 'image', labelKey: 'kind.imageOnly' },
  { value: 'text', labelKey: 'kind.textOnly' },
]

const PLATFORMS: { value: PlatformKey; labelKey: TranslationKey }[] = [
  { value: 'x', labelKey: 'platform.x' },
  { value: 'threads', labelKey: 'platform.threads' },
  { value: 'xiaohongshu', labelKey: 'platform.xiaohongshu' },
]

const ASPECTS: { value: AspectKey; labelKey: TranslationKey }[] = [
  { value: 'landscape', labelKey: 'aspect.landscape' },
  { value: 'portrait', labelKey: 'aspect.portrait' },
  { value: 'square', labelKey: 'aspect.square' },
  { value: 'tall', labelKey: 'aspect.tall' },
]

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-1 focus-visible:ring-offset-background'

export function FloatingSearchDock({
  visible,
  sidebarCollapsed = false,
  filters,
  busy,
  onQ,
  onKind,
  onSince,
  onPlatform,
  onAspect,
  onColor,
  onClearColor,
  onSort,
  onReset,
  onRetagAll,
  onFocusBoard,
}: FloatingSearchDockProps) {
  const { locale, t } = useI18n()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const shortcutLabel = useMemo(() => {
    if (typeof navigator === 'undefined') return 'Ctrl K'
    const platform =
      (navigator as Navigator & { userAgentData?: { platform?: string } })
        .userAgentData?.platform ||
      navigator.platform ||
      navigator.userAgent
    return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl K'
  }, [])

  const sortOptions = useMemo(
    () => getSortOptions(locale, { includeColor: Boolean(filters.color) }),
    [locale, filters.color],
  )

  const activeFilterCount =
    (filters.kind !== null ? 1 : 0) +
    (filters.since ? 1 : 0) +
    (filters.platform ? 1 : 0) +
    (filters.aspect ? 1 : 0) +
    (filters.color ? 1 : 0)

  const dirty =
    activeFilterCount > 0 ||
    filters.tag !== null ||
    Boolean(filters.since) ||
    filters.q.trim() !== ''

  // Global Cmd/Ctrl+K shortcut focuses the floating search input.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onFocusBoard?.()
        requestAnimationFrame(() => {
          inputRef.current?.focus()
          inputRef.current?.select()
        })
      } else if (e.key === 'Escape' && popoverOpen) {
        setPopoverOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onFocusBoard, popoverOpen])

  // Close popover when clicking outside.
  useEffect(() => {
    if (!popoverOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setPopoverOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [popoverOpen])

  if (!visible) return null

  return (
    <>
      <div
        aria-hidden="true"
        data-bottom-scrim="true"
        className="spatial-bottom-scrim pointer-events-none fixed inset-x-0 bottom-0 z-20 h-20"
      />
      <div
        ref={containerRef}
        data-search-dock
        className={cn(
          'pointer-events-none fixed bottom-4 left-1/2 z-30 flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col items-end gap-2 transition-[left] duration-200 ease-out motion-reduce:transition-none',
          sidebarCollapsed ? 'lg:left-1/2' : 'lg:left-[calc(50%+118px)]',
        )}
      >
      {/* Floating Filter & Sort Popover */}
      {popoverOpen ? (
        <div
          role="dialog"
          aria-label={t('spatial.filtersTitle')}
          className="spatial-glass-strong pointer-events-auto max-h-[min(72vh,540px)] w-[min(336px,calc(100vw-24px))] overflow-y-auto rounded-[16px] p-3.5 text-foreground"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-foreground">
              {t('spatial.filtersTitle')}
            </span>
            <div className="flex items-center gap-1">
              {dirty ? (
                <button
                  type="button"
                  onClick={onReset}
                  className={cn(
                    'inline-flex h-6.5 items-center gap-1 rounded-[7px] px-2 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
                    FOCUS_RING,
                  )}
                >
                  <RotateCcw className="size-3" />
                  <span>{t('common.reset')}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPopoverOpen(false)}
                aria-label={t('common.close')}
                className={cn(
                  'flex size-6.5 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
                  FOCUS_RING,
                )}
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-3.5">
            {/* Sort */}
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-subtle">
                {t('sort.label')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {sortOptions.map((opt) => {
                  const active = filters.sort === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSort(opt.value)}
                      className={cn(
                        'inline-flex h-7 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium transition-colors',
                        FOCUS_RING,
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary/90 text-muted-foreground hover:bg-border/70 hover:text-foreground',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Time Range (since) */}
            {filters.deleted !== 'only' ? (
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-subtle">
                  {t('jobs.colTime')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { value: null, labelKey: 'common.all' },
                      { value: 'today', labelKey: 'spatial.today' },
                      { value: '7d', labelKey: 'spatial.last7Days' },
                    ] as const
                  ).map((item) => {
                    const active = (filters.since ?? null) === item.value
                    return (
                      <button
                        key={item.value ?? 'all'}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSince(item.value)}
                        className={cn(
                          'inline-flex h-7 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium transition-colors',
                          FOCUS_RING,
                          active
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary/90 text-muted-foreground hover:bg-border/70 hover:text-foreground',
                        )}
                      >
                        {t(item.labelKey)}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {/* Media Type */}
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-subtle">
                {t('filter.mediaType')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {KINDS.map((k) => {
                  const active = (filters.kind ?? 'all') === k.value
                  return (
                    <button
                      key={k.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onKind(k.value === 'all' ? null : (k.value as MediaKind))}
                      className={cn(
                        'inline-flex h-7 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium transition-colors',
                        FOCUS_RING,
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary/90 text-muted-foreground hover:bg-border/70 hover:text-foreground',
                      )}
                    >
                      {t(k.labelKey)}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Platform */}
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-subtle">
                {t('filter.platformHeading')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PLATFORMS.map((p) => {
                  const active = filters.platform === p.value
                  return (
                    <button
                      key={p.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onPlatform(active ? null : p.value)}
                      className={cn(
                        'inline-flex h-7 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium transition-colors',
                        FOCUS_RING,
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary/90 text-muted-foreground hover:bg-border/70 hover:text-foreground',
                      )}
                    >
                      {t(p.labelKey)}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Aspect Ratio */}
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-subtle">
                {t('filter.aspectHeading')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {ASPECTS.map((a) => {
                  const active = filters.aspect === a.value
                  return (
                    <button
                      key={a.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onAspect(active ? null : a.value)}
                      className={cn(
                        'inline-flex h-7 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium transition-colors',
                        FOCUS_RING,
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary/90 text-muted-foreground hover:bg-border/70 hover:text-foreground',
                      )}
                    >
                      {t(a.labelKey)}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Color Palette */}
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-subtle">
                {t('filter.colorHeading')}
              </p>
              <ColorFilterPicker
                value={filters.color}
                onSelect={onColor}
                onClear={onClearColor}
                compact
              />
            </div>

            {/* Footer Actions */}
            <div className="flex items-center justify-between border-t border-border/70 pt-2.5">
              <button
                type="button"
                onClick={() => {
                  onRetagAll()
                  setPopoverOpen(false)
                }}
                disabled={busy}
                className={cn(
                  'inline-flex h-7.5 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-50',
                  FOCUS_RING,
                )}
              >
                <Sparkles className="size-3.5" />
                <span>{t('filter.retagAll')}</span>
              </button>
              {dirty ? (
                <button
                  type="button"
                  onClick={() => {
                    onReset()
                    setPopoverOpen(false)
                  }}
                  className={cn(
                    'inline-flex h-7.5 items-center gap-1 rounded-[8px] px-2.5 text-[12px] font-medium text-foreground transition-colors hover:bg-foreground/[0.06]',
                    FOCUS_RING,
                  )}
                >
                  <RotateCcw className="size-3" />
                  <span>{t('filter.resetAll')}</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Floating Glass Search Pill + Filter Trigger */}
      <div className="pointer-events-auto flex items-center gap-2">
        <div className="spatial-glass-strong relative flex h-10 w-[min(300px,calc(100vw-76px))] items-center rounded-full px-3.5 transition-shadow focus-within:ring-2 focus-within:ring-ring/25 sm:w-[312px]">
          <Search
            className="size-3.5 shrink-0 text-muted-foreground"
            strokeWidth={2}
          />
          <input
            ref={inputRef}
            data-board-search
            type="text"
            value={filters.q}
            onChange={(e) => onQ(e.target.value)}
            placeholder={t('spatial.searchPlaceholder')}
            aria-label={t('nav.searchAria', { shortcut: shortcutLabel })}
            className="min-w-0 flex-1 bg-transparent px-2.5 text-[13px] text-foreground outline-none placeholder:text-subtle"
          />
          {filters.q ? (
            <button
              type="button"
              onClick={() => onQ('')}
              aria-label={t('nav.clearSearch')}
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground',
                FOCUS_RING,
              )}
            >
              <X className="size-3" />
            </button>
          ) : (
            <kbd className="pointer-events-none shrink-0 rounded-[5px] bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-medium text-subtle dark:bg-white/[0.08]">
              {shortcutLabel}
            </kbd>
          )}
        </div>

        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          aria-expanded={popoverOpen}
          aria-label={t('spatial.filtersTitle')}
          title={t('spatial.filtersTitle')}
          className={cn(
            'relative flex size-10 shrink-0 items-center justify-center rounded-full transition-colors',
            FOCUS_RING,
            popoverOpen || activeFilterCount > 0
              ? 'bg-primary text-primary-foreground shadow-md'
              : 'spatial-glass-strong text-muted-foreground hover:text-foreground',
          )}
        >
          <SlidersHorizontal className="size-4" strokeWidth={1.8} />
          {activeFilterCount > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-background font-mono text-[10px] font-bold tabular-nums text-foreground ring-1 ring-border">
              {activeFilterCount}
            </span>
          ) : null}
        </button>
      </div>
      </div>
    </>
  )
}
