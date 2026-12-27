import { ChevronDown, Globe } from 'lucide-react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getLocaleOption, LOCALE_OPTIONS, type Locale, useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

const VARIANT_CLASSES = {
  pill: 'h-9 rounded-full border border-border bg-card px-2.5 text-[12px] text-muted-foreground hover:border-border-strong hover:text-foreground',
  ghost:
    'h-9 rounded-full px-2 text-[12px] text-muted-foreground hover:bg-secondary hover:text-foreground sm:px-2.5',
  compact:
    'h-8 rounded-full px-2 text-[11.5px] text-muted-foreground hover:bg-secondary hover:text-foreground',
  glass:
    'h-9 rounded-full border border-border/80 bg-background/88 px-2.5 text-[12px] text-foreground shadow-xs backdrop-blur-md hover:bg-card',
} as const

export function LanguageSwitcher({
  variant = 'pill',
  align = 'end',
  className,
  contentClassName,
}: {
  variant?: keyof typeof VARIANT_CLASSES
  align?: 'start' | 'center' | 'end'
  className?: string
  contentClassName?: string
}) {
  const { locale, setLocale, t } = useI18n()
  const current = getLocaleOption(locale)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('common.switchLanguage')}
          title={`${t('common.switchLanguage')} (${current.label})`}
          className={cn(
            'inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            VARIANT_CLASSES[variant],
            className,
          )}
        >
          <Globe className="size-3.5 shrink-0" />
          <span>{current.shortLabel}</span>
          <ChevronDown className="size-3 shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className={cn('agndex-dashboard z-[75] w-40', contentClassName)}
      >
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(v) => setLocale(v as Locale)}
        >
          {LOCALE_OPTIONS.map((opt) => (
            <DropdownMenuRadioItem key={opt.value} value={opt.value}>
              {opt.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
