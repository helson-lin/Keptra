import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ExternalLink,
  LayoutGrid,
  LogOut,
  Moon,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Server,
  Settings,
  Sun,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react'

import { KeptraLogo } from '@/components/agndex/logo'
import { useTheme } from '@/components/agndex/theme-provider'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useI18n } from '@/lib/i18n'
import {
  FOLDERS_COLLAPSED_STORAGE_KEY,
  getSidebarShortcutLabel,
  KEPTRA_POST_DRAG_MIME,
} from '@/lib/runtime'
import type { Filters, PageKey, Stats, Tag } from '@/lib/types'
import { cn } from '@/lib/utils'

function readStoredFoldersCollapsed(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(FOLDERS_COLLAPSED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

interface SpatialSidebarProps {
  page: PageKey
  filters: Filters
  stats: Stats | null
  todayCount: number
  trashCount: number
  tags: Tag[]
  untagged: number
  tagCounts: Record<string, number>
  pendingJobs: number
  refreshing: boolean
  collapsed?: boolean
  onToggleCollapse?: () => void
  mobileOpen: boolean
  onMobileOpenChange: (open: boolean) => void
  onSelectToday: () => void
  onSelectAll: () => void
  onSelectTag: (name: string) => void
  onSelectTrash: () => void
  onNavigate: (page: PageKey) => void
  onAdd: () => void
  onRefresh: () => void
  onLogout: () => void
  onOpenServerConnect?: () => void
  onDropPostToTag?: (postId: string, tagName: string) => void
  onDropPostToTrash?: (postId: string) => void
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent'

function NavButton({
  active,
  onClick,
  icon,
  label,
  count,
  emphasizeCount = false,
  dropActive = false,
  dropTone = 'default',
  dataDropTarget,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
  count?: number | null
  emphasizeCount?: boolean
  dropActive?: boolean
  dropTone?: 'default' | 'destructive'
  dataDropTarget?: string
  onDragOver?: (e: React.DragEvent<HTMLButtonElement>) => void
  onDragLeave?: () => void
  onDrop?: (e: React.DragEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      data-drop-target={dataDropTarget}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group flex w-full items-center gap-2 rounded-[8px] px-2.5 py-[7px] text-left text-[13px] transition-[background-color,color,box-shadow] duration-150',
        FOCUS_RING,
        dropActive
          ? dropTone === 'destructive'
            ? 'bg-destructive/12 font-semibold text-destructive ring-2 ring-destructive/50'
            : 'bg-foreground/[0.11] font-semibold text-foreground ring-2 ring-foreground/40 dark:bg-white/[0.16]'
          : active
            ? 'bg-foreground/[0.08] font-semibold text-foreground dark:bg-white/[0.11]'
            : 'font-medium text-muted-foreground hover:bg-foreground/[0.045] hover:text-foreground dark:hover:bg-white/[0.06]',
      )}
    >
      <span className="flex w-5 shrink-0 items-center justify-center text-current opacity-85 group-hover:opacity-100">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== null && count !== undefined ? (
        <span
          className={cn(
            'ml-auto shrink-0 font-mono text-[11.5px] tabular-nums',
            emphasizeCount
              ? 'font-semibold text-foreground'
              : active
                ? 'font-medium text-foreground/75'
                : 'text-subtle',
          )}
        >
          {count}
        </span>
      ) : null}
    </button>
  )
}

function FolderSwatch({ color }: { color?: string | null }) {
  const base = color || '#71717a'
  return (
    <span
      className="block size-3.5 rounded-[4px] ring-1 ring-inset ring-black/15 dark:ring-white/20"
      style={{
        background: `linear-gradient(135deg, ${base} 0%, color-mix(in oklab, ${base} 65%, white) 100%)`,
      }}
      aria-hidden="true"
    />
  )
}

function SidebarInner({
  page,
  filters,
  stats,
  todayCount,
  trashCount,
  tags,
  untagged,
  tagCounts,
  pendingJobs,
  refreshing,
  onToggleCollapse,
  onSelectToday,
  onSelectAll,
  onSelectTag,
  onSelectTrash,
  onNavigate,
  onAdd,
  onRefresh,
  onLogout,
  onOpenServerConnect,
  onDropPostToTag,
  onDropPostToTrash,
  onCloseMobile,
  onFinishDrop,
}: Omit<SpatialSidebarProps, 'collapsed' | 'mobileOpen' | 'onMobileOpenChange'> & {
  onCloseMobile?: () => void
  onFinishDrop?: () => void
}) {
  const { resolvedTheme, setTheme } = useTheme()
  const { locale, toggleLocale, t, formatTagName } = useI18n()
  const isDark = resolvedTheme === 'dark'
  const shortcutLabel = useMemo(() => getSidebarShortcutLabel(), [])

  const [foldersCollapsed, setFoldersCollapsed] = useState<boolean>(
    readStoredFoldersCollapsed,
  )
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  const hasDraggedPost = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes(KEPTRA_POST_DRAG_MIME)

  const toggleFolders = useCallback(() => {
    setFoldersCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(
          FOLDERS_COLLAPSED_STORAGE_KEY,
          next ? 'true' : 'false',
        )
      } catch {
        /* ignore storage errors */
      }
      return next
    })
  }, [])

  const isBoard = page === 'board'
  const isTrash = isBoard && filters.deleted === 'only'
  const isToday = isBoard && !isTrash && filters.since === 'today' && !filters.tag
  const isAll = isBoard && !isTrash && !filters.since && !filters.tag

  const visibleTags = useMemo(
    () =>
      tags.filter(
        (tag) =>
          (tagCounts[tag.name] ?? tag.count) > 0 || filters.tag === tag.name,
      ),
    [tags, tagCounts, filters.tag],
  )

  const wrap = (fn: () => void) => () => {
    fn()
    onCloseMobile?.()
  }

  return (
    <div className="spatial-glass flex h-full w-full flex-col rounded-[16px] p-2 text-foreground">
      {/* Brand Header */}
      <div className="flex items-center justify-between gap-2 pl-2.5 pr-1 pt-1 pb-2">
        <button
          type="button"
          onClick={wrap(onSelectAll)}
          className={cn(
            'flex min-w-0 items-center gap-2 rounded-[8px] py-0.5 text-left text-foreground',
            FOCUS_RING,
          )}
          aria-label={t('nav.backToBoard')}
        >
          <span className="flex w-5 shrink-0 items-center justify-center">
            <KeptraLogo className="size-[18px]" />
          </span>
          <span className="truncate text-[15px] font-semibold tracking-[-0.02em]">
            Keptra
          </span>
        </button>

        {onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t('spatial.closeMenu')}
            className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
              FOCUS_RING,
            )}
          >
            <X className="size-4" />
          </button>
        ) : onToggleCollapse ? (
          <button
            type="button"
            data-sidebar-collapse
            onClick={onToggleCollapse}
            aria-label={t('spatial.collapseSidebar', { shortcut: shortcutLabel })}
            title={t('spatial.collapseSidebar', { shortcut: shortcutLabel })}
            className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-border/70 bg-background/40 text-muted-foreground transition-colors hover:border-border-strong hover:bg-foreground/[0.06] hover:text-foreground dark:bg-white/[0.03]',
              FOCUS_RING,
            )}
          >
            <PanelLeftClose className="size-3.5" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>

      {/* Primary Add Post CTA (concentric rounded-[8px]) */}
      <div className="mb-2">
        <button
          type="button"
          onClick={wrap(onAdd)}
          className={cn(
            'flex h-8.5 w-full items-center justify-center gap-1.5 rounded-[8px] bg-primary px-2.5 text-[12.5px] font-medium text-primary-foreground shadow-2xs transition-opacity hover:opacity-90',
            FOCUS_RING,
          )}
        >
          <Plus className="size-3.5" strokeWidth={2.2} />
          <span>{t('nav.addPost')}</span>
        </button>
      </div>

      {/* Primary Views */}
      <nav aria-label={t('nav.mainNav')} className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-0.5">
          <NavButton
            active={isToday}
            onClick={wrap(onSelectToday)}
            icon={<Sun className="size-4" strokeWidth={1.75} />}
            label={t('spatial.today')}
            count={todayCount > 0 ? todayCount : null}
          />
          <NavButton
            active={isAll}
            onClick={wrap(onSelectAll)}
            icon={<LayoutGrid className="size-4" strokeWidth={1.75} />}
            label={t('spatial.allSaves')}
            count={stats ? stats.posts : null}
          />
        </div>

        {/* Collapsible Folders (Tags) Section */}
        <div
          className={cn(
            'mt-5 flex flex-col',
            !foldersCollapsed && 'min-h-0 flex-1',
          )}
        >
          <div className="flex items-center justify-between gap-1 pr-1 pb-1.5 pl-1.5">
            <button
              type="button"
              data-folders-toggle
              aria-expanded={!foldersCollapsed}
              aria-label={t('spatial.toggleFolders')}
              onClick={toggleFolders}
              className={cn(
                'group flex min-w-0 flex-1 items-center gap-1 rounded-[6px] px-1 py-0.5 text-left text-[11.5px] font-medium text-subtle transition-colors hover:bg-foreground/[0.045] hover:text-foreground dark:hover:bg-white/[0.06]',
                FOCUS_RING,
              )}
            >
              <span className="truncate">{t('spatial.folders')}</span>
              <ChevronDown
                className={cn(
                  'size-3.5 shrink-0 text-subtle/80 transition-transform duration-150 group-hover:text-foreground motion-reduce:transition-none',
                  foldersCollapsed && '-rotate-90',
                )}
                strokeWidth={1.8}
              />
            </button>
            <button
              type="button"
              onClick={wrap(() => onNavigate('tags'))}
              title={t('spatial.manageTags')}
              aria-label={t('spatial.manageTags')}
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-[5px] text-subtle transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
                FOCUS_RING,
              )}
            >
              <Plus className="size-3.5" strokeWidth={2} />
            </button>
          </div>

          {!foldersCollapsed ? (
            <div
              data-folders-list
              className="custom-scrollbar -mr-0.5 flex-1 space-y-0.5 overflow-y-auto pr-0.5"
            >
              {visibleTags.map((tag) => {
                const active = isBoard && !isTrash && filters.tag === tag.name
                const count = tagCounts[tag.name] ?? tag.count
                const targetKey = `tag:${tag.name}`
                return (
                  <NavButton
                    key={tag.name}
                    active={active}
                    onClick={wrap(() => onSelectTag(tag.name))}
                    icon={<FolderSwatch color={tag.color} />}
                    label={formatTagName(tag.name)}
                    count={count}
                    dataDropTarget={targetKey}
                    dropActive={dropTarget === targetKey}
                    onDragOver={(e) => {
                      if (!onDropPostToTag || !hasDraggedPost(e)) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'copy'
                      if (dropTarget !== targetKey) setDropTarget(targetKey)
                    }}
                    onDragLeave={() => {
                      if (dropTarget === targetKey) setDropTarget(null)
                    }}
                    onDrop={(e) => {
                      if (!onDropPostToTag || !hasDraggedPost(e)) return
                      e.preventDefault()
                      e.stopPropagation()
                      setDropTarget(null)
                      const postId = e.dataTransfer.getData(KEPTRA_POST_DRAG_MIME)
                      if (postId) {
                        onDropPostToTag(postId, tag.name)
                        onFinishDrop?.()
                      }
                    }}
                  />
                )
              })}

              {untagged > 0 || (isBoard && !isTrash && filters.tag === '__untagged__') ? (
                <NavButton
                  active={isBoard && !isTrash && filters.tag === '__untagged__'}
                  onClick={wrap(() => onSelectTag('__untagged__'))}
                  icon={
                    <span
                      className="block size-3.5 rounded-[4px] border border-dashed border-muted-foreground/50"
                      aria-hidden="true"
                    />
                  }
                  label={t('common.untagged')}
                  count={untagged}
                />
              ) : null}

              <NavButton
                active={page === 'tags'}
                onClick={wrap(() => onNavigate('tags'))}
                icon={<TagIcon className="size-3.5" strokeWidth={1.75} />}
                label={t('spatial.manageTags')}
                count={stats && stats.tags > 0 ? stats.tags : null}
              />
            </div>
          ) : null}
        </div>

        {/* Bottom Utility & System Group (mt-auto keeps anchored when folders collapse) */}
        <div className="mt-auto space-y-0.5 border-t border-border/70 pt-2">
          <NavButton
            active={page === 'jobs'}
            onClick={wrap(() => onNavigate('jobs'))}
            icon={
              <span className="relative flex size-4 items-center justify-center">
                <span
                  className={cn(
                    'size-2 rounded-full',
                    pendingJobs > 0
                      ? 'animate-pulse bg-amber-500 ring-3 ring-amber-500/20'
                      : 'bg-emerald-500 ring-3 ring-emerald-500/20',
                  )}
                />
              </span>
            }
            label={t('spatial.jobsStatus')}
            count={pendingJobs > 0 ? pendingJobs : null}
            emphasizeCount={pendingJobs > 0}
          />
          <NavButton
            active={isTrash}
            onClick={wrap(onSelectTrash)}
            icon={<Trash2 className="size-4" strokeWidth={1.75} />}
            label={t('spatial.recentlyDeleted')}
            count={trashCount > 0 ? trashCount : null}
            dataDropTarget="trash"
            dropActive={dropTarget === 'trash'}
            dropTone="destructive"
            onDragOver={(e) => {
              if (!onDropPostToTrash || !hasDraggedPost(e)) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (dropTarget !== 'trash') setDropTarget('trash')
            }}
            onDragLeave={() => {
              if (dropTarget === 'trash') setDropTarget(null)
            }}
            onDrop={(e) => {
              if (!onDropPostToTrash || !hasDraggedPost(e)) return
              e.preventDefault()
              e.stopPropagation()
              setDropTarget(null)
              const postId = e.dataTransfer.getData(KEPTRA_POST_DRAG_MIME)
              if (postId) {
                onDropPostToTrash(postId)
                onFinishDrop?.()
              }
            }}
          />
          <NavButton
            active={page === 'settings'}
            onClick={wrap(() => onNavigate('settings'))}
            icon={<Settings className="size-4" strokeWidth={1.75} />}
            label={t('spatial.settings')}
          />
          {onOpenServerConnect ? (
            <NavButton
              active={false}
              onClick={wrap(onOpenServerConnect)}
              icon={<Server className="size-4" strokeWidth={1.75} />}
              label={t('desktop.switchServer')}
            />
          ) : null}
        </div>
      </nav>

      {/* Compact Utility Bar: Theme, Language, Refresh, Public Gallery, Logout */}
      <div className="mt-1.5 flex items-center justify-between gap-0.5 border-t border-border/60 px-1 pt-1.5">
        <button
          type="button"
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          aria-label={isDark ? t('common.switchToLight') : t('common.switchToDark')}
          title={isDark ? t('common.switchToLight') : t('common.switchToDark')}
          className={cn(
            'flex size-7.5 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
            FOCUS_RING,
          )}
        >
          {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </button>

        <button
          type="button"
          onClick={toggleLocale}
          aria-label={t('common.switchLanguage')}
          title={t('common.switchLanguage')}
          className={cn(
            'flex h-7.5 items-center justify-center rounded-[7px] px-2 font-mono text-[11px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
            FOCUS_RING,
          )}
        >
          {locale === 'zh' ? 'EN' : '中文'}
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label={t('nav.refreshData')}
          title={t('nav.refreshData')}
          className={cn(
            'flex size-7.5 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-50',
            FOCUS_RING,
          )}
        >
          <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />
        </button>

        <button
          type="button"
          onClick={() => window.open('/', '_blank', 'noreferrer')}
          aria-label={t('nav.openPublicBoard')}
          title={t('nav.openPublicBoard')}
          className={cn(
            'flex size-7.5 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground',
            FOCUS_RING,
          )}
        >
          <ExternalLink className="size-3.5" />
        </button>

        <button
          type="button"
          onClick={onLogout}
          aria-label={t('nav.logout')}
          title={t('nav.logout')}
          className={cn(
            'flex size-7.5 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive',
            FOCUS_RING,
          )}
        >
          <LogOut className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

export function SpatialSidebar(props: SpatialSidebarProps) {
  const { collapsed = false, mobileOpen, onMobileOpenChange, ...rest } = props
  const { t } = useI18n()
  const [peeking, setPeeking] = useState(false)
  const peekCloseTimer = useRef<number | null>(null)

  const clearPeekTimer = useCallback(() => {
    if (peekCloseTimer.current !== null) {
      window.clearTimeout(peekCloseTimer.current)
      peekCloseTimer.current = null
    }
  }, [])

  const openPeek = useCallback(() => {
    if (!collapsed) return
    clearPeekTimer()
    setPeeking(true)
  }, [collapsed, clearPeekTimer])

  const scheduleClosePeek = useCallback(() => {
    clearPeekTimer()
    peekCloseTimer.current = window.setTimeout(() => {
      peekCloseTimer.current = null
      setPeeking(false)
    }, 240)
  }, [clearPeekTimer])

  useEffect(() => {
    return () => clearPeekTimer()
  }, [clearPeekTimer])

  const isPeekingVisible = collapsed && peeking
  const isHidden = collapsed && !peeking

  // Safety net: if pointer moves away quickly past the peek drawer width, close peek cleanly.
  useEffect(() => {
    if (!isPeekingVisible) return
    const onMouseMove = (e: MouseEvent) => {
      if (e.clientX > 256) {
        scheduleClosePeek()
      } else {
        clearPeekTimer()
      }
    }
    window.addEventListener('mousemove', onMouseMove, { passive: true })
    return () => window.removeEventListener('mousemove', onMouseMove)
  }, [isPeekingVisible, scheduleClosePeek, clearPeekTimer])

  return (
    <>
      {/* Left-edge hover / drag-over peek trigger when desktop sidebar is collapsed */}
      {collapsed ? (
        <div
          aria-hidden="true"
          data-sidebar-edge-trigger="true"
          onMouseEnter={openPeek}
          onMouseLeave={scheduleClosePeek}
          onDragEnter={openPeek}
          onDragOver={(e) => {
            if (Array.from(e.dataTransfer.types).includes(KEPTRA_POST_DRAG_MIME)) {
              e.preventDefault()
              openPeek()
            }
          }}
          className="fixed top-3 bottom-3 left-0 z-25 hidden w-3.5 lg:block"
        />
      ) : null}

      {/* Desktop Floating Glass Sidebar (>= 1024px) */}
      <aside
        aria-label={t('nav.mainNav')}
        aria-hidden={isHidden || undefined}
        inert={isHidden || undefined}
        data-sidebar-collapsed={collapsed ? 'true' : 'false'}
        data-sidebar-peeking={isPeekingVisible ? 'true' : 'false'}
        onMouseEnter={collapsed ? openPeek : undefined}
        onMouseLeave={collapsed ? scheduleClosePeek : undefined}
        onDragEnter={collapsed ? openPeek : undefined}
        onDragLeave={(e) => {
          if (!collapsed) return
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            scheduleClosePeek()
          }
        }}
        className={cn(
          'fixed top-3 bottom-3 left-3 z-35 hidden w-[224px] transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none lg:block',
          isHidden && 'pointer-events-none -translate-x-[calc(100%+16px)] opacity-0',
          isPeekingVisible && 'translate-x-0 opacity-100 drop-shadow-2xl',
        )}
      >
        <SidebarInner
          {...rest}
          onFinishDrop={() => {
            clearPeekTimer()
            setPeeking(false)
          }}
        />
      </aside>

      {/* Mobile / Tablet Collapsible Drawer (< 1024px) */}
      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="agndex-dashboard w-[264px] border-0 bg-transparent p-2.5 shadow-none lg:hidden"
        >
          <SheetTitle className="sr-only">{t('nav.mainNav')}</SheetTitle>
          <SheetDescription className="sr-only">Keptra navigation</SheetDescription>
          <SidebarInner
            {...rest}
            onCloseMobile={() => onMobileOpenChange(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  )
}
