import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useI18n } from '@/lib/i18n'
import type { TunnelConfig } from '@/lib/types'
import { cn } from '@/lib/utils'

export function TunnelCloudflareForm({
  draft,
  onPatch,
}: {
  draft: TunnelConfig
  onPatch: <K extends keyof TunnelConfig>(key: K, value: TunnelConfig[K]) => void
}) {
  const { t } = useI18n()

  return (
    <div className="space-y-3 rounded-lg border border-border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-border bg-secondary/30 p-0.5">
          {(
            [
              { key: 'quick', label: t('tunnel.cfQuick') },
              { key: 'named', label: t('tunnel.cfNamed') },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => onPatch('cf_mode', m.key)}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                draft.cf_mode === m.key
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">{t('tunnel.protocol')}</span>
          <div className="inline-flex rounded-md border border-border bg-secondary/30 p-0.5">
            {(['http2', 'auto', 'quic'] as const).map((proto) => (
              <button
                key={proto}
                type="button"
                onClick={() => onPatch('cf_protocol', proto)}
                className={cn(
                  'rounded px-2 py-0.5 font-mono text-[11px] transition-colors',
                  draft.cf_protocol === proto
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {proto}
              </button>
            ))}
          </div>
        </div>
      </div>

      {draft.cf_mode === 'quick' ? (
        <p className="text-xs text-muted-foreground">
          {t('tunnel.cfQuickHintBefore')}
          <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px]">
            *.trycloudflare.com
          </code>
          {t('tunnel.cfQuickHintMid')}
          <code className="font-mono">http2</code>
          {t('tunnel.cfQuickHintAfter')}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cf-token" className="text-xs">
              Tunnel Token
            </Label>
            <Input
              id="cf-token"
              type="password"
              value={draft.cf_token}
              onChange={(e) => onPatch('cf_token', e.target.value)}
              placeholder={
                draft.has_cf_token
                  ? t('tunnel.cfTokenPlaceholderSaved')
                  : 'eyJhIjoi...'
              }
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cf-public-url" className="text-xs">
              {t('tunnel.cfPublicUrlLabel')}
            </Label>
            <Input
              id="cf-public-url"
              value={draft.cf_public_url}
              onChange={(e) => onPatch('cf_public_url', e.target.value)}
              placeholder="https://keptra.example.com"
              className="font-mono text-xs"
            />
          </div>
        </div>
      )}
    </div>
  )
}
