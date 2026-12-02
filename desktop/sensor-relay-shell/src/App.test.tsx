import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { I18nProvider } from "./lib/i18n-context";
import { bootstrap, resetBootstrap } from "./lib/api";
import { FirstRunGuard } from "./App";

// Le guard appelle api.whoami() et api.settingsGet() — on pilote la réponse.
const fetchMock = vi.fn();
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: (url: string, init?: RequestInit) => fetchMock(url, init),
}));

function respondOk(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

/** État de premier lancement (backend par défaut + non loggé). */
function firstRunFetch() {
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith("/v1/auth/whoami")) return respondOk({ logged_in: false, profile: null });
    if (url.endsWith("/v1/settings")) {
      return respondOk({
        api_base_url: "http://localhost:8000",
        web_base_url: null,
        block_duration_ms: 200,
        spool_max_mb: 50,
        autostart_enabled: false,
      });
    }
    return respondOk({});
  });
}

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname}</div>;
}

function FinishButton() {
  const navigate = useNavigate();
  return (
    <button onClick={() => navigate("/connection", { replace: true })}>Fin du wizard</button>
  );
}

describe("FirstRunGuard (P18)", () => {
  afterEach(() => {
    fetchMock.mockReset();
    resetBootstrap();
  });

  it("redirige vers le wizard au premier lancement puis reste dans l'app à la fin", async () => {
    firstRunFetch();
    await bootstrap({ base_url: "http://127.0.0.1:8420", token: "t" });
    render(
      <MemoryRouter initialEntries={["/connection"]}>
        <I18nProvider>
          <FirstRunGuard>
            <Probe />
            <FinishButton />
          </FirstRunGuard>
        </I18nProvider>
      </MemoryRouter>,
    );

    // Le gardien redirige vers /setup?firstRun=1 (premier lancement détecté).
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toBe("/setup"));

    // L'utilisateur termine le wizard (« Ouvrir l'agent »).
    act(() => {
      screen.getByText("Fin du wizard").click();
    });

    // Il reste dans l'app — pas de retour à la première étape.
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toBe("/connection"));
  });
});
