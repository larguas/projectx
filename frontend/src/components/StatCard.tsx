import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * Carte d'indicateur : pastille d'icône, libellé en majuscules peu espacées,
 * valeur principale (taille de titre), ligne secondaire, variation et
 * graphique optionnel — une information principale par carte, le graphique
 * étant l'élément dominant du bas de carte (style « Sports » : Apple Health).
 *
 * Le créneau `visual` accepte n'importe quel graphique (barres, aire, anneau…)
 * rendu directement dans la carte ; il est masqué aux lecteurs d'écran (le
 * contenu sémantique est porté par le libellé et la valeur).
 *
 * La variation est affichée telle quelle (`delta`, formatée et traduite par
 * l'appelant) ; `deltaTrend` choisit la flèche, `deltaTone` la teinte
 * sémantique. Par défaut la teinte reste neutre : une hausse n'est pas
 * automatiquement « bonne » (ex. fatigue), c'est le contexte qui décide.
 */
interface StatCardProps extends React.ComponentProps<'div'> {
  /** Libellé de l'indicateur (« Volume hebdomadaire »). */
  label: string
  /** Valeur principale ; un nombre est formaté selon la langue active. */
  value: string | number
  /** Décimales max quand `value` est un nombre (défaut : 0 si entier, sinon 1). */
  precision?: number
  /** Unité affichée après la valeur (« min », « W », « % MVC »…). */
  unit?: string
  /** Ligne secondaire sous la valeur (ex. exercice de la dernière séance). */
  sub?: React.ReactNode
  /** Variation (« +12 % ») ; affiche une flèche selon `deltaTrend`. */
  delta?: string
  /** Caption descriptive de la variation (« vs semaine dernière ») — secondaire, muted. */
  deltaCaption?: string
  /** Direction de la variation (flèche) ; défaut : aucune flèche. */
  deltaTrend?: 'up' | 'down' | 'flat'
  /** Teinte sémantique de la variation ; défaut : neutre. */
  deltaTone?: 'positive' | 'negative' | 'neutral'
  /** Mini-courbe optionnelle (valeurs récentes, de l'ancien au récent). */
  sparkline?: number[]
  /** Graphique optionnel (barres, aire, anneau…) — élément dominant du bas de carte. */
  visual?: React.ReactNode
  /** Pastille d'icône ; défaut : aucune pastille. */
  icon?: React.ReactNode
  /** Classes de la pastille (couleur de fond + teinte), ex. 'bg-chart-1/15 text-chart-1'. */
  iconClassName?: string
  /** État chargement : squelette à la place du contenu. */
  loading?: boolean
}

const TREND_ICON = {
  up: ArrowUpRight,
  down: ArrowDownRight,
  flat: Minus,
} as const

const TREND_TONE_CLASS = {
  positive: 'text-success',
  negative: 'text-destructive',
  neutral: 'text-muted-foreground',
} as const

/** Trace une mini-courbe en SVG (viewBox normalisé, trait non échelonné). */
function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const { t } = useTranslation()
  if (values.length < 2) return null

  const width = 100
  const height = 32
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const step = width / (values.length - 1)
  const points = values
    .map((v, i) => {
      const x = i * step
      const y = height - 3 - ((v - min) / span) * (height - 6)
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={t('statCard.sparklineLabel')}
      className={cn('h-8 w-full stroke-chart-1', className)}
      preserveAspectRatio="none"
    >
      <polyline
        points={points}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function formatValue(value: number, language: string, precision?: number) {
  const digits = precision ?? (Number.isInteger(value) ? 0 : 1)
  return new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(value)
}

function StatCard({
  className,
  label,
  value,
  precision,
  unit,
  sub,
  delta,
  deltaCaption,
  deltaTrend,
  deltaTone = 'neutral',
  sparkline,
  visual,
  icon,
  iconClassName,
  loading = false,
  ...props
}: StatCardProps) {
  const { t, i18n } = useTranslation()

  if (loading) {
    return (
      <Card className={cn('transition-shadow duration-(--duration-base)', className)} {...props}>
        <CardContent className="flex flex-col gap-3 p-5 sm:p-6">
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="mt-auto h-12 w-full rounded-md" />
        </CardContent>
      </Card>
    )
  }

  const TrendIcon = deltaTrend ? TREND_ICON[deltaTrend] : null

  return (
    <Card
      className={cn(
        'group transition-[transform,box-shadow] duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-0.5 hover:shadow-elevated',
        className,
      )}
      {...props}
    >
      <CardContent
        className={cn(
          'flex h-full flex-col gap-2.5 p-5 sm:gap-3 sm:p-6',
          !visual && !sparkline && 'justify-center',
        )}
      >
        {icon ? (
          <div
            className={cn(
              'grid size-9 place-items-center rounded-full [&_svg]:size-4',
              iconClassName,
            )}
          >
            {icon}
          </div>
        ) : null}
        <p className="text-[11px] font-semibold leading-tight tracking-[0.12em] text-muted-foreground uppercase">
          {label}
        </p>
        <p
          className={cn(
            'font-semibold tracking-tight tabular-nums',
            typeof value === 'string' && value.length > 10 ? 'text-subheading' : 'text-heading',
          )}
        >
          {typeof value === 'number' ? formatValue(value, i18n.language, precision) : value}
          {unit ? (
            <span className="ml-1.5 text-subheading font-normal text-muted-foreground">{unit}</span>
          ) : null}
        </p>
        {sub ? <p className="-mt-1 truncate text-sm text-muted-foreground">{sub}</p> : null}
        {delta || deltaCaption ? (
          <div className="flex flex-col gap-0.5">
            <p
              className={cn(
                'flex items-center gap-1.5 text-sm font-medium',
                TREND_TONE_CLASS[deltaTone],
              )}
            >
              {TrendIcon ? <TrendIcon aria-hidden="true" className="size-4" /> : null}
              {delta}
              <span className="sr-only">
                {deltaTrend === 'up'
                  ? t('statCard.increase')
                  : deltaTrend === 'down'
                    ? t('statCard.decrease')
                    : t('statCard.stable')}
              </span>
            </p>
            {deltaCaption ? (
              <p className="pl-5 text-xs text-muted-foreground">{deltaCaption}</p>
            ) : null}
          </div>
        ) : null}
        {visual ? (
          <div className="mt-auto w-full pt-1">{visual}</div>
        ) : sparkline && sparkline.length >= 2 ? (
          <Sparkline values={sparkline} className="mt-auto" />
        ) : null}
      </CardContent>
    </Card>
  )
}

export { StatCard, type StatCardProps }
