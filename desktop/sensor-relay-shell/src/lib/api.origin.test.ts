import { afterEach, describe, expect, it, vi } from "vitest";

// Mock du plugin HTTP Tauri (Rust) : capture ce que la SPA envoie.
const captured: Array<[string, RequestInit]> = [];
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: vi.fn(async (url: string, init: RequestInit) => {
    captured.push([url, init]);
    return new Response(JSON.stringify({ connection: "online" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
}));

import { bootstrap, api, resetBootstrap } from "./api";

describe("apiFetch (plugin HTTP Tauri)", () => {
  afterEach(() => {
    captured.length = 0;
    resetBootstrap();
  });

  it("passe par le plugin et n'injecte pas d'en-tête Origin interdit", async () => {
    // Le plugin ajoute `Origin: tauri://localhost` côté Rust (le daemon P09
    // l'accepte). Le webview n'envoie jamais d'Origin : c'est un header interdit,
    // silencieusement ignoré par le navigateur — et le daemon refuserait
    // `tauri://localhost` s'il n'était pas accepté explicitement (P17).
    await bootstrap({ base_url: "http://127.0.0.1:8420", token: "abc" });
    await api("http://127.0.0.1:8420").status();
    expect(captured).toHaveLength(1);
    expect(captured[0][0]).toBe("http://127.0.0.1:8420/v1/status");
    const headers = new Headers(captured[0][1].headers);
    expect(headers.get("Authorization")).toBe("Bearer abc");
    expect(headers.get("Origin")).toBeNull();
    expect(headers.get("Content-Type")).toBe("application/json");
  });
});
