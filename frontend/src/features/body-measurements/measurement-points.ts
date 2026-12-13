/**
 * F24 — Table PURE de correspondance entre les points de mensuration du
 * catalogue backend et leurs coordonnées de rendu sur le mannequin
 * (`react-muscle-highlighter`).
 *
 * Le backend (`apps/bodymeasurements/sites.py`) expose les points SANS aucune
 * coordonnée : le rendu est la responsabilité du frontend. Chaque point est
 * marqué sur UNE vue (celle où l'on mesure — donnée de domaine du catalogue) ;
 * les coordonnées sont en unités du viewBox de la vue courante :
 *
 * - face : `{0, 0, 724, 1448}` (x ∈ [0, 724]) ;
 * - dos  : `{724, 0, 724, 1448}` (x ∈ [724, 1448], décalé de +724).
 *
 * Les deux silhouettes (homme / femme) ne partagent PAS les mêmes tracés : le
 * corps y est positionné différemment dans le viewBox (et les membres changent
 * de place). D'où des coordonnées PAR sexe — sans quoi les marqueurs tombent à
 * côté sur l'un des deux. Valeurs calibrées sur les paths SVG de la librairie
 * (bbox des zones anatomiques) puis ajustées visuellement (captures Playwright,
 * face/dos × homme/femme).
 *
 * Convention des membres : chaque côté (gauche / droite) de l'athlète a ses
 * coordonnées — les points bilatéraux du catalogue (biceps, avant-bras,
 * poignet, cuisse, mollet) portent UN marqueur par côté mesuré. Le côté
 * gauche est le miroir du côté droit par rapport à la ligne médiane du corps
 * (x' = 2 × médiane − x, médiane = abscisse des points du tronc). En vue
 * face, la droite de l'athlète est à GAUCHE de l'écran ; en vue dos, à DROITE
 * (la librairie nomme `left`/`right` par rapport à l'écran). Les points du
 * tronc (cou, poitrine, taille, hanches) sont sur la ligne médiane : leurs
 * coordonnées gauche et droite sont identiques.
 *
 * Fonctions pures, sans dépendance React : testées unitairement.
 */

import type { components } from '@/api/schema'

type SiteCode = components['schemas']['SiteCodeEnum']

/** Vue de mesure (`front` / `back`) — même énumération que le backend. */
export type MeasurementView = components['schemas']['ViewEnum']

/** Silhouette rendue par la librairie (le catalogue backend ne connaît que face/dos). */
export type MeasurementGender = 'male' | 'female'

/** Côté d'une valeur bilatérale — même énumération que le backend (`side`). */
export type MeasurementSide = 'left' | 'right'

/** Choix de côté d'un point bilatéral (sélecteur de la saisie). */
export type SideChoice = MeasurementSide | 'both'

/** Coordonnée d'un marqueur, en unités du viewBox de la vue. */
export interface MeasurementPointCoords {
  readonly x: number
  readonly y: number
}

/** Definition d'un point : vue de mesure + coordonnées par sexe et par côté. */
export interface MeasurementPointDef {
  readonly code: SiteCode
  readonly view: MeasurementView
  readonly male: Record<MeasurementSide, MeasurementPointCoords>
  readonly female: Record<MeasurementSide, MeasurementPointCoords>
}

/**
 * ViewBox de chaque vue de la librairie (mêmes valeurs que
 * `BodyPlacementCanvas` : face `{0,0,724,1448}`, dos `{724,0,724,1448}`).
 */
export const MEASUREMENT_VIEW_BOX: Record<
  MeasurementView,
  { x: number; y: number; width: number; height: number }
> = {
  front: { x: 0, y: 0, width: 724, height: 1448 },
  back: { x: 724, y: 0, width: 724, height: 1448 },
}

/**
 * Les 9 points du catalogue, dans l'ordre d'affichage du backend (haut du corps
 * vers le bas, face puis dos). Les libellés/repères/bilatéral viennent du
 * backend (données) ; ce fichier ne porte que le rendu.
 */
export const MEASUREMENT_POINTS: readonly MeasurementPointDef[] = [
  // --- Face (tête → pieds) -------------------------------------------------
  // Tronc (unique) : gauche = droite = ligne médiane.
  {
    code: 'neck',
    view: 'front',
    male: { left: { x: 363, y: 280 }, right: { x: 363, y: 280 } },
    female: { left: { x: 320, y: 286 }, right: { x: 320, y: 286 } },
  },
  {
    code: 'chest',
    view: 'front',
    male: { left: { x: 363, y: 380 }, right: { x: 363, y: 380 } },
    female: { left: { x: 320, y: 378 }, right: { x: 320, y: 378 } },
  },
  {
    code: 'waist',
    view: 'front',
    male: { left: { x: 363, y: 552 }, right: { x: 363, y: 552 } },
    female: { left: { x: 320, y: 548 }, right: { x: 320, y: 548 } },
  },
  // Bilatéral (membres) : gauche = miroir du droite (médiane 363 / 320).
  {
    code: 'biceps',
    view: 'front',
    male: { left: { x: 524, y: 448 }, right: { x: 202, y: 448 } },
    female: { left: { x: 459, y: 430 }, right: { x: 181, y: 430 } },
  },
  {
    code: 'forearm',
    view: 'front',
    male: { left: { x: 558, y: 590 }, right: { x: 168, y: 590 } },
    female: { left: { x: 514, y: 566 }, right: { x: 126, y: 566 } },
  },
  {
    code: 'thigh',
    view: 'front',
    male: { left: { x: 442, y: 730 }, right: { x: 284, y: 730 } },
    female: { left: { x: 392, y: 720 }, right: { x: 248, y: 720 } },
  },
  {
    code: 'wrist',
    view: 'front',
    male: { left: { x: 566, y: 688 }, right: { x: 160, y: 688 } },
    female: { left: { x: 522, y: 652 }, right: { x: 118, y: 652 } },
  },
  // --- Dos ------------------------------------------------------------------
  {
    code: 'hip',
    view: 'back',
    male: { left: { x: 1084, y: 700 }, right: { x: 1084, y: 700 } },
    female: { left: { x: 1146, y: 698 }, right: { x: 1146, y: 698 } },
  },
  // Bilatéral : médiane dos = abscisse des hanches (1084 / 1146).
  {
    code: 'calf',
    view: 'back',
    male: { left: { x: 1007, y: 1120 }, right: { x: 1161, y: 1120 } },
    female: { left: { x: 1095, y: 1165 }, right: { x: 1197, y: 1165 } },
  },
]

const POINT_BY_CODE = new Map<string, MeasurementPointDef>(
  MEASUREMENT_POINTS.map((point) => [point.code, point]),
)

/** Point du catalogue (rendu) pour un code, sinon `undefined`. */
export function pointForCode(code: string): MeasurementPointDef | undefined {
  return POINT_BY_CODE.get(code)
}

/** Points marqués sur une vue (ordre du catalogue conservé). */
export function pointsForView(view: MeasurementView): MeasurementPointDef[] {
  return MEASUREMENT_POINTS.filter((point) => point.view === view)
}

/**
 * Position CSS d'un marqueur, en pourcentage du cadre rendu (face/dos déduit du
 * point). `null` si le code est inconnu du catalogue frontend.
 *
 * `side` : côté du marqueur pour un point bilatéral. Chaîne vide (points du
 * tronc, ou donnée bilatérale legacy sans côté) : le tronc a gauche = droite ;
 * un bilatéral sans côté retombe sur le DROIT (convention historique).
 */
export function markerStyle(
  code: string,
  gender: MeasurementGender,
  side: MeasurementSide | '' = '',
): { left: string; top: string } | null {
  const point = pointForCode(code)
  if (point === undefined) return null
  const viewBox = MEASUREMENT_VIEW_BOX[point.view]
  const coords = point[gender][side === 'left' ? 'left' : 'right']
  const left = ((coords.x - viewBox.x) / viewBox.width) * 100
  const top = ((coords.y - viewBox.y) / viewBox.height) * 100
  return { left: `${round3(left)}%`, top: `${round3(top)}%` }
}

/** Clé d'une valeur de saisie : code seul (tronc) ou `code:côté` (bilatéral). */
export function valueKey(code: string, side: MeasurementSide | ''): string {
  return side === '' ? code : `${code}:${side}`
}

/**
 * Rétrécit le `side` BRUT de l'API (chaîne simple dans le schéma généré) vers
 * `MeasurementSide | ''` : toute valeur inconnue/absente retombe sur `''`
 * (tronc ; un bilatéral sans côté retombe sur le droit — convention legacy).
 */
export function asSide(value: string | undefined): MeasurementSide | '' {
  return value === 'left' || value === 'right' ? value : ''
}

/**
 * Id DOM du champ de saisie d'un point (+ côté) — partagé entre le mannequin
 * (focalisation au clic sur un marqueur) et la liste clavier. Les id sont
 * uniques par (point, côté) : `measurement-value-biceps-left`, etc.
 */
export function valueInputId(code: string, side: MeasurementSide | ''): string {
  return side === '' ? `measurement-value-${code}` : `measurement-value-${code}-${side}`
}

/** Côtés couverts par un choix de sélecteur (`both` → gauche puis droite). */
export function sidesForChoice(choice: SideChoice): MeasurementSide[] {
  return choice === 'both' ? ['left', 'right'] : [choice]
}

/** Arrondi (3 décimales = 0,001 % du cadre) : stable dans le DOM. */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}
