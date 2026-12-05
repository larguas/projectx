// P17 — miroir du portage P12 (mêmes cas que tests/test_menu_controller_p12.py).

import { describe, expect, it } from "vitest";
import {
  MenuController,
  labelFor,
  acquisitionActive,
  trayStateFor,
  type TrayStatus,
} from "./tray-logic";

function status(over: TrayStatus = {}): TrayStatus {
  return {
    connection: "online",
    sensors: [{ identifier: "sens-1", connected: true }],
    acquisition: null,
    outbox: { pending_blocks: 0 },
    ...over,
  };
}

describe("trayStateFor", () => {
  it("OK par défaut", () => {
    expect(trayStateFor(status())).toBe("ok");
  });

  it("OFFLINE si connexion perdue", () => {
    expect(trayStateFor(status({ connection: "offline" }))).toBe("offline");
  });

  it("ERROR si réauthentification requise", () => {
    expect(trayStateFor(status({ connection: "reauth_required" }))).toBe("error");
  });

  it("WARNING si la file d'envoi grossit (> 100)", () => {
    expect(trayStateFor(status({ outbox: { pending_blocks: 101 } }))).toBe("warning");
    expect(trayStateFor(status({ outbox: { pending_blocks: 100 } }))).toBe("ok");
  });
});

describe("labelFor / acquisitionActive", () => {
  it("libellés", () => {
    expect(labelFor(status())).toBe("En ligne — prêt");
    expect(labelFor(status({ connection: "offline" }))).toBe("Hors ligne");
    expect(labelFor(status({ acquisition: { state: "recording" } }))).toBe("Acquisition : recording");
    expect(labelFor(status({ connection: "reauth_required" }))).toBe("Réauthentification requise");
  });

  it("acquisitionActive", () => {
    expect(acquisitionActive(status({ acquisition: { state: "recording" } }))).toBe(true);
    expect(acquisitionActive(status({ acquisition: { state: "paused" } }))).toBe(true);
    expect(acquisitionActive(status({ acquisition: { state: "stopping" } }))).toBe(true);
    expect(acquisitionActive(status({ acquisition: { state: "idle" } }))).toBe(false);
    expect(acquisitionActive(status())).toBe(false);
  });
});

describe("MenuController (transitions, une notification par transition)", () => {
  function controller(): { ctrl: MenuController; calls: [string, string][] } {
    const calls: [string, string][] = [];
    const ctrl = new MenuController((title, body) => calls.push([title, body]));
    return { ctrl, calls };
  }

  it("aucune notification au premier statut", () => {
    const { ctrl, calls } = controller();
    ctrl.onStatus(status());
    expect(calls).toEqual([]);
  });

  it("capteur perdu → une seule notification", () => {
    const { ctrl, calls } = controller();
    ctrl.onStatus(status());
    ctrl.onStatus(status({ sensors: [{ identifier: "sens-1", connected: false }] }));
    ctrl.onStatus(status({ sensors: [{ identifier: "sens-1", connected: false }] }));
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toContain("Capteur perdu");
  });

  it("envoi bloqué (online → offline) puis retour : une seule notification", () => {
    const { ctrl, calls } = controller();
    ctrl.onStatus(status());
    ctrl.onStatus(status({ connection: "offline" }));
    expect(calls.some(([, body]) => body.includes("Envoi bloqué"))).toBe(true);
    const n = calls.length;
    ctrl.onStatus(status());
    expect(calls).toHaveLength(n);
  });

  it("acquisition terminée (recording → idle)", () => {
    const { ctrl, calls } = controller();
    ctrl.onStatus(status());
    ctrl.onStatus(status({ acquisition: { state: "recording" } }));
    ctrl.onStatus(status());
    expect(calls[calls.length - 1][0]).toBe("Acquisition terminée");
  });
});
