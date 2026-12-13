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
 * Convention des membres : le marqueur porte le côté DROIT de l'athlète (côté de
 * mesure usuel). En vue face, la droite de l'athlète est à GAUCHE de l'écran ;
 * en vue dos, à DROITE de l'écran (la librairie nomme `left`/`right` par
 * rapport à l'écran). Les points du tronc (cou, poitrine, taille, hanches) sont
 * sur la ligne médiane.
 *
 * Fonctions pures, sans dépendance React : testées unitairement.
 */

import type { components } from '@/api/schema'

type SiteCode = components['schemas']['SiteCodeEnum']

/** Vue de mesure (`front` / `back`) — même énumération que le backend. */
export type MeasurementView = components['schemas']['ViewEnum']

/** Silhouette rendue par la librairie (le catalogue backend ne connaît que face/dos). */
export type MeasurementGender = 'male' | 'female'

/** Coordonnée d'un marqueur, en unités du viewBox de la vue. */
export interface MeasurementPointCoords {
  readonly x: number
  readonly y: number
}

/** Definition d'un point : vue de mesure + coordonnées par sexe. */
export interface MeasurementPointDef {
  readonly code: SiteCode
  readonly view: MeasurementView
  readonly male: MeasurementPointCoords
  readonly female: MeasurementPointCoords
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
 * vers le bas, face puis dos). Les libellés/repères/bornes viennent du backend
 * (données) ; ce fichier ne porte que le rendu.
 */
export const MEASUREMENT_POINTS: readonly MeasurementPointDef[] = [
  // --- Face (tête → pieds) -------------------------------------------------
  { code: 'neck', view: 'front', male: { x: 363, y: 280 }, female: { x: 320, y: 286 } },
  { code: 'chest', view: 'front', male: { x: 363, y: 380 }, female: { x: 320, y: 378 } },
  { code: 'waist', view: 'front', male: { x: 363, y: 552 }, female: { x: 320, y: 548 } },
  { code: 'biceps', view: 'front', male: { x: 202, y: 448 }, female: { x: 181, y: 430 } },
  { code: 'forearm', view: 'front', male: { x: 168, y: 590 }, female: { x: 126, y: 566 } },
  { code: 'thigh', view: 'front', male: { x: 284, y: 730 }, female: { x: 248, y: 720 } },
  { code: 'wrist', view: 'front', male: { x: 160, y: 688 }, female: { x: 118, y: 652 } },
  // --- Dos ------------------------------------------------------------------
  { code: 'hip', view: 'back', male: { x: 1084, y: 700 }, female: { x: 1146, y: 698 } },
  { code: 'calf', view: 'back', male: { x: 1161, y: 1120 }, female: { x: 1197, y: 1165 } },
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

/** Arrondi (3 décimales = 0,001 % du cadre) : stable dans le DOM. */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * Position CSS d'un marqueur, en pourcentage du cadre rendu (face/dos déduit du
 * point). `null` si le code est inconnu du catalogue frontend.
 */
export function markerStyle(
  code: string,
  gender: MeasurementGender,
): { left: string; top: string } | null {
  const point = pointForCode(code)
  if (point === undefined) return null
  const viewBox = MEASUREMENT_VIEW_BOX[point.view]
  const coords = point[gender]
  const left = ((coords.x - viewBox.x) / viewBox.width) * 100
  const top = ((coords.y - viewBox.y) / viewBox.height) * 100
  return { left: `${round3(left)}%`, top: `${round3(top)}%` }
}
