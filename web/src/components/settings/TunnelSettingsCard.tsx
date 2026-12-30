import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Play,
  RefreshCw,
  Save,
  Shield,
  Square,
  Terminal,
} from 'lucide-react'

import { CollapsibleSettingsCard } from '@/components/settings/CollapsibleSettingsCard'
import { TunnelCloudflareForm } from '@/components/settings/TunnelCloudflareForm'
import { TunnelFrpForm } from '@/components/settings/TunnelFrpForm'
import { TunnelPairingPanel } from '@/components/settings/TunnelPairingPanel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { copyClipboardText } from '@/lib/clipboard'
import { useI18n } from '@/lib/i18n'
import type { TunnelConfig, TunnelProvider, TunnelStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  if (m < 60) return `${m}m ${sec % 60}s`
  const h = Math.floor(m / 60)
  return `${h}h ${m % 60}m`
}

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(url)
}

export function TunnelSettingsCard({
  pluginToken,
  publicRequireAuth,
  onTogglePublicRequireAuth,
  onPublicUrlChange,
  open,
  onToggle,
}: {
  pluginToken: string
  publicRequireAuth: boolean
  onTogglePublicRequireAuth: (checked: boolean) => void
  onPublicUrlChange?: (url: string | null) => void
  open: boolean
  onToggle: () => void
}) {
  const toast = useToast()
  const { t } = useI18n()
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null)
  const [draft, setDraft] = useState<TunnelConfig | null>(null)
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [actionBusy, setActionBusy] = useState(false)
  const [installingProvider, setInstallingProvider] =
    useState<TunnelProvider | null>(null)
  const [logsOpen, setLogsOpen] = useState(false)
  const [urlCopied, setUrlCopied] = useState(false)

  const syncFromStatus = useCallback((st: TunnelStatus, resetDraft: boolean) => {
    setTunnel(st)
    if (resetDraft) {
      setDraft(st.config)
      setDirty(false)
    }
  }, [])

  const fetchStatus = useCallback(
    async (resetDraft = false) => {
      try {
        const st = await api.tunnelStatus()
        syncFromStatus(st, resetDraft)
      } catch {
        /* ignore transient fetch failure */
      } finally {
        setLoading(false)
      }
    },
    [syncFromStatus],
  )

  useEffect(() => {
    let alive = true
    void api
      .tunnelStatus()
      .then((st) => {
        if (alive) syncFromStatus(st, true)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [syncFromStatus])

  const isRunningOrStarting =
    tunnel?.status === 'running' || tunnel?.status === 'starting'

  // Auto-poll every 2.2s while starting or running
  useEffect(() => {
    if (!isRunningOrStarting) return
    const timer = window.setInterval(() => {
      void fetchStatus(false)
    }, 2200)
    return () => window.clearInterval(timer)
  }, [isRunningOrStarting, fetchStatus])

  const patchDraft = <K extends keyof TunnelConfig>(
    key: K,
    value: TunnelConfig[K],
  ) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev))
    setDirty(true)
  }

  const handleSaveConfig = async () => {
    if (!draft) return
    setActionBusy(true)
    try {
      const st = await api.saveTunnelConfig(draft)
      syncFromStatus(st, true)
      toast.success(t('tunnel.configSaved'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('tunnel.configSaveFailed'))
    } finally {
      setActionBusy(false)
    }
  }

  const handleStart = async () => {
    if (!draft) return
    setActionBusy(true)
    try {
      const st = await api.startTunnel(draft)
      syncFromStatus(st, true)
      setLogsOpen(true)
      toast.success(t('tunnel.startingToast'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('tunnel.startFailed'))
    } finally {
      setActionBusy(false)
    }
  }

  const handleStop = async () => {
    setActionBusy(true)
    try {
      const st = await api.stopTunnel()
      syncFromStatus(st, false)
      toast.success(t('tunnel.stoppedToast'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('tunnel.stopFailed'))
    } finally {
      setActionBusy(false)
    }
  }

  const handleInstallBinary = async (provider: TunnelProvider) => {
    setInstallingProvider(provider)
    try {
      const res = await api.installTunnelBinary(provider)
      syncFromStatus(res.status, false)
      toast.success(t('tunnel.installedToast', { provider }))
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('tunnel.installFailed', { provider }),
      )
    } finally {
      setInstallingProvider(null)
    }
  }

  const activeProvider: TunnelProvider = draft?.provider ?? 'cloudflared'
  const binaryInfo = tunnel?.binaries?.[activeProvider]
  const publicUrl = tunnel?.public_url || ''
  const livePublicUrl = tunnel?.status === 'running' && publicUrl ? publicUrl : null

  useEffect(() => {
    onPublicUrlChange?.(livePublicUrl)
  }, [livePublicUrl, onPublicUrlChange])

  const lanUrl = useMemo(() => {
    if (tunnel?.lan_urls?.length) return tunnel.lan_urls[0]
    if (typeof window !== 'undefined' && !isLocalhostUrl(window.location.origin)) {
      return window.location.origin
    }
    return `http://127.0.0.1:${draft?.local_port ?? 8765}`
  }, [tunnel?.lan_urls, draft?.local_port])

  const tunnelStatus = tunnel?.status ?? 'stopped'
  const tunnelUptime = tunnel?.uptime_sec ?? 0

  const statusBadge = useMemo(() => {
    const s = tunnelStatus
    if (s === 'running') {
      return {
        label: `${t('tunnel.statusRunning')}${tunnelUptime ? ` · ${formatUptime(tunnelUptime)}` : ''}`,
        dot: 'bg-emerald-500',
        variant: 'secondary' as const,
      }
    }
    if (s === 'starting') {
      return {
        label: t('tunnel.statusStarting'),
        dot: 'bg-sky-500 animate-pulse',
        variant: 'secondary' as const,
      }
    }
    if (s === 'error') {
      return {
        label: t('tunnel.statusError'),
        dot: 'bg-destructive',
        variant: 'destructive' as const,
      }
    }
    return {
      label: t('tunnel.statusStopped'),
      dot: 'bg-muted-foreground/50',
      variant: 'outline' as const,
    }
  }, [tunnelStatus, tunnelUptime, t])

  const handleCopyPublicUrl = async () => {
    if (!publicUrl) return
    const ok = await copyClipboardText(publicUrl)
    if (ok) {
      setUrlCopied(true)
      toast.success(t('tunnel.urlCopied'))
      window.setTimeout(() => setUrlCopied(false), 1800)
    }
  }

  return (
    <CollapsibleSettingsCard
      id="tunnel"
      title={t('tunnel.title')}
      description={t('tunnel.desc')}
      icon={<Globe className="size-4" />}
      open={open}
      onToggle={onToggle}
      summary={
        <Badge variant={statusBadge.variant} className="gap-1.5 font-normal">
          <span className={cn('size-1.5 rounded-full', statusBadge.dot)} />
          {statusBadge.label}
        </Badge>
      }
      headerActions={
        isRunningOrStarting ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5"
            disabled={actionBusy}
            onClick={() => void handleStop()}
          >
            <Square className="size-3 fill-current" />
            {t('tunnel.stop')}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5"
            disabled={loading || actionBusy || !binaryInfo?.installed}
            onClick={() => void handleStart()}
          >
            <Play className="size-3 fill-current" />
            {t('tunnel.start')}
          </Button>
        )
      }
    >
      {loading || !draft ? (
        <p className="text-xs text-muted-foreground">{t('tunnel.loadingStatus')}</p>
      ) : (
        <>
          {publicUrl ? (
            <div className="flex flex-col gap-2 rounded-xl bg-secondary/45 p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {t('tunnel.publicUrlLabel')}
                  </p>
                  {tunnel?.status === 'starting' ? (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400">
                      {t('tunnel.waitingEdge')}
                    </span>
                  ) : null}
                </div>
                <p className="truncate font-mono text-xs text-foreground">
                  {publicUrl}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 gap-1.5 bg-background/80 hover:bg-background"
                  onClick={() => void handleCopyPublicUrl()}
                >
                  {urlCopied ? (
                    <Check className="size-3.5" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {urlCopied ? t('common.copied') : t('common.copy')}
                </Button>
                <Button
                  asChild
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 gap-1.5 bg-background/80 hover:bg-background"
                >
                  <a href={publicUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="size-3.5" />
                    {t('common.open')}
                  </a>
                </Button>
              </div>
            </div>
          ) : null}

          {tunnel?.error ? (
            <div
              role="alert"
              className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {tunnel.error}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex h-9 items-center rounded-full bg-secondary/75 p-0.5">
              {(
                [
                  { key: 'cloudflared', label: 'Cloudflare Tunnel' },
                  { key: 'frpc', label: 'FRP (frpc)' },
                ] as const
              ).map((item) => {
                const active = activeProvider === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => patchDraft('provider', item.key)}
                    className={cn(
                      'inline-flex h-8 items-center rounded-full px-3.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-card text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {binaryInfo?.installed ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-subtle">
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  {t('tunnel.binaryReady', { provider: activeProvider })}
                </span>
              ) : (
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] font-normal"
                >
                  {t('tunnel.binaryMissing', { provider: activeProvider })}
                </Badge>
              )}
              {!binaryInfo?.installed ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  disabled={
                    installingProvider !== null || Boolean(binaryInfo?.installing)
                  }
                  onClick={() => void handleInstallBinary(activeProvider)}
                >
                  {installingProvider === activeProvider ||
                  binaryInfo?.installing ? (
                    <RefreshCw className="size-3 animate-spin" />
                  ) : (
                    <Download className="size-3" />
                  )}
                  {installingProvider === activeProvider
                    ? t('tunnel.installing')
                    : t('tunnel.installBinary', { provider: activeProvider })}
                </Button>
              ) : null}
            </div>
          </div>

          {activeProvider === 'cloudflared' ? (
            <TunnelCloudflareForm draft={draft} onPatch={patchDraft} />
          ) : (
            <TunnelFrpForm draft={draft} onPatch={patchDraft} />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Switch
                id="tunnel-autostart"
                aria-label={t('tunnel.autoStart')}
                checked={draft.auto_start}
                onCheckedChange={(v) => patchDraft('auto_start', v)}
              />
              <Label htmlFor="tunnel-autostart" className="text-xs font-normal">
                {t('tunnel.autoStart')}
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 gap-1 text-xs text-muted-foreground"
                onClick={() => setLogsOpen((v) => !v)}
              >
                <Terminal className="size-3.5" />
                {t('tunnel.logs', { count: tunnel?.logs?.length ?? 0 })}
                {logsOpen ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={dirty ? 'default' : 'outline'}
                className="h-8 gap-1.5"
                disabled={!dirty || actionBusy}
                onClick={() => void handleSaveConfig()}
              >
                <Save className="size-3.5" />
                {t('tunnel.saveConfig')}
              </Button>
            </div>
          </div>

          {logsOpen ? (
            <div className="max-h-44 overflow-auto rounded-xl bg-secondary/50 p-3 font-mono text-[11px] leading-5 text-muted-foreground">
              {tunnel?.logs?.length ? (
                tunnel.logs.map((line, i) => (
                  <div key={`${i}-${line.slice(0, 16)}`} className="break-all">
                    {line}
                  </div>
                ))
              ) : (
                <div>{t('tunnel.noLogs')}</div>
              )}
            </div>
          ) : null}

          <Separator className="bg-border/50" />

          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Shield className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="space-y-0.5">
                <Label htmlFor="set-public-auth" className="text-sm">
                  {t('tunnel.publicAuthLabel')}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t('tunnel.publicAuthDesc')}
                </p>
              </div>
            </div>
            <Switch
              id="set-public-auth"
              aria-label={t('tunnel.publicAuthAria')}
              checked={publicRequireAuth}
              onCheckedChange={onTogglePublicRequireAuth}
            />
          </div>

          <Separator className="bg-border/50" />

          <TunnelPairingPanel
            lanUrl={lanUrl}
            publicUrl={publicUrl}
            pluginToken={pluginToken}
          />
        </>
      )}
    </CollapsibleSettingsCard>
  )
}
