import { useState } from 'react'
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Plug,
  Server,
  Unplug,
} from 'lucide-react'

import { KeptraLogo } from '@/components/agndex/logo'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useI18n } from '@/lib/i18n'
import {
  clearDesktopConnection,
  loadDesktopConnection,
  saveDesktopConnection,
  testDesktopConnection,
} from '@/lib/runtime'

interface ServerConnectFormProps {
  onConnected: () => void
  onDisconnect?: () => void
  showDisconnect?: boolean
}

function ServerConnectForm({
  onConnected,
  onDisconnect,
  showDisconnect = false,
}: ServerConnectFormProps) {
  const { t } = useI18n()
  const existing = loadDesktopConnection()
  const [serverUrl, setServerUrl] = useState(
    existing?.serverUrl ?? 'http://127.0.0.1:8765',
  )
  const [apiToken, setApiToken] = useState(existing?.apiToken ?? '')
  const [showToken, setShowToken] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setTesting(true)
    try {
      const result = await testDesktopConnection(serverUrl, apiToken)
      if (!result.ok) {
        setError(result.error || t('desktop.connectFailed'))
        return
      }
      saveDesktopConnection({
        serverUrl: result.serverUrl,
        apiToken,
      })
      onConnected()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('desktop.connectFailed'))
    } finally {
      setTesting(false)
    }
  }

  const handleDisconnect = () => {
    clearDesktopConnection()
    onDisconnect?.()
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="desktop-server-url" className="text-xs font-medium">
          {t('desktop.serverUrlLabel')}
        </Label>
        <div className="relative">
          <Server className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="desktop-server-url"
            type="url"
            required
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="https://keptra.example.com"
            autoComplete="url"
            className="h-10 rounded-[10px] pl-9 text-sm"
          />
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t('desktop.serverUrlHint')}
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="desktop-api-token" className="text-xs font-medium">
          {t('desktop.apiTokenLabel')}
        </Label>
        <div className="relative">
          <Input
            id="desktop-api-token"
            type={showToken ? 'text' : 'password'}
            value={apiToken}
            onChange={(e) => setApiToken(e.target.value)}
            placeholder="xb_..."
            autoComplete="off"
            className="h-10 rounded-[10px] pr-10 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => setShowToken((v) => !v)}
            aria-label={showToken ? t('settings.hideToken') : t('settings.showToken')}
            className="absolute top-1/2 right-2.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
          >
            {showToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </button>
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          {t('desktop.apiTokenHint')}
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 pt-1">
        {showDisconnect ? (
          <Button
            type="button"
            variant="outline"
            onClick={handleDisconnect}
            disabled={testing}
            className="mr-auto rounded-[9px]"
          >
            <Unplug className="size-3.5" />
            <span>{t('desktop.disconnect')}</span>
          </Button>
        ) : null}

        <Button
          type="submit"
          disabled={testing}
          className="rounded-[9px] px-5"
        >
          {testing ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Plug className="size-3.5" />
          )}
          <span>{testing ? t('desktop.connecting') : t('desktop.connectBtn')}</span>
        </Button>
      </div>
    </form>
  )
}

/** Full-screen onboarding view when Tauri desktop has no configured / valid server. */
export function ServerConnectScreen({
  onConnected,
}: {
  onConnected: () => void
}) {
  const { t } = useI18n()

  return (
    <div className="agndex-dashboard spatial-stage flex min-h-svh w-full items-center justify-center p-6 text-foreground">
      <div className="spatial-glass-strong w-full max-w-md rounded-[18px] p-6 sm:p-7">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-[10px] bg-primary text-primary-foreground">
            <KeptraLogo className="size-5" />
          </span>
          <div>
            <h1 className="text-[16px] font-semibold leading-tight text-foreground">
              {t('desktop.connectTitle')}
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t('desktop.connectSubtitle')}
            </p>
          </div>
        </div>

        <ServerConnectForm onConnected={onConnected} />
      </div>
    </div>
  )
}

/** Modal dialog for switching or updating the remote Keptra server inside the desktop app. */
export function ServerConnectModal({
  open,
  onOpenChange,
  onConnected,
  onDisconnect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConnected: () => void
  onDisconnect: () => void
}) {
  const { t } = useI18n()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="agndex-dashboard sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('desktop.switchServer')}</DialogTitle>
          <DialogDescription>{t('desktop.connectSubtitle')}</DialogDescription>
        </DialogHeader>
        <ServerConnectForm
          showDisconnect
          onConnected={() => {
            onConnected()
            onOpenChange(false)
          }}
          onDisconnect={() => {
            onDisconnect()
            onOpenChange(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
