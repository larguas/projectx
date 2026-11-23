import { useMutation, useQuery } from '@tanstack/react-query'
import { RefreshCw, Send, ShieldCheck, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useRef, useState } from 'react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { findOwnProfile } from '@/features/athletes/athleteApi'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'
import { CaveatList } from '@/components/CaveatList'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'

import { AnswerSources } from './AnswerSources'
import {
  BalancePairs,
  FatigueMetrics,
  MovementMetrics,
  MuscleChannels,
  type MuscleNames,
} from './insightBodies'
import { caveatLabel, formatNumber, formatPercent } from './format'
import {
  askAssistant,
  getAssistantStatus,
  isAssistantActivityEvolution,
  isAssistantBalanceData,
  isAssistantGeneralAnswer,
  isAssistantMuscleLoadPeriod,
  isInsightBalanceData,
  isInsightFatigueData,
  isInsightMovementData,
  isInsightMuscleData,
  type AssistantBalancePeriod,
  type AssistantQueryResponse,
} from './insightsApi'
import { InsightCard } from './InsightCard'

/** Longueurs de question acceptées (contrat backend : 1 à 500 caractères). */
const MIN_QUESTION = 1
const MAX_QUESTION = 500

/** Contexte de la question : séance ouverte XOR période (30 derniers jours). */
type AssistantContext = 'session' | 'period'

interface Turn {
  id: number
  question: string
  state: 'thinking' | 'error' | 'done'
  response?: AssistantQueryResponse
}

/** Bornes ISO `YYYY-MM-DD` des 30 derniers jours (période par défaut du backend). */
function last30DaysPeriod(): { from: string; to: string } {
  const to = new Date()
  const from = new Date()
  from.setDate(from.getDate() - 29)
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) }
}

/** Intentions pour lesquelles un libellé de suggestion existe (les autres ne sont pas proposés). */
const SUGGESTION_IDS = [
  'muscle_load',
  'activity_evolution',
  'fatigue_trend',
  'left_right_balance',
  'general',
] as const

/**
 * Assistant structuré (F15, feature 12 backend) : conversation en MÉMOIRE DE
 * PAGE uniquement (aucun stockage local), réponses structurées par intention.
 *
 * Absence de la fonctionnalité : `GET /assistant/` → 404 → le panneau ne rend
 * RIEN (ni placeholder, ni erreur). Refus médical et hors périmètre arrivent
 * en 200 avec `answer = null` : messages dédiés, jamais d'erreur technique.
 */
export function AssistantPanel({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()

  // TOUS les hooks d'abord (règles des hooks), retours précoces ensuite.
  const statusQuery = useQuery({
    queryKey: queryKeys.assistant.status(),
    queryFn: getAssistantStatus,
  })
  const { data: athletes } = useAuthorizedAthletes()
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId)
  const { data: catalog } = useMuscleCatalog()

  const [context, setContext] = useState<AssistantContext>('session')
  const [draft, setDraft] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const nextTurnId = useRef(1)

  const ownProfile = athletes ? findOwnProfile(athletes) : undefined
  const athleteId = activeAthleteId ?? ownProfile?.id ?? null
  const viewedAthlete = athletes?.find((a) => a.id === activeAthleteId)
  const muscleNames: MuscleNames = catalog
    ? new Map(catalog.muscles.map((m) => [m.code, m.name]))
    : null

  const askMutation = useMutation({
    mutationFn: ({ question }: { id: number; question: string }) =>
      askAssistant({
        athleteId: athleteId as string,
        question,
        ...(context === 'session' ? { sessionId } : { period: last30DaysPeriod() }),
      }),
    onSuccess: (response, variables) =>
      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === variables.id ? { ...turn, state: 'done', response } : turn,
        ),
      ),
    onError: (_error, variables) =>
      setTurns((prev) =>
        prev.map((turn) => (turn.id === variables.id ? { ...turn, state: 'error' } : turn)),
      ),
  })

  // Absence de la feature (404) → rien du tout ; tant que le statut charge,
  // on ne monte aucun squelette pour ne pas promettre un panneau qui n'existe pas.
  if (statusQuery.isPending) return null
  if (statusQuery.isError) {
    if (statusQuery.error instanceof ApiError && statusQuery.error.status === 404) return null
    return (
      <Card>
        <CardContent className="p-6">
          <ErrorState onRetry={() => void statusQuery.refetch()} />
        </CardContent>
      </Card>
    )
  }
  if (!statusQuery.data.enabled) return null

  function ask(question: string) {
    const trimmed = question.trim()
    if (trimmed.length < MIN_QUESTION || trimmed.length > MAX_QUESTION) return
    if (athleteId === null || askMutation.isPending) return
    const id = nextTurnId.current++
    setTurns((prev) => [...prev, { id, question: trimmed, state: 'thinking' }])
    askMutation.mutate({ id, question: trimmed })
  }

  function retry(turn: Turn) {
    if (askMutation.isPending) return
    setTurns((prev) => prev.map((t) => (t.id === turn.id ? { ...t, state: 'thinking' } : t)))
    askMutation.mutate({ id: turn.id, question: turn.question })
  }

  const suggestions = statusQuery.data.suggested_questions.filter((id) =>
    (SUGGESTION_IDS as readonly string[]).includes(id),
  )

  return (
    <Card className="lg:sticky lg:top-6">
      <CardHeader className="gap-1">
        <h2 className="text-subheading font-semibold tracking-tight">
          {t('insights.assistant.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('insights.assistant.description')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Bannière permanente : aide à la lecture, jamais de conseil médical. */}
        <p className="flex items-start gap-2 rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t('insights.assistant.disclaimer')}
        </p>

        {/* Rappel de confidentialité : athlète actif ≠ propre profil (F07). */}
        {viewedAthlete ? (
          <p className="flex items-start gap-2 rounded-md border border-border bg-muted/50 p-3 text-sm">
            <UserRound
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            {t('insights.assistant.privacyReminder', {
              name: athleteDisplayName(viewedAthlete),
            })}
          </p>
        ) : null}

        <div role="log" aria-live="polite" className="space-y-4">
          {turns.map((turn) => (
            <div key={turn.id} className="space-y-2">
              <p className="rounded-lg bg-primary/10 px-3 py-2 text-sm font-medium">
                {turn.question}
              </p>
              {turn.state === 'thinking' ? (
                <div className="space-y-2" aria-busy>
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              ) : null}
              {turn.state === 'error' ? (
                <div className="space-y-2">
                  <p className="text-sm text-destructive">{t('insights.assistant.error')}</p>
                  <Button variant="secondary" size="sm" onClick={() => retry(turn)}>
                    <RefreshCw aria-hidden="true" className="size-3.5" />
                    {t('insights.assistant.retry')}
                  </Button>
                </div>
              ) : null}
              {turn.state === 'done' && turn.response ? (
                <AssistantAnswer response={turn.response} muscleNames={muscleNames} />
              ) : null}
            </div>
          ))}
        </div>

        {suggestions.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('insights.assistant.suggestionsTitle')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((id) => (
                <Button
                  key={id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-auto rounded-full px-3 py-1.5 text-xs font-normal"
                  disabled={askMutation.isPending}
                  onClick={() => ask(t(`insights.assistant.suggestion.${id}`))}
                >
                  {t(`insights.assistant.suggestion.${id}`)}
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            ask(draft)
          }}
        >
          <SegmentedControl<AssistantContext>
            aria-label={t('insights.assistant.context.label')}
            value={context}
            onValueChange={setContext}
            options={[
              { value: 'session', label: t('insights.assistant.context.session') },
              { value: 'period', label: t('insights.assistant.context.period') },
            ]}
          />
          <div className="flex items-center gap-2">
            <Input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t('insights.assistant.placeholder')}
              aria-label={t('insights.assistant.placeholder')}
              minLength={MIN_QUESTION}
              maxLength={MAX_QUESTION}
              disabled={askMutation.isPending || athleteId === null}
            />
            <Button
              type="submit"
              size="icon"
              disabled={
                askMutation.isPending ||
                athleteId === null ||
                draft.trim().length < MIN_QUESTION ||
                draft.trim().length > MAX_QUESTION
              }
              aria-label={t('insights.assistant.submit')}
            >
              <Send aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

/** Réponse structurée d'un tour : refus médical / hors périmètre / corps par intention. */
function AssistantAnswer({
  response,
  muscleNames,
}: {
  response: AssistantQueryResponse
  muscleNames: MuscleNames
}) {
  const { t } = useTranslation()

  if (response.refusal?.code === 'medical') {
    return <p className="text-sm text-foreground">{t('insights.assistant.medicalRefusal')}</p>
  }

  if (response.intent === 'unsupported' && response.answer === null) {
    return <p className="text-sm text-muted-foreground">{t('insights.assistant.unsupported')}</p>
  }

  const caveats = response.caveats.map((code) => caveatLabel(t, code))

  if (response.answer === null) {
    // Ex. `general` sans séance analysée : les caveats expliquent l'absence de réponse.
    return <CaveatList items={caveats} />
  }

  return (
    <div className="space-y-3">
      <AnswerBody response={response} muscleNames={muscleNames} />
      <AnswerSources sources={response.sources} />
      <CaveatList items={caveats} />
    </div>
  )
}

/** Corps de la réponse selon l'intention et la forme du payload (guards de runtime). */
function AnswerBody({
  response,
  muscleNames,
}: {
  response: AssistantQueryResponse
  muscleNames: MuscleNames
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const answer = response.answer

  switch (response.intent) {
    case 'muscle_load':
      if (isInsightMuscleData(answer)) {
        return <MuscleChannels channels={answer.channels} muscleNames={muscleNames} />
      }
      if (isAssistantMuscleLoadPeriod(answer)) {
        return (
          <ul className="space-y-2">
            {answer.muscles.map((muscle) => (
              <li
                key={muscle.muscle_code ?? 'unknown'}
                className="flex items-baseline gap-2 text-sm"
              >
                <span className="font-medium">
                  {muscle.muscle_code !== null
                    ? (muscleNames?.get(muscle.muscle_code) ?? muscle.muscle_code)
                    : t('insights.cards.muscle.noMuscleDeclared')}
                </span>
                <span className="ml-auto tabular-nums text-muted-foreground">
                  RMS {formatNumber(muscle.value, locale)}
                </span>
              </li>
            ))}
          </ul>
        )
      }
      break
    case 'activity_evolution':
      if (isAssistantActivityEvolution(answer)) {
        const rows: Array<[string, string]> = [
          [t('insights.assistant.answers.firstValue'), formatNumber(answer.first_value, locale)],
          [t('insights.assistant.answers.lastValue'), formatNumber(answer.last_value, locale)],
          [t('insights.assistant.answers.delta'), formatPercent(answer.delta_pct, locale)],
          [t('insights.assistant.answers.pointsCount', { count: answer.points_count }), ''],
        ]
        return (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right tabular-nums">{value || '—'}</dd>
              </div>
            ))}
          </dl>
        )
      }
      if (isInsightMovementData(answer)) {
        return <MovementMetrics data={answer} />
      }
      break
    case 'fatigue_trend':
      if (isInsightFatigueData(answer)) {
        return <FatigueMetrics data={answer} />
      }
      break
    case 'left_right_balance':
      if (isAssistantBalanceData(answer)) {
        return <BalancePeriodView data={answer} locale={locale} />
      }
      if (isInsightBalanceData(answer)) {
        return <BalancePairs data={answer} muscleNames={muscleNames} />
      }
      break
    case 'general':
      if (isAssistantGeneralAnswer(answer)) {
        return (
          <div className="space-y-3">
            {answer.insights.map((insight) => (
              <InsightCard key={insight.type} insight={insight} muscleNames={muscleNames} />
            ))}
          </div>
        )
      }
      break
    default:
      break
  }

  // Forme inattendue (évolution du contrat) : repli neutre, jamais de silence.
  return <p className="text-sm text-muted-foreground">{t('insights.insufficientMessage')}</p>
}

/** Équilibre G/D sur période : mêmes règles que F14 — écart chiffré seulement si `comparable`. */
function BalancePeriodView({ data, locale }: { data: AssistantBalancePeriod; locale: string }) {
  const { t } = useTranslation()

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {t('insights.assistant.answers.balancePeriod', {
          start: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
            new Date(data.period.start),
          ),
          end: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
            new Date(data.period.end),
          ),
        })}
      </p>
      <dl className="space-y-2">
        {data.muscles.map((muscle) => (
          <div key={muscle.code} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
            <dt className="font-medium">{muscle.name}</dt>
            <dd className="text-right tabular-nums text-muted-foreground">
              {t('insights.cards.balance.left')} {formatNumber(muscle.sides.left, locale)} ·{' '}
              {t('insights.cards.balance.right')} {formatNumber(muscle.sides.right, locale)}
              {data.comparable && muscle.asymmetry_pct !== null ? (
                <>
                  {' '}
                  · {t('insights.cards.balance.diff')} {formatPercent(muscle.asymmetry_pct, locale)}
                </>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
