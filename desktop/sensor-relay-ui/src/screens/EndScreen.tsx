import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type Status } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Card, ErrorBox, Spinner } from "../components/ui";

const base = window.location.origin;

export function EndScreen() {
  const { t } = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api(base).status());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (error) return <ErrorBox message={error} onRetry={() => void refresh()} />;
  if (!status) return <Spinner />;

  const session = status.session;
  const terminal = session && ["done", "cancelled", "failed"].includes(session.state);
  if (!terminal) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-3">
        <h1 className="text-xl font-semibold">{t("end.title")}</h1>
        <p className="text-sm">{t("end.no_end")}</p>
        <Link to="/home" className="text-sm text-blue-600 underline">
          {t("end.back_home")}
        </Link>
      </div>
    );
  }

  const q = status.quality;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("end.title")}</h1>
      <Card title={`${t("end.summary")} — ${session.local_id}`}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt>{session.state}</dt>
          <dd className="font-mono uppercase">{session.state}</dd>
          {q && (
            <>
              <dt>{t("end.samples")}</dt>
              <dd>{q.samples_emitted}</dd>
              <dt>{t("end.dropped")}</dt>
              <dd>{Object.values(q.dropped_samples).reduce((a, b) => a + b, 0)}</dd>
            </>
          )}
        </dl>
      </Card>
      <Link to="/home" className="text-sm text-blue-600 underline">
        {t("end.back_home")}
      </Link>
    </div>
  );
}
