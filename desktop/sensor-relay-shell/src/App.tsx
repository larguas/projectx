import { useEffect, useState, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { I18nProvider, useT } from "./lib/i18n-context";
import { Layout } from "./components/Layout";
import { NavBridge } from "./components/NavBridge";
import { ConnectionScreen } from "./screens/ConnectionScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { SensorsScreen } from "./screens/SensorsScreen";
import { NewSessionScreen } from "./screens/NewSessionScreen";
import { RecordingScreen } from "./screens/RecordingScreen";
import { EndScreen } from "./screens/EndScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { DiagnosticsScreen } from "./screens/DiagnosticsScreen";
import { SetupScreen } from "./screens/SetupScreen";
import { api, getBase } from "./lib/api";
import { isFirstRun } from "./lib/setup-logic";

/** Garde P18 : premier lancement → wizard plein écran ; sinon app.
 *
 * Détection figée au montage (spec : le marqueur n'est pas une écriture
 * directe — c'est l'état du daemon qui décide). Fail-open : si l'état du
 * daemon est illisible, on laisse passer l'utilisateur.
 */
export function FirstRunGuard({ children }: { children: ReactNode }) {
  const { t } = useT();
  const location = useLocation();
  const [state, setState] = useState<"checking" | "ready">(() =>
    location.pathname.startsWith("/setup") ? "ready" : "checking",
  );
  const [firstRun, setFirstRun] = useState(false);
  const [lastPath, setLastPath] = useState(location.pathname);

  // Quitter le wizard = le wizard a été exécuté : le verdict de premier
  // lancement devient caduc (un utilisateur qui a configuré le backend et le
  // compte n'est plus « première utilisation » dans cette session). C'est ce
  // qui évite de le renvoyer à l'étape 0 après le bouton « Ouvrir l'agent ».
  // Le prochain démarrage re-lit l'état du daemon (spec P18).
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    if (lastPath.startsWith("/setup") && !location.pathname.startsWith("/setup")) {
      setFirstRun(false);
    }
  }

  useEffect(() => {
    if (location.pathname.startsWith("/setup")) return;
    let cancelled = false;
    void (async () => {
      try {
        const [whoami, settings] = await Promise.all([
          api(getBase())
            .whoami()
            .catch(() => ({ logged_in: false }) as { logged_in: boolean }),
          api(getBase()).settingsGet().catch(() => null),
        ]);
        if (cancelled) return;
        const apiUrl = settings ? settings.api_base_url.trim().replace(/\/+$/, "") : "";
        setFirstRun(isFirstRun({ apiBaseUrl: apiUrl, loggedIn: whoami?.logged_in ?? false }));
      } catch {
        setFirstRun(false);
      } finally {
        if (!cancelled) setState("ready");
      }
    })();
    return () => {
      cancelled = true;
    };
    // Une seule passe au montage : l'utilisateur n'entre pas dans le wizard
    // en cours de parcours.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "checking") {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-zinc-500">{t("common.loading")}</p>
      </div>
    );
  }
  if (firstRun && !location.pathname.startsWith("/setup")) {
    return <Navigate to="/setup?firstRun=1" replace />;
  }
  return <>{children}</>;
}

function AppShell() {
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}

export function App() {
  return (
    <I18nProvider>
      <NavBridge />
      <FirstRunGuard>
        <Routes>
          <Route path="/setup" element={<SetupScreen />} />
          <Route element={<AppShell />}>
            <Route path="/" element={<Navigate to="/connection" replace />} />
            <Route path="/connection" element={<ConnectionScreen />} />
            <Route path="/home" element={<HomeScreen />} />
            <Route path="/sensors" element={<SensorsScreen />} />
            <Route path="/new-session" element={<NewSessionScreen />} />
            <Route path="/recording" element={<RecordingScreen />} />
            <Route path="/end" element={<EndScreen />} />
            <Route path="/settings" element={<SettingsScreen />} />
            <Route path="/diagnostics" element={<DiagnosticsScreen />} />
            <Route path="*" element={<Navigate to="/connection" replace />} />
          </Route>
        </Routes>
      </FirstRunGuard>
    </I18nProvider>
  );
}
