import type { RefObject } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'

import type { ImageZoomHandle } from '@/components/board/ZoomableImage'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n'

export function LightboxZoomControls({
  zoomRef,
  zoomScale,
  compact = false,
}: {
  zoomRef: RefObject<ImageZoomHandle | null>
  zoomScale: number
  compact?: boolean
}) {
  const { t } = useI18n()
  const btnClass = compact ? 'size-8 rounded-full' : undefined

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className={btnClass}
        aria-label={t('post.zoomOut')}
        title={t('post.zoomOut')}
        disabled={zoomScale <= 1}
        onClick={() => zoomRef.current?.zoomOut()}
      >
        <Minus className={compact ? 'size-3.5' : undefined} />
      </Button>
      <span
        className={
          compact
            ? 'min-w-11 text-center font-mono text-[11px] tabular-nums text-muted-foreground'
            : 'min-w-12 text-center font-mono text-xs tabular-nums text-muted-foreground'
        }
        aria-live="polite"
      >
        {Math.round(zoomScale * 100)}%
      </span>
      <Button
        variant="ghost"
        size="icon"
        className={btnClass}
        aria-label={t('post.zoomIn')}
        title={t('post.zoomIn')}
        disabled={zoomScale >= 8}
        onClick={() => zoomRef.current?.zoomIn()}
      >
        <Plus className={compact ? 'size-3.5' : undefined} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={btnClass}
        aria-label={t('post.zoomReset')}
        title={t('post.zoomReset')}
        onClick={() => zoomRef.current?.reset()}
      >
        <RotateCcw className={compact ? 'size-3.5' : undefined} />
      </Button>
    </>
  )
}
