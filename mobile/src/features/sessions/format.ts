/**
 * Formatage des séances — portage mobile de
 * `frontend/src/features/sessions/format.ts` (fonctions utiles au mobile).
 */

/**
 * Décalage en millisecondes → `mm:ss` (ou `h:mm:ss`) ; format fixe, sans i18n.
 * Non fini ou négatif → « — ».
 */
export function formatOffsetMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const core = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return hours > 0 ? `${hours}:${core}` : core;
}

/** Date/heure locale (« 17 nov. 2026, 07:55 »). */
export function formatDateTime(value: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(value),
    );
  } catch {
    return value;
  }
}