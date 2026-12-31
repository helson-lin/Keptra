import { useEffect, useRef } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { AlertTriangle, Inbox, Loader2, Trash2 } from 'lucide-react'

import { CanvasView } from '@/components/board/CanvasView'
import { DepthView } from '@/components/board/DepthView'
import { MasonryGrid } from '@/components/board/MasonryGrid'
import { PostCard } from '@/components/board/PostCard'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/lib/i18n'
import type { BoardViewMode, Post } from '@/lib/types'

const SKELETON_HEIGHTS = [
  'h-72',
  'h-56',
  'h-64',
  'h-80',
  'h-60',
  'h-72',
  'h-52',
  'h-68',
]

export function BoardPage({
  posts,
  loading,
  loadingMore = false,
  hasMore = false,
  error,
  boardViewMode = 'grid',
  boardKey = 'all',
  depthOffset = 0,
  onDepthOffsetChange,
  isTrash = false,
  activeColor,
  hasActiveFilters = false,
  onResetFilters,
  onOpen,
  onDelete,
  onRestore,
  onEmptyTrash,
  tagColor,
  onAdd,
  onLoadMore,
}: {
  posts: Post[]
  loading: boolean
  loadingMore?: boolean
  hasMore?: boolean
  error: string | null
  boardViewMode?: BoardViewMode
  boardKey?: string
  depthOffset?: number
  onDepthOffsetChange?: (next: number) => void
  isTrash?: boolean
  activeColor?: string | null
  hasActiveFilters?: boolean
  onResetFilters?: () => void
  onOpen: (post: Post, originRect?: DOMRect | null) => void
  onDelete: (post: Post) => void
  onRestore?: (post: Post) => void
  onEmptyTrash?: () => void
  tagColor: (name: string) => string | undefined
  onAdd: () => void
  onLoadMore?: () => void
}) {
  const { t } = useI18n()
  const reduceMotion = useReducedMotion()
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const viewTransition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const }

  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !onLoadMore || boardViewMode !== 'grid') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onLoadMore()
      },
      { rootMargin: '600px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [onLoadMore, boardViewMode])

  if (boardViewMode === 'canvas') {
    return (
      <motion.div
        key="view-canvas"
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={viewTransition}
      >
        <h1 className="sr-only">{t('board.srHeading')}</h1>
        {error ? (
          <div className="mb-3 flex items-start gap-2 rounded-[12px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
        <CanvasView
          key={boardKey}
          posts={posts}
          boardKey={boardKey}
          loading={loading}
          onOpen={onOpen}
          tagColor={tagColor}
        />
      </motion.div>
    )
  }

  if (boardViewMode === 'depth') {
    return (
      <motion.div
        key="view-depth"
        initial={reduceMotion ? false : { opacity: 0, scale: 0.985 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={viewTransition}
      >
        <h1 className="sr-only">{t('board.srHeading')}</h1>
        {error ? (
          <div className="mb-3 flex items-start gap-2 rounded-[12px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
        <DepthView
          posts={posts}
          depthOffset={depthOffset}
          onDepthOffsetChange={onDepthOffsetChange ?? (() => undefined)}
          onOpen={onOpen}
          loading={loading}
        />
      </motion.div>
    )
  }

  return (
    <motion.div
      key="view-grid"
      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={viewTransition}
    >
      <h1 className="sr-only">{t('board.srHeading')}</h1>

      {/* Recently Deleted Header Bar */}
      {isTrash ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card/90 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-destructive/10 text-destructive">
              <Trash2 className="size-4" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-foreground">
                {t('trash.bannerDesc')}
              </p>
            </div>
          </div>

          {onEmptyTrash ? (
            <Button
              size="sm"
              variant="destructive"
              disabled={posts.length === 0}
              onClick={onEmptyTrash}
              className="shrink-0 rounded-[8px] px-3 text-xs"
            >
              <Trash2 className="size-3.5" />
              <span>{t('trash.emptyBtn')}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-[12px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {loading && posts.length === 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5 lg:grid-cols-4 lg:gap-4 2xl:grid-cols-5">
          {SKELETON_HEIGHTS.map((h, i) => (
            <Skeleton key={i} className={`${h} w-full rounded-[14px]`} />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-[16px] border border-dashed border-border bg-card/40 py-24 text-center">
          {isTrash ? (
            <Trash2 className="size-8 text-muted-foreground" strokeWidth={1.6} />
          ) : (
            <Inbox className="size-8 text-muted-foreground" strokeWidth={1.6} />
          )}
          <div className="max-w-sm px-4">
            <p className="text-sm font-medium text-foreground">
              {isTrash ? t('trash.emptyStateTitle') : t('board.emptyTitle')}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {isTrash
                ? t('trash.emptyStateDesc')
                : activeColor
                  ? t('palette.emptyColorDesc')
                  : t('board.emptyDesc')}
            </p>
          </div>
          {!isTrash ? (
            (activeColor || hasActiveFilters) && onResetFilters ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={onResetFilters}
                className="mt-1 rounded-[8px] px-4"
              >
                {t('filter.resetAll')}
              </Button>
            ) : (
              <Button size="sm" onClick={onAdd} className="mt-1 rounded-[8px] px-4">
                {t('nav.addPost')}
              </Button>
            )
          ) : null}
        </div>
      ) : (
        <MasonryGrid columnsClassName="grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5 lg:grid-cols-4 lg:gap-4 2xl:grid-cols-5">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              onOpen={onOpen}
              onDelete={onDelete}
              onRestore={onRestore}
              isTrash={isTrash}
              tagColor={tagColor}
              variant="grid"
              className="max-w-full"
            />
          ))}
        </MasonryGrid>
      )}

      <div ref={sentinelRef} className="h-px" aria-hidden="true" />

      {loadingMore ? (
        <div className="mt-8 flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t('common.loading')}
        </div>
      ) : !hasMore && posts.length > 0 ? (
        <p className="mt-8 pb-4 text-center font-mono text-xs tabular-nums text-subtle">
          {t('board.allLoaded', { count: posts.length })}
        </p>
      ) : null}
    </motion.div>
  )
}
