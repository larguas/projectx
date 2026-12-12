/**
 * F13 — Cartes statistiques du tableau de bord (style « Apple Santé »).
 *
 * Les cartes affichent les agrégations calculées côté serveur (blocs
 * `sessions` et `muscles` de `GET /athletes/{id}/summary/`) : le frontend ne
 * recalcule rien (décision d'architecture n°6). La carte « Poids » (F22) suit
 * sa propre requête (endpoint de progression, profil propio uniquement).
 * Chaque carte est « graph-first » :
 * un graphe léger en roue d'affichage (Bars / Aire / Anneau / Histogramme de
 * groupe) situe le chiffre dedans — le libellé reste brut et lisible.
 * Chaque carte rend son propre état chargement / erreur, pour qu'une
 * indisponibilité n'emporte pas le reste de la page. Les pastilles d'icône
 * utilisent les tokens catégoriels du thème (`bg-chart-N/15 text-chart-N`) —
 * aucune couleur en dur. Le delta 7 j compare la fenêtre glissante courante à
 * la précédente (`previous_7d_count`), en teinte neutre : une hausse n'est pas
 * automatiquement « bonne ».
 */

import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  CloudOff,
  Dumbbell,
  Flame,
  History,
  Scale,
  Timer,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatCard } from '@/components/StatCard'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import type { AthleteSummary } from '@/features/athletes/athleteApi'
import type { BodyWeightProgress } from '@/features/body-weight/bodyWeightApi'
import { formatTotalSeconds } from '@/features/sessions/format'

import type { DashboardCardState } from './hooks'
import {
  DayBars,
  DurationArea,
  GroupBars,
  MiniSparkline,
  RingProgress,
  SessionDuration,
  WeightArea,
  WindowComparison,
} from './statVisuals'

/** Bloc `sessions` de la synthèse (agrégats calculés côté serveur). */
type SummarySessions = AthleteSummary['sessions']
/** Bloc `muscles` de la synthèse (fenêtre fixe 30 j, tri value desc backend). */
type SummaryMuscles = AthleteSummary['muscles']
/** Bloc `daily_activity` — jours UTC les plus récents, dans l'ordre. */
type SummaryDay = AthleteSummary['daily_activity']['days'][number]

type CardState = 'loading' | 'error' | 'ready'

interface DashboardStatCardProps {
  state: CardState
  label: string
  value?: string | number
  unit?: string
  sub?: React.ReactNode
  icon?: React.ReactNode
  iconClassName?: string
  /** Variation pré-formatée (delta 7 j) ; teinte neutre, jamais sémantique. */
  delta?: string
  deltaCaption?: string
  deltaTrend?: 'up' | 'down' | 'flat'
  /** Graphique optionnel (éléments dominant en bas de carte). */
  visual?: React.ReactNode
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
  deltaCaption,
  deltaTrend,
  visual,
  onRetry,
}: DashboardStatCardProps) {
  const { t } = useTranslation()

  if (state === 'loading') return <StatCard label={label} value="" loading />

  if (state === 'error') {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-5 sm:p-6">
          <p className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            {label}
          </p>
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
      deltaCaption={deltaCaption}
      deltaTrend={deltaTrend}
      deltaTone="neutral"
      visual={visual}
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

/** Masse (kg) localisée, une décimale — comme la synthèse du suivi pondéral. */
function formatKg(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value)
}

/** Données de la carte « Poids » (suivi pondéral F22, profil propio uniquement). */
interface WeightCardData {
  state: DashboardCardState
  /** Progression (points, poids courant, dernière pesée) ; `undefined` pendant le chargement. */
  progress: BodyWeightProgress | undefined
  onRetry: () => void
}

interface StatCardsRowProps {
  isPending: boolean
  isError: boolean
  /** Bloc `sessions` de la synthèse (absent tant que la requête est en cours). */
  sessions: SummarySessions | undefined
  /** Bloc `muscles` de la synthèse (fenêtre fixe, indépendante de la période). */
  muscles: SummaryMuscles | undefined
  /** 14 jours d'activité UTC (pour les graphes des cartes 7 j / durée). */
  days?: readonly SummaryDay[]
  /**
   * Carte « Poids » : progression pondérale du profil « soi » (endpoint de
   * progression séparé). `undefined` quand l'athlète consulté n'est pas le
   * profil propio — le suivi pondéral est propriétaire côté API, la carte est
   * alors masquée.
   */
  weight?: WeightCardData
  onRetry: () => void
}

/** Rangée de cartes graph-first : séances 7/30 j (+ delta), durée, poids, dernière séance,
 * à examiner, groupes musculaires actifs et zone la plus sollicitée. */
export function StatCardsRow({
  isPending,
  isError,
  sessions,
  muscles,
  days,
  weight,
  onRetry,
}: StatCardsRowProps) {
  const { t, i18n } = useTranslation()
  const state: CardState = isPending ? 'loading' : isError ? 'error' : 'ready'

  const lastSession = sessions?.last_session ?? null
  const lastSessionStartMs = lastSession?.started_at ? Date.parse(lastSession.started_at) : NaN
  const lastSessionEndMs = lastSession?.ended_at ? Date.parse(lastSession.ended_at) : NaN
  const lastSessionSeconds =
    Number.isFinite(lastSessionStartMs) &&
    Number.isFinite(lastSessionEndMs) &&
    lastSessionEndMs > lastSessionStartMs
      ? Math.round((lastSessionEndMs - lastSessionStartMs) / 1000)
      : null
  const lastSessionMaxSeconds = Math.max(0, ...(days ?? []).map((day) => day.duration_s))
  const lastSessionValue = lastSession
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
        new Date(lastSession.created_at),
      )
    : '—'
  const lastSessionTime = lastSession
    ? new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(
        new Date(lastSession.created_at),
      )
    : null
  const lastSessionSub = lastSession
    ? (lastSession.exercise?.name ?? t(`sessions.types.${lastSession.session_type}`))
    : t('appDashboard.stats.noSessions')

  // Deltas 7 j et 30 j (fenêtre précédente en base) — teinte neutre, jamais
  // sémantique ; absents sans base comparable (précédent = 0). Pct et caption
  // sont séparés pour une lisibilité en deux temps (chiffre gras + légende).
  const weekDelta = previousWindowDelta(sessions?.count_7d ?? 0, sessions?.previous_7d_count ?? 0)
  const monthDelta = previousWindowDelta(
    sessions?.count_30d ?? 0,
    sessions?.previous_30d_count ?? 0,
  )
  const weekDeltaPct = weekDelta ? `${formatSignedPct(weekDelta.pct, i18n.language)} %` : undefined
  const monthDeltaPct = monthDelta
    ? `${formatSignedPct(monthDelta.pct, i18n.language)} %`
    : undefined
  const weekDeltaCaption = weekDelta ? t('appDashboard.stats.deltaVsPrevious') : undefined
  const monthDeltaCaption = monthDelta ? t('appDashboard.stats.deltaVsPrevious30') : undefined

  // Zone la plus sollicitée : premier groupe du backend (tri value desc).
  const topZone = muscles?.groups[0] ?? null
  const topZoneSub = topZone
    ? `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(topZone.value)} µV`
    : undefined

  // Graphes : 7 jours pour « Séances 7 j », 14 jours pour la durée, les trois
  // groupes les plus actifs pour « Groupes actifs », la tendance µV de la zone
  // la plus sollicitée pour la carte de zone.
  const last7Days = (days ?? []).slice(-7)
  const topGroups = (muscles?.groups ?? []).slice(0, 3)
  const topZoneTrend = topZone?.trend ?? []

  // Carte « Poids » : valeurs servies par l'endpoint de progression (rien n'est
  // recalculé ici). `weight` absent → carte masquée (athlète non propio).
  const weightProgress = weight?.progress
  const currentWeight = weightProgress?.current_weight_kg ?? null
  const lastWeighIn = weightProgress?.last_logged_on
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
        new Date(weightProgress.last_logged_on),
      )
    : null

  const totalSessions30d = sessions?.count_30d ?? 0
  const attentionFraction =
    totalSessions30d > 0 ? (sessions?.attention_count ?? 0) / totalSessions30d : 0

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.sessionsLast7Days')}
        value={sessions?.count_7d ?? 0}
        icon={<CalendarDays aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-1/15 text-chart-1"
        delta={weekDeltaPct}
        deltaCaption={weekDeltaCaption}
        deltaTrend={weekDelta?.trend}
        visual={<DayBars days={last7Days} />}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.sessionsLast30Days')}
        value={sessions?.count_30d ?? 0}
        icon={<CalendarRange aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-2/15 text-chart-2"
        delta={monthDeltaPct}
        deltaCaption={monthDeltaCaption}
        deltaTrend={monthDelta?.trend}
        visual={
          <WindowComparison
            current={sessions?.count_30d ?? 0}
            previous={sessions?.previous_30d_count ?? 0}
            currentLabel={t('appDashboard.stats.windowCurrent')}
            previousLabel={t('appDashboard.stats.windowPrevious')}
            currentCaption={t('appDashboard.stats.windowCurrentCaption')}
            previousCaption={t('appDashboard.stats.windowPreviousCaption')}
          />
        }
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.totalDuration')}
        value={formatTotalSeconds(sessions?.total_duration_s ?? null, t)}
        icon={<Timer aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-3/15 text-chart-3"
        visual={<DurationArea days={days ?? []} />}
        onRetry={onRetry}
      />
      {weight ? (
        <DashboardStatCard
          state={weight.state}
          label={t('appDashboard.stats.bodyWeight')}
          value={currentWeight !== null ? formatKg(currentWeight, i18n.language) : '—'}
          unit={currentWeight !== null ? 'kg' : undefined}
          sub={
            lastWeighIn !== null
              ? t('appDashboard.stats.lastWeighIn', { date: lastWeighIn })
              : t('bodyWeight.summary.noEntry')
          }
          icon={<Scale aria-hidden="true" className="size-4" />}
          iconClassName="bg-chart-8/15 text-chart-8"
          visual={<WeightArea points={weightProgress?.points ?? []} />}
          onRetry={weight.onRetry}
        />
      ) : null}
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.lastSession')}
        value={lastSessionValue}
        sub={
          lastSession ? (
            <>
              <span className="text-muted-foreground">{lastSessionTime}</span>
              <span aria-hidden="true" className="mx-1.5 text-muted-foreground/60">
                ·
              </span>
              {lastSessionSub}
            </>
          ) : (
            t('appDashboard.stats.noSessions')
          )
        }
        icon={<History aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-4/15 text-chart-4"
        visual={
          <SessionDuration
            seconds={lastSessionSeconds}
            startAt={lastSession?.started_at ?? null}
            endAt={lastSession?.ended_at ?? null}
            maxSeconds={lastSessionMaxSeconds}
            warningsCount={lastSession?.warnings.length ?? 0}
          />
        }
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.attention')}
        value={sessions?.attention_count ?? 0}
        sub={t('appDashboard.stats.attentionSub', { total: totalSessions30d })}
        icon={<AlertTriangle aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-5/15 text-chart-5"
        visual={
          <RingProgress
            fraction={attentionFraction}
            count={sessions?.attention_count ?? 0}
            total={totalSessions30d}
            accent="var(--warning)"
            className="mt-1"
          />
        }
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.activeMuscles')}
        value={muscles?.groups.length ?? 0}
        icon={<Dumbbell aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-6/15 text-chart-6"
        visual={<GroupBars groups={topGroups} />}
        onRetry={onRetry}
      />
      <DashboardStatCard
        state={state}
        label={t('appDashboard.stats.topZone')}
        value={topZone?.name ?? '—'}
        sub={topZoneSub}
        icon={<Flame aria-hidden="true" className="size-4" />}
        iconClassName="bg-chart-7/15 text-chart-7"
        visual={<MiniSparkline points={topZoneTrend} />}
        onRetry={onRetry}
      />
    </div>
  )
}
