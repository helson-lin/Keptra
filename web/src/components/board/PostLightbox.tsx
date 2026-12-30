import { useCallback, useMemo, useState } from 'react'
import type { RefObject } from 'react'
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  Heart,
  Loader2,
  MessageCircle,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { LightboxZoomControls } from '@/components/board/LightboxZoomControls'
import { MediaPaletteStrip } from '@/components/board/MediaPaletteStrip'
import { MediaShelfStrip } from '@/components/board/MediaShelfStrip'
import { VideoPlayer } from '@/components/board/VideoPlayer'
import { ZoomableImage, type ImageZoomHandle } from '@/components/board/ZoomableImage'
import { PostTagEditor } from '@/components/board/PostTagEditor'
import { useLightboxMedia } from '@/hooks/useLightboxMedia'
import type { MediaItem, Post, Tag } from '@/lib/types'
import {
  formatCount,
  formatDate,
  formatDuration,
  formatSize,
  hexToRgba,
  humanizeError,
  isVideoMedia,
  tagInk,
} from '@/lib/format'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { triggerDownload, triggerPublicDownload } from '@/lib/api'

function MediaView({
  item,
  poster,
  zoomRef,
  onScaleChange,
}: {
  item: MediaItem
  poster?: string | null
  zoomRef: RefObject<ImageZoomHandle | null>
  onScaleChange: (scale: number) => void
}) {
  if (isVideoMedia(item)) {
    return <VideoPlayer item={item} poster={poster} />
  }
  return (
    <ZoomableImage
      key={item.url}
      src={item.url}
      ref={zoomRef}
      onScaleChange={onScaleChange}
    />
  )
}

export function PostLightbox({
  posts,
  index,
  open,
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
  const { locale, t, formatTagName } = useI18n()
  const post = index >= 0 && index < posts.length ? posts[index] : null
  const noteKey = `${post?.id ?? ''}:${post?.note ?? ''}`
  const [noteDraft, setNoteDraft] = useState<{ key: string; value: string }>({
    key: '',
    value: '',
  })
  const note = noteDraft.key === noteKey ? noteDraft.value : (post?.note ?? '')
  const setNote = (value: string) => setNoteDraft({ key: noteKey, value })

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

  const prev = useCallback(() => {
    if (index > 0) onNavigate(index - 1)
  }, [index, onNavigate])

  const next = useCallback(() => {
    if (index >= 0 && index < posts.length - 1) onNavigate(index + 1)
  }, [index, posts.length, onNavigate])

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
    onEscape: onClose,
  })

  const postError = post?.error
  const errInfo = useMemo(
    () => (postError ? humanizeError(postError, locale) : null),
    [postError, locale],
  )

  if (!open || !post) return null

  const dirty = note !== (post.note ?? '')

  const mediaKindLabel =
    post.media_kind === 'video'
      ? t('kind.video')
      : post.media_kind === 'image'
        ? t('kind.image')
        : t('kind.text')
  const hasKindTag = Boolean(
    post.tags?.some(
      (tagName) =>
        (post.media_kind === 'video' &&
          (tagName === '视频' || tagName === '短视频' || tagName === '长视频')) ||
        (post.media_kind === 'image' && tagName === '图片') ||
        (post.media_kind === 'text' && (tagName === '文字' || tagName === '纯文字')),
    ),
  )

  return (
    <div
      data-lightbox-open="true"
      className="fixed inset-0 z-[60] flex flex-col bg-background text-foreground"
      role="dialog"
      aria-modal="true"
      aria-label={t('post.detailTitle')}
    >
      {/* Toolbar */}
      <div
        className="flex h-14 shrink-0 items-center justify-start gap-1 border-b border-border/80 px-3 sm:px-4"
        role="toolbar"
        aria-label={t('post.toolbarAria')}
      >
        {currentIsImage ? (
          <LightboxZoomControls zoomRef={zoomRef} zoomScale={zoomScale} />
        ) : null}

        <div className="ml-auto flex items-center gap-1">
          {posts.length > 0 ? (
            <span className="mr-2 font-mono text-xs tabular-nums text-subtle">
              {index + 1} / {posts.length}
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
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
              readOnly
                ? triggerPublicDownload(post.id)
                : triggerDownload(post.id)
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

      {/* Body */}
      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Media pane — vertical flex keeps thumbnail strip cleanly below artwork */}
        <div
          className={cn(
            'relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden p-4 sm:p-8',
            !collapsed && 'max-h-[42svh] md:max-h-none md:pr-[25.5rem]',
          )}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onWheel={handleWheel}
        >
          <div className="flex min-h-0 w-full flex-1 items-center justify-center">
            {currentMedia ? (
              <MediaView
                item={currentMedia}
                poster={post.poster_url}
                zoomRef={zoomRef}
                onScaleChange={setZoomScale}
              />
            ) : post.status === 'failed' ? (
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
            ) : (
              <div className="w-full max-w-lg rounded-2xl border border-border bg-[#f7f7f9] p-6 dark:bg-[#161618] sm:p-10">
                <p className="prose-reading whitespace-pre-wrap break-words text-[16px] leading-[1.75] text-foreground sm:text-[18px]">
                  {post.text || t('post.textPostPlaceholder')}
                </p>
                {post.created_at ? (
                  <p className="mt-5 font-mono text-xs text-subtle">
                    {formatDate(post.created_at)}
                  </p>
                ) : null}
              </div>
            )}
          </div>

          {/* Bookshelf spine switcher underneath artwork */}
          {media.length > 1 ? (
            <MediaShelfStrip
              media={media}
              activeIndex={Math.min(mediaIndex, media.length - 1)}
              onSelect={setMediaIndex}
              posterUrl={post.poster_url}
              motion="minimal"
            />
          ) : null}

          {/* Prev / next */}
          <button
            type="button"
            onClick={prev}
            disabled={index <= 0}
            aria-label={t('post.prevPost')}
            title={t('post.prevPostTitle')}
            className="absolute left-2 top-1/2 z-20 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card/92 text-foreground shadow-sm backdrop-blur-sm hover:bg-card disabled:pointer-events-none disabled:opacity-40 sm:left-4"
          >
            <ChevronLeft className="size-5" />
          </button>
          <button
            type="button"
            onClick={next}
            disabled={index >= posts.length - 1}
            aria-label={t('post.nextPost')}
            title={t('post.nextPostTitle')}
            className={cn(
              'absolute right-2 top-1/2 z-20 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card/92 text-foreground shadow-sm backdrop-blur-sm hover:bg-card disabled:pointer-events-none disabled:opacity-40 sm:right-4',
              !collapsed && 'md:right-[25.5rem]',
            )}
          >
            <ChevronRight className="size-5" />
          </button>
        </div>

        {/* Collapsible detail card */}
        {!collapsed ? (
          <aside className="flex min-h-0 flex-1 w-full shrink-0 flex-col overflow-y-auto overscroll-contain border-t border-border bg-card md:absolute md:inset-y-4 md:right-4 md:z-30 md:flex-none md:w-[24rem] md:rounded-2xl md:border md:border-border md:shadow-[0_14px_40px_-14px_rgba(0,0,0,0.12)] dark:md:shadow-[0_20px_56px_-16px_rgba(0,0,0,0.7)]">
            <div className="flex items-start gap-3 p-4 pb-3">
              <Avatar className="size-10 ring-1 ring-black/[0.06] dark:ring-white/[0.12]">
                <AvatarImage src={post.author_avatar ?? undefined} alt="" />
                <AvatarFallback>
                  {(post.author_name || post.author_handle || '?')
                    .replace(/^@/, '')
                    .slice(0, 2)
                    .toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="truncate text-sm font-semibold">
                    {post.author_name || post.author_handle || t('common.unknownAuthor')}
                  </span>
                  {post.author_verified ? (
                    <BadgeCheck className="size-4 shrink-0 text-info" />
                  ) : null}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {post.author_handle
                    ? `@${post.author_handle.replace(/^@/, '')}`
                    : '—'}
                  {post.created_at ? ` · ${formatDate(post.created_at)}` : ''}
                </div>
              </div>
            </div>

            {/* Tags row with inline compact tag editor */}
            <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
              {post.tags?.length ? (
                post.tags.map((tagName) => {
                  const c = tagColor(tagName)
                  return (
                    <Badge
                      key={tagName}
                      variant="secondary"
                      className={cn(
                        'border-transparent',
                        c && 'tag-ink',
                      )}
                      style={
                        c
                          ? { ...tagInk(c), backgroundColor: hexToRgba(c, 0.12) }
                          : undefined
                      }
                    >
                      {formatTagName(tagName)}
                    </Badge>
                  )
                })
              ) : (
                <Badge variant="outline" className="text-muted-foreground">
                  {t('common.untagged')}
                </Badge>
              )}
              {!hasKindTag ? (
                <Badge variant="secondary">{mediaKindLabel}</Badge>
              ) : null}
              {post.status !== 'ready' ? (
                <Badge
                  variant={
                    post.status === 'failed' ? 'destructiveSoft' : 'secondary'
                  }
                >
                  {post.status === 'failed' ? t('post.statusFailed') : t('post.statusProcessing')}
                </Badge>
              ) : null}
              {!readOnly && onSaveTags ? (
                <PostTagEditor
                  key={post.id}
                  post={post}
                  tags={tags}
                  onSave={onSaveTags}
                  compact
                />
              ) : null}
            </div>

            <div className="flex-1 space-y-4 px-4 pb-4">
              {post.text ? (
                <p className="prose-reading text-pretty whitespace-pre-wrap break-words text-[15px] leading-[1.7]">
                  {post.text}
                </p>
              ) : null}

              {currentMedia ? (
                <MediaPaletteStrip
                  media={currentMedia}
                  postReady={post.status === 'ready'}
                  variant="desktop"
                  onFilterColor={
                    onFilterColor
                      ? (hex) => {
                          onFilterColor(hex)
                          onClose()
                        }
                      : undefined
                  }
                />
              ) : null}

              {!readOnly && post.visual_caption ? (
                <details className="rounded-xl border border-border/80 bg-secondary/35 px-3 py-2 text-xs">
                  <summary className="flex cursor-pointer select-none items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground">
                    <Eye className="size-3.5 shrink-0" />
                    <span>{t('vlm.summaryLabel')}</span>
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
                    {post.visual_caption}
                  </p>
                </details>
              ) : null}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Heart className="size-3.5" />
                  {formatCount(post.favorite_count ?? 0)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MessageCircle className="size-3.5" />
                  {formatCount(post.reply_count ?? 0)}
                </span>
                {post.duration ? <span>{formatDuration(post.duration)}</span> : null}
                {post.total_size || post.size_bytes ? (
                  <span>
                    {formatSize(post.total_size ?? post.size_bytes ?? 0)}
                  </span>
                ) : null}
                {post.added_at ? (
                  <span>{t('post.addedOn', { date: formatDate(post.added_at) })}</span>
                ) : null}
              </div>

              {errInfo ? (
                <div className="space-y-2 rounded-lg border border-[#f4c7c9] bg-[#fdecec] p-3 text-xs text-[#a91d22] dark:border-[#5c2b2b] dark:bg-[#3b1c1c] dark:text-[#ff948e]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      <span className="font-medium">{errInfo.summary}</span>
                    </div>
                    {!readOnly && onRetryPost && currentMedia ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 gap-1 border-[#e6a4a7] bg-white/80 px-2 text-[11px] text-[#a91d22] hover:bg-white dark:border-[#6e3434] dark:bg-[#2a1717] dark:text-[#ff948e]"
                        disabled={busy}
                        onClick={() => onRetryPost(post)}
                      >
                        <RefreshCw className="size-3" />
                        {t('common.retry')}
                      </Button>
                    ) : null}
                  </div>
                  {errInfo.detail !== errInfo.summary ? (
                    <details className="text-[11px] opacity-85">
                      <summary className="cursor-pointer select-none">
                        {t('post.viewRawLog')}
                      </summary>
                      <pre className="mt-1.5 max-h-28 overflow-auto whitespace-pre-wrap break-all font-mono text-[10.5px]">
                        {errInfo.detail}
                      </pre>
                    </details>
                  ) : null}
                </div>
              ) : null}

              {readOnly ? (
                post.note ? (
                  <>
                    <Separator />
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-muted-foreground">
                        {t('post.noteLabel')}
                      </div>
                      <p className="whitespace-pre-wrap text-sm">{post.note}</p>
                    </div>
                  </>
                ) : null
              ) : (
                <>
                  <Separator />
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      {t('post.noteLabel')}
                    </div>
                    <Textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={t('post.notePlaceholder')}
                      rows={3}
                      className="resize-none rounded-lg border-border bg-secondary/35 focus-visible:bg-card"
                    />
                  </div>
                </>
              )}
            </div>

            {!readOnly && (
              <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-border/80 bg-card px-4 py-3">
                {dirty ? (
                  <Button
                    size="sm"
                    variant="default"
                    className="h-8.5 gap-1.5"
                    onClick={() => onSaveNote?.(post, note)}
                    disabled={busy}
                  >
                    <RefreshCw className="size-3.5" />
                    {t('post.saveNote')}
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-1 text-xs text-subtle">
                    <Check className="size-3.5" />
                    {t('post.noteSynced')}
                  </span>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8.5 gap-1.5"
                  onClick={() => onRetag?.(post)}
                  disabled={busy || analyzingVisual}
                >
                  <Sparkles className="size-3.5" />
                  {t('post.retag')}
                </Button>
                {onAnalyzeVisual && media.length > 0 ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8.5 gap-1.5"
                    onClick={() => onAnalyzeVisual(post)}
                    disabled={busy || analyzingVisual}
                  >
                    {analyzingVisual ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Eye className="size-3.5" />
                    )}
                    {analyzingVisual
                      ? t('vlm.analyzing')
                      : post.visual_caption
                        ? t('vlm.reanalyzePost')
                        : t('vlm.analyzePost')}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8.5 gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive md:ml-auto"
                  onClick={() => onDelete?.(post)}
                  disabled={busy}
                >
                  <Trash2 className="size-3.5" />
                  {t('common.delete')}
                </Button>
              </div>
            )}
          </aside>
        ) : null}
      </div>
    </div>
  )
}
