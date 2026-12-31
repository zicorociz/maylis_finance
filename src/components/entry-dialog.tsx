import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Landmark,
  Percent,
  Receipt,
  Plus,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CurrencyInput } from "@/components/currency-input";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { formatIDR, formatSignedIDR, todayISO, addAmounts } from "@/lib/money";
import {
  createCategory,
  createTransaction,
  createTransfer,
  entryFlavor,
  entryEffectOnAccount,
  friendlyError,
  getAccountBalance,
  readEntryPrefs,
  updateTransaction,
  updateTransfer,
  useAccounts,
  useCategories,
  useLedger,
  usePocketSummary,
  useRefreshMoney,
  writeEntryPrefs,
  type AccountBalance,
  type FeeKind,
  type LedgerEntry,
} from "@/lib/finance";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { useLabels } from "@/lib/labels";
import { usePrivacy, Money } from "@/lib/privacy";
import { PocketSourcePicker } from "@/components/pocket-source";
import { ErrorState, LoadingState } from "@/components/query-state";
import type { PocketSource } from "@/lib/pockets";

export type EntryMode =
  "expense" | "income" | "transfer" | "withdrawal" | "deposit" | "interest" | "fee";

type QuickAction = { type: "atm" | "topup"; label: string; labelHint: string; icon: typeof Plus };
type ModeCard = {
  value: EntryMode;
  label: TranslationKey;
  icon: typeof Plus;
  hint: TranslationKey;
};

const PRIMARY: ModeCard[] = [
  { value: "income", label: "entryIncome", icon: ArrowDownLeft, hint: "entryIncomeHint" },
  { value: "expense", label: "entryExpense", icon: ArrowUpRight, hint: "entryExpenseHint" },
  { value: "transfer", label: "entryTransfer", icon: ArrowLeftRight, hint: "entryTransferHint" },
];

const SECONDARY: ModeCard[] = [
  { value: "interest", label: "entryInterest", icon: Percent, hint: "entryInterestHint" },
  { value: "fee", label: "entryFee", icon: Receipt, hint: "entryFeeHint" },
];

const TITLE_KEY: Record<EntryMode, TranslationKey> = {
  expense: "entryExpense",
  income: "entryIncome",
  transfer: "entryTransfer",
  withdrawal: "entryWithdrawal",
  deposit: "entryDeposit",
  interest: "entryInterest",
  fee: "entryFee",
};

type FeePreset = { kind: FeeKind | null; amount: number | null; label: string };

const MOVEMENT: EntryMode[] = ["transfer", "withdrawal", "deposit"];

/** The fee channel follows the typed amount unless the member entered via a quick action. */
function inferFeeKind(
  value: number,
  quickKind: FeeKind | null,
  presets: FeePreset[],
): FeeKind | null {
  if (!(value > 0)) return null;
  if (quickKind) return quickKind;
  return (
    presets.find((p) => p.kind !== null && p.kind !== "other" && p.amount === value)?.kind ??
    "other"
  );
}

/** What a shortcut already knows; the member can still change everything. */
export type EntryPreset = {
  mode: "expense" | "income" | "transfer" | "atm" | "topup";
  amount?: number;
  pocket?: PocketSource;
  description?: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry?: LedgerEntry | null;
  defaultAccountId?: string;
  preset?: EntryPreset | undefined;
};

export function EntryDialog({ open, onOpenChange, entry, defaultAccountId, preset }: Props) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { categoryLabel } = useLabels();
  const titleOf = (m: EntryMode) => t(TITLE_KEY[m]);
  const refresh = useRefreshMoney();
  const accountsQuery = useAccounts(user?.id);
  const { data: accounts } = accountsQuery;
  const categoryQuery = useCategories();
  const { data: categories, refetch: refetchCategories } = categoryQuery;
  const { hidden } = usePrivacy();
  const requestId = useRef(crypto.randomUUID());
  const [formError, setFormError] = useState("");
  const editing = Boolean(entry);

  const active = useMemo(() => (accounts ?? []).filter((a) => a.is_active), [accounts]);
  const cashAccounts = useMemo(() => active.filter((a) => a.type === "cash"), [active]);
  const nonCashAccounts = useMemo(() => active.filter((a) => a.type !== "cash"), [active]);
  const ewalletAccounts = useMemo(() => active.filter((a) => a.type === "ewallet"), [active]);

  const [mode, setMode] = useState<EntryMode | null>(null);
  const [accountId, setAccountId] = useState("");
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState(0);
  const [fee, setFee] = useState(0);
  const [feeKind, setFeeKind] = useState<FeeKind | null>(null);
  const [quickKind, setQuickKind] = useState<FeeKind | null>(null);
  const [tax, setTax] = useState(0);
  const [categoryId, setCategoryId] = useState<string>("");
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [pocket, setPocket] = useState<PocketSource>("bulanan");
  const [emergencyOk, setEmergencyOk] = useState(false);
  const presetApplied = useRef(false);
  const pockets = usePocketSummary(open ? user?.id : undefined).data;
  const [newCategory, setNewCategory] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);

  const QUICK_ACTIONS: QuickAction[] = useMemo(
    () => [
      { type: "atm", label: t("atmWithdrawal"), labelHint: t("atmWithdrawalHint"), icon: Banknote },
      { type: "topup", label: t("ewalletTopup"), labelHint: t("ewalletTopupHint"), icon: Landmark },
    ],
    [t],
  );

  // Reset / hydrate every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    requestId.current = crypto.randomUUID();
    setFormError("");
    const prefs = readEntryPrefs(user?.id);
    const preferred =
      defaultAccountId ??
      (prefs.lastAccountId && active.some((a) => a.account_id === prefs.lastAccountId)
        ? prefs.lastAccountId
        : undefined) ??
      active[0]?.account_id ??
      "";

    if (entry) {
      const flavor = entryFlavor(entry, accounts);
      setMode(flavor as EntryMode);
      setAccountId(entry.accountId ?? preferred);
      setFromId(entry.fromAccountId ?? preferred);
      setToId(entry.toAccountId ?? "");
      setAmount(entry.amount);
      setFee(entry.fee);
      setFeeKind((entry.feeKind as FeeKind | null | undefined) ?? null);
      setQuickKind(null);
      setTax(entry.tax ?? 0);
      setCategoryId(entry.categoryId ?? "");
      setDate(entry.date);
      setDescription(entry.description ?? "");
    } else {
      setMode(null);
      setAccountId(preferred);
      setFromId(preferred);
      setToId("");
      setAmount(0);
      setFee(0);
      setFeeKind(null);
      setQuickKind(null);
      setTax(0);
      setCategoryId("");
      setDate(todayISO());
      setDescription("");
    }
    setPocket(entry?.pocket ?? "bulanan");
    setEmergencyOk(entry?.pocket === "darurat");
    presetApplied.current = false;
    setNewCategory("");
    setAddingCategory(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry, defaultAccountId]);

  // Apply a shortcut once per opening, as soon as the accounts it needs are loaded.
  useEffect(() => {
    if (!open || entry || !preset || presetApplied.current || active.length === 0) return;
    presetApplied.current = true;
    if (preset.mode === "atm" || preset.mode === "topup") pickQuick(preset.mode);
    else pickMode(preset.mode);
    if (preset.amount) setAmount(preset.amount);
    if (preset.pocket) setPocket(preset.pocket);
    if (preset.description) setDescription(preset.description);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry, preset, active]);

  const categoryType: "income" | "expense" =
    mode === "income" || mode === "interest" ? "income" : "expense";

  const visibleCategories = useMemo(
    () => (categories ?? []).filter((c) => c.type === categoryType),
    [categories, categoryType],
  );

  const autoCategoryName = mode === "interest" ? "Interest" : mode === "fee" ? "Bank Fee" : null;

  // Pick sensible defaults as soon as a mode is chosen.
  function pickMode(next: EntryMode, opts?: { feeKind?: FeeKind | null; toId?: string }) {
    setMode(next);
    setFeeKind(null);
    setQuickKind(opts?.feeKind ?? null);
    setTax(0);
    const prefs = readEntryPrefs(user?.id);
    if (next === "withdrawal") {
      setFromId(nonCashAccounts[0]?.account_id ?? "");
      setToId(cashAccounts[0]?.account_id ?? "");
    } else if (next === "deposit") {
      setFromId(cashAccounts[0]?.account_id ?? "");
      setToId(nonCashAccounts[0]?.account_id ?? "");
    } else if (next === "transfer") {
      const first =
        active.find((a) => a.account_id === prefs.lastAccountId)?.account_id ??
        active[0]?.account_id ??
        "";
      setFromId(first);
      const defaultTo = opts?.toId ?? active.find((a) => a.account_id !== first)?.account_id ?? "";
      setToId(defaultTo);
    } else {
      setAccountId(
        active.find((a) => a.account_id === (defaultAccountId ?? prefs.lastAccountId))
          ?.account_id ??
          active[0]?.account_id ??
          "",
      );
      if (next === "expense") setCategoryId(prefs.lastExpenseCategoryId ?? "");
      if (next === "income") setCategoryId(prefs.lastIncomeCategoryId ?? "");
    }
  }

  function pickQuick(type: "atm" | "topup") {
    if (type === "atm") {
      pickMode("withdrawal", { feeKind: "atm" });
    } else {
      const ewallet = ewalletAccounts[0]?.account_id ?? undefined;
      pickMode("transfer", { feeKind: "topup", ...(ewallet ? { toId: ewallet } : {}) });
    }
  }

  async function addCategory() {
    const name = newCategory.trim();
    if (!user || !name) return;
    setAddingCategory(true);
    try {
      const created = await createCategory(user.id, name, categoryType);
      await refetchCategories();
      setCategoryId(created.id);
      setNewCategory("");
      toast.success(t("entryCategoryAdded"));
    } catch (error) {
      toast.error(friendlyError(error, t("entryCategoryFailed")));
    } finally {
      setAddingCategory(false);
    }
  }

  const isMovement = mode ? MOVEMENT.includes(mode) : false;

  // Double-fee check: warn when recording a 'fee' transaction if a transfer fee already exists that day
  const feeCheckLedger = useLedger(mode === "fee" && accountId && date ? user?.id : undefined, {
    accountId,
    from: date,
    to: date,
    type: "transfer",
    limit: 10,
  });
  const hasFeeOnSameDay = feeCheckLedger.data?.some((e) => e.fee > 0) ?? false;

  const feePresets: FeePreset[] =
    mode === "withdrawal"
      ? [
          { kind: null, amount: 0, label: t("feePresetFree") },
          { kind: "atm", amount: 7500, label: `${t("feePresetAtm")} Rp7.500` },
          { kind: "other", amount: null, label: t("feePresetOther") },
        ]
      : [
          { kind: null, amount: 0, label: t("feePresetFree") },
          { kind: "bi_fast", amount: 2500, label: `${t("feePresetBiFast")} Rp2.500` },
          { kind: "online", amount: 6500, label: `${t("feePresetOnline")} Rp6.500` },
          { kind: "other", amount: null, label: t("feePresetOther") },
        ];
  function onFeeChange(value: number) {
    setFee(value);
    setFeeKind(inferFeeKind(value, quickKind, feePresets));
  }
  // Without pockets there is nothing to choose: everything is monthly money.
  const choosesPocket =
    mode === "expense" &&
    pockets !== undefined &&
    (pockets.configured || (entry?.pocket ?? "bulanan") !== "bulanan");
  const missingAccounts = isMovement && (!fromId || !toId || fromId === toId);

  const sourceBalance = isMovement
    ? getAccountBalance(accounts, fromId)
    : getAccountBalance(accounts, accountId);
  const oldEffect = entry ? entryEffectOnAccount(entry, isMovement ? fromId : accountId) : 0;
  const availableAfterReversal =
    sourceBalance === undefined ? undefined : sourceBalance - oldEffect;
  const sourceShort =
    isMovement &&
    availableAfterReversal !== undefined &&
    amount > 0 &&
    Math.round((amount + fee) * 100) > Math.round(availableAfterReversal * 100);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !mode) return;
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error(t("entryErrAmount"));
      return;
    }
    if (!Number.isFinite(fee) || fee < 0) {
      toast.error(t("entryErrFee"));
      return;
    }
    if (isMovement) {
      if (!fromId || !toId) {
        toast.error(t("entryErrBothAccounts"));
        return;
      }
      if (fromId === toId) {
        toast.error(t("entryErrDifferent"));
        return;
      }
      if (sourceShort) {
        toast.error(t("entryInsufficient"));
        return;
      }
    } else {
      if (!accountId) {
        toast.error(t("entryErrAccount"));
        return;
      }
      if ((mode === "expense" || mode === "income") && !categoryId) {
        toast.error(t("entryErrCategory"));
        return;
      }
    }

    setFormError("");
    if (choosesPocket && pocket === "darurat" && !emergencyOk) {
      setFormError(t("sourceConfirmFirst"));
      return;
    }
    if (!date || date > todayISO()) {
      setFormError(t("entryErrDate"));
      return;
    }
    setSaving(true);
    try {
      if (isMovement) {
        const payload = {
          fromAccountId: fromId,
          toAccountId: toId,
          amount,
          fee,
          date,
          description: description.trim() || null,
          feeKind: fee > 0 ? (feeKind ?? inferFeeKind(fee, quickKind, feePresets)) : null,
        };
        if (entry) await updateTransfer(entry.id, payload);
        else await createTransfer(payload, requestId.current);
        writeEntryPrefs(user?.id, { lastAccountId: fromId });
      } else {
        const auto = autoCategoryName
          ? ((categories ?? []).find((c) => c.name === autoCategoryName && c.type === categoryType)
              ?.id ?? null)
          : null;
        const resolvedCategory = categoryId || auto;
        const payload = {
          accountId,
          type: mode as "income" | "expense" | "interest" | "fee",
          amount,
          fee,
          categoryId: resolvedCategory,
          date,
          description: description.trim() || null,
          ...(mode === "interest" && tax > 0 ? { tax } : {}),
          ...(choosesPocket ? { pocket } : {}),
        };
        if (entry) await updateTransaction(entry.id, payload);
        else await createTransaction(payload, requestId.current);
        writeEntryPrefs(user?.id, {
          lastAccountId: accountId,
          ...(mode === "expense" && resolvedCategory
            ? { lastExpenseCategoryId: resolvedCategory }
            : {}),
          ...(mode === "income" && resolvedCategory
            ? { lastIncomeCategoryId: resolvedCategory }
            : {}),
        });
      }
      const refreshed = await refresh();
      if (refreshed) toast.success(editing ? t("entrySavedChanges") : t("entrySaved"));
      else toast.warning(t("entrySavedStale"));
      onOpenChange(false);
    } catch (error) {
      setFormError(friendlyError(error));
    } finally {
      setSaving(false);
    }
  }

  const accountLabel = (a: AccountBalance) =>
    `${a.name} · ${hidden ? "••••••" : formatIDR(a.balance)}`;
  const nameOf = (id: string) => active.find((a) => a.account_id === id)?.name ?? "—";

  const fromOptions =
    mode === "withdrawal" ? nonCashAccounts : mode === "deposit" ? cashAccounts : active;
  const toOptions =
    mode === "withdrawal" ? cashAccounts : mode === "deposit" ? nonCashAccounts : active;

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("entryEditTitle", { type: titleOf(mode ?? "expense").toLowerCase() })
              : mode
                ? titleOf(mode)
                : t("entryWhatHappened")}
          </DialogTitle>
          <DialogDescription>
            {mode
              ? isMovement
                ? t("entryMovementDesc")
                : t("entryRecordDesc")
              : t("entryPickWhat")}
          </DialogDescription>
        </DialogHeader>

        {accountsQuery.isError || categoryQuery.isError ? (
          <ErrorState
            title={t("entryLoadError")}
            retry={() => {
              void accountsQuery.refetch();
              void categoryQuery.refetch();
            }}
          />
        ) : accountsQuery.isPending || categoryQuery.isPending ? (
          <LoadingState />
        ) : active.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">{t("entryAddAccountFirst")}</p>
        ) : !mode ? (
          <div className="space-y-3 pb-1">
            <div className="grid gap-2">
              {PRIMARY.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => pickMode(item.value)}
                  className="flex items-center gap-3 rounded-xl border border-border p-4 text-left transition-colors hover:border-primary/50 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
                    <item.icon className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{t(item.label)}</span>
                    <span className="block text-xs text-muted-foreground">{t(item.hint)}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {SECONDARY.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => pickMode(item.value)}
                  className="flex items-center gap-3 rounded-xl border border-dashed border-border p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <item.icon className="size-4 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{t(item.label)}</span>
                    <span className="block text-xs text-muted-foreground">{t(item.hint)}</span>
                  </span>
                </button>
              ))}
              {QUICK_ACTIONS.map((qa) => (
                <button
                  key={qa.type}
                  type="button"
                  onClick={() => pickQuick(qa.type)}
                  className="flex items-center gap-3 rounded-xl border border-dashed border-border p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <qa.icon className="size-4 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{qa.label}</span>
                    <span className="block text-xs text-muted-foreground">{qa.labelHint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {formError && (
              <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
                {formError}
              </p>
            )}
            {!editing ? (
              <button
                type="button"
                onClick={() => setMode(null)}
                className="text-xs font-medium text-brand underline underline-offset-2"
              >
                {t("entryChangeType")}
              </button>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="entry-amount" className="text-base">
                {t("entryAmount")}
              </Label>
              <CurrencyInput
                id="entry-amount"
                value={amount}
                onValueChange={setAmount}
                className="!h-14 !text-2xl font-semibold"
              />
            </div>

            {isMovement ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="entry-from">
                    {mode === "withdrawal" ? t("entryWithdrawFrom") : t("entryFromAccount")}
                  </Label>
                  <Select value={fromId} onValueChange={setFromId}>
                    <SelectTrigger id="entry-from" className="!h-11 text-base">
                      <SelectValue placeholder={t("entrySelect")} />
                    </SelectTrigger>
                    <SelectContent>
                      {fromOptions.map((a) => (
                        <SelectItem key={a.account_id} value={a.account_id!}>
                          {accountLabel(a)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="entry-to">
                    {mode === "withdrawal" ? t("entryCashGoesTo") : t("entryToAccount")}
                  </Label>
                  <Select value={toId} onValueChange={setToId}>
                    <SelectTrigger id="entry-to" className="!h-11 text-base">
                      <SelectValue placeholder={t("entrySelect")} />
                    </SelectTrigger>
                    <SelectContent>
                      {toOptions
                        .filter((a) => a.account_id !== fromId)
                        .map((a) => (
                          <SelectItem key={a.account_id} value={a.account_id!}>
                            {accountLabel(a)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="entry-account">
                  {mode === "income" || mode === "interest"
                    ? t("entryToAccount")
                    : t("entryFromAccount")}
                </Label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger id="entry-account" className="!h-11 text-base">
                    <SelectValue placeholder={t("entrySelect")} />
                  </SelectTrigger>
                  <SelectContent>
                    {active.map((a) => (
                      <SelectItem key={a.account_id} value={a.account_id!}>
                        {accountLabel(a)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {mode === "expense" || mode === "income" ? (
              <div className="space-y-2">
                <Label htmlFor="entry-category">{t("entryCategory")}</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger id="entry-category" className="!h-11 text-base">
                    <SelectValue placeholder={t("entryChooseCategory")} />
                  </SelectTrigger>
                  <SelectContent>
                    {visibleCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {categoryLabel(c.name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <details className="pt-1">
                  <summary className="cursor-pointer py-2 text-xs font-medium text-brand">
                    {t("entryAddCategory")}
                  </summary>
                  <div className="mt-2 flex gap-2">
                    <Input
                      aria-label={t("entryNewCategoryName")}
                      className="h-10 text-sm"
                      placeholder={t("entryOwnCategory")}
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void addCategory();
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 shrink-0"
                      disabled={!newCategory.trim() || addingCategory}
                      onClick={() => void addCategory()}
                    >
                      <Plus className="size-4" /> {t("entryAddButton")}
                    </Button>
                  </div>
                </details>
              </div>
            ) : null}

            {choosesPocket && pockets && (
              <PocketSourcePicker
                summary={pockets}
                original={entry ?? null}
                amount={amount}
                fee={fee}
                value={pocket}
                onChange={(next) => {
                  setPocket(next);
                  setEmergencyOk(false);
                }}
                confirmed={emergencyOk}
                onConfirm={setEmergencyOk}
              />
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="entry-fee">
                  {mode === "withdrawal"
                    ? t("entryAtmFee")
                    : isMovement
                      ? t("entryTransferFee")
                      : t("entryExtraFee")}
                </Label>
                <CurrencyInput id="entry-fee" value={fee} onValueChange={onFeeChange} />
                {isMovement && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {feePresets.map((preset) => {
                      const isActive =
                        preset.kind === null
                          ? fee === 0
                          : preset.amount === null
                            ? fee > 0 && feeKind === preset.kind
                            : fee === preset.amount && feeKind === preset.kind;
                      return (
                        <button
                          key={preset.kind ?? "free"}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => {
                            setQuickKind(null);
                            if (preset.amount !== null) setFee(preset.amount);
                            setFeeKind(preset.amount === 0 ? null : preset.kind);
                          }}
                          className={cn(
                            "min-h-8 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                            isActive
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-input bg-card hover:bg-muted",
                          )}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="entry-date">{t("entryDate")}</Label>
                <Input
                  id="entry-date"
                  type="date"
                  max={todayISO()}
                  min="1900-01-01"
                  className="h-11 text-base"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </div>

            {mode === "interest" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="entry-tax">{t("interestTaxLabel")}</Label>
                  <button
                    type="button"
                    className="text-xs font-medium text-brand underline underline-offset-2"
                    onClick={() => setTax(Math.round(amount * 0.2 * 100) / 100)}
                  >
                    {t("interestTaxPct")}
                  </button>
                </div>
                <CurrencyInput id="entry-tax" value={tax} onValueChange={setTax} />
              </div>
            )}

            {mode === "fee" && hasFeeOnSameDay && (
              <p role="alert" className="rounded-xl bg-warning p-3 text-xs text-warning-foreground">
                {t("doubleFeeWarning")}
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="entry-desc">{t("entryNote")}</Label>
              <Input
                id="entry-desc"
                className="h-11 text-base"
                placeholder={t("entryNotePlaceholder")}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {hidden && <p className="text-xs text-muted-foreground">{t("entryPrivacyNote")}</p>}
            {missingAccounts && !toId ? (
              <p role="status" className="text-xs font-bold text-danger">
                {t("entryChooseDestination")}
              </p>
            ) : null}
            {/* Review summary */}
            <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("entryReview", { type: titleOf(mode).toLowerCase() })}
              </p>
              {isMovement ? (
                <dl className="space-y-1">
                  <Row label={t("entryRoute")} value={`${nameOf(fromId)} → ${nameOf(toId)}`} />
                  <Row
                    label={mode === "withdrawal" ? t("entryCashReceived") : t("entryAmount")}
                    value={formatIDR(amount)}
                  />
                  <Row label={t("entryFeeRow")} value={formatIDR(fee)} />
                  <Row
                    label={t("entryReduction", { name: nameOf(fromId) })}
                    value={formatIDR(addAmounts(amount, fee))}
                  />
                  <Row
                    label={t("entryIncrease", { name: nameOf(toId) })}
                    value={formatIDR(amount)}
                  />
                  <Row
                    label={mode === "withdrawal" ? t("entryActualLost") : t("entryTotalImpact")}
                    value={fee > 0 ? `−${formatIDR(fee)}` : t("entryUnchanged")}
                    strong
                  />
                </dl>
              ) : (
                <dl className="space-y-1">
                  <Row label={t("entryAccountRow")} value={nameOf(accountId)} />
                  <Row label={t("entryAmount")} value={formatIDR(amount)} />
                  {mode === "interest" && tax > 0 && (
                    <Row label={t("interestTaxLabel")} value={`−${formatIDR(tax)}`} />
                  )}
                  <Row label={t("entryFeeRow")} value={formatIDR(fee)} />
                  <Row
                    label={
                      mode === "interest" && tax > 0 ? t("netReceived") : t("entryTotalImpact")
                    }
                    value={
                      mode === "income" || mode === "interest"
                        ? formatSignedIDR(addAmounts(amount, -fee, -tax))
                        : formatSignedIDR(-addAmounts(amount, fee))
                    }
                    strong
                  />
                </dl>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                {t("entrySourceBalance")} <Money value={sourceBalance} />
              </p>
              {sourceShort ? (
                <p role="alert" className="mt-1 text-xs font-medium text-danger">
                  {t("entryInsufficient")}
                </p>
              ) : null}
            </div>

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
                disabled={
                  saving || !Number.isFinite(amount) || !Number.isFinite(fee) || missingAccounts
                }
              >
                {saving
                  ? t("entrySaving")
                  : editing
                    ? t("entrySaveChanges")
                    : t("entrySaveType", { type: titleOf(mode).toLowerCase() })}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("tabular-nums", strong ? "text-sm font-semibold" : "text-sm")}>{value}</dd>
    </div>
  );
}
