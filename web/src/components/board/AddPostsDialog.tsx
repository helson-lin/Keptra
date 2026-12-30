import { useMemo, useState } from 'react'
import { Download, Link2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { isValidTweetUrl } from '@/lib/format'
import { useI18n } from '@/lib/i18n'

export function AddPostsDialog({
  open,
  onOpenChange,
  onSubmit,
  busy,
  autoTag,
  onAutoTag,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (urls: string[], autoTag: boolean) => Promise<void> | void
  busy: boolean
  autoTag: boolean
  onAutoTag: (value: boolean) => void
}) {
  const { t } = useI18n()
  const [raw, setRaw] = useState('')

  const { validUrls, invalidCount } = useMemo(() => {
    const tokens = raw
      .split(/[\s,，。；;！!]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    const valid: string[] = []
    let invalid = 0
    for (const token of tokens) {
      if (isValidTweetUrl(token)) valid.push(token)
      else invalid += 1
    }
    return { validUrls: valid, invalidCount: invalid }
  }, [raw])

  const submit = async () => {
    if (!validUrls.length) return
    await onSubmit(validUrls, autoTag)
    setRaw('')
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="min-w-0 overflow-hidden sm:max-w-lg">
        <DialogHeader className="min-w-0">
          <DialogTitle>{t('addPosts.title')}</DialogTitle>
          <DialogDescription>
            {t('addPosts.desc')}
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="keptra-urls">{t('addPosts.urlsLabel')}</Label>
            <Textarea
              id="keptra-urls"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              rows={6}
              autoFocus
              placeholder={'https://x.com/user/status/1234567890\nhttps://www.threads.com/@user/post/C8H5FiCtESk\nhttps://xhslink.com/o/97LvNxmEgAw'}
              className="field-sizing-fixed min-w-0 max-w-full resize-none break-all rounded-lg border-border bg-secondary/35 font-mono text-xs focus-visible:bg-card"
            />
            <p className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
              <Link2 className="size-3.5 shrink-0" />
              <span>{t('addPosts.validCount', { count: validUrls.length })}</span>
              {invalidCount > 0 ? (
                <span className="text-[#a91d22] dark:text-[#ff948e]">
                  {t('addPosts.invalidCount', { count: invalidCount })}
                </span>
              ) : null}
            </p>
          </div>

          <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border/80 bg-secondary/30 p-3.5">
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor="keptra-autotag" className="text-sm">
                {t('addPosts.autoTagLabel')}
              </Label>
              <p className="break-words text-xs text-muted-foreground">
                {t('addPosts.autoTagDesc')}
              </p>
            </div>
            <Switch
              id="keptra-autotag"
              checked={autoTag}
              onCheckedChange={onAutoTag}
            />
          </div>
        </div>

        <DialogFooter className="min-w-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            className="gap-1.5"
            onClick={submit}
            disabled={!validUrls.length || busy}
          >
            <Download />
            {t('addPosts.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
