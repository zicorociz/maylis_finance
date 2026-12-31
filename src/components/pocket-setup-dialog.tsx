import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import { Button } from "./ui/button";
import { CurrencyInput } from "./currency-input";
import { friendlyError, setPockets, useRefreshMoney, type PocketSummary } from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatIDR } from "@/lib/money";
import { allocationExcess, derivePockets } from "@/lib/pockets";
import { usePrivacy } from "@/lib/privacy";

/** Sets both pockets to the wanted amounts; the server records the difference. */
export function PocketSetupDialog({
  summary,
  open,
  onOpenChange,
}: {
  summary: PocketSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const refresh = useRefreshMoney();
  const requestId = useRef(crypto.randomUUID());
  const [emergency, setEmergency] = useState(summary.emergency);
  const [savings, setSavings] = useState(summary.savings);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Start from the server's amounts on opening and whenever they change underneath the form.
  useEffect(() => {
    if (!open) return;
    requestId.current = crypto.randomUUID();
    setEmergency(summary.emergency);
    setSavings(summary.savings);
  }, [open, summary.emergency, summary.savings]);
  useEffect(() => {
    if (open) setError("");
  }, [open]);

  const mask = (value: number) => (hidden ? "••••••" : formatIDR(value));
  const valid = [emergency, savings].every((v) => Number.isFinite(v) && v >= 0);
  const excess = valid ? allocationExcess(summary, { emergency, savings }) : 0;
  const preview = valid ? derivePockets({ ...summary, emergency, savings }) : null;

  function edit(update: () => void) {
    // Different details need a new request id; an unchanged retry keeps its id.
    requestId.current = crypto.randomUUID();
    setError("");
    update();
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!valid) {
      setError(t("pocketFormInvalid"));
      return;
    }
    if (excess > 0) return;
    setSaving(true);
    setError("");
    try {
      await setPockets({ emergency, savings }, summary, requestId.current);
      const synced = await refresh();
      if (synced) toast.success(t("pocketFormSaved"));
      else toast.warning(t("entrySavedStale"));
      onOpenChange(false);
    } catch (e) {
      setError(friendlyError(e, t("pocketFormError")));
      await refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("pocketFormTitle")}</DialogTitle>
          <DialogDescription>
            {t("pocketFormDesc", { amount: mask(summary.totalMoney) })}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
              {error}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="pocket-emergency-input">{t("pocketEmergency")}</Label>
            <CurrencyInput
              id="pocket-emergency-input"
              value={emergency}
              onValueChange={(v) => edit(() => setEmergency(v))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pocket-savings-input">{t("pocketSavings")}</Label>
            <CurrencyInput
              id="pocket-savings-input"
              value={savings}
              onValueChange={(v) => edit(() => setSavings(v))}
            />
          </div>
          <div className="rounded-2xl border border-border bg-surface p-4" aria-live="polite">
            {excess > 0 ? (
              <p className="text-sm font-bold text-danger" data-testid="pocket-form-over">
                {t("pocketFormOver", { amount: mask(excess) })}
              </p>
            ) : (
              <p className="flex justify-between gap-3 text-sm font-bold">
                <span>{t("pocketFormLeft")}</span>
                <span data-testid="pocket-form-left">{preview ? mask(preview.monthly) : "—"}</span>
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t("planVirtualNote")}</p>
          <div className="sticky -bottom-6 -mx-6 -mb-6 flex gap-2 border-t border-border bg-card px-6 py-3">
            <Button
              type="button"
              variant="outline"
              className="h-12 min-w-0 flex-1 px-3"
              onClick={() => onOpenChange(false)}
            >
              {t("entryCancel")}
            </Button>
            <Button
              type="submit"
              className="h-12 min-w-0 flex-1 px-3"
              loading={saving}
              disabled={saving || !valid || excess > 0}
            >
              {saving ? t("profileSaving") : t("profileSave")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
