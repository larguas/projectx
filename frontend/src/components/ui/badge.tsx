import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/**
 * Pastille — pilule compacte. Les variantes sémantiques (succès, alerte,
 * erreur) sont en teinte douce + texte de la couleur du token : aucun hexa.
 * Le texte destructif passe par `--destructive-badge` : en thème sombre le
 * rouge vif ne fait pas AA sur sa teinte /10, d'où un blanc dédié (tokens.css).
 */
const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors duration-(--duration-fast)',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-accent text-accent-foreground',
        primary: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'border-border text-foreground',
        success: 'border-transparent bg-success/10 text-success',
        warning: 'border-transparent bg-warning/10 text-warning',
        destructive: 'border-transparent bg-destructive/10 text-destructive-badge',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

export interface BadgeProps
  extends React.ComponentProps<'span'>, Pick<VariantProps<typeof badgeVariants>, 'variant'> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
