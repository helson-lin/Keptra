import { useEffect, useRef } from 'react'
import { FileText, Film, Image as ImageIcon, Layers, Play, Search, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import { ColorFilterPicker } from '@/components/board/ColorFilterPicker'
import { isVideoMedia } from '@/lib/format'
import { useI18n, type TranslationKey } from '@/lib/i18n'
import type { AspectKey, PlatformKey, Post, Tag } from '@/lib/types'
import { useScrollLock } from '@/lib/useScrollLock'
import { cn } from '@/lib/utils'

const KINDS: { value: string | null; labelKey: TranslationKey; icon: typeof Layers }[] = [
  { value: null, labelKey: 'public.allMedia', icon: Layers },
  { value: 'image', labelKey: 'kind.imageOnly', icon: ImageIcon },
  { value: 'video', labelKey: 'kind.videoOnly', icon: Film },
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

export function PublicSearchModal({
  open,
  onClose,
  value,
  onChange,
  kind,
  onKind,
  platform,
  onPlatform,
  aspect,
  onAspect,
  color,
  onPickColor,
  onClearColor,
  tags,
  onPickTag,
  recentPosts = [],
  matchCount,
  onOpenPost,
}: {
  open: boolean
  onClose: () => void
  value: string
  onChange: (q: string) => void
  kind: string | null
  onKind: (kind: string | null) => void
  platform?: PlatformKey | null
  onPlatform?: (platform: PlatformKey | null) => void
  aspect?: AspectKey | null
  onAspect?: (aspect: AspectKey | null) => void
  color?: string | null
  onPickColor?: (hex: string, threshold: number | null) => void
  onClearColor?: () => void
  tags: Tag[]
  onPickTag: (name: string) => void
  recentPosts?: Post[]
  matchCount?: number
  onOpenPost?: (post: Post) => void
}) {
  const { t, formatTagName } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)

  useScrollLock(open)

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="public-search-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/22 px-4 pt-[11svh] backdrop-blur-md dark:bg-black/55"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={t('public.searchAria')}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-[0_24px_64px_-16px_rgba(0,0,0,0.16)] dark:shadow-[0_24px_64px_-16px_rgba(0,0,0,0.65)]"
          >
            {/* Large Search Input */}
            <div className="flex items-center gap-3 border-b border-border px-4 sm:px-5">
              <Search className="size-4.5 shrink-0 text-subtle" />
              <input
                ref={inputRef}
                type="text"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    onClose()
                  }
                }}
                placeholder={t('public.searchModalPlaceholder')}
                aria-label={t('public.searchAria')}
                className="h-14 min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-subtle sm:text-[15px]"
              />
              {value ? (
                <button
                  type="button"
                  onClick={() => onChange('')}
                  aria-label={t('nav.clearSearch')}
                  className="flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </div>

            {/* Body */}
            <div className="max-h-[calc(85svh-120px)] space-y-5 overflow-y-auto p-4 sm:p-5">
              {/* Media Type */}
              <div>
                <p className="mb-2.5 text-[11.5px] font-medium text-subtle">
                  {t('public.mediaTypeHeading')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {KINDS.map((k) => {
                    const Icon = k.icon
                    const active = kind === k.value
                    return (
                      <button
                        key={k.labelKey}
                        type="button"
                        onClick={() => {
                          onKind(k.value)
                          onClose()
                        }}
                        className={cn(
                          'inline-flex h-8.5 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors',
                          active
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary text-muted-foreground hover:bg-border hover:text-foreground',
                        )}
                      >
                        <Icon className="size-3.5" />
                        {t(k.labelKey)}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Platform & Aspect Filters (toggle in-place without closing modal) */}
              {onPlatform || onAspect ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {onPlatform ? (
                    <div>
                      <p className="mb-2.5 text-[11.5px] font-medium text-subtle">
                        {t('filter.platformHeading')}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {PLATFORMS.map((p) => {
                          const active = platform === p.value
                          return (
                            <button
                              key={p.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onPlatform(active ? null : p.value)}
                              className={cn(
                                'inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium transition-colors',
                                active
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-secondary text-muted-foreground hover:bg-border hover:text-foreground',
                              )}
                            >
                              {t(p.labelKey)}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}

                  {onAspect ? (
                    <div>
                      <p className="mb-2.5 text-[11.5px] font-medium text-subtle">
                        {t('filter.aspectHeading')}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {ASPECTS.map((a) => {
                          const active = aspect === a.value
                          return (
                            <button
                              key={a.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onAspect(active ? null : a.value)}
                              className={cn(
                                'inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium transition-colors',
                                active
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-secondary text-muted-foreground hover:bg-border hover:text-foreground',
                              )}
                            >
                              {t(a.labelKey)}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Color Palette Filter */}
              {onPickColor ? (
                <div>
                  <p className="mb-2.5 text-[11.5px] font-medium text-subtle">
                    {t('filter.colorHeading')}
                  </p>
                  <ColorFilterPicker
                    value={color}
                    onSelect={(hex, threshold) => {
                      onPickColor(hex, threshold)
                      onClose()
                    }}
                    onClear={() => {
                      onClearColor?.()
                      onClose()
                    }}
                  />
                </div>
              ) : null}

              {/* Topics */}
              {tags.length > 0 ? (
                <div>
                  <p className="mb-2.5 text-[11.5px] font-medium text-subtle">
                    {t('public.topicsHeading')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((tagItem) => (
                      <button
                        key={tagItem.name}
                        type="button"
                        onClick={() => {
                          onPickTag(tagItem.name)
                          onClose()
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-secondary px-3 text-[12.5px] text-foreground transition-colors hover:bg-border"
                      >
                        <span
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: tagItem.color ?? 'var(--foreground)' }}
                        />
                        <span>{formatTagName(tagItem.name)}</span>
                        <span className="text-[11px] tabular-nums text-subtle">
                          {tagItem.count}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Recent Visuals Preview */}
              {recentPosts.length > 0 && onOpenPost ? (
                <div>
                  <p className="mb-2.5 text-[11.5px] font-medium text-subtle">
                    {t('public.recentHeading')}
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    {recentPosts.slice(0, 4).map((p) => {
                      const first = p.media?.[0]
                      const isVid = first && isVideoMedia(first)
                      const thumb = isVid ? p.poster_url : first?.url
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            onOpenPost(p)
                            onClose()
                          }}
                          title={p.text || p.author_handle || t('post.viewDetails')}
                          className="group/thumb relative aspect-[4/3] overflow-hidden rounded-xl bg-secondary transition-transform after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/[0.08] hover:scale-[1.02] dark:after:ring-white/[0.10]"
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt=""
                              className="size-full object-cover object-top transition-transform duration-300 group-hover/thumb:scale-105"
                            />
                          ) : (
                            <div className="flex size-full items-center justify-center text-subtle">
                              <FileText className="size-5" />
                            </div>
                          )}
                          {isVid ? (
                            <span className="absolute right-1.5 bottom-1.5 flex size-4.5 items-center justify-center rounded-full bg-white/92 text-[#111113] shadow-xs">
                              <Play className="ml-0.5 size-2.5 fill-current" />
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Footer Hints */}
            <div className="flex items-center justify-between border-t border-border bg-secondary/50 px-4 py-2.5 text-[11.5px] text-subtle sm:px-5">
              <span>
                {value.trim() && matchCount !== undefined
                  ? t('public.matchedCount', { count: matchCount })
                  : t('public.searchHint')}
              </span>
              <span>{t('public.keyboardHint')}</span>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
