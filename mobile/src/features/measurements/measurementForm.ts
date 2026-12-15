/**
 * F24 (mobile) — logique pure du formulaire de séances de mensurations.
 *
 * Miroir de `SessionDialog` du frontend : au moins une mensuration, valeurs
 * numériques valides (saisie LIBRE — aucune borne, règle produit : le backend
 * ne valide que la précision de stockage), pas de date future (une séance par
 * jour — le doublon est rejeté par le backend avec 409 `entry_exists`), notes
 * ≤ 500. En modification, `values` = REMPLACEMENT COMPLET (décision backend).
 *
 * La validation renvoie des clés i18n + paramètres (aucun texte dans la
 * logique) : l'écran traduit via `t(issue.key, issue.params)`.
 */

import type { components } from '@/api/schema';

import { parseDecimal, parseIsoDateLocal, todayIso } from '@/lib/isoForm';

import { asSide, sidesForChoice, valueKey, type SideChoice } from './measurementPoints';

type MeasurementEntry = components['schemas']['MeasurementEntry'];
type MeasurementValueInput = components['schemas']['MeasurementValueInputRequest'];

/** Longueur maximale des notes (backend : `maxLength` 500). */
export const NOTES_MAX_LENGTH = 500;

/** Valeurs de saisie indexées par `valueKey(code, côté)` (tronc : code seul). */
export type ValuesDraft = Record<string, string>;

/**
 * Problème de formulaire : champ (`measured_on`, `notes`, une `valueKey`, ou
 * `global` pour le bandeau) + clé i18n (sous `settings.measurements`).
 */
export interface SessionIssue {
  field: string;
  key: string;
  params?: Record<string, number>;
}

/** Validation de la date + des notes + des valeurs saisies. */
export function validateSessionForm(input: {
  measuredOn: string;
  notes: string;
  values: ValuesDraft;
}): SessionIssue[] {
  const issues: SessionIssue[] = [];

  // Date : requise, format valide, pas dans le futur.
  const measuredOn = input.measuredOn.trim();
  if (measuredOn === '') {
    issues.push({ field: 'measured_on', key: 'settings.measurements.form.dateRequired' });
  } else if (parseIsoDateLocal(measuredOn) === null) {
    issues.push({ field: 'measured_on', key: 'settings.measurements.form.dateInvalid' });
  } else if (measuredOn > todayIso()) {
    issues.push({ field: 'measured_on', key: 'settings.measurements.form.dateFuture' });
  }

  if (input.notes.length > NOTES_MAX_LENGTH) {
    issues.push({
      field: 'notes',
      key: 'settings.measurements.form.notesTooLong',
      params: { max: NOTES_MAX_LENGTH },
    });
  }

  // Valeurs : au moins UNE saisie ; chaque saisie doit être numérique
  // (virgule tolérée). Aucune borne — saisie libre (règle produit).
  const entered = Object.entries(input.values).filter(([, raw]) => raw.trim() !== '');
  if (entered.length === 0) {
    issues.push({ field: 'global', key: 'settings.measurements.form.atLeastOne' });
  }
  for (const [key, raw] of entered) {
    if (parseDecimal(raw) === null) {
      issues.push({ field: key, key: 'settings.measurements.form.valueInvalid' });
    }
  }

  return issues;
}

/**
 * Construit le payload `values` (remplacement complet en modification) :
 * seules les saisies non vides et numériques sont transmises. Les clés du
 * brouillon sont des `valueKey` : `code` (tronc) ou `code:côté`.
 */
export function buildValuesPayload(values: ValuesDraft): MeasurementValueInput[] {
  const payload: MeasurementValueInput[] = [];
  for (const [key, raw] of Object.entries(values)) {
    const trimmed = raw.trim();
    if (trimmed === '') continue;
    const parsed = parseDecimal(trimmed);
    if (parsed === null) continue;
    const separator = key.indexOf(':');
    const siteCode = separator === -1 ? key : key.slice(0, separator);
    const side = separator === -1 ? '' : asSide(key.slice(separator + 1));
    payload.push({
      site_code: siteCode as MeasurementValueInput['site_code'],
      ...(side === '' ? {} : { side }),
      value_cm: parsed,
    });
  }
  return payload;
}

/**
 * Choix de côté déduit des valeurs existantes (édition) : les deux côtés
 * renseignés → « les deux » ; un seul → ce côté ; absent du catalogue →
 * « les deux » (défaut de création). Miroir de `deriveSides` du frontend.
 */
export function deriveSides(entry: MeasurementEntry | null | undefined): Record<string, SideChoice> {
  const sides: Record<string, SideChoice> = {};
  for (const value of entry?.values ?? []) {
    const side = asSide(value.side);
    if (side === '') continue;
    const current = sides[value.site_code];
    if (current === undefined) sides[value.site_code] = side;
    else if (current !== side) sides[value.site_code] = 'both';
  }
  return sides;
}

/**
 * Filtre un brouillon `valueKey → valeur` sur les côtés conservés par un
 * changement de sélecteur (les valeurs des côtés retirés sont vidées —
 * miroir de `keepSides` du frontend).
 */
export function keepSides(record: ValuesDraft, choice: SideChoice): ValuesDraft {
  const kept = new Set<string>(sidesForChoice(choice));
  const next: ValuesDraft = {};
  for (const [key, value] of Object.entries(record)) {
    const separator = key.indexOf(':');
    if (separator === -1 || kept.has(key.slice(separator + 1))) next[key] = value;
  }
  return next;
}

/** Brouillon de saisie prérempli depuis une séance existante (édition). */
export function entryToDraft(entry: MeasurementEntry): ValuesDraft {
  const draft: ValuesDraft = {};
  for (const value of entry.values) {
    draft[valueKey(value.site_code, asSide(value.side))] = String(value.value_cm);
  }
  return draft;
}