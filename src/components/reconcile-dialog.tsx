import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Button } from "./ui/button";
import { CurrencyInput } from "./currency-input";
import { useAuth } from "@/lib/auth";
import {
  friendlyError,
  reconcileAccount,
  useBalanceAsOf,
  useRefreshMoney,
  type AccountBalance,
  type ReconcileResult,
} from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { addAmounts, formatIDR, formatSignedIDR, todayISO } from "@/lib/money";

/**
 * Reconcile against the real m-banking balance. The browser only sends the figure the member
 * read; the server computes the Maylis balance and the gap, and records any correction.
 */
export function ReconcileDialog({
  account,
  open,
  onOpenChange,
  onManualCorrection,
}: {
  account: AccountBalance;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onManualCorrection?: () => void;
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const refresh = useRefreshMoney();
  const [statement, setStatement] = useState(0),
    [typed, setTyped] = useState(false),
    [date, setDate] = useState(todayISO()),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [result, setResult] = useState<ReconcileResult | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const dateOk = Boolean(date) && date >= account.opening_date && date <= todayISO();
  const preview = useBalanceAsOf(user?.id, account.account_id, date, open && dateOk && !result);

  useEffect(() => {
    if (!open) return;
    requestId.current = crypto.randomUUID();
    setStatement(0);
    setTyped(false);
    setDate(todayISO());
    setNote("");
    setError("");
    setResult(null);
  }, [open]);

  const maylis = preview.data;
  const gap =
    typed && maylis !== undefined && Number.isFinite(statement)
      ? addAmounts(statement, -maylis)
      : undefined;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || result) return;
    setError("");
    if (!typed || !Number.isFinite(statement) || statement < 0) {
      setError(t("reconErrAmount"));
      return;
    }
    if (!dateOk) {
      setError(t("reconErrDate"));
      return;
    }
    setSaving(true);
    try {
      const done = await reconcileAccount(
        {
          accountId: account.account_id,
          date,
          statementBalance: statement,
          note: note || null,
          expectedComputed: maylis ?? null,
        },
        requestId.current,
      );
      setResult(done);
      const synced = await refresh();
      if (synced) toast.success(t("reconToastOk"));
      else toast.warning(t("reconToastStale"));
    } catch (e) {
      setError(friendlyError(e));
      void preview.refetch();
    } finally {
      setSaving(false);
    }
  }

  const gapText =
    gap === undefined
      ? null
      : gap === 0
        ? t("reconGapNone")
        : gap > 0
          ? t("reconGapPositive", { amount: formatIDR(gap) })
          : t("reconGapNegative", { amount: formatIDR(Math.abs(gap)) });

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("reconTitle", { name: account.name })}</DialogTitle>
          <DialogDescription>{t("reconDesc")}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="space-y-4" data-testid="reconcile-result">
            <div className="rounded-2xl border border-border bg-surface p-4">
              <p className="text-base font-bold">
                {result.delta === 0
                  ? t("reconResultMatch")
                  : t("reconResultCorrection", { amount: formatSignedIDR(result.delta) })}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("reconResultDetail", {
                  computed: formatIDR(result.computedBalance),
                  statement: formatIDR(result.statementBalance),
                })}
              </p>
            </div>
            <Button className="h-12 w-full" onClick={() => onOpenChange(false)}>
              {t("reconDone")}
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {error && (
              <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="recon-statement" className="text-base">
                {t("reconStatementLabel")}
              </Label>
              <CurrencyInput
                id="recon-statement"
                value={statement}
                onValueChange={(v) => {
                  setStatement(v);
                  setTyped(true);
                }}
                className="!h-14 !text-2xl font-semibold"
              />
              <p className="text-xs text-muted-foreground">{t("reconStatementHint")}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="recon-date">{t("reconDateLabel")}</Label>
              <Input
                id="recon-date"
                type="date"
                className="h-11 text-base"
                value={date}
                min={account.opening_date}
                max={todayISO()}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="recon-note">{t("reconNoteLabel")}</Label>
              <Input
                id="recon-note"
                className="h-11 text-base"
                maxLength={200}
                value={note}
                placeholder={t("reconNotePlaceholder")}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div
              className="rounded-2xl border border-border bg-surface p-4 text-sm"
              data-testid="reconcile-preview"
              aria-live="polite"
            >
              <p className="flex items-baseline justify-between gap-3">
                <span className="text-xs text-muted-foreground">{t("reconMaylisBalance")}</span>
                <span className="font-bold tabular-nums">
                  {!dateOk
                    ? "—"
                    : preview.isError
                      ? "—"
                      : maylis === undefined
                        ? "…"
                        : formatIDR(maylis)}
                </span>
              </p>
              {gap !== undefined && (
                <p className="mt-1 flex items-baseline justify-between gap-3">
                  <span className="text-xs text-muted-foreground">{t("reconGapLabel")}</span>
                  <span className="font-bold tabular-nums" data-testid="reconcile-gap">
                    {gap === 0 ? formatIDR(0) : formatSignedIDR(gap)}
                  </span>
                </p>
              )}
              {preview.isPending && dateOk && (
                <p className="mt-2 text-xs text-muted-foreground">{t("reconPreviewLoading")}</p>
              )}
              {preview.isError && (
                <p role="alert" className="mt-2 text-xs font-bold text-danger">
                  {t("reconPreviewError")}
                </p>
              )}
              {gapText && <p className="mt-2 text-xs font-semibold">{gapText}</p>}
              {gap !== undefined && gap !== 0 && (
                <p className="mt-2 text-xs text-muted-foreground">{t("reconGapNote")}</p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{t("reconTrustNote")}</p>
            {onManualCorrection && (
              <button
                type="button"
                onClick={onManualCorrection}
                className="min-h-11 w-full text-center text-xs font-bold underline underline-offset-2"
              >
                {t("reconManualLink")}
              </button>
            )}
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
                disabled={saving || !typed || !dateOk || maylis === undefined}
              >
                {saving ? t("reconSaving") : t("reconSubmit")}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
