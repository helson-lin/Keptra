import { useEffect, useMemo, useState } from 'react'
import {
  ChevronsDownUp,
  ChevronsUpDown,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'

import { CollapsibleSettingsCard } from '@/components/settings/CollapsibleSettingsCard'
import { McpSettingsCard } from '@/components/settings/McpSettingsCard'
import { PaletteMaintenanceSection } from '@/components/settings/PaletteMaintenanceSection'
import { PluginSettingsCard } from '@/components/settings/PluginSettingsCard'
import { TunnelSettingsCard } from '@/components/settings/TunnelSettingsCard'
import { VlmSettingsCard } from '@/components/settings/VlmSettingsCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import type { Settings, VlmTagMode } from '@/lib/types'
import { cn } from '@/lib/utils'

type SectionKey = 'download' | 'autoTag' | 'vlm' | 'mcp' | 'tunnel' | 'plugin'

const OPEN_SECTIONS_STORAGE_KEY = 'keptra_settings_open_sections_v1'
const DEFAULT_OPEN_SECTIONS: Record<SectionKey, boolean> = {
  download: true,
  autoTag: false,
  vlm: false,
  mcp: false,
  tunnel: true,
  plugin: false,
}

function loadOpenSections(): Record<SectionKey, boolean> {
  try {
    const raw = window.localStorage.getItem(OPEN_SECTIONS_STORAGE_KEY)
    if (!raw) return DEFAULT_OPEN_SECTIONS
    const parsed = JSON.parse(raw) as Partial<Record<SectionKey, boolean>>
    return {
      download:
        typeof parsed.download === 'boolean'
          ? parsed.download
          : DEFAULT_OPEN_SECTIONS.download,
      autoTag:
        typeof parsed.autoTag === 'boolean'
          ? parsed.autoTag
          : DEFAULT_OPEN_SECTIONS.autoTag,
      vlm:
        typeof parsed.vlm === 'boolean'
          ? parsed.vlm
          : DEFAULT_OPEN_SECTIONS.vlm,
      mcp:
        typeof parsed.mcp === 'boolean'
          ? parsed.mcp
          : DEFAULT_OPEN_SECTIONS.mcp,
      tunnel:
        typeof parsed.tunnel === 'boolean'
          ? parsed.tunnel
          : DEFAULT_OPEN_SECTIONS.tunnel,
      plugin:
        typeof parsed.plugin === 'boolean'
          ? parsed.plugin
          : DEFAULT_OPEN_SECTIONS.plugin,
    }
  } catch {
    return DEFAULT_OPEN_SECTIONS
  }
}

export function SettingsPage({
  settings,
  onSave,
  busy,
}: {
  settings: Settings | null
  onSave: (patch: Record<string, unknown>) => Promise<void> | void
  busy: boolean
}) {
  const toast = useToast()
  const { t } = useI18n()
  const origConc = String(settings?.concurrent_downloads ?? settings?.concurrency ?? 2)
  const origHeight = String(settings?.max_height ?? 0)
  const origAutoTag = Boolean(settings?.auto_tag)
  const origPublicAuth = Boolean(settings?.public_require_auth)
  const origLlmBaseUrl = String(settings?.llm_base_url ?? '')
  const origLlmApiKey = String(settings?.llm_api_key ?? '')
  const origLlmModel = String(settings?.llm_model ?? '')
  const origVlmAuto = Boolean(settings?.vlm_auto_analyze)
  const origVlmSparse = Boolean(settings?.vlm_only_sparse_text)
  const origVlmTagMode = (settings?.vlm_tag_mode ?? 'existing_only') as VlmTagMode
  const origMcpEnabled = Boolean(settings?.mcp_enabled)
  const mcpEnvOverride = Boolean(settings?.mcp_env_override)
  const settingsSig = [
    origConc,
    origHeight,
    origAutoTag,
    origPublicAuth,
    origLlmBaseUrl,
    origLlmApiKey,
    origLlmModel,
    origVlmAuto,
    origVlmSparse,
    origVlmTagMode,
    origMcpEnabled,
    mcpEnvOverride,
  ].join(':')

  const [draft, setDraft] = useState<{
    sig: string
    concurrency?: string
    maxHeight?: string
    autoTag?: boolean
    publicRequireAuth?: boolean
    llmBaseUrl?: string
    llmApiKey?: string
    llmModel?: string
    vlmAutoAnalyze?: boolean
    vlmOnlySparseText?: boolean
    vlmTagMode?: VlmTagMode
    mcpEnabled?: boolean
  }>({ sig: '' })

  const activeDraft = draft.sig === settingsSig ? draft : null
  const concurrency = activeDraft?.concurrency ?? origConc
  const maxHeight = activeDraft?.maxHeight ?? origHeight
  const autoTag = activeDraft?.autoTag ?? origAutoTag
  const publicRequireAuth = activeDraft?.publicRequireAuth ?? origPublicAuth
  const llmBaseUrl = activeDraft?.llmBaseUrl ?? origLlmBaseUrl
  const llmApiKey = activeDraft?.llmApiKey ?? origLlmApiKey
  const llmModel = activeDraft?.llmModel ?? origLlmModel
  const vlmAutoAnalyze = activeDraft?.vlmAutoAnalyze ?? origVlmAuto
  const vlmOnlySparseText = activeDraft?.vlmOnlySparseText ?? origVlmSparse
  const vlmTagMode = activeDraft?.vlmTagMode ?? origVlmTagMode
  const mcpEnabled = activeDraft?.mcpEnabled ?? origMcpEnabled

  const setConcurrency = (value: string) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), concurrency: value }))
  const setMaxHeight = (value: string) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), maxHeight: value }))
  const setAutoTag = (value: boolean) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), autoTag: value }))
  const setPublicRequireAuth = (value: boolean) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), publicRequireAuth: value }))
  const setLlmBaseUrl = (value: string) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), llmBaseUrl: value }))
  const setLlmApiKey = (value: string) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), llmApiKey: value }))
  const setLlmModel = (value: string) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), llmModel: value }))
  const setVlmAutoAnalyze = (value: boolean) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), vlmAutoAnalyze: value }))
  const setVlmOnlySparseText = (value: boolean) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), vlmOnlySparseText: value }))
  const setVlmTagMode = (value: VlmTagMode) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), vlmTagMode: value }))
  const setMcpEnabled = (value: boolean) =>
    setDraft((prev) => ({ ...(prev.sig === settingsSig ? prev : { sig: settingsSig }), mcpEnabled: value }))

  const [rules, setRules] = useState('')
  const [savedRules, setSavedRules] = useState('')
  const [rulesDirty, setRulesDirty] = useState(false)
  const [rulesError, setRulesError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [pluginToken, setPluginToken] = useState('')
  const [tokenLoading, setTokenLoading] = useState(true)
  const [tunnelPublicUrl, setTunnelPublicUrl] = useState<string | null>(null)
  const [openSections, setOpenSections] =
    useState<Record<SectionKey, boolean>>(loadOpenSections)

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      try {
        window.localStorage.setItem(
          OPEN_SECTIONS_STORAGE_KEY,
          JSON.stringify(next),
        )
      } catch {
        /* ignore storage error */
      }
      return next
    })
  }

  const allExpanded = Object.values(openSections).every(Boolean)

  const toggleAllSections = () => {
    const target = !allExpanded
    const next: Record<SectionKey, boolean> = {
      download: target,
      autoTag: target,
      vlm: target,
      mcp: target,
      tunnel: target,
      plugin: target,
    }
    setOpenSections(next)
    try {
      window.localStorage.setItem(
        OPEN_SECTIONS_STORAGE_KEY,
        JSON.stringify(next),
      )
    } catch {
      /* ignore storage error */
    }
  }

  useEffect(() => {
    let alive = true
    api
      .rules()
      .then((res) => {
        if (!alive) return
        const pretty = JSON.stringify(res, null, 2)
        setRules(pretty)
        setSavedRules(pretty)
        setRulesDirty(false)
        setRulesError(null)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    api
      .apiToken()
      .then(({ token }) => {
        if (alive) setPluginToken(token)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setTokenLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const vlmDirty = useMemo(() => {
    if (!settings) return false
    return (
      llmBaseUrl !== origLlmBaseUrl ||
      llmApiKey !== origLlmApiKey ||
      llmModel !== origLlmModel ||
      vlmAutoAnalyze !== origVlmAuto ||
      vlmOnlySparseText !== origVlmSparse ||
      vlmTagMode !== origVlmTagMode
    )
  }, [
    settings,
    llmBaseUrl,
    origLlmBaseUrl,
    llmApiKey,
    origLlmApiKey,
    llmModel,
    origLlmModel,
    vlmAutoAnalyze,
    origVlmAuto,
    vlmOnlySparseText,
    origVlmSparse,
    vlmTagMode,
    origVlmTagMode,
  ])

  const mcpDirty = Boolean(settings && mcpEnabled !== origMcpEnabled)

  const settingsDirty = useMemo(() => {
    if (!settings) return false
    return (
      concurrency !== origConc ||
      maxHeight !== origHeight ||
      autoTag !== origAutoTag ||
      publicRequireAuth !== origPublicAuth ||
      vlmDirty ||
      mcpDirty
    )
  }, [
    settings,
    concurrency,
    origConc,
    maxHeight,
    origHeight,
    autoTag,
    origAutoTag,
    publicRequireAuth,
    origPublicAuth,
    vlmDirty,
    mcpDirty,
  ])

  const isDirty = settingsDirty || rulesDirty

  const formatRulesJson = () => {
    try {
      const parsed = JSON.parse(rules)
      setRules(JSON.stringify(parsed, null, 2))
      setRulesError(null)
    } catch {
      setRulesError(t('settings.rulesInvalidJsonFormat'))
    }
  }

  const resetChanges = () => {
    setDraft({ sig: '' })
    setRules(savedRules)
    setRulesDirty(false)
    setRulesError(null)
    setSaveError(null)
  }

  const handleSave = async () => {
    setRulesError(null)
    setSaveError(null)
    if (rulesDirty) {
      let parsed: unknown
      try {
        parsed = JSON.parse(rules)
      } catch {
        setRulesError(t('settings.rulesInvalidJson'))
        setOpenSections((prev) => ({ ...prev, autoTag: true }))
        return
      }
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        !('categories' in parsed)
      ) {
        setRulesError(t('settings.rulesMissingCategories'))
        setOpenSections((prev) => ({ ...prev, autoTag: true }))
        return
      }
      try {
        await api.saveRules(parsed)
        const pretty = JSON.stringify(parsed, null, 2)
        setRules(pretty)
        setSavedRules(pretty)
        setRulesDirty(false)
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('settings.rulesSaveFailed')
        setRulesError(msg)
        toast.error(msg)
        return
      }
    }
    const parsedConcurrency = Number(concurrency)
    const parsedMaxHeight = Number(maxHeight)
    try {
      await onSave({
        concurrent_downloads: Number.isFinite(parsedConcurrency)
          ? Math.max(1, Math.min(8, Math.trunc(parsedConcurrency)))
          : 1,
        max_height: Number.isFinite(parsedMaxHeight)
          ? Math.max(0, Math.trunc(parsedMaxHeight))
          : 0,
        auto_tag: autoTag,
        public_require_auth: publicRequireAuth,
        llm_base_url: llmBaseUrl.trim(),
        llm_api_key: llmApiKey.trim(),
        llm_model: llmModel.trim(),
        vlm_auto_analyze: vlmAutoAnalyze,
        vlm_only_sparse_text: vlmOnlySparseText,
        vlm_tag_mode: vlmTagMode,
        mcp_enabled: mcpEnabled,
      })
      toast.success(t('settings.saved'))
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('settings.saveFailed')
      setSaveError(msg)
      toast.error(msg)
    }
  }

  const cookiesPresent = settings?.cookies_present
  const categoryCount = useMemo(() => {
    try {
      const parsed = JSON.parse(rules) as { categories?: Record<string, unknown> }
      return parsed?.categories ? Object.keys(parsed.categories).length : 0
    } catch {
      return 0
    }
  }, [rules])

  return (
    <div className="grid w-full gap-4 pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight">{t('settings.title')}</h1>
          <p className="mt-0.5 text-pretty text-[13px] leading-relaxed text-muted-foreground">
            {t('settings.subtitle')}
          </p>
        </div>
        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2.5 mr-auto h-9 gap-1.5 text-muted-foreground hover:text-foreground sm:ml-0 sm:mr-0"
            onClick={toggleAllSections}
          >
            {allExpanded ? (
              <ChevronsDownUp className="size-3.5" />
            ) : (
              <ChevronsUpDown className="size-3.5" />
            )}
            {allExpanded ? t('settings.collapseAll') : t('settings.expandAll')}
          </Button>
          {isDirty ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5"
              disabled={busy}
              onClick={resetChanges}
            >
              <RotateCcw className="size-3.5" />
              {t('common.reset')}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant={isDirty ? 'default' : 'secondary'}
            className={cn(
              'h-9 gap-1.5',
              !isDirty && 'border border-border text-muted-foreground',
            )}
            disabled={!isDirty || busy}
            onClick={() => void handleSave()}
          >
            <Save className="size-3.5" />
            {busy ? t('common.saving') : t('settings.saveSettings')}
          </Button>
        </div>
      </div>

      <CollapsibleSettingsCard
        id="download"
        title={t('settings.downloadTitle')}
        description={t('settings.downloadDesc')}
        icon={<SlidersHorizontal className="size-4" />}
        open={openSections.download}
        onToggle={() => toggleSection('download')}
        summary={
          <span className="inline-flex flex-wrap items-center gap-1.5 font-mono text-[11.5px] tabular-nums text-subtle">
            <span>{t('settings.concurrencyBadge', { n: concurrency })}</span>
            <span aria-hidden="true">·</span>
            <span>{Number(maxHeight) > 0 ? `${maxHeight}p` : t('settings.originalQuality')}</span>
            <span aria-hidden="true">·</span>
            <span>
              {cookiesPresent
                ? t('settings.cookieBadgeConfigured')
                : t('settings.cookieBadgeMissing')}
            </span>
          </span>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="set-conc">{t('settings.concurrencyLabel')}</Label>
            <Input
              id="set-conc"
              type="number"
              min={1}
              max={8}
              value={concurrency}
              onChange={(e) => setConcurrency(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t('settings.concurrencyHelp')}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="set-h">{t('settings.maxHeightLabel')}</Label>
            <Input
              id="set-h"
              type="number"
              min={0}
              value={maxHeight}
              onChange={(e) => setMaxHeight(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t('settings.maxHeightHelp')}
            </p>
          </div>
        </div>

        <Separator className="bg-border/50" />

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <Label className="text-sm">{t('settings.xCookiesLabel')}</Label>
            <Badge variant="secondary" className="font-normal">
              {cookiesPresent ? t('settings.cookieConfigured') : t('settings.cookieMissing')}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('settings.xCookiesHelpBefore')}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px]">config/cookies.txt</code>
            {t('settings.xCookiesHelpAfter')}
          </p>
        </div>

        <Separator className="bg-border/50" />

        <PaletteMaintenanceSection active={openSections.download} />
      </CollapsibleSettingsCard>

      <CollapsibleSettingsCard
        id="autoTag"
        title={t('settings.autoTagTitle')}
        description={t('settings.autoTagDesc')}
        icon={<Sparkles className="size-4" />}
        open={openSections.autoTag}
        onToggle={() => toggleSection('autoTag')}
        summary={
          <span className="inline-flex items-center gap-1.5 text-xs text-subtle">
            <span
              className={cn(
                'size-1.5 rounded-full',
                autoTag ? 'bg-emerald-500' : 'bg-muted-foreground/45',
              )}
              aria-hidden="true"
            />
            <span>{autoTag ? t('settings.enabled') : t('settings.disabled')}</span>
            {categoryCount > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11.5px] tabular-nums">
                  {t('settings.categoriesCount', { count: categoryCount })}
                </span>
              </>
            ) : null}
          </span>
        }
      >
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <Label htmlFor="set-autotag" className="text-sm">
              {t('settings.enableAutoTag')}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t('settings.enableAutoTagDesc')}
            </p>
          </div>
          <Switch
            id="set-autotag"
            aria-label={t('settings.enableAutoTag')}
            checked={autoTag}
            onCheckedChange={setAutoTag}
          />
        </div>

        <Separator className="bg-border/50" />

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="set-rules">{t('settings.rulesLabel')}</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={formatRulesJson}
            >
              {t('settings.formatJson')}
            </Button>
          </div>
          <Textarea
            id="set-rules"
            rows={12}
            value={rules}
            onChange={(e) => {
              setRules(e.target.value)
              setRulesDirty(e.target.value !== savedRules)
              setRulesError(null)
            }}
            placeholder='{"version": 1, "categories": {"AI": {"color": "#8b5cf6", "keywords": ["llm"]}}}'
            className="field-sizing-fixed min-h-[280px] max-h-[520px] resize-y font-mono text-xs leading-6"
          />
          {rulesError ? (
            <p role="alert" className="text-xs text-destructive">
              {rulesError}
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Sparkles className="size-3.5 shrink-0" />
              {t('settings.rulesHint')}
            </p>
          )}
        </div>
      </CollapsibleSettingsCard>

      <VlmSettingsCard
        baseUrl={llmBaseUrl}
        apiKey={llmApiKey}
        model={llmModel}
        autoAnalyze={vlmAutoAnalyze}
        onlySparseText={vlmOnlySparseText}
        tagMode={vlmTagMode}
        vlmConfigured={Boolean(settings?.vlm_configured)}
        hasUnsavedVlmChanges={vlmDirty}
        onBaseUrl={setLlmBaseUrl}
        onApiKey={setLlmApiKey}
        onModel={setLlmModel}
        onAutoAnalyze={setVlmAutoAnalyze}
        onOnlySparseText={setVlmOnlySparseText}
        onTagMode={setVlmTagMode}
        open={openSections.vlm}
        onToggle={() => toggleSection('vlm')}
      />

      <McpSettingsCard
        mcpEnabled={mcpEnabled}
        mcpEnabledSaved={origMcpEnabled}
        mcpEnvOverride={mcpEnvOverride}
        hasUnsavedChanges={mcpDirty}
        tunnelPublicUrl={tunnelPublicUrl}
        onToggleEnabled={setMcpEnabled}
        open={openSections.mcp}
        onToggle={() => toggleSection('mcp')}
      />

      <TunnelSettingsCard
        pluginToken={pluginToken}
        publicRequireAuth={publicRequireAuth}
        onTogglePublicRequireAuth={setPublicRequireAuth}
        onPublicUrlChange={setTunnelPublicUrl}
        open={openSections.tunnel}
        onToggle={() => toggleSection('tunnel')}
      />

      <PluginSettingsCard
        pluginToken={pluginToken}
        tokenLoading={tokenLoading}
        onTokenChange={setPluginToken}
        open={openSections.plugin}
        onToggle={() => toggleSection('plugin')}
      />

      {isDirty || saveError ? (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-md">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span
              className={cn(
                'size-2 shrink-0 rounded-full',
                saveError ? 'bg-destructive' : 'bg-primary',
              )}
            />
            <span
              className={cn(
                'truncate',
                saveError ? 'text-destructive' : 'text-foreground',
              )}
            >
              {saveError ?? t('settings.unsavedChanges')}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isDirty ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 gap-1.5"
                disabled={busy}
                onClick={resetChanges}
              >
                <RotateCcw className="size-3.5" />
                {t('common.reset')}
              </Button>
            ) : null}
            <Button
              size="sm"
              className="h-9 gap-1.5"
              disabled={!isDirty || busy}
              onClick={() => void handleSave()}
            >
              <Save className="size-3.5" />
              {busy ? t('common.saving') : t('settings.saveSettings')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
