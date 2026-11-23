/**
 * F13 — Cartes statistiques du tableau de bord.
 *
 * Les sept cartes affichent les agrégations calculées côté serveur (blocs
 * `sessions` et `muscles` de `GET /athletes/{id}/summary/`) : le frontend ne
 * recalcule rien (décision d'architecture n°6). Chaque carte rend son propre
 * état chargement / erreur, pour qu'une indisponibilité n'emporte pas le reste
 * de la page. Les pastilles d'icône utilisent les tokens catégoriels du thème
 * (`bg-chart-N/15 text-chart-N`) — aucune couleur en dur. Le delta 7 j compare
 * la fenêtre glissante courante à la précédente (`previous_7d_count`), en
 * teinte neutre : une hausse n'est pas automatiquement « bonne ».
 */

import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  CloudOff,
  Dumbbell,
  Flame,
  History,
  Timer,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatCard } from '@/components/StatCard'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import type { AthleteSummary } from '@/features/athletes/athleteApi'
import { formatDateTime, formatTotalSeconds } from '@/features/sessions/format'

/** Bloc `sessions` de la synthèse (agrégats calculés côté serveur). */
type SummarySessions = AthleteSummary['sessions']
/** Bloc `muscles` de la synthèse (fenêtre fixe 30 j, tri value desc backend). */
type SummaryMuscles = AthleteSummary['muscles']

type CardState = 'loading' | 'error' | 'ready'

interface DashboardStatCardProps {
  state: CardState
  label: string
  value?: string | number
  unit?: string
  sub?: string
  icon?: React.ReactNode
  iconClassName?: string
  /** Variation pré-formatée (delta 7 j) ; teinte neutre, jamais sémantique. */
  delta?: string
  deltaTrend?: 'up' | 'down' | 'flat'
  onRetry: () => void
}

/** Une carte avec son propre état erreur (isolement par carte). */
function DashboardStatCard({
  state,
  label,
  value = '',
  unit,
  sub,
  icon,
  iconClassName,
  delta,
  deltaTrend,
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

  return (
    <StatCard
      label={label}
      value={value}
      unit={unit}
      sub={sub}
      icon={icon}
      iconClassName={iconClassName}
      delta={delta}
      deltaTrend={deltaTrend}
      deltaTone="neutral"
    />
  )
}

/** Delta fenêtre courante vs précédente ; `null` sans base comparable (0). */
function previousWindowDelta(
  current: number,
  previous: number,
): { pct: number; trend: 'up' | 'down' | 'flat' } | null {
  if (previous <= 0) return null
  const pct = ((current - previous) / previous) * 100
  return { pct, trend: current > previous ? 'up' : current < previous ? 'down' : 'flat' }
}

function formatSignedPct(pct: number, language: string): string {
  const formatted = new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(
    Math.abs(pct),
  )
  return pct > 0 ? `+${formatted}` : pct < 0 ? `−${formatted}` : '0'
}

interface StatCardsRowProps {
  isPending: boolean
  isError: boolean
  /** Bloc `sessions` de la synthèse (absent tant que la requête est en cours). */
  sessions: SummarySessions | undefined
  /** Bloc `muscles` de la synthèse (fenêtre fixe, indépendante de la période). */
  muscles: SummaryMuscles | undefined
  onRetry: () => void
}

/** Rangée de cartes : séances 7/30 j (+ delta), durée, dernière séance, à
 * examiner, groupes musculaires actifs et zone la plus sollicitée. */
export function StatCardsRow({
  isPending,
  isError,
  sessions,
  muscles,
  onRetry,
}: StatCardsRowProps) {
  const { t, i18n } = useTranslation()
  const state: CardState = isPending ? 'loading' : isError ? 'error' : 'ready'

  const lastSession = sessions?.last_session ?? null
  const lastSessionSub = lastSession
    ? (lastSession.exercise?.name ?? t(`sessions.types.${lastSession.session_type}`))
    : t('appDashboard.stats.noSessions')

  // Deltas 7 j et 30 j (fenêtre précédente en base) — teinte neutre, jamais
  // sémantique ; absents sans base comparable (précédent = 0).
  const weekDelta = previousWindowDelta(sessions?.count_7d ?? 0, sessions?.previous_7d_count ?? 0)
  const monthDelta = previousWindowDelta(
    sessions?.count_30d ?? 0,
    sessions?.previous_30d_count ?? 0,
  )
  const weekDeltaLabel = weekDelta
    ? t('appDashboard.stats.deltaVsPrevious', {
        pct: formatSignedPct(weekDelta.pct, i18n.language),
      })
    : undefined
  const monthDeltaLabel = monthDelta
    ? t('appDashboard.stats.deltaVsPrevious30', {
        pct: formatSignedPct(monthDelta.pct, i18n.language),
      })
    : undefined

  // Zone la plus sollicitée : premier groupe du backend (tri value desc).
  const topZone = muscles?.groups[0] ?? null
  const topZoneSub = topZone
    ? `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(topZone.value)} µV`
    : undefined

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.sessionsLast7Days')}
        value={sessions?.count_7d ?? 0}
        icon={<CalendarDays aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-1/15 text-chart-1"
        delta={weekDeltaLabel}
        deltaTrend={weekDelta?.trend}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.sessionsLast30Days')}
        value={sessions?.count_30d ?? 0}
        icon={<CalendarRange aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-2/15 text-chart-2"
        delta={monthDeltaLabel}
        deltaTrend={monthDelta?.trend}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.totalDuration')}
        value={formatTotalSeconds(sessions?.total_duration_s ?? null, t)}
        icon={<Timer aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-3/15 text-chart-3"
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.lastSession')}
        value={lastSession ? formatDateTime(lastSession.created_at, i18n.language) : '—'}
        sub={lastSessionSub}
        icon={<History aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-4/15 text-chart-4"
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.attention')}
        value={sessions?.attention_count ?? 0}
        icon={<AlertTriangle aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-5/15 text-chart-5"
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.activeMuscles')}
        value={muscles?.groups.length ?? 0}
        icon={<Dumbbell aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-6/15 text-chart-6"
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.topZone')}
        value={topZone?.name ?? '—'}
        sub={topZoneSub}
        icon={<Flame aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-7/15 text-chart-7"
        onRetry={onRetry}
      />
    </div>
  )
}
