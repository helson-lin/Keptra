import { useMemo, useState } from 'react'
import { Pencil, Plus, Settings2, Tag as TagIcon, Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Tag } from '@/lib/types'
import { hexToRgba, tagInk } from '@/lib/format'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export function TagsPage({
  tags,
  untagged,
  onCreate,
  onRename,
  onDelete,
  onPick,
  onOpenSettings,
  busy,
}: {
  tags: Tag[]
  untagged: number
  onCreate: (name: string, color: string) => Promise<void> | void
  onRename: (from: string, to: string, color?: string) => Promise<void> | void
  onDelete: (tag: Tag) => Promise<void> | void
  onPick: (name: string) => void
  onOpenSettings?: () => void
  busy: boolean
}) {
  const { t, formatTagName } = useI18n()
  const [tab, setTab] = useState<'created' | 'presets'>('created')
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<Tag | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#10b981')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const dbTags = useMemo(() => tags.filter((t) => t.id !== null), [tags])
  const presetTags = useMemo(() => tags.filter((t) => t.id === null), [tags])
  const visibleTags = tab === 'created' ? dbTags : presetTags

  const openCreate = () => {
    setName('')
    setColor('#10b981')
    setFormError('')
    setCreating(true)
  }

  const openRename = (tag: Tag) => {
    setName(tag.name)
    setColor(tag.color || '#10b981')
    setFormError('')
    setRenaming(tag)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight">{t('tags.title')}</h1>
          <p className="mt-0.5 text-pretty text-[13px] leading-relaxed text-muted-foreground">
            {t('tags.summaryCreated', { count: dbTags.length })}
            {presetTags.length > 0
              ? t('tags.summaryPresets', { count: presetTags.length })
              : ''}
            <span className="whitespace-nowrap">
              {t('tags.summaryUntagged', { count: untagged })}
            </span>
          </p>
        </div>
        <Button size="sm" className="h-9 shrink-0 gap-1.5" onClick={openCreate}>
          <Plus />
          <span className="sm:hidden">{t('tags.newShort')}</span>
          <span className="hidden sm:inline">{t('tags.newTag')}</span>
        </Button>
      </div>

      {/* Segmented tabs separating persisted DB tags from read-only rule presets */}
      <div
        role="tablist"
        aria-label={t('tags.tabAria')}
        className="inline-flex h-9 items-center rounded-full border border-border bg-secondary p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'created'}
          onClick={() => setTab('created')}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors',
            tab === 'created'
              ? 'bg-card text-foreground shadow-2xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t('tags.tabCreated')}
          <span className="font-mono text-[11px] tabular-nums text-subtle">
            {dbTags.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'presets'}
          onClick={() => setTab('presets')}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors',
            tab === 'presets'
              ? 'bg-card text-foreground shadow-2xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t('tags.tabPresets')}
          <span className="font-mono text-[11px] tabular-nums text-subtle">
            {presetTags.length}
          </span>
        </button>
      </div>

      <Card className="gap-0 py-0">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-xs font-medium text-muted-foreground">{t('tags.colTag')}</TableHead>
                <TableHead className="w-20 text-right text-xs font-medium text-muted-foreground">{t('tags.colPosts')}</TableHead>
                <TableHead className="w-24 text-right text-xs font-medium text-muted-foreground">{t('tags.colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleTags.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={3}
                    className="h-24 text-center text-sm text-muted-foreground"
                  >
                    {tab === 'created' ? t('tags.emptyCreated') : t('tags.emptyPresets')}
                  </TableCell>
                </TableRow>
              ) : (
                visibleTags.map((tag) => {
                  const displayName = formatTagName(tag.name)
                  return (
                  <TableRow key={tag.name}>
                    <TableCell className="py-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onPick(tag.name)}
                          className="inline-flex items-center gap-2 text-sm hover:underline"
                        >
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                tag.color ?? 'var(--muted-foreground)',
                            }}
                          />
                          {displayName}
                        </button>
                        {tag.id === null ? (
                          <Badge variant="secondary" className="text-[10.5px]">
                            {t('tags.presetBadge')}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-right font-mono text-sm tabular-nums text-muted-foreground">
                      {tag.count}
                    </TableCell>
                    <TableCell className="py-2 text-right">
                      {tag.id !== null ? (
                        <div className="-mr-2 flex justify-end gap-0.5">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8 text-muted-foreground hover:text-foreground"
                            onClick={() => openRename(tag)}
                            aria-label={t('tags.editTagAria', { name: displayName })}
                            title={t('tags.editTagTitle', { name: displayName })}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => onDelete(tag)}
                            disabled={busy}
                            aria-label={t('tags.deleteTagAria', { name: displayName })}
                            title={t('tags.deleteTagTitle', { name: displayName })}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      ) : onOpenSettings ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 text-xs"
                          onClick={onOpenSettings}
                          title={t('tags.editRulesTitle')}
                        >
                          <Settings2 className="size-3.5" />
                          {t('tags.editRules')}
                        </Button>
                      ) : (
                        <span className="text-xs text-subtle">{t('tags.presetShort')}</span>
                      )}
                    </TableCell>
                  </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog
        open={creating}
        onOpenChange={(open) => {
          if (!saving) setCreating(open)
        }}
      >
        <DialogContent className="agndex-dashboard sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('tags.createTitle')}</DialogTitle>
            <DialogDescription>{t('tags.createDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="tag-name">{t('tags.nameLabel')}</Label>
              <Input
                id="tag-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setFormError('')
                }}
                placeholder={t('tags.namePlaceholder')}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tag-color">{t('tags.colorLabel')}</Label>
              <div className="flex items-center gap-2">
                <input
                  id="tag-color"
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="size-9 cursor-pointer rounded-md border border-border bg-transparent"
                />
                <Badge
                  variant="outline"
                  className="tag-ink"
                  style={{
                    ...tagInk(color),
                    borderColor: hexToRgba(color, 0.5),
                  }}
                >
                  {name ? formatTagName(name) : t('tags.preview')}
                </Badge>
              </div>
            </div>
            {formError ? (
              <p role="alert" className="text-xs text-destructive">
                {formError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setCreating(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              className="gap-1.5"
              disabled={!name.trim() || busy || saving}
              onClick={async () => {
                setSaving(true)
                setFormError('')
                try {
                  await onCreate(name.trim(), color)
                  setCreating(false)
                } catch (err) {
                  setFormError(
                    err instanceof Error ? err.message : t('tags.createFailed'),
                  )
                } finally {
                  setSaving(false)
                }
              }}
            >
              <TagIcon />
              {saving ? t('common.creating') : t('common.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit / Rename + Color Dialog */}
      <Dialog
        open={!!renaming}
        onOpenChange={(o) => {
          if (!o && !saving) setRenaming(null)
        }}
      >
        <DialogContent className="agndex-dashboard sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('tags.editTitle')}</DialogTitle>
            <DialogDescription>
              {t('tags.editDesc')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="tag-rename">{t('tags.nameLabel')}</Label>
              <Input
                id="tag-rename"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setFormError('')
                }}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tag-rename-color">{t('tags.colorLabel')}</Label>
              <div className="flex items-center gap-2">
                <input
                  id="tag-rename-color"
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="size-9 cursor-pointer rounded-md border border-border bg-transparent"
                />
                <Badge
                  variant="outline"
                  className="tag-ink"
                  style={{
                    ...tagInk(color),
                    borderColor: hexToRgba(color, 0.5),
                  }}
                >
                  {name ? formatTagName(name) : t('tags.preview')}
                </Badge>
              </div>
            </div>
            {formError ? (
              <p role="alert" className="text-xs text-destructive">
                {formError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setRenaming(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              disabled={
                !name.trim() ||
                (name.trim() === renaming?.name &&
                  color === (renaming?.color || '#10b981')) ||
                busy ||
                saving
              }
              onClick={async () => {
                if (!renaming) return
                setSaving(true)
                setFormError('')
                try {
                  await onRename(renaming.name, name.trim(), color)
                  setRenaming(null)
                } catch (err) {
                  setFormError(
                    err instanceof Error ? err.message : t('tags.saveFailed'),
                  )
                } finally {
                  setSaving(false)
                }
              }}
            >
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
