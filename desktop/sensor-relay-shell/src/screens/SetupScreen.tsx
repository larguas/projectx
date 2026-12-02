import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useT } from "../lib/i18n-context";
import { setupUnavailableReason } from "../lib/setup-logic";
import { Button } from "../components/ui";
import { SetupWelcome } from "./setup/SetupWelcome";
import { SetupBackend } from "./setup/SetupBackend";
import { SetupLogin } from "./setup/SetupLogin";
import { SetupSensor } from "./setup/SetupSensor";
import { SetupDone } from "./setup/SetupDone";
import {
  SETUP_STEPS,
  stepAfter,
  readSetupProgress,
  writeSetupProgress,
  clearSetupProgress,
  type SetupStep,
} from "../lib/setup-logic";

export function SetupScreen() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isFirstRun = params.get("firstRun") === "1";
  const { t } = useT();

  const [step, setStep] = useState<SetupStep>(() =>
    isFirstRun ? "welcome" : readSetupProgress(window.localStorage) ?? "welcome",
  );
  const [available, setAvailable] = useState(true);
  const [, setReason] = useState<string | null>(null);

  // Vérifie qu'une installation first-run (ou recent) est possible.
  useEffect(() => {
    const reason = setupUnavailableReason(window.localStorage);
    if (reason) {
      setAvailable(false);
      setReason(reason);
      return;
    }
    setAvailable(true);
  }, []);

  const go = (next: SetupStep) => {
    setStep(next);
    writeSetupProgress(window.localStorage, next);
  };

  const nextStep = () => {
    const next = stepAfter(step);
    if (next) go(next);
  };

  const skipStep = () => {
    const next = stepAfter(step);
    if (next) go(next);
    else finish();
  };

  const finish = () => {
    clearSetupProgress(window.localStorage);
    navigate("/connection", { replace: true });
  };

  const skipAll = () => finish();

  if (!available) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-8">
        <h1 className="text-xl font-semibold">{t("setup.done.title")}</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("setup.welcome.intro")}</p>
        <Button onClick={finish}>{t("setup.done.open")}</Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <header className="flex items-center gap-2 text-xs text-zinc-500">
        {SETUP_STEPS.map((s) => (
          <span
            key={s}
            className={s === step ? "font-semibold text-zinc-800 dark:text-zinc-200" : ""}
            aria-current={s === step ? "step" : undefined}
          >
            {t(`setup.steps.${s}`)}
          </span>
        ))}
      </header>
      {step === "welcome" && <SetupWelcome onNext={nextStep} />}
      {step === "backend" && <SetupBackend onDone={nextStep} onSkip={skipStep} />}
      {step === "login" && <SetupLogin onDone={nextStep} onSkip={skipStep} />}
      {step === "sensor" && <SetupSensor onDone={nextStep} onSkip={skipStep} />}
      {step === "done" && <SetupDone onFinish={finish} onSkip={finish} />}
      {step !== "done" && (
        <div className="mt-auto flex justify-end gap-2 border-t pt-4">
          <Button variant="ghost" onClick={skipAll}>
            {t("setup.skip")}
          </Button>
        </div>
      )}
    </div>
  );
}
