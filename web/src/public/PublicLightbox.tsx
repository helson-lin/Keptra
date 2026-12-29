import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Heart,
  Link2,
  MessageCircle,
  X,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import { LightboxZoomControls } from '@/components/board/LightboxZoomControls'
import { MediaPaletteStrip } from '@/components/board/MediaPaletteStrip'
import { MediaShelfStrip } from '@/components/board/MediaShelfStrip'
import { VideoPlayer } from '@/components/board/VideoPlayer'
import { ZoomableImage } from '@/components/board/ZoomableImage'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { useLightboxMedia, useMediaQuery } from '@/hooks/useLightboxMedia'
import { triggerPublicDownload } from '@/lib/api'
import { copyClipboardText } from '@/lib/clipboard'
import {
  formatCount,
  formatDate,
  formatDuration,
  formatSize,
  isVideoMedia,
} from '@/lib/format'
import type { Post } from '@/lib/types'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { SYSTEM_TAGS } from './PublicGalleryCard'
import { PublicMobileFeed } from './PublicMobileFeed'

export function PublicLightbox({
  posts,
  total,
  index,
  open,
  onClose,
  onNavigate,
  onFilterAuthor,
  onFilterTag,
  onFilterColor,
  tagColor,
  hasMore,
  onLoadMore,
}: {
  posts: Post[]
  total?: number
  index: number
  open: boolean
  onClose: () => void
  onNavigate: (index: number) => void
  onFilterAuthor: (handle: string) => void
  onFilterTag: (tag: string) => void
  onFilterColor?: (hex: string) => void
  tagColor: (name: string) => string | undefined
  hasMore?: boolean
  onLoadMore?: () => void
}) {
  const toast = useToast()
  const { t, formatTagName } = useI18n()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const post = index >= 0 && index < posts.length ? posts[index] : null
  const detailKey = `${open ? '1' : '0'}:${post?.id ?? ''}`
  const [detailState, setDetailState] = useState<{ key: string; open: boolean }>({
    key: '',
    open: false,
  })
  const detailOpen = detailState.key === detailKey ? detailState.open : false
  const setDetailOpen = useCallback(
    (next: boolean | ((v: boolean) => boolean)) => {
      setDetailState((prev) => {
        const current = prev.key === detailKey ? prev.open : false
        const resolved = typeof next === 'function' ? next(current) : next
        return { key: detailKey, open: resolved }
      })
    },
    [detailKey],
  )

  const [direction, setDirection] = useState(0)
  const [copied, setCopied] = useState(false)
  const [captionTruncated, setCaptionTruncated] = useState(false)
  const captionRef = useRef<HTMLParagraphElement>(null)

  const prevPost = useCallback(() => {
    if (index > 0) {
      setDirection(-1)
      onNavigate(index - 1)
    }
  }, [index, onNavigate])

  const nextPost = useCallback(() => {
    if (index >= 0 && index < posts.length - 1) {
      setDirection(1)
      onNavigate(index + 1)
    }
  }, [index, posts.length, onNavigate])

  const handleEscape = useCallback(() => {
    if (detailOpen) setDetailOpen(false)
    else onClose()
  }, [detailOpen, setDetailOpen, onClose])

  const handleToggleDetail = useCallback(() => {
    setDetailOpen((v) => !v)
  }, [setDetailOpen])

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
    onPrev: prevPost,
    onNext: nextPost,
    onEscape: handleEscape,
    onToggleDetail: handleToggleDetail,
    keyboardDisabled: isMobile,
  })

  const ambientUrl =
    currentMedia && !isVideoMedia(currentMedia)
      ? currentMedia.url
      : post?.poster_url || null

  const topicTags = useMemo(
    () => (post?.tags ?? []).filter((tagName) => !SYSTEM_TAGS.has(tagName)),
    [post?.tags],
  )

  useEffect(() => {
    const el = captionRef.current
    if (!open || !currentMedia || !post?.text || !el) return
    const measure = () => {
      setCaptionTruncated(el.scrollHeight > el.clientHeight + 1)
    }
    const raf = window.requestAnimationFrame(measure)
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      window.cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [open, post?.id, post?.text, currentMedia])

  const showCaptionExpand = Boolean(open && currentMedia && post?.text && captionTruncated)

  const handleCopy = async () => {
    if (!post) return
    const ok = await copyClipboardText(post.url)
    if (ok) {
      setCopied(true)
      toast.success(t('post.copiedLink'), { id: 'copy-link' })
      window.setTimeout(() => setCopied(false), 1600)
    } else {
      toast.error(t('post.copyLinkFailed'), { id: 'copy-link' })
    }
  }

  const handle = post?.author_handle?.replace(/^@/, '') || null
  const specText = (() => {
    if (!post) return '—'
    if (currentMedia?.width && currentMedia?.height) {
      return `${currentMedia.width} × ${currentMedia.height}`
    }
    if (post.width && post.height) {
      return `${post.width} × ${post.height}`
    }
    if (media.length > 1) return t('kind.mediaItemsCount', { n: media.length })
    return post.media_kind === 'video'
      ? t('kind.video')
      : post.media_kind === 'image'
        ? t('kind.originalImage')
        : t('kind.pureText')
  })()

  const sizeDurationText = (() => {
    if (!post) return '—'
    const parts: string[] = []
    const sz = post.total_size ?? post.size_bytes ?? 0
    if (sz > 0) parts.push(formatSize(sz))
    if (post.duration) parts.push(formatDuration(post.duration))
    return parts.join(' · ') || '—'
  })()

  const metaParts = [
    specText !== '—' ? specText : null,
    sizeDurationText !== '—' ? sizeDurationText : null,
    post?.created_at ? formatDate(post.created_at) : null,
  ].filter((v): v is string => Boolean(v))

  const renderMetadata = (className?: string) => (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] tabular-nums text-subtle', className)}>
      {metaParts.map((part, i) => (
        <span key={`${part}-${i}`} className="inline-flex items-center gap-2">
          {i > 0 ? <span aria-hidden="true" className="opacity-40">·</span> : null}
          <span>{part}</span>
        </span>
      ))}
      {metaParts.length > 0 ? <span aria-hidden="true" className="opacity-40">·</span> : null}
      <span className="inline-flex items-center gap-2.5">
        <span className="inline-flex items-center gap-1">
          <Heart className="size-3" />
          {formatCount(post?.favorite_count ?? 0)}
        </span>
        <span className="inline-flex items-center gap-1">
          <MessageCircle className="size-3" />
          {formatCount(post?.reply_count ?? 0)}
        </span>
      </span>
    </div>
  )

  return (
    <AnimatePresence>
      {open && post ? (
        <motion.div
          key="public-lightbox"
          data-lightbox-open="true"
          className="public-gallery agndex-dashboard fixed inset-0 z-[60] flex flex-col overflow-hidden bg-white/96 text-foreground backdrop-blur-2xl dark:bg-[#0d0d0f]/96"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-label={t('post.workDetailAria')}
        >
          {isMobile ? (
            <PublicMobileFeed
              posts={posts}
              total={total}
              index={index}
              onClose={onClose}
              onNavigate={onNavigate}
              onFilterAuthor={onFilterAuthor}
              onFilterTag={onFilterTag}
              onFilterColor={onFilterColor}
              tagColor={tagColor}
              hasMore={hasMore}
              onLoadMore={onLoadMore}
            />
          ) : (
            <>
          {/* Subtle ambient color tint behind artwork */}
          {ambientUrl ? (
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
              <img
                src={ambientUrl}
                alt=""
                className="size-full scale-125 object-cover opacity-[0.045] blur-3xl transition-opacity duration-500 dark:opacity-[0.14]"
              />
            </div>
          ) : null}

          {/* Clean Top Bar */}
          <div
            className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-white/80 px-3 backdrop-blur-xl dark:bg-[#0d0d0f]/80 sm:px-5"
            role="toolbar"
            aria-label={t('post.previewToolbarAria')}
          >
            <div className="flex items-center gap-2 sm:gap-3">
              <span className="text-[12px] font-medium tabular-nums text-muted-foreground">
                {index + 1} / {posts.length}
              </span>

              {currentIsImage ? (
                <div className="hidden items-center gap-0.5 sm:flex">
                  <span className="mr-2 h-4 w-px bg-border" aria-hidden="true" />
                  <LightboxZoomControls zoomRef={zoomRef} zoomScale={zoomScale} compact />
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {media.length > 0 ? (
                <Button
                  className="h-8 gap-1.5 rounded-full bg-primary px-3 text-[12px] font-medium text-primary-foreground hover:opacity-90 sm:px-3.5 sm:text-[12.5px]"
                  onClick={() => triggerPublicDownload(post.id)}
                >
                  <Download className="size-3.5" />
                  <span className="sm:hidden">
                    {media.length > 1
                      ? t('post.downloadItemsShort', { count: media.length })
                      : t('common.download')}
                  </span>
                  <span className="hidden sm:inline">
                    {media.length > 1
                      ? t('post.downloadAllItems', { count: media.length })
                      : t('post.downloadOriginal')}
                  </span>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                className="h-8 gap-1.5 rounded-full bg-secondary/90 px-2.5 text-[12.5px] font-medium text-foreground hover:bg-border sm:px-3"
                aria-label={t('post.openOriginalOnX')}
                title={t('post.openOriginalOnX')}
                onClick={() => window.open(post.url, '_blank', 'noreferrer')}
              >
                <ExternalLink className="size-3.5" />
                <span className="hidden sm:inline">{t('post.originalPost')}</span>
              </Button>
              <span className="mx-0.5 hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void handleCopy()}
                aria-label={t('post.copyLink')}
                title={t('post.copyOriginalLink')}
              >
                {copied ? (
                  <Check className="size-4 text-[#16a34a] dark:text-[#4ade80]" />
                ) : (
                  <Link2 className="size-4" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                aria-label={t('common.close')}
                title={t('common.closeEsc')}
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>

          {/* Full-Width Artwork Stage */}
          <div
            className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-3 py-3 sm:px-20 sm:py-5"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onWheel={handleWheel}
          >
            <motion.div
              key={post.id}
              initial={{ opacity: 0, x: direction * 36 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-h-0 w-full flex-1 items-center justify-center"
            >
              {currentMedia ? (
                isVideoMedia(currentMedia) ? (
                  <VideoPlayer item={currentMedia} poster={post.poster_url} />
                ) : (
                  <ZoomableImage
                    key={currentMedia.url}
                    src={currentMedia.url}
                    ref={zoomRef}
                    onScaleChange={setZoomScale}
                  />
                )
              ) : (
                <div className="w-full max-w-xl rounded-2xl border border-border bg-[#f7f7f9] p-7 shadow-sm dark:bg-[#161618] sm:p-10">
                  <p className="prose-reading whitespace-pre-wrap break-words text-[16px] leading-[1.75] text-foreground sm:text-[18px]">
                    {post.text || t('post.textInspirationPlaceholder')}
                  </p>
                </div>
              )}
            </motion.div>

            {/* Bookshelf spine switcher underneath artwork */}
            {media.length > 1 ? (
              <MediaShelfStrip
                media={media}
                activeIndex={Math.min(mediaIndex, media.length - 1)}
                onSelect={setMediaIndex}
                posterUrl={post.poster_url}
                motion="subtle"
              />
            ) : null}

            {/* Symmetrical Circular Previous / Next */}
            <button
              type="button"
              onClick={prevPost}
              disabled={index <= 0}
              aria-label={t('post.prevWork')}
              title={t('post.prevWorkTitle')}
              className="absolute left-2.5 top-1/2 z-20 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-white/92 text-foreground shadow-sm backdrop-blur-md transition hover:bg-white disabled:pointer-events-none disabled:opacity-40 dark:bg-[#1c1c20]/90 dark:hover:bg-[#26262b] sm:left-5 sm:size-10"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={nextPost}
              disabled={index >= posts.length - 1}
              aria-label={t('post.nextWork')}
              title={t('post.nextWorkTitle')}
              className="absolute right-2.5 top-1/2 z-20 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-white/92 text-foreground shadow-sm backdrop-blur-md transition hover:bg-white disabled:pointer-events-none disabled:opacity-40 dark:bg-[#1c1c20]/90 dark:hover:bg-[#26262b] sm:right-5 sm:size-10"
            >
              <ChevronRight className="size-5" />
            </button>

            {/* On-demand Expanded Detail Sheet */}
            <AnimatePresence>
              {detailOpen ? (
                <>
                  <motion.div
                    key="public-detail-backdrop"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="absolute inset-0 z-30 bg-black/20 backdrop-blur-[1px] dark:bg-black/45"
                    onClick={() => setDetailOpen(false)}
                    aria-hidden="true"
                  />
                  <motion.div
                    key="public-detail-sheet"
                    role="region"
                    aria-label={t('post.workDetailContentAria')}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 12 }}
                    transition={{ duration: 0.16 }}
                    className="absolute inset-x-3 bottom-3 z-40 mx-auto max-h-[min(65%,32rem)] w-[min(calc(100%-1.5rem),40rem)] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card/96 p-5 shadow-[0_20px_56px_-16px_rgba(0,0,0,0.18)] backdrop-blur-xl dark:shadow-[0_24px_64px_-16px_rgba(0,0,0,0.75)] sm:bottom-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar className="size-9 shrink-0 ring-1 ring-black/[0.06] dark:ring-white/[0.1]">
                          <AvatarImage src={post.author_avatar ?? undefined} alt="" />
                          <AvatarFallback className="bg-secondary text-xs font-semibold">
                            {(post.author_name || handle || '?').slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {post.author_name || handle || t('common.unknownAuthor')}
                            </span>
                            {post.author_verified ? (
                              <BadgeCheck className="size-4 shrink-0 text-info" />
                            ) : null}
                          </div>
                          {handle ? (
                            <button
                              type="button"
                              onClick={() => {
                                onFilterAuthor(handle)
                                onClose()
                              }}
                              className="truncate text-xs text-muted-foreground transition-colors hover:text-foreground hover:underline"
                              title={t('post.viewAllByAuthor', { handle })}
                            >
                              @{handle} · {t('post.viewAllSuffix')}
                            </button>
                          ) : (
                            <span className="text-xs text-subtle">{t('post.archivedItem')}</span>
                          )}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('post.collapsePanel')}
                        title={t('post.collapseDetailTitle')}
                        onClick={() => setDetailOpen(false)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>

                    <div className="mt-4 space-y-4">
                      {post.text ? (
                        <p className="prose-reading select-text whitespace-pre-wrap break-words text-[14.5px] leading-[1.75] text-foreground">
                          {post.text}
                        </p>
                      ) : null}

                      <MediaPaletteStrip
                        media={currentMedia}
                        postReady={post.status === 'ready'}
                        variant="desktop"
                        onFilterColor={
                          onFilterColor
                            ? (hex) => {
                                setDetailOpen(false)
                                onFilterColor(hex)
                                onClose()
                              }
                            : undefined
                        }
                      />

                      {topicTags.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {topicTags.map((tagName) => {
                            const c = tagColor(tagName)
                            return (
                              <button
                                key={tagName}
                                type="button"
                                onClick={() => {
                                  onFilterTag(tagName)
                                  onClose()
                                }}
                                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-secondary px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-border"
                              >
                                {c ? (
                                  <span
                                    className="size-1.5 rounded-full"
                                    style={{ backgroundColor: c }}
                                  />
                                ) : null}
                                {formatTagName(tagName)}
                              </button>
                            )
                          })}
                        </div>
                      ) : null}

                      {renderMetadata('border-t border-border/70 pt-3')}
                    </div>
                  </motion.div>
                </>
              ) : null}
            </AnimatePresence>
          </div>

          {/* Minimal Bottom Museum Placard */}
          <footer
            aria-label={t('post.workInfoAria')}
            className="relative z-20 shrink-0 border-t border-border/80 bg-white/85 px-3.5 py-2.5 backdrop-blur-xl dark:bg-[#0d0d0f]/85 sm:px-6 sm:py-3"
          >
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-1.5 md:flex-row md:items-center md:justify-between md:gap-6">
              <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
                {handle ? (
                  <button
                    type="button"
                    onClick={() => {
                      onFilterAuthor(handle)
                      onClose()
                    }}
                    title={t('post.viewAllByAuthor', { handle })}
                    className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Avatar className="size-8 ring-1 ring-black/[0.06] dark:ring-white/[0.1]">
                      <AvatarImage src={post.author_avatar ?? undefined} alt="" />
                      <AvatarFallback className="bg-secondary text-[11px] font-semibold">
                        {(post.author_name || handle || '?').slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  </button>
                ) : (
                  <Avatar className="size-8 shrink-0 ring-1 ring-black/[0.06] dark:ring-white/[0.1]">
                    <AvatarImage src={post.author_avatar ?? undefined} alt="" />
                    <AvatarFallback className="bg-secondary text-[11px] font-semibold">
                      {(post.author_name || '?').slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="max-w-[12rem] truncate text-[13px] font-semibold text-foreground">
                      {post.author_name || handle || t('common.unknownAuthor')}
                    </span>
                    {post.author_verified ? (
                      <BadgeCheck className="-ml-1 size-3.5 shrink-0 text-info" />
                    ) : null}
                    {handle ? (
                      <button
                        type="button"
                        onClick={() => {
                          onFilterAuthor(handle)
                          onClose()
                        }}
                        className="truncate text-[12px] text-muted-foreground transition-colors hover:text-foreground hover:underline"
                        title={t('post.viewAllByAuthor', { handle })}
                      >
                        @{handle}
                      </button>
                    ) : (
                      <span className="text-[12px] text-subtle">{t('post.archivedItem')}</span>
                    )}
                    {topicTags.slice(0, 4).map((tagName) => {
                      const c = tagColor(tagName)
                      return (
                        <button
                          key={tagName}
                          type="button"
                          onClick={() => {
                            onFilterTag(tagName)
                            onClose()
                          }}
                          className="inline-flex h-5.5 items-center gap-1 rounded-full bg-secondary px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-border"
                        >
                          {c ? (
                            <span
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: c }}
                            />
                          ) : null}
                          {formatTagName(tagName)}
                        </button>
                      )
                    })}
                    {topicTags.length > 4 ? (
                      <button
                        type="button"
                        onClick={() => setDetailOpen(true)}
                        className="inline-flex h-5.5 items-center rounded-full bg-secondary px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-border hover:text-foreground"
                        title={t('post.viewAllTagsAndText')}
                      >
                        +{topicTags.length - 4}
                      </button>
                    ) : null}
                  </div>

                  {currentMedia && post.text ? (
                    <div className="flex items-baseline gap-2">
                      <p
                        ref={captionRef}
                        onClick={showCaptionExpand ? () => setDetailOpen((v) => !v) : undefined}
                        className={cn(
                          'line-clamp-2 min-w-0 flex-1 break-words text-pretty text-[13px] leading-[1.55] text-foreground/90 sm:text-[13.5px]',
                          showCaptionExpand && 'cursor-pointer hover:text-foreground',
                        )}
                      >
                        {post.text}
                      </p>
                      {showCaptionExpand ? (
                        <button
                          type="button"
                          onClick={() => setDetailOpen((v) => !v)}
                          className="shrink-0 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                          {detailOpen ? t('post.collapse') : t('post.expandText')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              {renderMetadata('shrink-0 pl-[2.625rem] md:justify-end md:pl-0')}
            </div>

            {currentMedia ? (
              <div className="mx-auto mt-2 w-full max-w-6xl pl-[2.625rem] md:pl-0">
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
              </div>
            ) : null}
          </footer>
            </>
          )}
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
