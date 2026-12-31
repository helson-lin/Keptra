import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, RotateCcw, X } from 'lucide-react'

import { AddPostsDialog } from '@/components/board/AddPostsDialog'
import { PostLightbox } from '@/components/board/PostLightbox'
import { LoginForm } from '@/components/auth/LoginForm'
import {
  ServerConnectModal,
  ServerConnectScreen,
} from '@/components/auth/ServerConnectModal'
import { FloatingSearchDock } from '@/components/layout/FloatingSearchDock'
import { SpatialSidebar } from '@/components/layout/SpatialSidebar'
import { SpatialTopbar } from '@/components/layout/SpatialTopbar'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ToastProvider, useToast } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useBoard } from '@/hooks/useBoard'
import { BoardPage } from '@/pages/BoardPage'
import { JobsPage } from '@/pages/JobsPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { TagsPage } from '@/pages/TagsPage'
import { api, setUnauthorizedHandler } from '@/lib/api'
import { isValidTweetUrl } from '@/lib/format'
import { useI18n, type TranslationKey } from '@/lib/i18n'
import {
  clearDesktopConnection,
  extractSupportedPostUrls,
  isDesktopRuntime,
  KEPTRA_POST_DRAG_MIME,
  loadDesktopConnection,
  QUICK_INGEST_EVENT,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
} from '@/lib/runtime'
import type { PageKey, Post, Settings, Tag } from '@/lib/types'
import { cn } from '@/lib/utils'

function readStoredSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

declare global {
  interface Window {
    __keptraQuickIngest?: (url: string) => Promise<boolean>
  }
}

type AuthState = 'loading' | 'authed' | 'anon'

const VALID_PAGES = new Set<PageKey>(['board', 'tags', 'jobs', 'settings'])

function readHashPage(): PageKey {
  if (typeof window === 'undefined') return 'board'
  const key = window.location.hash.replace(/^#\/?/, '').trim() as PageKey
  return VALID_PAGES.has(key) ? key : 'board'
}

export default function App() {
  const { locale, t } = useI18n()
  const desktopMode = useMemo(() => isDesktopRuntime(), [])
  const [authState, setAuthState] = useState<AuthState>(() => {
    if (desktopMode && !loadDesktopConnection()) return 'anon'
    return 'loading'
  })
  const [connectionEpoch, setConnectionEpoch] = useState(0)

  useEffect(() => {
    document.title = t('title.admin')
  }, [locale, t])

  useEffect(() => {
    setUnauthorizedHandler(() => setAuthState('anon'))
    if (desktopMode && !loadDesktopConnection()) {
      return () => setUnauthorizedHandler(null)
    }
    api
      .me()
      .then(() => setAuthState('authed'))
      .catch(() => setAuthState('anon'))
    return () => setUnauthorizedHandler(null)
  }, [desktopMode, connectionEpoch])

  return (
    <ToastProvider>
      {authState === 'loading' ? (
        <div className="agndex-dashboard spatial-stage flex h-svh w-full items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          {t('common.loading')}
        </div>
      ) : authState === 'anon' ? (
        desktopMode ? (
          <ServerConnectScreen
            onConnected={() => {
              setConnectionEpoch((n) => n + 1)
              setAuthState('authed')
            }}
          />
        ) : (
          <LoginForm onSuccess={() => setAuthState('authed')} />
        )
      ) : (
        <Dashboard
          key={connectionEpoch}
          desktopMode={desktopMode}
          onServerSwitched={() => setConnectionEpoch((n) => n + 1)}
          onLogout={() => {
            if (desktopMode) {
              clearDesktopConnection()
            } else {
              void api.logout().catch(() => undefined)
            }
            setAuthState('anon')
          }}
        />
      )}
    </ToastProvider>
  )
}

function Dashboard({
  desktopMode,
  onServerSwitched,
  onLogout,
}: {
  desktopMode: boolean
  onServerSwitched: () => void
  onLogout: () => void
}) {
  const toast = useToast()
  const { locale, t, formatTagName } = useI18n()
  const board = useBoard()
  const {
    posts,
    total,
    todayCount,
    trashCount,
    recentThumbs,
    stats,
    tags,
    untagged,
    tagCounts,
    filters,
    boardViewMode,
    setBoardViewMode,
    tagColor,
    jobs,
    jobsLoading,
    loading,
    loadingMore,
    hasMore,
    busy,
    error,
    pending,
    patchFilters,
    setColorFilter,
    clearColorFilter,
    setSort,
    resetFilters,
    refresh,
    loadMore,
    loadJobs,
    addPosts,
    removePost,
    restorePost,
    emptyTrash,
    updatePost,
    retagPost,
    retagAll,
    retryJob,
  } = board

  const [page, setPageState] = useState<PageKey>(() => readHashPage())
  const setPage = useCallback((next: PageKey) => {
    setPageState(next)
    if (typeof window !== 'undefined') {
      const targetHash = next === 'board' ? '' : `#/${next}`
      if (window.location.hash !== targetHash) {
        window.history.pushState(
          null,
          '',
          targetHash || window.location.pathname + window.location.search,
        )
      }
    }
  }, [])

  useEffect(() => {
    const onHashChange = () => setPageState(readHashPage())
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('popstate', onHashChange)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('popstate', onHashChange)
    }
  }, [])

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    readStoredSidebarCollapsed,
  )
  const [serverModalOpen, setServerModalOpen] = useState(false)
  const [depthOffset, setDepthOffset] = useState(0)
  const [selected, setSelected] = useState<Post | null>(null)
  const [selectedOriginRect, setSelectedOriginRect] = useState<DOMRect | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [autoTag, setAutoTag] = useState(true)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [savingSettings, setSavingSettings] = useState(false)
  const [confirmPermanentPost, setConfirmPermanentPost] = useState<Post | null>(null)
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false)
  const [confirmDeleteTag, setConfirmDeleteTag] = useState<Tag | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [analyzingVisual, setAnalyzingVisual] = useState(false)
  const [externalDropActive, setExternalDropActive] = useState(false)
  const externalDragDepthRef = useRef(0)

  const setSidebarCollapsedPersisted = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setSidebarCollapsed((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next
      try {
        window.localStorage.setItem(
          SIDEBAR_COLLAPSED_STORAGE_KEY,
          resolved ? 'true' : 'false',
        )
      } catch {
        /* ignore storage errors */
      }
      return resolved
    })
  }, [])

  // Global Cmd/Ctrl+\ shortcut toggles desktop sidebar collapse (or mobile drawer on < 1024px).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault()
        if (window.innerWidth < 1024) {
          setMobileMenuOpen((v) => !v)
        } else {
          setSidebarCollapsedPersisted((v) => !v)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setSidebarCollapsedPersisted])

  const isTrash = page === 'board' && filters.deleted === 'only'

  // Single-key 1/2/3 shortcuts switch Grid / Canvas / Depth when browsing the board outside inputs/modals.
  useEffect(() => {
    if (page !== 'board' || isTrash || detailOpen || addOpen || serverModalOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === '1') setBoardViewMode('grid')
      else if (e.key === '2') setBoardViewMode('canvas')
      else if (e.key === '3') setBoardViewMode('depth')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [page, isTrash, detailOpen, addOpen, serverModalOpen, setBoardViewMode])
  const canvasBoardKey = useMemo(() => {
    if (filters.tag) return `tag:${filters.tag}`
    if (filters.since) return `since:${filters.since}`
    return 'all'
  }, [filters.tag, filters.since])

  // Expose desktop/tray quick-ingest bridge (`window.__keptraQuickIngest` + `keptra:quick-ingest` event).
  const handleQuickIngest = useCallback(
    async (rawUrl: string): Promise<boolean> => {
      const trimmed = (rawUrl ?? '').trim()
      if (!trimmed || !isValidTweetUrl(trimmed)) {
        toast.error(t('desktop.quickIngestInvalid'))
        return false
      }
      try {
        const res = await addPosts([trimmed], autoTag)
        if (res.queued > 0) {
          toast.success(t('desktop.quickIngestSuccess'))
          return true
        }
        toast.error(t('desktop.quickIngestInvalid'))
        return false
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('app.submitJobFailed'))
        return false
      }
    },
    [addPosts, autoTag, t, toast],
  )

  useEffect(() => {
    window.__keptraQuickIngest = handleQuickIngest
    const onQuickIngest = (ev: Event) => {
      const detail = (ev as CustomEvent<{ url?: string } | string>).detail
      const url = typeof detail === 'string' ? detail : detail?.url
      if (url) void handleQuickIngest(url)
    }
    window.addEventListener(QUICK_INGEST_EVENT, onQuickIngest)
    return () => {
      delete window.__keptraQuickIngest
      window.removeEventListener(QUICK_INGEST_EVENT, onQuickIngest)
    }
  }, [handleQuickIngest])

  // Hydrate initial settings (so AddPostsDialog reflects persisted auto_tag default).
  useEffect(() => {
    void api
      .settings()
      .then((s) => {
        setSettings(s)
        setAutoTag(s.auto_tag !== false)
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (page !== 'settings') return
    void api
      .settings()
      .then(setSettings)
      .catch(() => undefined)
  }, [page])

  useEffect(() => {
    if (page !== 'jobs') return
    void loadJobs()
  }, [page, loadJobs])

  const selectedIndex = useMemo(
    () => (selected ? posts.findIndex((p) => p.id === selected.id) : -1),
    [posts, selected],
  )

  const openPost = (post: Post, originRect?: DOMRect | null) => {
    toast.dismissAll()
    setSelectedOriginRect(originRect ?? null)
    setSelected(post)
    setDetailOpen(true)
  }

  const openPostById = async (postId: string) => {
    const existing = posts.find((p) => p.id === postId)
    if (existing) {
      openPost(existing)
      return
    }
    try {
      const fetched = await api.getPost(postId)
      openPost(fetched)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.cannotOpenPost'))
    }
  }

  const closeDetail = (open: boolean) => {
    setDetailOpen(open)
    if (!open) {
      setSelected(null)
      setSelectedOriginRect(null)
    }
  }

  /** Soft delete in normal views; request confirmation for permanent delete in trash. */
  const handleDeletePost = async (post: Post) => {
    if (isTrash || post.deleted_at) {
      setConfirmPermanentPost(post)
      return
    }
    try {
      await removePost(post.id, { permanent: false })
      if (selected?.id === post.id) closeDetail(false)
      toast.success(t('trash.movedToTrashToast'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.deletePostFailed'))
    }
  }

  const handleConfirmPermanentDelete = async () => {
    if (!confirmPermanentPost) return
    setDeleting(true)
    try {
      await removePost(confirmPermanentPost.id, { permanent: true })
      if (selected?.id === confirmPermanentPost.id) closeDetail(false)
      toast.success(t('trash.permanentDeletedToast'))
      setConfirmPermanentPost(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.deletePostFailed'))
    } finally {
      setDeleting(false)
    }
  }

  const handleRestorePost = async (post: Post) => {
    try {
      await restorePost(post.id)
      if (selected?.id === post.id) closeDetail(false)
      toast.success(t('trash.restoredToast'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('trash.restoreFailed'))
    }
  }

  const handleConfirmEmptyTrash = async () => {
    setDeleting(true)
    try {
      const res = await emptyTrash()
      toast.success(t('trash.emptiedToast', { count: res.purged }))
      setConfirmEmptyTrash(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('trash.emptyFailed'))
    } finally {
      setDeleting(false)
    }
  }

  const handleConfirmDeleteTag = async () => {
    if (!confirmDeleteTag || confirmDeleteTag.id === null) {
      setConfirmDeleteTag(null)
      return
    }
    setDeleting(true)
    try {
      await api.deleteTag(confirmDeleteTag.id)
      await refresh()
      toast.success(
        t('app.tagDeleted', { name: formatTagName(confirmDeleteTag.name) }),
      )
      setConfirmDeleteTag(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.deleteTagFailed'))
    } finally {
      setDeleting(false)
    }
  }

  const handleSelectToday = useCallback(() => {
    patchFilters({ deleted: 'exclude', since: 'today', tag: null })
    setPage('board')
  }, [patchFilters, setPage])

  const handleSelectAll = useCallback(() => {
    patchFilters({ deleted: 'exclude', since: null, tag: null })
    setPage('board')
  }, [patchFilters, setPage])

  const handleSelectTag = useCallback(
    (name: string) => {
      patchFilters({
        deleted: 'exclude',
        since: null,
        tag: filters.tag === name && filters.deleted !== 'only' ? null : name,
      })
      setPage('board')
    },
    [filters.tag, filters.deleted, patchFilters, setPage],
  )

  const handleSelectTrash = useCallback(() => {
    patchFilters({ deleted: 'only', since: null, tag: null })
    setBoardViewMode('grid')
    setPage('board')
  }, [patchFilters, setBoardViewMode, setPage])

  const handlePickTag = (name: string) => {
    patchFilters({ deleted: 'exclude', since: null, tag: name })
    setPage('board')
  }

  const handleRetryPost = async (post: Post) => {
    try {
      const res = await addPosts([post.url], autoTag)
      if (res.queued > 0) {
        toast.success(t('app.requeuedDownload'))
      } else {
        toast.error(t('app.cannotRequeue'))
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.retryFailed'))
    }
  }

  const handleRetagAll = async () => {
    try {
      const res = await retagAll()
      toast.success(t('app.retaggedAll', { count: res.retagged }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.retagAllFailed'))
    }
  }

  const handleRefresh = async () => {
    try {
      await refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.refreshFailed'))
    }
  }

  const handleDropPostToTag = useCallback(
    async (postId: string, tagName: string) => {
      const target = posts.find((p) => p.id === postId)
      const currentTags = target?.tags ?? []
      if (currentTags.includes(tagName)) {
        toast.info(
          locale === 'zh'
            ? `已在「${formatTagName(tagName)}」中`
            : `Already in "${formatTagName(tagName)}"`,
        )
        return
      }
      try {
        await updatePost(postId, { tags: [...currentTags, tagName] })
        toast.success(
          locale === 'zh'
            ? `已归类到「${formatTagName(tagName)}」`
            : `Added to "${formatTagName(tagName)}"`,
        )
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : locale === 'zh'
              ? '更新标签失败'
              : 'Failed to update tags',
        )
      }
    },
    [posts, updatePost, toast, locale, formatTagName],
  )

  const handleDropPostToTrash = useCallback(
    async (postId: string) => {
      try {
        await removePost(postId, { permanent: false })
        if (selected?.id === postId) closeDetail(false)
        toast.success(t('trash.movedToTrashToast'))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('app.deletePostFailed'))
      }
    },
    [removePost, selected?.id, toast, t],
  )

  // Global external link drag-to-ingest (explicitly ignores internal post card drags).
  const isExternalLinkDrag = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types)
    if (types.includes(KEPTRA_POST_DRAG_MIME)) return false
    return types.includes('text/uri-list') || types.includes('text/plain')
  }

  const handleGlobalDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalLinkDrag(e)) return
    e.preventDefault()
    externalDragDepthRef.current += 1
    setExternalDropActive(true)
  }

  const handleGlobalDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalLinkDrag(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  const handleGlobalDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalLinkDrag(e)) return
    externalDragDepthRef.current = Math.max(0, externalDragDepthRef.current - 1)
    if (externalDragDepthRef.current === 0) {
      setExternalDropActive(false)
    }
  }

  const handleGlobalDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalLinkDrag(e)) return
    e.preventDefault()
    externalDragDepthRef.current = 0
    setExternalDropActive(false)
    const raw =
      e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || ''
    const urls = extractSupportedPostUrls(raw)
    if (urls.length === 0) {
      toast.error(t('desktop.quickIngestInvalid'))
      return
    }
    try {
      const res = await addPosts(urls, autoTag)
      if (res.queued > 0) {
        toast.success(t('app.queuedJobs', { queued: res.queued }))
      } else {
        toast.error(t('desktop.quickIngestInvalid'))
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.submitJobFailed'))
    }
  }

  const hasSecondaryFilters =
    filters.kind !== null ||
    filters.since === '7d' ||
    Boolean(filters.platform) ||
    Boolean(filters.aspect) ||
    Boolean(filters.color)

  const hasAnyBoardFilter =
    hasSecondaryFilters ||
    Boolean(filters.since) ||
    filters.tag !== null ||
    filters.q.trim() !== ''

  const lightboxPosts =
    selected && selectedIndex === -1 ? [selected] : posts
  const lightboxIndex =
    selected && selectedIndex === -1 ? 0 : selectedIndex

  return (
    <TooltipProvider delayDuration={200}>
      <div
        onDragEnter={handleGlobalDragEnter}
        onDragOver={handleGlobalDragOver}
        onDragLeave={handleGlobalDragLeave}
        onDrop={(e) => void handleGlobalDrop(e)}
        className="agndex-dashboard spatial-stage relative flex min-h-svh w-full text-foreground"
      >
        <SpatialSidebar
          page={page}
          filters={filters}
          stats={stats}
          todayCount={todayCount}
          trashCount={trashCount}
          tags={tags}
          untagged={untagged}
          tagCounts={tagCounts}
          pendingJobs={pending}
          refreshing={page === 'jobs' ? jobsLoading : loading}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsedPersisted((v) => !v)}
          mobileOpen={mobileMenuOpen}
          onMobileOpenChange={setMobileMenuOpen}
          onSelectToday={handleSelectToday}
          onSelectAll={handleSelectAll}
          onSelectTag={handleSelectTag}
          onSelectTrash={handleSelectTrash}
          onNavigate={setPage}
          onAdd={() => setAddOpen(true)}
          onRefresh={() => void handleRefresh()}
          onLogout={onLogout}
          onOpenServerConnect={
            desktopMode ? () => setServerModalOpen(true) : undefined
          }
          onDropPostToTag={(postId, tagName) => void handleDropPostToTag(postId, tagName)}
          onDropPostToTrash={(postId) => void handleDropPostToTrash(postId)}
        />

        {/* Right Main Stage */}
        <div
          data-main-stage
          className={cn(
            'flex min-w-0 flex-1 flex-col transition-[padding] duration-200 ease-out motion-reduce:transition-none',
            sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-[248px]',
          )}
        >
          <SpatialTopbar
            page={page}
            filters={filters}
            boardViewMode={boardViewMode}
            onBoardViewMode={setBoardViewMode}
            total={total}
            todayCount={todayCount}
            recentThumbs={recentThumbs}
            tagColor={tagColor}
            sidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsedPersisted(false)}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onBackToBoard={handleSelectAll}
            onAdd={() => setAddOpen(true)}
          />

          {/* Compact Active Filter Chips Strip (only rendered when secondary filters are applied) */}
          {page === 'board' && hasSecondaryFilters ? (
            <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2.5 sm:px-6 lg:px-7">
              {filters.color ? (
                <button
                  type="button"
                  onClick={clearColorFilter}
                  aria-label={t('palette.clearColor')}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-primary px-2.5 font-mono text-[11.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  <span
                    className="size-2.5 rounded-full border border-white/40"
                    style={{ backgroundColor: filters.color }}
                  />
                  <span>{filters.color}</span>
                  <X className="size-3" />
                </button>
              ) : null}

              {filters.since === '7d' ? (
                <button
                  type="button"
                  onClick={() => patchFilters({ since: null })}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-secondary px-2.5 text-[11.5px] font-medium text-foreground ring-1 ring-border transition-colors hover:bg-border/70"
                >
                  <span>{t('spatial.last7Days')}</span>
                  <X className="size-3 text-muted-foreground" />
                </button>
              ) : null}

              {filters.kind ? (
                <button
                  type="button"
                  onClick={() => patchFilters({ kind: null })}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-secondary px-2.5 text-[11.5px] font-medium text-foreground ring-1 ring-border transition-colors hover:bg-border/70"
                >
                  <span>{t(`kind.${filters.kind}` as TranslationKey)}</span>
                  <X className="size-3 text-muted-foreground" />
                </button>
              ) : null}

              {filters.platform ? (
                <button
                  type="button"
                  onClick={() => patchFilters({ platform: null })}
                  aria-label={t('filter.clearPlatform')}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-secondary px-2.5 text-[11.5px] font-medium text-foreground ring-1 ring-border transition-colors hover:bg-border/70"
                >
                  <span>{t(`platform.${filters.platform}` as TranslationKey)}</span>
                  <X className="size-3 text-muted-foreground" />
                </button>
              ) : null}

              {filters.aspect ? (
                <button
                  type="button"
                  onClick={() => patchFilters({ aspect: null })}
                  aria-label={t('filter.clearAspect')}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-secondary px-2.5 text-[11.5px] font-medium text-foreground ring-1 ring-border transition-colors hover:bg-border/70"
                >
                  <span>{t(`aspect.${filters.aspect}` as TranslationKey)}</span>
                  <X className="size-3 text-muted-foreground" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <RotateCcw className="size-3" />
                <span>{t('common.reset')}</span>
              </button>
            </div>
          ) : null}

          <main className="w-full flex-1 px-4 pb-24 sm:px-6 lg:px-7">
            {page === 'board' ? (
              <BoardPage
                posts={posts}
                loading={loading}
                loadingMore={loadingMore}
                hasMore={hasMore}
                error={error}
                boardViewMode={boardViewMode}
                boardKey={canvasBoardKey}
                depthOffset={depthOffset}
                onDepthOffsetChange={setDepthOffset}
                isTrash={isTrash}
                activeColor={filters.color}
                hasActiveFilters={hasAnyBoardFilter}
                onResetFilters={resetFilters}
                onOpen={openPost}
                onDelete={(post) => void handleDeletePost(post)}
                onRestore={(post) => void handleRestorePost(post)}
                onEmptyTrash={() => setConfirmEmptyTrash(true)}
                tagColor={tagColor}
                onAdd={() => setAddOpen(true)}
                onLoadMore={() => void loadMore()}
              />
            ) : null}

            {page === 'tags' ? (
              <div className="mx-auto max-w-5xl pt-2">
                <TagsPage
                  tags={tags}
                  untagged={untagged}
                  busy={busy || deleting}
                  onPick={handlePickTag}
                  onOpenSettings={() => setPage('settings')}
                  onCreate={async (name, color) => {
                    await api.createTag(name, color)
                    await refresh()
                    toast.success(t('app.tagCreated', { name: formatTagName(name) }))
                  }}
                  onRename={async (from, to, color) => {
                    await api.renameTag(from, to, color)
                    await refresh()
                    toast.success(t('app.tagUpdated', { name: formatTagName(to) }))
                  }}
                  onDelete={(tag) => {
                    if (tag.id === null) {
                      toast.info(t('app.presetTagReadOnly'))
                      return
                    }
                    setConfirmDeleteTag(tag)
                  }}
                />
              </div>
            ) : null}

            {page === 'jobs' ? (
              <div className="mx-auto max-w-5xl pt-2">
                <JobsPage
                  jobs={jobs}
                  busy={busy}
                  loading={jobsLoading}
                  onOpenPost={(postId) => void openPostById(postId)}
                  onRetry={async (id) => {
                    try {
                      await retryJob(id)
                      toast.success(t('app.jobRetried'))
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : t('app.retryFailed'))
                    }
                  }}
                  onRefresh={() => void loadJobs()}
                />
              </div>
            ) : null}

            {page === 'settings' ? (
              <div className="mx-auto max-w-4xl pt-2">
                <SettingsPage
                  settings={settings}
                  busy={savingSettings}
                  onSave={async (patch) => {
                    setSavingSettings(true)
                    try {
                      const next = await api.saveSettings(
                        patch as unknown as Settings,
                      )
                      setSettings(next)
                      if (typeof next.auto_tag === 'boolean') {
                        setAutoTag(next.auto_tag)
                      }
                    } finally {
                      setSavingSettings(false)
                    }
                  }}
                />
              </div>
            ) : null}
          </main>
        </div>

        {/* Floating Glass Bottom Search Capsule + Filter Popover */}
        <FloatingSearchDock
          visible={page === 'board' && !detailOpen}
          sidebarCollapsed={sidebarCollapsed}
          filters={filters}
          busy={busy}
          onQ={(q) => patchFilters({ q })}
          onKind={(kind) => patchFilters({ kind })}
          onSince={(since) => patchFilters({ since })}
          onPlatform={(platform) => patchFilters({ platform })}
          onAspect={(aspect) => patchFilters({ aspect })}
          onColor={setColorFilter}
          onClearColor={clearColorFilter}
          onSort={setSort}
          onReset={resetFilters}
          onRetagAll={() => void handleRetagAll()}
          onFocusBoard={() => {
            if (page !== 'board') setPage('board')
          }}
        />

        <AddPostsDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          busy={busy}
          autoTag={autoTag}
          onAutoTag={setAutoTag}
          onSubmit={async (urls, submitAutoTag) => {
            try {
              const res = await addPosts(urls, submitAutoTag)
              if (res.rejected?.length) {
                toast.info(
                  t('app.queuedWithRejected', {
                    queued: res.queued,
                    rejected: res.rejected.length,
                  }),
                )
              } else {
                toast.success(t('app.queuedJobs', { queued: res.queued }))
              }
              setPage('jobs')
            } catch (err) {
              toast.error(err instanceof Error ? err.message : t('app.submitJobFailed'))
              throw err
            }
          }}
        />

        <PostLightbox
          posts={lightboxPosts}
          index={lightboxIndex}
          open={detailOpen}
          originRect={selectedOriginRect}
          onClose={() => closeDetail(false)}
          onNavigate={(i) => {
            const p = lightboxPosts[i]
            if (p) {
              setSelectedOriginRect(null)
              setSelected(p)
            }
          }}
          onDelete={(post) => void handleDeletePost(post)}
          onRetryPost={(post) => void handleRetryPost(post)}
          onRetag={async (post) => {
            try {
              const nextTags = await retagPost(post.id)
              setSelected((prev) =>
                prev && prev.id === post.id ? { ...prev, tags: nextTags } : prev,
              )
              toast.success(t('app.retaggedPost', { count: nextTags.length }))
            } catch (err) {
              toast.error(err instanceof Error ? err.message : t('app.retagPostFailed'))
            }
          }}
          onAnalyzeVisual={async (post) => {
            setAnalyzingVisual(true)
            try {
              const updated = await api.analyzeVisualPost(post.id)
              setSelected((prev) =>
                prev && prev.id === post.id ? { ...prev, ...updated } : prev,
              )
              await refresh()
              toast.success(t('vlm.analyzedToast'))
            } catch (err) {
              toast.error(err instanceof Error ? err.message : t('vlm.analyzeFailed'))
            } finally {
              setAnalyzingVisual(false)
            }
          }}
          analyzingVisual={analyzingVisual}
          tags={tags}
          onSaveTags={async (post, nextTags) => {
            const updated = await updatePost(post.id, { tags: nextTags })
            setSelected((prev) =>
              prev && prev.id === post.id ? { ...prev, ...updated } : prev,
            )
            toast.success(t('app.tagsSaved'))
          }}
          onFilterColor={(hex) => {
            setColorFilter(hex, null)
            setPage('board')
          }}
          onSaveNote={async (post, note) => {
            try {
              const updated = await updatePost(post.id, { note })
              setSelected((prev) =>
                prev && prev.id === post.id ? { ...prev, ...updated } : prev,
              )
              toast.success(t('app.noteSaved'))
            } catch (err) {
              toast.error(err instanceof Error ? err.message : t('app.saveNoteFailed'))
            }
          }}
          tagColor={tagColor}
          busy={busy}
        />

        {/* Permanent Delete Confirmation (Recently Deleted) */}
        <ConfirmDialog
          open={!!confirmPermanentPost}
          onOpenChange={(open) => {
            if (!open && !deleting) setConfirmPermanentPost(null)
          }}
          title={t('trash.permanentDeleteTitle')}
          description={t('trash.permanentDeleteDesc')}
          confirmLabel={t('trash.deletePermanently')}
          variant="destructive"
          busy={deleting}
          onConfirm={handleConfirmPermanentDelete}
        />

        {/* Empty Trash Confirmation */}
        <ConfirmDialog
          open={confirmEmptyTrash}
          onOpenChange={(open) => {
            if (!open && !deleting) setConfirmEmptyTrash(false)
          }}
          title={t('trash.emptyConfirmTitle')}
          description={t('trash.emptyConfirmDesc', { count: trashCount || posts.length })}
          confirmLabel={t('trash.emptyBtn')}
          variant="destructive"
          busy={deleting}
          onConfirm={handleConfirmEmptyTrash}
        />

        {/* Desktop Server Switch Modal */}
        {desktopMode ? (
          <ServerConnectModal
            open={serverModalOpen}
            onOpenChange={setServerModalOpen}
            onConnected={onServerSwitched}
            onDisconnect={onLogout}
          />
        ) : null}

        {/* Tag Delete Confirmation */}
        <ConfirmDialog
          open={!!confirmDeleteTag}
          onOpenChange={(open) => {
            if (!open && !deleting) setConfirmDeleteTag(null)
          }}
          title={t('app.deleteTagTitle', {
            name: confirmDeleteTag ? formatTagName(confirmDeleteTag.name) : '',
          })}
          description={t('app.deleteTagDesc')}
          confirmLabel={t('app.confirmDelete')}
          variant="destructive"
          busy={deleting}
          onConfirm={handleConfirmDeleteTag}
        />

        {/* Global external link drag-to-ingest frosted overlay */}
        {externalDropActive ? (
          <div
            data-global-drop-overlay="true"
            className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-background/65 backdrop-blur-md"
          >
            <div className="spatial-glass-strong flex flex-col items-center gap-2 rounded-[20px] border-2 border-dashed border-foreground/35 px-10 py-8 text-center shadow-2xl">
              <p className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
                {locale === 'zh'
                  ? '松手即可入库链接'
                  : 'Drop link to archive'}
              </p>
              <p className="text-xs text-muted-foreground">
                {locale === 'zh'
                  ? '支持 X / Twitter、Threads 与小红书推文链接'
                  : 'Supports X / Twitter, Threads, and Xiaohongshu URLs'}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </TooltipProvider>
  )
}
