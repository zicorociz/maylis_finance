import { Link } from "@tanstack/react-router";
import { AlertTriangle, ChevronRight, Layers, Sparkles } from "lucide-react";
import type { PocketSummary } from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatIDR } from "@/lib/money";
import { derivePockets } from "@/lib/pockets";
import { usePrivacy } from "@/lib/privacy";
import { cn } from "@/lib/utils";

/** One message at most, the most urgent first: a shortage, missing setup, then the upgrade. */
export function InfoBanner({ summary, free }: { summary: PocketSummary; free: boolean }) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const { shortage } = derivePockets(summary);
  const banner =
    shortage > 0
      ? {
          to: "/app/money-plan" as const,
          icon: AlertTriangle,
          title: t("bannerShortTitle"),
          body: t("bannerShortBody", { amount: hidden ? "••••••" : formatIDR(shortage) }),
        }
      : !summary.configured
        ? {
            to: "/app/money-plan" as const,
            icon: Layers,
            title: t("bannerSetupTitle"),
            body: t("bannerSetupBody"),
          }
        : free
          ? {
              to: "/app/settings" as const,
              icon: Sparkles,
              title: t("bannerProTitle"),
              body: t("bannerProBody"),
            }
          : null;
  if (!banner) return null;
  const warn = shortage > 0;
  return (
    <Link
      to={banner.to}
      data-testid="home-banner"
      className={cn(
        "lift flex items-center gap-3 rounded-2xl border border-border px-4 py-3",
        warn ? "bg-warning text-warning-foreground" : "bg-card shadow-soft",
      )}
    >
      <banner.icon size={22} className={cn("shrink-0", !warn && "text-brand")} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{banner.title}</span>
        <span className={cn("block text-xs", !warn && "text-muted-foreground")}>{banner.body}</span>
      </span>
      <ChevronRight size={18} className="shrink-0" aria-hidden="true" />
    </Link>
  );
}
