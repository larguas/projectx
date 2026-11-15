import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * En-tête de page : surtitre optionnel, titre principal, description,
 * actions alignées à droite. Utilisé en haut des pages de l'application.
 */
interface PageHeaderProps extends Omit<React.ComponentProps<'header'>, 'title'> {
  /** Surtitre discret au-dessus du titre (ex. « Séances »). */
  eyebrow?: string
  title: string
  description?: string
  /** Actions de la page (boutons, sélecteurs…), alignées à droite. */
  actions?: React.ReactNode
}

function PageHeader({
  className,
  eyebrow,
  title,
  description,
  actions,
  ...props
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-x-6',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-col gap-2">
        {eyebrow ? (
          <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-title font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="max-w-prose text-base text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
          {actions}
        </div>
      ) : null}
    </header>
  )
}

export { PageHeader, type PageHeaderProps }
