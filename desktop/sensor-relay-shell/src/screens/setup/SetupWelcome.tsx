import { useT } from "../../lib/i18n-context";
import { Button } from "../../components/ui";

export function SetupWelcome({ onNext }: { onNext: () => void }) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t("setup.welcome.title")}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("setup.welcome.intro")}</p>
      <ul className="flex flex-col gap-2 text-sm">
        <li>• {t("setup.welcome.perm_bluetooth")}</li>
        <li>• {t("setup.welcome.perm_notifications")}</li>
        <li>• {t("setup.welcome.perm_keychain")}</li>
      </ul>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={onNext}>
          {t("setup.skip")}
        </Button>
        <Button onClick={onNext}>{t("setup.continue")}</Button>
      </div>
    </div>
  );
}
