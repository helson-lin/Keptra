import { useState } from 'react'
import { Pencil } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/lib/i18n'
import type { Post, Tag } from '@/lib/types'

export function PostTagEditor({
  post,
  tags,
  onSave,
  compact = false,
}: {
  post: Post
  tags: Tag[]
  onSave: (post: Post, tags: string[]) => Promise<void>
  compact?: boolean
}) {
  const { t, formatTagName } = useI18n()
  const [editing, setEditing] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const add = () => {
    const value = name.trim()
    if (value) setSelected((prev) => [...new Set([...prev, value])])
    setName('')
  }

  const openEditor = () => {
    setSelected(post.tags ?? [])
    setError('')
    setName('')
    setEditing(true)
  }

  if (!editing) {
    if (compact) {
      return (
        <button
          type="button"
          onClick={openEditor}
          className="inline-flex h-[22px] items-center gap-1 rounded-full border border-dashed border-border-strong/90 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/50 hover:bg-secondary/60 hover:text-foreground"
        >
          <Pencil className="size-2.5" />
          {t('tagEditor.editTags')}
        </button>
      )
    }
    return (
      <Button size="sm" variant="outline" onClick={openEditor}>
        {t('tagEditor.modifyTags')}
      </Button>
    )
  }

  return (
    <div
      className="mt-2 w-full space-y-3 rounded-lg border border-border bg-card p-3"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <p className="text-sm font-medium">{t('tagEditor.modifyTags')}</p>
      <p className="text-xs text-muted-foreground">
        {t('tagEditor.help')}
      </p>
      <div className="custom-scrollbar flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
        {[...new Set([...tags.map((tag) => tag.name), ...selected])].map((tag) => (
          <Button
            key={tag}
            size="sm"
            variant={selected.includes(tag) ? 'default' : 'outline'}
            aria-pressed={selected.includes(tag)}
            disabled={saving}
            onClick={() =>
              setSelected((prev) =>
                prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
              )
            }
          >
            {formatTagName(tag)}
          </Button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          aria-label={t('tagEditor.newTagAria')}
          placeholder={t('tagEditor.newTagPlaceholder')}
          value={name}
          disabled={saving}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <Button variant="outline" disabled={saving || !name.trim()} onClick={add}>
          {t('tagEditor.add')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={saving}
          onClick={() => setEditing(false)}
        >
          {t('common.cancel')}
        </Button>
        <Button
          size="sm"
          disabled={saving}
          onClick={async () => {
            setSaving(true)
            setError('')
            try {
              await onSave(post, [
                ...new Set([...selected, ...[name.trim()].filter(Boolean)]),
              ])
              setEditing(false)
            } catch (e) {
              setError(e instanceof Error ? e.message : t('tagEditor.saveFailed'))
            } finally {
              setSaving(false)
            }
          }}
        >
          {saving ? t('common.saving') : t('tagEditor.saveTags')}
        </Button>
      </div>
    </div>
  )
}
