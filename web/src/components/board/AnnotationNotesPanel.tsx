import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  Heart,
  Loader2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { MediaPaletteStrip } from '@/components/board/MediaPaletteStrip'
import { PostTagEditor } from '@/components/board/PostTagEditor'
import {
  buildShareWithAiMarkdown,
  DEFAULT_ANNOTATION_COLOR,
  formatAnnotationRegion,
  getAnnotationStrings,
  type AnnotationShape,
  type MediaAnnotation,
} from '@/lib/annotations'
import { triggerDownload, triggerPublicDownload } from '@/lib/api'
import { copyClipboardText } from '@/lib/clipboard'
import {
  formatCount,
  formatDate,
  formatDuration,
  formatSize,
  hexToRgba,
  humanizeError,
  tagInk,
} from '@/lib/format'
import { useI18n } from '@/lib/i18n'
import type { MediaItem, Post, Tag } from '@/lib/types'
import { cn } from '@/lib/utils'

export function WaveShapeIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('size-3.5', className)}
      aria-hidden="true"
    >
      <path d="M2 12c2.5-4.5 5.5-4.5 8 0s5.5 4.5 8 0c1.4-2.5 2.8-3.4 4-3" />
    </svg>
  )
}

function ShapeBadgeIcon({ shape, className }: { shape: AnnotationShape; className?: string }) {
  if (shape === 'rect') return <Square className={cn('size-3.5', className)} strokeWidth={2} />
  if (shape === 'wave') return <WaveShapeIcon className={className} />
  return <MapPin className={cn('size-3.5', className)} strokeWidth={2} />
}

function AnnotationRow({
  annotation,
  mediaCount,
  active,
  editing,
  readOnly,
  saving,
  onRegisterRow,
  onHover,
  onSelect,
  onStartEdit,
  onCancelEdit,
  onSave,
  onDelete,
}: {
  annotation: MediaAnnotation
  mediaCount: number
  active: boolean
  editing: boolean
  readOnly?: boolean
  saving: boolean
  onRegisterRow: (id: string, el: HTMLDivElement | null) => void
  onHover: (ann: MediaAnnotation | null) => void
  onSelect: (ann: MediaAnnotation) => void
  onStartEdit: (id: string) => void
  onCancelEdit: () => void
  onSave: (id: string, text: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const { locale } = useI18n()
  const s = getAnnotationStrings(locale)
  const draftKey = `${annotation.id}:${editing ? 'edit' : 'view'}:${annotation.text}`
  const [draftState, setDraftState] = useState<{ key: string; value: string }>({
    key: '',
    value: '',
  })
  const draft = draftState.key === draftKey ? draftState.value : annotation.text
  const setDraft = (value: string) => setDraftState({ key: draftKey, value })
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const skipBlurSaveRef = useRef(false)

  useEffect(() => {
    if (!editing) return
    const el = textareaRef.current
    if (!el) return
    el.focus()
    const end = el.value.length
    el.setSelectionRange(end, end)
  }, [editing])

  const commit = async () => {
    const trimmed = draft.trim()
    if (trimmed === annotation.text.trim()) {
      onCancelEdit()
      return
    }
    await onSave(annotation.id, trimmed)
  }

  const colorDot =
    annotation.color && annotation.color.toLowerCase() !== DEFAULT_ANNOTATION_COLOR
      ? annotation.color
      : null

  return (
    <div
      ref={(el) => onRegisterRow(annotation.id, el)}
      data-annotation-row={annotation.id}
      onMouseEnter={() => onHover(annotation)}
      onMouseLeave={() => onHover(null)}
      onClick={() => onSelect(annotation)}
      className={cn(
        'group relative flex items-start gap-2.5 rounded-xl border px-2.5 py-2 transition-[background-color,border-color,box-shadow] duration-150 ease-out motion-reduce:transition-none',
        active
          ? 'border-border-strong bg-background shadow-[0_6px_18px_-8px_rgba(0,0,0,0.14)] dark:bg-secondary/85 dark:shadow-[0_8px_24px_-8px_rgba(0,0,0,0.55)]'
          : 'border-transparent bg-transparent hover:border-border/80 hover:bg-secondary/45 dark:hover:bg-secondary/50',
        !editing && 'cursor-pointer',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md transition-colors duration-150',
          active
            ? 'bg-foreground text-background'
            : 'bg-secondary/75 text-foreground/75 ring-1 ring-border/70 dark:bg-secondary/60',
        )}
        title={formatAnnotationRegion(annotation, locale, mediaCount > 1)}
      >
        <ShapeBadgeIcon shape={annotation.shape} className="size-3.5" />
      </span>

      <div className="min-w-0 flex-1">
        {editing && !readOnly ? (
          <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
            <Textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={s.annotationPlaceholder}
              rows={2}
              maxLength={1000}
              disabled={saving}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  skipBlurSaveRef.current = true
                  void commit()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  skipBlurSaveRef.current = true
                  setDraft(annotation.text)
                  onCancelEdit()
                }
              }}
              onBlur={() => {
                if (skipBlurSaveRef.current) {
                  skipBlurSaveRef.current = false
                  return
                }
                void commit()
              }}
              className="min-h-[56px] resize-none rounded-lg border-border-strong bg-background px-2.5 py-2 text-[13px] leading-relaxed text-foreground focus-visible:ring-1"
            />
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onMouseDown={(e) => {
                  e.preventDefault()
                  skipBlurSaveRef.current = true
                }}
                onClick={() => {
                  setDraft(annotation.text)
                  onCancelEdit()
                }}
                aria-label={s.cancelEditAria}
              >
                <X className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="default"
                className="h-7 gap-1 px-2.5 text-xs"
                disabled={saving}
                onMouseDown={(e) => {
                  e.preventDefault()
                  skipBlurSaveRef.current = true
                }}
                onClick={() => void commit()}
                aria-label={s.saveAnnotationAria}
              >
                {saving ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <p
              className={cn(
                'break-words whitespace-pre-wrap text-[13.5px] leading-[1.5]',
                annotation.text.trim()
                  ? 'text-foreground'
                  : 'italic text-muted-foreground',
              )}
              onDoubleClick={(e) => {
                if (readOnly) return
                e.stopPropagation()
                onStartEdit(annotation.id)
              }}
            >
              {annotation.text.trim() || s.emptyAnnotationLabel}
            </p>
            {mediaCount > 1 || colorDot ? (
              <div className="flex items-center gap-1.5 text-[10.5px] tabular-nums text-subtle">
                {mediaCount > 1 ? (
                  <span className="rounded bg-secondary/80 px-1.5 py-0.5 font-medium text-muted-foreground">
                    {s.imageChip(annotation.media_position + 1)}
                  </span>
                ) : null}
                {colorDot ? (
                  <span
                    className="size-2 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/20"
                    style={{ backgroundColor: colorDot }}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </div>

      {!readOnly && !editing ? (
        <div
          className={cn(
            'flex shrink-0 items-center gap-0.5 transition-opacity duration-150',
            active ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onStartEdit(annotation.id)}
            aria-label={s.editAnnotationAria}
            title={s.editAnnotationAria}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Pencil className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => void onDelete(annotation.id)}
            aria-label={s.deleteAnnotationAria}
            title={s.deleteAnnotationAria}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3" />
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function AnnotationNotesPanel({
  post,
  mediaCount,
  currentMedia,
  note,
  onNoteChange,
  onSaveNote,
  annotations,
  annotationsLoading,
  annotationsError,
  onRetryLoadAnnotations,
  activeAnnotationId,
  selectedAnnotationId,
  editingAnnotationId,
  savingAnnotationId,
  onHoverAnnotation,
  onSelectAnnotation,
  onStartEditAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onQuickPin,
  onRetag,
  onAnalyzeVisual,
  onRetryPost,
  onDelete,
  onSaveTags,
  onFilterColor,
  onClose,
  tags = [],
  tagColor,
  busy,
  analyzingVisual = false,
  readOnly = false,
}: {
  post: Post
  mediaCount: number
  currentMedia: MediaItem | null
  note: string
  onNoteChange: (value: string) => void
  onSaveNote?: (post: Post, note: string) => void
  annotations: MediaAnnotation[]
  annotationsLoading: boolean
  annotationsError: string | null
  onRetryLoadAnnotations?: () => void
  activeAnnotationId: string | null
  selectedAnnotationId: string | null
  editingAnnotationId: string | null
  savingAnnotationId: string | null
  onHoverAnnotation: (ann: MediaAnnotation | null) => void
  onSelectAnnotation: (ann: MediaAnnotation) => void
  onStartEditAnnotation: (id: string | null) => void
  onUpdateAnnotation: (annId: string, text: string) => Promise<void>
  onDeleteAnnotation: (annId: string) => Promise<void>
  onQuickPin?: () => void
  onRetag?: (post: Post) => void
  onAnalyzeVisual?: (post: Post) => void
  onRetryPost?: (post: Post) => void
  onDelete?: (post: Post) => void
  onSaveTags?: (post: Post, tags: string[]) => Promise<void>
  onFilterColor?: (hex: string) => void
  onClose: () => void
  tags?: Tag[]
  tagColor: (name: string) => string | undefined
  busy: boolean
  analyzingVisual?: boolean
  readOnly?: boolean
}) {
  const { locale, t, formatTagName } = useI18n()
  const toast = useToast()
  const s = getAnnotationStrings(locale)
  const [aiCopied, setAiCopied] = useState(false)
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  const registerRow = (id: string, el: HTMLDivElement | null) => {
    if (el) rowRefs.current.set(id, el)
    else rowRefs.current.delete(id)
  }

  // Smoothly scroll the corresponding note row into view when a shape is selected on the image.
  useEffect(() => {
    if (!selectedAnnotationId) return
    const el = rowRefs.current.get(selectedAnnotationId)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [selectedAnnotationId, annotations.length])

  const errInfo = useMemo(
    () => (post.error ? humanizeError(post.error, locale) : null),
    [post.error, locale],
  )

  const noteDirty = note !== (post.note ?? '')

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

  const sortedAnnotations = useMemo(
    () =>
      [...annotations].sort((a, b) => {
        if (a.media_position !== b.media_position) return a.media_position - b.media_position
        return (a.created_at ?? '').localeCompare(b.created_at ?? '')
      }),
    [annotations],
  )

  const handleShareWithAi = async () => {
    const markdown = buildShareWithAiMarkdown({
      post,
      annotations: sortedAnnotations,
      swatches: currentMedia?.swatches,
      locale,
      noteOverride: note,
    })
    const ok = await copyClipboardText(markdown)
    if (ok) {
      setAiCopied(true)
      toast.success(s.shareWithAiToast, { id: 'share-ai' })
      window.setTimeout(() => setAiCopied(false), 1800)
    } else {
      toast.error(s.shareWithAiFailed, { id: 'share-ai' })
    }
  }

  return (
    <aside className="flex min-h-0 w-full flex-1 flex-col overflow-hidden border-t border-border bg-card text-foreground md:w-[23.5rem] md:flex-none md:border-t-0 md:border-l lg:w-[25.5rem]">
      {/* Minimal editorial header: compact author line + overflow menu */}
      <div className="flex shrink-0 items-center gap-2.5 border-b border-border/65 px-5 py-3">
        <Avatar className="size-7 shrink-0 ring-1 ring-black/[0.06] dark:ring-white/[0.12]">
          <AvatarImage src={post.author_avatar ?? undefined} alt="" />
          <AvatarFallback className="text-[10px]">
            {(post.author_name || post.author_handle || '?')
              .replace(/^@/, '')
              .slice(0, 2)
              .toUpperCase()}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12.5px]">
            <span className="truncate font-medium text-foreground">
              {post.author_handle
                ? `@${post.author_handle.replace(/^@/, '')}`
                : post.author_name || t('common.unknownAuthor')}
            </span>
            {post.author_verified ? (
              <BadgeCheck className="size-3.5 shrink-0 text-info" />
            ) : null}
            {post.created_at ? (
              <span className="shrink-0 text-[11.5px] tabular-nums text-subtle">
                · {formatDate(post.created_at)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => window.open(post.url, '_blank', 'noreferrer')}
            aria-label={t('post.openOriginal')}
            title={t('post.openOnX')}
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <ExternalLink className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              readOnly ? triggerPublicDownload(post.id) : triggerDownload(post.id)
            }
            disabled={post.status === 'failed' && mediaCount === 0}
            aria-label={t('post.downloadMedia')}
            title={t('post.downloadMedia')}
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <Download className="size-3.5" />
          </button>
          {!readOnly ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-detail-more-menu="true"
                  aria-label={t('common.moreActions')}
                  title={t('common.moreActions')}
                  className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <MoreHorizontal className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="agndex-dashboard z-[70] w-44">
                {onRetag ? (
                  <DropdownMenuItem
                    disabled={busy || analyzingVisual}
                    onClick={() => onRetag(post)}
                  >
                    <Sparkles className="size-4" />
                    <span>{t('post.retag')}</span>
                  </DropdownMenuItem>
                ) : null}
                {onAnalyzeVisual && mediaCount > 0 ? (
                  <DropdownMenuItem
                    disabled={busy || analyzingVisual}
                    onClick={() => onAnalyzeVisual(post)}
                  >
                    {analyzingVisual ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                    <span>
                      {analyzingVisual
                        ? t('vlm.analyzing')
                        : post.visual_caption
                          ? t('vlm.reanalyzePost')
                          : t('vlm.analyzePost')}
                    </span>
                  </DropdownMenuItem>
                ) : null}
                {onDelete ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={busy}
                      onClick={() => onDelete(post)}
                    >
                      <Trash2 className="size-4" />
                      <span>{t('common.delete')}</span>
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.closeEsc')}
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:hidden"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable editorial notes & collapsed metadata */}
      <div className="custom-scrollbar min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5">
        {/* Overall Note — borderless editorial headline editor */}
        {readOnly ? (
          post.note ? (
            <section>
              <p className="whitespace-pre-wrap break-words text-[16px] font-semibold leading-snug tracking-[-0.015em] text-foreground">
                {post.note}
              </p>
            </section>
          ) : null
        ) : (
          <section className="space-y-1">
            <div className="flex min-h-[20px] items-center justify-between gap-2">
              <label
                htmlFor={`post-overall-note-${post.id}`}
                className="text-[11px] font-medium text-subtle"
              >
                {s.whySaveTitle}
              </label>
              {noteDirty ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-5 gap-1 rounded px-1.5 text-[11px] font-medium text-foreground hover:bg-secondary"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSaveNote?.(post, note)}
                  disabled={busy}
                >
                  <Check className="size-3" />
                  {t('post.saveNote')}
                </Button>
              ) : null}
            </div>
            <textarea
              id={`post-overall-note-${post.id}`}
              data-editorial-note="true"
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              onBlur={() => {
                if (noteDirty && !busy) {
                  onSaveNote?.(post, note)
                }
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && noteDirty && !busy) {
                  e.preventDefault()
                  onSaveNote?.(post, note)
                }
              }}
              placeholder={s.whySavePlaceholder}
              rows={2}
              className="-mx-2 block w-[calc(100%+16px)] resize-none rounded-xl border border-transparent bg-transparent px-2 py-1.5 text-[16px] font-semibold leading-[1.45] tracking-[-0.015em] text-foreground outline-none transition-colors placeholder:font-normal placeholder:text-muted-foreground/55 hover:bg-secondary/35 focus:border-border/80 focus:bg-secondary/45"
            />
          </section>
        )}

        {/* Spatial Annotations List (hidden in readOnly public gallery) */}
        {!readOnly && mediaCount > 0 ? (
          <section className="space-y-2" aria-label={s.spatialNotesTitle}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <h3 className="text-[11.5px] font-medium text-subtle">{s.spatialNotesTitle}</h3>
                {sortedAnnotations.length > 0 ? (
                  <span className="font-mono text-[11px] tabular-nums text-subtle/80">
                    {sortedAnnotations.length}
                  </span>
                ) : null}
              </div>
              {onQuickPin ? (
                <button
                  type="button"
                  onClick={onQuickPin}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <MapPin className="size-3" />
                  <span>{s.quickPinCta}</span>
                </button>
              ) : null}
            </div>

            {annotationsLoading && sortedAnnotations.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl px-2 py-2.5 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>{t('common.loading')}</span>
              </div>
            ) : annotationsError ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/35 px-3 py-2.5 text-xs text-muted-foreground">
                <span className="truncate">{s.loadAnnotationsFailed}</span>
                {onRetryLoadAnnotations ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                    onClick={onRetryLoadAnnotations}
                  >
                    <RefreshCw className="size-3" />
                    {t('common.retry')}
                  </Button>
                ) : null}
              </div>
            ) : sortedAnnotations.length > 0 ? (
              <div className="-mx-2 space-y-1">
                {sortedAnnotations.map((ann) => (
                  <AnnotationRow
                    key={ann.id}
                    annotation={ann}
                    mediaCount={mediaCount}
                    active={activeAnnotationId === ann.id}
                    editing={editingAnnotationId === ann.id}
                    readOnly={readOnly}
                    saving={savingAnnotationId === ann.id}
                    onRegisterRow={registerRow}
                    onHover={onHoverAnnotation}
                    onSelect={onSelectAnnotation}
                    onStartEdit={(id) => onStartEditAnnotation(id)}
                    onCancelEdit={() => onStartEditAnnotation(null)}
                    onSave={onUpdateAnnotation}
                    onDelete={onDeleteAnnotation}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border/75 px-3 py-3 text-xs leading-relaxed text-muted-foreground/85">
                {s.spatialNotesEmpty}
              </p>
            )}
          </section>
        ) : null}

        {/* Error Box if failed (kept expanded so retry is always obvious) */}
        {errInfo ? (
          <div className="space-y-2 rounded-xl border border-[#f4c7c9] bg-[#fdecec] p-3 text-xs text-[#a91d22] dark:border-[#5c2b2b] dark:bg-[#3b1c1c] dark:text-[#ff948e]">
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
                <summary className="cursor-pointer select-none">{t('post.viewRawLog')}</summary>
                <pre className="mt-1.5 max-h-28 overflow-auto whitespace-pre-wrap break-all font-mono text-[10.5px]">
                  {errInfo.detail}
                </pre>
              </details>
            ) : null}
          </div>
        ) : null}

        {/* Collapsible Details & Metadata (keeps right column focused on visual notes) */}
        <details
          data-detail-meta-disclosure="true"
          className="group/meta border-t border-border/65 pt-4"
        >
          <summary className="flex cursor-pointer list-none select-none items-center justify-between gap-2 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1.5">
              <ChevronDown className="size-3.5 transition-transform duration-150 -rotate-90 group-open/meta:rotate-0" />
              <span>{locale === 'zh' ? '详情与元信息' : 'Details & metadata'}</span>
            </span>
            <span className="truncate font-mono text-[11px] tabular-nums text-subtle">
              {post.tags?.length
                ? locale === 'zh'
                  ? `${post.tags.length} 个标签`
                  : `${post.tags.length} tags`
                : mediaKindLabel}
            </span>
          </summary>

          <div className="mt-3.5 space-y-4">
            {/* Tags + Inline Editor */}
            <section className="flex flex-wrap items-center gap-1.5">
              {post.tags?.length ? (
                post.tags.map((tagName) => {
                  const c = tagColor(tagName)
                  return (
                    <Badge
                      key={tagName}
                      variant="secondary"
                      className={cn('border-transparent', c && 'tag-ink')}
                      style={
                        c ? { ...tagInk(c), backgroundColor: hexToRgba(c, 0.12) } : undefined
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
              {!hasKindTag ? <Badge variant="secondary">{mediaKindLabel}</Badge> : null}
              {post.status !== 'ready' ? (
                <Badge variant={post.status === 'failed' ? 'destructiveSoft' : 'secondary'}>
                  {post.status === 'failed' ? t('post.statusFailed') : t('post.statusProcessing')}
                </Badge>
              ) : null}
              {!readOnly && onSaveTags ? (
                <PostTagEditor key={post.id} post={post} tags={tags} onSave={onSaveTags} compact />
              ) : null}
            </section>

            {/* Original Post Text */}
            {post.text ? (
              <p className="prose-reading text-pretty whitespace-pre-wrap break-words text-[13px] leading-[1.65] text-foreground/85">
                {post.text}
              </p>
            ) : null}

            {/* VLM Visual Summary */}
            {!readOnly && post.visual_caption ? (
              <div className="rounded-xl border border-border/75 bg-secondary/30 px-3 py-2.5 text-xs">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-muted-foreground">
                  <Eye className="size-3.5 shrink-0" />
                  <span>{t('vlm.summaryLabel')}</span>
                </div>
                <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground/85">
                  {post.visual_caption}
                </p>
              </div>
            ) : null}

            {/* Compact stats */}
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] tabular-nums text-subtle">
              <span className="inline-flex items-center gap-1">
                <Heart className="size-3" />
                {formatCount(post.favorite_count ?? 0)}
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageCircle className="size-3" />
                {formatCount(post.reply_count ?? 0)}
              </span>
              {post.duration ? <span>{formatDuration(post.duration)}</span> : null}
              {post.total_size || post.size_bytes ? (
                <span>{formatSize(post.total_size ?? post.size_bytes ?? 0)}</span>
              ) : null}
              {post.added_at ? (
                <span>{t('post.addedOn', { date: formatDate(post.added_at) })}</span>
              ) : null}
            </div>
          </div>
        </details>
      </div>

      {/* Minimal Bottom Dock: Palette Swatches + Share with your AI */}
      <div className="shrink-0 space-y-2.5 border-t border-border/70 bg-card/95 px-5 py-3 backdrop-blur-sm">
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

        {!readOnly ? (
          <div className="flex items-center justify-end">
            <button
              type="button"
              data-share-with-ai="true"
              onClick={() => void handleShareWithAi()}
              className={cn(
                'inline-flex h-8.5 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold shadow-2xs transition-[background-color,color,border-color,transform] duration-150 ease-out active:scale-[0.98]',
                aiCopied
                  ? 'border-emerald-500/40 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-neutral-950'
                  : 'border-border-strong bg-background text-foreground hover:border-foreground hover:bg-foreground hover:text-background',
              )}
            >
              {aiCopied ? (
                <Check className="size-3.5" />
              ) : (
                <Sparkles className="size-3.5" />
              )}
              <span>{aiCopied ? s.shareWithAiCopied : s.shareWithAi}</span>
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  )
}
