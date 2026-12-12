/**
 * F22 — Indicateurs du suivi pondéral.
 *
 * Toutes les valeurs viennent de l'endpoint de progression (calculées côté
 * serveur) : poids courant, objectif et écart, tendance hebdomadaire. Le
 * frontend formate et traduit, il ne recalcule rien.
 */

import { Scale, Target, TrendingUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatCard } from '@/components/StatCard'

import type { BodyWeightProgress } from './bodyWeightApi'

interface WeightSummaryProps {
  progress: BodyWeightProgress | undefined
  loading: boolean
}

/** Formatage d'une masse (kg) selon la langue active. */
function formatKg(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value)
}

export function WeightSummary({ progress, loading }: WeightSummaryProps) {
  const { t, i18n } = useTranslation()

  const current = progress?.current_weight_kg ?? null
  const target = progress?.target_weight_kg ?? null
  const distance = progress?.distance_to_goal_kg ?? null
  const direction = progress?.direction ?? null
  const trend = progress?.trend_kg_per_week ?? null
  const trendPercent = progress?.trend_percent_per_week ?? null

  // Écart à l'objectif : formulation selon la direction calculée par le backend.
  const goalSub =
    target === null || distance === null
      ? t('bodyWeight.summary.goalNoTarget')
      : direction === 'maintain'
        ? t('bodyWeight.summary.goalReached')
        : direction === 'gain'
          ? t('bodyWeight.summary.toGain', { kg: formatKg(Math.abs(distance), i18n.language) })
          : t('bodyWeight.summary.toLose', { kg: formatKg(Math.abs(distance), i18n.language) })

  // Tendance hebdomadaire : absente sous deux pesées (le backend renvoie null).
  const trendValue =
    trend === null ? '—' : `${trend > 0 ? '+' : ''}${formatKg(trend, i18n.language)} kg`
  const trendPercentLabel =
    trendPercent === null
      ? undefined
      : `${trendPercent > 0 ? '+' : ''}${formatKg(trendPercent, i18n.language)} %`
  const trendCaption =
    trend === null
      ? t('bodyWeight.summary.trendNeedMore')
      : trendPercentLabel !== undefined
        ? t('bodyWeight.summary.trendPerWeekPercent', { percent: trendPercentLabel })
        : t('bodyWeight.summary.trendPerWeek')

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatCard
        loading={loading}
        label={t('bodyWeight.summary.currentLabel')}
        value={current !== null ? formatKg(current, i18n.language) : '—'}
        unit={current !== null ? 'kg' : undefined}
        sub={
          progress?.last_logged_on
            ? t('bodyWeight.summary.lastLogged', {
                date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
                  new Date(progress.last_logged_on),
                ),
              })
            : t('bodyWeight.summary.noEntry')
        }
        icon={<Scale aria-hidden />}
        iconClassName="bg-chart-1/15 text-chart-1"
      />
      <StatCard
        loading={loading}
        label={t('bodyWeight.summary.goalLabel')}
        value={target !== null ? formatKg(target, i18n.language) : '—'}
        unit={target !== null ? 'kg' : undefined}
        sub={goalSub}
        icon={<Target aria-hidden />}
        iconClassName="bg-chart-2/15 text-chart-2"
      />
      <StatCard
        loading={loading}
        label={t('bodyWeight.summary.trendLabel')}
        value={trendValue}
        delta={trendPercentLabel}
        deltaCaption={trendCaption}
        deltaTrend={trend === null ? undefined : trend < 0 ? 'down' : trend > 0 ? 'up' : 'flat'}
        // Teinte neutre assumée : une variation de poids n'est ni bonne ni
        // mauvaise en soi — l'objectif (carte « Objectif ») donne le sens.
        deltaTone="neutral"
        sub={
          progress && progress.entry_count >= 2
            ? t('bodyWeight.summary.trendBasedOn', { count: progress.entry_count })
            : t('bodyWeight.summary.trendNeedMore')
        }
        icon={<TrendingUp aria-hidden />}
        iconClassName="bg-chart-3/15 text-chart-3"
      />
    </div>
  )
}
