import { useState } from "react";
import { api, ApiError, getBase, type SensorInfo } from "../../lib/api";
import { useT } from "../../lib/i18n-context";
import { Button, Card, ErrorBox } from "../../components/ui";

export function SetupSensor({
  onDone,
  onSkip,
}: {
  onDone: () => void;
  onSkip: () => void;
}) {
  const { t } = useT();
  const [detected, setDetected] = useState<SensorInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [connectedId, setConnectedId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scan = async () => {
    setScanning(true);
    setError(null);
    try {
      const res = await api(getBase()).scanSensors();
      setDetected(res.sensors);
      if (res.sensors[0]) setSelectedId(res.sensors[0].identifier);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  const connect = async () => {
    if (!selectedId) return;
    setError(null);
    try {
      const res = await api(getBase()).connectSensor(selectedId);
      setConnectedId(res.identifier);
      await scan(); // re-scan : l'état de connexion est frais
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t("setup.sensor.title")}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("setup.sensor.intro")}</p>
      {error && <ErrorBox message={error} />}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => void scan()} disabled={scanning}>
          {scanning ? t("common.loading") : t("setup.sensor.scan")}
        </Button>
        {detected.length === 0 && !scanning && (
          <span className="text-xs text-zinc-500">{t("setup.sensor.none")}</span>
        )}
      </div>
      {detected.length > 0 && (
        <Card title={t("setup.sensor.found")}>
          <ul className="flex flex-col gap-2">
            {detected.map((s) => (
              <li key={s.identifier} className="flex items-center gap-3">
                <input
                  type="radio"
                  name="sensor"
                  checked={selectedId === s.identifier}
                  onChange={() => setSelectedId(s.identifier)}
                  aria-label={s.name ?? s.identifier}
                />
                <span className="text-sm">
                  {s.name ?? s.identifier}
                  {s.kind ? ` (${s.kind})` : ""}
                </span>
                {connectedId === s.identifier && (
                  <span className="text-xs text-green-700 dark:text-green-400">{t("setup.sensor.connected")}</span>
                )}
                {s.connected && <span className="text-xs text-green-700 dark:text-green-400">{t("setup.sensor.connected")}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={onSkip}>
          {t("setup.skip")}
        </Button>
        {selectedId && (
          <Button onClick={() => void connect()}>{t("setup.sensor.connect")}</Button>
        )}
        <Button onClick={onDone}>{t("setup.continue")}</Button>
      </div>
    </div>
  );
}
