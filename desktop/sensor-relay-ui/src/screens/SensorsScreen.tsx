import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type SensorInfo } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Button, Card, ErrorBox } from "../components/ui";

const base = window.location.origin;

export function SensorsScreen() {
  const { t } = useT();
  const [connected, setConnected] = useState<SensorInfo[]>([]);
  const [detected, setDetected] = useState<SensorInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setConnected((await api(base).sensors()).sensors);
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
      setDetected((await api(base).scanSensors()).sensors);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  const connect = async (id: string) => {
    try {
      await api(base).connectSensor(id);
      void refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const disconnect = async (id: string) => {
    try {
      await api(base).disconnectSensor(id);
      void refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("sensors.title")}</h1>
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
      <Card title={t("nav.sensors")}>
        {connected.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("sensors.none")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {connected.map((s) => (
              <li key={s.identifier} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {s.name ?? s.identifier}{" "}
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                    {t("sensors.connected")}
                  </span>
                </span>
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
