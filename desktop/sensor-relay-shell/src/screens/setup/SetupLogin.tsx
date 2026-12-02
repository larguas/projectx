import { useEffect, useRef, useState } from "react";
import { api, ApiError, getBase, type LoginState } from "../../lib/api";
import { useT } from "../../lib/i18n-context";
import { open_external } from "../../lib/ipc";
import { Button, Card, ErrorBox } from "../../components/ui";

/** Polling device-code : ~2 s, cap 3 min (spec P18). */
const POLL_INTERVAL_MS = 2000;
const MAX_ATTEMPTS = 90;

export function SetupLogin({
  onDone,
  onSkip,
}: {
  onDone: () => void;
  onSkip: () => void;
}) {
  const { t } = useT();
  const [login, setLogin] = useState<LoginState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollingRef = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    return () => {
      pollingRef.current = false;
    };
  }, []);

  const startLogin = async () => {
    setError(null);
    setFailed(false);
    pollingRef.current = true;
    try {
      const state = await api(getBase()).loginStart();
      setLogin(state);
      let attempts = 0;
      while (pollingRef.current && attempts < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        attempts += 1;
        const s = await api(getBase()).loginStatus().catch(() => null);
        if (!s) continue;
        setLogin(s);
        if (s.phase === "completed") {
          pollingRef.current = false;
          onDone();
          return;
        }
        if (s.phase === "failed" || s.phase === "cancelled") {
          pollingRef.current = false;
          setFailed(s.phase === "failed");
          return;
        }
      }
      if (pollingRef.current) {
        pollingRef.current = false;
        setFailed(true);
      }
    } catch (err) {
      pollingRef.current = false;
      setError(err instanceof ApiError ? err.message : String(err));
      setFailed(true);
    }
  };

  const cancel = async () => {
    pollingRef.current = false;
    try {
      const s = await api(getBase()).loginCancel();
      setLogin(s);
    } catch {
      /* échec ignoré : l'état affiché vient de la phase */
    }
    setFailed(false);
  };

  // L'URL de vérification OAuth fournie par le backend (jamais localhost).
  const verificationUrl = login?.verification_uri?.trim() || "";
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t("setup.login.title")}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("setup.login.intro")}</p>
      {error && <ErrorBox message={error} />}
      {login?.user_code && !failed && (
        <Card title={t("conn.device_code")}>
          <p className="font-mono text-2xl tracking-widest">{login.user_code}</p>
          {verificationUrl && (
            <button
              type="button"
              onClick={() => void open_external(verificationUrl)}
              className="mt-2 break-all text-left text-sm text-blue-600 underline dark:text-blue-400"
            >
              {verificationUrl}
            </button>
          )}
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{t("setup.login.approve_hint")}</p>
        </Card>
      )}
      {failed && (
        <Card title={t("conn.failed")}>
          <p className="text-sm">{login?.error ?? t("setup.login.error")}</p>
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="ghost" onClick={onSkip}>
              {t("setup.skip")}
            </Button>
            <Button onClick={() => void startLogin()}>{t("setup.retry")}</Button>
          </div>
        </Card>
      )}
      {!login && !failed && (
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={onSkip}>
            {t("setup.skip")}
          </Button>
          <Button onClick={() => void startLogin()}>{t("setup.login.start")}</Button>
        </div>
      )}
      {login && !failed && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={cancel}>
            {t("setup.login.cancel")}
          </Button>
        </div>
      )}
    </div>
  );
}
