import { Link } from "@tanstack/react-router";
import { ArrowRight, Wallet } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { usePocketSummary } from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { derivePockets } from "@/lib/pockets";
import { Money } from "@/lib/privacy";
import { cn } from "@/lib/utils";

/** Compact entry point to the pockets, used on the Quick Hub and the dashboard. */
export function PocketCard({ className }: { className?: string }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { data, isError } = usePocketSummary(user?.id);
  return (
    <Link
      to="/app/money-plan"
      data-testid="pocket-card"
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 border-black bg-white p-4 text-left text-[#111111] shadow-[4px_4px_0px_0px_#000000] transition-all active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        className,
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-[#2B70FA] text-white">
        <Wallet size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="eyebrow block">{t("pocketCardTitle")}</span>
        {!data ? (
          <span className="block break-words text-sm font-semibold" role="status">
            {t(isError ? "pocketLoadError" : "pocketLoading")}
          </span>
        ) : !data.configured ? (
          <span className="block break-words text-sm font-extrabold">{t("pocketNotSet")}</span>
        ) : (
          <>
            <span className="block break-words text-xs text-muted-foreground">
              {t("pocketDaily")}
            </span>
            <span className="block break-words text-lg font-extrabold">
              <Money value={derivePockets(data).daily} />
            </span>
          </>
        )}
      </span>
      <ArrowRight size={18} className="shrink-0" aria-hidden="true" />
    </Link>
  );
}
