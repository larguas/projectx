import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type Status, getBase } from "../lib/api";
import { WebSocketShim } from "../lib/websocket";
import { useT } from "../lib/i18n-context";
import { Button, Card, ErrorBox, Spinner } from "../components/ui";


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
  const wsRef = useRef<Awaited<ReturnType<typeof WebSocketShim.connect>> | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await api(getBase()).status());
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
    let cancelled = false;
    let ws: Awaited<ReturnType<typeof WebSocketShim.connect>> | null = null;
    void WebSocketShim.connect(api(getBase()).eventsWsUrl())
      .then((created) => {
        if (cancelled) {
          created.close();
          return;
        }
        ws = created;
        wsRef.current = created;
        created.onmessage = (event) => {
          try {
            const item = JSON.parse(String(event.data)) as EventItem;
            setEvents((prev) => [item, ...prev].slice(0, 20));
          } catch {
            /* message malformé : ignoré */
          }
        };
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      ws?.close();
      wsRef.current = null;
    };
  }, []);

  const exportDiagnostics = async () => {
    try {
      await api(getBase()).diagnosticsExport();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  if (error && !status) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!status) return <Spinner />;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("journal.title")}</h1>
      {error && <ErrorBox message={error} />}
      <Card title={t("journal.status")}>
        <pre className="max-h-80 overflow-auto rounded bg-zinc-100 p-3 text-xs dark:bg-zinc-950">
          {JSON.stringify(status, null, 2)}
        </pre>
      </Card>
      <Card title={t("journal.events")}>
        {events.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("journal.no_events")}</p>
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
      {status.acquisition && (
        <Card title={t("journal.acquisition")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt>session</dt>
            <dd className="font-mono">{status.acquisition.session_id}</dd>
            <dt>device</dt>
            <dd className="font-mono">{status.acquisition.device_id || t("common.none")}</dd>
            <dt>état</dt>
            <dd className="uppercase">{status.acquisition.state}</dd>
          </dl>
        </Card>
      )}
      <Button variant="ghost" onClick={() => void exportDiagnostics()}>
        {t("journal.export")}
      </Button>
    </div>
  );
}
