import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Palette, RefreshCw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Label } from '@/components/ui/label'
import { useToast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import type { PaletteStats } from '@/lib/types'

export function PaletteMaintenanceSection({ active }: { active: boolean }) {
  const toast = useToast()
  const { t } = useI18n()

  const [stats, setStats] = useState<PaletteStats | null>(null)
  const [starting, setStarting] = useState(false)
  const [confirmForceOpen, setConfirmForceOpen] = useState(false)
  const wasRunningRef = useRef(false)

  const fetchStats = useCallback(async () => {
    try {
      const next = await api.paletteStats()
      if (wasRunningRef.current && !next.running) {
        toast.success(t('palette.doneToast', { updated: next.updated }))
      }
      wasRunningRef.current = next.running
      setStats(next)
    } catch {
      /* ignore transient fetch errors */
    }
  }, [t, toast])

  useEffect(() => {
    if (!active) return
    void fetchStats()
  }, [active, fetchStats])

  useEffect(() => {
    if (!active || !stats?.running) return
    const timer = window.setInterval(() => {
      void fetchStats()
    }, 2000)
    return () => window.clearInterval(timer)
  }, [active, stats?.running, fetchStats])

  const startRecompute = async (force: boolean) => {
    setStarting(true)
    try {
      const res = await api.recomputePalettes(force, true)
      if (res.started === false) {
        toast.info(t('palette.alreadyRunningToast'))
      } else {
        wasRunningRef.current = true
        toast.success(t('palette.startedToast'))
      }
      await fetchStats()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('palette.failedToast'))
    } finally {
      setStarting(false)
    }
  }

  const running = Boolean(stats?.running)
  const total = stats?.total ?? 0
  const processed = stats?.processed ?? 0
  const progressPct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <Label className="inline-flex items-center gap-1.5 text-sm">
            <Palette className="size-3.5 text-muted-foreground" />
            {t('palette.maintTitle')}
          </Label>
          <p className="text-xs text-muted-foreground">{t('palette.maintDesc')}</p>
        </div>
        {stats ? (
          <div className="text-right font-mono text-[11.5px] tabular-nums text-muted-foreground">
            <div>
              {t('palette.coverageSummary', {
                withSwatches: stats.with_swatches,
                total: stats.total_media,
                missing: stats.missing_swatches,
              })}
            </div>
            {stats.empty_swatches > 0 ? (
              <div className="text-[11px] text-subtle">
                {t('palette.emptyNote', { count: stats.empty_swatches })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {running ? (
        <div className="space-y-1.5 rounded-xl bg-secondary/50 p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              {t('palette.recomputing')}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {t('palette.progressText', {
                processed,
                total,
                updated: stats?.updated ?? 0,
                failed: stats?.failed ?? 0,
              })}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-8.5 gap-1.5"
          disabled={running || starting || (stats !== null && stats.missing_swatches === 0)}
          onClick={() => void startRecompute(false)}
        >
          {running || starting ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Palette className="size-3.5" />
          )}
          {t('palette.backfillBtn')}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8.5 gap-1.5 text-muted-foreground hover:text-foreground"
          disabled={running || starting || (stats !== null && stats.total_media === 0)}
          onClick={() => setConfirmForceOpen(true)}
        >
          <RefreshCw className="size-3.5" />
          {t('palette.forceRecomputeBtn')}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmForceOpen}
        onOpenChange={(open) => {
          if (!open && !starting) setConfirmForceOpen(false)
        }}
        title={t('palette.forceConfirmTitle')}
        description={t('palette.forceConfirmDesc', {
          total: stats?.total_media ?? 0,
        })}
        confirmLabel={t('palette.forceConfirmAction')}
        busy={starting}
        onConfirm={async () => {
          setConfirmForceOpen(false)
          await startRecompute(true)
        }}
      />
    </div>
  )
}
