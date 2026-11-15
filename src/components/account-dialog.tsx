import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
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
import { useAuth } from "@/lib/auth";
import {
  ACCOUNT_TYPE_LABEL,
  INSTITUTIONS,
  createAccount,
  friendlyError,
  updateAccount,
  useRefreshMoney,
  type AccountBalance,
  type AccountType,
} from "@/lib/finance";

import { todayISO } from "@/lib/money";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account?: AccountBalance | null;
  onSaved?: () => Promise<void> | void;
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
  const refresh = useRefreshMoney();
  const [form, setForm] = useState(EMPTY);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const editing = Boolean(account);
  const requestId = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!open) return;
    setAdvanced(false);
    requestId.current = crypto.randomUUID();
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
    } else {
      setForm(EMPTY);
    }
  }, [open, account]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user || saving) return;
    if (
      ![form.initialBalance, form.adminFee].every(Number.isFinite) ||
      form.initialBalance < 0 ||
      form.adminFee < 0
    ) {
      toast.error("Enter valid, nonnegative amounts.");
      return;
    }
    if (!form.name.trim()) {
      toast.error("Enter an account name.");
      return;
    }
    const rate = form.interestRate.trim() === "" ? null : Number(form.interestRate);
    if (rate !== null && (Number.isNaN(rate) || rate < 0)) {
      toast.error("Enter a valid interest rate.");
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

    setSaving(true);
    try {
      if (account) {
        await updateAccount(account.account_id!, payload);
      } else {
        await createAccount(user.id, payload, requestId.current);
      }
      const refreshed = await refresh();
      if (refreshed) toast.success(editing ? "Account updated" : "Account added");
      else toast.warning("Account saved. Some data could not refresh; please retry loading.");
      onOpenChange(false);
      await onSaved?.();
    } catch (error) {
      toast.error(friendlyError(error, "Account could not be saved. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit account" : "Add account"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Account type and opening details are locked after the first entry."
              : "Tell Maylis where you keep your money."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="acc-name">Account name</Label>
            <Input
              id="acc-name"
              className="h-11 text-base"
              placeholder="Daily account"
              maxLength={60}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="acc-inst">Institution</Label>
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
              <Label>Account type</Label>
              <Select
                disabled={Boolean(account?.history_locked)}
                value={form.type}
                onValueChange={(v) => setForm((f) => ({ ...f, type: v as AccountType }))}
              >
                <SelectTrigger className="!h-11 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ACCOUNT_TYPE_LABEL) as AccountType[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {ACCOUNT_TYPE_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="acc-initial">Starting balance</Label>
              <CurrencyInput
                id="acc-initial"
                disabled={Boolean(account?.history_locked)}
                value={form.initialBalance}
                onValueChange={(v) => setForm((f) => ({ ...f, initialBalance: v }))}
              />
              <p className="text-xs text-muted-foreground">
                Money already in this account. Not counted as income.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="acc-opening">Opening date</Label>
            <Input
              id="acc-opening"
              type="date"
              value={form.openingDate}
              min="1900-01-01"
              max={todayISO()}
              disabled={Boolean(account?.history_locked)}
              onChange={(e) => setForm((f) => ({ ...f, openingDate: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">
              Your opening balance enters tracked wealth on this day. Entries must be on or after
              it.
            </p>
          </div>
          {account?.history_locked && (
            <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
              Need to reconcile a balance? Use a dated correction from this account’s detail page.
            </p>
          )}
          <button
            type="button"
            onClick={() => setAdvanced((a) => !a)}
            className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm font-medium"
          >
            Advanced settings
            <ChevronDown
              className={`size-4 transition-transform ${advanced ? "rotate-180" : ""}`}
            />
          </button>

          {advanced ? (
            <div className="space-y-4 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="acc-interest" className="font-normal">
                  Interest enabled
                </Label>
                <Switch
                  id="acc-interest"
                  checked={form.interestEnabled}
                  onCheckedChange={(v) => setForm((f) => ({ ...f, interestEnabled: v }))}
                />
              </div>
              {form.interestEnabled ? (
                <div className="space-y-2">
                  <Label htmlFor="acc-rate">Interest rate (% per year)</Label>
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
                <Label htmlFor="acc-fee">Monthly admin fee</Label>
                <CurrencyInput
                  id="acc-fee"
                  value={form.adminFee}
                  onValueChange={(v) => setForm((f) => ({ ...f, adminFee: v }))}
                />
                <p className="text-xs text-muted-foreground">
                  Reference only — fees are recorded manually as transactions.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="acc-notes">Notes</Label>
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
              Cancel
            </Button>
            <Button type="submit" className="h-11" disabled={saving}>
              {saving ? "Saving…" : editing ? "Save changes" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
