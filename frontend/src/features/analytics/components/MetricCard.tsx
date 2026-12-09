import { useTranslation } from 'react-i18next'

import { ActivityRing } from '@/components/ActivityRing'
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

/**
 * Teinte d'accent par indicateur (palette catégorielle F03) : chaque carte porte
 * la couleur de sa donnée (philosophie « bento » : qu'aucune carte ne ressemble à
 * une autre). Référence de token (`var(--chart-N)`) — jamais de couleur en dur.
 */
const METRIC_ACCENT_VAR: Record<AllMetricId, string> = {
  rms: '--chart-1',
  mav: '--chart-2',
  iemg: '--chart-3',
  peak: '--chart-4',
  mean_frequency: '--chart-5',
  median_frequency: '--chart-6',
  zero_crossing: '--chart-7',
  waveform_length: '--chart-8',
  active_duration: '--chart-3',
  activation_ratio: '--chart-1',
  repetition_count: '--chart-2',
}

interface MetricCardProps {
  /** Identifiant de l'indicateur (libellé/description via `analytics.metrics.<id>`). */
  metric: AllMetricId
  /** Valeur prête à l'affichage (modèle d'affichage `mapping.ts`). */
  value: MetricValue
}

/**
 * Carte d'un indicateur : pastille d'accent, libellé en majuscules espacées
 * (infobulle = définition), grande valeur + unité, badge « % MVC » si le backend
 * a normalisé, et anneau d'activité pour les métriques bornées 0–100.
 */
export function MetricCard({ metric, value }: MetricCardProps) {
  const { t, i18n } = useTranslation()
  const accentVar = METRIC_ACCENT_VAR[metric]

  // Anneau seulement pour une échelle naturelle 0–100 : rapport d'activation ou
  // valeur normalisée en % MVC (l'arc est borné à 100, le chiffre reste exact).
  const bounded = metric === 'activation_ratio' || value.normalized
  const fraction =
    bounded && value.value !== null ? Math.min(100, Math.max(0, value.value)) / 100 : null

  return (
    <div className="group flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 shadow-card transition-[transform,box-shadow] duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-0.5 hover:shadow-elevated">
      <div className="flex min-w-0 flex-col gap-1.5">
        <TooltipProvider delayDuration={100}>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* Bouton : le libellé reste accessible au clavier pour lire la définition. */}
              <button
                type="button"
                className="flex items-center gap-1.5 self-start rounded-xs text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: `var(${accentVar})` }}
                />
                {t(`analytics.metrics.${metric}.label`)}
              </button>
            </TooltipTrigger>
            <TooltipContent>{t(`analytics.metrics.${metric}.description`)}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-3xl font-bold tracking-tight tabular-nums text-card-foreground">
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
      {fraction !== null ? <ActivityRing fraction={fraction} accentVar={accentVar} /> : null}
    </div>
  )
}
