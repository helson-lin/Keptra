import { useMemo } from 'react'
import {
  ArrowLeft,
  Frame,
  Layers,
  LayoutGrid,
  Menu,
  PanelLeftOpen,
  Plus,
  Trash2,
} from 'lucide-react'

import { useI18n, type TranslationKey } from '@/lib/i18n'
import { getSidebarShortcutLabel } from '@/lib/runtime'
import type { BoardViewMode, Filters, PageKey } from '@/lib/types'
import { cn } from '@/lib/utils'

interface SpatialTopbarProps {
  page: PageKey
  filters: Filters
  boardViewMode: BoardViewMode
  onBoardViewMode: (mode: BoardViewMode) => void
  total: number
  todayCount: number
  recentThumbs: string[]
  tagColor: (name: string) => string | undefined
  sidebarCollapsed?: boolean
  onExpandSidebar?: () => void
  onOpenMobileMenu: () => void
  onBackToBoard: () => void
  onAdd: () => void
}

const VIEW_MODES: {
  key: BoardViewMode
  labelKey: TranslationKey
  icon: typeof LayoutGrid
}[] = [
  { key: 'grid', labelKey: 'spatial.viewGrid', icon: LayoutGrid },
  { key: 'canvas', labelKey: 'spatial.viewCanvas', icon: Frame },
  { key: 'depth', labelKey: 'spatial.viewDepth', icon: Layers },
]

const PAGE_LABELS: Record<Exclude<PageKey, 'board'>, TranslationKey> = {
  tags: 'nav.tags',
  jobs: 'nav.jobs',
  settings: 'nav.settings',
}

const FALLBACK_SWATCHES = ['#27272a', '#52525b', '#a1a1aa']

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-1 focus-visible:ring-offset-background'

function getGreetingKey(): TranslationKey {
  const hour = new Date().getHours()
  if (hour < 12) return 'spatial.greetingMorning'
  if (hour < 18) return 'spatial.greetingAfternoon'
  return 'spatial.greetingEvening'
}

export function SpatialTopbar({
  page,
  filters,
  boardViewMode,
  onBoardViewMode,
  total,
  todayCount,
  recentThumbs,
  tagColor,
  sidebarCollapsed = false,
  onExpandSidebar,
  onOpenMobileMenu,
  onBackToBoard,
  onAdd,
}: SpatialTopbarProps) {
  const { t, formatTagName } = useI18n()
  const greetingKey = useMemo(() => getGreetingKey(), [])
  const shortcutLabel = useMemo(() => getSidebarShortcutLabel(), [])

  const isBoard = page === 'board'
  const isTrash = isBoard && filters.deleted === 'only'
  const isToday = isBoard && !isTrash && filters.since === 'today'
  const activeTag = isBoard && !isTrash ? filters.tag : null

  return (
    <header
      data-top-scrim="true"
      className="spatial-top-scrim sticky top-0 z-20 shrink-0 px-4 pt-3 pb-4 sm:px-6 lg:px-7 lg:pt-3.5"
    >
      <div className="flex min-h-[38px] items-center justify-between gap-3">
        {/* Left: Mobile drawer button / Desktop expand button + Greeting / Context */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label={t('spatial.openMenu')}
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card/90 text-foreground shadow-2xs backdrop-blur-md transition-colors hover:border-border-strong lg:hidden',
              FOCUS_RING,
            )}
          >
            <Menu className="size-4" strokeWidth={1.8} />
          </button>

          {sidebarCollapsed && onExpandSidebar ? (
            <button
              type="button"
              data-sidebar-expand
              onClick={onExpandSidebar}
              aria-label={t('spatial.expandSidebar', { shortcut: shortcutLabel })}
              title={t('spatial.expandSidebar', { shortcut: shortcutLabel })}
              className={cn(
                'hidden size-8.5 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card/90 text-foreground shadow-2xs backdrop-blur-md transition-colors hover:border-border-strong lg:flex',
                FOCUS_RING,
              )}
            >
              <PanelLeftOpen className="size-4" strokeWidth={1.8} />
            </button>
          ) : null}

          {isBoard ? (
            isTrash ? (
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-destructive/10 text-destructive">
                  <Trash2 className="size-3.5" strokeWidth={1.8} />
                </span>
                <span className="truncate text-[14.5px] font-semibold text-foreground">
                  {t('trash.title')}
                </span>
                <span className="shrink-0 font-mono text-[12px] tabular-nums text-subtle">
                  {total}
                </span>
              </div>
            ) : activeTag ? (
              <div className="flex min-w-0 items-center gap-2 text-[13.5px]">
                <button
                  type="button"
                  onClick={onBackToBoard}
                  className="hidden shrink-0 text-subtle transition-colors hover:text-foreground sm:inline"
                >
                  Keptra
                </button>
                <span className="hidden text-subtle/60 sm:inline" aria-hidden="true">
                  /
                </span>
                {activeTag !== '__untagged__' ? (
                  <span
                    className="size-2.5 shrink-0 rounded-[3px] ring-1 ring-inset ring-black/15 dark:ring-white/20"
                    style={{ backgroundColor: tagColor(activeTag) ?? 'var(--brand)' }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="truncate font-semibold text-foreground">
                  {activeTag === '__untagged__'
                    ? t('common.untagged')
                    : formatTagName(activeTag)}
                </span>
                <span className="shrink-0 font-mono text-[12px] tabular-nums text-subtle">
                  {total}
                </span>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2 text-[13.5px] text-muted-foreground">
                <span className="truncate">
                  <span className="hidden sm:inline">{t(greetingKey)} </span>
                  <strong className="font-semibold text-foreground">Keptra</strong>
                </span>

                {/* Mini overlapping thumbnail stack */}
                <span
                  className="hidden shrink-0 items-center pl-0.5 sm:inline-flex"
                  aria-hidden="true"
                >
                  {recentThumbs.length > 0
                    ? recentThumbs.slice(0, 3).map((src, i) => (
                        <img
                          key={`${src}-${i}`}
                          src={src}
                          alt=""
                          loading="lazy"
                          className={cn(
                            'size-[22px] rounded-[5px] border-[1.5px] border-background object-cover shadow-xs',
                            i > 0 && '-ml-1.5',
                            i === 0 && '-rotate-6',
                            i === 1 && 'rotate-3',
                            i === 2 && '-rotate-2',
                          )}
                        />
                      ))
                    : FALLBACK_SWATCHES.map((hex, i) => (
                        <span
                          key={hex}
                          className={cn(
                            'inline-block size-[20px] rounded-[5px] border-[1.5px] border-background shadow-xs',
                            i > 0 && '-ml-1.5',
                            i === 0 && '-rotate-6',
                            i === 1 && 'rotate-3',
                            i === 2 && '-rotate-2',
                          )}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                </span>

                <span className="hidden shrink-0 font-mono text-[12px] tabular-nums text-subtle sm:inline">
                  {isToday
                    ? t('spatial.todayAddedCount', { count: total })
                    : todayCount > 0
                      ? t('spatial.todayAddedCount', { count: todayCount })
                      : t('spatial.totalSavesCount', { count: total })}
                </span>
                <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-subtle sm:hidden">
                  {total}
                </span>
              </div>
            )
          ) : (
            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-1.5 text-[13.5px]"
            >
              <button
                type="button"
                onClick={onBackToBoard}
                className={cn(
                  'rounded-[6px] px-1 py-0.5 text-muted-foreground transition-colors hover:text-foreground',
                  FOCUS_RING,
                )}
              >
                Keptra
              </button>
              <span className="text-subtle/70" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-foreground">
                {t(PAGE_LABELS[page])}
              </span>
            </nav>
          )}
        </div>

        {/* Right: Grid | Canvas | Depth Segmented Control (concentric outer 10px p-1 inner 7px) */}
        <div className="flex shrink-0 items-center gap-2">
          {isBoard ? (
            <div
              role="tablist"
              aria-label={t('spatial.viewModeAria')}
              className="inline-flex items-center gap-0.5 rounded-[10px] border border-border/80 bg-secondary/85 p-1 backdrop-blur-md dark:bg-secondary/90"
            >
              {VIEW_MODES.map((m) => {
                const Icon = m.icon
                const active = boardViewMode === m.key
                return (
                  <button
                    key={m.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onBoardViewMode(m.key)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-[7px] px-2 py-1 text-[11.5px] leading-none transition-all duration-150 sm:px-2.5 sm:text-[12px]',
                      FOCUS_RING,
                      active
                        ? 'bg-card font-semibold text-foreground shadow-xs ring-1 ring-black/[0.04] dark:ring-white/[0.08]'
                        : 'font-medium text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="hidden size-3.5 shrink-0 sm:inline-block" strokeWidth={1.8} />
                    <span>{t(m.labelKey)}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBackToBoard}
                className={cn(
                  'inline-flex h-8.5 items-center gap-1.5 rounded-[8px] border border-border bg-card px-2.5 text-[12.5px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-secondary',
                  FOCUS_RING,
                )}
              >
                <ArrowLeft className="size-3.5" />
                <span className="hidden sm:inline">{t('nav.backToBoard')}</span>
              </button>
              <button
                type="button"
                onClick={onAdd}
                aria-label={t('nav.addPost')}
                className={cn(
                  'inline-flex size-8.5 items-center justify-center rounded-[8px] bg-primary text-primary-foreground transition-opacity hover:opacity-90 lg:hidden',
                  FOCUS_RING,
                )}
              >
                <Plus className="size-4" strokeWidth={2.2} />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
