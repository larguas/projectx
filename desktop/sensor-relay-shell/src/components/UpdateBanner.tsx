// P17 — Bannière « mise à jour disponible » : vérifie au montage, puis
// installe (téléchargement + redémarrage) à l'appui sur le bouton.
//
// Aucune fenêtre modale : l'annotation reste discrète, la coque et le tray
// continuent de fonctionner pendant le téléchargement.

import { useEffect, useRef, useState } from "react";
import { useT } from "../lib/i18n-context";
import { checkAppUpdate, type AppUpdate } from "../lib/update";

export function UpdateBanner() {
  const { t } = useT();
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  const [installing, setInstalling] = useState(false);
  const updateRef = useRef<AppUpdate | null>(null);

  useEffect(() => {
    let cancelled = false;
    void checkAppUpdate().then((u) => {
      if (cancelled) {
        u?.close();
        return;
      }
      updateRef.current = u;
      setUpdate(u);
    });
    return () => {
      cancelled = true;
      updateRef.current?.close();
      updateRef.current = null;
    };
  }, []);

  if (!update) return null;

  const onInstall = () => {
    setInstalling(true);
    void update.install().catch(() => setInstalling(false));
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-300 bg-blue-50 px-4 py-2 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100"
    >
      <span>
        {t("update.app_banner")} <code>v{update.version}</code>
      </span>
      <button
        type="button"
        onClick={onInstall}
        disabled={installing}
        className="rounded-md bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {installing ? t("update.installing") : t("update.install")}
      </button>
    </div>
  );
}
