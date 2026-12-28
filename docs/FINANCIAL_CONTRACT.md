# Financial contract

## Authority and arithmetic

PostgreSQL owns financial validation and writes. `public.mutate_entry` handles transaction/transfer CRUD and permanent dated corrections; `public.manage_account` handles account lifecycle. Authenticated clients have SELECT access under RLS, but no direct financial table mutations. Old write RPCs have been dropped. `private.lock_member()` locks the caller's profile row and verifies active membership before reads/writes inside each mutation. Trusted entitlement changes lock that same row. Different members do not share a lock. Writers explicitly require READ COMMITTED and reject other caller isolation modes; they cannot silently validate against an old transaction snapshot after a lock wait.

All supplied amounts are finite, with at most two decimals; positive entry principal and nonnegative fees. A single entry/opening/reference admin fee is capped at **999,999,999,999.99 IDR**. The current owned-wealth cap is **9,000,000,000,000 IDR**. UI input permits a single dot OR comma decimal separator, with no grouping symbols, exponent notation or currency prefix. `12.34` and `12,34` mean twelve rupiah and 34 hundredths; `-500` is rejected for income/expense/transfer. Only a balance correction accepts a signed amount. Blank and malformed inputs are not transformed into valid money.

The TypeScript boundary converts valid values to integer cents, performs display additions in cents, and submits canonical decimal strings to RPC. SQL validates unconstrained NUMERIC before insertion into NUMERIC columns, so PostgreSQL's storage rounding cannot silently accept a third decimal. SQL returns dashboard and ledger monetary aggregates as decimal strings. Zod rejects missing, non-finite or unsafe-cent responses. An aggregate outside JavaScript's safe cent range is a data error, not an approximated amount or zero; unusually large lifetime turnover requires an expanded decimal presentation layer before support is promised.

## Time and account scope

- Booking is by DATE in **Asia/Jakarta (UTC+7)**. Creation timestamps retain their real instant and only break ledger-order ties.
- Booked dates must be 1900-01-01 through `public.book_today()`. Scheduled/planned money is not part of this release. An entry cannot predate its account's opening date.
- An opening becomes effective on `opening_date`, not at the beginning of all time. Before that date the account contributes zero.
- Every owned account, **active and archived**, participates in current wealth, historical endpoints, flows, fees, charts and reconciliation. Active is a choice for new entry, not a financial exclusion.
- Archived accounts remain readable. Restore before creating or editing entries into them. Deleting an entry is permitted subject to the same historical-balance checks; this supports correcting history without deleting the account.
- Account type is a stable historical classification after the first entry. A bank/wallet/other → cash transfer is a withdrawal; cash → noncash is a deposit. Both remain internal transfers.
- Account name/institution are current display labels. Renaming a label updates its presentation in history; it does not alter principal, fees or classification.

## Wealth effects

| Event | Account effect | Wealth / flow effect |
|---|---|---|
| Opening | +opening on effective date | Opening addition, never earned income |
| Income | +principal − additional fee | Income +principal; fee −fee |
| Expense | −principal − additional fee | Spending −principal; fee −fee |
| Interest | +principal − additional fee | Interest +principal; fee −fee |
| Bank/admin fee entry | −principal − additional fee | Both principal and additional fee are actual fees |
| Internal transfer | Source −principal −fee (or fee payer account −fee); destination +principal | Principal cancels; only fee reduces wealth |
| Interest with tax | +principal − fee − tax_amount | Interest +principal; fee −fee; tax_amount −tax |
| Dated correction | Signed amount | Separate adjustment, never disguised as income/spending |
| Archive/restore | No monetary effect | Historical and current totals unchanged |

Fee schedules (`account_fee_schedules`) post automatically once per session via `post_due_fees()`. An idempotent `fee_postings(schedule_id, period)` row ensures each calendar month is charged at most once regardless of how many times the app opens. A posted fee is a normal `type='fee'` transaction; deleting it sets its posting to `skipped` so the month is not recharged on the next open. `skip_fee_posting` marks a period skipped/waived without creating or reversing a transaction. The waive check uses the closing balance on the day before the charge date, not an average balance. Fees are included once. Category/day spending charts show expense principal only; fee details are separate. `cash_out` means noncash → cash principal, and `cash_in` means cash → noncash principal; neither changes wealth.

Transfer fees carry an optional channel tag (`fee_kind`: bi_fast, online, skn, rtgs, topup, atm, qris, other) and an optional fee payer account (`fee_account_id`). When `fee_account_id` is set, the fee reduces that account rather than the source; both accounts are checked by `assert_history`. Interest entries carry an optional `tax_amount` (PPh); it reduces the credited principal and is reported separately as `interest_tax` in the dashboard, never as a bank fee.

## Independent period reconciliation

For inclusive period `[from, through]`:

- Starting money = sum of account movements strictly before `from`.
- Ending money = sum of account movements on/before `through`.
- Current wealth = sum on/before today's Jakarta date, independently of the selected period.
- Operating change = income + interest − spending − bank/admin fees − transaction fees − transfer fees.
- Net financial change = operating change + openings effective inside the period + dated corrections inside the period.
- Reconciliation gap = independently calculated ending − starting − net financial change.

Endpoints read the normalized movement stream. Period flows independently aggregate the base transaction/transfer/account/correction tables. The dashboard never manufactures the ending value from starting plus flow. A regression deliberately replaces the endpoint view with incorrect data and verifies a **nonzero** gap. Response mapping verifies the server gap against the independently returned inputs and preserves a genuine disagreement for display.

A zero internal gap proves agreement between these independent computation paths. It does **not** prove completeness against a bank statement; this is a manual tracker. A missing manual entry must be recorded or reconciled explicitly.

## History and corrections

Opening balance, opening date and account type can be corrected before an account has entries, with an audit record. They lock permanently after the first ledger entry, even if entries are later deleted. Corrections after that point are signed, dated, reasoned entries. They cannot be edited/deleted; reverse an incorrect correction with another reasoned correction. Every mutation stores before/after state in a restricted private audit table.

An account with financial history cannot be deleted; archive instead. An unused account can be deleted with explicit UI confirmation that its opening balance will leave tracked wealth. The audit record retains its previous state. Account deletion is not a way to erase ledger rows.

For each change, SQL evaluates the daily closing balance on **every affected booked day**, including the effects of moving an entry to another account/date. No day may end below zero. Entries on the same day have no intraday ordering contract; a same-day inflow may fund a same-day outflow. This intentionally differs from bank transaction timestamps.

Create requests require a UUID idempotency key. The key is bound to member, operation and payload, and the result is stored transactionally. Retrying the same payload returns the same identifier; changing the payload rejects the request. The receipt remains after deletion, so replay cannot recreate a deleted effect. UI dialogs keep the key across an uncertain retry while open. A deliberately new dialog is a new operation. Two concurrent edits serialize but do not implement version-based conflict detection; the last valid edit wins and prior states remain in the audit log.

## Read and cache behavior

History filtering/search executes inside `ledger_page` before pagination. Cursor order is date, creation timestamp, ID, kind (descending). Search covers the full owned dataset, including descriptions, categories and accounts. Concurrent edits can change ordering; refresh restarts the result set. Pagination is not a long-lived database snapshot.

All financial mutations await invalidation/refetch of account balances, ledger, paginated history and every dashboard period. Inactive cached periods are marked stale and reload on use. A committed mutation followed by a failed refresh is reported as saved with a refresh warning, rather than being retried as a new write. API errors have retry views; unknown balances never render as zero.

## Reconciliation and the bank-fee leak report (Step 2)

`reconcile_account` compares a balance the member typed from their banking app with the balance the ledger computes **as of the same booked date** (end-of-day, Asia/Jakarta, all movements up to and including that date). If the gap is nonzero, the server inserts one permanent, signed `balance_adjustments` row and records an `account_reconciliations` row linked to it; a zero gap records only the check. The browser never computes the authoritative gap: it shows a server preview (`account_balance_as_of`) and sends it as `p_expected_computed`, so a ledger that changed in the meantime is rejected instead of silently adjusted.

- A reconciliation correction is **not income and not spending**. It changes the balance but is excluded from period flows, like any dated correction. Because it locks history, ordinary history rules and the non-negative end-of-day rule still apply to every affected day.
- A zero gap proves the typed figure equals the ledger. It is **not bank verification**: Maylis is not connected to any bank and the figure is user-entered. The UI says so.
- Reconciliations cannot be edited or deleted. Fix a wrong one with another reconciliation or a reasoned manual correction.
- Create requests use the standard UUID idempotency key and replay receipt.

`fee_leak_report` aggregates bank costs independently from the base tables over a requested range, optionally for one account: monthly admin postings, per-transaction fees and transfer fees (`fee_kind`), attributed to the charged account (`fee_account_id`, else the source account) and grouped by institution name (case-insensitive, falling back to the account name). Archived accounts are included. Interest tax (PPh) is reported separately and is **excluded** from the fee total. The projection uses the average of up to three complete months after the first month of data (`average_Nm`), otherwise month-to-date extrapolated (`month_to_date`); it is an estimate, never a ledger value. Response mapping rejects a report whose per-bank or per-kind sums do not equal its total.

## Plans: Free and Lifetime Pro (Step 3)

The plan is `public.profiles.plan` (`free` | `pro`). Browsers can read it but cannot write it: `profiles` has no write grant for API roles, and `public.grant_pro` is executable by `service_role` only. A grant is idempotent per unique `reference`, recorded in `private.plan_grants` (source `payment`, `manual` or `grandfather`), and a reference can never be reused for another member. Plans never change ledger rules, balances or history; they only gate features.

- **Free:** unlimited entries, transfers with fees, manual reconciliation, up to **3 accounts** (archived accounts count; deleting an unused account frees a slot). The fee-leak report returns only the current-month total with `locked: true` and no per-bank or per-channel detail and no projection. Automatic monthly admin-fee schedules cannot be created.
- **Pro:** unlimited accounts, automatic admin fees, the full fee-leak report with projection.
- The limits are database triggers (`accounts_free_limit`, `fee_schedules_pro_only`) and the `fee_leak_report` wrapper, so they hold for every client. The UI only explains them (`UpgradeCard`); an unknown plan never blocks a form, the server decides.
- Every profile that existed when migration `20261213000000_lifetime_pro.sql` ran was grandfathered to Pro with an audit record. Later signups start on Free.
- Payment: the browser never holds a payment secret and never sets a plan. `create-checkout` (authenticated Edge Function) creates a Midtrans Snap order whose id embeds the member id; `payment-webhook` verifies Midtrans' SHA-512 `signature_key`, requires a settled (or accepted capture) IDR payment for exactly `PRO_PRICE_IDR`, then calls `grant_pro`. A failure returns 5xx so the provider retries; replays are harmless.
- The service worker caches static assets only. It never caches HTML documents, API, RPC or any financial response.

## Money pockets and investment readiness

`money_health_snapshot` returns read-only aggregates from the ledger. Pure TypeScript derives everything else at read time: `pockets.ts` (division), `emergency-fund.ts` (target and adequacy), `readiness.ts` (status and score) and `asset-guide.ts` (asset class illustration). Nothing is stored as a virtual balance and `mutate_entry` is unchanged. This is a budgeting rule of thumb, **not investment advice**, and it names no product.

- **Inputs.** The last three complete Jakarta calendar months. Outflow is expense principal plus every fee (equal to `dashboard_summary` spending + fees); income is income plus interest minus tax. Transfer principal, openings and corrections are neither. A month counts only when history started on or before its first day and it has at least 5 expense entries. Monthly spending is the average of counted months, else the member's estimate, else unknown.
- **Account purpose.** Optional per account: `operasional`, `darurat`, `tabungan`, `investasi`; no row means automatic. It only regroups real balances. Archived accounts stay included.
- **Division, in order.** `investasi` balances are already invested; `tabungan` balances belong to goals. Automatic and operational money first covers this month (`max(monthly − spent this month, monthly / 4)`), then fills the emergency fund on top of `darurat` balances; the rest is investable. The pockets always sum to total money.
- **Emergency target.** Monthly spending × 3 (only self), 6 (supporting others, also the default), 9 (family with children) or 12 (irregular income or 3+ dependants); Pro may set the multiplier or a manual amount.
- **Status, first match wins.** Spending unknown → cannot be judged (no amount). Interest-bearing debt, this month not covered, average cash flow ≤ 0, or fund under 50% → not ready, Rp0. Fund 50% to under 100% → start gradually: 20% of average surplus less what was invested this month, never more than the money outside emergency accounts (not ready without cash-flow history). Fund full but data warnings (fewer than 3 months, nothing recorded for 14+ days, negative corrections above 10% of spending, debt question unanswered, manual target under 3 months) → start gradually, half of investable. Otherwise the investable money.
- **Rounding.** Integer minor units; targets round up and suggested amounts round down to Rp1.000. The fund ratio is floored.
- **Writes.** `save_money_profile` (partial upsert) and `set_account_purpose` lock the member, validate, and audit to `private.financial_events`. They are settings that move no money and are naturally safe to retry, so they take no idempotency key. Custom multiplier, manual target, risk profile, horizon and account purposes are Pro-only, enforced in the RPCs. Tables `money_profiles` and `account_purposes` are read-only to the browser under RLS.
- **Score (0–100).** A summary of the same checks: emergency fund 40 (proportional), this month covered 15, positive average cash flow 20, no interest-bearing debt 15, data completeness 10 (by full months; 0 with stale records, large corrections or a low manual target). It never decides the status and is capped by it: not ready 49, start gradually 79, ready 100. Unknown status has no score.
- **Asset class guide (education only).** Three classes (lower risk, medium risk, growth), never products, tickers, coins or returns. Percentages (low/mid/growth): under 1 year 100/0/0; 1–3 years 60/40/0, 40/50/10, 30/50/20; over 3 years 40/50/10, 20/40/40, 10/30/60 for conservative, moderate, aggressive. Parts use largest remainders so they add up exactly. A medium part under Rp1.000.000 notes the SBN ritel minimum order. The disclaimer (not investment advice; Maylis is not an OJK-licensed adviser) is always shown with it. Saving risk profile and horizon is Pro (RPC); the guide itself is UI-gated. `ASSET_GUIDE_ENABLED` in `asset-guide.ts` switches it off. **Have it legally reviewed (POJK 6/2026) before a public release.**

## Virtual pockets

Emergency fund (`darurat`) and savings (`tabungan`) are labels over the combined balance, set aside without moving bank money. `account_movements` and `dashboard_summary` are untouched, so `reconciliation_gap` is unaffected.

- **Stored:** `pocket_moves`, an append-only journal of amounts set aside or released, and `transactions.pocket` (`bulanan` by default, also for every earlier row). Only expenses may use another pocket.
- **Derived:** a pocket is its moves minus the expenses it paid for (principal + fee). Monthly safe money is `max(0, total − emergency − savings)`; the daily figure divides it by the days left, today included, rounded down to Rp1. Income, bank and transfer fees, and corrections fall into monthly money.
- **Rules:** `set_pockets` takes the member lock, an idempotency key and the amounts the screen showed (stale screens are rejected), audits, and refuses to set aside more than the total. Lowering is always allowed. An expense may not take its pocket below zero. Monthly overspending is recorded and shown as a shortage, never blocked.
- **Period:** the Jakarta calendar month from `book_today()`, or from a custom payday (1–28), which is Lifetime Pro and enforced in `save_money_profile`. Pockets carry over between periods.
- **Average months** in `pocket_summary` exclude spending paid from savings or the emergency fund.
- **Clients that send no `pocket`** create `bulanan` entries and keep the stored pocket on edit.
