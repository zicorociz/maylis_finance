import { useRef, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ASSET_GUIDE_ENABLED } from "@/lib/asset-guide";
import { createProCheckoutUrl } from "@/lib/checkout";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Props = {
  /** One line explaining why the member is seeing this (limit reached, locked feature). */
  reason?: string | undefined;
  compact?: boolean;
  className?: string;
};

/** Honest locked state: says what Pro unlocks and starts hosted checkout. It never changes
 * the plan itself; PostgreSQL does, after the payment provider confirms. */
export function UpgradeCard({ reason, compact = false, className }: Props) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // React batches setBusy; a double-click two frames apart can land the second onClick
  // before the button re-renders as disabled, so guard synchronously with a ref.
  const inFlight = useRef(false);

  async function start() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      window.location.assign(await createProCheckoutUrl());
      // Keep busy=true on success; the page is about to unload for the hosted checkout.
    } catch {
      setError(t("proCheckoutError"));
      setBusy(false);
      inFlight.current = false;
    }
  }

  return (
    <div
      data-testid="upgrade-card"
      className={cn(
        "min-w-0 rounded-2xl border-2 border-black bg-[#FFC83D] p-4 shadow-[4px_4px_0px_0px_#000000]",
        className,
      )}
    >
      <p className="flex items-center gap-2 text-sm font-extrabold">
        <Sparkles className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{t("proTitle")}</span>
      </p>
      {reason && <p className="mt-1 break-words text-xs font-medium">{reason}</p>}
      {!compact && (
        <>
          <p className="mt-2 break-words text-xs">{t("proDesc")}</p>
          <ul className="mt-2 space-y-1 text-xs font-bold">
            {(
              [
                "proFeatureAccounts",
                "proFeatureAdmin",
                "proFeatureLeak",
                "proFeaturePlan",
                ...(ASSET_GUIDE_ENABLED ? (["proFeatureGuide"] as const) : []),
              ] as const
            ).map((key) => (
              <li key={key} className="flex items-start gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{t(key)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Button
        type="button"
        className="mt-3 h-11 w-full bg-black text-white hover:bg-black/90"
        onClick={() => void start()}
        disabled={busy}
        aria-busy={busy}
        data-testid="upgrade-button"
      >
        {busy ? t("proUpgrading") : t("proUpgrade")}
      </Button>
      {error && (
        <p role="alert" className="mt-2 break-words text-xs font-bold">
          {error}
        </p>
      )}
    </div>
  );
}
