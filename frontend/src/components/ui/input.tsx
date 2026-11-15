import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Champ de saisie — coins 12 px (radius-sm), bordure fine du token --input,
 * fond surface. L'état d'erreur est signalé par la classe `data-invalid`
 * (bordure destructive) posée par le parent (FormField).
 */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        className={cn(
          'flex h-10 w-full min-w-0 rounded-sm border border-input bg-card px-3.5 py-1 text-sm text-foreground shadow-soft transition-colors duration-(--duration-fast) placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
          'data-[invalid=true]:border-destructive data-[invalid=true]:focus-visible:outline-destructive',
          className,
        )}
        {...props}
      />
    )
  },
)
Input.displayName = 'Input'

export { Input }
