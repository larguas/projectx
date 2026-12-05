// Client de l'API locale du daemon (P09/P12/P17).
//
// Contrairement à la SPA web (sensor-relay-ui), la base de l'API n'est pas
// déduite de ``window.location.origin`` : elle est injectée par IPC
// (``get_sidecar_config``, cf. main.tsx) — la coque Tauri n'expose jamais
// l'URL loopback au webview, elle lui injecte ``{ base_url, token }``.
// Les requêtes passent par ``@tauri-apps/plugin-http`` (l'origine n'est pas un
// navigateur : c'est le webview de la coque).

import { fetch } from "@tauri-apps/plugin-http";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let baseUrl = "";
let token = "";

/** Base de l'API Injectée par IPC (get_sidecar_config). */
export function getBase(): string {
  if (!baseUrl) throw new ApiError(0, "API non amorcée (bootstrap manquant)");
  return baseUrl;
}

/** Jeton local — utilisé par les WS (en query). */
export function getToken(): string {
  return token;
}

/** Amorçage : reçoit la configuration injectée par la coque (IPC get_sidecar_config). */
export async function bootstrap(cfg: { base_url: string; token: string }): Promise<void> {
  const raw = (cfg?.base_url ?? "").trim().replace(/\/+$/, "");
  const t = (cfg?.token ?? "").trim();
  if (!raw || !t) throw new ApiError(0, "Configuration sidecar invalide (base_url / token manquants)");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiError(0, "Configuration sidecar invalide (base_url)");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError(0, "Configuration sidecar invalide (base_url)");
  }
  baseUrl = raw;
  token = t;
}

/** Réinitialise la configuration (tests). */
export function resetBootstrap(): void {
  baseUrl = "";
  token = "";
}

async function req<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!resp.ok) {
    let detail = resp.statusText;
    try {
      const body = (await resp.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      /* pas de corps JSON */
    }
    throw new ApiError(resp.status, detail);
  }
  return (await resp.json()) as T;
}

// -- types (miroirs des réponses du daemon) ────────────────-------------------

export interface AcquisitionQuality {
  frames_received: number;
  samples_received: number;
  samples_emitted: number;
  dropped_samples: Record<string, number>;
  measured_frequency_hz: number | null;
}

/** Acquisition en cours (pilotée par le backend). */
export interface Acquisition {
  state: string;
  session_id: string;
  device_id: string;
  quality: AcquisitionQuality | null;
}

export interface OutboxStats {
  pending_blocks: number;
  inflight_blocks: number;
  size_bytes: number;
}

export interface Status {
  connection: string;
  clock_skew_ms: number | null;
  server: { base_url: string };
  auth: { logged_in: boolean; reauth_required: boolean };
  update: { state: "unknown" | "available" | "required"; upgrade_url: string | null };
  sensors: SensorInfo[];
  acquisition: Acquisition | null;
  outbox: OutboxStats;
  metrics: Record<string, number>;
}

export interface SensorInfo {
  identifier: string;
  name?: string;
  kind?: string;
  connected: boolean;
  /** P08 — Device enregistré côté backend (par série) ? */
  backend_synced?: boolean;
  /** P08 — identifiant du Device côté backend (si enregistré). */
  device_id?: string | null;
  /** P08 — raison du dernier échec d'enregistrement (si synchro impossible). */
  backend_sync_error?: string | null;
  /** P08 — modèle temporaire (capteur de test) : aucun Device enregistré. */
  temporary_sensor?: boolean;
  [key: string]: unknown;
}

/** Réponse de POST /v1/sensors/{id}/connect : le relay enregistre le capteur côté backend. */
export interface ConnectResult extends SensorInfo {
  device_id: string | null;
  device_registered: boolean;
  registration_error: string | null;
  /** P08 — même état que sensors_list (pour l'écran appeant). */
  backend_synced?: boolean;
  backend_sync_error?: string | null;
  /** P08 — modèle temporaire (capteur de test) : aucun Device enregistré. */
  temporary_sensor?: boolean;
}

export interface LoginState {
  phase: "idle" | "awaiting_approval" | "completed" | "cancelled" | "failed";
  user_code: string | null;
  verification_uri: string | null;
  error: string | null;
}

export interface Settings {
  api_base_url: string;
  web_base_url: string | null;
  block_duration_ms: number;
  spool_max_mb: number;
  autostart_enabled: boolean;
  agent_heartbeat_ms: number;
}

export interface LiveFrame {
  device_counter: number;
  values: Record<string, number[]>;
}

// -- appels ────────────────────────────────────────────────--------------------

const get = <T>(base: string, path: string) => req<T>(base, path);
const post = <T>(base: string, path: string, init?: RequestInit) =>
  req<T>(base, path, { method: "POST", ...init });

function wsBase(base: string): string {
  const url = new URL(base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString().replace(/\/$/, "");
}

export const api = (base: string) => ({
  status: () => get<Status>(base, "/v1/status"),
  loginStart: () => post<LoginState>(base, "/v1/auth/login"),
  loginStatus: () => get<LoginState>(base, "/v1/auth/login"),
  loginCancel: () => post<LoginState>(base, "/v1/auth/login/cancel"),
  logout: () => post<{ logged_in: boolean }>(base, "/v1/auth/logout"),
  whoami: () => get<{ logged_in: boolean; profile: unknown }>(base, "/v1/auth/whoami"),
  scanSensors: () => post<{ sensors: SensorInfo[] }>(base, "/v1/sensors/scan"),
  sensors: () => get<{ sensors: SensorInfo[] }>(base, "/v1/sensors"),
  connectSensor: (id: string) => post<ConnectResult>(base, `/v1/sensors/${id}/connect`),
  disconnectSensor: (id: string) => post<{ identifier: string; connected: boolean }>(
    base,
    `/v1/sensors/${id}/disconnect`,
  ),
  settingsGet: () => get<Settings>(base, "/v1/settings"),
  settingsPut: (body: Partial<Settings>) =>
    req<{ settings: Settings; restart_required_for: string[] }>(base, "/v1/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  /** URL WebSocket du flux live (décimation côté serveur ; jeton en query). */
  liveUrl: (decimation = 20) =>
    `${wsBase(base)}/v1/live?decimation=${decimation}&token=${encodeURIComponent(token)}`,
  /** URL WebSocket du flux d'événements. */
  eventsWsUrl: () => `${wsBase(base)}/v1/events/ws?token=${encodeURIComponent(token)}`,
  diagnosticsExport: () => get<Record<string, unknown>>(base, "/v1/diagnostics/export"),
});
