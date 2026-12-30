import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Bot,
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
} from 'lucide-react'

import { CollapsibleSettingsCard } from '@/components/settings/CollapsibleSettingsCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { copyClipboardText } from '@/lib/clipboard'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type ClientTab = 'cursor' | 'claudeDesktop' | 'codex' | 'curl'
type EndpointSource = 'current' | 'tunnel'

function normalizeEndpoint(base: string): string {
  return `${base.replace(/\/+$/, '')}/mcp`
}

export function McpSettingsCard({
  mcpEnabled,
  mcpEnabledSaved,
  mcpEnvOverride,
  hasUnsavedChanges,
  tunnelPublicUrl,
  onToggleEnabled,
  open,
  onToggle,
}: {
  mcpEnabled: boolean
  mcpEnabledSaved: boolean
  mcpEnvOverride: boolean
  hasUnsavedChanges: boolean
  tunnelPublicUrl: string | null
  onToggleEnabled: (checked: boolean) => void
  open: boolean
  onToggle: () => void
}) {
  const toast = useToast()
  const { t } = useI18n()

  const [mcpToken, setMcpToken] = useState('')
  const [tokenEnvOverride, setTokenEnvOverride] = useState(false)
  const [tokenLoading, setTokenLoading] = useState(true)
  const [tokenVisible, setTokenVisible] = useState(false)
  const [tokenCopied, setTokenCopied] = useState(false)
  const [tokenRotating, setTokenRotating] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)

  const [endpointSource, setEndpointSource] = useState<EndpointSource>('current')
  const [urlCopied, setUrlCopied] = useState(false)
  const [activeTab, setActiveTab] = useState<ClientTab>('cursor')
  const [includeRealToken, setIncludeRealToken] = useState(false)
  const [snippetCopied, setSnippetCopied] = useState(false)

  useEffect(() => {
    let alive = true
    api
      .mcpToken()
      .then((res) => {
        if (!alive) return
        setMcpToken(res.token)
        setTokenEnvOverride(Boolean(res.env_override))
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setTokenLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const currentOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:8765'

  const effectiveSource: EndpointSource =
    endpointSource === 'tunnel' && tunnelPublicUrl ? 'tunnel' : 'current'

  const endpointUrl = useMemo(() => {
    if (effectiveSource === 'tunnel' && tunnelPublicUrl) {
      return normalizeEndpoint(tunnelPublicUrl)
    }
    return normalizeEndpoint(currentOrigin)
  }, [effectiveSource, tunnelPublicUrl, currentOrigin])

  const tokenForSnippet =
    includeRealToken && mcpToken ? mcpToken : '<KEPTRA_MCP_TOKEN>'

  const snippetText = useMemo(() => {
    if (activeTab === 'cursor') {
      return JSON.stringify(
        {
          mcpServers: {
            keptra: {
              url: endpointUrl,
              headers: {
                Authorization: `Bearer ${tokenForSnippet}`,
              },
            },
          },
        },
        null,
        2,
      )
    }
    if (activeTab === 'claudeDesktop') {
      const args = [
        '-y',
        'mcp-remote',
        endpointUrl,
        '--header',
        `Authorization: Bearer ${tokenForSnippet}`,
      ]
      if (endpointUrl.toLowerCase().startsWith('http://')) {
        args.push('--allow-http')
      }
      return JSON.stringify(
        {
          mcpServers: {
            keptra: {
              command: 'npx',
              args,
            },
          },
        },
        null,
        2,
      )
    }
    if (activeTab === 'codex') {
      return [
        '[mcp_servers.keptra]',
        `url = "${endpointUrl}"`,
        '',
        '[mcp_servers.keptra.http_headers]',
        `Authorization = "Bearer ${tokenForSnippet}"`,
      ].join('\n')
    }
    return [
      `curl -X POST "${endpointUrl}" \\`,
      `  -H "Authorization: Bearer ${tokenForSnippet}" \\`,
      '  -H "Content-Type: application/json" \\',
      '  -H "Accept: application/json, text/event-stream" \\',
      '  -d \'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}\'',
    ].join('\n')
  }, [activeTab, endpointUrl, tokenForSnippet])

  const handleCopyUrl = async () => {
    const ok = await copyClipboardText(endpointUrl)
    if (ok) {
      setUrlCopied(true)
      toast.success(t('mcp.urlCopied'))
      window.setTimeout(() => setUrlCopied(false), 1800)
    } else {
      toast.error(t('mcp.copyFailed'))
    }
  }

  const handleCopyToken = async () => {
    if (!mcpToken) return
    const ok = await copyClipboardText(mcpToken)
    if (ok) {
      setTokenCopied(true)
      toast.success(t('mcp.tokenCopied'))
      window.setTimeout(() => setTokenCopied(false), 1800)
    } else {
      toast.error(t('mcp.copyFailed'))
    }
  }

  const handleRotateToken = async () => {
    setTokenRotating(true)
    try {
      const res = await api.rotateMcpToken()
      setMcpToken(res.token)
      setTokenEnvOverride(Boolean(res.env_override))
      setTokenVisible(true)
      setTokenCopied(false)
      setConfirmRotate(false)
      toast.success(t('mcp.tokenRotated'))
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('mcp.tokenRotateFailed'),
      )
    } finally {
      setTokenRotating(false)
    }
  }

  const handleCopySnippet = async () => {
    const ok = await copyClipboardText(snippetText)
    if (ok) {
      setSnippetCopied(true)
      toast.success(t('mcp.snippetCopied'))
      window.setTimeout(() => setSnippetCopied(false), 1800)
    } else {
      toast.error(t('mcp.copyFailed'))
    }
  }

  const tabs: { key: ClientTab; label: string }[] = [
    { key: 'cursor', label: t('mcp.tabCursor') },
    { key: 'claudeDesktop', label: t('mcp.tabClaudeDesktop') },
    { key: 'codex', label: t('mcp.tabCodex') },
    { key: 'curl', label: t('mcp.tabCurl') },
  ]

  return (
    <>
      <CollapsibleSettingsCard
        id="mcp"
        title={t('mcp.title')}
        description={t('mcp.desc')}
        icon={<Bot className="size-4" />}
        open={open}
        onToggle={onToggle}
        summary={
          <span className="inline-flex items-center gap-1.5 text-xs text-subtle">
            <span
              className={cn(
                'size-1.5 rounded-full',
                mcpEnabledSaved ? 'bg-emerald-500' : 'bg-muted-foreground/45',
              )}
              aria-hidden="true"
            />
            <span>
              {mcpEnabledSaved ? t('settings.enabled') : t('settings.disabled')}
            </span>
            <span aria-hidden="true">·</span>
            <span>{t('mcp.readOnlyBadge')}</span>
          </span>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="set-mcp-enabled" className="text-sm">
                  {t('mcp.enableLabel')}
                </Label>
                {mcpEnvOverride ? (
                  <Badge variant="secondary" className="gap-1 text-[11px] font-normal">
                    <Lock className="size-3" />
                    {t('mcp.envLockedBadge')}
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {mcpEnvOverride ? t('mcp.envLockedDesc') : t('mcp.enableDesc')}
              </p>
            </div>
            <Switch
              id="set-mcp-enabled"
              aria-label={t('mcp.enableLabel')}
              checked={mcpEnabled}
              disabled={mcpEnvOverride}
              onCheckedChange={onToggleEnabled}
            />
          </div>

          {hasUnsavedChanges ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{t('mcp.unsavedHint')}</span>
            </div>
          ) : !mcpEnabledSaved ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg bg-secondary/55 px-3 py-2 text-xs text-muted-foreground"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{t('mcp.disabled404Hint')}</span>
            </div>
          ) : null}
        </div>

        <Separator className="bg-border/50" />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="mcp-endpoint-url">{t('mcp.endpointLabel')}</Label>
            {tunnelPublicUrl ? (
              <div
                className="inline-flex rounded-lg bg-secondary/70 p-0.5 text-xs"
                role="group"
                aria-label={t('mcp.endpointSourceAria')}
              >
                <button
                  type="button"
                  onClick={() => setEndpointSource('current')}
                  className={cn(
                    'rounded-md px-2.5 py-1 transition-colors',
                    effectiveSource === 'current'
                      ? 'bg-background font-medium text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('mcp.sourceCurrent')}
                </button>
                <button
                  type="button"
                  onClick={() => setEndpointSource('tunnel')}
                  className={cn(
                    'rounded-md px-2.5 py-1 transition-colors',
                    effectiveSource === 'tunnel'
                      ? 'bg-background font-medium text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('mcp.sourceTunnel')}
                </button>
              </div>
            ) : null}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="mcp-endpoint-url"
              readOnly
              value={endpointUrl}
              className="border-transparent bg-secondary/50 font-mono text-xs shadow-none"
            />
            <Button
              type="button"
              variant="secondary"
              className="h-9 shrink-0 gap-1.5"
              onClick={() => void handleCopyUrl()}
            >
              {urlCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {urlCopied ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {effectiveSource === 'tunnel'
              ? t('mcp.endpointTunnelHint')
              : t('mcp.endpointCurrentHint')}
          </p>
        </div>

        <Separator className="bg-border/50" />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="mcp-readonly-token">{t('mcp.tokenLabel')}</Label>
            <span className="text-xs text-muted-foreground">
              {tokenEnvOverride ? t('mcp.tokenEnvHint') : t('mcp.tokenScopeHint')}
            </span>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="mcp-readonly-token"
              type={tokenVisible ? 'text' : 'password'}
              readOnly
              value={tokenLoading ? '' : mcpToken}
              placeholder={
                tokenLoading ? t('common.loading') : t('settings.tokenNotLoaded')
              }
              className="border-transparent bg-secondary/50 font-mono text-xs shadow-none"
            />
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="h-9 w-9"
                disabled={!mcpToken}
                onClick={() => setTokenVisible((v) => !v)}
                aria-label={
                  tokenVisible ? t('settings.hideToken') : t('settings.showToken')
                }
                title={
                  tokenVisible ? t('settings.hideToken') : t('settings.showToken')
                }
              >
                {tokenVisible ? (
                  <EyeOff className="size-3.5" />
                ) : (
                  <Eye className="size-3.5" />
                )}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="h-9 gap-1.5"
                disabled={!mcpToken}
                onClick={() => void handleCopyToken()}
              >
                {tokenCopied ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {tokenCopied ? t('common.copied') : t('common.copy')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="h-9 gap-1.5"
                disabled={tokenLoading || tokenRotating || tokenEnvOverride}
                onClick={() => setConfirmRotate(true)}
                title={tokenEnvOverride ? t('mcp.tokenEnvHint') : undefined}
              >
                <RefreshCw
                  className={cn('size-3.5', tokenRotating && 'animate-spin')}
                />
                {t('settings.regenerate')}
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t('mcp.tokenIsolationHelp')}</p>
        </div>

        <Separator className="bg-border/50" />

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>{t('mcp.clientConfigLabel')}</Label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Switch
                aria-label={t('mcp.includeTokenToggle')}
                checked={includeRealToken}
                disabled={!mcpToken}
                onCheckedChange={setIncludeRealToken}
              />
              <span>{t('mcp.includeTokenToggle')}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex flex-wrap gap-0.5 rounded-[10px] bg-secondary/70 p-1"
              role="tablist"
              aria-label={t('mcp.clientConfigLabel')}
            >
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.key}
                  onClick={() => {
                    setActiveTab(tab.key)
                    setSnippetCopied(false)
                  }}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs transition-colors',
                    activeTab === tab.key
                      ? 'bg-background font-medium text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => void handleCopySnippet()}
            >
              {snippetCopied ? (
                <Check className="size-3.5" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {snippetCopied ? t('common.copied') : t('mcp.copyConfig')}
            </Button>
          </div>

          <pre className="max-w-full overflow-x-auto rounded-xl bg-secondary/50 p-3.5 font-mono text-[11.5px] leading-relaxed text-foreground">
            <code>{snippetText}</code>
          </pre>

          <p className="text-xs text-muted-foreground">
            {activeTab === 'cursor'
              ? t('mcp.tabCursorHint', { url: endpointUrl })
              : activeTab === 'claudeDesktop'
                ? t('mcp.tabClaudeDesktopHint')
                : activeTab === 'codex'
                  ? t('mcp.tabCodexHint')
                  : t('mcp.tabCurlHint')}
          </p>
        </div>
      </CollapsibleSettingsCard>

      <ConfirmDialog
        open={confirmRotate}
        onOpenChange={setConfirmRotate}
        title={t('mcp.rotateTitle')}
        description={t('mcp.rotateDesc')}
        confirmLabel={t('settings.rotateConfirm')}
        variant="destructive"
        busy={tokenRotating}
        onConfirm={handleRotateToken}
      />
    </>
  )
}
