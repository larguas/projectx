// P17 — Auto-mise à jour de l'application (Tauri updater).
//
// checkAppUpdate() vérifie la manifeste de release de cette app (endpoint +
// pubkey configurés au build dans tauri.conf.json). Si une mise à jour est
// disponible, install() télécharge le bundle, l'installe et redémarre la
// fenêtre.
//
// Tolérance totale : toute erreur (réseau, pubkey non configurée, pas de
// release) est capturée et retourne null — l'interface ne montre alors rien.

export interface AppUpdate {
  /** Version courante de l'application (depuis la manifeste). */
  currentVersion: string;
  /** Version de la mise à jour disponible. */
  version: string;
  /** Télécharge, installe et redémarre la fenêtre. */
  install: () => Promise<void>;
  /** Ferme la ressource Rust (rien à faire après un install). */
  close: () => void;
}

/**
 * Vérifie s'il existe une mise à jour disponible pour cette application.
 * Retourne null si aucune mise à jour n'est disponible ou si la vérification
 * échoue (coque non connectée, endpoint injoignable, pubkey absente).
 */
export async function checkAppUpdate(): Promise<AppUpdate | null> {
  try {
    // Import dynamique : hors coque (tests, dev) ces packages n'existent pas.
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return null;
    return {
      currentVersion: update.currentVersion,
      version: update.version,
      install: async () => {
        await update.downloadAndInstall();
        const { relaunch } = await import("@tauri-apps/plugin-process");
        await relaunch();
      },
      close: () => {
        try {
          void update.close();
        } catch {
          // Ressource déjà fermée (install lancé) — sans effet.
        }
      },
    };
  } catch {
    return null;
  }
}
