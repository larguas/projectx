// P17 — Bannière « démarrage… » tant que le sidecar est arrêté ou redémarre.
//
// La coque émet « sidecar:down » (échec de spawn / respawn en cours) et
// « sidecar:up » (redémarrage réussi). Le polling du tray montre aussi
// « Hors ligne » ; cette bannière annonce la cause à l'utilisateur.

import { useEffect, useState } from "react";
import { useT } from "../lib/i18n-context";

export function SidecarBanner() {
  const { t } = useT();
  const [down, setDown] = useState(false);

  useEffect(() => {
    let offDown: (() => void) | undefined;
    let offUp: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        if (cancelled) return;
        offDown = await listen("sidecar:down", () => setDown(true));
        offUp = await listen("sidecar:up", () => setDown(false));
      } catch {
        // IPC indisponible (tests sans coque) — jamais de bannière.
      }
    })();
    return () => {
      cancelled = true;
      offDown?.();
      offUp?.();
    };
  }, []);

  if (!down) return null;
  return (
    <div
      role="status"
      className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
    >
      {t("status.sidecar_down")}
    </div>
  );
}
