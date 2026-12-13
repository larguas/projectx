import * as React from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * Carte de graphique : titre, description, légende, actions — et un corps qui
 * gère les quatre états (chargement / erreur / vide / prêt). Le graphique lui-
 * même est fourni par l'appelant (Recharts ou uPlot) comme `children`.
 *
 * La légende est typée : chaque item a une pastille colorée par classe de
 * token (`bg-chart-1`, `bg-seq-3`…) — jamais de couleur en dur.
 */
interface ChartLegendItem {
  label: string
  /** Classe de fond de la pastille (token) ; défaut : pastille neutre. */
  swatchClass?: string
  /** Couleur RÉSOLUE de la pastille (tokens relus : `chartTheme.categorical`) —
   *  pour les palettes au-delà des utilitaires Tailwind (14 teintes). Prioritaire
   *  sur `swatchClass`. */
  swatchColor?: string
}

interface ChartCardProps extends React.ComponentProps<'div'> {
  title: string
  description?: string
  legend?: ChartLegendItem[]
  actions?: React.ReactNode
  /** État du corps ; défaut : prêt (rend `children`). */
  state?: 'loading' | 'error' | 'empty' | 'ready'
  onRetry?: () => void
  emptyMessage?: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
  /** Classe du corps (hauteur du graphique, marges…). Défaut : h-72. */
  bodyClassName?: string
  /** Carte ÉTIRÉE (grilles à hauteur égale) : la carte remplit sa cellule et
   *  le corps prend la hauteur restante (min. h-72). Défaut : false (h-72). */
  fill?: boolean
}

function ChartLegend({ legend }: { legend: ChartLegendItem[] }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label={t('chartCard.legend')}>
      {legend.map((item) => (
        <li
          key={item.label}
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <span
            aria-hidden="true"
            className={cn('size-2.5 shrink-0 rounded-full bg-muted', item.swatchClass)}
            style={
              item.swatchColor === undefined ? undefined : { backgroundColor: item.swatchColor }
            }
          />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

function ChartCard({
  title,
  description,
  legend,
  actions,
  state = 'ready',
  onRetry,
  emptyMessage,
  emptyActionLabel,
  onEmptyAction,
  bodyClassName,
  fill = false,
  children,
  className,
  ...props
}: ChartCardProps) {
  return (
    <Card className={cn(fill && 'flex h-full flex-col', className)} {...props}>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <CardTitle>{title}</CardTitle>
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
        {legend && legend.length > 0 ? <ChartLegend legend={legend} /> : null}
      </CardHeader>
      <CardContent className={cn('pt-0', fill && 'flex min-h-0 flex-1 flex-col')}>
        <div
          className={cn(
            'flex items-center justify-center',
            fill ? 'min-h-72 flex-1' : 'h-72',
            bodyClassName,
          )}
        >
          {state === 'loading' ? (
            <div className="flex h-full w-full flex-col justify-end gap-3 p-4" aria-hidden="true">
              <Skeleton className="h-1/3 w-full" />
              <Skeleton className="h-1/3 w-5/6 self-center" />
              <Skeleton className="h-1/3 w-2/3 self-end" />
            </div>
          ) : state === 'error' ? (
            <ErrorState
              onRetry={onRetry}
              className="h-full rounded-none border-0 bg-transparent p-0"
            />
          ) : state === 'empty' ? (
            <EmptyState
              message={emptyMessage}
              actionLabel={emptyActionLabel}
              onAction={onEmptyAction}
              className="h-full rounded-none border-0 bg-transparent p-0"
            />
          ) : (
            children
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export { ChartCard, type ChartCardProps, type ChartLegendItem }
