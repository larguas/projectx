import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * Carte d'indicateur : grand chiffre, libellé, unité, variation, mini-courbe.
 * Une information principale par carte (principe du design system).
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
  sub?: string
  /** Variation pré-formatée (« +12 % vs semaine dernière »). */
  delta?: string
  /** Direction de la variation (flèche) ; défaut : aucune flèche. */
  deltaTrend?: 'up' | 'down' | 'flat'
  /** Teinte sémantique de la variation ; défaut : neutre. */
  deltaTone?: 'positive' | 'negative' | 'neutral'
  /** Mini-courbe optionnelle (valeurs récentes, de l'ancien au récent). */
  sparkline?: number[]
  /** Pastille d'icône au-dessus du libellé (ex. <Activity className="size-4" />). */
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
  deltaTrend,
  deltaTone = 'neutral',
  sparkline,
  icon,
  iconClassName,
  loading = false,
  ...props
}: StatCardProps) {
  const { t, i18n } = useTranslation()

  if (loading) {
    return (
      <Card className={cn('transition-shadow duration-(--duration-base)', className)} {...props}>
        <CardContent className="flex flex-col gap-4 p-6">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-10 w-1/2" />
          <Skeleton className="h-4 w-1/3" />
        </CardContent>
      </Card>
    )
  }

  const TrendIcon = deltaTrend ? TREND_ICON[deltaTrend] : null

  return (
    <Card
      className={cn(
        'transition-[transform,box-shadow] duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-0.5 hover:shadow-elevated',
        className,
      )}
      {...props}
    >
      <CardContent className="flex flex-col gap-3 p-6">
        {icon ? (
          <div className={cn('grid size-9 place-items-center rounded-full', iconClassName)}>
            {icon}
          </div>
        ) : null}
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-title font-semibold tracking-tight tabular-nums">
          {typeof value === 'number' ? formatValue(value, i18n.language, precision) : value}
          {unit ? (
            <span className="ml-1.5 text-subheading font-normal text-muted-foreground">{unit}</span>
          ) : null}
        </p>
        {sub ? <p className="-mt-1 truncate text-sm text-muted-foreground">{sub}</p> : null}
        {delta && TrendIcon ? (
          <p
            className={cn('inline-flex items-center gap-1.5 text-sm', TREND_TONE_CLASS[deltaTone])}
          >
            <TrendIcon aria-hidden="true" className="size-4" />
            {delta}
            <span className="sr-only">
              {deltaTrend === 'up'
                ? t('statCard.increase')
                : deltaTrend === 'down'
                  ? t('statCard.decrease')
                  : t('statCard.stable')}
            </span>
          </p>
        ) : null}
        {sparkline && sparkline.length >= 2 ? <Sparkline values={sparkline} /> : null}
      </CardContent>
    </Card>
  )
}

export { StatCard, type StatCardProps }
