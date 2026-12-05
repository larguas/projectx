import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type Settings, getBase } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Button, Card, ErrorBox, Spinner } from "../components/ui";


export function SettingsScreen() {
  const navigate = useNavigate();
  const { t } = useT();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState({ api_base_url: "", block_duration_ms: "", spool_max_mb: "", agent_heartbeat_ms: "" });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [restartFor, setRestartFor] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      const s = await api(getBase()).settingsGet();
      setSettings(s);
      setForm({
        api_base_url: s.api_base_url,
        block_duration_ms: String(s.block_duration_ms),
        spool_max_mb: String(s.spool_max_mb),
        agent_heartbeat_ms: String(s.agent_heartbeat_ms),
      });
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    try {
      const blockDuration = Number(form.block_duration_ms);
      const spoolMax = Number(form.spool_max_mb);
      const heartbeat = Number(form.agent_heartbeat_ms);
      if (!Number.isInteger(blockDuration) || blockDuration < 1 || !Number.isInteger(spoolMax) || spoolMax < 1 || !Number.isInteger(heartbeat) || heartbeat < 250) {
        setError(t("set.invalid"));
        return;
      }
      const res = await api(getBase()).settingsPut({
        api_base_url: form.api_base_url,
        block_duration_ms: blockDuration,
        spool_max_mb: spoolMax,
        agent_heartbeat_ms: heartbeat,
      });
      setSettings(res.settings);
      setRestartFor(res.restart_required_for);
      setSaved(true);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  if (error && !settings) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!settings) return <Spinner />;

  const input =
    "w-full rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("set.title")}</h1>
      {error && <ErrorBox message={error} />}
      <Card title={t("set.title")}>
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            {t("set.api_base_url")}
            <input
              value={form.api_base_url}
              onChange={(e) => setForm((f) => ({ ...f, api_base_url: e.target.value }))}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("set.block_duration_ms")}
            <input
              type="number"
              min={1}
              value={form.block_duration_ms}
              onChange={(e) => setForm((f) => ({ ...f, block_duration_ms: e.target.value }))}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("set.spool_max_mb")}
            <input
              type="number"
              min={1}
              value={form.spool_max_mb}
              onChange={(e) => setForm((f) => ({ ...f, spool_max_mb: e.target.value }))}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("set.agent_heartbeat_ms")}
            <input
              type="number"
              min={250}
              value={form.agent_heartbeat_ms}
              onChange={(e) => setForm((f) => ({ ...f, agent_heartbeat_ms: e.target.value }))}
              className={input}
            />
          </label>
          <p>
            {t("set.autostart")} : {settings.autostart_enabled ? t("common.yes") : t("common.no")}
          </p>
        </div>
      </Card>
      <Card title={t("set.rerun_setup")}>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("set.rerun_setup_hint")}</p>
        <div className="mt-3">
          <Button variant="ghost" onClick={() => navigate("/setup")}>
            {t("set.rerun_setup")}
          </Button>
        </div>
      </Card>
      <Button onClick={() => void save()}>{t("common.save")}</Button>
      {saved && !error && <p className="text-sm text-emerald-600">{t("set.saved")}</p>}
      {restartFor.length > 0 && (
        <p className="text-sm text-amber-600">
          {t("set.restart_required")} {restartFor.join(", ")}
        </p>
      )}
    </div>
  );
}
