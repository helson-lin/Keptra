import { useState } from 'react'
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
} from 'lucide-react'

import { CollapsibleSettingsCard } from '@/components/settings/CollapsibleSettingsCard'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { useToast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { copyClipboardText } from '@/lib/clipboard'
import { useI18n } from '@/lib/i18n'

export function PluginSettingsCard({
  pluginToken,
  tokenLoading,
  onTokenChange,
  open,
  onToggle,
}: {
  pluginToken: string
  tokenLoading: boolean
  onTokenChange: (token: string) => void
  open: boolean
  onToggle: () => void
}) {
  const toast = useToast()
  const { t } = useI18n()
  const [tokenVisible, setTokenVisible] = useState(false)
  const [tokenRotating, setTokenRotating] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)
  const [tokenCopied, setTokenCopied] = useState(false)

  const copyPluginToken = async () => {
    if (!pluginToken) return
    const ok = await copyClipboardText(pluginToken)
    if (ok) {
      setTokenCopied(true)
      toast.success(t('settings.tokenCopied'))
      window.setTimeout(() => setTokenCopied(false), 1800)
    } else {
      toast.error(t('settings.tokenCopyFailed'))
    }
  }

  const rotatePluginToken = async () => {
    setTokenRotating(true)
    try {
      const { token } = await api.rotateApiToken()
      onTokenChange(token)
      setTokenVisible(true)
      setTokenCopied(false)
      setConfirmRotate(false)
      toast.success(t('settings.tokenRotated'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('settings.tokenRotateFailed'))
    } finally {
      setTokenRotating(false)
    }
  }

  return (
    <>
      <CollapsibleSettingsCard
        id="plugin"
        title={t('settings.pluginTitle')}
        description={t('settings.pluginDesc')}
        icon={<KeyRound className="size-4" />}
        open={open}
        onToggle={onToggle}
        summary={
          <span className="inline-flex items-center gap-1.5 text-xs text-subtle">
            <span
              className={
                pluginToken
                  ? 'size-1.5 rounded-full bg-emerald-500'
                  : 'size-1.5 rounded-full bg-muted-foreground/45'
              }
              aria-hidden="true"
            />
            <span>
              {tokenLoading
                ? t('common.loading')
                : pluginToken
                  ? t('settings.tokenReady')
                  : t('settings.tokenNotLoaded')}
            </span>
          </span>
        }
      >
        <div className="flex flex-col gap-3 rounded-xl bg-secondary/45 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium">Keptra Saver</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t('settings.extensionDesc')}
            </p>
          </div>
          <Button asChild variant="secondary" className="h-9 shrink-0 gap-1.5 bg-background/80 hover:bg-background">
            <a href={api.pluginDownloadUrl()} download>
              <Download />
              {t('settings.downloadPlugin')}
            </a>
          </Button>
        </div>

        <Separator className="bg-border/50" />

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="plugin-api-token">{t('settings.pluginTokenLabel')}</Label>
            <span className="text-xs text-muted-foreground">
              {t('settings.tokenPrivateHint')}
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
            <Input
              id="plugin-api-token"
              type={tokenVisible ? 'text' : 'password'}
              value={tokenLoading ? t('common.loading') : pluginToken}
              readOnly
              className="min-w-0 flex-1 border-transparent bg-secondary/50 font-mono text-xs shadow-none"
            />
            <div className="flex shrink-0 gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={() => setTokenVisible((visible) => !visible)}
                disabled={tokenLoading || !pluginToken}
                aria-label={tokenVisible ? t('settings.hideToken') : t('settings.showToken')}
                title={tokenVisible ? t('settings.hideToken') : t('settings.showToken')}
              >
                {tokenVisible ? <EyeOff /> : <Eye />}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="h-9 gap-1.5"
                onClick={() => void copyPluginToken()}
                disabled={tokenLoading || !pluginToken}
              >
                {tokenCopied ? <Check /> : <Copy />}
                {tokenCopied ? t('common.copied') : t('common.copy')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="h-9 gap-1.5"
                onClick={() => setConfirmRotate(true)}
                disabled={tokenLoading || tokenRotating}
              >
                <RefreshCw className={tokenRotating ? 'animate-spin' : undefined} />
                {t('settings.regenerate')}
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('settings.pluginTokenNote')}
          </p>
        </div>
      </CollapsibleSettingsCard>

      <ConfirmDialog
        open={confirmRotate}
        onOpenChange={setConfirmRotate}
        title={t('settings.rotateTitle')}
        description={t('settings.rotateDesc')}
        confirmLabel={t('settings.rotateConfirm')}
        variant="destructive"
        busy={tokenRotating}
        onConfirm={rotatePluginToken}
      />
    </>
  )
}
