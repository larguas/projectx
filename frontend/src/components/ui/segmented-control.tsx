import * as React from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'

import { cn } from '@/lib/utils'

export interface SegmentedOption<T extends string = string> {
  value: T
  label: string
}

interface SegmentedControlProps<T extends string = string> extends Omit<
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root>,
  'onValueChange'
> {
  options: ReadonlyArray<SegmentedOption<T>>
  /** Valeur sélectionnée (contrôlé). */
  value: T
  onValueChange: (value: T) => void
  /** Nom du groupe de champs (requis par le DOM pour les radios). */
  name?: string
  /**
   * Autorise la distribution sur plusieurs lignes quand les segments dépassent
   * la largeur disponible (petits écrans, libellés longs) : le contrôle garde
   * alors une hauteur de contenu et un rayon ajusté (sinon les pilules des
   * première/dernière lignes débordent de la courbe « full »). Opt-in : le
   * rendu une ligne existant (hauteur fixe 40 px) reste le défaut.
   */
  wrap?: boolean
}

/**
 * Contrôle segmenté — pilules sur fond atténué, segment actif en surface.
 * Sémantique radio (Radix) : navigation clavier, états ARIA, un seul choix.
 */
function SegmentedControl<T extends string = string>({
  options,
  value,
  onValueChange,
  name,
  wrap = false,
  className,
  ...props
}: SegmentedControlProps<T>) {
  const generatedName = React.useId()
  return (
    <RadioGroupPrimitive.Root
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      name={name ?? `segmented-${generatedName}`}
      className={cn(
        'inline-flex items-center gap-1 bg-muted p-1',
        wrap ? 'min-h-10 flex-wrap rounded-2xl' : 'h-10 rounded-full',
        className,
      )}
      {...props}
    >
      {options.map((option) => (
        <RadioGroupPrimitive.Item
          key={option.value}
          value={option.value}
          aria-label={option.label}
          className={cn(
            'inline-flex items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-medium transition-all duration-(--duration-fast)',
            wrap ? 'h-8' : 'h-full',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            'disabled:pointer-events-none disabled:opacity-50',
            'data-[state=checked]:bg-card data-[state=checked]:text-foreground data-[state=checked]:shadow-soft',
            'data-[state=unchecked]:text-muted-foreground data-[state=unchecked]:hover:text-foreground',
          )}
        >
          {option.label}
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  )
}

export { SegmentedControl }
