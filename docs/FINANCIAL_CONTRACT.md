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
