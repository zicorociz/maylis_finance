# Maylis Foundation remediation report

Prepared for the supplied original source and completed audit. This is an implementation report, not a repeat audit. All changes were made in a separate copy; the original ZIP and original extracted source are preserved.

## Outcome and boundary

The package contains implemented security, financial, state, product and visual changes plus executable regression tests. Local SQL/security/financial and browser verification is recorded in `VERIFICATION_REPORT.md`. **Production release remains gated on real multi-session PostgreSQL, hosted Supabase Auth/PostgREST, reviewed legacy data/entitlements and deployment operations.** No hosted database, Auth account, payment integration or production deployment was changed.

The original five migrations are unchanged. The two new forward migrations are abbreviated below only for readability: M6 = `20260918000000_secure_financial_boundary.sql`; M7 = `20260918010000_reconciled_reads.sql`. Exact paths are supplied per finding.

## Controlled implementation phases

1. **Phase 0 — security and data integrity:** protected membership, write boundary, relational ownership, account history, strict amounts/dates, serialized writes and idempotency. Initial 15 SQL regressions and four money tests passed before moving to read/UI changes.
2. **Phase 1 — correctness:** consistent archive scope, independent reconciliation, opening dates, cursor history, validated responses and coordinated invalidation. Expanded to 24 SQL cases and nine frontend cases before product redesign.
3. **Phase 2 — product journeys:** real onboarding, recovery, settings, account lifecycle, corrections and honest deferred-feature copy. Typecheck and frontend regressions passed.
4. **Phase 3 — UI/UX:** rebuilt the visual/navigation hierarchy while retaining the same router/Auth/database platform. The first 16 SQL-backed browser journeys passed; screenshots informed mobile refinements.
5. **Phase 4 — hardening:** populated-upgrade tests, permission matrix, key guards, server-only boundary, headers/log redaction, CI, input/hydration and keyboard recovery checks, dependency scan and final verification. See the exact final commands/results and earlier failures in the verification report.

## Audit finding traceability

Original severity is retained from the audit; it is not a new severity assessment. PASS means the described local check actually executed, not that an external hosted configuration was inspected.

### SEC-01 · P1 · Users can grant or restore their own application access

Original problem: Users can grant or restore their own application access.

**Exact fix:** Registration and profile recovery start pending. Revoke profile INSERT/UPDATE/DELETE for all API roles; safe save_profile only edits name/onboarding. Only service_role can execute provision_access; transitions require a unique evidence reference and are audited. Ignore access fields in signup metadata. Existing active flags are recorded and demoted to pending.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `src/lib/profile.ts`, `src/routes/app.tsx`.

**Regression evidence:** database.mjs: default pending, denied profile escalation/delete/recreate/provisioning; database-permissions.mjs: grant matrix and trusted replay/profile recovery; database-upgrade.mjs: legacy re-provisioning.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Old active flags are not trustworthy proof of purchase. Independently verify members before reactivation; keep trusted credentials outside the app.

### SEC-02 · P1 · Inactive, pending and missing-profile users retain financial API access

Original problem: Inactive, pending and missing-profile users retain financial API access.

**Exact fix:** Every financial SELECT policy requires owned rows AND active membership. Public read RPCs reject inactive/pending/missing profiles; every write locks and checks the member. A missing profile is a recoverable access state, never implicit authorization.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/routes/app.tsx`.

**Regression evidence:** database.mjs and database-reads.mjs: inactive/pending/missing-profile reads and writes; browser: pending and missing-profile recovery.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### SEC-03 · P1 · Cross-user account references are accepted in ledger rows

Original problem: Cross-user account references are accepted in ledger rows.

**Exact fix:** Composite owner/account foreign keys cover transactions, both transfer endpoints and corrections. Row triggers validate ownership; RPCs validate each supplied account; definer joins bind both account and member IDs. Preflight blocks cross-owner legacy rows atomically.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `supabase/migrations/20260918010000_reconciled_reads.sql`, `supabase/operations/preflight.sql`.

**Regression evidence:** database.mjs: both transfer endpoints and transaction foreign accounts; database-permissions.mjs: owner-level imports also rejected; database-upgrade.mjs: legacy poison row retained after rollback.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### SEC-04 · P1 · Dashboard RPC leaks another user’s private category name

Original problem: Dashboard RPC leaks another user’s private category name.

**Exact fix:** RPC and row trigger allow only global or same-member categories of the matching type. Dashboard and ledger joins explicitly include category ownership. Preflight rejects old cross-user/category-type mismatches instead of exposing their names.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `supabase/migrations/20260918010000_reconciled_reads.sql`.

**Regression evidence:** database.mjs: cross-user category rejection; database-reads.mjs: private name excluded; database-upgrade.mjs: foreign category evidence preserved on failure.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### FIN-01 · P1 · Direct ledger writes bypass balance validation

Original problem: Direct ledger writes bypass balance validation.

**Exact fix:** Revoke direct financial DML and remove six old write RPCs. mutate_entry is the protected entry-write boundary; account/category changes have dedicated guarded RPCs. RLS-protected reads remain available to active members.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `src/lib/finance.ts`.

**Regression evidence:** database.mjs: direct mutation attempts rejected; database-permissions.mjs: INSERT/UPDATE/DELETE/TRUNCATE privilege matrix for anon/authenticated/service_role and old RPC absence.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### FIN-02 · P1 · Deleting an account can cascade away necessary financial history

Original problem: Deleting an account can cascade away necessary financial history.

**Exact fix:** Change account relationship deletion to RESTRICT. Persist history_locked after first activity; manage_account rejects deleting any history-bearing account. UI offers archive/restore; unused deletion has explicit wealth-impact confirmation. Preserve mutation before/after audit records.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `src/routes/app.accounts.index.tsx`, `src/components/account-dialog.tsx`.

**Regression evidence:** database.mjs: transferred/spent history prevents deletion; unused deletion allowed; browser: archive/restore keeps total wealth.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Unused-account removal also removes its opening contribution, explicitly confirmed in the UI. Auth-user erasure/admin maintenance remains a separate trusted operation with backup/retention duties.

### FIN-03 · P1 · Editing opening balances can invalidate current and historical money

Original problem: Editing opening balances can invalidate current and historical money.

**Exact fix:** Lock opening balance/date/type after first activity, even after later entry deletion. Add immutable signed dated balance_adjustments with a required reason. Reverse a mistaken correction with another correction; record every change in the private audit trail.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `src/components/account-dialog.tsx`, `src/components/correction-dialog.tsx`, `src/routes/app.accounts.$accountId.tsx`.

**Regression evidence:** database.mjs and database-permissions.mjs: opening/type lock, negative correction rejection, reversal and permanent history lock; browser: correction changes balance without rewriting the opening.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Inferred legacy opening dates require evidence review before rollout. A correction changes money from its date; it is not an opening-date rewrite.

### FIN-04 · P1 · Concurrent aggregate checks have no serialization protection

Original problem: Concurrent aggregate checks have no serialization protection.

**Exact fix:** All financial/account/category writers acquire the same member profile row lock before reading state, using VOLATILE PL/pgSQL and subsequent READ COMMITTED statements. Validate the entire affected daily balance timeline in the same transaction. Provisioning uses the same row lock. Writers explicitly reject non-READ-COMMITTED caller isolation modes, preventing validation against a fixed pre-lock transaction snapshot.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `tests/database-concurrency.mjs`, `.github/workflows/verify.yml`.

**Regression evidence:** Local single-session rollback/historical-overdraft cases pass. Two real pg Client sessions are authored for concurrent 80+80 spending from 100; exactly one must commit.

**Verification status:** Implemented; NEEDS RUNTIME VERIFICATION on native multi-session PostgreSQL.

**Dependencies / limits:** PGlite has a single backend and cannot prove contention behavior. The native-postgres CI/staging gate must pass before release. Keep this locking boundary for future writers.

### FIN-05 · P1 · Archived accounts make dashboard scope mathematically inconsistent

Original problem: Archived accounts make dashboard scope mathematically inconsistent.

**Exact fix:** Use all owned accounts for current wealth, period endpoints, financial flows, charts and fees. Active/archived only controls new-entry selection. Account totals and dashboard use the same financial scope.

**Changed files / objects:** `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/lib/finance.ts`, `src/routes/app.index.tsx`, `src/routes/app.accounts.index.tsx`.

**Regression evidence:** database-reads.mjs: one and then all accounts archived, transfer fees retained, endpoints reconcile; browser archive/restore preserves wealth.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### FIN-06 · P1 · Reconciliation is hardcoded rather than independently verified

Original problem: Reconciliation is hardcoded rather than independently verified.

**Exact fix:** Compute starting/ending/current balances independently from the movement stream and flows independently from base tables. Return an actual reconciliation gap; validate response inputs and gap on the client. Display a nonzero disagreement explicitly.

**Changed files / objects:** `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/lib/contracts.ts`, `src/lib/dashboard.ts`, `src/routes/app.index.tsx`.

**Regression evidence:** database-reads.mjs: a deliberately broken endpoint view produces a nonzero gap; state.test.ts retains disagreement and rejects inconsistent responses; browser renders successful SQL reconciliation.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Internal reconciliation does not establish that a user recorded every bank transaction. Statement reconciliation still requires accurate manual inputs.

### FIN-07 · P1 · Future-dated entries are counted as money available now

Original problem: Future-dated entries are counted as money available now.

**Exact fix:** Prohibit future booked transactions/transfers/corrections/openings at the database boundary. Current and historical reads use effective-date cutoffs. UI and SQL use Asia/Jakarta; future planning is explicitly outside release scope.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/lib/money.ts`, `src/lib/dashboard.ts`, `src/components/entry-dialog.tsx`.

**Regression evidence:** database.mjs: future booking rejected; database-upgrade.mjs: existing future rows block upgrade; money.test.ts: UTC/Jakarta day boundary.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### FIN-08 · P2 · Opening balances have no effective date

Original problem: Opening balances have no effective date.

**Exact fix:** Add opening_date and opening_date_assumed. Historical endpoints exclude openings not yet effective. Period openings are separate additions, not income. Legacy dates are inferred conservatively and visibly flagged.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/components/account-dialog.tsx`, `src/routes/app.accounts.$accountId.tsx`.

**Regression evidence:** database-reads.mjs: no pre-opening wealth and explicit opening additions; database-upgrade.mjs: inferred-date and history flags retained.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Legacy creation dates cannot establish the real opening date. Review flagged accounts; the migration makes this limitation visible rather than fabricating certainty.

### FIN-09 · P2 · Retried create requests are not idempotent

Original problem: Retried create requests are not idempotent.

**Exact fix:** Require member-scoped UUID request IDs for entry/account creation. Persist operation, payload and result atomically with the mutation; replay returns the same result, changed payload rejects, and receipts survive deletion. Dialog request IDs survive retries while open.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `src/lib/finance.ts`, `src/components/entry-dialog.tsx`, `src/components/account-dialog.tsx`, `src/components/correction-dialog.tsx`.

**Regression evidence:** database.mjs: same request, changed payload and replay after delete; database-concurrency.mjs: simultaneous identical requests authored.

**Verification status:** Implemented; sequential replay PASS; native concurrent replay is an external gate.

**Dependencies / limits:** Do not expire idempotency receipts casually. A deliberately reopened/new dialog has a new key; idempotency is not fuzzy duplicate detection.

### FIN-10 · P2 · Numeric NaN passes database validation

Original problem: Numeric NaN passes database validation.

**Exact fix:** Validate unconstrained numeric RPC inputs for finite values, supported range and exact cent precision before NUMERIC column coercion. Add finite/range constraints, preflight legacy NaN, and strict client response checks.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `src/lib/money.ts`, `src/lib/contracts.ts`.

**Regression evidence:** database.mjs: NaN, infinities, negative/zero, oversized and third-decimal inputs; database-upgrade.mjs: legacy NaN rollback; money/hardening/state tests: invalid responses and serialization.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### FIN-11 · P1 · Currency input silently changes decimal and signed amounts

Original problem: Currency input silently changes decimal and signed amounts.

**Exact fix:** Replace digit stripping with raw decimal input and explicit validation. Accept one decimal dot/comma, reject currency/group separators and unsupported signs; submit canonical two-decimal strings. Display preserves cents. Perform display additions in integer cents.

**Changed files / objects:** `src/components/currency-input.tsx`, `src/lib/money.ts`, `src/lib/finance.ts`, `src/components/entry-dialog.tsx`.

**Regression evidence:** money.test.ts and hardening.test.ts: decimal parsing/round-trip and binary sum; browser: 125.50 income updates wealth by exactly 125.50 and -500 remains visible/invalid.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### FIN-12 · P2 · Database rules do not match active-account and category UI rules

Original problem: Database rules do not match active-account and category UI rules.

**Exact fix:** Require owned active accounts for create/edit; reject mismatched category types and require a category for income/expense. Restore archived accounts before adding/editing entries. All listed account types share the same explicit rules.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `src/components/entry-dialog.tsx`, `src/lib/finance.ts`.

**Regression evidence:** database.mjs: archived endpoint rejected, restore succeeds, income category on expense and absent required category rejected; browser archive/restore.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### APP-01 · P1 · Successful financial mutations leave the dashboard stale

Original problem: Successful financial mutations leave the dashboard stale.

**Exact fix:** Centralize awaited invalidation of accounts, recent ledger, infinite history and all dashboard periods. Complete refresh before success feedback; if a committed save cannot refresh, show a saved-but-refresh warning. Query errors replace misleading current values.

**Changed files / objects:** `src/lib/cache.ts`, `src/lib/finance.ts`, `src/components/entry-dialog.tsx`, `src/components/account-dialog.tsx`, `src/components/transaction-detail-dialog.tsx`, `src/components/correction-dialog.tsx`.

**Regression evidence:** state.test.ts: all relevant query roots/periods invalidated; browser: successful decimal entry causes a new dashboard request and updated money.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### APP-02 · P2 · Valid transfer edits are blocked by the create-time balance check

Original problem: Valid transfer edits are blocked by the create-time balance check.

**Exact fix:** For editing previews, reverse the entry’s previous effect on the selected source before checking the proposed transfer. SQL updates the existing record and validates all affected accounts/dates within its lock/transaction.

**Changed files / objects:** `src/components/entry-dialog.tsx`, `src/lib/finance.ts`, `supabase/migrations/20260918000000_secure_financial_boundary.sql`.

**Regression evidence:** database.mjs: unchanged/reduced transfer edit and rollback of unsafe deletion; browser: edit note on an 8,000,000 transfer after source has already been debited.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### APP-03 · P2 · Read failures appear as zero money, empty history or endless loading

Original problem: Read failures appear as zero money, empty history or endless loading.

**Exact fix:** Separate loading, empty, error, refreshing and success. Use typed response contracts and explicit retry cards; unknown/invalid money formats as Unavailable, never Rp0. Missing profiles have recovery actions instead of a perpetual loader.

**Changed files / objects:** `src/components/query-state.tsx`, `src/lib/contracts.ts`, `src/lib/money.ts`, `src/routes/app.tsx`, `src/routes/app.index.tsx`, `src/routes/app.accounts.index.tsx`, `src/routes/app.transactions.tsx`.

**Regression evidence:** state/money tests reject malformed responses; browser: missing profile, dashboard error/retry, account read failure/retry and empty-state action.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### APP-04 · P2 · Session changes do not consistently clear private caches and defaults

Original problem: Session changes do not consistently clear private caches and defaults.

**Exact fix:** Scope query keys to user IDs; clear/cancel private caches and session entry preferences on identity transitions. Guard initial session restoration against newer auth events/unmounts; keep router invalidation out of the synchronous Supabase Auth callback.

**Changed files / objects:** `src/lib/auth.tsx`, `src/lib/auth-state.ts`, `src/lib/cache.ts`, `src/lib/profile.ts`, `src/lib/finance.ts`.

**Regression evidence:** state.test.ts: cache identity isolation and auth revision guard; browser: sign-out removes private screens and subsequent login flow recovers.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Hosted token refresh, cross-tab behavior and real email sessions still require Supabase staging verification; local Auth responses are synthetic.

### APP-05 · P2 · History search and paging do not cover complete history

Original problem: History search and paging do not cover complete history.

**Exact fix:** Replace fetch-then-filter history with server-side search/filters and tuple cursor pagination, limiting after filters. Add stable cursor indexes and a load-more journey on activity and account detail. Returning to an unfiltered query preserves already loaded pages.

**Changed files / objects:** `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/lib/finance.ts`, `src/routes/app.transactions.tsx`, `src/routes/app.accounts.$accountId.tsx`.

**Regression evidence:** database-reads.mjs: 59 rows across seven-row pages, tie ordering, unique IDs and search beyond first page; browser: 36 rows paginated and an older exact search.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### APP-06 · P2 · Hide amounts leaves visible financial amounts elsewhere on the dashboard

Original problem: Hide amounts leaves visible financial amounts elsewhere on the dashboard.

**Exact fix:** Use one per-member privacy provider and Money renderer across balances, history, fees, detail and reconciliation. Hide notes and charts in promised display scope. Clearly disclose that entry/edit values remain visible and privacy mode is not encryption or authorization.

**Changed files / objects:** `src/lib/privacy.tsx`, `src/components/ledger-list.tsx`, `src/components/transaction-detail-dialog.tsx`, `src/routes/app.index.tsx`, `src/routes/app.settings.tsx`.

**Regression evidence:** browser: privacy across overview/accounts/history, no Rp-digit amounts in main content; screenshot privacy-mode.png.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### APP-07 · P3 · Onboarding and product journeys remain incomplete

Original problem: Onboarding and product journeys remain incomplete.

**Exact fix:** Complete real first-account onboarding, pending/inactive/missing-profile support, editable profile, password reset action, account archive/restore and empty states. Remove budget from primary navigation and retain an honest deferred route. No fake payment verification.

**Changed files / objects:** `src/routes/app.onboarding.tsx`, `src/routes/app.settings.tsx`, `src/routes/app.tsx`, `src/routes/app.budget.tsx`, `src/components/app-shell.tsx`.

**Regression evidence:** browser: onboarding creates account and completes profile, account lifecycle, settings save, expired reset journey and working empty-state CTA.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Configure a support contact and a trusted member-provisioning process before launch. Budget planning and automatic purchase verification remain deferred.

### APP-08 · P2 · Changing account type retroactively reclassifies cash movements

Original problem: Changing account type retroactively reclassifies cash movements.

**Exact fix:** Keep account type immutable after first financial activity, with permanent history lock. Derive withdrawal/deposit flavor centrally from this stable classification and return it with ledger rows.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/components/account-dialog.tsx`, `src/lib/finance.ts`.

**Regression evidence:** database-reads.mjs: attempted type rewrite fails and cash-out/withdrawal classification stays stable.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### TECH-01 · P2 · Money logic has several independent implementations and weak response validation

Original problem: Money logic has several independent implementations and weak response validation.

**Exact fix:** Consolidate SQL movements and protected writers; eliminate client ledger merging and fabricated dashboard endpoints. Add strict Zod read contracts, generated table/view types from replayed schema, typed RPC signatures and shared money/cache modules.

**Changed files / objects:** `supabase/migrations/20260918000000_secure_financial_boundary.sql`, `supabase/migrations/20260918010000_reconciled_reads.sql`, `src/lib/contracts.ts`, `src/lib/money.ts`, `src/lib/finance.ts`, `scripts/generate-types.mjs`, `src/integrations/supabase/types.ts`.

**Regression evidence:** TypeScript compilation; schema replay; financial and mapper regressions. The frontend entry effect remains a tested preview/reversal helper, never an authoritative authorization path.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Generated RPC signatures are maintained in the generator and must change with API changes. Regenerate/format types and run the suite after schema changes.

### TECH-02 · P3 · The configured lint command fails

Original problem: The configured lint command fails.

**Exact fix:** Format the source and tests; fix the remaining prefer-const error; exclude generated/build/test-output directories from lint. Typecheck now covers browser tests and Playwright config too.

**Changed files / objects:** `eslint.config.js`, `tsconfig.json`, `.prettierignore`, `src/integrations/supabase/previewAuthStorage.ts`, `src/**`, `tests/**`.

**Regression evidence:** npm run lint exits 0 with 0 errors and 13 Fast Refresh warnings; npm run typecheck exits 0.

**Verification status:** Implemented; lint PASS with 13 non-blocking development warnings.

**Dependencies / limits:** Mixed component/helper exports in existing primitives and auth/privacy still cause Fast Refresh warnings. They do not justify a broad runtime refactor in this remediation.

### TECH-03 · P2 · Locked tooling dependencies match published security advisories

Original problem: Locked tooling dependencies match published security advisories.

**Exact fix:** Refresh dependencies and commit the resulting Bun lock. Version-scoped overrides select patched brace-expansion 1.1.18/5.0.9, js-yaml 4.3.2 and nanoid 3.3.18 without forcing incompatible major dependencies.

**Changed files / objects:** `package.json`, `bun.lock`.

**Regression evidence:** bun install --frozen-lockfile --ignore-scripts succeeds; bun audit --json returns {} with exit 0.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** An advisory scan is point-in-time, not proof of absence of vulnerabilities. Re-run on release and monitor upstream Start/Nitro/toolchain updates; Nitro remains the existing beta target.

### TECH-04 · P2 · No project tests or CI release gates are packaged

Original problem: No project tests or CI release gates are packaged.

**Exact fix:** Add executable local SQL security/financial/upgrade tests, real two-session native test code, money/state/security unit tests, SQL-backed browser journeys and a two-job CI workflow with ephemeral native PostgreSQL.

**Changed files / objects:** `tests/**`, `playwright.config.ts`, `.github/workflows/verify.yml`, `package.json`.

**Regression evidence:** Local counts and exact outcomes are in VERIFICATION_REPORT.md. Native concurrency and execution of the newly authored CI workflow remain external gates.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** Deploy the two forward migrations and matching frontend together after the staging gates.

### ENV-01 · P2 · Packaged environment file could capture future server secrets

Original problem: Packaged environment file could capture future server secrets.

**Exact fix:** Remove packaged .env from the remediated copy, add ignore rules and a public-only .env.example; replace hosted project identifier in local Supabase config. Reject secret/service-role keys in browser configuration, including legacy JWT roles. Add a framework server-only marker to the unused trusted admin client.

**Changed files / objects:** `.env.example`, `.gitignore`, `supabase/config.toml`, `src/lib/browser-config.ts`, `src/integrations/supabase/client.ts`, `src/integrations/supabase/client.server.ts`.

**Regression evidence:** hardening.test.ts rejects new secret and legacy service-role keys; packaging scan checks no environment file, privileged token/private key or dependencies in final source.

**Verification status:** Implemented; local regression PASS.

**Dependencies / limits:** A build-time browser key guard cannot make an already bundled secret safe. Operator configuration must never set VITE_* to privileged values. Original archive remains unchanged.

### RUN-01 · P1 · Hosted database and Auth configuration are not established by the ZIP

Original problem: Hosted database and Auth configuration are not established by the ZIP.

**Exact fix:** Provide the full schema, negative security regressions, operator preflight, manual trusted provisioning and explicit staging gates. No hosted project is modified or asserted safe by these local results.

**Changed files / objects:** `docs/DEPLOYMENT_RUNBOOK.md`, `EXTERNAL_VERIFICATION_GATES.md`, `tests/**`.

**Regression evidence:** Local SQL role/claim fixtures pass. Real Auth, grants, PostgREST and existing-data validation were not executed.

**Verification status:** NEEDS RUNTIME VERIFICATION — remains a production release gate.

**Dependencies / limits:** Use an isolated hosted staging copy with real API keys/users and a reconciled catalog; do not treat local mock Auth as GoTrue verification.

### RUN-02 · P2 · Production runtime, headers and operational recovery remain unverified

Original problem: Production runtime, headers and operational recovery remain unverified.

**Exact fix:** Keep the Cloudflare-targeted Start/Nitro build, add baseline response headers/no-store, redact application error logging, remove the global raw-error capture/console wrapper, and document deployment/backups/strict CSP requirements.

**Changed files / objects:** `src/server.ts`, `src/start.ts`, `src/lib/http-security.ts`, `docs/DEPLOYMENT_RUNBOOK.md`, `.github/workflows/verify.yml`.

**Regression evidence:** Production bundle and header/log unit tests pass locally. Hosted worker behavior, actual headers, CSP/HTTPS, monitoring and restore drills are not established by local build.

**Verification status:** Partially implemented; NEEDS RUNTIME VERIFICATION before production.

**Dependencies / limits:** Baseline CSP covers embedding/base/object restrictions only. A nonce-aware strict script policy, HSTS and provider telemetry/backup controls must be validated at the host.

## Additional defects found during implementation

- A browser regression exposed early interaction with the server-rendered login form before hydration. Auth routes now render on the client, consistent with their client-session dependency; login fields and submission wait for session initialization. The failed-then-successful login browser test verifies recovery.
- Signed entry previews now correctly show a net loss when an income’s additional fee exceeds its principal; SQL and browser regressions cover that combination.
- Currency display additions previously inherited binary floating-point residue. `addAmounts` combines integer cents before formatting; unit coverage includes 0.1 + 0.2 and fee subtraction.
- Controlled dialogs now return keyboard focus to the opening control on close, with a focus-trap/Escape browser regression. Mobile monetary cards use a single column at 320px so the amount is not split into a misleading compact line.

## Remaining maintenance boundaries

The repository retains its existing UI primitive library and Start/Nitro/Cloudflare stack, rather than replacing working frameworks. Large database functions are now centralized and covered, but future ledger changes must update both the normalized endpoint stream and independent flow derivation, with a deliberate mismatch regression. History validation and substring search need realistic volume testing. The private audit/idempotency tables need a deliberate retention plan. Edits serialize but are last-valid-write-wins; optimistic conflict resolution is not part of this release.

No automatic purchase verification, bank synchronization, scheduled entries, automatic interest accrual or budget engine has been invented. Their future implementation must preserve the protected write/entitlement boundary.
