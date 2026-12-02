// P17 — Logique de la barre système (pure, portée de ui/app.py).
//
// :class:`MenuController` transforme le statut ``/v1/status`` en état d'icône,
// libellé et notifications. Testable sans coque : on lui passe des objets.
// Le polling, le IPC set_tray_state et les notifications natives sont dans
// ``native-tray.ts``.

export type TrayState = "offline" | "ok" | "warning" | "error";

/** États de séance considérés « actifs » (la barre propose alors « Arrêter »). */
export const ACTIVE_SESSION_STATES = new Set(["preparing", "ready", "recording", "stopping"]);

/** États terminaux qui déclenchent la notification « séance terminée ». */
export const TERMINAL_SESSION_STATES = new Set(["done", "cancelled", "failed"]);

/** Statut brut (miroir de /v1/status ; seules les clés relues par la logique comptent). */
export interface TrayStatus {
  connection?: unknown;
  session?: { state?: unknown } | null;
  sensors?: unknown;
  outbox?: { pending_blocks?: unknown } | null;
}

function sessionState(status: TrayStatus): string | null {
  const session = status.session;
  if (!session || typeof session !== "object") return null;
  const state = (session as { state?: unknown }).state;
  return typeof state === "string" ? state : null;
}

/** État d'icône depuis le statut : rouge > orange > vert > gris. */
export function trayStateFor(status: TrayStatus): TrayState {
  const connection = status.connection;
  if (sessionState(status) === "failed" || connection === "reauth_required") {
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
  const state = sessionState(status);
  return state !== null ? `Séance : ${state}` : "En ligne — prêt";
}

export function sessionActive(status: TrayStatus): boolean {
  const state = sessionState(status);
  return state !== null && ACTIVE_SESSION_STATES.has(state);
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
  private prevSessionState: string | null = null;
  private prevConnected: Set<string> | null = null;

  constructor(private readonly notify: (title: string, body: string) => void) {}

  onStatus(status: TrayStatus): void {
    const connection = typeof status.connection === "string" ? status.connection : null;
    const state = sessionState(status);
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

    if (state !== null && TERMINAL_SESSION_STATES.has(state) && this.prevSessionState !== null && !TERMINAL_SESSION_STATES.has(this.prevSessionState)) {
      const titles: Record<string, string> = {
        done: "Séance terminée",
        cancelled: "Séance annulée",
        failed: "Séance en échec",
      };
      this.notify(titles[state] ?? "Séance terminée", "Voir le résumé dans l'interface.");
    }

    this.prevConnection = connection;
    this.prevSessionState = state;
    this.prevConnected = connected;
  }
}
