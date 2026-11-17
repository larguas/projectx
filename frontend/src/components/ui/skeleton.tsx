import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Squelette de chargement — pulsation douce sur la surface atténuée.
 * `data-skeleton` : marqueur pour les tests (attendre la fin des squelettes
 * avant une capture d'écran, cf. e2e F09).
 */
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-skeleton=""
      className={cn('animate-pulse-soft rounded-sm bg-muted', className)}
      {...props}
    />
  )
}

export { Skeleton }
