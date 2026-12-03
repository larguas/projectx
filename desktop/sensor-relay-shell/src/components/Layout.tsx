import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useT } from "../lib/i18n-context";
import { SidecarBanner } from "./SidecarBanner";
import { UpdateBanner } from "./UpdateBanner";
import { applyTheme, initialTheme, toggleTheme, type Theme } from "../lib/theme";

const NAV = [
  { to: "/connection", key: "nav.connection" },
  { to: "/home", key: "nav.home" },
  { to: "/sensors", key: "nav.sensors" },
  { to: "/new-session", key: "nav.new_session" },
  { to: "/recording", key: "nav.recording" },
  { to: "/end", key: "nav.end" },
  { to: "/settings", key: "nav.settings" },
  { to: "/diagnostics", key: "nav.diagnostics" },
];

export function Layout({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useT();
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return (
    <div className="flex h-full bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <nav aria-label="Main" className="flex w-56 shrink-0 flex-col gap-1 border-r border-zinc-300 p-3 dark:border-zinc-800">
        <p className="mb-2 px-2 text-lg font-semibold">EMG Agent</p>
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `rounded-md px-3 py-2 text-sm ${
                isActive
                  ? "bg-blue-600 font-medium text-white"
                  : "text-zinc-700 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800"
              }`
            }
          >
            {t(item.key)}
          </NavLink>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <SidecarBanner />
        <UpdateBanner />
        <header className="flex items-center justify-end gap-2 border-b border-zinc-300 px-4 py-2 dark:border-zinc-800">
          <label className="text-sm text-zinc-600 dark:text-zinc-400">
            {t("common.language")}{" "}
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value === "en" ? "en" : "fr")}
              className="ml-1 rounded border border-zinc-300 bg-white px-1 dark:border-zinc-700 dark:bg-zinc-900"
            >
              <option value="fr">FR</option>
              <option value="en">EN</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => setTheme((cur) => toggleTheme(cur))}
            className="rounded-md border border-zinc-300 px-2 py-1 text-sm hover:bg-zinc-200 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {theme === "dark" ? t("common.theme_light") : t("common.theme_dark")}
          </button>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
}
