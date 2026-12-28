import { Moon, Sun } from "lucide-react";
import { Button } from "./ui/button";
import { useLanguage } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

/** Compact switch for headers. The label names what a tap will do. */
export function ThemeToggle({ className }: { className?: string }) {
  const { t } = useLanguage();
  const { theme, toggle } = useTheme();
  const label = t(theme === "dark" ? "themeToLight" : "themeToDark");
  const Icon = theme === "dark" ? Sun : Moon;
  if (className)
    return (
      <button type="button" onClick={toggle} aria-label={label} title={label} className={className}>
        <Icon size={20} aria-hidden="true" />
      </button>
    );
  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label={label} title={label}>
      <Icon aria-hidden="true" />
    </Button>
  );
}

/** Explicit choice for the settings page. */
export function ThemeChoice() {
  const { t } = useLanguage();
  const { theme, setTheme } = useTheme();
  return (
    <div className="grid grid-cols-2 gap-3" role="group" aria-label={t("themeTitle")}>
      {(["light", "dark"] as const).map((value) => {
        const Icon = value === "dark" ? Moon : Sun;
        return (
          <Button
            key={value}
            type="button"
            variant={theme === value ? "default" : "outline"}
            aria-pressed={theme === value}
            className="px-3"
            onClick={() => setTheme(value)}
          >
            <Icon aria-hidden="true" />
            {t(value === "dark" ? "themeDark" : "themeLight")}
          </Button>
        );
      })}
    </div>
  );
}
