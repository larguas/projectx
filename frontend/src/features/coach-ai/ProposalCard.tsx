/**
 * F23 — Carte de proposition du Coach IA (plan ou revue).
 *
 * La proposition est le SEUL artifact applicable : le backend a validé le
 * payload (identifiants d'exercices de la tranche, bornes numériques, `why`
 * obligatoire). La carte affiche le payload tel quel et déclenche
 * apply/undo/dismiss — le backend reste l'autorité (péremètre, snapshot,
 * une seule annulation).
 *
 * Les noms d'exercices / de plans ne sont PAS dans le payload (identifiants
 * seuls) : la carte les résout via la bibliothèque (requêtes cachées par id).
 */

import { useQueries } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { CalendarDays, Check, RotateCcw, X } from 'lucide-react'

import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getExercise } from '@/features/exercises/exerciseApi'
import { getWorkout } from '@/features/workouts/workoutApi'

import { coachAiErrorMessage } from './errors'
import { useApplyProposal, useDismissProposal, useUndoProposal } from './hooks'
import type { Proposal } from './coachAiApi'

/** Payload d'une proposition `plan` (forme du validateur backend). */
interface PlanPayload {
  name?: string
  summary?: string
  routines?: {
    name?: string
    why?: string
    exercises?: Array<{
      exercise_id?: string
      sets?: number
      reps?: number
      seconds?: number
      weight_kg?: number
      rest_seconds?: number
      note?: string
      why?: string
    }>
  }[]
  week_template?: { day?: string; routine?: string | null; focus?: string }[]
  progression?: { policy?: string; why?: string }
}

/** Payload d'une proposition `review` (forme du validateur backend). */
interface ReviewPayload {
  summary?: string
  changes?: ReviewChange[]
}

/** Un changement proposé par une revue (liste fermée côté backend). */
interface ReviewChange {
  type?: string
  workout_id?: string
  exercise_id?: string
  replacement_exercise_id?: string
  sets?: number
  reps?: number
  seconds?: number
  weight_kg?: number
  rest_seconds?: number
  notes?: string
  /** `rename_workout` : nouveau nom de la routine. */
  name?: string
  /** `reorder_exercises` : permutation complète des exercices de la routine. */
  orders?: string[]
  why?: string
}

/** Jours de la semaine (clé `week_template.day` → libellé court). */
const DAY_KEYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const

/** Noms résolus par identifiant (exercices puis plans). */
function useResolvedNames(exerciseIds: readonly string[], workoutIds: readonly string[]) {
  const exerciseQueries = useQueries({
    queries: exerciseIds.map((id) => ({
      queryKey: queryKeys.exercises.detail(id),
      queryFn: () => getExercise(id),
      staleTime: 10 * 60 * 1000, // Bibliothèque stable : nom résolu une fois.
    })),
  })
  const workoutQueries = useQueries({
    queries: workoutIds.map((id) => ({
      queryKey: queryKeys.workouts.detail(id),
      queryFn: () => getWorkout(id),
      staleTime: 60 * 1000,
    })),
  })
  const exerciseNames = new Map<string, string>()
  exerciseIds.forEach((id, index) => {
    const name = exerciseQueries[index]?.data?.name
    if (name) exerciseNames.set(id, name)
  })
  const workoutNames = new Map<string, string>()
  workoutIds.forEach((id, index) => {
    const name = workoutQueries[index]?.data?.name
    if (name) workoutNames.set(id, name)
  })
  return { exerciseNames, workoutNames }
}

interface ProposalCardProps {
  proposal: Proposal
  /** Propriétaire du profil : seul cas où apply/undo sont proposés. */
  isOwner: boolean
  /** Action après mutation réussie (le panneau rafraîchit le fil). */
  onChanged?: () => void
  /** Affinage d'une proposition `plan` en attente (refine) ; absent sinon. */
  onRefine?: (proposalId: string) => void
}

export function ProposalCard({ proposal, isOwner, onChanged, onRefine }: ProposalCardProps) {
  const { t, i18n } = useTranslation()
  const apply = useApplyProposal()
  const undo = useUndoProposal()
  const dismiss = useDismissProposal()
  const busy = apply.isPending || undo.isPending || dismiss.isPending

  const payload = proposal.payload as Record<string, unknown>
  const exerciseIds = new Set<string>()
  const workoutIds = new Set<string>()
  collectIds(proposal.kind, payload, exerciseIds, workoutIds)
  const { exerciseNames, workoutNames } = useResolvedNames([...exerciseIds], [...workoutIds])

  const status = proposal.status
  const canApply = isOwner && status === 'pending'
  const canDismiss = status === 'pending'
  const canUndo = isOwner && status === 'accepted' && proposal.undone_at === null

  const run = async (mutation: { mutateAsync: (id: string) => Promise<unknown> }) => {
    try {
      await mutation.mutateAsync(proposal.id)
      // Succès silencieux : le badge de statut raconte déjà le résultat ;
      // le panneau invalide conversations + statut.
      onChanged?.()
    } catch (error) {
      toast.error(coachAiErrorMessage(error, t))
    }
  }

  return (
    <Card className="border-primary/30">
      <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
              {t(`coachAi.proposal.kinds.${proposal.kind}`)}
            </p>
            <p className="mt-0.5 truncate font-semibold">
              {proposal.kind === 'plan'
                ? String(payload.name ?? t('coachAi.proposal.untitledPlan'))
                : t('coachAi.review.cardTitle')}
            </p>
          </div>
          <StatusBadge status={status} />
        </div>

        {proposal.kind === 'plan' ? (
          <PlanBody payload={payload as unknown as PlanPayload} exerciseNames={exerciseNames} />
        ) : (
          <ReviewBody
            payload={payload as unknown as ReviewPayload}
            exerciseNames={exerciseNames}
            workoutNames={workoutNames}
          />
        )}

        {proposal.expires_at && status === 'pending' ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays aria-hidden className="size-3.5" />
            {t('coachAi.proposal.expiresAt', {
              date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
                new Date(proposal.expires_at),
              ),
            })}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {canApply ? (
            <Button size="sm" disabled={busy} onClick={() => void run(apply)}>
              <Check aria-hidden className="size-4" />
              {t('coachAi.proposal.apply')}
            </Button>
          ) : null}
          {canUndo ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(undo)}>
              <RotateCcw aria-hidden className="size-4" />
              {t('coachAi.proposal.undo')}
            </Button>
          ) : null}
          {canDismiss ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(dismiss)}>
              <X aria-hidden className="size-4" />
              {t('coachAi.proposal.dismiss')}
            </Button>
          ) : null}
          {onRefine && proposal.kind === 'plan' && status === 'pending' ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onRefine(proposal.id)}
            >
              {t('coachAi.proposal.refine')}
            </Button>
          ) : null}
          {!isOwner && status === 'pending' ? (
            <p className="text-xs text-muted-foreground">{t('coachAi.proposal.ownerOnlyHint')}</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation()
  const variant =
    status === 'accepted'
      ? 'default'
      : status === 'pending'
        ? 'secondary'
        : status === 'stale'
          ? 'outline'
          : 'outline'
  return <Badge variant={variant}>{t(`coachAi.proposal.statuses.${status}`)}</Badge>
}

/** Collecte les identifiants à résoudre (exercices, plans) selon le kind. */
function collectIds(
  kind: string,
  payload: Record<string, unknown>,
  exerciseIds: Set<string>,
  workoutIds: Set<string>,
) {
  if (kind === 'plan') {
    const plan = payload as unknown as PlanPayload
    for (const routine of plan.routines ?? []) {
      for (const exercise of routine.exercises ?? []) {
        if (exercise.exercise_id) exerciseIds.add(exercise.exercise_id)
      }
    }
    return
  }
  const review = payload as unknown as ReviewPayload
  for (const change of review.changes ?? []) {
    if (change.workout_id) workoutIds.add(change.workout_id)
    if (change.exercise_id) exerciseIds.add(change.exercise_id)
    if (change.replacement_exercise_id) exerciseIds.add(change.replacement_exercise_id)
    for (const id of change.orders ?? []) exerciseIds.add(id)
  }
}

function PlanBody({
  payload,
  exerciseNames,
}: {
  payload: PlanPayload
  exerciseNames: Map<string, string>
}) {
  const { t } = useTranslation()

  return (
    <div className="space-y-4">
      {payload.summary ? <p className="text-sm text-muted-foreground">{payload.summary}</p> : null}

      {payload.week_template && payload.week_template.length > 0 ? (
        <div>
          <p className="mb-1.5 text-sm font-medium">{t('coachAi.proposal.weekTitle')}</p>
          <ul className="grid grid-cols-7 gap-1" aria-label={t('coachAi.proposal.weekTitle')}>
            {DAY_KEYS.map((day) => {
              const slot = payload.week_template?.find((entry) => entry.day === day)
              const routineName = slot?.routine
                ? payload.routines?.find((routine) => routine.name === slot.routine)?.name
                : undefined
              return (
                <li
                  key={day}
                  className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-md border border-border bg-muted/40 px-1 py-1.5 text-center"
                  title={routineName ?? slot?.focus ?? undefined}
                >
                  <span className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
                    {t(`coachAi.weekdays.${day}`)}
                  </span>
                  <span className="line-clamp-2 text-[0.65rem] leading-tight">
                    {routineName ? routineName : (slot?.focus ?? '—')}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}

      <div className="space-y-3">
        {(payload.routines ?? []).map((routine, index) => (
          <div
            key={`${routine.name ?? 'routine'}-${index}`}
            className="rounded-md border border-border p-3"
          >
            <p className="text-sm font-medium">{routine.name}</p>
            {routine.why ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{routine.why}</p>
            ) : null}
            <ul className="mt-2 space-y-1">
              {(routine.exercises ?? []).map((exercise, exerciseIndex) => (
                <li
                  key={`${exercise.exercise_id ?? 'ex'}-${exerciseIndex}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm"
                >
                  <span>
                    {exercise.exercise_id
                      ? (exerciseNames.get(exercise.exercise_id) ??
                        t('coachAi.proposal.exercisePending'))
                      : '—'}
                    {exercise.note ? (
                      <span className="text-xs text-muted-foreground"> — {exercise.note}</span>
                    ) : null}
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {formatPrescription(exercise)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {payload.progression?.policy || payload.progression?.why ? (
        <p className="text-xs text-muted-foreground">
          {t('coachAi.proposal.progression')}: {payload.progression.policy}
          {payload.progression.why ? ` — ${payload.progression.why}` : ''}
        </p>
      ) : null}
    </div>
  )
}

/** Prescription lisible : « 4 × 5 », « 3 × 30 s », « 4 × 8 @ 60 kg ». */
function formatPrescription(exercise: {
  sets?: number
  reps?: number
  seconds?: number
  weight_kg?: number
  rest_seconds?: number
}): string {
  const parts: string[] = []
  if (exercise.sets !== undefined) {
    const perSet =
      exercise.reps !== undefined
        ? `${exercise.reps}`
        : exercise.seconds !== undefined
          ? `${exercise.seconds} s`
          : ''
    parts.push(perSet ? `${exercise.sets} × ${perSet}` : `${exercise.sets}`)
  }
  if (exercise.weight_kg !== undefined) parts.push(`@ ${exercise.weight_kg} kg`)
  if (exercise.rest_seconds !== undefined) parts.push(`repos ${exercise.rest_seconds} s`)
  return parts.join(' · ')
}

function ReviewBody({
  payload,
  exerciseNames,
  workoutNames,
}: {
  payload: ReviewPayload
  exerciseNames: Map<string, string>
  workoutNames: Map<string, string>
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      {payload.summary ? <p className="text-sm text-muted-foreground">{payload.summary}</p> : null}
      {(payload.changes ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('coachAi.review.noChanges')}</p>
      ) : (
        <ul className="space-y-2">
          {(payload.changes ?? []).map((change, index) => (
            <li key={index} className="rounded-md border border-border p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">
                  {t(`coachAi.review.changeTypes.${change.type ?? 'unknown'}`)}
                </span>
                {change.workout_id ? (
                  <span className="text-xs text-muted-foreground">
                    {workoutNames.get(change.workout_id) ?? change.workout_id}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatChangeDetail(change, exerciseNames, t)}
              </p>
              {change.why ? <p className="mt-1 text-xs">{change.why}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Détail lisible d'un changement (valeurs cibles + exercices concernés). */
function formatChangeDetail(
  change: ReviewChange,
  exerciseNames: Map<string, string>,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const pieces: string[] = []
  const nameOf = (id?: string) =>
    id ? (exerciseNames.get(id) ?? t('coachAi.proposal.exercisePending')) : undefined
  if (change.exercise_id) pieces.push(nameOf(change.exercise_id) ?? '')
  if (change.replacement_exercise_id) pieces.push(`→ ${nameOf(change.replacement_exercise_id)}`)
  if (change.sets !== undefined) pieces.push(`${t('coachAi.review.fieldSets')}: ${change.sets}`)
  if (change.reps !== undefined) pieces.push(`${t('coachAi.review.fieldReps')}: ${change.reps}`)
  if (change.weight_kg !== undefined)
    pieces.push(`${t('coachAi.review.fieldWeight')}: ${change.weight_kg} kg`)
  if (change.seconds !== undefined) pieces.push(`${change.seconds} s`)
  if (change.rest_seconds !== undefined)
    pieces.push(`${t('coachAi.review.fieldRest')}: ${change.rest_seconds} s`)
  if (change.name) pieces.push(`${t('coachAi.review.fieldName')}: ${change.name}`)
  if (change.orders?.length) {
    pieces.push(
      `${t('coachAi.review.fieldOrders')}: ${change.orders.map((id) => nameOf(id)).join(' → ')}`,
    )
  }
  if (change.notes) pieces.push(change.notes)
  return pieces.filter(Boolean).join(' · ')
}

/** Squelette de carte (proposal en cours de chargement). */
export function ProposalCardSkeleton() {
  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-5">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-24 w-full" />
      </CardContent>
    </Card>
  )
}
