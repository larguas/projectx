/**
 * Extraction de la géométrie anatomique de `react-muscle-highlighter` (MIT)
 * vers un module TypeScript pour le mobile (rendu react-native-svg).
 *
 * Usage (depuis la racine du repo, frontend installé) :
 *   node mobile/scripts/extract-body-geometry.mjs
 *
 * Sources :
 *  - frontend/node_modules/react-muscle-highlighter/dist/cjs/assets/body{Front,Back}.js
 *  - frontend/node_modules/react-muscle-highlighter/dist/cjs/assets/bodyFemale{Front,Back}.js
 *  - frontend/node_modules/react-muscle-highlighter/dist/cjs/components/Svg{Male,Female}Wrapper.js
 *
 * Les deux silhouettes (homme / femme) ont DES viewBox DIFFÉRENTS dans la
 * librairie (le corps n'y est pas positionné de la même façon) — d'où
 * `BODY_VIEW_BOXES` par sexe, utilisé pour placer les marqueurs de
 * mensuration avec exactitude.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const libRoot = resolve(repoRoot, 'frontend/node_modules/react-muscle-highlighter/dist/cjs');

const require = createRequire(resolve(repoRoot, 'frontend/'));
const front = require(resolve(libRoot, 'assets/bodyFront.js')).bodyFront;
const back = require(resolve(libRoot, 'assets/bodyBack.js')).bodyBack;
const femaleFront = require(resolve(libRoot, 'assets/bodyFemaleFront.js')).bodyFemaleFront;
const femaleBack = require(resolve(libRoot, 'assets/bodyFemaleBack.js')).bodyFemaleBack;

/** Contours : les deux grands `d=` du wrapper (face puis dos, dans l'ordre du fichier). */
function extractOutlines(wrapperFile) {
  const wrapperSrc = readFileSync(resolve(libRoot, 'components', wrapperFile), 'utf8');
  // Les contours commencent par « M » (homme) ou « m » (femme, relatif).
  const outlines = [...wrapperSrc.matchAll(/d: "([Mm][^"]{200,})"/g)].map((m) => m[1]);
  if (outlines.length !== 2) {
    throw new Error(`${wrapperFile} : attendu 2 contours, trouvé ${outlines.length}`);
  }
  return outlines;
}

/** viewBox « x y w h » de chaque vue, depuis le wrapper (face puis dos). */
function extractViewBoxes(wrapperFile) {
  const wrapperSrc = readFileSync(resolve(libRoot, 'components', wrapperFile), 'utf8');
  const m = wrapperSrc.match(/viewBox\s*=\s*side\s*===\s*"front"\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"/);
  if (!m) {
    throw new Error(`${wrapperFile} : viewBox introuvable`);
  }
  const parse = (s) => {
    const [x, y, width, height] = s.split(/\s+/).map(Number);
    if ([x, y, width, height].some((n) => !Number.isFinite(n))) {
      throw new Error(`${wrapperFile} : viewBox illisible « ${s} »`);
    }
    return { x, y, width, height };
  };
  return { front: parse(m[1]), back: parse(m[2]) };
}

const maleOutlines = extractOutlines('SvgMaleWrapper.js');
const femaleOutlines = extractOutlines('SvgFemaleWrapper.js');
const maleBoxes = extractViewBoxes('SvgMaleWrapper.js');
const femaleBoxes = extractViewBoxes('SvgFemaleWrapper.js');

/** Convertit un asset librairie → { slug, common[], left[], right[] } (chaînes SVG). */
function convert(list) {
  return list.map((m) => ({
    slug: m.slug,
    common: m.path?.common ?? [],
    left: m.path?.left ?? [],
    right: m.path?.right ?? [],
  }));
}

const frontData = convert(front);
const backData = convert(back);
const femaleFrontData = convert(femaleFront);
const femaleBackData = convert(femaleBack);
const ser = (v) => JSON.stringify(v);

const out = `/**
 * Géométrie anatomique du corps humain (FACE + DOS, HOMME + FEMME) — extraite
 * de la librairie \`react-muscle-highlighter\` (v1.2.0, licence MIT). Portage
 * pour \`react-native-svg\` : les chemins SVG sont identiques à la version web,
 * le rendu est fait côté mobile (la librairie cible le DOM et ne fonctionne
 * pas en React Native).
 *
 * ViewBox PAR sexe et PAR vue (ceux de la wrapper de la librairie — les deux
 * silhouettes n'occupent PAS la même place) :
 *  - homme : face « 0 0 724 1448 », dos « 724 0 724 1448 » ;
 *  - femme : face « -50 -40 734 1538 », dos « 756 0 774 1448 ».
 *
 * Ne pas modifier les chemins à la main : régénérer avec
 * \`node mobile/scripts/extract-body-geometry.mjs\`.
 */

/** Silhouette rendue (le catalogue backend ne connaît que face/dos). */
export type BodyGender = 'male' | 'female';

/** Vue du corps (« Face » / « Dos » — même énumération que le backend). */
export type BodyView = 'front' | 'back';

/** Un groupe musculaire : slug anatomique + chemins SVG par côté. */
export interface BodyMuscleAsset {
  /** Slug anatomique (clé de mapping vers les groupes musculaires backend). */
  readonly slug: string;
  /** Chemins communs aux deux côtés. */
  readonly common: readonly string[];
  /** Chemins du côté gauche. */
  readonly left: readonly string[];
  /** Chemins du côté droit. */
  readonly right: readonly string[];
}

/** Boîte englobante (viewBox) d'une vue, en unités SVG. */
export interface BodyViewBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** ViewBox du svg pour chaque vue (miroir de la wrapper de la librairie — homme). */
export const BODY_VIEWBOX: Record<'front' | 'back', string> = {
  front: '0 0 724 1448',
  back: '724 0 724 1448',
};

/** Contour de la silhouette (trait fin, fill none) — face, homme. */
export const BODY_FRONT_OUTLINE: string = ${ser(maleOutlines[0])};

/** Contour de la silhouette (trait fin, fill none) — dos, homme. */
export const BODY_BACK_OUTLINE: string = ${ser(maleOutlines[1])};

/** Muscles — face avant, homme (${frontData.length} groupes). */
export const BODY_FRONT_MUSCLES: readonly BodyMuscleAsset[] = ${ser(frontData)};

/** Muscles — dos, homme (${backData.length} groupes). */
export const BODY_BACK_MUSCLES: readonly BodyMuscleAsset[] = ${ser(backData)};

/** Contour de la silhouette (trait fin, fill none) — face, femme. */
export const BODY_FEMALE_FRONT_OUTLINE: string = ${ser(femaleOutlines[0])};

/** Contour de la silhouette (trait fin, fill none) — dos, femme. */
export const BODY_FEMALE_BACK_OUTLINE: string = ${ser(femaleOutlines[1])};

/** Muscles — face avant, femme (${femaleFrontData.length} groupes). */
export const BODY_FEMALE_FRONT_MUSCLES: readonly BodyMuscleAsset[] = ${ser(femaleFrontData)};

/** Muscles — dos, femme (${femaleBackData.length} groupes). */
export const BODY_FEMALE_BACK_MUSCLES: readonly BodyMuscleAsset[] = ${ser(femaleBackData)};

/** viewBox (numérique) de chaque vue, PAR sexe — source des positions de marqueurs. */
export const BODY_VIEW_BOXES: Record<BodyGender, Record<BodyView, BodyViewBox>> = {
  male: { front: ${ser(maleBoxes.front)}, back: ${ser(maleBoxes.back)} },
  female: { front: ${ser(femaleBoxes.front)}, back: ${ser(femaleBoxes.back)} },
};

/** Contour de silhouette, par sexe puis vue (tables de lookup). */
export const BODY_OUTLINES: Record<BodyGender, Record<BodyView, string>> = {
  male: { front: BODY_FRONT_OUTLINE, back: BODY_BACK_OUTLINE },
  female: { front: BODY_FEMALE_FRONT_OUTLINE, back: BODY_FEMALE_BACK_OUTLINE },
};

/** Muscles, par sexe puis vue (tables de lookup). */
export const BODY_MUSCLES: Record<BodyGender, Record<BodyView, readonly BodyMuscleAsset[]>> = {
  male: { front: BODY_FRONT_MUSCLES, back: BODY_BACK_MUSCLES },
  female: { front: BODY_FEMALE_FRONT_MUSCLES, back: BODY_FEMALE_BACK_MUSCLES },
};
`;

const target = resolve(here, '..', 'src/components/BodyMap/bodyGeometry.ts');
writeFileSync(target, out);
console.log('écrit', target, ':', out.length, 'octets');
console.log(
  'homme:', frontData.length, '/', backData.length,
  '— femme:', femaleFrontData.length, '/', femaleBackData.length,
  '(face/dos)',
);
console.log('viewBox homme:', JSON.stringify(maleBoxes));
console.log('viewBox femme:', JSON.stringify(femaleBoxes));
