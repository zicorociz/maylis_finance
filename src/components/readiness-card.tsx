import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useLanguage } from "@/lib/i18n";
import { messageText, STATUS_KEY, useMoneyHealth } from "@/lib/money-health";
import { Money, usePrivacy } from "@/lib/privacy";
import { assessReadiness } from "@/lib/readiness";
import { cn } from "@/lib/utils";
import { STATUS_STYLE } from "./readiness-status";

/** Compact entry point to the money plan, used on the Quick Hub and the dashboard. */
export function ReadinessCard({ className }: { className?: string }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { hidden } = usePrivacy();
  const health = useMoneyHealth(user?.id);
  const assessment = useMemo(
    () => (health.data ? assessReadiness(health.data) : null),
    [health.data],
  );
  const style = STATUS_STYLE[assessment?.status ?? "unknown"];
  const Icon = style.icon;

  return (
    <Link
      to="/app/money-plan"
      data-testid="readiness-card"
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 border-black bg-white p-4 text-left text-[#111111] shadow-[4px_4px_0px_0px_#000000] transition-all active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-xl border-2 border-black",
          style.className,
        )}
      >
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="eyebrow block">{t("readinessTitle")}</span>
        {assessment ? (
          <>
            <span className="block break-words text-sm font-extrabold">
              {t(STATUS_KEY[assessment.status])}
            </span>
            {assessment.score && assessment.emergency.ratioBp !== null && (
              <span className="block break-words text-xs font-bold">
                {t("cardScore", { score: assessment.score.total })} ·{" "}
                {t("cardEmergency", { percent: Math.floor(assessment.emergency.ratioBp / 100) })}
              </span>
            )}
            <span className="block break-words text-xs text-muted-foreground">
              {assessment.safeAmount === null ? (
                messageText(t, hidden, assessment.reason)
              ) : (
                <>
                  {t("readinessSafeShort")} <Money value={assessment.safeAmount} />
                </>
              )}
            </span>
          </>
        ) : (
          <span className="block break-words text-sm font-semibold" role="status">
            {health.isError ? t("readinessLoadError") : t("readinessLoading")}
          </span>
        )}
      </span>
      <ArrowRight size={18} className="shrink-0" aria-hidden="true" />
    </Link>
  );
}
