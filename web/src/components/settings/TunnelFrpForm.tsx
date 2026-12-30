import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/lib/i18n'
import type { TunnelConfig } from '@/lib/types'
import { cn } from '@/lib/utils'

export function TunnelFrpForm({
  draft,
  onPatch,
}: {
  draft: TunnelConfig
  onPatch: <K extends keyof TunnelConfig>(key: K, value: TunnelConfig[K]) => void
}) {
  const { t } = useI18n()

  return (
    <div className="space-y-3.5 rounded-xl border border-border/80 bg-secondary/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex h-8 items-center rounded-full border border-border bg-secondary p-0.5">
          {(
            [
              { key: 'form', label: t('tunnel.frpForm') },
              { key: 'toml', label: t('tunnel.frpToml') },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => onPatch('frp_mode', m.key)}
              className={cn(
                'inline-flex h-7 items-center rounded-full px-3 text-xs font-medium transition-colors',
                draft.frp_mode === m.key
                  ? 'bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          {t('tunnel.frpMapBefore')}
          <code className="font-mono">127.0.0.1:{draft.local_port}</code>
          {t('tunnel.frpMapAfter')}
        </span>
      </div>

      {draft.frp_mode === 'form' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="frp-addr" className="text-xs">
              {t('tunnel.frpAddrLabel')}
            </Label>
            <Input
              id="frp-addr"
              value={draft.frp_server_addr}
              onChange={(e) => onPatch('frp_server_addr', e.target.value)}
              placeholder={t('tunnel.frpAddrPlaceholder')}
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="frp-port" className="text-xs">
              {t('tunnel.frpPortLabel')}
            </Label>
            <Input
              id="frp-port"
              type="number"
              min={1}
              max={65535}
              value={String(draft.frp_server_port)}
              onChange={(e) =>
                onPatch('frp_server_port', Number(e.target.value) || 7000)
              }
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="frp-token" className="text-xs">
              {t('tunnel.frpTokenLabel')}
            </Label>
            <Input
              id="frp-token"
              type="password"
              value={draft.frp_auth_token}
              onChange={(e) => onPatch('frp_auth_token', e.target.value)}
              placeholder={
                draft.has_frp_token ? t('tunnel.frpTokenSaved') : 'frps auth.token'
              }
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t('tunnel.frpProxyType')}</Label>
            <div className="flex h-9 items-center gap-1 rounded-lg border border-input bg-card p-1">
              {(['http', 'https', 'tcp'] as const).map((pt) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => onPatch('frp_proxy_type', pt)}
                  className={cn(
                    'flex-1 rounded-sm py-1 font-mono text-xs font-medium uppercase transition-colors',
                    draft.frp_proxy_type === pt
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {pt}
                </button>
              ))}
            </div>
          </div>

          {draft.frp_proxy_type === 'tcp' ? (
            <div className="space-y-1.5">
              <Label htmlFor="frp-rport" className="text-xs">
                {t('tunnel.frpRemotePortLabel')}
              </Label>
              <Input
                id="frp-rport"
                type="number"
                min={1}
                max={65535}
                value={draft.frp_remote_port ? String(draft.frp_remote_port) : ''}
                onChange={(e) =>
                  onPatch('frp_remote_port', Number(e.target.value) || 0)
                }
                placeholder={t('tunnel.frpRemotePortPlaceholder')}
                className="font-mono text-xs"
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="frp-domain" className="text-xs">
                {t('tunnel.frpDomainLabel')}
              </Label>
              <Input
                id="frp-domain"
                value={draft.frp_custom_domain}
                onChange={(e) => onPatch('frp_custom_domain', e.target.value)}
                placeholder="keptra.example.com"
                className="font-mono text-xs"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="frp-public-url" className="text-xs">
              {t('tunnel.frpPublicUrlLabel')}
            </Label>
            <Input
              id="frp-public-url"
              value={draft.frp_public_url}
              onChange={(e) => onPatch('frp_public_url', e.target.value)}
              placeholder={t('tunnel.frpPublicUrlPlaceholder')}
              className="font-mono text-xs"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="frp-toml" className="text-xs">
              {t('tunnel.frpTomlLabel')}
            </Label>
            <Textarea
              id="frp-toml"
              rows={7}
              value={draft.frp_raw_toml}
              onChange={(e) => onPatch('frp_raw_toml', e.target.value)}
              placeholder={
                'serverAddr = "vps.example.com"\nserverPort = 7000\n\n[[proxies]]\nname = "keptra"\ntype = "http"\nlocalPort = 8765\ncustomDomains = ["keptra.example.com"]'
              }
              className="font-mono text-xs leading-5"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="frp-toml-url" className="text-xs">
              {t('tunnel.frpTomlUrlLabel')}
            </Label>
            <Input
              id="frp-toml-url"
              value={draft.frp_public_url}
              onChange={(e) => onPatch('frp_public_url', e.target.value)}
              placeholder="https://keptra.example.com"
              className="font-mono text-xs"
            />
          </div>
        </div>
      )}
    </div>
  )
}
