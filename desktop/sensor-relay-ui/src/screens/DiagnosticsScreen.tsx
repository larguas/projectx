import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type Status } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Button, Card, ErrorBox, Spinner } from "../components/ui";

const base = window.location.origin;

interface EventItem {
  kind: string;
  at: string;
  payload?: unknown;
}

export function DiagnosticsScreen() {
  const { t } = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await api(base).status());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Flux d'événements en direct (WebSocket), 20 derniers conservés.
  useEffect(() => {
    const ws = new WebSocket(api(base).eventsWsUrl());
    wsRef.current = ws;
    ws.onmessage = (event) => {
      try {
        const item = JSON.parse(String(event.data)) as EventItem;
        setEvents((prev) => [item, ...prev].slice(0, 20));
      } catch {
        /* message malformé : ignoré */
      }
    };
    return () => ws.close();
  }, []);

  const exportDiagnostics = async () => {
    try {
      const data = await api(base).status().then(() => fetch(`${base}/v1/diagnostics/export`, { headers: {} }));
      void data;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  if (error && !status) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!status) return <Spinner />;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("diag.title")}</h1>
      {error && <ErrorBox message={error} />}
      <Card title={t("diag.status")}>
        <pre className="max-h-80 overflow-auto rounded bg-zinc-100 p-3 text-xs dark:bg-zinc-950">
          {JSON.stringify(status, null, 2)}
        </pre>
      </Card>
      <Card title={t("diag.events")}>
        {events.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("diag.no_events")}</p>
        ) : (
          <ul className="flex flex-col gap-1 font-mono text-xs">
            {events.map((e, i) => (
              <li key={i}>
                {e.at} — {e.kind}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Button variant="ghost" onClick={() => void exportDiagnostics()}>
        {t("diag.export")}
      </Button>
    </div>
  );
}
