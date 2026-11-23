import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog'
import { AssistantPanel } from '@/features/insights/AssistantPanel'
import { getInsights, type Insight } from '@/features/insights/insightsApi'
import { InsightCard } from '@/features/insights/InsightCard'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Skeleton } from '@/components/ui/skeleton'

/** Ordre fixe des insights renvoyés par le backend (feature 12). */
const INSIGHT_ORDER = ['muscle', 'movement', 'fatigue', 'balance', 'progress'] as const

/** Squelette de chargement : en-tête + 5 cartes. */
function InsightsSkeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-5 w-64" />
      <div className="grid gap-4 xl:grid-cols-2">
        {INSIGHT_ORDER.map((type) => (
          <Skeleton key={type} className="h-40 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

/**
 * Onglet « Insights » (F15, feature 12 backend) : lecture structurée de la
 * séance — 5 cartes dans l'ordre du contrat + assistant structuré. Le panneau
 * assistant gère lui-même son absence (404 → rien).
 */
export function InsightsTab({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()

  const insightsQuery = useQuery({
    queryKey: queryKeys.insights.session(sessionId),
    queryFn: () => getInsights(sessionId),
  })

  const { data: catalog } = useMuscleCatalog()
  const muscleNames = catalog ? new Map(catalog.muscles.map((m) => [m.code, m.name])) : null

  if (insightsQuery.isPending) return <InsightsSkeleton />

  if (insightsQuery.isError) {
    const error = insightsQuery.error
    // Séance non terminée (409) ou aucun run (404) : état vide honnête, pas d'erreur technique.
    if (
      error instanceof ApiError &&
      (error.code === 'session_not_completed' || error.code === 'no_run')
    ) {
      return (
        <EmptyState
          title={t('insights.title')}
          message={
            error.code === 'session_not_completed'
              ? t('insights.errors.notCompleted')
              : t('insights.errors.noRun')
          }
        />
      )
    }
    return <ErrorState onRetry={() => void insightsQuery.refetch()} />
  }

  const insights = insightsQuery.data.insights
  const ordered: Insight[] = [
    ...INSIGHT_ORDER.map((type) => insights.find((i) => i.type === type)).filter(
      (i): i is Insight => i !== undefined,
    ),
    // Types inattendus (évolution du contrat) : affichés en fin de liste.
    ...insights.filter((i) => !(INSIGHT_ORDER as readonly string[]).includes(i.type)),
  ]

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h2 className="text-subheading font-semibold tracking-tight">{t('insights.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('insights.description')}</p>
        <p className="text-xs text-muted-foreground">
          {t('insights.algorithmVersion', { version: insightsQuery.data.algorithm_version })}
        </p>
      </header>

      <div className="grid gap-4 xl:grid-cols-2">
        {ordered.map((insight) => (
          <InsightCard key={insight.type} insight={insight} muscleNames={muscleNames} />
        ))}
      </div>

      <AssistantPanel sessionId={sessionId} />
    </div>
  )
}
