import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Eye, Loader2, Play, Square, XCircle } from 'lucide-react'

import { CollapsibleSettingsCard } from '@/components/settings/CollapsibleSettingsCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import type { LlmTestResult, VisualAnalyzeBatchStatus, VlmTagMode } from '@/lib/types'
import { cn } from '@/lib/utils'

export function VlmSettingsCard({
  baseUrl,
  apiKey,
  model,
  autoAnalyze,
  onlySparseText,
  tagMode,
  vlmConfigured,
  hasUnsavedVlmChanges,
  onBaseUrl,
  onApiKey,
  onModel,
  onAutoAnalyze,
  onOnlySparseText,
  onTagMode,
  open,
  onToggle,
}: {
  baseUrl: string
  apiKey: string
  model: string
  autoAnalyze: boolean
  onlySparseText: boolean
  tagMode: VlmTagMode
  vlmConfigured: boolean
  hasUnsavedVlmChanges: boolean
  onBaseUrl: (value: string) => void
  onApiKey: (value: string) => void
  onModel: (value: string) => void
  onAutoAnalyze: (value: boolean) => void
  onOnlySparseText: (value: boolean) => void
  onTagMode: (value: VlmTagMode) => void
  open: boolean
  onToggle: () => void
}) {
  const toast = useToast()
  const { t } = useI18n()

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<LlmTestResult | null>(null)
  const [batchStatus, setBatchStatus] = useState<VisualAnalyzeBatchStatus | null>(null)
  const [startingBatch, setStartingBatch] = useState(false)

  const refreshBatchStatus = useCallback(async () => {
    try {
      const status = await api.analyzeVisualBatchStatus()
      setBatchStatus(status)
    } catch {
      /* ignore transient status errors */
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void refreshBatchStatus()
  }, [open, refreshBatchStatus])

  // Subscribe to SSE vlm_batch events (with polling fallback while running)
  useEffect(() => {
    if (!open) return
    let es: EventSource | null = null
    try {
      es = new EventSource('/api/events')
      es.addEventListener('vlm_batch', (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as VisualAnalyzeBatchStatus
          setBatchStatus(parsed)
        } catch {
          /* ignore malformed event */
        }
      })
    } catch {
      es = null
    }
    return () => {
      es?.close()
    }
  }, [open])

  useEffect(() => {
    if (!open || !batchStatus?.running) return
    const timer = window.setInterval(() => {
      void refreshBatchStatus()
    }, 2500)
    return () => window.clearInterval(timer)
  }, [open, batchStatus?.running, refreshBatchStatus])

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await api.testLlm({
        llm_base_url: baseUrl.trim(),
        llm_api_key: apiKey.trim(),
        llm_model: model.trim(),
      })
      setTestResult(res)
      if (res.ok) {
        toast.success(res.message)
      } else {
        toast.error(res.message)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('vlm.analyzeFailed')
      setTestResult({
        ok: false,
        latency_ms: 0,
        model: model.trim(),
        endpoint: '',
        message: msg,
      })
      toast.error(msg)
    } finally {
      setTesting(false)
    }
  }

  const handleStartBatch = async () => {
    setStartingBatch(true)
    try {
      const res = await api.analyzeVisualBatch({
        limit: 20,
        force: false,
      })
      setBatchStatus(res)
      if (res.started) {
        toast.success(t('vlm.batchStarted', { total: res.total }))
      } else if (res.running) {
        toast.info(t('vlm.batchAlreadyRunning'))
      } else {
        toast.info(t('vlm.batchNothingPending'))
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('vlm.analyzeFailed'))
    } finally {
      setStartingBatch(false)
    }
  }

  const handleStopBatch = async () => {
    try {
      const res = await api.analyzeVisualBatchStop()
      setBatchStatus(res)
      toast.info(t('vlm.batchStopped'))
    } catch {
      /* ignore */
    }
  }

  const batchDisabled =
    hasUnsavedVlmChanges || !vlmConfigured || startingBatch || Boolean(batchStatus?.running)
  const progressPct =
    batchStatus && batchStatus.total > 0
      ? Math.min(100, Math.round((batchStatus.processed / batchStatus.total) * 100))
      : 0

  return (
    <CollapsibleSettingsCard
      id="vlm"
      title={t('vlm.title')}
      description={t('vlm.desc')}
      icon={<Eye className="size-4" />}
      open={open}
      onToggle={onToggle}
      summary={
        <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-subtle">
          <span
            className={cn(
              'size-1.5 rounded-full',
              vlmConfigured ? 'bg-emerald-500' : 'bg-muted-foreground/45',
            )}
            aria-hidden="true"
          />
          <span>{vlmConfigured ? t('vlm.configured') : t('vlm.notConfigured')}</span>
          {model.trim() ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="max-w-[140px] truncate font-mono text-[11px]">{model.trim()}</span>
            </>
          ) : null}
        </span>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="set-llm-url">{t('vlm.baseUrlLabel')}</Label>
          <Input
            id="set-llm-url"
            type="url"
            value={baseUrl}
            onChange={(e) => onBaseUrl(e.target.value)}
            placeholder={t('vlm.baseUrlPlaceholder')}
          />
          <p className="text-xs text-muted-foreground">{t('vlm.baseUrlHelp')}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="set-llm-key">{t('vlm.apiKeyLabel')}</Label>
          <Input
            id="set-llm-key"
            type="password"
            value={apiKey}
            onChange={(e) => onApiKey(e.target.value)}
            placeholder={t('vlm.apiKeyPlaceholder')}
            autoComplete="off"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="set-llm-model">{t('vlm.modelLabel')}</Label>
          <Input
            id="set-llm-model"
            type="text"
            value={model}
            onChange={(e) => onModel(e.target.value)}
            placeholder={t('vlm.modelPlaceholder')}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8.5 gap-1.5"
          disabled={testing || !baseUrl.trim() || !model.trim()}
          onClick={() => void handleTest()}
        >
          {testing ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Eye className="size-3.5" />
          )}
          {testing ? t('vlm.testing') : t('vlm.testBtn')}
        </Button>

        {testResult ? (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 text-xs',
              testResult.ok
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-destructive',
            )}
          >
            {testResult.ok ? (
              <CheckCircle2 className="size-3.5 shrink-0" />
            ) : (
              <XCircle className="size-3.5 shrink-0" />
            )}
            <span className="break-all">{testResult.message}</span>
          </span>
        ) : null}
      </div>

      <Separator className="bg-border/50" />

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="set-vlm-tag-mode">{t('vlm.tagModeLabel')}</Label>
          <Select value={tagMode} onValueChange={(v) => onTagMode(v as VlmTagMode)}>
            <SelectTrigger id="set-vlm-tag-mode" className="w-full sm:w-80">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="agndex-dashboard">
              <SelectItem value="existing_only">{t('vlm.tagModeExisting')}</SelectItem>
              <SelectItem value="allow_new">{t('vlm.tagModeAllowNew')}</SelectItem>
              <SelectItem value="off">{t('vlm.tagModeOff')}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{t('vlm.tagModeHelp')}</p>
        </div>

        <div className="divide-y divide-border/45">
          <div className="flex items-center justify-between gap-4 pb-3">
            <div className="space-y-0.5">
              <Label htmlFor="set-vlm-auto" className="text-sm">
                {t('vlm.autoAnalyzeLabel')}
              </Label>
              <p className="text-xs text-muted-foreground">{t('vlm.autoAnalyzeDesc')}</p>
            </div>
            <Switch
              id="set-vlm-auto"
              aria-label={t('vlm.autoAnalyzeLabel')}
              checked={autoAnalyze}
              onCheckedChange={onAutoAnalyze}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-3">
            <div className="space-y-0.5">
              <Label htmlFor="set-vlm-sparse" className="text-sm">
                {t('vlm.sparseOnlyLabel')}
              </Label>
              <p className="text-xs text-muted-foreground">{t('vlm.sparseOnlyDesc')}</p>
            </div>
            <Switch
              id="set-vlm-sparse"
              aria-label={t('vlm.sparseOnlyLabel')}
              checked={onlySparseText}
              onCheckedChange={onOnlySparseText}
            />
          </div>
        </div>
      </div>

      <Separator className="bg-border/50" />

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{t('vlm.batchTitle')}</span>
            {batchStatus ? (
              <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
                {t('vlm.remainingCount', { count: batchStatus.remaining })}
              </Badge>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {batchStatus?.running ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="h-8 gap-1.5"
                onClick={() => void handleStopBatch()}
              >
                <Square className="size-3" />
                {t('vlm.batchStop')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 gap-1.5"
                disabled={batchDisabled}
                onClick={() => void handleStartBatch()}
              >
                {startingBatch ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Play className="size-3" />
                )}
                {t('vlm.batchStart')}
              </Button>
            )}
          </div>
        </div>

        {hasUnsavedVlmChanges ? (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            {t('vlm.batchSaveFirst')}
          </p>
        ) : null}

        {batchStatus && batchStatus.total > 0 ? (
          <div className="space-y-1.5 rounded-xl bg-secondary/50 p-3.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
              {t('vlm.batchProgress', {
                processed: batchStatus.processed,
                total: batchStatus.total,
                updated: batchStatus.updated,
                skipped: batchStatus.skipped,
                failed: batchStatus.failed,
              })}
            </p>
            {batchStatus.error ? (
              <p className="text-xs text-destructive">{batchStatus.error}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </CollapsibleSettingsCard>
  )
}
