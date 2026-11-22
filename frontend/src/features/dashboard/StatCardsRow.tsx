/**
 * F13 — Cartes statistiques du tableau de bord.
 *
 * Les cinq cartes affichent les agrégations calculées côté serveur (bloc
 * `sessions` de `GET /athletes/{id}/summary/`) : le frontend ne recalcule rien
 * (décision d'architecture n°6). Chaque carte rend son propre état chargement /
 * erreur, pour qu'une indisponibilité n'emporte pas le reste de la page.
 */

import type { TFunction } from 'i18next'
import { CloudOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatCard } from '@/components/StatCard'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import type { AthleteSummary } from '@/features/athletes/athleteApi'
import { formatDateTime } from '@/features/sessions/format'

/** Bloc `sessions` de la synthèse (agrégats calculés côté serveur). */
type SummarySessions = AthleteSummary['sessions']

type CardState = 'loading' | 'error' | 'ready'

interface DashboardStatCardProps {
  state: CardState
  label: string
  value?: string | number
  unit?: string
  sub?: string
  onRetry: () => void
}

/** Une carte avec son propre état erreur (isolement par carte). */
function DashboardStatCard({
  state,
  label,
  value = '',
  unit,
  sub,
  onRetry,
}: DashboardStatCardProps) {
  const { t } = useTranslation()

  if (state === 'loading') return <StatCard label={label} value="" loading />

  if (state === 'error') {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-6">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p role="alert" className="flex items-center gap-2 text-sm font-medium text-destructive">
            <CloudOff aria-hidden="true" className="size-4 shrink-0" />
            {t('appDashboard.stats.error')}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  return <StatCard label={label} value={value} unit={unit} sub={sub} />
}

/** Durée cumulée en secondes → libellé localisé (« 3 h 15 » / « 45 min »). */
function formatTotalDuration(totalS: number | null, t: TFunction): string {
  if (totalS === null) return '—'
  const totalMinutes = Math.round(totalS / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return t('sessions.duration.hours', { h: hours, m: minutes })
  return t('sessions.duration.minutes', { m: minutes })
}

interface StatCardsRowProps {
  isPending: boolean
  isError: boolean
  /** Bloc `sessions` de la synthèse (absent tant que la requête est en cours). */
  sessions: SummarySessions | undefined
  onRetry: () => void
}

/** Rangée de cartes : séances 7 j / 30 j, durée cumulée, dernière séance, à examiner. */
export function StatCardsRow({ isPending, isError, sessions, onRetry }: StatCardsRowProps) {
  const { t, i18n } = useTranslation()
  const state: CardState = isPending ? 'loading' : isError ? 'error' : 'ready'

  const lastSession = sessions?.last_session ?? null
  const lastSessionSub = lastSession
    ? (lastSession.exercise?.name ?? t(`sessions.types.${lastSession.session_type}`))
    : t('appDashboard.stats.noSessions')

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.sessionsLast7Days')}
        value={sessions?.count_7d ?? 0}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.sessionsLast30Days')}
        value={sessions?.count_30d ?? 0}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.totalDuration')}
        value={formatTotalDuration(sessions?.total_duration_s ?? null, t)}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.lastSession')}
        value={lastSession ? formatDateTime(lastSession.created_at, i18n.language) : '—'}
        sub={lastSessionSub}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.attention')}
        value={sessions?.attention_count ?? 0}
        onRetry={onRetry}
      />
    </div>
  )
}
