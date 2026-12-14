/**
 * Extraction de la géométrie anatomique de `react-muscle-highlighter` (MIT)
 * vers un module TypeScript pour le mobile (rendu react-native-svg).
 *
 * Usage (depuis la racine du repo, frontend installé) :
 *   node mobile/scripts/extract-body-geometry.mjs
 *
 * Sources :
 *  - frontend/node_modules/react-muscle-highlighter/dist/cjs/assets/body{Front,Back}.js
 *  - frontend/node_modules/react-muscle-highlighter/dist/cjs/components/SvgMaleWrapper.js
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

// Contours : les deux grands `d=` du wrapper (face puis dos, dans l'ordre du fichier).
const wrapperSrc = readFileSync(resolve(libRoot, 'components/SvgMaleWrapper.js'), 'utf8');
const outlines = [...wrapperSrc.matchAll(/d: "(M[^"]{200,})"/g)].map((m) => m[1]);
if (outlines.length !== 2) {
  throw new Error(`attendu 2 contours dans la wrapper, trouvé ${outlines.length}`);
}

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
const ser = (v) => JSON.stringify(v);

const out = `/**
 * Géométrie anatomique du corps humain (FACE + DOS) — extraite de la
 * librairie \`react-muscle-highlighter\` (v1.2.0, licence MIT). Portage pour
 * \`react-native-svg\` : les chemins SVG sont identiques à la version web, le
 * rendu est fait côté mobile (la librairie cible le DOM et ne fonctionne pas
 * en React Native).
 *
 * ViewBox (identique à la wrapper de la librairie) :
 *  - face : « 0 0 724 1448 »
 *  - dos  : « 724 0 724 1448 » (les chemins du dos sont décalés de +724 en x)
 *
 * Ne pas modifier les chemins à la main : régénérer avec
 * \`node mobile/scripts/extract-body-geometry.mjs\`.
 */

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

/** ViewBox du svg pour chaque vue (miroir de la wrapper de la librairie). */
export const BODY_VIEWBOX: Record<'front' | 'back', string> = {
  front: '0 0 724 1448',
  back: '724 0 724 1448',
};

/** Contour de la silhouette (trait fin, fill none) — face. */
export const BODY_FRONT_OUTLINE: string = ${ser(outlines[0])};

/** Contour de la silhouette (trait fin, fill none) — dos. */
export const BODY_BACK_OUTLINE: string = ${ser(outlines[1])};

/** Muscles — face avant (${frontData.length} groupes). */
export const BODY_FRONT_MUSCLES: readonly BodyMuscleAsset[] = ${ser(frontData)};

/** Muscles — dos (${backData.length} groupes). */
export const BODY_BACK_MUSCLES: readonly BodyMuscleAsset[] = ${ser(backData)};
`;

const target = resolve(here, '..', 'src/components/BodyMap/bodyGeometry.ts');
writeFileSync(target, out);
console.log('écrit', target, ':', out.length, 'octets');
console.log('front:', frontData.length, 'groupes — back:', backData.length, 'groupes');