# Maylis Finance Project Overview

Maylis Finance is a private, manual Indonesian-rupiah finance tracker. It uses
React and TypeScript on TanStack Start, with Supabase providing authentication
and PostgreSQL providing the authoritative financial data.

## Product areas

- **Overview:** reconciled wealth, period changes, spending categories and
  transaction activity.
- **Accounts:** create and manage bank, e-wallet, cash and other accounts,
  including balances, opening dates and archived accounts.
- **Activity:** review paginated transactions, transfers and balance
  adjustments.
- **Transactions:** add income, expenses, interest, fees and transfers.
- **Settings:** manage profile and privacy preferences.
- **Access control:** registrations begin in a pending state and require trusted
  activation outside this application.

The UI uses an English interface and formats values in IDR. Bank interest and
admin-fee rates are reference fields; actual interest and fees are recorded as
financial entries.

## Technology stack

| Area | Technology |
| --- | --- |
| Application | React 19, TypeScript, TanStack Start and TanStack Router |
| Data | Supabase Auth and PostgreSQL |
| Styling | Tailwind CSS and Radix UI primitives |
| Server state | TanStack Query |
| Validation | Zod |
| Database tests | PGlite and disposable native PostgreSQL |
| Browser tests | Playwright |

## Architecture

```text
src/routes/       Public and protected file-based routes
src/components/   Layout, dialogs, ledger and reusable UI components
src/lib/          Auth, profile, privacy, finance queries and money rules
src/integrations/ Supabase browser/server clients and generated types
supabase/         SQL migrations and database operations
tests/            Unit, database, upgrade and browser verification
```

Financial writes are owned by PostgreSQL RPCs rather than direct browser writes.
Client responses are checked against Zod contracts, money values are converted
through minor-unit helpers, and account balances are reconciled against ledger
flows.

The [`AppShell`](src/components/app-shell.tsx) provides the desktop sidebar,
mobile navigation, privacy amount toggle, sign-out action and shared entry
dialog. Protected `/app` routes are guarded in
[`app.tsx`](src/routes/app.tsx), which also requires an active profile and
completed onboarding.

## Local setup

Use Node 22.16–24 and Bun 1.4.2.

```sh
bun install --frozen-lockfile --ignore-scripts
cp .env.example .env
npm run dev
```

Set the public Supabase URL and publishable key in `.env`. Do not put a service
role or secret key in a `VITE_*` variable. Apply migrations to a disposable or
staging Supabase project before exercising the financial UI.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run test:db
npm run test:upgrade
npm run build
npm run test:e2e
```

`npm run check` runs the local type, lint, unit, database, upgrade and build
checks. Real native-PostgreSQL verification requires an explicitly disposable
database and must never target a production or existing Supabase database.

## Deployment and safety

Before deployment, follow:

- [Deployment runbook](docs/DEPLOYMENT_RUNBOOK.md)
- [External verification gates](EXTERNAL_VERIFICATION_GATES.md)
- [Database and financial contract](docs/FINANCIAL_CONTRACT.md)

Local passing tests do not verify an existing hosted Supabase project's Auth,
grants, migrations or operational configuration.

## Intentional limitations

The following are not implemented:

- Automatic bank or account synchronization
- Scheduled transactions
- Budgets
- Payment processing
- Automatic purchase verification
- Trusted purchase activation inside the browser application
