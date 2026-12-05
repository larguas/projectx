// P17 — Logique de la barre système (pure, portée de ui/app.py).
//
// :class:`MenuController` transforme le statut ``/v1/status`` en état d'icône,
// libellé et notifications. Testable sans coque : on lui passe des objets.
// Le polling, le IPC set_tray_state et les notifications natives sont dans
// ``native-tray.ts``.

export type TrayState = "offline" | "ok" | "warning" | "error";

/** États d'acquisition considérés « actifs ». */
export const ACTIVE_ACQUISITION_STATES = new Set(["recording", "paused", "stopping"]);

/** Statut brut (miroir de /v1/status ; seules les clés relues par la logique comptent). */
export interface TrayStatus {
  connection?: unknown;
  acquisition?: { state?: unknown } | null;
  sensors?: unknown;
  outbox?: { pending_blocks?: unknown } | null;
}

function acquisitionState(status: TrayStatus): string | null {
  const acquisition = status.acquisition;
  if (!acquisition || typeof acquisition !== "object") return null;
  const state = (acquisition as { state?: unknown }).state;
  return typeof state === "string" ? state : null;
}

/** État d'icône depuis le statut : rouge > orange > vert > gris. */
export function trayStateFor(status: TrayStatus): TrayState {
  const connection = status.connection;
  if (connection === "reauth_required") {
    return "error";
  }
  if (connection !== "online") {
    return "offline";
  }
  const outbox = status.outbox;
  const pending = outbox && typeof outbox === "object" ? (outbox as { pending_blocks?: unknown }).pending_blocks : null;
  if (typeof pending === "number" && pending > 100) {
    return "warning"; // envoi bloqué / file d'envoi qui grossit
  }
  return "ok";
}

/** Libellé de la ligne d'état du menu. */
export function labelFor(status: TrayStatus): string {
  const connection = status.connection;
  if (connection === "reauth_required") {
    return "Réauthentification requise";
  }
  if (connection !== "online") {
    return "Hors ligne";
  }
  const state = acquisitionState(status);
  return state !== null ? `Acquisition : ${state}` : "En ligne — prêt";
}

export function acquisitionActive(status: TrayStatus): boolean {
  const state = acquisitionState(status);
  return state !== null && ACTIVE_ACQUISITION_STATES.has(state);
}

function connectedIdentifiers(status: TrayStatus): Set<string> {
  const sensors = status.sensors;
  if (!Array.isArray(sensors)) return new Set();
  const out = new Set<string>();
  for (const s of sensors) {
    if (s && typeof s === "object") {
      const id = (s as { identifier?: unknown }).identifier;
      const connected = (s as { connected?: unknown }).connected;
      if (connected === true && typeof id === "string") out.add(id);
    }
  }
  return out;
}

/** Détecte les transitions de statut et émet les notifications (P12).
 *
 * Une notification par transition (pas de spam à chaque rafraîchissement).
 */
export class MenuController {
  private prevConnection: string | null = null;
  private prevAcquisitionState: string | null = null;
  private prevConnected: Set<string> | null = null;

  constructor(private readonly notify: (title: string, body: string) => void) {}

  onStatus(status: TrayStatus): void {
    const connection = typeof status.connection === "string" ? status.connection : null;
    const state = acquisitionState(status);
    const connected = connectedIdentifiers(status);

    if (this.prevConnection === "online" && (connection === "offline" || connection === "reauth_required")) {
      this.notify("EMG Agent", "Envoi bloqué : connexion au serveur perdue.");
    }

    if (this.prevConnected !== null) {
      const lost = [...this.prevConnected].filter((id) => !connected.has(id)).sort();
      if (lost.length > 0) {
        this.notify("EMG Agent", `Capteur perdu : ${lost.join(", ")}.`);
      }
    }

    // Fin de l'acquisition : transition recording/paused/stopping → null.
    if (
      state === null &&
      this.prevAcquisitionState !== null &&
      ACTIVE_ACQUISITION_STATES.has(this.prevAcquisitionState)
    ) {
      this.notify("Acquisition terminée", "Voir le résumé dans l'interface.");
    }

    this.prevConnection = connection;
    this.prevAcquisitionState = state;
    this.prevConnected = connected;
  }
}
