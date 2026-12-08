/**
 * F09 (extension « placement visuel ») — Mapping pur entre les slugs
 * anatomiques de la librairie `react-muscle-highlighter` (zones cliquables du
 * schéma) et le catalogue musculaire du backend (`exercises.Muscle`).
 *
 * Le schéma de la librairie est plus grossier que le catalogue (ex. `biceps`
 * ↔ `biceps_brachii`) : chaque zone porte un muscle PAR DÉFAUT et une liste de
 * muscles alternatifs du même groupe, affinables dans la liste des capteurs.
 *
 * Côtés : la librairie nomme `left`/`right` par rapport à l'ÉCRAN (vue face :
 * la gauche de l'écran est le côté droit du sportif). Le côté athlète est donc
 * déduit de la position horizontale du clic (`athleteSideForClick`), jamais du
 * second argument de la librairie.
 *
 * Fonctions pures, sans dépendance React : testées unitairement.
 */

import type { Slug } from 'react-muscle-highlighter'

/** Vue du corps rendue par la librairie (une à la fois, comme le dashboard). */
export type PlacementView = 'front' | 'back'

/** Side du backend (`SetupChannel.side`). */
export type PlacementSide = 'left' | 'right' | 'na'

/** Tiercelle verticale d'une zone clic (note de position persistable). */
export type PositionPart = 'top' | 'middle' | 'bottom'

/** Ratios 0..1 du clic dans le cadre rendu du SVG. */
export interface PlacementPoint {
  x: number
  y: number
  part: PositionPart
}

export interface PlacementZone {
  slug: Slug
  /** Vue dans laquelle la zone est cliquable (la même zone peut exister des deux côtés). */
  view: PlacementView
  /** Code du groupe musculaire backend (contexte d'affichage). */
  groupCode: string
  /** Muscle proposé par défaut au clic (code catalogue). */
  defaultMuscleCode: string
  /** Autres muscles du même groupe, proposés à l'affinage. */
  alternativeMuscleCodes: readonly string[]
  /** Muscle de la ligne médiane : côté par défaut `na`. */
  midline: boolean
}

/**
 * Zones plaçables par vue. Les codes muscles sont ceux du catalogue backend
 * (`GET /api/v1/muscles/`) ; un code absent du catalogue (dérive backend) laisse
 * le muscle vide → la validation force l'utilisateur à le choisir.
 */
export const PLACEMENT_ZONES: readonly PlacementZone[] = [
  // --- Face avant ---------------------------------------------------------
  {
    slug: 'chest',
    view: 'front',
    groupCode: 'chest',
    defaultMuscleCode: 'pectoralis_major',
    alternativeMuscleCodes: ['pectoralis_minor', 'serratus_anterior'],
    midline: false,
  },
  {
    slug: 'abs',
    view: 'front',
    groupCode: 'abdomen',
    defaultMuscleCode: 'rectus_abdominis',
    alternativeMuscleCodes: ['transversus_abdominis', 'external_oblique'],
    midline: true,
  },
  {
    slug: 'obliques',
    view: 'front',
    groupCode: 'abdomen',
    defaultMuscleCode: 'external_oblique',
    alternativeMuscleCodes: ['rectus_abdominis'],
    midline: false,
  },
  {
    slug: 'biceps',
    view: 'front',
    groupCode: 'upper_arm',
    defaultMuscleCode: 'biceps_brachii',
    alternativeMuscleCodes: [],
    midline: false,
  },
  {
    slug: 'triceps',
    view: 'front',
    groupCode: 'upper_arm',
    defaultMuscleCode: 'triceps_brachii',
    alternativeMuscleCodes: [],
    midline: false,
  },
  {
    slug: 'deltoids',
    view: 'front',
    groupCode: 'shoulder',
    defaultMuscleCode: 'deltoid',
    alternativeMuscleCodes: ['supraspinatus', 'infraspinatus'],
    midline: false,
  },
  {
    slug: 'forearm',
    view: 'front',
    groupCode: 'forearm',
    defaultMuscleCode: 'forearm_flexors',
    alternativeMuscleCodes: ['forearm_extensors'],
    midline: false,
  },
  {
    slug: 'adductors',
    view: 'front',
    groupCode: 'thigh',
    defaultMuscleCode: 'adductors',
    alternativeMuscleCodes: [],
    midline: false,
  },
  {
    slug: 'quadriceps',
    view: 'front',
    groupCode: 'thigh',
    defaultMuscleCode: 'rectus_femoris',
    alternativeMuscleCodes: ['vastus_lateralis', 'vastus_medialis', 'vastus_intermedius'],
    midline: false,
  },
  {
    slug: 'tibialis',
    view: 'front',
    groupCode: 'shin',
    defaultMuscleCode: 'tibialis_anterior',
    alternativeMuscleCodes: ['peroneus_fibularis'],
    midline: false,
  },
  // --- Face arrière --------------------------------------------------------
  {
    slug: 'trapezius',
    view: 'back',
    groupCode: 'back',
    defaultMuscleCode: 'trapezius',
    alternativeMuscleCodes: ['rhomboids'],
    midline: false,
  },
  {
    slug: 'upper-back',
    view: 'back',
    groupCode: 'back',
    defaultMuscleCode: 'latissimus_dorsi',
    alternativeMuscleCodes: ['rhomboids', 'trapezius'],
    midline: false,
  },
  {
    slug: 'lower-back',
    view: 'back',
    groupCode: 'back',
    defaultMuscleCode: 'erector_spinae',
    alternativeMuscleCodes: [],
    midline: true,
  },
  {
    slug: 'gluteal',
    view: 'back',
    groupCode: 'glutes',
    defaultMuscleCode: 'gluteus_maximus',
    alternativeMuscleCodes: ['gluteus_medius'],
    midline: false,
  },
  {
    slug: 'hamstring',
    view: 'back',
    groupCode: 'thigh',
    defaultMuscleCode: 'biceps_femoris',
    alternativeMuscleCodes: ['semitendinosus'],
    midline: false,
  },
  {
    slug: 'triceps',
    view: 'back',
    groupCode: 'upper_arm',
    defaultMuscleCode: 'triceps_brachii',
    alternativeMuscleCodes: [],
    midline: false,
  },
  {
    slug: 'adductors',
    view: 'back',
    groupCode: 'thigh',
    defaultMuscleCode: 'adductors',
    alternativeMuscleCodes: [],
    midline: false,
  },
  {
    slug: 'calves',
    view: 'back',
    groupCode: 'calf',
    defaultMuscleCode: 'gastrocnemius',
    alternativeMuscleCodes: ['soleus'],
    midline: false,
  },
  {
    slug: 'forearm',
    view: 'back',
    groupCode: 'forearm',
    defaultMuscleCode: 'forearm_flexors',
    alternativeMuscleCodes: ['forearm_extensors'],
    midline: false,
  },
]

/**
 * Slugs de la librairie sans muscle plaçable : rendus atténués et non
 * cliquables (le clic déclenche un message dédié).
 */
export const NON_PLACEABLE_SLUGS: readonly Slug[] = [
  'head',
  'hair',
  'neck',
  'knees',
  'ankles',
  'feet',
  'hands',
]

/** Zones plaçables d'une vue. */
export function zonesForView(view: PlacementView): readonly PlacementZone[] {
  return PLACEMENT_ZONES.filter((zone) => zone.view === view)
}

/** Zone plaçable d'une vue pour un slug donné, sinon `null`. */
export function zoneFor(view: PlacementView, slug: string): PlacementZone | null {
  return PLACEMENT_ZONES.find((zone) => zone.view === view && zone.slug === slug) ?? null
}

/**
 * Côté ATHLÈTE d'après la position horizontale du clic (ratio 0..1 dans le
 * cadre SVG). La nommage de la librairie est écran-relatif : en vue face, la
 * moitié gauche de l'écran est le côté droit du sportif ; en vue dos, les deux
 * concordent.
 */
export function athleteSideForClick(view: PlacementView, xRatio: number): 'left' | 'right' {
  const screenLeft = xRatio < 0.5
  if (view === 'front') return screenLeft ? 'right' : 'left'
  return screenLeft ? 'left' : 'right'
}

/**
 * Côté ÉCRAN correspondant à un côté athlète dans une vue : en vue face, les
 * deux concordent inversés (la gauche de l'écran est le côté droit du sportif) ;
 * en vue dos, identiques.
 */
export function screenSideForAthleteSide(
  view: PlacementView,
  side: 'left' | 'right',
): 'left' | 'right' {
  if (view === 'front') return side === 'left' ? 'right' : 'left'
  return side
}

/** Tiercelle verticale d'un ratio 0..1 (haut < 1/3 ≤ milieu < 2/3 ≤ bas). */
export function positionPart(ratio: number): PositionPart {
  if (ratio < 1 / 3) return 'top'
  if (ratio < 2 / 3) return 'middle'
  return 'bottom'
}

/**
 * Numéro de canal le plus petit libre pour un capteur donné (contrat backend :
 * unicité `(setup, device, channel_id)` ; `''` = sans capteur précis). Les
 * numéros sont 1-based ; les canaux sans capteur se suivent simplement.
 */
export function nextChannelId(
  used: readonly { device: string; channelId: number }[],
  device: string,
): number {
  const taken = new Set(used.filter((u) => u.device === device).map((u) => u.channelId))
  let candidate = 1
  while (taken.has(candidate)) candidate += 1
  return candidate
}
