// P17 — Barre système native : polling /v1/status (~1 s) + IPC set_tray_state
// + notifications natives. La logique est pure dans tray-logic.ts ; ce module
// ne fait que câbler le webview à la coque Rust.

import { listen } from "@tauri-apps/api/event";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { api, getBase } from "./api";
import { set_tray_state, show_window } from "./ipc";
import { navigateTo } from "./nav";
import { MenuController, sessionActive, trayStateFor, labelFor, type TrayStatus } from "./tray-logic";

const POLL_INTERVAL_MS = 1000;

export class NativeTray {
  private timer: ReturnType<typeof setInterval> | null = null;
  private controller: MenuController;
  private unlisten: (() => void)[] = [];
  private notifyPermission = false;

  constructor() {
    this.controller = new MenuController((title, body) => void this.notify(title, body));
  }

  /** Lance le polling et l'écoute des événements de la barre. */
  async start(): Promise<void> {
    await this.notifyPermissionIfNeeded();
    try {
      this.unlisten.push(
        await listen("tray:open-window", () => {
          void show_window().catch(() => undefined);
        }),
        await listen("tray:toggle-session", (event) => {
          const active = Boolean((event.payload as { active?: unknown } | undefined)?.active);
          void this.toggleSession(active);
        }),
      );
    } catch {
      // IPC indisponible (tests sans coque) — le polling continue quand même.
    }
    this.timer = setInterval(() => void this.poll(), POLL_INTERVAL_MS);
    void this.poll();
  }

  async stop(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const off of this.unlisten) off();
    this.unlisten = [];
  }

  private async notifyPermissionIfNeeded(): Promise<boolean> {
    if (this.notifyPermission) return true;
    try {
      if (await isPermissionGranted()) {
        this.notifyPermission = true;
        return true;
      }
      const perm = await requestPermission();
      this.notifyPermission = perm === "granted";
      return this.notifyPermission;
    } catch {
      this.notifyPermission = false;
      return false;
    }
  }

  private async notify(title: string, body: string): Promise<void> {
    if (!(await this.notifyPermissionIfNeeded())) return;
    try {
      sendNotification({ title, body });
    } catch {
      /* notification non affichée : jamais bloquant */
    }
  }

  private async poll(): Promise<void> {
    let status: TrayStatus;
    try {
      status = (await api(getBase()).status()) as TrayStatus;
    } catch {
      // Daemon indisponible : pas de copie d'état à maintenir — le tray
      // montre « hors ligne » et le daemon remonte au prochain poll.
      status = { connection: "offline" };
    }
    // Met à jour l'icône/libellé dans la coque.
    try {
      await set_tray_state(trayStateFor(status), labelFor(status), sessionActive(status));
    } catch {
      /* la coque peut être indisponible (tests) — le reste continue */
    }
    this.controller.onStatus(status);
  }

  /** Bascule de séance depuis la barre système : actif → stop ; inactif → assistant. */
  private async toggleSession(active: boolean): Promise<void> {
    if (active) {
      try {
        await api(getBase()).sessionStop();
      } catch {
        /* le prochain poll resynchronise l'état */
      }
      return;
    }
    navigateTo("/new-session");
  }
}
