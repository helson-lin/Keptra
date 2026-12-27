import { useEffect, useState } from 'react'
import {
  BadgeCheck,
  Download,
  ExternalLink,
  Heart,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import type { MediaItem, Post } from '@/lib/types'
import {
  formatCount,
  formatDate,
  formatDuration,
  formatSize,
  hexToRgba,
  tagInk,
} from '@/lib/format'
import { cn } from '@/lib/utils'
import { triggerDownload } from '@/lib/api'
import { useI18n } from '@/lib/i18n'

function Media({ item }: { item: MediaItem }) {
  const ratio =
    item.width && item.height ? `${item.width} / ${item.height}` : undefined

  if (String(item.kind) === 'video') {
    return (
      <video
        src={item.url}
        controls
        playsInline
        preload="metadata"
        className="w-full rounded-lg border border-border bg-black"
        style={{ aspectRatio: ratio }}
      />
    )
  }
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noreferrer"
      className="block overflow-hidden rounded-lg border border-border"
    >
      <img
        src={item.url}
        alt=""
        loading="lazy"
        className="w-full object-cover transition-transform hover:scale-[1.02]"
        style={{ aspectRatio: ratio }}
      />
    </a>
  )
}

export function PostDetailSheet({
  post,
  open,
  onOpenChange,
  onDelete,
  onRetag,
  onSaveNote,
  tagColor,
  busy,
}: {
  post: Post | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onDelete: (post: Post) => void
  onRetag: (post: Post) => void
  onSaveNote: (post: Post, note: string) => void
  tagColor: (name: string) => string | undefined
  busy: boolean
}) {
  const { t, formatTagName } = useI18n()
  const [note, setNote] = useState('')

  useEffect(() => {
    setNote(post?.note ?? '')
  }, [post?.id, post?.note])

  const media = post
    ? post.media?.length
      ? [...post.media].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      : [...(post.videos ?? []), ...(post.images ?? [])]
    : []

  const dirty = post ? note !== (post.note ?? '') : false

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl"
      >
        {post ? (
          <>
            <SheetHeader className="border-b border-border/60 p-4">
              <SheetTitle className="text-base">{t('post.detailTitle')}</SheetTitle>
              <SheetDescription className="sr-only">
                {t('post.detailDesc')}
              </SheetDescription>
              <div className="mt-3 flex items-start gap-3">
                <Avatar className="size-10">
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
                    {post.author_handle ? `@${post.author_handle.replace(/^@/, '')}` : '—'}
                    {post.created_at ? ` · ${formatDate(post.created_at)}` : ''}
                  </div>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 shrink-0"
                  onClick={() => window.open(post.url, '_blank')}
                  aria-label={t('post.openOriginal')}
                >
                  <ExternalLink />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 shrink-0"
                  onClick={() => triggerDownload(post.id)}
                  aria-label={t('post.downloadMedia')}
                  title={t('post.downloadMedia')}
                >
                  <Download />
                </Button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {post.tags?.length ? (
                  post.tags.map((tagName) => {
                    const c = tagColor(tagName)
                    return (
                      <Badge
                        key={tagName}
                        variant="outline"
                        className={c ? 'tag-ink' : undefined}
                        style={
                          c
                            ? { ...tagInk(c), borderColor: hexToRgba(c, 0.5) }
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
                <Badge variant="secondary">
                  {post.media_kind === 'video'
                    ? t('kind.video')
                    : post.media_kind === 'image'
                      ? t('kind.image')
                      : t('kind.text')}
                </Badge>
                {post.status !== 'ready' ? (
                  <Badge
                    variant={post.status === 'failed' ? 'destructive' : 'secondary'}
                  >
                    {post.status === 'failed' ? t('post.statusFailed') : t('post.statusProcessing')}
                  </Badge>
                ) : null}
              </div>
            </SheetHeader>

            <div className="flex-1 space-y-4 p-4">
              {post.text ? (
                <p className="prose-reading whitespace-pre-wrap break-words text-[15px] leading-[1.7]">
                  {post.text}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Heart className="size-3.5" />
                  {formatCount(post.favorite_count ?? 0)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MessageCircle className="size-3.5" />
                  {formatCount(post.reply_count ?? 0)}
                </span>
                {post.duration ? (
                  <span>{formatDuration(post.duration)}</span>
                ) : null}
                {post.total_size || post.size_bytes ? (
                  <span>{formatSize(post.total_size ?? post.size_bytes ?? 0)}</span>
                ) : null}
                {post.added_at ? (
                  <span>{t('post.addedOn', { date: formatDate(post.added_at) })}</span>
                ) : null}
              </div>

              {post.error ? (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  {post.error}
                </div>
              ) : null}

              <Separator />

              <div className="space-y-3">
                <div className="text-xs font-medium text-muted-foreground">
                  {t('post.mediaLabel')} {media.length ? `· ${media.length}` : ''}
                </div>
                {media.length ? (
                  <div className="grid gap-3">
                    {media.map((m, i) => (
                      <Media key={m.id ?? `${m.url}-${i}`} item={m} />
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('post.noMedia')}</p>
                )}
              </div>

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
                />
              </div>
            </div>

            <SheetFooter className="sticky bottom-0 gap-2 border-t border-border/60 bg-background/95 p-4 backdrop-blur sm:flex-row">
              <Button
                variant="outline"
                className="gap-1.5"
                onClick={() => onRetag(post)}
                disabled={busy}
              >
                <Sparkles />
                {t('post.retag')}
              </Button>
              <Button
                className="gap-1.5"
                onClick={() => onSaveNote(post, note)}
                disabled={!dirty || busy}
              >
                <RefreshCw />
                {t('post.saveNote')}
              </Button>
              <Button
                variant="destructive"
                className={cn('gap-1.5 sm:ml-auto')}
                onClick={() => onDelete(post)}
                disabled={busy}
              >
                <Trash2 />
                {t('common.delete')}
              </Button>
            </SheetFooter>
          </>
        ) : (
          <SheetHeader className="p-4">
            <SheetTitle>{t('post.detailTitle')}</SheetTitle>
            <SheetDescription>{t('post.noPostSelected')}</SheetDescription>
          </SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  )
}
