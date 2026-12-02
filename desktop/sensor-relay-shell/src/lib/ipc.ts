// Commandes IPC coque ↔ SPA (P17). Le webview n'ouvre jamais d'URL loopback :
// la base de l'API et le jeton lui sont injectés par IPC (get_sidecar_config).

import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

export interface SidecarConfig {
  base_url: string;
  token: string;
}

/** Lit daemon.json + control-token dans la coque (bloqué tant que le sidecar est absent). */
export async function get_sidecar_config(): Promise<SidecarConfig> {
  const cfg = await invoke<SidecarConfig>("get_sidecar_config");
  if (!cfg || typeof cfg.base_url !== "string" || typeof cfg.token !== "string") {
    throw new Error("Configuration sidecar invalide");
  }
  return cfg;
}

/** Met à jour l'icône/libellé/bouton du menu système (P17). */
export async function set_tray_state(state: string, label: string, sessionActive: boolean): Promise<void> {
  await invoke("set_tray_state", { state, label, sessionActive });
}

/** Affiche et focce la fenêtre principale. */
export async function show_window(): Promise<void> {
  await invoke("show_window");
}

/** Arrête le sidecar proprement et sort. */
export async function quit_app(): Promise<void> {
  await invoke("quit_app");
}

/**
 * Ouvre une URL externe via le plugin opener — jamais une URL loopback :
 * la fenêtre native EST l'interface (l'app web est le seul cas légitime,
 * cf. P18 : flux device code → approbation dans l'app web).
 */
export async function open_external(url: string): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed) return;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host === "0.0.0.0") return;
  await openUrl(trimmed);
}
