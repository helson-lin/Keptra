import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Palette as PaletteIcon, Search } from 'lucide-react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useToast } from '@/components/ui/toast'
import { copyClipboardText } from '@/lib/clipboard'
import { useI18n } from '@/lib/i18n'
import {
  fetchMediaSwatchesQuiet,
  formatSwatchesAsCss,
  formatSwatchesAsSvg,
  formatSwatchesAsTailwind,
  normalizeSwatches,
  pickDefaultActiveSwatch,
} from '@/lib/palette'
import type { MediaItem } from '@/lib/types'
import { cn } from '@/lib/utils'

export function MediaPaletteStrip({
  media,
  postReady = true,
  onFilterColor,
  variant = 'desktop',
  className,
}: {
  media: MediaItem | null
  postReady?: boolean
  onFilterColor?: (hex: string) => void
  variant?: 'desktop' | 'mobile'
  className?: string
}) {
  const toast = useToast()
  const { t } = useI18n()

  const inlineSwatches = useMemo(
    () => normalizeSwatches(media?.swatches),
    [media?.swatches],
  )
  const mediaId = typeof media?.id === 'number' ? media.id : null
  const [fetched, setFetched] = useState<{ id: number; colors: string[] } | null>(null)

  useEffect(() => {
    if (inlineSwatches.length > 0 || !postReady || mediaId === null || media?.swatches !== null && media?.swatches !== undefined) {
      return
    }
    const ctrl = new AbortController()
    void fetchMediaSwatchesQuiet(mediaId, ctrl.signal).then((colors) => {
      if (!ctrl.signal.aborted && colors.length > 0) {
        setFetched({ id: mediaId, colors })
      }
    })
    return () => ctrl.abort()
  }, [inlineSwatches.length, postReady, mediaId, media?.swatches])

  const swatches = useMemo(() => {
    if (inlineSwatches.length > 0) return inlineSwatches
    if (mediaId !== null && fetched?.id === mediaId) return fetched.colors
    return []
  }, [inlineSwatches, mediaId, fetched])

  const swatchKey = swatches.join(',')
  const [pickedState, setPickedState] = useState<{ key: string; hex: string } | null>(null)
  const [copiedHex, setCopiedHex] = useState<string | null>(null)

  const defaultHex = useMemo(() => pickDefaultActiveSwatch(swatches), [swatches])
  const activeHex =
    pickedState && pickedState.key === swatchKey ? pickedState.hex : defaultHex

  if (swatches.length === 0 || !activeHex) return null

  const copyHex = async (hex: string) => {
    const ok = await copyClipboardText(hex)
    if (ok) {
      setCopiedHex(hex)
      toast.success(t('palette.copiedHex', { hex }), { id: 'palette-copy' })
      window.setTimeout(() => {
        setCopiedHex((prev) => (prev === hex ? null : prev))
      }, 1600)
    } else {
      toast.error(t('palette.copyFailed'), { id: 'palette-copy' })
    }
  }

  const handleSwatchClick = (hex: string) => {
    setPickedState({ key: swatchKey, hex })
    if (variant === 'desktop') {
      void copyHex(hex)
    }
  }

  const handleExport = async (kind: 'css' | 'tailwind' | 'svg') => {
    const text =
      kind === 'css'
        ? formatSwatchesAsCss(swatches)
        : kind === 'tailwind'
          ? formatSwatchesAsTailwind(swatches)
          : formatSwatchesAsSvg(swatches)
    if (!text) return
    const ok = await copyClipboardText(text)
    if (ok) {
      const msgKey =
        kind === 'css'
          ? 'palette.exportedCss'
          : kind === 'tailwind'
            ? 'palette.exportedTailwind'
            : 'palette.exportedSvg'
      toast.success(t(msgKey), { id: 'palette-export' })
    } else {
      toast.error(t('palette.copyFailed'), { id: 'palette-export' })
    }
  }

  const exportMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex h-7 items-center gap-1 rounded-full border border-border/80 bg-card px-2.5 text-[11.5px] font-medium text-muted-foreground shadow-2xs transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
          aria-label={t('palette.exportAria')}
        >
          <Download className="size-3" />
          <span>{t('palette.export')}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="agndex-dashboard z-[80] w-48">
        <DropdownMenuItem onClick={() => void handleExport('css')}>
          <Copy className="size-3.5" />
          <span>{t('palette.exportCss')}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void handleExport('tailwind')}>
          <PaletteIcon className="size-3.5" />
          <span>{t('palette.exportTailwind')}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void handleExport('svg')}>
          <Download className="size-3.5" />
          <span>{t('palette.exportSvg')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  if (variant === 'mobile') {
    return (
      <div
        className={cn(
          'space-y-2.5 rounded-xl border border-border/80 bg-secondary/45 p-3',
          className,
        )}
        aria-label={t('palette.stripAria')}
      >
        {/* Row 1: Touch-friendly swatch dots (>=32px tap targets, selection only) */}
        <div className="flex items-center gap-2">
          {swatches.map((hex) => {
            const active = hex === activeHex
            return (
              <button
                key={hex}
                type="button"
                onClick={() => handleSwatchClick(hex)}
                aria-label={t('palette.selectSwatchA11y', { hex })}
                aria-pressed={active}
                className={cn(
                  'flex size-8 items-center justify-center rounded-full transition-transform active:scale-90',
                  active ? 'ring-2 ring-foreground ring-offset-2 ring-offset-card' : 'hover:scale-105',
                )}
              >
                <span
                  className="size-6 rounded-full border border-black/10 dark:border-white/15"
                  style={{ backgroundColor: hex }}
                />
              </button>
            )
          })}
        </div>

        {/* Row 2: Explicit HEX copy pill + Find Similar + Export */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void copyHex(activeHex)}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 font-mono text-[11.5px] font-medium text-foreground transition-colors hover:bg-secondary"
            aria-label={t('palette.copyHexA11y', { hex: activeHex })}
          >
            {copiedHex === activeHex ? (
              <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <span
                className="size-2.5 rounded-full border border-black/15 dark:border-white/20"
                style={{ backgroundColor: activeHex }}
              />
            )}
            <span>
              {copiedHex === activeHex ? t('palette.copiedShort') : activeHex}
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            {onFilterColor ? (
              <button
                type="button"
                onClick={() => onFilterColor(activeHex)}
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-primary px-2.5 text-[11.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <span
                  className="size-2.5 rounded-full border border-white/40"
                  style={{ backgroundColor: activeHex }}
                />
                <Search className="size-3" />
                <span>{t('palette.findSimilar')}</span>
              </button>
            ) : null}
            {exportMenu}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/75 bg-secondary/35 p-2.5',
        className,
      )}
      aria-label={t('palette.stripAria')}
    >
      <div className="flex items-center gap-1.5">
        {swatches.map((hex) => {
          const active = hex === activeHex
          return (
            <button
              key={hex}
              type="button"
              onClick={() => handleSwatchClick(hex)}
              title={`${hex} · ${t('palette.clickToCopy')}`}
              aria-label={t('palette.copyHexA11y', { hex })}
              aria-pressed={active}
              className={cn(
                'flex size-6.5 items-center justify-center rounded-full transition-transform hover:scale-110 active:scale-95',
                active && 'ring-1.5 ring-foreground ring-offset-1 ring-offset-card',
              )}
            >
              <span
                className="size-5 rounded-full border border-black/10 dark:border-white/15"
                style={{ backgroundColor: hex }}
              />
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => void copyHex(activeHex)}
          className="ml-1 inline-flex items-center gap-1 font-mono text-[11.5px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          title={t('palette.clickToCopy')}
        >
          {copiedHex === activeHex ? (
            <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
          ) : null}
          <span>{copiedHex === activeHex ? t('palette.copiedShort') : activeHex}</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        {onFilterColor ? (
          <button
            type="button"
            onClick={() => onFilterColor(activeHex)}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-card px-2.5 text-[11.5px] font-medium text-foreground shadow-2xs transition-colors hover:border-border-strong"
            title={t('palette.findSimilarTitle', { hex: activeHex })}
          >
            <span
              className="size-2.5 rounded-full border border-black/15 dark:border-white/25"
              style={{ backgroundColor: activeHex }}
            />
            <Search className="size-3 text-muted-foreground" />
            <span>{t('palette.findSimilar')}</span>
          </button>
        ) : null}
        {exportMenu}
      </div>
    </div>
  )
}
