import { Pipette, X } from 'lucide-react'

import { useI18n } from '@/lib/i18n'
import {
  getPresetColorLabel,
  normalizeHexColor,
  PRESET_COLORS,
  type PresetColor,
} from '@/lib/palette'
import { cn } from '@/lib/utils'

export function ColorFilterPicker({
  value,
  onSelect,
  onClear,
  compact = false,
}: {
  value: string | null | undefined
  onSelect: (hex: string, threshold: number | null) => void
  onClear?: () => void
  compact?: boolean
}) {
  const { locale, t } = useI18n()
  const activeHex = normalizeHexColor(value)

  const handlePresetClick = (preset: PresetColor) => {
    if (activeHex === preset.hex) {
      onClear?.()
    } else {
      onSelect(preset.hex, preset.threshold)
    }
  }

  return (
    <div className="space-y-2">
      <div className={cn('grid gap-1.5', compact ? 'grid-cols-6' : 'grid-cols-6 sm:grid-cols-12')}>
        {PRESET_COLORS.map((preset) => {
          const active = activeHex === preset.hex
          const label = getPresetColorLabel(preset, locale)
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() => handlePresetClick(preset)}
              title={`${label} (${preset.hex})`}
              aria-label={t('palette.filterByPresetAria', { name: label, hex: preset.hex })}
              aria-pressed={active}
              className={cn(
                'flex items-center justify-center rounded-full transition-transform hover:scale-110 active:scale-95',
                compact ? 'size-7' : 'size-8',
                active && 'ring-2 ring-foreground ring-offset-2 ring-offset-card',
              )}
            >
              <span
                className={cn(
                  'rounded-full border border-black/15 dark:border-white/20',
                  compact ? 'size-5' : 'size-6',
                )}
                style={{ backgroundColor: preset.hex }}
              />
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-border hover:text-foreground">
          <Pipette className="size-3" />
          <span>{t('palette.customColor')}</span>
          <input
            type="color"
            value={activeHex ?? '#2563EB'}
            onChange={(e) => {
              const norm = normalizeHexColor(e.target.value)
              if (norm) onSelect(norm, null)
            }}
            aria-label={t('palette.customColorAria')}
            className="sr-only"
          />
          {activeHex ? (
            <span className="ml-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-foreground">
              <span
                className="size-2.5 rounded-full border border-black/15 dark:border-white/20"
                style={{ backgroundColor: activeHex }}
              />
              {activeHex}
            </span>
          ) : null}
        </label>

        {activeHex && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="size-3" />
            <span>{t('palette.clearColor')}</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}
