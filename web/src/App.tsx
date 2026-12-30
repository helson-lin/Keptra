import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'

import { AddPostsDialog } from '@/components/board/AddPostsDialog'
import { PostLightbox } from '@/components/board/PostLightbox'
import { TagFilterBar } from '@/components/board/TagFilterBar'
import { LoginForm } from '@/components/auth/LoginForm'
import { AppTopbar } from '@/components/layout/AppTopbar'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ToastProvider, useToast } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useBoard } from '@/hooks/useBoard'
import { BoardPage } from '@/pages/BoardPage'
import { JobsPage } from '@/pages/JobsPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { TagsPage } from '@/pages/TagsPage'
import { api, setUnauthorizedHandler } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import type { PageKey, Post, Settings, SortKey, Tag } from '@/lib/types'

type AuthState = 'loading' | 'authed' | 'anon'

const VALID_PAGES = new Set<PageKey>(['board', 'tags', 'jobs', 'settings'])

function readHashPage(): PageKey {
  if (typeof window === 'undefined') return 'board'
  const key = window.location.hash.replace(/^#\/?/, '').trim() as PageKey
  return VALID_PAGES.has(key) ? key : 'board'
}

export default function App() {
  const { locale, t } = useI18n()
  const [authState, setAuthState] = useState<AuthState>('loading')

  useEffect(() => {
    document.title = t('title.admin')
  }, [locale, t])

  useEffect(() => {
    setUnauthorizedHandler(() => setAuthState('anon'))
    api
      .me()
      .then(() => setAuthState('authed'))
      .catch(() => setAuthState('anon'))
    return () => setUnauthorizedHandler(null)
  }, [])

  return (
    <ToastProvider>
      {authState === 'loading' ? (
        <div className="agndex-dashboard flex h-svh w-full items-center justify-center gap-2 bg-background text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          {t('common.loading')}
        </div>
      ) : authState === 'anon' ? (
        <LoginForm onSuccess={() => setAuthState('authed')} />
      ) : (
        <Dashboard
          onLogout={() => {
            void api.logout().catch(() => undefined)
            setAuthState('anon')
          }}
        />
      )}
    </ToastProvider>
  )
}

function Dashboard({ onLogout }: { onLogout: () => void }) {
  const toast = useToast()
  const { t, formatTagName } = useI18n()
  const board = useBoard()
  const {
    posts,
    stats,
    tags,
    untagged,
    tagCounts,
    filters,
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
    updatePost,
    retagPost,
    retagAll,
    retryJob,
  } = board

  const [page, setPageState] = useState<PageKey>(() => readHashPage())
  const setPage = (next: PageKey) => {
    setPageState(next)
    if (typeof window !== 'undefined') {
      const targetHash = next === 'board' ? '' : `#/${next}`
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', targetHash || window.location.pathname + window.location.search)
      }
    }
  }

  useEffect(() => {
    const onHashChange = () => setPageState(readHashPage())
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('popstate', onHashChange)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('popstate', onHashChange)
    }
  }, [])
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [selected, setSelected] = useState<Post | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [autoTag, setAutoTag] = useState(true)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [savingSettings, setSavingSettings] = useState(false)
  const [confirmDeletePost, setConfirmDeletePost] = useState<Post | null>(null)
  const [confirmDeleteTag, setConfirmDeleteTag] = useState<Tag | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [analyzingVisual, setAnalyzingVisual] = useState(false)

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

  const openPost = (post: Post) => {
    toast.dismissAll()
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
    if (!open) setSelected(null)
  }

  const handleConfirmDeletePost = async () => {
    if (!confirmDeletePost) return
    setDeleting(true)
    try {
      await removePost(confirmDeletePost.id)
      if (selected?.id === confirmDeletePost.id) closeDetail(false)
      toast.success(t('app.postDeleted'))
      setConfirmDeletePost(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.deletePostFailed'))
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
      toast.success(t('app.tagDeleted', { name: formatTagName(confirmDeleteTag.name) }))
      setConfirmDeleteTag(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('app.deleteTagFailed'))
    } finally {
      setDeleting(false)
    }
  }

  const handlePickTag = (name: string) => {
    patchFilters({ tag: name })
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

  const lightboxPosts =
    selected && selectedIndex === -1 ? [selected] : posts
  const lightboxIndex =
    selected && selectedIndex === -1 ? 0 : selectedIndex

  return (
    <TooltipProvider delayDuration={200}>
      <div className="agndex-dashboard flex min-h-svh w-full flex-col bg-background text-foreground">
        <AppTopbar
          page={page}
          onNavigate={setPage}
          stats={stats}
          pendingJobs={pending}
          q={filters.q}
          onQ={(q) => patchFilters({ q })}
          onAdd={() => setAddOpen(true)}
          onRefresh={() => void handleRefresh()}
          refreshing={page === 'jobs' ? jobsLoading : loading}
          onLogout={onLogout}
        />

        {page === 'board' ? (
          <TagFilterBar
            tags={tags}
            untagged={untagged}
            filters={filters}
            tagCounts={tagCounts}
            sort={filters.sort as SortKey}
            view={view}
            onQ={(q) => patchFilters({ q })}
            onToggleTag={(name) =>
              patchFilters({ tag: filters.tag === name ? null : name })
            }
            onKind={(kind) => patchFilters({ kind })}
            onPlatform={(platform) => patchFilters({ platform })}
            onAspect={(aspect) => patchFilters({ aspect })}
            onColor={setColorFilter}
            onClearColor={clearColorFilter}
            onSort={setSort}
            onView={setView}
            onReset={resetFilters}
            onRetagAll={() => void handleRetagAll()}
            busy={busy}
            loading={loading}
          />
        ) : null}

        <main className="w-full flex-1 px-4 pt-2 pb-10 sm:px-6 lg:px-8">
          {page === 'board' ? (
            <BoardPage
              posts={posts}
              loading={loading}
              loadingMore={loadingMore}
              hasMore={hasMore}
              error={error}
              view={view}
              activeColor={filters.color}
              onResetFilters={resetFilters}
              onOpen={openPost}
              onDelete={(post) => setConfirmDeletePost(post)}
              tagColor={tagColor}
              onAdd={() => setAddOpen(true)}
              onLoadMore={() => void loadMore()}
            />
          ) : null}

          {page === 'tags' ? (
            <div className="mx-auto max-w-5xl pt-4">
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
            <div className="mx-auto max-w-5xl pt-4">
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
            <div className="mx-auto max-w-4xl pt-4">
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
          onClose={() => closeDetail(false)}
          onNavigate={(i) => {
            const p = lightboxPosts[i]
            if (p) setSelected(p)
          }}
          onDelete={(post) => setConfirmDeletePost(post)}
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

        <ConfirmDialog
          open={!!confirmDeletePost}
          onOpenChange={(open) => {
            if (!open && !deleting) setConfirmDeletePost(null)
          }}
          title={t('app.deletePostTitle')}
          description={t('app.deletePostDesc')}
          confirmLabel={t('app.confirmDelete')}
          variant="destructive"
          busy={deleting}
          onConfirm={handleConfirmDeletePost}
        />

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
      </div>
    </TooltipProvider>
  )
}
