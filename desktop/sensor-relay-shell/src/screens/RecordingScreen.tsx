import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, type Status, getBase } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { LiveCanvas } from "../components/LiveCanvas";
import { Button, Card, ErrorBox, Spinner } from "../components/ui";

const FINISHING = new Set(["stopping", "flushing", "completing"]);
const TERMINAL = new Set(["done", "cancelled", "failed"]);

export function RecordingScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kinds, setKinds] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => {
    try {
      setStatus(await api(getBase()).status());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 2000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    api(getBase())
      .markerKinds()
      .then((b) => setKinds(b.kinds))
      .catch(() => setKinds([]));
  }, []);

  if (error && !status) return <ErrorBox message={error} onRetry={() => void refresh()} />;
  if (!status) return <Spinner />;

  const session = status.session;
  if (!session) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-3">
        <h1 className="text-xl font-semibold">{t("rec.title")}</h1>
        <p className="text-sm">{t("rec.no_session")}</p>
        <Link to="/new-session" className="text-sm text-blue-600 underline">
          {t("home.new_session")}
        </Link>
      </div>
    );
  }

  const state = session.state;
  if (TERMINAL.has(state)) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-3">
        <h1 className="text-xl font-semibold">{t("rec.title")}</h1>
        <p className="text-sm uppercase">{state}</p>
        <Button onClick={() => navigate("/end")}>{t("nav.end")}</Button>
      </div>
    );
  }

  const call = (fn: () => Promise<unknown>) => {
    void (async () => {
      try {
        const res = await fn();
        // À l'issue d'un arrêt/annulation, le statut ne porte plus la séance :
        // l'état terminal est dans la réponse → bascule sur l'écran de fin.
        const state = (res as { state?: unknown } | null)?.state;
        if (typeof state === "string" && TERMINAL.has(state)) {
          navigate("/end");
          return;
        }
        void refresh();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : String(err));
      }
    })();
  };

  const recording = state === "recording" || state === "needs_attention";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("rec.title")}</h1>
      {error && <ErrorBox message={error} />}
      <p className="text-sm uppercase">{state}</p>
      {FINISHING.has(state) ? (
        <Spinner label={`${state}…`} />
      ) : (
        <>
          <Card title={t("rec.live")}>
            {recording ? (
              <LiveCanvas url={api(getBase()).liveUrl(20)} channels={[]} />
            ) : (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("rec.no_session")}</p>
            )}
          </Card>
          {status.quality && (
            <p className="text-sm">
              {t("rec.dropped")} :{" "}
              {Object.entries(status.quality.dropped_samples)
                .map(([k, v]) => `${k}=${v}`)
                .join(", ") || t("common.none")}
            </p>
          )}
          <Card title={t("rec.markers")}>
            <div className="flex flex-wrap items-center gap-2">
              {kinds.map((k) => (
                <Button key={k} variant="ghost" onClick={() => call(() => api(getBase()).addMarker(k, note || undefined))}>
                  {k}
                </Button>
              ))}
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("rec.note_ph")}
                aria-label={t("rec.note")}
                className="min-w-40 flex-1 rounded border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          </Card>
          <div className="flex flex-wrap gap-2">
            {recording ? (
              <>
                <Button onClick={() => call(() => api(getBase()).sessionStop())}>{t("rec.stop")}</Button>
                {state === "needs_attention" && (
                  <Button variant="danger" onClick={() => call(() => api(getBase()).sessionForceFinish())}>
                    {t("rec.force_finish")}
                  </Button>
                )}
              </>
            ) : (
              <Button onClick={() => call(() => api(getBase()).sessionResume())}>{t("rec.resume")}</Button>
            )}
            <Button variant="danger" onClick={() => call(() => api(getBase()).sessionCancel())}>
              {t("rec.cancel")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
