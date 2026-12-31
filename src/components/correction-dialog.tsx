import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Button } from "./ui/button";
import { CurrencyInput } from "./currency-input";
import {
  createCorrection,
  friendlyError,
  useRefreshMoney,
  type AccountBalance,
} from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { todayISO } from "@/lib/money";

/** Advanced path: a signed, dated correction typed by hand. Reconciliation is the normal path. */
export function CorrectionDialog({
  account,
  open,
  onOpenChange,
}: {
  account: AccountBalance;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const [amount, setAmount] = useState(0),
    [date, setDate] = useState(todayISO()),
    [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const key = useRef(crypto.randomUUID());
  const refresh = useRefreshMoney();
  useEffect(() => {
    if (open) {
      key.current = crypto.randomUUID();
      setAmount(0);
      setDate(todayISO());
      setReason("");
      setError("");
    }
  }, [open]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!Number.isFinite(amount) || amount === 0 || reason.trim().length < 3) {
      setError(t("corrErr"));
      return;
    }
    setSaving(true);
    try {
      await createCorrection(
        { accountId: account.account_id, amount, date, description: reason.trim() },
        key.current,
      );
      const synced = await refresh();
      if (synced) toast.success(t("corrOk"));
      else toast.warning(t("corrStale"));
      onOpenChange(false);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("corrTitle", { name: account.name })}</DialogTitle>
          <DialogDescription>{t("corrDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="correction-amount">{t("corrAmount")}</Label>
            <CurrencyInput
              id="correction-amount"
              value={amount}
              onValueChange={setAmount}
              allowNegative
            />
            <p className="text-xs text-muted-foreground">{t("corrAmountHint")}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="correction-date">{t("corrDate")}</Label>
            <Input
              id="correction-date"
              type="date"
              value={date}
              min={account.opening_date}
              max={todayISO()}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="correction-reason">{t("corrReason")}</Label>
            <Input
              id="correction-reason"
              maxLength={500}
              minLength={3}
              required
              value={reason}
              placeholder={t("corrReasonPlaceholder")}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" loading={saving} disabled={saving}>
            {saving ? t("corrSaving") : t("corrSubmit")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
