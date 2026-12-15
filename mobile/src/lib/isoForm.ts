/**
 * Aides pures de dates ISO et de nombres décimaux pour les formulaires
 * (partagées entre les écrans de suivi — pondéral, mensurations).
 *
 * `new Date('AAAA-MM-JJ')` est parsé en UTC : à un offset négatif, le jour
 * affiché glisse de une unité. Le parsing ici est donc manuel (composants
 * local) — même approche que le champ « date de naissance » du profil.
 */

/** Date du jour au format ISO (YYYY-MM-DD), fuseau local. */
export function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Parse une date ISO (YYYY-MM-DD) en `Date` du fuseau LOCAL, ou `null` si le
 * format (ou la cohérence calendaire) est invalide.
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