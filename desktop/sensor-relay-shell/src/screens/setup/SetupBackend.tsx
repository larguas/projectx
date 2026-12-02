import { useEffect, useState } from "react";
import { api, ApiError, getBase, type Settings } from "../../lib/api";
import { useT } from "../../lib/i18n-context";
import { Button, ErrorBox, Spinner } from "../../components/ui";

export function SetupBackend({
  onDone,
  onSkip,
}: {
  onDone: () => void;
  onSkip: () => void;
}) {
  const { t } = useT();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [apiUrl, setApiUrl] = useState("");
  const [webUrl, setWebUrl] = useState("");
  const [status, setStatus] = useState<{ connection: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [validated, setValidated] = useState(false);
  const [restartFor, setRestartFor] = useState<string[]>([]);

  useEffect(() => {
    void api(getBase())
      .settingsGet()
      .then((s) => {
        setSettings(s);
        setApiUrl(s.api_base_url);
        setWebUrl(s.web_base_url ?? "");
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : String(err)));
  }, []);

  const refreshStatus = async () => {
    try {
      const s = await api(getBase()).status();
      setStatus({ connection: s.connection });
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const validate = async () => {
    try {
      const res = await api(getBase()).settingsPut({
        api_base_url: apiUrl,
        ...(webUrl ? { web_base_url: webUrl } : {}),
      });
      setSettings(res.settings);
      setRestartFor(res.restart_required_for);
      setValidated(true);
      await refreshStatus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const valid = apiUrl.trim().length > 0 && /^https?:\/\//.test(apiUrl.trim());

  if (!settings) {
    return (
      <div className="flex flex-col gap-4">
        {error ? <ErrorBox message={error} onRetry={() => location.reload()} /> : <Spinner />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t("setup.backend.title")}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("setup.backend.intro")}</p>
      {error && <ErrorBox message={error} />}
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("setup.backend.api")}</span>
        <input
          type="url"
          value={apiUrl}
          onChange={(e) => setApiUrl(e.target.value)}
          placeholder="https://api.example.com/api/v1"
          className="rounded border border-zinc-300 bg-white px-3 py-2 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("setup.backend.web")} ({t("setup.optional")})</span>
        <input
          type="url"
          value={webUrl}
          onChange={(e) => setWebUrl(e.target.value)}
          placeholder="https://app.example.com"
          className="rounded border border-zinc-300 bg-white px-3 py-2 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      </label>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => void refreshStatus()}>
          {t("setup.backend.test")}
        </Button>
        {status && (
          <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
            {t("conn.backend")} : {status.connection}
          </span>
        )}
      </div>
      {validated && <p className="text-sm text-green-700 dark:text-green-400">{t("setup.backend.saved")}</p>}
      {restartFor.length > 0 && <p className="text-sm text-amber-600">{t("set.restart_required")} {restartFor.join(", ")}</p>}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={onSkip}>
          {t("setup.skip")}
        </Button>
        <Button onClick={validate} disabled={!valid}>
          {t("setup.backend.validate")}
        </Button>
      </div>
      {validated && (
        <div className="flex justify-end">
          <Button onClick={onDone}>{t("setup.continue")}</Button>
        </div>
      )}
    </div>
  );
}
