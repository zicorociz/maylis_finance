import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Info } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CurrencyInput } from "@/components/currency-input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  ACCOUNT_TYPE_LABEL,
  INSTITUTIONS,
  createAccount,
  friendlyError,
  manageFeeSchedule,
  updateAccount,
  useAccounts,
  useRefreshMoney,
  type AccountBalance,
  type AccountType,
} from "@/lib/finance";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { todayISO } from "@/lib/money";
import { FREE_ACCOUNT_LIMIT, isPro, useProfile } from "@/lib/profile";
import { UpgradeCard } from "@/components/upgrade-card";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account?: AccountBalance | null;
  onSaved?: () => Promise<void> | void;
};

const TYPE_KEY: Record<AccountType, TranslationKey> = {
  bank: "accTypeBank",
  ewallet: "accTypeEwallet",
  cash: "accTypeCash",
  other: "accTypeOther",
};

const EMPTY = {
  name: "",
  institution: "",
  type: "bank" as AccountType,
  initialBalance: 0,
  openingDate: todayISO(),
  interestEnabled: false,
  interestRate: "",
  adminFee: 0,
  notes: "",
};

export function AccountDialog({ open, onOpenChange, account, onSaved }: Props) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const refresh = useRefreshMoney();
  const [form, setForm] = useState(EMPTY);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const editing = Boolean(account);
  const profile = useProfile(user?.id);
  const accountList = useAccounts(user?.id);
  // PostgreSQL enforces the plan; this only explains it. Unknown plan never blocks the form.
  const planKnown = profile.data !== undefined;
  const pro = isPro(profile.data);
  const atLimit =
    !editing && planKnown && !pro && (accountList.data?.length ?? 0) >= FREE_ACCOUNT_LIMIT;
  const requestId = useRef(crypto.randomUUID());
  const scheduleRequestId = useRef(crypto.randomUUID());

  // Fee schedule state
  const [feeAmount, setFeeAmount] = useState(0);
  const [feeDayOfMonth, setFeeDayOfMonth] = useState(1);
  const [feeWaiveBalance, setFeeWaiveBalance] = useState("");
  const [feeLabel, setFeeLabel] = useState("");
  const [feeStartThisMonth, setFeeStartThisMonth] = useState(false);
  const [existingScheduleId, setExistingScheduleId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAdvanced(false);
    requestId.current = crypto.randomUUID();
    scheduleRequestId.current = crypto.randomUUID();
    // Reset fee schedule state
    setFeeAmount(0);
    setFeeDayOfMonth(1);
    setFeeWaiveBalance("");
    setFeeLabel("");
    setFeeStartThisMonth(false);
    setExistingScheduleId(null);
    if (account) {
      setForm({
        name: account.name ?? "",
        institution: account.institution_name ?? "",
        type: (account.type as AccountType) ?? "bank",
        initialBalance: account.initial_balance,
        openingDate: account.opening_date,
        interestEnabled: Boolean(account.interest_enabled),
        interestRate: account.interest_rate == null ? "" : String(account.interest_rate),
        adminFee: Number(account.admin_fee ?? 0),
        notes: account.notes ?? "",
      });
      // Load active fee schedule if editing
      if (user) {
        supabase
          .from("account_fee_schedules")
          .select("*")
          .eq("user_id", user.id)
          .eq("account_id", account.account_id!)
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
          .then(({ data }) => {
            if (data) {
              setFeeAmount(Number(data.amount));
              setFeeDayOfMonth(data.day_of_month);
              setFeeWaiveBalance(
                data.waive_min_balance != null ? String(data.waive_min_balance) : "",
              );
              setFeeLabel(data.label);
              setExistingScheduleId(data.id);
            }
          });
      }
    } else {
      setForm(EMPTY);
    }
  }, [open, account, user]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user || saving) return;
    if (
      ![form.initialBalance, form.adminFee].every(Number.isFinite) ||
      form.initialBalance < 0 ||
      form.adminFee < 0
    ) {
      toast.error(t("accErrAmounts"));
      return;
    }
    if (!form.name.trim()) {
      toast.error(t("accErrName"));
      return;
    }
    const rate = form.interestRate.trim() === "" ? null : Number(form.interestRate);
    if (rate !== null && (Number.isNaN(rate) || rate < 0)) {
      toast.error(t("accErrRate"));
      return;
    }

    const payload = {
      name: form.name.trim(),
      institution_name: form.institution.trim() || null,
      type: form.type,
      initial_balance: form.initialBalance,
      opening_date: form.openingDate,
      interest_enabled: form.interestEnabled,
      interest_rate: form.interestEnabled ? rate : null,
      admin_fee: form.adminFee,
      notes: form.notes.trim() || null,
    };

    // Validate fee day
    if (
      feeAmount > 0 &&
      (feeDayOfMonth < 1 || feeDayOfMonth > 31 || !Number.isInteger(feeDayOfMonth))
    ) {
      toast.error(t("accErrDay"));
      return;
    }
    const waiveBalance = feeWaiveBalance.trim()
      ? Number(feeWaiveBalance.trim().replace(",", "."))
      : null;
    if (waiveBalance !== null && (!Number.isFinite(waiveBalance) || waiveBalance < 0)) {
      toast.error(t("accErrWaive"));
      return;
    }

    setSaving(true);
    try {
      let savedAccountId: string | null = account?.account_id ?? null;
      if (account) {
        await updateAccount(account.account_id!, payload);
      } else {
        savedAccountId = await createAccount(user.id, payload, requestId.current);
      }

      // Save fee schedule
      if (savedAccountId) {
        if (feeAmount > 0) {
          const feePayload = {
            accountId: savedAccountId,
            amount: feeAmount,
            dayOfMonth: feeDayOfMonth,
            waiveMinBalance: waiveBalance,
            label: feeLabel.trim() || t("adminFeeDefaultLabel"),
            startThisMonth: feeStartThisMonth,
          };
          if (existingScheduleId) {
            await manageFeeSchedule("update", feePayload, existingScheduleId);
          } else {
            await manageFeeSchedule("create", feePayload, undefined, scheduleRequestId.current);
          }
        } else if (existingScheduleId) {
          await manageFeeSchedule("deactivate", {}, existingScheduleId);
        }
      }

      const refreshed = await refresh();
      if (refreshed) toast.success(editing ? t("accUpdated") : t("accAdded"));
      else toast.warning(t("accSavedStale"));
      onOpenChange(false);
      await onSaved?.();
    } catch (error) {
      toast.error(friendlyError(error, t("accSaveFailed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? t("accEditTitle") : t("accAddTitle")}</DialogTitle>
          <DialogDescription>{editing ? t("accEditDesc") : t("accAddDesc")}</DialogDescription>
        </DialogHeader>

        {atLimit ? (
          <div className="space-y-4" data-testid="account-limit">
            <UpgradeCard reason={t("proAccountLimit")} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => onOpenChange(false)}
              >
                {t("entryCancel")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="acc-name">{t("accName")}</Label>
              <Input
                id="acc-name"
                className="h-11 text-base"
                placeholder={t("accNamePlaceholder")}
                maxLength={60}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="acc-inst">{t("accInstitution")}</Label>
              <Input
                id="acc-inst"
                list="institution-list"
                className="h-11 text-base"
                placeholder="Jago"
                value={form.institution}
                onChange={(e) => setForm((f) => ({ ...f, institution: e.target.value }))}
              />
              <datalist id="institution-list">
                {INSTITUTIONS.map((i) => (
                  <option key={i} value={i} />
                ))}
              </datalist>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("accType")}</Label>
                <Select
                  disabled={Boolean(account?.history_locked)}
                  value={form.type}
                  onValueChange={(v) => setForm((f) => ({ ...f, type: v as AccountType }))}
                >
                  <SelectTrigger className="!h-11 text-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ACCOUNT_TYPE_LABEL) as AccountType[]).map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {t(TYPE_KEY[kind])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="acc-initial">{t("accStartingBalance")}</Label>
                <CurrencyInput
                  id="acc-initial"
                  disabled={Boolean(account?.history_locked)}
                  value={form.initialBalance}
                  onValueChange={(v) => setForm((f) => ({ ...f, initialBalance: v }))}
                />
                <p className="text-xs text-muted-foreground">{t("accStartingHint")}</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="acc-opening">{t("accOpeningDate")}</Label>
              <Input
                id="acc-opening"
                type="date"
                value={form.openingDate}
                min="1900-01-01"
                max={todayISO()}
                disabled={Boolean(account?.history_locked)}
                onChange={(e) => setForm((f) => ({ ...f, openingDate: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">{t("accOpeningHint")}</p>
            </div>
            {account?.history_locked && (
              <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                {t("accReconcileHint")}
              </p>
            )}
            {planKnown && !pro ? (
              <UpgradeCard compact reason={t("proAdminLocked")} />
            ) : (
              <div className="space-y-3 rounded-lg border border-border p-3">
                <p className="text-sm font-semibold">{t("adminFeeSchedule")}</p>
                <p className="text-xs text-muted-foreground">{t("adminFeeSectionHint")}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="acc-fee-amount">{t("adminFeeAmount")}</Label>
                    <CurrencyInput
                      id="acc-fee-amount"
                      value={feeAmount}
                      onValueChange={setFeeAmount}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="acc-fee-day">{t("adminFeeDay")}</Label>
                    <input
                      id="acc-fee-day"
                      type="number"
                      min={1}
                      max={31}
                      className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      value={feeDayOfMonth}
                      onChange={(e) =>
                        setFeeDayOfMonth(Math.min(31, Math.max(1, Number(e.target.value) || 1)))
                      }
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="acc-fee-waive">{t("adminFeeWaiveLabel")}</Label>
                  <CurrencyInput
                    id="acc-fee-waive"
                    value={feeWaiveBalance === "" ? 0 : Number(feeWaiveBalance)}
                    onValueChange={(v) => setFeeWaiveBalance(v === 0 ? "" : String(v))}
                  />
                  <div className="flex items-start gap-1.5">
                    <Info className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                    <p className="text-xs text-muted-foreground">{t("adminFeeWaiveHint")}</p>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="acc-fee-label">{t("adminFeeLabel")}</Label>
                  <input
                    id="acc-fee-label"
                    type="text"
                    maxLength={60}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    value={feeLabel}
                    onChange={(e) => setFeeLabel(e.target.value)}
                  />
                </div>
                {feeAmount > 0 && feeDayOfMonth <= Number(todayISO().slice(8, 10)) && (
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 cursor-pointer rounded border-border"
                      checked={feeStartThisMonth}
                      onChange={(e) => setFeeStartThisMonth(e.target.checked)}
                    />
                    <span className="space-y-0.5">
                      <span className="block text-sm font-medium">{t("startThisMonth")}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t("startThisMonthHint")}
                      </span>
                    </span>
                  </label>
                )}
                {feeAmount === 0 && existingScheduleId && (
                  <p className="text-xs text-muted-foreground">{t("accFeeOffNote")}</p>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setAdvanced((a) => !a)}
              className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm font-medium"
            >
              {t("accAdvanced")}
              <ChevronDown
                className={`size-4 transition-transform ${advanced ? "rotate-180" : ""}`}
              />
            </button>

            {advanced ? (
              <div className="space-y-4 rounded-lg border border-border p-4">
                <div className="flex items-center justify-between gap-4">
                  <Label htmlFor="acc-interest" className="font-normal">
                    {t("accInterestEnabled")}
                  </Label>
                  <Switch
                    id="acc-interest"
                    checked={form.interestEnabled}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, interestEnabled: v }))}
                  />
                </div>
                {form.interestEnabled ? (
                  <div className="space-y-2">
                    <Label htmlFor="acc-rate">{t("accInterestRate")}</Label>
                    <Input
                      id="acc-rate"
                      inputMode="decimal"
                      className="h-11 text-base"
                      placeholder="3.5"
                      value={form.interestRate}
                      onChange={(e) => setForm((f) => ({ ...f, interestRate: e.target.value }))}
                    />
                  </div>
                ) : null}
                <div className="space-y-2">
                  <Label htmlFor="acc-notes">{t("accNotes")}</Label>
                  <Textarea
                    id="acc-notes"
                    rows={3}
                    value={form.notes}
                    onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>
              </div>
            ) : null}

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => onOpenChange(false)}
              >
                {t("entryCancel")}
              </Button>
              <Button type="submit" className="h-11" disabled={saving}>
                {saving ? t("accSaving") : editing ? t("accSaveChanges") : t("accAddTitle")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
