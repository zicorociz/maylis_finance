import { Link } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, Eye, EyeOff, Settings } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import { useLanguage } from "@/lib/i18n";
import { Money, usePrivacy } from "@/lib/privacy";

export function HomeHero({
  name,
  total,
  status,
  onIncome,
  onExpense,
}: {
  name: string;
  total: number | undefined;
  status: "loading" | "error" | "ready";
  onIncome: () => void;
  onExpense: () => void;
}) {
  const { t } = useLanguage();
  const { hidden, toggle } = usePrivacy();
  const eyeLabel = t(hidden ? "navShowAmounts" : "navHideAmounts");
  return (
    <section className="home-hero" data-testid="home-hero">
      <div className="flex items-center gap-3">
        <span
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#e0f2fe] text-base font-bold text-[#0369a1] lg:hidden"
          aria-hidden="true"
        >
          {name.charAt(0).toUpperCase()}
        </span>
        <h1 className="min-w-0 flex-1 truncate !text-lg !font-semibold !text-white">
          {t("hubGreeting", { name })}
        </h1>
        <div className="flex shrink-0 gap-2 lg:hidden">
          <ThemeToggle className="hero-icon" />
          <Link
            to="/app/settings"
            className="hero-icon"
            aria-label={t("navSettings")}
            title={t("navSettings")}
          >
            <Settings size={20} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="mt-5 flex items-center gap-1">
        <p className="text-sm font-medium">{t("homeTotal")}</p>
        <button
          type="button"
          onClick={toggle}
          aria-label={eyeLabel}
          title={eyeLabel}
          className="flex size-11 items-center justify-center rounded-full lg:hidden"
        >
          {hidden ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      <p
        className="break-words text-[2rem] font-bold leading-tight tracking-tight sm:text-4xl"
        data-testid="hub-total-money"
        aria-busy={status === "loading"}
      >
        {status === "ready" && total !== undefined ? (
          <Money value={total} />
        ) : (
          <span className="text-base font-semibold">
            {t(status === "error" ? "hubTotalError" : "hubTotalLoading")}
          </span>
        )}
      </p>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button
          type="button"
          className="hero-action press"
          onClick={onIncome}
          data-testid="hub-add-income"
        >
          <ArrowDownLeft size={20} aria-hidden="true" />
          {t("homeIncome")}
        </button>
        <button
          type="button"
          className="hero-action press"
          onClick={onExpense}
          data-testid="hub-add-expense"
        >
          <ArrowUpRight size={20} aria-hidden="true" />
          {t("homeExpense")}
        </button>
      </div>
    </section>
  );
}
