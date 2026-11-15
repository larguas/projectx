import { cn } from '@/lib/utils'

/** Logo : même motif que le favicon (marque provisoire, F04), en tokens. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn('size-8', className)}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path
        d="M6 16h4l3-7 4 14 3-7h6"
        stroke="var(--primary-foreground)"
        strokeWidth={2.5}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
