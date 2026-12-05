import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type LoginState, type Status, getBase } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { Button, Card, ErrorBox, Spinner } from "../components/ui";


export function ConnectionScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | null>(null);
  const [login, setLogin] = useState<LoginState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await api(getBase()).status();
      setStatus(s);
      setError(null);
      if (s.auth.logged_in) setLogin(null);
      else setLogin(await api(getBase()).loginStatus());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 2000);
    return () => clearInterval(id);
  }, [refresh]);

  const startLogin = async () => {
    try {
      setLogin(await api(getBase()).loginStart());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const cancelLogin = async () => {
    setLogin(await api(getBase()).loginCancel());
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("nav.connection")}</h1>
      {error && <ErrorBox message={error} onRetry={() => void refresh()} />}
      {!status && !error && <Spinner />}
      {status && (
        <>
          <Card title={t("conn.daemon")}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt>{t("conn.backend")}</dt>
              <dd className="font-mono">{status.connection}</dd>
              <dt>{t("home.acquisition")}</dt>
              <dd>{status.acquisition ? status.acquisition.state : t("common.none")}</dd>
            </dl>
          </Card>
          {status.auth.logged_in ? (
            <Card title={t("conn.logged_in_as")}>
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm">{status.server.base_url}</p>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => navigate("/home")}>
                    {t("nav.home")}
                  </Button>
                  <Button
                    variant="danger"
                    onClick={async () => {
                      await api(getBase()).logout();
                      void refresh();
                    }}
                  >
                    {t("common.logout")}
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card title={t("common.login")}>
              <p className="mb-3 text-sm">{t("conn.login_hint")}</p>
              {login && login.phase === "awaiting_approval" ? (
                <div className="flex flex-col gap-2">
                  {login.user_code ? (
                    <>
                      <p className="text-sm">
                        {t("conn.device_code")} :{" "}
                        <code className="rounded bg-zinc-100 px-2 py-0.5 text-lg font-mono dark:bg-zinc-800">
                          {login.user_code}
                        </code>
                      </p>
                      {login.verification_uri && (
                        <a href={login.verification_uri} className="text-sm text-blue-600 underline">
                          {login.verification_uri}
                        </a>
                      )}
                    </>
                  ) : (
                    <Spinner label={t("common.loading")} />
                  )}
                  <Button variant="ghost" onClick={() => void cancelLogin()}>
                    {t("conn.cancel_login")}
                  </Button>
                </div>
              ) : (
                <Button onClick={() => void startLogin()} disabled={login?.phase === "failed"}>
                  {t("common.login")}
                </Button>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
