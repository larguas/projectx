import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { Info, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

import { listDevices } from '@/features/devices/deviceApi'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog'

import { BodyPlacementCanvas, type ZoneCentroids } from './BodyPlacementCanvas'
import { MuscleSelect } from './MuscleSelect'
import {
  athleteSideForClick,
  nextChannelId,
  positionPart,
  screenSideForAthleteSide,
  type PlacementPoint,
  type PlacementSide,
  type PlacementView,
  type PositionPart,
  type PlacementZone,
} from './visual-placement-mapping'
import { createSetup, replaceChannels, type DetailLevel } from './setupApi'

const NO_DEVICE = 'none'

const LEVELS: readonly DetailLevel[] = ['simple', 'detailed']

/** Un capteur posé sur le schéma (état client, converti en canal à l'envoi). */
export interface PlacementState {
  key: string
  /** Slug anatomique cliqué (librairie). */
  slug: string
  /** Vue du schéma au moment de la pose (le marqueur suit la vue). */
  view: PlacementView
  /** ID catalogue du muscle (`''` si code inconnu → validation). */
  muscleId: string
  side: PlacementSide
  /** Position du marqueur, ratios 0..1 du cadre SVG. */
  x: number
  y: number
  /** Tiercelle verticale au clic (note de position). */
  part: PositionPart
  deviceId: string
  channelId: number
  positionNote: string
  /** Ajouté au clavier : le marqueur suit le changement de côté. */
  fromKeyboard: boolean
}

let placementSeq = 0

function buildSchema(t: TFunction) {
  return z.object({
    // Même règle que le backend (`CreateSetupSerializer` : `name`, max 200).
    name: z
      .string()
      .trim()
      .min(1, t('setups.errors.nameRequired'))
      .max(200, t('setups.errors.nameInvalid')),
    notes: z.string(),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function formErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'name_taken':
        return t('setups.errors.nameTaken')
      case 'forbidden':
        return t('setups.errors.forbidden')
      case 'validation':
        return t('setups.errors.validation')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Validation client des capteurs posés (le backend reste l'autorité : doublons
 * `(device, canal)`, limites…). Erreurs par `key`, champs `muscle`/`channel_id`.
 */
export function validatePlacements(
  placements: readonly PlacementState[],
  t: TFunction,
): Record<string, Record<string, string>> {
  const errors: Record<string, Record<string, string>> = {}
  const seenPairs = new Set<string>()

  for (const placement of placements) {
    const fields: Record<string, string> = {}
    if (placement.muscleId === '') fields.muscle = t('setups.errors.channelMuscleRequired')

    if (!Number.isInteger(placement.channelId) || placement.channelId < 1) {
      fields.channel_id = t('setups.errors.channelIdInvalid')
    }

    const pairKey = `${placement.deviceId === '' ? 'none' : placement.deviceId}:${placement.channelId}`
    if (seenPairs.has(pairKey)) {
      fields.channel_id = t('setups.errors.channelDuplicate')
    }
    seenPairs.add(pairKey)

    if (Object.keys(fields).length > 0) errors[placement.key] = fields
  }
  return errors
}

interface VisualPlacementEditorProps {
  /** ID du sportif destinataire (athlète actif). */
  athleteId: string
  /** Silhouette par défaut (sexe du profil athlète), sinon `male`. */
  defaultGender?: 'male' | 'female'
  /** Appelée après création réussie (retour à la liste). */
  onCreated: () => void
}

/**
 * Placement visuel (F09) : on pose les capteurs directement sur le schéma
 * anatomique (clic sur une zone → muscle pré-rempli + côté déduit + marqueur au
 * point cliqué), puis on affine dans la liste (muscle, côté, capteur, canal,
 * note de position en mode détaillé). La sauvegarde suit le même contrat que
 * l'assistant existant : `POST /setups/` puis `PUT .../channels/`.
 *
 * Géométrie persistée : chaque marqueur envoie `position_x` / `position_y` /
 * `body_view` (ratios 0..1 + vue du schéma), disponibles dans les DEUX niveaux
 * de détail ; la note de position (tiercelle) n'est envoyée qu'en mode
 * détaillé, où le niveau `detailed` est recalculé par le backend.
 */
export function VisualPlacementEditor({
  athleteId,
  defaultGender = 'male',
  onCreated,
}: VisualPlacementEditorProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [gender, setGender] = useState<'male' | 'female'>(defaultGender)
  const [view, setView] = useState<PlacementView>('front')
  const [placements, setPlacements] = useState<PlacementState[]>([])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [level, setLevel] = useState<DetailLevel>('simple')
  const [placementErrors, setPlacementErrors] = useState<Record<string, Record<string, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [notPlaceable, setNotPlaceable] = useState(false)

  const centroidsRef = useRef<ZoneCentroids>({})

  const { data: catalog } = useMuscleCatalog()
  const muscleIdByCode = useMemo(() => {
    const map = new Map<string, string>()
    for (const muscle of catalog?.muscles ?? []) map.set(muscle.code, muscle.id)
    return map
  }, [catalog])
  const muscleNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const muscle of catalog?.muscles ?? []) map.set(muscle.id, muscle.name)
    return map
  }, [catalog])

  // Capteurs visibles pour le sélecteur de chaque capteur (première page).
  const { data: devicesPage } = useQuery({
    queryKey: queryKeys.devices.list(1),
    queryFn: () => listDevices(1),
  })

  const form = useForm<{ name: string; notes: string }>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { name: '', notes: '' },
  })

  function addPlacement(
    zone: PlacementZone,
    point: PlacementPoint,
    options: { side?: PlacementSide; fromKeyboard: boolean },
  ) {
    placementSeq += 1
    const side = options.side ?? (zone.midline ? 'na' : athleteSideForClick(view, point.x))
    const placement: PlacementState = {
      key: `placement-${Date.now()}-${placementSeq}`,
      slug: zone.slug,
      view,
      muscleId: muscleIdByCode.get(zone.defaultMuscleCode) ?? '',
      side,
      x: point.x,
      y: point.y,
      part: point.part,
      deviceId: '',
      channelId: nextChannelId(
        placements.map((existing) => ({
          device: existing.deviceId,
          channelId: existing.channelId,
        })),
        '',
      ),
      positionNote: t(`setups.visual.parts.${point.part}`),
      fromKeyboard: options.fromKeyboard,
    }
    setPlacements((current) => [...current, placement])
    setSelectedKey(placement.key)
    setNotPlaceable(false)
  }

  /** Centroïde du côté athlète donné (repli clavier / changement de côté). */
  function centroidForAthleteSide(slug: string, side: 'left' | 'right') {
    const entry = centroidsRef.current[slug]
    if (entry === undefined) return null
    return entry[screenSideForAthleteSide(view, side)] ?? entry.common
  }

  const updatePlacement = (key: string, patch: Partial<PlacementState>) => {
    setPlacements((current) =>
      current.map((placement) => {
        if (placement.key !== key) return placement
        const next = { ...placement, ...patch }
        // Capteur ajouté au clavier : le marqueur suit le côté choisi.
        if (patch.side !== undefined && placement.fromKeyboard && patch.side !== 'na') {
          const centroid = centroidForAthleteSide(placement.slug, patch.side)
          if (centroid !== null) {
            next.x = centroid.x
            next.y = centroid.y
            next.part = positionPart(centroid.y)
            next.positionNote = t(`setups.visual.parts.${next.part}`)
          }
        }
        return next
      }),
    )
  }

  const removePlacement = (key: string) => {
    setPlacements((current) => current.filter((placement) => placement.key !== key))
    setPlacementErrors((current) => {
      const { [key]: _removed, ...rest } = current
      return rest
    })
    if (selectedKey === key) setSelectedKey(null)
  }

  /**
   * Déplacement d'un marqueur déjà posé (glisser-déposer ou flèches clavier),
   * fourni par `BodyPlacementCanvas` avec la zone résolue sous le nouveau
   * point. Règles :
   * - même zone → muscle conservé, tiercelle recalculée ;
   * - zone différente → muscle réinitialisé au défaut de la nouvelle zone,
   *   côté recalculé depuis x (sauf zone médiane) ;
   * - drop hors zone plaçable → position seule mise à jour (muscle intact).
   *
   * Note de position : régénérée depuis la tiercelle (même règle qu'à la pose
   * et qu'au changement de côté au clavier — cf. `updatePlacement`).
   */
  const movePlacement = (key: string, point: PlacementPoint, zone: PlacementZone | null) => {
    setPlacements((current) =>
      current.map((placement) => {
        if (placement.key !== key) return placement
        const moved = {
          ...placement,
          x: point.x,
          y: point.y,
          part: point.part,
          positionNote: t(`setups.visual.parts.${point.part}`),
        }
        if (zone === null || zone.slug === placement.slug) return moved
        return {
          ...moved,
          slug: zone.slug,
          muscleId: muscleIdByCode.get(zone.defaultMuscleCode) ?? placement.muscleId,
          side: zone.midline ? 'na' : athleteSideForClick(view, point.x),
        }
      }),
    )
  }

  const onSubmit = form.handleSubmit(async (values) => {
    if (submitting) return // Protection contre le double envoi.
    const errors = validatePlacements(placements, t)
    setPlacementErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    setFormError(null)
    try {
      const setup = await createSetup({
        name: values.name.trim(),
        athlete: athleteId,
        // Le schéma généré déclare `notes` requis (défaut backend : chaîne vide).
        notes: values.notes.trim(),
      })
      await replaceChannels(
        setup.id,
        placements.map((placement) => ({
          device: placement.deviceId === '' ? null : placement.deviceId,
          channel_id: placement.channelId,
          muscle: placement.muscleId,
          side: placement.side,
          // Géométrie du placement visuel : envoyée dans les DEUX niveaux de
          // détail (ne compte pas comme champ détaillé côté backend).
          position_x: placement.x,
          position_y: placement.y,
          body_view: placement.view,
          // La note de position (tiercelle) n'est persistée qu'en mode
          // détaillé, où le niveau `detailed` est recalculé par le backend.
          position_note:
            level === 'detailed' ? placement.positionNote.trim() || undefined : undefined,
        })),
      )
      toast(t('setups.created'))
      setPlacements([])
      setSelectedKey(null)
      form.reset()
      void queryClient.invalidateQueries({ queryKey: queryKeys.setups.all })
      onCreated()
    } catch (error) {
      setFormError(formErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  })

  const viewOptions: ReadonlyArray<SegmentedOption<PlacementView>> = [
    { value: 'front', label: t('setups.visual.front') },
    { value: 'back', label: t('setups.visual.back') },
  ]
  const genderOptions: ReadonlyArray<SegmentedOption<'male' | 'female'>> = [
    { value: 'male', label: t('setups.visual.male') },
    { value: 'female', label: t('setups.visual.female') },
  ]

  const markers = placements
    .filter((placement) => placement.view === view)
    .map((placement) => ({
      key: placement.key,
      slug: placement.slug,
      view: placement.view,
      x: placement.x,
      y: placement.y,
      muscleName: muscleNameById.get(placement.muscleId) ?? '',
    }))

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
      {/* --- Colonne schéma -------------------------------------------------- */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-center gap-3">
          <SegmentedControl
            aria-label={t('setups.visual.viewLabel')}
            options={viewOptions}
            value={view}
            onValueChange={setView}
          />
          <SegmentedControl
            aria-label={t('setups.visual.genderLabel')}
            options={genderOptions}
            value={gender}
            onValueChange={setGender}
          />
        </div>

        <p className="text-center text-sm text-muted-foreground" aria-live="polite">
          {t('setups.visual.hint')}
        </p>

        <BodyPlacementCanvas
          view={view}
          gender={gender}
          markers={markers}
          selectedKey={selectedKey}
          onZonePress={(zone, point) => addPlacement(zone, point, { fromKeyboard: false })}
          onMarkerSelect={setSelectedKey}
          onMarkerMove={movePlacement}
          onNotPlaceable={() => setNotPlaceable(true)}
          onKeyboardAdd={(zone, centroid) =>
            addPlacement(
              zone,
              centroid === null
                ? { x: 0.5, y: 0.5, part: positionPart(0.5) }
                : { x: centroid.x, y: centroid.y, part: positionPart(centroid.y) },
              { side: zone.midline ? 'na' : 'left', fromKeyboard: true },
            )
          }
          onCentroidsChange={(next) => {
            centroidsRef.current = next
          }}
          muscleNameFor={(code) => {
            const id = muscleIdByCode.get(code)
            return id === undefined ? code : (muscleNameById.get(id) ?? code)
          }}
        />

        {notPlaceable ? (
          <p
            role="status"
            className="mx-auto w-fit rounded-lg border border-border/70 bg-muted/40 px-3 py-1.5 text-sm text-muted-foreground"
          >
            {t('setups.visual.notPlaceable')}
          </p>
        ) : null}
      </div>

      {/* --- Colonne capteurs + formulaire ----------------------------------- */}
      <div className="space-y-5">
        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="visual-setup-name" className="text-sm font-medium">
            {t('setups.form.nameLabel')}
          </label>
          <Input
            id="visual-setup-name"
            placeholder={t('setups.form.namePlaceholder')}
            {...form.register('name')}
          />
          {form.formState.errors.name ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.name.message}
            </p>
          ) : null}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t('setups.form.levelLabel')}</legend>
          <RadioGroup
            value={level}
            onValueChange={(value) => setLevel(value as DetailLevel)}
            aria-label={t('setups.form.levelLabel')}
          >
            {LEVELS.map((value) => (
              <div
                key={value}
                className="flex items-start gap-3 rounded-lg border border-border/60 p-3"
              >
                <RadioGroupItem value={value} id={`visual-level-${value}`} />
                <label htmlFor={`visual-level-${value}`} className="cursor-pointer space-y-0.5">
                  <span className="text-sm font-medium">{t(`setups.levels.${value}`)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t(`setups.levelsDescriptions.${value}`)}
                  </span>
                </label>
              </div>
            ))}
          </RadioGroup>
          {level === 'simple' && placements.length > 0 ? (
            <p className="flex items-start gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {t('setups.visual.simpleNotice')}
            </p>
          ) : null}
        </fieldset>

        <div className="space-y-3">
          <span className="text-sm font-medium">{t('setups.visual.sensorsTitle')}</span>
          {placements.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/70 p-4 text-sm text-muted-foreground">
              {t('setups.visual.noSensors')}
            </p>
          ) : (
            placements.map((placement, index) => {
              const rowError = placementErrors[placement.key]
              return (
                <section
                  key={placement.key}
                  aria-label={t('setups.form.channelLabel', { number: index + 1 })}
                  className={`rounded-xl border p-4 transition-colors ${
                    placement.key === selectedKey
                      ? 'border-primary/50 bg-primary/5'
                      : 'border-border/70 bg-muted/30'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-sm font-medium">
                      {t('setups.form.channelLabel', { number: index + 1 })}
                      <span className="ml-2 font-normal text-muted-foreground">
                        {muscleNameById.get(placement.muscleId) ?? t('setups.visual.noMuscle')}
                      </span>
                    </h4>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removePlacement(placement.key)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" aria-hidden />
                      {t('setups.form.removeChannel')}
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor={`visual-muscle-${placement.key}`}
                        className="text-sm font-medium"
                      >
                        {t('setups.form.muscleLabel')}
                      </label>
                      <MuscleSelect
                        id={`visual-muscle-${placement.key}`}
                        value={placement.muscleId}
                        onChange={(muscleId) => updatePlacement(placement.key, { muscleId })}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor={`visual-side-${placement.key}`}
                        className="text-sm font-medium"
                      >
                        {t('setups.form.sideLabel')}
                      </label>
                      <Select
                        value={placement.side}
                        onValueChange={(value) =>
                          updatePlacement(placement.key, { side: value as PlacementSide })
                        }
                      >
                        <SelectTrigger id={`visual-side-${placement.key}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="left">{t('setups.sides.left')}</SelectItem>
                          <SelectItem value="right">{t('setups.sides.right')}</SelectItem>
                          <SelectItem value="na">{t('setups.sides.na')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor={`visual-device-${placement.key}`}
                        className="text-sm font-medium"
                      >
                        {t('setups.form.deviceLabel')}
                      </label>
                      <Select
                        value={placement.deviceId === '' ? NO_DEVICE : placement.deviceId}
                        onValueChange={(value) =>
                          updatePlacement(placement.key, {
                            deviceId: value === NO_DEVICE ? '' : value,
                          })
                        }
                      >
                        <SelectTrigger id={`visual-device-${placement.key}`}>
                          <SelectValue placeholder={t('setups.form.devicePlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_DEVICE}>{t('setups.form.deviceNone')}</SelectItem>
                          {(devicesPage?.results ?? []).map((device) => (
                            <SelectItem key={device.id} value={device.id}>
                              {device.name || device.serial_number}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor={`visual-channel-${placement.key}`}
                        className="text-sm font-medium"
                      >
                        {t('setups.form.channelIdLabel')}
                      </label>
                      <Input
                        id={`visual-channel-${placement.key}`}
                        type="number"
                        min={1}
                        step={1}
                        value={String(placement.channelId)}
                        onChange={(event) =>
                          updatePlacement(placement.key, {
                            channelId: Number(event.target.value),
                          })
                        }
                      />
                    </div>

                    {level === 'detailed' ? (
                      <div className="space-y-1.5 sm:col-span-2">
                        <label
                          htmlFor={`visual-note-${placement.key}`}
                          className="text-sm font-medium"
                        >
                          {t('setups.form.positionNoteLabel')}
                        </label>
                        <Input
                          id={`visual-note-${placement.key}`}
                          value={placement.positionNote}
                          placeholder={t('setups.form.positionNotePlaceholder')}
                          onChange={(event) =>
                            updatePlacement(placement.key, {
                              positionNote: event.target.value,
                            })
                          }
                        />
                      </div>
                    ) : null}
                  </div>

                  {rowError ? (
                    <ul
                      role="alert"
                      className="mt-3 list-disc space-y-1 pl-5 text-sm text-destructive"
                    >
                      {Object.values(rowError).map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              )
            })
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="visual-setup-notes" className="text-sm font-medium">
            {t('setups.form.notesLabel')}
          </label>
          <Textarea
            id="visual-setup-notes"
            placeholder={t('setups.form.notesPlaceholder')}
            rows={2}
            {...form.register('notes')}
          />
        </div>

        <Button
          type="button"
          className="w-full"
          disabled={submitting}
          onClick={() => void onSubmit()}
        >
          {submitting ? t('setups.submitting') : t('setups.create')}
        </Button>
      </div>
    </div>
  )
}
