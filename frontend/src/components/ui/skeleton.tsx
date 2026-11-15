import * as React from 'react'

import { cn } from '@/lib/utils'

/** Squelette de chargement — pulsation douce sur la surface atténuée. */
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('animate-pulse-soft rounded-sm bg-muted', className)} {...props} />
}

export { Skeleton }
