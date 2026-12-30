import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/**
 * Collapsible section card for Web Admin Settings.
 * Keeps interactive headerActions separate from the toggle trigger so buttons
 * like Start/Stop Tunnel never accidentally toggle the accordion.
 */
export function CollapsibleSettingsCard({
  id,
  title,
  description,
  icon,
  summary,
  headerActions,
  open,
  onToggle,
  children,
}: {
  id: string
  title: string
  description: string
  icon?: ReactNode
  summary?: ReactNode
  headerActions?: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const panelId = `settings-panel-${id}`
  return (
    <Card className={cn('gap-0 border-border/75 py-0', open && 'pb-5')}>
      <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="group flex min-w-0 flex-1 items-start gap-2.5 text-left focus-visible:outline-none"
        >
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors group-hover:bg-secondary group-hover:text-foreground">
            <ChevronDown
              className={cn(
                'size-4 transition-transform duration-150',
                !open && '-rotate-90',
              )}
            />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-2">
                {icon ? (
                  <span className="text-muted-foreground">{icon}</span>
                ) : null}
                <span className="text-[15px] font-semibold leading-none tracking-tight text-foreground">
                  {title}
                </span>
              </span>
              {summary ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {summary}
                </div>
              ) : null}
            </div>
            <p className="text-pretty text-[13px] leading-relaxed text-muted-foreground">
              {description}
            </p>
          </div>
        </button>

        {headerActions ? (
          <div className="flex shrink-0 items-center gap-2 pl-7.5 sm:pl-0">
            {headerActions}
          </div>
        ) : null}
      </div>

      {open ? (
        <CardContent
          id={panelId}
          className="space-y-5 border-t border-border/50 px-4 pt-5 sm:px-5"
        >
          {children}
        </CardContent>
      ) : null}
    </Card>
  )
}
