import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { athleteLabel, api, ApiError, type PreflightCheck } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Button, Card, ErrorBox, Spinner } from "../components/ui";

const base = window.location.origin;

interface Option {
  id: string;
  name: string;
}

export function NewSessionScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const [athletes, setAthletes] = useState<Option[]>([]);
  const [athleteId, setAthleteId] = useState("");
  const [checks, setChecks] = useState<PreflightCheck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const a = await api(base).athletes();
      // L'API locale renvoie first_name/last_name (pas de champ « name »).
      setAthletes(a.athletes.map((x) => ({ id: x.id, name: athleteLabel(x) })));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const preflight = async () => {
    setBusy(true);
    try {
      setChecks((await api(base).sessionPreflight()).checks);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true);
    try {
      // setup_id absent : le placement est repris automatiquement
      // (dernier placement du sportif, côté relay).
      await api(base).sessionStart({ athlete_id: athleteId, setup_id: null });
      navigate("/recording");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
      setBusy(false);
    }
  };

  // Placement transparent : seul l'athlète est nécessaire.
  const ready = athleteId !== "";
  const allOk = checks?.every((c) => c.ok) ?? false;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("new.title")}</h1>
      {error && <ErrorBox message={error} onRetry={() => void load()} />}
      <Card title={t("new.athlete")}>
        <select
          value={athleteId}
          onChange={(e) => setAthleteId(e.target.value)}
          className="w-full rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        >
          <option value="">—</option>
          {athletes.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Card>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">{t("new.setup_hint")}</p>
      {!ready && <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("new.select_first")}</p>}
      {ready && checks === null && (
        <Button variant="ghost" onClick={() => void preflight()} disabled={busy}>
          {busy ? t("common.loading") : t("new.preflight")}
        </Button>
      )}
      {checks !== null && (
        <Card title={t("new.preflight")}>
          <ul className="flex flex-col gap-1 text-sm">
            {checks.map((c) => (
              <li key={c.name} className="flex items-center gap-2">
                <span className={c.ok ? "text-emerald-600" : "text-red-600"}>
                  {c.ok ? "✓" : "✗"}
                </span>
                <span>{c.name}</span>
                {!c.ok && c.detail && <span className="opacity-70">({c.detail})</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {ready && (
        <Button onClick={() => void start()} disabled={busy || checks !== null && !allOk}>
          {t("new.start")}
        </Button>
      )}
      {busy && checks === null && <Spinner />}
    </div>
  );
}
