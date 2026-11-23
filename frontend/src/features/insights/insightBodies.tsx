import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'

import type {
  InsightBalanceData,
  InsightFatigueData,
  InsightMovementData,
  InsightMuscleChannel,
} from './insightsApi'
import { formatNumber, formatPercent, MISSING } from './format'

/**
 * Corps de données des insights (F15) — partagés entre la carte d'insight et
 * les réponses de l'assistant (mêmes payloads backend, mêmes règles
 * d'affichage : `null` → « — », jamais d'interprétation).
 */

/** Code muscle → nom localisé (catalogue F08) ; `null` tant que le catalogue charge. */
export type MuscleNames = ReadonlyMap<string, string> | null

function muscleDisplayName(code: string | null, muscleNames: MuscleNames): string | null {
  if (code === null) return null
  return muscleNames?.get(code) ?? code
}

/** Top 3 canaux par RMS moyen (`muscle` insight, réponse `muscle_load` séance). */
export function MuscleChannels({
  channels,
  muscleNames = null,
}: {
  channels: InsightMuscleChannel[]
  muscleNames?: MuscleNames
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  return (
    <ul className="space-y-2">
      {channels.map((channel) => {
        const name = muscleDisplayName(channel.muscle_code, muscleNames)
        const sideLabel =
          channel.side === 'left'
            ? t('insights.side.left')
            : channel.side === 'right'
              ? t('insights.side.right')
              : null
        return (
          <li key={channel.channel_id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium">
              {name ?? t('insights.cards.muscle.noMuscleDeclared')}
            </span>
            {sideLabel ? (
              <Badge variant="secondary" className="text-xs">
                {sideLabel}
              </Badge>
            ) : null}
            <span className="ml-auto tabular-nums text-muted-foreground">
              RMS {formatNumber(channel.mean_rms, locale)}
              {channel.share_pct !== null ? (
                <>
                  {' '}
                  ·{' '}
                  {t('insights.cards.muscle.share', {
                    value: formatNumber(channel.share_pct, locale),
                  })}
                </>
              ) : null}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Répétitions + normes IMU (`movement` insight / `activity_evolution` en contexte séance). */
export function MovementMetrics({ data }: { data: InsightMovementData }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  const rows: Array<[string, string]> = [
    [t('insights.cards.movement.repetitionCount'), formatNumber(data.repetition_count, locale, 0)],
    [
      t('insights.cards.movement.angularSpeedMean'),
      formatNumber(data.angular_speed_mean, locale, 2),
    ],
    [t('insights.cards.movement.accelNormMean'), formatNumber(data.accel_norm_mean, locale, 2)],
    [t('insights.cards.movement.duration'), formatNumber(data.duration_s, locale, 1)],
  ]

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Dérive de fréquence médiane (`fatigue` insight / `fatigue_trend`). */
export function FatigueMetrics({ data }: { data: InsightFatigueData }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  const directionLabel =
    data.direction === null ? MISSING : t(`insights.cards.fatigue.direction.${data.direction}`)

  const rows: Array<[string, string]> = [
    [t('insights.cards.fatigue.drift'), formatPercent(data.drift_pct, locale)],
    [t('insights.cards.fatigue.directionLabel'), directionLabel],
    [t('insights.cards.fatigue.windowsUsed'), formatNumber(data.windows_used, locale, 0)],
  ]

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Paires G/D du placement déclaré (`balance` insight / `left_right_balance` séance). */
export function BalancePairs({
  data,
  muscleNames = null,
}: {
  data: InsightBalanceData
  muscleNames?: MuscleNames
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  if (!data.comparable) {
    return (
      <p className="text-sm text-muted-foreground">{t('insights.cards.balance.notComparable')}</p>
    )
  }

  return (
    <dl className="space-y-2">
      {data.pairs.map((pair, index) => (
        <div key={index} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          <dt className="font-medium">
            {muscleDisplayName(pair.muscle_code, muscleNames) ??
              t('insights.cards.muscle.noMuscleDeclared')}
          </dt>
          <dd className="text-right tabular-nums text-muted-foreground">
            {t('insights.cards.balance.left')} {formatNumber(pair.left, locale)} ·{' '}
            {t('insights.cards.balance.right')} {formatNumber(pair.right, locale)} ·{' '}
            {t('insights.cards.balance.diff')} {formatPercent(pair.diff_pct, locale)}
          </dd>
        </div>
      ))}
    </dl>
  )
}
