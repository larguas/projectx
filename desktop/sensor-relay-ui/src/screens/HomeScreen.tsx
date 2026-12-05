import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type Status } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Card, ErrorBox, Spinner } from "../components/ui";

const base = window.location.origin;

export function HomeScreen() {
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
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, [refresh]);

  if (error) return <ErrorBox message={error} onRetry={() => void refresh()} />;
  if (!status) return <Spinner />;

  const q = status.quality;
  const sensor = status.sensors.find((s) => s.connected);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("home.title")}</h1>
      {status.update.state !== "unknown" && (
        <Card title={status.update.state === "required" ? t("update.required") : t("update.available")}>
          {status.update.upgrade_url ? (
            <a href={status.update.upgrade_url} className="text-sm text-blue-600 underline">
              {t("update.open_link")}
            </a>
          ) : null}
        </Card>
      )}
      <Card title={t("home.connection")}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt>{t("conn.backend")}</dt>
          <dd className="font-mono">{status.connection}</dd>
          <dt>{t("home.sensor")}</dt>
          <dd className="flex flex-col gap-1">
            {sensor ? (
              <>
                <span>{sensor.name ?? sensor.identifier}</span>
                <span className="text-xs">
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                    {t("sensors.bluetooth.online")}
                  </span>{" "}
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      sensor.backend_synced
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200"
                    }`}
                  >
                    {sensor.backend_synced ? t("sensors.backend.synced") : t("sensors.backend.not_synced")}
                  </span>{" "}
                  {sensor.temporary_sensor ? (
                    <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-800 dark:bg-sky-900 dark:text-sky-200">
                      {t("sensors.temporary")}
                    </span>
                  ) : null}
                </span>
              </>
            ) : (
              <span>{t("common.none")}</span>
            )}
          </dd>
        </dl>
      </Card>
      <Card title={t("home.session")}>
        {status.session ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-mono">{status.session.local_id}</p>
            <p className="text-sm uppercase">{status.session.state}</p>
            <Link to="/recording" className="text-sm text-blue-600 underline">
              {t("nav.recording")}
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm">{t("home.no_session")}</p>
            <Link to="/new-session" className="text-sm text-blue-600 underline">
              {t("home.new_session")}
            </Link>
          </div>
        )}
      </Card>
      {/* Première ouverture (P14) : explique les autorisations avant de les déclencher. */}
      <Card title={t("home.permissions")}>
        <p className="mb-2 text-sm">{t("home.permissions_hint")}</p>
        <ul className="flex flex-col gap-1 text-sm">
          <li>{t("home.perm.bluetooth")}</li>
          <li>{t("home.perm.notifications")}</li>
          <li>{t("home.perm.keychain")}</li>
        </ul>
      </Card>
      {q && (
        <Card title={t("home.quality")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt>{t("home.samples_rx")}</dt>
            <dd>{q.samples_received}</dd>
            <dt>{t("home.samples_tx")}</dt>
            <dd>{q.samples_emitted}</dd>
            <dt>{t("home.dropped")}</dt>
            <dd>{Object.values(q.dropped_samples).reduce((a, b) => a + b, 0)}</dd>
            <dt>{t("home.freq")}</dt>
            <dd>{q.measured_frequency_hz != null ? `${q.measured_frequency_hz.toFixed(1)} Hz` : t("common.none")}</dd>
          </dl>
        </Card>
      )}
    </div>
  );
}
