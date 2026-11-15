import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Section de page : titre (optionnel), description, contenu.
 * L'en-tête est un `<header>` sémantique ; le corps reste un `<section>`
 * adressable via `id` (ancres). Espacements généreux, sans bordure superflue.
 */
interface SectionProps extends React.ComponentProps<'section'> {
  /** Titre de la section (rendu en `<h2>`). Omettre pour une section purement visuelle. */
  title?: string
  /** Sous-titre / description sous le titre. */
  description?: string
  /** Élément(s) alignés à droite du titre (actions, badge…). */
  actions?: React.ReactNode
}

function Section({ className, title, description, actions, children, ...props }: SectionProps) {
  return (
    <section className={cn('flex flex-col gap-6', className)} {...props}>
      {(title || actions) && (
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            {title ? <h2 className="text-heading font-semibold tracking-tight">{title}</h2> : null}
            {description ? (
              <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      )}
      {children}
    </section>
  )
}

export { Section, type SectionProps }
