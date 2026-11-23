import { useTranslation } from 'react-i18next'

import { CaveatList } from '@/components/CaveatList'
import { Card, CardContent, CardHeader } from '@/components/ui/card'

import type { MuscleNames } from './insightBodies'
import { BalancePairs, FatigueMetrics, MovementMetrics, MuscleChannels } from './insightBodies'
import { caveatLabel } from './format'
import {
  isInsightBalanceData,
  isInsightFatigueData,
  isInsightMovementData,
  isInsightMuscleData,
  isInsightProgressData,
  type Insight,
} from './insightsApi'
import { DataSufficiency } from './DataSufficiency'

interface InsightCardProps {
  insight: Insight
  /** Catalogue muscles (code → nom) ; `null` tant que le catalogue charge. */
  muscleNames?: MuscleNames
}

/**
 * Carte d'un insight structuré (F15) : titre, suffisance des données, résumé
 * lisible, corps de valeurs et réserves (`<CaveatList>` toujours affiché quand
 * le backend en renvoie). Insight `insufficient` → message explicite, aucune
 * interprétation (champs numériques à `null`).
 */
export function InsightCard({ insight, muscleNames = null }: InsightCardProps) {
  const { t } = useTranslation()

  const title = t(`insights.cards.${insight.type}.title`)
  const summary = t(`insights.cards.${insight.type}.summary`)
  const caveats = insight.caveats.map((code) => caveatLabel(t, code))

  return (
    <Card>
      <CardHeader className="gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-subheading font-semibold tracking-tight">{title}</h3>
          <DataSufficiency sufficiency={insight.sufficiency} />
        </div>
        <p className="text-sm text-muted-foreground">{summary}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {insight.sufficiency === 'insufficient' ? (
          <p className="text-sm font-medium text-foreground">
            {t('insights.insufficientMessage')}
          </p>
        ) : (
          <InsightBody insight={insight} muscleNames={muscleNames} />
        )}
        <CaveatList items={caveats} />
      </CardContent>
    </Card>
  )
}

/** Corps de valeurs par type d'insight (guards de runtime sur `data`). */
function InsightBody({ insight, muscleNames }: { insight: Insight; muscleNames: MuscleNames }) {
  const { t } = useTranslation()

  switch (insight.type) {
    case 'muscle':
      return isInsightMuscleData(insight.data) ? (
        <MuscleChannels channels={insight.data.channels} muscleNames={muscleNames} />
      ) : null
    case 'movement':
      return isInsightMovementData(insight.data) ? (
        <MovementMetrics data={insight.data} />
      ) : null
    case 'fatigue':
      return isInsightFatigueData(insight.data) ? (
        <FatigueMetrics data={insight.data} />
      ) : null
    case 'balance':
      return isInsightBalanceData(insight.data) ? (
        <BalancePairs data={insight.data} muscleNames={muscleNames} />
      ) : null
    case 'progress':
      return isInsightProgressData(insight.data) ? (
        <ProgressBody insight={insight} />
      ) : null
    default:
      // Type inconnu (évolution du contrat) : jamais de silence, repli neutre.
      return t('insights.insufficientMessage')
  }
}

/** Progression vs séance précédente : niveau + raisons (texte fourni par le backend). */
function ProgressBody({ insight }: { insight: Insight }) {
  const { t } = useTranslation()
  const data = isInsightProgressData(insight.data) ? insight.data : null

  if (!data || data.previous_session_id === null) {
    return <p className="text-sm text-muted-foreground">{t('insights.cards.progress.noPrevious')}</p>
  }

  const level = data.level ?? 'unknown'

  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{t('insights.cards.progress.level')}</dt>
        <dd className="text-right font-medium">{t(`comparability.${level}`)}</dd>
      </dl>
      {data.reasons.length > 0 ? (
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('insights.cards.progress.reasonsTitle')}
          </p>
          <ul className="list-disc space-y-0.5 pl-6 text-sm text-muted-foreground">
            {data.reasons.map((reason, index) => (
              <li key={index}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
