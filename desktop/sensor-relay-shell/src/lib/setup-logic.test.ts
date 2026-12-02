// P18 — Logique pure du wizard (étapes, premier lancement, progression).

import { describe, expect, it } from "vitest";
import {
  PROGRESS_KEY,
  SETUP_STEPS,
  clearSetupProgress,
  isFirstRun,
  isSetupStep,
  readSetupProgress,
  setupUnavailableReason,
  stepAfter,
  writeSetupProgress,
} from "./setup-logic";

class MemStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

describe("étapes du wizard", () => {
  it("contient welcome → done dans l'ordre", () => {
    expect(SETUP_STEPS).toEqual(["welcome", "backend", "login", "sensor", "done"]);
  });

  it("stepAfter suit l'ordre", () => {
    expect(stepAfter("welcome")).toBe("backend");
    expect(stepAfter("backend")).toBe("login");
    expect(stepAfter("login")).toBe("sensor");
    expect(stepAfter("sensor")).toBe("done");
  });

  it("stepAfter(done) est null", () => {
    expect(stepAfter("done")).toBeNull();
  });

  it("isSetupStep n'accepte que les étapes connues", () => {
    expect(isSetupStep("welcome")).toBe(true);
    expect(isSetupStep("done")).toBe(true);
    expect(isSetupStep("configuration")).toBe(false);
    expect(isSetupStep(42)).toBe(false);
  });
});

describe("isFirstRun", () => {
  it("URL absente → premier lancement", () => {
    expect(isFirstRun({ apiBaseUrl: "", loggedIn: true })).toBe(true);
    expect(isFirstRun({ apiBaseUrl: "  ", loggedIn: true })).toBe(true);
  });

  it("URL invalide → premier lancement", () => {
    expect(isFirstRun({ apiBaseUrl: "pas une url", loggedIn: true })).toBe(true);
    expect(isFirstRun({ apiBaseUrl: "ftp://localhost", loggedIn: true })).toBe(true);
  });

  it("URL défaut (localhost:8000) non personnalisée → premier lancement", () => {
    expect(isFirstRun({ apiBaseUrl: "http://localhost:8000", loggedIn: true })).toBe(true);
    expect(isFirstRun({ apiBaseUrl: "http://localhost:8000/", loggedIn: true })).toBe(true);
    expect(isFirstRun({ apiBaseUrl: "http://127.0.0.1:8000", loggedIn: true })).toBe(true);
  });

  it("utilisateur non loggé → premier lancement", () => {
    expect(isFirstRun({ apiBaseUrl: "https://api.example.com/api/v1", loggedIn: false })).toBe(true);
  });

  it("utilisateur loggé + backend personnalisé → pas de premier lancement", () => {
    expect(isFirstRun({ apiBaseUrl: "https://api.example.com/api/v1", loggedIn: true })).toBe(false);
  });
});

describe("progression localStorage", () => {
  it("write/read round-trip", () => {
    const storage = new MemStorage() as unknown as Storage;
    writeSetupProgress(storage, "login");
    expect(readSetupProgress(storage)).toBe("login");
  });

  it("ignore une valeur invalide", () => {
    const storage = new MemStorage() as unknown as Storage;
    (storage as unknown as { setItem: (k: string, v: string) => void }).setItem(PROGRESS_KEY, "inconnu");
    expect(readSetupProgress(storage)).toBeNull();
  });

  it("clearSetupProgress efface la clé", () => {
    const storage = new MemStorage() as unknown as Storage;
    writeSetupProgress(storage, "sensor");
    clearSetupProgress(storage);
    expect(readSetupProgress(storage)).toBeNull();
  });

  it("re-entrée reprend l'étape enregistrée", () => {
    const storage = new MemStorage() as unknown as Storage;
    writeSetupProgress(storage, "backend");
    // lecture à la ré-entrée (ex. depuis les réglages)
    expect(isSetupStep(readSetupProgress(storage))).toBe(true);
    expect(readSetupProgress(storage)).toBe("backend");
  });
});

describe("setupUnavailableReason", () => {
  it("null avec un stockage fonctionnel", () => {
    expect(setupUnavailableReason(new MemStorage() as unknown as Storage)).toBeNull();
  });

  it("raison avec un stockage inaccessible", () => {
    const broken = {
      getItem() {
        throw new Error("verrouillé");
      },
      setItem() {
        throw new Error("verrouillé");
      },
    } as unknown as Storage;
    expect(setupUnavailableReason(broken)).toBe("storage-unavailable");
  });
});
