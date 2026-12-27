import type { SVGProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * Liquid K brand emblem — smooth C1-tangent metaball geometry forming
 * an interconnected archive spine and curated inspiration nodes.
 */
export const KeptraLogo = ({ className, ...props }: SVGProps<SVGSVGElement>) => (
  <svg
    width={24}
    height={24}
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={cn('size-6', className)}
    {...props}
  >
    <g fill="currentColor">
      <path d="M28 15A11 11 0 0 1 39 26C39 35.5 34.2 41.5 34.2 50C34.2 58.5 39 64.5 39 74A11 11 0 1 1 17 74C17 64.5 21.8 58.5 21.8 50C21.8 41.5 17 35.5 17 26A11 11 0 0 1 28 15Z" />
      <circle cx="74" cy="26" r="11" />
      <circle cx="52" cy="50" r="10.5" />
      <circle cx="74" cy="74" r="11" />
      <path d="M52.82 39.53Q60.05 35.3 63.15 27.82L73.14 36.97Q65.95 40.7 62.35 48.27Z" />
      <path d="M52.82 60.47Q60.05 64.7 63.15 72.18L73.14 63.03Q65.95 59.3 62.35 51.73Z" />
    </g>
  </svg>
)

export const AgndexLogo = KeptraLogo
