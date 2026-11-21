import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

import { formatDurationS, formatMetricDisplay, formatRatioPercent } from '../format'
import type { AllMetricId, MetricValue } from '../types'

/**
 * Valeur d'un indicateur → chaîne affichée (convention commune au tableau :
 * durée en `mm:ss`, rapport en pourcentage, sinon nombre localisé plafonné à
 * la précision du catalogue). `null` → « — » (comme dans `format.ts`).
 */
export function formatMetricValue(
  id: AllMetricId,
  value: number | null,
  locale: string,
  precision: number,
): string {
  if (value === null) return '—'
  switch (id) {
    case 'active_duration':
      return formatDurationS(value)
    case 'activation_ratio':
      return formatRatioPercent(value, locale)
    default:
      return formatMetricDisplay(value, locale, precision)
  }
}

interface MetricCardProps {
  /** Identifiant de l'indicateur (libellé/description via `analytics.metrics.<id>`). */
  metric: AllMetricId
  /** Valeur prête à l'affichage (modèle d'affichage `mapping.ts`). */
  value: MetricValue
}

/**
 * Carte compacte d'un indicateur : libellé (infobulle = définition), valeur
 * formatée + unité, badge « % MVC » si le backend a normalisé la valeur.
 */
export function MetricCard({ metric, value }: MetricCardProps) {
  const { t, i18n } = useTranslation()

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-4">
      <TooltipProvider delayDuration={100}>
        <Tooltip>
          <TooltipTrigger asChild>
            {/* Bouton : le libellé reste accessible au clavier pour lire la définition. */}
            <button
              type="button"
              className="self-start rounded-xs text-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t(`analytics.metrics.${metric}.label`)}
            </button>
          </TooltipTrigger>
          <TooltipContent>{t(`analytics.metrics.${metric}.description`)}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-2xl font-semibold tabular-nums tracking-tight">
          {formatMetricValue(metric, value.value, i18n.language, value.precision)}
        </span>
        {value.unit ? <span className="text-sm text-muted-foreground">{value.unit}</span> : null}
        {value.normalized ? (
          <Badge variant="secondary" className="ml-auto">
            {t('analytics.table.mvc')}
          </Badge>
        ) : null}
      </div>
    </div>
  )
}
