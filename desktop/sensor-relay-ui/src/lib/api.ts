// Client de l'API locale du daemon (P09/P12). Aucun jeton en clair ici :
// il est lu une fois sur /ui/config à l'amorçage (barrière Host loopback).

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let token = "";

/** Jeton local (amorcé via /ui/config) — utilisé par les WS navigateur. */
export function getToken(): string {
  return token;
}

/** Amorçage : récupère le jeton local auprès du daemon (pas de Bearer requis). */
export async function bootstrap(base: string): Promise<string> {
  const resp = await fetch(`${base}/ui/config`);
  if (!resp.ok) throw new ApiError(resp.status, "Amorçage /ui/config impossible");
  const body = (await resp.json()) as { token: string };
  token = body.token;
  return token;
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

// -- types (miroirs des réponses du daemon) -----------------------------------

export interface Status {
  connection: string;
  clock_skew_ms: number | null;
  server: { base_url: string };
  auth: { logged_in: boolean; reauth_required: boolean };
  update: { state: "unknown" | "available" | "required"; upgrade_url: string | null };
  sensors: SensorInfo[];
  session: {
    local_id: string;
    backend_session_id: string | null;
    state: string;
    session_type: string | null;
    athlete_id: string | null;
  } | null;
  quality: {
    frames_received: number;
    samples_received: number;
    samples_emitted: number;
    dropped_samples: Record<string, number>;
    measured_frequency_hz: number | null;
  } | null;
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
}

export interface LiveFrame {
  device_counter: number;
  values: Record<string, number[]>;
}

// -- appels --------------------------------------------------------------------

const get = <T>(base: string, path: string) => req<T>(base, path);
const post = <T>(base: string, path: string, init?: RequestInit) =>
  req<T>(base, path, { method: "POST", ...init });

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
  athletes: () => get<{ athletes: Athlete[] }>(base, "/v1/athletes"),
  setups: () => get<{ setups: { id: string; name: string }[] }>(base, "/v1/setups"),
  sessionPrepare: (body: SessionBody) => post<unknown>(base, "/v1/session/prepare", j(body)),
  sessionPreflight: () => post<{ checks: PreflightCheck[] }>(base, "/v1/session/preflight"),
  sessionStart: (body: SessionBody) => post<unknown>(base, "/v1/session/start", j(body)),
  sessionStop: () => post<SessionOutcome>(base, "/v1/session/stop"),
  sessionResume: () => post<SessionOutcome>(base, "/v1/session/resume"),
  sessionForceFinish: () => post<SessionOutcome>(base, "/v1/session/force-finish"),
  sessionCancel: () => post<SessionOutcome>(base, "/v1/session/cancel"),
  addMarker: (kind: string, text?: string) => post<unknown>(base, "/v1/markers", j({ kind, text })),
  markerKinds: () => get<{ kinds: string[] }>(base, "/v1/markers/kinds"),
  outbox: () => get<Record<string, unknown>>(base, "/v1/outbox"),
  settingsGet: () => get<Settings>(base, "/v1/settings"),
  settingsPut: (body: Partial<Settings>) =>
    req<{ settings: Settings; restart_required_for: string[] }>(
      base,
      "/v1/settings",
      { method: "PUT", body: JSON.stringify(body) },
    ),
  /** URL WebSocket du flux live (décimation côté serveur ; jeton en query, WS navigateur). */
  liveUrl: (decimation = 20) =>
    `${wsBase(base)}${"/v1/live"}?decimation=${decimation}&token=${encodeURIComponent(token)}`,
  /** URL WebSocket du flux d'événements. */
  eventsWsUrl: () => `${wsBase(base)}/v1/events/ws?token=${encodeURIComponent(token)}`,
});

interface SessionBody {
  athlete_id: string;
  /** Absent/vide : le placement est repris automatiquement (dernier placement du sportif). */
  setup_id?: string | null;
  calibration_type?: string;
  sensor?: string;
}

export interface PreflightCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

/** Athlète tel que renvoyé par l'API locale (pas de champ ``name``). */
export interface Athlete {
  id: string;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}

/** Libellé d'affichage d'un athlète : prénom + nom, sinon email, sinon id. */
export function athleteLabel(a: Athlete): string {
  const full = [a.first_name, a.last_name].filter(Boolean).join(" ");
  return full || a.email || a.id;
}

/** Issue d'une séance (arrêt / annulation / reprise complétion / fin forcée). */
export interface SessionOutcome {
  state: string;
  completed?: boolean;
  offline?: boolean;
  deadline_reached?: boolean;
  unsent_blocks?: number;
}

function j(body: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(body) };
}

function wsBase(base: string): string {
  const url = new URL(base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString().replace(/\/$/, "");
}
