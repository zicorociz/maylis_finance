import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import { Button } from "./ui/button";
import { CurrencyInput } from "./currency-input";
import { UpgradeCard } from "./upgrade-card";
import type { DependentsProfile } from "@/lib/emergency-fund";
import {
  friendlyError,
  saveMoneyProfile,
  useRefreshMoney,
  type MoneyProfile,
  type PocketSummary,
} from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatDateID } from "@/lib/money";
import { spendingPeriod } from "@/lib/pockets";

type Form = {
  dependents: DependentsProfile | "";
  estimate: number;
  payday: string;
  multiplier: string;
  target: number;
};

function initialForm(p: PocketSummary["profile"]): Form {
  return {
    dependents: p?.dependents_profile ?? "",
    estimate: p?.manual_monthly_expense ?? 0,
    payday: p?.payday ? String(p.payday) : "",
    multiplier: p?.custom_multiplier ? String(p.custom_multiplier) : "",
    target: p?.manual_ef_target ?? 0,
  };
}

/** Pocket settings. Only changed values are sent; nothing here moves money. */
export function MoneyProfileSheet({
  summary,
  pro,
  open,
  onOpenChange,
}: {
  summary: PocketSummary;
  pro: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const refresh = useRefreshMoney();
  const [form, setForm] = useState<Form>(() => initialForm(summary.profile));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Reset only when the dialog opens, so a background refetch cannot discard what was typed.
  useEffect(() => {
    if (!open) return;
    setForm(initialForm(summary.profile));
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const period = spendingPeriod(summary.asOf, form.payday ? Number(form.payday) : null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    if (!Number.isFinite(form.estimate) || !Number.isFinite(form.target)) {
      setError(t("pocketFormInvalid"));
      return;
    }
    const before = initialForm(summary.profile);
    const patch: Partial<MoneyProfile> = {};
    if (form.dependents !== before.dependents) patch.dependents_profile = form.dependents || null;
    if (form.estimate !== before.estimate) patch.manual_monthly_expense = form.estimate || null;
    if (form.payday !== before.payday) patch.payday = form.payday ? Number(form.payday) : null;
    if (form.multiplier !== before.multiplier)
      patch.custom_multiplier = form.multiplier
        ? (Number(form.multiplier) as MoneyProfile["custom_multiplier"])
        : null;
    if (form.target !== before.target) patch.manual_ef_target = form.target || null;
    setSaving(true);
    try {
      if (Object.keys(patch).length) await saveMoneyProfile(patch);
      const synced = await refresh();
      if (synced) toast.success(t("profileSaved"));
      else toast.warning(t("entrySavedStale"));
      onOpenChange(false);
    } catch (e) {
      setError(friendlyError(e, t("profileErrSave")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("profileTitle")}</DialogTitle>
          <DialogDescription>{t("profileDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="plan-dependents">{t("profileDependents")}</Label>
            <select
              id="plan-dependents"
              className="native-select"
              value={form.dependents}
              onChange={(e) => set("dependents", e.target.value as Form["dependents"])}
            >
              <option value="">{t("profileDependentsUnset")}</option>
              <option value="single">{t("profileSingle")}</option>
              <option value="supporting">{t("profileSupporting")}</option>
              <option value="family">{t("profileFamily")}</option>
              <option value="irregular">{t("profileIrregular")}</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-estimate">{t("profileEstimate")}</Label>
            <CurrencyInput
              id="plan-estimate"
              value={form.estimate}
              onValueChange={(v) => set("estimate", v)}
            />
            <p className="text-xs text-muted-foreground">{t("profileEstimateHint")}</p>
          </div>
          {pro ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="plan-payday">{t("profilePayday")}</Label>
                <select
                  id="plan-payday"
                  className="native-select"
                  value={form.payday}
                  onChange={(e) => set("payday", e.target.value)}
                >
                  <option value="">{t("profilePaydayCalendar")}</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {t("profilePaydayDay", { n })}
                    </option>
                  ))}
                </select>
                <p className="text-xs font-semibold" data-testid="payday-preview">
                  {t("profilePaydayPreview", {
                    from: formatDateID(period.start),
                    to: formatDateID(period.end),
                    n: period.daysLeft,
                  })}
                </p>
                {Number(form.payday) > 28 && (
                  <p className="text-xs text-muted-foreground">{t("profilePaydayShort")}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-multiplier">{t("profileMultiplier")}</Label>
                <select
                  id="plan-multiplier"
                  className="native-select"
                  value={form.multiplier}
                  onChange={(e) => set("multiplier", e.target.value)}
                >
                  <option value="">{t("profileMultiplierAuto")}</option>
                  {[3, 6, 9, 12].map((n) => (
                    <option key={n} value={n}>
                      {n}×
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-target">{t("profileTarget")}</Label>
                <CurrencyInput
                  id="plan-target"
                  value={form.target}
                  onValueChange={(v) => set("target", v)}
                />
                <p className="text-xs text-muted-foreground">{t("profileTargetHint")}</p>
              </div>
            </>
          ) : (
            <UpgradeCard reason={t("profileProReason")} compact />
          )}
          <div className="sticky bottom-0 -mx-6 flex gap-2 border-t-2 border-black bg-white px-6 py-3">
            <Button
              type="button"
              variant="outline"
              className="h-12 min-w-0 flex-1 px-3"
              onClick={() => onOpenChange(false)}
            >
              {t("entryCancel")}
            </Button>
            <Button type="submit" className="h-12 min-w-0 flex-1 px-3" disabled={saving}>
              {saving ? t("profileSaving") : t("profileSave")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
