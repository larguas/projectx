import * as React from 'react'
import * as ProgressPrimitive from '@radix-ui/react-progress'

import { cn } from '@/lib/utils'

/** Barre de progression — piste atténuée, remplissage accent, coins pleins. */
const Progress = React.forwardRef<
  React.ComponentRef<typeof ProgressPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> & {
    /** Valeur affichée (0–100). */
    value?: number
    /** Nom accessible de la barre (rôle `progressbar`) — requis par axe. */
    label?: string
    /** Couleur du remplissage ; défaut : accent. Remplace le `bg-primary` par défaut. */
    indicatorClassName?: string
  }
>(({ className, value, label, indicatorClassName, ...props }, ref) => (
  <ProgressPrimitive.Root
    ref={ref}
    aria-label={label}
    value={value}
    className={cn('relative h-2 w-full overflow-hidden rounded-full bg-muted', className)}
    {...props}
  >
    <ProgressPrimitive.Indicator
      className={cn(
        'h-full rounded-full bg-primary transition-transform duration-(--duration-slow) ease-(--ease-soft)',
        indicatorClassName,
      )}
      style={{ transform: `translateX(-${100 - (value ?? 0)}%)` }}
    />
  </ProgressPrimitive.Root>
))
Progress.displayName = ProgressPrimitive.Root.displayName

export { Progress }
