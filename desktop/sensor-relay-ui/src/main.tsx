import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import { bootstrap } from "./lib/api";
import { applyTheme, initialTheme } from "./lib/theme";
import { App } from "./App";

// L'UI est servie par le daemon (http://127.0.0.1:<port>/ui) : l'API locale
// est sur la même origine ; le jeton vient de /ui/config (pas d'en-tête requis).
const BASE = window.location.origin;

async function main(): Promise<void> {
  applyTheme(initialTheme());
  const root = document.getElementById("root");
  if (!root) return;
  try {
    await bootstrap(BASE);
  } catch {
    root.innerHTML =
      "<pre style='padding:2rem;font-family:monospace'>Impossible de joindre le daemon local.\n" +
      "Vérifiez qu'il tourne (emg-agent daemon) et que l'UI est servie depuis 127.0.0.1.</pre>";
    return;
  }
  createRoot(root).render(
    <StrictMode>
      <BrowserRouter basename="/ui">
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
}

void main();
