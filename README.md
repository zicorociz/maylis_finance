# Maylis Finance

A manually maintained IDR finance tracker built on the existing React / TypeScript / TanStack Start foundation, with Supabase Auth and PostgreSQL as the authoritative ledger. This remediated release keeps the original platform and five original migrations. Two forward migrations close the audited access and financial write paths.

**Deploy only after completing [the deployment runbook](docs/DEPLOYMENT_RUNBOOK.md) and [external verification gates](EXTERNAL_VERIFICATION_GATES.md).** Local verification is evidence, not a claim that an existing hosted database or Auth configuration is safe.

## Local development

Use Node 24 (supported range: 22.16–24) and Bun 1.4.2. The committed `bun.lock` is the reproducible dependency lock.

```sh
bun install --frozen-lockfile --ignore-scripts
cp .env.example .env
# Edit .env with YOUR Supabase URL and PUBLIC publishable/anon key.
npm run dev
```

Never place a service-role/secret key in a `VITE_*` variable. This browser application contains no trusted purchase verification endpoint. Registering creates a **pending** member; activation is a separate trusted provisioning action.

Apply the migrations to a disposable/staging Supabase project before trying the financial UI. The browser expects the new RPCs. Existing data may block the forward migration; do not edit old migrations or bypass the preflight.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run test:db
npm run test:upgrade
npm run build
bunx playwright install --with-deps chromium
npm run test:e2e
bun audit
```

`npm run check` runs the first six commands sequentially. The browser suite starts its own Vite server with synthetic configuration; Auth/HTTP is intercepted and financial requests execute the actual migrated SQL against a local PGlite database. It makes no calls to a hosted Supabase project. Test fixture amounts never enter application source or production runtime.

`test:db` uses PGlite by default. For real multi-session locking tests, point it **only** at a new, empty disposable native PostgreSQL database with a fixture-capable superuser:

```sh
TEST_DATABASE_URL='<disposable-database-url>' ALLOW_DISPOSABLE_DATABASE=yes npm run test:db
```

Do not use a production database or an existing Supabase database: this harness creates its own Auth schema and roles. The `native-postgres` CI job provisions a fresh PostgreSQL 17 service for this purpose. CI has been authored; its execution is a separate gate.

## Source map

- `src/routes`: public Auth routes and protected `/app` routes.
- `src/lib/auth.tsx`, `profile.ts`, `privacy.tsx`: session, member profile and display privacy.
- `src/lib/finance.ts`, `dashboard.ts`, `contracts.ts`, `money.ts`, `cache.ts`: typed queries, RPC calls, response validation, cents and coordinated invalidation.
- `src/components`: entry/account/correction dialogs, ledger, navigation and design primitives.
- `supabase/migrations`: original schema history followed by security and reconciled-read migrations.
- `supabase/operations/preflight.sql`: read-only legacy-data checks.
- `tests`: financial, RLS/grant, populated-upgrade, frontend state, HTTP policy and browser regressions.
- `.github/workflows/verify.yml`: application and native PostgreSQL verification jobs.

See [financial rules](docs/FINANCIAL_CONTRACT.md), [remediation report](REMEDIATION_REPORT.md), [design changelog](UI_UX_CHANGELOG.md) and [verification report](VERIFICATION_REPORT.md).

## Intentional product scope

English UI, Indonesian rupiah formatting, up to two decimal places, and a single Asia/Jakarta booking date. Accounts may be archived and restored. Archived balances and historical flows remain in wealth. Interest/admin-rate fields are reference information; interest and fees are recorded explicitly. Budgets, scheduled transactions, bank sync, payments and automatic purchase verification are not implemented or advertised as available.
