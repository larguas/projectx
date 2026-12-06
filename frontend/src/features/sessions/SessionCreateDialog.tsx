import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { listDevices } from '@/features/devices/deviceApi'
import { listExercises } from '@/features/exercises/exerciseApi'
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog'
import { listCurrentSetups } from '@/features/setups/setupApi'
import { listWorkouts } from '@/features/workouts/workoutApi'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

import { ChannelRowsEditor, type SessionChannelRow } from './ChannelRowsEditor'
import {
  createSession,
  getSuggestedSetup,
  type CalibrationType,
  type CreateSessionInput,
  type SessionChannelInput,
  type SessionType,
} from './sessionApi'

const SESSION_TYPES = ['training', 'calibration', 'test'] as const satisfies readonly SessionType[]
const CALIBRATION_TYPES = ['mvc', 'rest_baseline'] as const satisfies readonly CalibrationType[]
/** Plafond de sécurité : ne pas suivre `next` indéfiniment si le backend répond mal. */
const MAX_PAGES = 5

interface SessionFormValues {
  athlete: string
  session_type: SessionType
  /** UUID du placement, ou `''` pour « sans placement ». */
  setup: string
  calibration_type: CalibrationType | ''
  exercise: string
  workout: string
  notes: string
}

const DEFAULT_VALUES: SessionFormValues = {
  athlete: '',
  session_type: 'training',
  setup: '',
  calibration_type: '',
  exercise: '',
  workout: '',
  notes: '',
}

function buildSchema(t: TFunction) {
  return (
    z
      .object({
        // Même règle que le backend (`SessionCreateSerializer`) : `athlete` requis,
        // type de séance parmi les choix du modèle.
        athlete: z.string().min(1, t('sessions.create.errors.athleteRequired')),
        session_type: z.enum(SESSION_TYPES),
        setup: z.string(),
        // `''` = non choisi (le champ n'est soumis qu'en mode calibration).
        calibration_type: z.enum(['mvc', 'rest_baseline', '']),
        exercise: z.string(),
        workout: z.string(),
        notes: z.string(),
      })
      // Règle croisée du backend : une calibration exige un placement ET un type.
      .superRefine((values, ctx) => {
        if (values.session_type !== 'calibration') return
        if (!values.setup) {
          ctx.addIssue({
            code: 'custom',
            path: ['setup'],
            message: t('sessions.create.errors.setupRequired'),
          })
        }
        if (!values.calibration_type) {
          ctx.addIssue({
            code: 'custom',
            path: ['calibration_type'],
            message: t('sessions.create.errors.calibrationTypeRequired'),
          })
        }
      })
  )
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function formErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'forbidden':
        return t('sessions.create.errors.forbidden')
      case 'validation':
        return t('sessions.create.errors.validation')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('sessions.create.errors.server'),
  })
}

/** Erreur de champ rattachée par le backend (DRF) sous l'entrée correspondante. */
function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="text-xs text-destructive">{message}</p>
}

/** Agrège une liste paginée sur toutes ses pages (plafond `MAX_PAGES`). */
async function aggregatePages<T>(
  list: (page: number) => Promise<{ results: T[]; next?: string | null }>,
): Promise<T[]> {
  const items: T[] = []
  let page = 1
  for (;;) {
    const data = await list(page)
    items.push(...data.results)
    if (!data.next || page >= MAX_PAGES) break
    page += 1
  }
  return items
}

interface SessionCreateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Nouvelle séance (F10) : planification web — sportif, type, placement
 * (proposition « même placement que la dernière fois »), exercice ou plan,
 * et canaux déclarés à la main uniquement sans placement. L'enregistrement lui-
 * même se fait depuis le module PC / l'application mobile (`source`).
 */
export function SessionCreateDialog({ open, onOpenChange }: SessionCreateDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const form = useForm<SessionFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: DEFAULT_VALUES,
  })

  // Lignes de canaux : état hors RHF (validation à l'envoi, comme F09).
  const [rows, setRows] = useState<SessionChannelRow[]>([])
  const [channelError, setChannelError] = useState<string | null>(null)
  /** Proposition « même placement » appliquée ou masquée pour ce sportif. */
  const [suggestionDismissed, setSuggestionDismissed] = useState(false)

  const athleteId = form.watch('athlete')
  const setupId = form.watch('setup')
  const isCalibration = form.watch('session_type') === 'calibration'

  // Options (chargées à l'ouverture du dialogue).
  const athletesQuery = useAuthorizedAthletes()
  const setupsQuery = useQuery({
    queryKey: queryKeys.setups.currentCatalog(athleteId),
    enabled: open && Boolean(athleteId),
    queryFn: () => aggregatePages((page) => listCurrentSetups(athleteId, page)),
  })
  const exercisesQuery = useQuery({
    queryKey: queryKeys.exercises.library(),
    enabled: open,
    queryFn: () => aggregatePages((page) => listExercises(page, { is_archived: false })),
  })
  const workoutsQuery = useQuery({
    queryKey: queryKeys.workouts.catalog(),
    enabled: open,
    queryFn: () => aggregatePages(listWorkouts),
  })
  // Capteurs chargés en permanence : filtrables pour la déclaration manuelle
  // et comparés aux canaux d'un placement sélectionné (alerte capteurs hors ligne).
  const devicesQuery = useQuery({
    queryKey: queryKeys.devices.catalog(),
    enabled: open,
    queryFn: async () => aggregatePages(listDevices),
  })
  // Capteurs en ligne (déclaration manuelle de canaux) : hors ligne = jamais proposés.
  const onlineDevices = (devicesQuery.data ?? []).filter((d) => d.connected === true)
  const musclesQuery = useMuscleCatalog()

  const suggestedQuery = useQuery({
    queryKey: queryKeys.sessions.suggestedSetup(athleteId),
    enabled: open && Boolean(athleteId),
    queryFn: () => getSuggestedSetup(athleteId),
  })

  // Change de sportif : les choix rattachés au précédent ne sont plus valables.
  useEffect(() => {
    form.setValue('setup', '')
    form.setValue('calibration_type', '')
    setSuggestionDismissed(false)
    setChannelError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `form` est stable (useForm).
  }, [athleteId])

  const suggestion = suggestedQuery.data?.setup ?? null
  const showSuggestion =
    open && suggestion !== null && !suggestionDismissed && suggestion.id !== setupId

  function applySuggestion() {
    if (!suggestion) return
    form.setValue('setup', suggestion.id)
    setSuggestionDismissed(true)
  }

  // Exercice et plan sont mutuellement exclusifs dans l'interface (confort).
  function onExerciseChange(value: string) {
    form.setValue('exercise', value)
    if (value) form.setValue('workout', '')
  }

  function onWorkoutChange(value: string) {
    form.setValue('workout', value)
    if (value) form.setValue('exercise', '')
  }

  async function onSubmit(values: SessionFormValues) {
    setChannelError(null)

    // Validation des lignes de canaux (uniquement sans placement).
    const channels: SessionChannelInput[] = []
    for (const row of rows) {
      const channelId = Number(row.channel_id)
      if (!row.device || !row.muscle || !Number.isInteger(channelId) || channelId < 1) {
        setChannelError(
          t(
            !row.device
              ? 'sessions.create.errors.channelDeviceRequired'
              : !row.muscle
                ? 'sessions.create.errors.channelMuscleRequired'
                : 'sessions.create.errors.channelInvalid',
          ),
        )
        return
      }
      channels.push({
        device: row.device,
        channel_id: channelId,
        muscle: row.muscle,
        side: row.side,
        data_type: row.data_type,
        units: row.units.trim() || undefined,
      })
    }

    const input: CreateSessionInput = {
      athlete: values.athlete,
      session_type: values.session_type,
      setup: values.setup || null,
      calibration_type: isCalibration ? (values.calibration_type as CalibrationType) : null,
      exercise: values.exercise || null,
      workout: values.workout || null,
      notes: values.notes.trim() || undefined,
    }
    if (!input.setup && channels.length > 0) input.channels = channels

    try {
      await createSession(input)
      toast.success(t('sessions.create.success'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all })
      form.reset(DEFAULT_VALUES)
      setRows([])
      onOpenChange(false)
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, [
          'athlete',
          'setup',
          'calibration_type',
          'exercise',
          'workout',
        ])
      ) {
        return
      }
      toast.error(formErrorMessage(error, t))
    }
  }

  const athletes = athletesQuery.data ?? []
  const setups = setupsQuery.data ?? []

  // Canaux du placement choisi dont le capteur est hors ligne ou introuvable.
  const selectedSetup = setups.find((setup) => setup.id === setupId) ?? null
  const offlineSetupDevices =
    devicesQuery.isSuccess && selectedSetup
      ? (selectedSetup.channels ?? []).flatMap((channel) => {
          const deviceId = channel.device?.id
          if (!deviceId) return []
          const device = (devicesQuery.data ?? []).find((d) => d.id === deviceId)
          // Disparu du catalogue ou non connecté : alerte avec le nom du placement.
          return device && device.connected === true ? [] : [channel.device?.name ?? deviceId]
        })
      : []
  const exercises = exercisesQuery.data ?? []
  const workouts = workoutsQuery.data ?? []
  const devices = onlineDevices
  const muscles = musclesQuery.data?.muscles ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('sessions.create.title')}</DialogTitle>
          <DialogDescription>{t('sessions.create.description')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="session-create-athlete" className="text-sm font-medium">
              {t('sessions.create.athleteLabel')}
            </label>
            <Select
              value={athleteId || undefined}
              onValueChange={(value) => form.setValue('athlete', value)}
            >
              <SelectTrigger
                id="session-create-athlete"
                aria-label={t('sessions.create.athleteLabel')}
              >
                <SelectValue placeholder={t('sessions.create.athletePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {athletes.map((athlete) => (
                  <SelectItem key={athlete.id} value={athlete.id}>
                    {athleteDisplayName(athlete)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={form.formState.errors.athlete?.message} />
          </div>

          <div className="space-y-1.5">
            <span className="text-sm font-medium">{t('sessions.create.typeLabel')}</span>
            <RadioGroup
              value={form.watch('session_type')}
              onValueChange={(value) => form.setValue('session_type', value as SessionType)}
              className="flex gap-4"
            >
              {SESSION_TYPES.map((type) => (
                <div key={type} className="flex items-center gap-2">
                  <RadioGroupItem value={type} id={`session-create-type-${type}`} />
                  <label htmlFor={`session-create-type-${type}`} className="text-sm cursor-pointer">
                    {t(`sessions.types.${type}`)}
                  </label>
                </div>
              ))}
            </RadioGroup>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="session-create-setup" className="text-sm font-medium">
              {t('sessions.create.setupLabel')}
            </label>
            <Select
              value={setupId || 'none'}
              onValueChange={(value) => form.setValue('setup', value === 'none' ? '' : value)}
            >
              <SelectTrigger id="session-create-setup" aria-label={t('sessions.create.setupLabel')}>
                <SelectValue placeholder={t('sessions.create.chooseOption')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('sessions.create.setupNone')}</SelectItem>
                {setups.map((setup) => (
                  <SelectItem key={setup.id} value={setup.id}>
                    {setup.name} — {t('sessions.version', { version: setup.version })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={form.formState.errors.setup?.message} />
            <p className="text-xs text-muted-foreground">{t('sessions.create.setupHint')}</p>
            {offlineSetupDevices.length > 0 ? (
              <p
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-700 dark:text-amber-400"
                role="alert"
              >
                {t('sessions.create.setupOfflineWarning', {
                  names: offlineSetupDevices.join(', '),
                })}
              </p>
            ) : null}
          </div>

          {showSuggestion && suggestion ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/40 px-3 py-2">
              <p className="text-sm">
                {t('sessions.create.suggestedTitle')}{' '}
                <span className="font-medium">
                  {suggestion.name} — {t('sessions.version', { version: suggestion.version })}
                </span>
              </p>
              <Button type="button" variant="secondary" size="sm" onClick={applySuggestion}>
                {t('sessions.create.suggestedAction')}
              </Button>
            </div>
          ) : null}

          {isCalibration ? (
            <div className="space-y-1.5">
              <label htmlFor="session-create-calibration-type" className="text-sm font-medium">
                {t('sessions.create.calibrationTypeLabel')}
              </label>
              <Select
                value={form.watch('calibration_type') || undefined}
                onValueChange={(value) =>
                  form.setValue('calibration_type', value as CalibrationType)
                }
              >
                <SelectTrigger
                  id="session-create-calibration-type"
                  aria-label={t('sessions.create.calibrationTypeLabel')}
                >
                  <SelectValue placeholder={t('sessions.create.chooseOption')} />
                </SelectTrigger>
                <SelectContent>
                  {CALIBRATION_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(`setups.calibrationTypes.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={form.formState.errors.calibration_type?.message} />
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="session-create-exercise" className="text-sm font-medium">
                {t('sessions.create.exerciseLabel')}
              </label>
              <Select value={form.watch('exercise') || undefined} onValueChange={onExerciseChange}>
                <SelectTrigger
                  id="session-create-exercise"
                  aria-label={t('sessions.create.exerciseLabel')}
                >
                  <SelectValue placeholder={t('sessions.create.chooseOption')} />
                </SelectTrigger>
                <SelectContent>
                  {exercises.map((exercise) => (
                    <SelectItem key={exercise.id} value={exercise.id}>
                      {exercise.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="session-create-workout" className="text-sm font-medium">
                {t('sessions.create.workoutLabel')}
              </label>
              <Select value={form.watch('workout') || undefined} onValueChange={onWorkoutChange}>
                <SelectTrigger
                  id="session-create-workout"
                  aria-label={t('sessions.create.workoutLabel')}
                >
                  <SelectValue placeholder={t('sessions.create.chooseOption')} />
                </SelectTrigger>
                <SelectContent>
                  {workouts.map((workout) => (
                    <SelectItem key={workout.id} value={workout.id}>
                      {workout.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {!setupId ? (
            <ChannelRowsEditor
              rows={rows}
              onChange={(next) => {
                setRows(next)
                setChannelError(null)
              }}
              devices={devices}
              muscles={muscles}
              error={channelError ?? undefined}
            />
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="session-create-notes" className="text-sm font-medium">
              {t('sessions.create.notesLabel')}
            </label>
            <Textarea id="session-create-notes" rows={2} {...form.register('notes')} />
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.close')}
            </Button>
            <Button type="submit">{t('sessions.create.submit')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
