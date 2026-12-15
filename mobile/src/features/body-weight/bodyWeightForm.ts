/**
 * F22 (mobile) — logique pure des formulaires de suivi pondéral.
 *
 * Miroir des règles du backend (feature 15) : masse bornée 20–400 kg, pas de
 * date future, notes ≤ 500 caractères ; pour le plan, la fréquence
 * « personnalisée » exige un intervalle de 1 à 180 jours. La validation
 * renvoie des clés i18n + paramètres (aucun texte dans la logique) :
 * l'écran traduit via `t(issue.key, issue.params)`.
 */

/** Bornes du backend (`WEIGHT_MIN_KG` / `WEIGHT_MAX_KG`). */
export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 400;
/** Longueur maximale des notes (backend : `maxLength` 500). */
export const NOTES_MAX_LENGTH = 500;
/** Bornes de l'intervalle personnalisé (backend : 1–180 jours). */
export const INTERVAL_MIN_DAYS = 1;
export const INTERVAL_MAX_DAYS = 180;

/** Fréquences de pesée (miroir du backend `WeightFrequencyEnum`). */
export const FREQUENCIES = ['daily', 'weekly', 'biweekly', 'monthly', 'custom'] as const;
export type WeightFrequency = (typeof FREQUENCIES)[number];

/** Problème de formulaire : champ + clé i18n (sous `settings.bodyWeight`) + paramètres. */
export interface FormIssue {
  field: 'measured_on' | 'weight_kg' | 'notes' | 'target_weight_kg' | 'custom_interval_days';
  key: string;
  params?: Record<string, number>;
}

/** Date du jour au format ISO (YYYY-MM-DD), fuseau local. */
export function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Parse une date ISO (YYYY-MM-DD) en `Date` du fuseau LOCAL.
 *
 * `new Date('AAAA-MM-JJ')` est parsé en UTC : à un offset négatif, le jour
 * affiché glisse de une unité. On parse donc les composants manuellement —
 * même approche que le champ « date de naissance » du profil.
 */
export function parseIsoDateLocal(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day);
  // Cohérence calendaire : 2026-02-30 rollover en mars → refusé.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/** Parse une saisie décimale (virgule ou point) → nombre, ou null si invalide. */
export function parseDecimal(input: string): number | null {
  const trimmed = input.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Validation du formulaire de pesée (création ou modification). */
export function validateWeightForm(input: {
  measuredOn: string;
  weight: string;
  notes: string;
}): FormIssue[] {
  const issues: FormIssue[] = [];

  // Date : requise, format valide, pas dans le futur (une pesée par jour —
  // le doublon est aussi rejeté par le backend avec 409 `entry_exists`).
  const measuredOn = input.measuredOn.trim();
  if (measuredOn === '') {
    issues.push({ field: 'measured_on', key: 'settings.bodyWeight.form.dateRequired' });
  } else if (parseIsoDateLocal(measuredOn) === null) {
    issues.push({ field: 'measured_on', key: 'settings.bodyWeight.form.dateInvalid' });
  } else if (measuredOn > todayIso()) {
    issues.push({ field: 'measured_on', key: 'settings.bodyWeight.form.dateFuture' });
  }

  const weight = parseDecimal(input.weight);
  if (weight === null) {
    issues.push({ field: 'weight_kg', key: 'settings.bodyWeight.form.weightRequired' });
  } else if (weight < WEIGHT_MIN_KG) {
    issues.push({
      field: 'weight_kg',
      key: 'settings.bodyWeight.form.weightTooLow',
      params: { min: WEIGHT_MIN_KG },
    });
  } else if (weight > WEIGHT_MAX_KG) {
    issues.push({
      field: 'weight_kg',
      key: 'settings.bodyWeight.form.weightTooHigh',
      params: { max: WEIGHT_MAX_KG },
    });
  }

  if (input.notes.length > NOTES_MAX_LENGTH) {
    issues.push({
      field: 'notes',
      key: 'settings.bodyWeight.form.notesTooLong',
      params: { max: NOTES_MAX_LENGTH },
    });
  }

  return issues;
}

/** Validation du formulaire du plan de suivi (règle croisée custom ↔ intervalle). */
export function validatePlanForm(input: {
  target: string;
  frequency: WeightFrequency;
  intervalDays: string;
}): FormIssue[] {
  const issues: FormIssue[] = [];

  // Objectif : optionnel — chaîne vide = suivre sans objectif.
  const target = input.target.trim();
  if (target !== '') {
    const parsed = parseDecimal(target);
    if (parsed === null) {
      issues.push({
        field: 'target_weight_kg',
        key: 'settings.bodyWeight.plan.errors.targetInvalid',
      });
    } else if (parsed < WEIGHT_MIN_KG) {
      issues.push({
        field: 'target_weight_kg',
        key: 'settings.bodyWeight.plan.errors.targetTooLow',
        params: { min: WEIGHT_MIN_KG },
      });
    } else if (parsed > WEIGHT_MAX_KG) {
      issues.push({
        field: 'target_weight_kg',
        key: 'settings.bodyWeight.plan.errors.targetTooHigh',
        params: { max: WEIGHT_MAX_KG },
      });
    }
  }

  // Règle croisée du backend : l'intervalle est REQUIS pour « personnalisée »
  // (borné 1–180 jours) ; les fréquences prédéfinies l'ignorent.
  if (input.frequency === 'custom') {
    const raw = input.intervalDays.trim();
    if (raw === '') {
      issues.push({
        field: 'custom_interval_days',
        key: 'settings.bodyWeight.plan.errors.intervalRequired',
      });
    } else {
      const parsed = parseDecimal(raw);
      if (parsed === null || !Number.isInteger(parsed)) {
        issues.push({
          field: 'custom_interval_days',
          key: 'settings.bodyWeight.plan.errors.intervalInt',
        });
      } else if (parsed < INTERVAL_MIN_DAYS) {
        issues.push({
          field: 'custom_interval_days',
          key: 'settings.bodyWeight.plan.errors.intervalTooLow',
          params: { min: INTERVAL_MIN_DAYS },
        });
      } else if (parsed > INTERVAL_MAX_DAYS) {
        issues.push({
          field: 'custom_interval_days',
          key: 'settings.bodyWeight.plan.errors.intervalTooHigh',
          params: { max: INTERVAL_MAX_DAYS },
        });
      }
    }
  }

  return issues;
}