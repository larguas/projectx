import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/**
 * Bouton — pilule (coin plein), graisse 500, transitions courtes.
 * Variante `volt` (signature fitness) : dégradé volt, quasi-noir, halo —
 * réservée aux CTA clés (vitrine). Toutes les couleurs viennent des tokens.
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-soft hover:bg-primary/90 active:bg-primary/80',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-accent active:bg-accent/80',
        ghost: 'text-foreground hover:bg-accent hover:text-accent-foreground',
        destructive:
          'bg-destructive text-destructive-foreground shadow-soft hover:bg-destructive/90 active:bg-destructive/80',
        /* Signature fitness : dégradé volt, quasi-noir, halo — CTA clés. */
        volt: 'bg-[image:var(--gradient-volt)] text-volt-foreground shadow-glow hover:brightness-105 active:brightness-95',
      },
      size: {
        default: 'h-10 px-5 [&_svg]:size-4',
        sm: 'h-9 px-3.5 text-xs [&_svg]:size-4',
        lg: 'h-12 px-6 text-base [&_svg]:size-5',
        icon: 'size-10 [&_svg]:size-4',
        'icon-sm': 'size-9 [&_svg]:size-4',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends
    React.ComponentProps<'button'>,
    Pick<VariantProps<typeof buttonVariants>, 'variant' | 'size'> {
  /** Rend un lien avec l'apparence du bouton (asChild). */
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        type={asChild ? undefined : (type ?? 'button')}
        {...props}
      />
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
