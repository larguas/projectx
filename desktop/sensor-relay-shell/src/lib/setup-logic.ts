// Logique pure du wizard P18 (premier lancement dans la fenêtre native).
//
// Aucune donnée de daemon ici : l'entrée (config IPC, URL du backend, état de
// connexion) est fournie par l'appelant. La progression du wizard est stockée
// dans localStorage (clé dédiée) et re-lue à la ré-entrée, étape par étape.

export type SetupStep = "welcome" | "backend" | "login" | "done";

// Le capteur n'est PAS configuré ici : il n'est scanné qu'après le lancement,
// dans l'espace Capteurs (établissage volontaire du couplage).
export const SETUP_STEPS: readonly SetupStep[] = ["welcome", "backend", "login", "done"];

export const PROGRESS_KEY = "emg-agent.setup.progress";

export function isSetupStep(value: unknown): value is SetupStep {
  return typeof value === "string" && (SETUP_STEPS as readonly string[]).includes(value);
}

/** Étape suivante ; `null` si l'étape est la dernière (done). */
export function stepAfter(step: SetupStep): SetupStep | null {
  const idx = SETUP_STEPS.indexOf(step);
  if (idx < 0 || idx >= SETUP_STEPS.length - 1) return null;
  return SETUP_STEPS[idx + 1];
}

/** Progression enregistrée ; `null` si absente ou incohérente. */
export function readSetupProgress(storage: Storage): SetupStep | null {
  try {
    const raw = storage.getItem(PROGRESS_KEY);
    return isSetupStep(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** Enregistre l'étape en cours. */
export function writeSetupProgress(storage: Storage, step: SetupStep): void {
  try {
    storage.setItem(PROGRESS_KEY, step);
  } catch {
    /* stockage indisponible : la progression est perdue, pas bloquant */
  }
}

/** Efface la progression au terme du wizard (la fin se ré-lit au prochain démarrage). */
export function clearSetupProgress(storage: Storage): void {
  try {
    storage.removeItem(PROGRESS_KEY);
  } catch {
    /* stockage indisponible : ignoré */
  }
}

/** Détection du premier lancement (P18) :
 *
 * - URL backend absente ou mal formatée → premier lancement (config manquante) ;
 * - URL backend = défaut P09 (http(s)://localhost:8000 ou 127.0.0.1:8000) →
 *   config non personnalisée → premier lancement ;
 * - utilisateur non loggé → premier lancement (le wizard prépare le compte).
 *
 * L'état du daemon décide — jamais une écriture directe.
 */
export function isFirstRun(input: { apiBaseUrl: string; loggedIn: boolean }): boolean {
  const url = input.apiBaseUrl.trim().replace(/\/+$/, "");
  if (url.length === 0) return true;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true; // URL invalide — config inexploitable
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
  const host = parsed.hostname.toLowerCase();
  const isDefault =
    (host === "localhost" || host === "127.0.0.1" || host === "::1") &&
    parsed.port === "8000";
  if (isDefault) return true; // défaut P09 non personnalisé — qu'il soit loggé ou non
  return !input.loggedIn;
}

/**
 * Raison pour laquelle le wizard est indisponible ; `null` si possible.
 *
 * Seul motif : localStorage inaccessible (la progression ne peut pas être
 * persistée — le wizard afficherait alors un écran de repli au lieu d'un
 * wizard qu'on ne peut pas relire). Les trois états « first-run » sont déjà
 * couverts par isFirstRun ; l'état du daemon décide dans tous les autres cas.
 */
export function setupUnavailableReason(storage: Storage): string | null {
  try {
    if (typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
      return "storage-unavailable";
    }
    // Sonde : un getItem au hasard lève si le stockage est verrouillé.
    void storage.getItem(PROGRESS_KEY);
    return null;
  } catch {
    return "storage-unavailable";
  }
}
