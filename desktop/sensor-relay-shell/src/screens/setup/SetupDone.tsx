import { useEffect, useState } from "react";
import { api, getBase } from "../../lib/api";
import { useT } from "../../lib/i18n-context";
import { Button, Card, Spinner } from "../../components/ui";

interface Summary {
  api_base_url: string;
  logged_in: boolean;
  sensor_count: number;
  backend_state: string;
}

export function SetupDone({ onFinish, onSkip }: { onFinish: () => void; onSkip: () => void }) {
  const { t } = useT();
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    void Promise.all([api(getBase()).settingsGet(), api(getBase()).whoami(), api(getBase()).status()])
      .then(([settings, whoami, status]) => {
        setSummary({
          api_base_url: settings.api_base_url,
          logged_in: whoami.logged_in,
          sensor_count: status.sensors?.filter((s) => s.connected).length ?? 0,
          backend_state: status.connection,
        });
      })
      .catch(() => setSummary({ api_base_url: "", logged_in: false, sensor_count: 0, backend_state: "unknown" }));
  }, []);

  if (!summary) return <Spinner />;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t("setup.done.title")}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("setup.done.intro")}</p>
      <Card title={t("setup.done.summary")}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt>{t("setup.backend.api")}</dt>
          <dd className="font-mono text-xs">{summary.api_base_url || "—"}</dd>
          <dt>{t("conn.backend")}</dt>
          <dd className="font-mono text-xs">{summary.backend_state}</dd>
          <dt>{t("conn.logged_in_as")}</dt>
          <dd>{summary.logged_in ? t("common.yes") : t("common.no")}</dd>
          <dt>{t("setup.sensor.title")}</dt>
          <dd>
            {summary.sensor_count} {t("setup.done.sensors")}
          </dd>
        </dl>
      </Card>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={onSkip}>
          {t("setup.skip")}
        </Button>
        <Button onClick={onFinish}>{t("setup.done.open")}</Button>
      </div>
    </div>
  );
}
