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
  className,
  ...props
}: SegmentedControlProps<T>) {
  const generatedName = React.useId()
  return (
    <RadioGroupPrimitive.Root
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      name={name ?? `segmented-${generatedName}`}
      className={cn('inline-flex h-10 items-center gap-1 rounded-full bg-muted p-1', className)}
      {...props}
    >
      {options.map((option) => (
        <RadioGroupPrimitive.Item
          key={option.value}
          value={option.value}
          aria-label={option.label}
          className={cn(
            'inline-flex h-full items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-medium transition-all duration-(--duration-fast)',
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
