import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import { bootstrap } from "./lib/api";
import { get_sidecar_config } from "./lib/ipc";
import { applyTheme, initialTheme } from "./lib/theme";
import { App } from "./App";
import { NativeTray } from "./lib/native-tray";

// P17 — l'UI est servie par la coque native (pas par le daemon) : la base de
// l'API et le jeton viennent de `get_sidecar_config()` (IPC), lu depuis
// daemon.json + control-token par la coque. L'URL loopback n'apparaît jamais
// dans l'URL de la page.

async function main(): Promise<void> {
  applyTheme(initialTheme());
  const root = document.getElementById("root");
  if (!root) return;
  let cfg;
  try {
    cfg = await get_sidecar_config();
  } catch {
    root.innerHTML =
      "<pre style='padding:2rem;font-family:monospace'>Impossible de démarrer le daemon local.\n" +
      "Vérifiez que l'application peut lancer son sidecar, puis rouvrez l'app.</pre>";
    return;
  }
  try {
    await bootstrap(cfg);
  } catch {
    root.innerHTML =
      "<pre style='padding:2rem;font-family:monospace'>Configuration sidecar invalide.\n" +
      "Fermez l'application et rouvrez-la.</pre>";
    return;
  }

  const tray = new NativeTray();
  void tray.start().catch(() => undefined);
  window.addEventListener("beforeunload", () => tray.stop(), { once: true });

  createRoot(root).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
}

void main();
