import * as React from 'react'

import { cn } from '@/lib/utils'

/** Zone de texte multi-lignes, même langage visuel que <Input>. */
const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          'flex min-h-24 w-full rounded-sm border border-input bg-card px-3.5 py-2 text-sm text-foreground shadow-soft transition-colors duration-(--duration-fast) placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
          'data-[invalid=true]:border-destructive data-[invalid=true]:focus-visible:outline-destructive',
          className,
        )}
        {...props}
      />
    )
  },
)
Textarea.displayName = 'Textarea'

export { Textarea }
