import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Info } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Liste de réserves — obligatoire sur toute comparaison (séances, côtés,
 * périodes). Ton neutre, icône d'information : les réserves viennent du
 * backend (`caveats`), le composant ne fait que les afficher.
 */
interface CaveatListProps extends React.ComponentProps<'ul'> {
  /** Réserves à afficher (texte final, déjà localisé par l'appelant ou via i18n). */
  items: readonly string[]
  /** Titre de la liste ; défaut : libellé i18n « Réserves de lecture ». */
  title?: string
  /** Ton : « default » sur surface claire, « inverse » sur surface sombre immersive. */
  tone?: 'default' | 'inverse'
}

function CaveatList({ className, items, title, tone = 'default', ...props }: CaveatListProps) {
  const { t } = useTranslation()
  const inverse = tone === 'inverse'

  if (items.length === 0) return null

  return (
    <div
      className={cn(
        'rounded-md border p-4 text-sm',
        inverse
          ? 'border-inverse-border bg-inverse-tile/60 text-inverse-muted'
          : 'border-border bg-muted/50 text-muted-foreground',
        className,
      )}
    >
      <p
        className={cn(
          'mb-2 flex items-center gap-1.5 font-medium',
          inverse ? 'text-inverse-foreground' : 'text-foreground',
        )}
      >
        <Info aria-hidden="true" className="size-4 shrink-0" />
        {title ?? t('caveats.title')}
      </p>
      <ul
        className={cn(
          'flex list-disc flex-col gap-1 pl-6',
          inverse ? 'marker:text-inverse-muted/70' : 'marker:text-muted-foreground/70',
        )}
        {...props}
      >
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

export { CaveatList, type CaveatListProps }
