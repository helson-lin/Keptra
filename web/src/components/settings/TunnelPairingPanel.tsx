import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, QrCode } from 'lucide-react'
import QRCode from 'qrcode'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { copyClipboardText } from '@/lib/clipboard'
import { useI18n } from '@/lib/i18n'

export function TunnelPairingPanel({
  lanUrl,
  publicUrl,
  pluginToken,
}: {
  lanUrl: string
  publicUrl: string
  pluginToken: string
}) {
  const toast = useToast()
  const { t } = useI18n()
  const [includeLan, setIncludeLan] = useState(true)
  const [includeRemote, setIncludeRemote] = useState(true)
  const [includeToken, setIncludeToken] = useState(true)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [pairCopied, setPairCopied] = useState(false)

  const pairingUrl = useMemo(() => {
    const primary = includeLan
      ? lanUrl
      : includeRemote && publicUrl
        ? publicUrl
        : lanUrl
    const remote =
      includeLan && includeRemote && publicUrl && publicUrl !== primary
        ? publicUrl
        : ''
    const params = new URLSearchParams()
    params.set('name', 'Keptra')
    if (primary) params.set('url', primary)
    if (remote) params.set('remote', remote)
    if (includeToken && pluginToken) params.set('token', pluginToken)
    return `keptra://connect?${params.toString()}`
  }, [includeLan, includeRemote, includeToken, lanUrl, publicUrl, pluginToken])

  useEffect(() => {
    let alive = true
    QRCode.toDataURL(pairingUrl, {
      width: 176,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0D0D0F', light: '#FFFFFF' },
    })
      .then((data) => {
        if (alive) setQrDataUrl(data)
      })
      .catch(() => {
        if (alive) setQrDataUrl('')
      })
    return () => {
      alive = false
    }
  }, [pairingUrl])

  const handleCopyPairingUrl = async () => {
    const ok = await copyClipboardText(pairingUrl)
    if (ok) {
      setPairCopied(true)
      toast.success(t('tunnel.pairCopied'))
      window.setTimeout(() => setPairCopied(false), 1800)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <QrCode className="size-4 text-muted-foreground" />
        <span className="text-sm font-medium">{t('tunnel.pairingTitle')}</span>
        <span className="text-xs text-muted-foreground">
          {t('tunnel.pairingSubtitle')}
        </span>
      </div>

      <div className="flex flex-col gap-4 rounded-xl bg-secondary/45 p-4 sm:flex-row sm:items-center">
        <div className="flex shrink-0 items-center justify-center self-center rounded-lg bg-white p-2 shadow-xs">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt={t('tunnel.qrAlt')} className="size-36" />
          ) : (
            <div className="flex size-36 items-center justify-center text-xs text-muted-foreground">
              {t('tunnel.generatingQr')}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeLan}
                onChange={(e) => setIncludeLan(e.target.checked)}
                className="accent-primary"
              />
              <span>{t('tunnel.includeLan')}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeRemote}
                disabled={!publicUrl}
                onChange={(e) => setIncludeRemote(e.target.checked)}
                className="accent-primary"
              />
              <span className={!publicUrl ? 'text-muted-foreground' : undefined}>
                {t('tunnel.includeRemote')}
                {!publicUrl ? t('tunnel.notStartedSuffix') : ''}
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeToken}
                disabled={!pluginToken}
                onChange={(e) => setIncludeToken(e.target.checked)}
                className="accent-primary"
              />
              <span>{t('tunnel.includeToken')}</span>
            </label>
          </div>

          <div className="space-y-1 font-mono text-[11px] text-muted-foreground">
            {includeLan ? (
              <div className="truncate">
                {t('tunnel.lanPrefix')} {lanUrl}
              </div>
            ) : null}
            {includeRemote && publicUrl ? (
              <div className="truncate">
                {t('tunnel.tunnelPrefix')} {publicUrl}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 gap-1.5 bg-background/80 hover:bg-background"
              onClick={() => void handleCopyPairingUrl()}
            >
              {pairCopied ? (
                <Check className="size-3.5" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {pairCopied ? t('tunnel.copiedPairLink') : t('tunnel.copyPairLink')}
            </Button>
            <span className="text-[11px] text-muted-foreground">
              {t('tunnel.pairingHelp')}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
