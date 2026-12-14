/**
 * Mapping pur entre les groupes musculaires (backend) et les slugs
 * anatomiques de la géométrie extraite (`bodyGeometry.ts`).
 *
 * Portage 1:1 de `frontend/src/features/dashboard/body-map-mapping.ts`
 * (feature F13) : fonctions pures, sans dépendance React. Le schéma rend UNE
 * vue à la fois (« Face » / « Dos »), chaque groupe couvrant un ou plusieurs
 * slugs par vue. Le mapping imposé (décision F13) :
 *
 * | groupe     | face avant        | dos                                  |
 * |------------|-------------------|--------------------------------------|
 * | chest      | chest             | —                                    |
 * | shoulder   | deltoids          | deltoids                             |
 * | upper_arm  | biceps            | triceps                              |
 * | forearm    | forearm           | —                                    |
 * | back       | —                 | upper-back, lower-back, trapezius    |
 * | abdomen    | abs, obliques     | —                                    |
 * | glutes     | —                 | gluteal                              |
 * | thigh      | quadriceps        | hamstring                            |
 * | calf       | —                 | calves                               |
 * | shin       | tibialis          | —                                    |
 */

/** Vue du corps rendue (une à la fois). */
export type BodyMapView = 'front' | 'back';

/** Slug anatomique (union des slugs des assets face + dos). */
export type Slug = string;

/** Les 10 codes de groupes musculaires connus du backend (fenêtre 30 j). */
export const MUSCLE_GROUP_CODES = [
  'chest',
  'shoulder',
  'upper_arm',
  'forearm',
  'back',
  'abdomen',
  'glutes',
  'thigh',
  'calf',
  'shin',
] as const;

export type MuscleGroupCode = (typeof MUSCLE_GROUP_CODES)[number];

/** Slugs d'un groupe par vue ; liste vide quand le groupe est absent de la vue. */
export const GROUP_SLUGS: Record<
  MuscleGroupCode,
  { front: readonly Slug[]; back: readonly Slug[] }
> = {
  chest: { front: ['chest'], back: [] },
  shoulder: { front: ['deltoids'], back: ['deltoids'] },
  upper_arm: { front: ['biceps'], back: ['triceps'] },
  forearm: { front: ['forearm'], back: [] },
  back: { front: [], back: ['upper-back', 'lower-back', 'trapezius'] },
  abdomen: { front: ['abs', 'obliques'], back: [] },
  glutes: { front: [], back: ['gluteal'] },
  thigh: { front: ['quadriceps'], back: ['hamstring'] },
  calf: { front: [], back: ['calves'] },
  shin: { front: ['tibialis'], back: [] },
};

/** Slugs d'un groupe pour la vue donnée (vide si code inconnu ou absent de la vue). */
export function slugsForGroup(code: string, view: BodyMapView): readonly Slug[] {
  const mapping = GROUP_SLUGS[code as MuscleGroupCode];
  return mapping ? mapping[view] : [];
}

/** Mapping inverse par vue : slug → code de groupe (construit une fois). */
const SLUG_TO_GROUP: Record<BodyMapView, ReadonlyMap<Slug, MuscleGroupCode>> = (() => {
  const front = new Map<Slug, MuscleGroupCode>();
  const back = new Map<Slug, MuscleGroupCode>();
  for (const code of MUSCLE_GROUP_CODES) {
    for (const slug of GROUP_SLUGS[code].front) front.set(slug, code);
    for (const slug of GROUP_SLUGS[code].back) back.set(slug, code);
  }
  return { front, back };
})();

/**
 * Mapping inverse dans une vue : slug → code de groupe. `null` quand le slug
 * n'est mappé par aucun groupe dans cette vue (ex. `knees`, ou `triceps` en
 * face avant) — le tap sur ces zones ne sélectionne rien.
 */
export function groupForSlugInView(view: BodyMapView, slug: Slug): MuscleGroupCode | null {
  return SLUG_TO_GROUP[view].get(slug) ?? null;
}

/**
 * Intensité 1-based dans la palette séquentielle (5 crans) d'après le ratio
 * valeur / max. `null` sans activité : la zone reste en `defaultFill`.
 */
export function intensityIndex(value: number, maxValue: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  if (!Number.isFinite(maxValue) || maxValue <= 0) return null;
  const ratio = Math.min(1, value / maxValue);
  return Math.min(5, Math.max(1, Math.ceil(ratio * 5)));
}

/** Côtés mesurés d'un groupe, d'après le bloc `muscles.muscles[]` du backend. */
export type MeasuredSides = 'both' | 'left' | 'right' | 'none';

/** Vue minimale d'un muscle du bloc `muscles.muscles[]` (découpe G/D). */
export interface MuscleWithSides {
  group_code: string;
  sides: { left: number | null; right: number | null };
}

/**
 * Côtés mesurés pour un groupe : un côté est « mesuré » si au moins un muscle
 * du groupe a une valeur non nulle sur ce côté. `none` = pas de découpe
 * connue (groupe absent de `muscles[]`) → les deux côtés sont colorés.
 */
export function measuredSides(muscles: readonly MuscleWithSides[], code: string): MeasuredSides {
  let hasLeft = false;
  let hasRight = false;
  for (const muscle of muscles) {
    if (muscle.group_code !== code) continue;
    if (muscle.sides.left !== null) hasLeft = true;
    if (muscle.sides.right !== null) hasRight = true;
  }
  if (hasLeft && hasRight) return 'both';
  if (hasLeft) return 'left';
  if (hasRight) return 'right';
  return 'none';
}

/** Entrée de rendu pour une vue (un slug mappé, avec style déduit). */
export interface BodyMapEntry {
  slug: Slug;
  /** Code du groupe d'origine (pour le mapping inverse au tap). */
  groupCode: string;
  /** Intensité 1..5 ; absente sans donnée. */
  intensity?: number;
  /** Un seul côté mesuré : l'autre reste en `defaultFill`. */
  side?: 'left' | 'right';
  /** Zone ciblée : affichée en couleur d'accent (prioritaire sur l'intensité). */
  active?: boolean;
}

/**
 * Entrées de rendu pour une vue. Une entrée par slug mappé du groupe ; les
 * groupes sans donnée ne sont émis que s'ils sont ciblés (`activeGroupCode`)
 * — leur zone reste visible en accent sur le schéma.
 */
export function buildBodyPartData(
  view: BodyMapView,
  groups: readonly { code: string; value: number }[],
  muscles: readonly MuscleWithSides[],
  activeGroupCode?: string | null,
): BodyMapEntry[] {
  const maxValue = groups.reduce((max, group) => Math.max(max, group.value), 0);
  const entries: BodyMapEntry[] = [];

  const pushEntries = (groupCode: string, value: number | null) => {
    const slugs = slugsForGroup(groupCode, view);
    if (slugs.length === 0) return;
    const sides = measuredSides(muscles, groupCode);
    const side = sides === 'left' || sides === 'right' ? sides : undefined;
    const intensity = value !== null ? intensityIndex(value, maxValue) : null;
    const active = groupCode === activeGroupCode;
    if (intensity === null && !active) return;
    for (const slug of slugs) {
      entries.push({
        slug,
        groupCode,
        ...(intensity !== null ? { intensity } : {}),
        ...(side ? { side } : {}),
        ...(active ? { active: true } : {}),
      });
    }
  };

  for (const group of groups) pushEntries(group.code, group.value);
  // Zone ciblée sans donnée : émise quand même pour rester visible sur le schéma.
  if (activeGroupCode && !groups.some((group) => group.code === activeGroupCode)) {
    pushEntries(activeGroupCode, null);
  }

  return entries;
}

/**
 * Tendance d'une série (de l'ancien au récent), même convention que la carte
 * « Activité musculaire » : `null` si la série est trop courte ou sans base.
 */
export function trendDirection(trend: readonly { value: number }[]): 'up' | 'down' | 'flat' | null {
  if (trend.length < 2) return null;
  const first = trend[0]?.value;
  const last = trend[trend.length - 1]?.value;
  if (first === undefined || last === undefined || first === 0) return null;
  return last > first ? 'up' : last < first ? 'down' : 'flat';
}

/** Côté d'un path : gauche, droite, ou commun aux deux (toujours coloré). */
export type PathSide = 'left' | 'right' | 'common';

/**
 * Résout le remplissage d'un path musculaire pour une entrée de données
 * (miroir de la logique `Body` de react-muscle-highlighter) :
 *  - zone ciblée → accent (prioritaire) ;
 *  - intensité → couleur de la palette séquentielle (`colors[intensity-1]`) ;
 *  - un seul côté mesuré → l'autre côté reste en `defaultFill` (les paths
 *    communs sont colorés quel que soit le côté) ;
 *  - sans donnée → `defaultFill`.
 */
export function resolveMuscleFill(
  entry: BodyMapEntry | undefined,
  colors: readonly string[],
  accent: string,
  defaultFill: string,
  pathSide: PathSide,
): string {
  if (!entry) return defaultFill;
  if (entry.active) return accent;
  if (pathSide !== 'common' && entry.side && entry.side !== pathSide) return defaultFill;
  if (entry.intensity !== undefined && entry.intensity > 0) {
    const color = colors[entry.intensity - 1];
    if (color !== undefined) return color;
  }
  return defaultFill;
}