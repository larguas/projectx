import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type SensorInfo, getBase } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Button, Card, ErrorBox } from "../components/ui";

/** Deux badges par capteur connecté (P08) :
 *  - en ligne (Bluetooth) — ``connected`` ;
 *  - synchronisé avec la plateforme distante (backend) — ``backend_synced``
 *    / ``backend_sync_error``.
 */
function SensorBadges({ sensor }: { sensor: SensorInfo }) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`rounded px-1.5 py-0.5 ${
            sensor.connected
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
              : "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200"
          }`}
        >
          {sensor.connected ? t("sensors.bluetooth.online") : t("sensors.bluetooth.offline")}
        </span>
        <span
          className={`rounded px-1.5 py-0.5 ${
            sensor.backend_synced
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
              : "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200"
          }`}
        >
          {sensor.backend_synced ? t("sensors.backend.synced") : t("sensors.backend.not_synced")}
        </span>
      </div>
      {sensor.temporary_sensor && (
        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-800 dark:bg-sky-900 dark:text-sky-200">
          {t("sensors.temporary")}
        </span>
      )}
      {!sensor.backend_synced && sensor.backend_sync_error && (
        <span className="text-xs text-red-700 dark:text-red-300">{sensor.backend_sync_error}</span>
      )}
      {sensor.temporary_sensor && !sensor.device_id && (
        <span className="text-xs opacity-70">{t("sensors.temporary_hint")}</span>
      )}
      {sensor.backend_synced && sensor.device_id && (
        <span className="text-xs opacity-70">{t("sensors.device_id")}: {sensor.device_id}</span>
      )}
    </div>
  );
}

export function SensorsScreen() {
  const { t } = useT();
  const [connected, setConnected] = useState<SensorInfo[]>([]);
  const [detected, setDetected] = useState<SensorInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setConnected((await api(getBase()).sensors()).sensors);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const scan = async () => {
    setScanning(true);
    try {
      setDetected((await api(getBase()).scanSensors()).sensors);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  const connect = async (id: string) => {
    try {
      await api(getBase()).connectSensor(id);
      void refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const disconnect = async (id: string) => {
    try {
      await api(getBase()).disconnectSensor(id);
      void refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("sensors.title")}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("sensors.intro")}</p>
      {error && <ErrorBox message={error} onRetry={() => void refresh()} />}
      <Card title={t("sensors.scan")}>
        <div className="flex items-center gap-3">
          <Button onClick={() => void scan()} disabled={scanning}>
            {scanning ? t("sensors.scanning") : t("common.scan")}
          </Button>
          {detected.length > 0 && !scanning && (
            <ul className="flex flex-col gap-1 text-sm">
              {detected.map((s) => (
                <li key={s.identifier} className="flex items-center justify-between gap-2">
                  <span>
                    {s.name ?? s.identifier} <span className="font-mono text-xs opacity-70">{s.identifier}</span>
                  </span>
                  <Button variant="ghost" onClick={() => void connect(s.identifier)}>
                    {t("common.connect")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
      <Card title={t("sensors.connected_title")}>
        {connected.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("sensors.none")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {connected.map((s) => (
              <li key={s.identifier} className="flex items-start justify-between gap-2 border-b border-zinc-200 pb-3 last:border-0 last:pb-0 dark:border-zinc-800">
                <div className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium">
                    {s.name ?? s.identifier}{" "}
                    <span className="font-mono text-xs opacity-70">{s.identifier}</span>
                  </span>
                  <SensorBadges sensor={s} />
                </div>
                <Button variant="danger" onClick={() => void disconnect(s.identifier)}>
                  {t("common.disconnect")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
