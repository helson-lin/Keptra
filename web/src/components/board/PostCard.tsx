import { memo, useCallback, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  MapPin,
  Maximize2,
  MoreHorizontal,
  Play,
  RotateCcw,
  StickyNote,
  Trash2,
} from 'lucide-react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { triggerDownload, triggerPublicDownload } from '@/lib/api'
import { KEPTRA_POST_DRAG_MIME } from '@/lib/runtime'
import {
  formatDateTime,
  formatDuration,
  formatSize,
  formatSmartDate,
  humanizeError,
  isVideoMedia,
} from '@/lib/format'
import { useI18n, type TranslationKey } from '@/lib/i18n'
import type { MediaItem, Post } from '@/lib/types'
import { cn } from '@/lib/utils'

interface PostCardProps {
  post: Post
  onOpen: (post: Post, originRect?: DOMRect | null) => void
  onDelete?: (post: Post) => void
  onRestore?: (post: Post) => void
  isTrash?: boolean
  tagColor: (name: string) => string | undefined
  className?: string
  readOnly?: boolean
  variant?: 'grid' | 'list'
}

/** Strip trailing X media t.co shortlinks so card captions stay clean. */
function cleanPreviewText(text?: string | null): string {
  if (!text) return ''
  return text
    .replace(/(?:\s*https?:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/g, '')
    .trim()
}

function getKindKey(kind?: string | null): TranslationKey {
  if (kind === 'video') return 'kind.video'
  if (kind === 'image') return 'kind.image'
  if (kind === 'mixed') return 'kind.mixed'
  if (kind === 'gif') return 'kind.gif'
  return 'kind.text'
}

/** Minimal frosted liquid-glass play affordance for video posters. */
function PlayOverlay({ duration }: { duration?: number | null }) {
  return (
    <div
      data-video-play-overlay="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-black/38 text-white shadow-[0_6px_18px_rgba(0,0,0,0.24)] ring-1 ring-white/28 backdrop-blur-md transition-[transform,opacity] duration-200 ease-out group-hover:scale-95">
        <Play className="ml-0.5 size-3.5 fill-current" />
      </span>
      {duration ? (
        <span className="absolute right-2.5 bottom-2.5 rounded-full bg-black/58 px-1.5 py-0.5 font-mono text-[9.5px] font-medium tabular-nums text-white/95 backdrop-blur-sm transition-opacity duration-150 sm:group-hover:opacity-0">
          {formatDuration(duration)}
        </span>
      ) : null}
    </div>
  )
}

/** Subtle top-right annotation count pill (shown only when > 0). */
function AnnotationBadge({ count }: { count: number }) {
  const { t } = useI18n()
  if (count <= 0) return null
  return (
    <span
      title={t('post.annotationsCount', { count })}
      aria-label={t('post.annotationsCount', { count })}
      className="pointer-events-none absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10.5px] font-semibold leading-none tabular-nums text-[#161618] shadow-[0_2px_10px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.07] backdrop-blur-md dark:bg-[#141418]/88 dark:text-[#f5f5f7] dark:ring-white/[0.15]"
    >
      <MapPin className="size-2.5 shrink-0" strokeWidth={2.3} />
      <span>{count}</span>
    </span>
  )
}

/** Video media preview: muted loop on hover. */
function CardVideo({
  post,
  video,
  onOpen,
  compact = false,
  altText,
}: {
  post: Post
  video: MediaItem
  onOpen: (p: Post, originRect?: DOMRect | null) => void
  compact?: boolean
  altText: string
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLVideoElement>(null)
  const [active, setActive] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [naturalRatio, setNaturalRatio] = useState<number | null>(null)
  const aspectRatio =
    naturalRatio ??
    (video.width && video.height
      ? video.width / video.height
      : post.width && post.height
        ? post.width / post.height
        : 16 / 9)

  const play = useCallback(() => {
    setActive(true)
    const v = ref.current
    if (v) {
      v.muted = true
      v.play().catch(() => {})
    }
    setPlaying(true)
  }, [])

  const stop = useCallback(() => {
    const v = ref.current
    if (v) {
      v.pause()
      try {
        v.currentTime = 0
      } catch {
        /* ignore */
      }
    }
    setPlaying(false)
    setActive(false)
  }, [])

  const shouldMountVideo = active || !post.poster_url

  return (
    <button
      type="button"
      onClick={(e) => onOpen(post, e.currentTarget.getBoundingClientRect())}
      onMouseEnter={play}
      onMouseLeave={stop}
      onFocus={play}
      onBlur={stop}
      className="relative block max-h-[420px] w-full overflow-hidden bg-secondary"
      style={{ aspectRatio: compact ? 1 : aspectRatio }}
      aria-label={t('post.playVideo', { alt: altText })}
    >
      {post.poster_url ? (
        <img
          src={post.poster_url}
          alt={altText}
          loading="lazy"
          className="size-full object-cover dark:brightness-[0.96] dark:transition-[filter] dark:duration-200 dark:group-hover:brightness-100"
        />
      ) : null}
      {shouldMountVideo ? (
        <video
          ref={ref}
          src={video.url}
          muted
          loop
          playsInline
          autoPlay={active}
          preload={active ? 'auto' : 'metadata'}
          onLoadedMetadata={(event) => {
            const element = event.currentTarget
            if (element.videoWidth && element.videoHeight) {
              setNaturalRatio(element.videoWidth / element.videoHeight)
            }
          }}
          className={cn(
            'absolute inset-0 size-full object-cover transition-opacity duration-150',
            playing || !post.poster_url ? 'opacity-100' : 'opacity-0',
          )}
        />
      ) : null}
      {!playing ? <PlayOverlay duration={post.duration ?? video.duration} /> : null}
    </button>
  )
}

function CardActionsMenu({
  post,
  onOpen,
  onDelete,
  onRestore,
  isTrash,
  readOnly,
  triggerClassName,
}: {
  post: Post
  onOpen: (p: Post) => void
  onDelete?: (p: Post) => void
  onRestore?: (p: Post) => void
  isTrash?: boolean
  readOnly?: boolean
  triggerClassName?: string
}) {
  const { t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label={t('common.moreActions')}
          className={triggerClassName}
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="agndex-dashboard w-40">
        <DropdownMenuItem onClick={() => onOpen(post)}>
          <StickyNote className="size-4" />
          {t('post.viewDetails')}
        </DropdownMenuItem>
        {!isTrash ? (
          <>
            <DropdownMenuItem
              onClick={() =>
                readOnly ? triggerPublicDownload(post.id) : triggerDownload(post.id)
              }
            >
              <Download className="size-4" />
              {t('post.downloadMedia')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => window.open(post.url, '_blank', 'noreferrer')}>
              <ExternalLink className="size-4" />
              {t('post.openOnX')}
            </DropdownMenuItem>
          </>
        ) : null}
        {!readOnly && isTrash && onRestore ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onRestore(post)}>
              <RotateCcw className="size-4" />
              {t('trash.restore')}
            </DropdownMenuItem>
          </>
        ) : null}
        {!readOnly && onDelete ? (
          <>
            {!isTrash ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(post)}>
              <Trash2 className="size-4" />
              {isTrash ? t('trash.deletePermanently') : t('common.delete')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Minimal borderless visual card surface for Grid mode. */
function PostMedia({
  post,
  onOpen,
  readOnly,
  onDelete,
  onRestore,
  isTrash,
  altText,
  authorLabel,
  firstTagLabel,
  annotationCount,
}: {
  post: Post
  onOpen: (p: Post, originRect?: DOMRect | null) => void
  readOnly?: boolean
  onDelete?: (p: Post) => void
  onRestore?: (p: Post) => void
  isTrash?: boolean
  altText: string
  authorLabel: string
  firstTagLabel?: string
  annotationCount: number
}) {
  const { t } = useI18n()
  const media = useMemo(
    () =>
      [...(post.media ?? [])]
        .filter((m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'gif')
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [post.media],
  )
  const [selected, setSelected] = useState(0)
  const [isTall, setIsTall] = useState(false)
  const index = Math.min(selected, Math.max(0, media.length - 1))
  const item = media[index]
  const multiple = media.length > 1
  if (!item) return null

  const isVideo = isVideoMedia(item)

  return (
    <div
      className={cn(
        'relative w-full overflow-hidden bg-secondary after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/[0.06] dark:after:ring-white/[0.1]',
        isTrash ? 'rounded-t-[14px]' : 'rounded-[14px]',
      )}
    >
      {isVideo ? (
        <CardVideo
          key={item.url}
          post={post}
          video={item}
          onOpen={onOpen}
          compact={multiple}
          altText={altText}
        />
      ) : (
        <button
          type="button"
          onClick={(e) => onOpen(post, e.currentTarget.getBoundingClientRect())}
          className={cn(
            'block w-full overflow-hidden bg-secondary',
            multiple ? 'aspect-square' : 'max-h-[420px]',
          )}
          aria-label={t('post.viewImage', { alt: altText })}
        >
          <img
            src={item.url}
            alt={altText}
            loading="lazy"
            onLoad={(e) => {
              const img = e.currentTarget
              if (!multiple && img.naturalWidth > 0) {
                setIsTall(img.naturalHeight / img.naturalWidth > 1.55)
              }
            }}
            className={cn(
              'block dark:brightness-[0.96] dark:transition-[filter] dark:duration-200 dark:group-hover:brightness-100',
              multiple
                ? 'size-full object-cover object-top'
                : isTall
                  ? 'h-full max-h-[420px] w-full object-cover object-top'
                  : 'h-auto w-full',
            )}
          />
        </button>
      )}

      {/* Subtle hover bottom scrim */}
      {!isTrash ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-black/62 via-black/18 to-transparent opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100" />
      ) : null}

      {/* Minimal resting multi-image dots (quiet at rest; fades out when hover counter shows) */}
      {multiple ? (
        <span
          aria-hidden="true"
          data-card-multi-dots="true"
          className="pointer-events-none absolute bottom-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/32 px-1.5 py-1 backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-0 group-focus-within:opacity-0"
        >
          {Array.from({ length: Math.min(media.length, 4) }, (_, dotIdx) => (
            <span
              key={dotIdx}
              className={cn(
                'size-1 rounded-full transition-colors',
                dotIdx === Math.min(index, 3) ? 'bg-white' : 'bg-white/45',
              )}
            />
          ))}
        </span>
      ) : null}

      {/* Top-left multi-media counter badge (revealed only on hover/focus) */}
      {multiple ? (
        <span
          data-card-multi-counter="true"
          className="pointer-events-none absolute top-2.5 left-2.5 z-20 rounded-full bg-black/62 px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-white opacity-0 backdrop-blur-md transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          {index + 1} / {media.length}
        </span>
      ) : null}

      {/* Top-right annotation count badge (when > 0) */}
      <AnnotationBadge count={annotationCount} />

      {/* Tall image indicator (hidden on hover when bottom-right actions show) */}
      {isTall && !multiple && !isTrash ? (
        <span className="pointer-events-none absolute right-2.5 bottom-2.5 z-10 rounded-full bg-black/68 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm transition-opacity duration-150 sm:group-hover:opacity-0">
          {t('kind.tallImage')}
        </span>
      ) : null}

      {/* Hover-only carousel arrows */}
      {multiple ? (
        <>
          <button
            type="button"
            aria-label={t('post.prevImage')}
            onClick={(e) => {
              e.stopPropagation()
              setSelected((index - 1 + media.length) % media.length)
            }}
            className="absolute top-1/2 left-2 z-20 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#111113] opacity-0 shadow-sm ring-1 ring-black/[0.06] transition-opacity duration-150 hover:bg-white group-hover:opacity-100 dark:bg-[#1c1c20]/90 dark:text-[#f5f5f7] dark:ring-white/[0.14] sm:flex"
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('post.nextImage')}
            onClick={(e) => {
              e.stopPropagation()
              setSelected((index + 1) % media.length)
            }}
            className="absolute top-1/2 right-2 z-20 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#111113] opacity-0 shadow-sm ring-1 ring-black/[0.06] transition-opacity duration-150 hover:bg-white group-hover:opacity-100 dark:bg-[#1c1c20]/90 dark:text-[#f5f5f7] dark:ring-white/[0.14] sm:flex"
          >
            <ChevronRight className="size-3.5" />
          </button>
        </>
      ) : null}

      {/* Bottom hover overlay: author/source pill + quick actions (desktop hover) */}
      {!isTrash ? (
        <>
          <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 z-20 hidden items-center justify-between gap-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 sm:flex">
            <button
              type="button"
              onClick={() => onOpen(post)}
              className="pointer-events-auto inline-flex max-w-[65%] items-center gap-1 truncate rounded-full bg-black/62 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-black/78"
            >
              <span className="truncate">{authorLabel}</span>
              {firstTagLabel ? (
                <>
                  <span className="opacity-60">·</span>
                  <span className="shrink-0 opacity-85">{firstTagLabel}</span>
                </>
              ) : null}
            </button>

            <div className="pointer-events-auto flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  window.open(post.url, '_blank', 'noreferrer')
                }}
                aria-label={t('post.openOnX')}
                title={t('post.openOnX')}
                className="flex size-7 items-center justify-center rounded-full bg-white/90 text-[#111113] shadow-xs ring-1 ring-black/[0.06] transition-colors hover:bg-white dark:bg-[#1c1c20]/90 dark:text-[#f5f5f7] dark:ring-white/[0.14]"
              >
                <ArrowUpRight className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  if (readOnly) triggerPublicDownload(post.id)
                  else triggerDownload(post.id)
                }}
                aria-label={t('post.downloadMedia')}
                title={t('post.downloadMedia')}
                className="flex size-7 items-center justify-center rounded-full bg-white/90 text-[#111113] shadow-xs ring-1 ring-black/[0.06] transition-colors hover:bg-white dark:bg-[#1c1c20]/90 dark:text-[#f5f5f7] dark:ring-white/[0.14]"
              >
                <Download className="size-3.5" />
              </button>
              {!readOnly && onDelete ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDelete(post)
                  }}
                  aria-label={t('common.delete')}
                  title={t('common.delete')}
                  className="flex size-7 items-center justify-center rounded-full bg-white/90 text-[#111113] shadow-xs ring-1 ring-black/[0.06] transition-colors hover:bg-destructive hover:text-destructive-foreground dark:bg-[#1c1c20]/90 dark:text-[#f5f5f7] dark:ring-white/[0.14] dark:hover:bg-destructive dark:hover:text-destructive-foreground"
                >
                  <Trash2 className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Touch-friendly subtle action trigger on mobile (< sm) */}
          <div className="absolute right-2 bottom-2 z-20 sm:hidden">
            <CardActionsMenu
              post={post}
              onOpen={onOpen}
              onDelete={onDelete}
              onRestore={onRestore}
              isTrash={isTrash}
              readOnly={readOnly}
              triggerClassName="flex size-7 items-center justify-center rounded-full bg-black/58 text-white backdrop-blur-md ring-1 ring-white/15"
            />
          </div>
        </>
      ) : null}
    </div>
  )
}

function TrashActionFooter({
  post,
  authorLabel,
  onRestore,
  onDelete,
}: {
  post: Post
  authorLabel: string
  onRestore?: (post: Post) => void
  onDelete?: (post: Post) => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-1.5 rounded-b-[14px] border-x border-b border-border bg-card p-2">
      <div className="truncate px-0.5 text-[11px] font-medium text-muted-foreground">
        {authorLabel}
      </div>
      <div className="flex items-center gap-1.5">
        {onRestore ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onRestore(post)
            }}
            className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-[7px] bg-secondary px-2 text-[11.5px] font-medium text-foreground transition-colors hover:bg-border/80"
          >
            <RotateCcw className="size-3 shrink-0" />
            <span className="truncate">{t('trash.restore')}</span>
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onDelete(post)
            }}
            aria-label={t('trash.deletePermanently')}
            title={t('trash.deletePermanently')}
            className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-[7px] bg-destructive/10 px-2 text-[11.5px] font-medium text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground"
          >
            <Trash2 className="size-3 shrink-0" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

export const PostCard = memo(function PostCard({
  post,
  onOpen,
  onDelete,
  onRestore,
  isTrash = false,
  tagColor,
  className,
  readOnly,
  variant = 'grid',
}: PostCardProps) {
  const { locale, t, formatTagName } = useI18n()
  const failed = post.status === 'failed'
  const mediaList = useMemo(
    () =>
      [...(post.media ?? [])]
        .filter((m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'gif')
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [post.media],
  )
  const hasMedia = mediaList.length > 0
  const firstMedia = mediaList[0]
  const annotationCount = post.annotation_count ?? 0

  const cleanedText = useMemo(() => cleanPreviewText(post.text), [post.text])
  const handle = post.author_handle?.replace(/^@/, '')
  const authorLabel = handle ? `@${handle}` : post.author_name || t('common.unknownAuthor')
  const firstTag = post.tags[0]
  const firstTagLabel = firstTag ? formatTagName(firstTag) : undefined
  const extraTags = post.tags.length > 1 ? post.tags.length - 1 : 0
  const tagDot = firstTag ? tagColor(firstTag) : undefined
  const kindLabel = t(getKindKey(post.media_kind))
  const sizeNum = post.total_size ?? post.size_bytes
  const sizeText = sizeNum && sizeNum > 0 ? formatSize(sizeNum) : ''
  const dateLabel = formatSmartDate(post.created_at)
  const dateTitle = formatDateTime(post.created_at)
  const errInfo = useMemo(
    () => (failed ? humanizeError(post.error, locale) : null),
    [failed, post.error, locale],
  )
  const altText = cleanedText
    ? cleanedText.slice(0, 60)
    : t('post.authorKind', { author: authorLabel, kind: kindLabel })

  // ---------------------------------------------------------------------------
  // Horizontal List Variant
  // ---------------------------------------------------------------------------
  if (variant === 'list') {
    const firstIsVideo = isVideoMedia(firstMedia)
    const thumbSrc = firstIsVideo
      ? post.poster_url || null
      : firstMedia?.url || null

    return (
      <article
        className={cn(
          'group flex items-center gap-3 rounded-[14px] border border-border bg-card p-3 transition-colors hover:border-border-strong sm:gap-4 sm:px-4',
          className,
        )}
      >
        <button
          type="button"
          onClick={() => onOpen(post)}
          className="relative h-[74px] w-[92px] shrink-0 overflow-hidden rounded-[10px] bg-secondary after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/[0.08] dark:after:ring-white/[0.12] sm:h-[84px] sm:w-[104px]"
          aria-label={t('post.viewDetails')}
        >
          {thumbSrc ? (
            <img
              src={thumbSrc}
              alt={altText}
              loading="lazy"
              className="size-full object-cover"
            />
          ) : firstIsVideo && firstMedia ? (
            <>
              <video
                src={firstMedia.url}
                muted
                playsInline
                preload="metadata"
                className="size-full object-cover"
              />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                <span className="flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
                  <Play className="ml-0.5 size-3 fill-current" />
                </span>
              </span>
            </>
          ) : failed ? (
            <div className="flex size-full items-center justify-center bg-[#fdecec] text-[#a91d22] dark:bg-[#3b1c1c] dark:text-[#ff948e]">
              <AlertTriangle className="size-5" />
            </div>
          ) : (
            <div className="flex size-full items-center justify-center bg-[#f7f7f9] text-xs font-medium text-subtle dark:bg-[#161618]">
              {t('kind.text')}
            </div>
          )}
          {post.duration ? (
            <span className="absolute right-1.5 bottom-1.5 rounded-full bg-black/70 px-1.5 py-0.5 font-mono text-[9.5px] text-white">
              {formatDuration(post.duration)}
            </span>
          ) : mediaList.length > 1 ? (
            <span className="absolute right-1.5 bottom-1.5 rounded-full bg-black/70 px-1.5 py-0.5 font-mono text-[9.5px] text-white">
              {t('kind.imagesCountBadge', { n: mediaList.length })}
            </span>
          ) : null}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground">
            {firstTagLabel ? (
              <span className="inline-flex shrink-0 items-center gap-1">
                <span
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: tagDot ?? 'var(--brand)' }}
                />
                <span>{firstTagLabel}</span>
                {extraTags > 0 ? <span className="opacity-65">+{extraTags}</span> : null}
              </span>
            ) : null}
            {firstTagLabel ? <span className="opacity-40">·</span> : null}
            <span className="truncate">{authorLabel}</span>
            {dateLabel ? (
              <>
                <span className="opacity-40">·</span>
                <span
                  className="shrink-0 font-mono text-[11px] tabular-nums"
                  title={dateTitle}
                >
                  {dateLabel}
                </span>
              </>
            ) : null}
            {annotationCount > 0 ? (
              <>
                <span className="opacity-40">·</span>
                <span className="inline-flex items-center gap-0.5 font-mono text-[11px] tabular-nums text-foreground">
                  <MapPin className="size-3" />
                  {annotationCount}
                </span>
              </>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => onOpen(post)}
            className="mt-1 block w-full truncate text-left text-[14px] font-medium text-foreground hover:underline"
          >
            {cleanedText ||
              (failed
                ? t('post.failedLink')
                : t('post.authorArchive', { author: authorLabel, kind: kindLabel }))}
          </button>

          {post.note ? (
            <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
              {post.note}
            </p>
          ) : errInfo ? (
            <p
              className="mt-0.5 truncate text-[12px] text-[#a91d22] dark:text-[#ff948e]"
              title={errInfo.detail}
            >
              {errInfo.summary}
            </p>
          ) : (
            <p className="mt-0.5 font-mono text-[11px] text-subtle sm:hidden">
              {sizeText ? `${kindLabel} · ${sizeText}` : kindLabel}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isTrash && !failed ? (
            <button
              type="button"
              onClick={() =>
                readOnly ? triggerPublicDownload(post.id) : triggerDownload(post.id)
              }
              className="hidden h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground transition-colors hover:border-border-strong hover:bg-secondary sm:inline-flex"
            >
              <Download className="size-3.5" />
              <span>{t('common.download')}</span>
            </button>
          ) : null}
          {isTrash && onRestore ? (
            <button
              type="button"
              onClick={() => onRestore(post)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground transition-colors hover:border-border-strong hover:bg-secondary"
            >
              <RotateCcw className="size-3.5" />
              <span>{t('trash.restore')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpen(post)}
              className="hidden h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground transition-colors hover:border-border-strong hover:bg-secondary sm:inline-flex"
            >
              <Maximize2 className="size-3" />
              <span>{t('post.detailsShort')}</span>
            </button>
          )}
          {!readOnly && onDelete ? (
            <button
              type="button"
              onClick={() => onDelete(post)}
              aria-label={isTrash ? t('trash.deletePermanently') : t('common.delete')}
              className="flex size-8 items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-colors hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </button>
          ) : null}
        </div>
      </article>
    )
  }

  // ---------------------------------------------------------------------------
  // Spatial Minimal Borderless Grid Card (rounded-[14px])
  // ---------------------------------------------------------------------------
  const isBareFailed = failed && !hasMedia && !cleanedText
  const canDragToSidebar = !readOnly && !isTrash

  return (
    <article
      data-post-id={post.id}
      draggable={canDragToSidebar}
      onDragStart={
        canDragToSidebar
          ? (e) => {
              e.dataTransfer.setData(KEPTRA_POST_DRAG_MIME, post.id)
              e.dataTransfer.effectAllowed = 'copyMove'
            }
          : undefined
      }
      className={cn(
        'group spatial-card flex w-full flex-col self-start rounded-[14px] hover:-translate-y-0.5',
        className,
      )}
    >
      {hasMedia ? (
        <PostMedia
          post={post}
          onOpen={onOpen}
          readOnly={readOnly}
          onDelete={onDelete}
          onRestore={onRestore}
          isTrash={isTrash}
          altText={altText}
          authorLabel={authorLabel}
          firstTagLabel={firstTagLabel}
          annotationCount={annotationCount}
        />
      ) : isBareFailed ? (
        <div className="relative w-full">
          <AnnotationBadge count={annotationCount} />
          <button
            type="button"
            onClick={() => onOpen(post)}
            title={errInfo?.detail}
            className={cn(
              'relative flex min-h-[164px] w-full flex-col justify-between border border-[#f4c7c9] bg-[#fdecec]/65 p-4 text-left transition-colors duration-150 hover:border-[#e6a4a7] dark:border-[#5c2b2b] dark:bg-[#2a1717]',
              isTrash ? 'rounded-t-[14px] border-b-0' : 'rounded-[14px]',
            )}
          >
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fdecec] px-2 py-0.5 text-[11px] font-medium text-[#a91d22] dark:bg-[#3b1c1c] dark:text-[#ff948e]">
                <AlertTriangle className="size-3 shrink-0" />
                {t('post.downloadFailedBadge')}
              </span>
              <p className="mt-3 line-clamp-3 text-[13px] font-medium leading-relaxed text-[#7f1d1d] dark:text-[#fca5a5]">
                {errInfo?.summary || t('post.cannotParseLink')}
              </p>
            </div>
            <span className="mt-4 font-mono text-[10.5px] tracking-[0.04em] text-[#a91d22]/80 dark:text-[#ff948e]/80">
              {dateLabel ? `FAILED · ${dateLabel}` : t('post.clickToRetry')}
            </span>
          </button>
          {!isTrash && !readOnly && onDelete ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onDelete(post)
              }}
              aria-label={t('common.delete')}
              className="absolute right-2.5 bottom-2.5 z-20 flex size-7 items-center justify-center rounded-full bg-card/90 text-muted-foreground opacity-100 shadow-xs ring-1 ring-border transition-opacity hover:bg-destructive hover:text-destructive-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
            >
              <Trash2 className="size-3.5" />
            </button>
          ) : null}
        </div>
      ) : (
        /* Minimal Pure-Text Card */
        <div className="relative w-full">
          <AnnotationBadge count={annotationCount} />
          <button
            type="button"
            onClick={() => onOpen(post)}
            className={cn(
              'relative flex min-h-[172px] w-full flex-col justify-between border border-border/80 bg-card p-4 text-left transition-colors duration-150 hover:border-border-strong dark:bg-[#151518]',
              isTrash ? 'rounded-t-[14px] border-b-0' : 'rounded-[14px]',
            )}
          >
            <p className="line-clamp-6 break-words whitespace-pre-wrap text-pretty text-[13.5px] leading-[1.62] text-foreground sm:text-[14px]">
              {cleanedText || t('post.textPostPlaceholder')}
            </p>
            <div className="mt-4 flex items-center justify-between gap-2 text-[11px] text-subtle">
              <span className="truncate font-medium">{authorLabel}</span>
              <span className="shrink-0 font-mono tabular-nums" title={dateTitle || undefined}>
                {dateLabel}
              </span>
            </div>
          </button>
          {!isTrash && !readOnly && onDelete ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onDelete(post)
              }}
              aria-label={t('common.delete')}
              className="absolute right-2.5 bottom-2.5 z-20 flex size-7 items-center justify-center rounded-full bg-secondary/95 text-muted-foreground opacity-100 shadow-xs ring-1 ring-border transition-opacity hover:bg-destructive hover:text-destructive-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
            >
              <Trash2 className="size-3.5" />
            </button>
          ) : null}
        </div>
      )}

      {/* Trash Action Bar (Restore / Delete Permanently) */}
      {isTrash && !readOnly ? (
        <TrashActionFooter
          post={post}
          authorLabel={authorLabel}
          onRestore={onRestore}
          onDelete={onDelete}
        />
      ) : null}
    </article>
  )
})
