# Maylis Finance verification report

Final local verification: **2026-09-19**. Original code was remediated in a separate copy. No hosted Supabase migration, Auth mutation or production deployment was performed.

## Actual final results

| Check | Result | Evidence |
|---|---|---|
| Frozen dependency install | PASS; exit 0 | `final-install.log` |
| Clean install, initially no node_modules | PASS; 438 packages installed; exit 0 | `clean-install.log` |
| TypeScript, including browser tests/config | PASS; exit 0 | `final-typecheck.log`, `clean-typecheck.log` |
| Lint | PASS; exit 0, **0 errors / 13 warnings** | `final-lint.log` |
| Unit / state / HTTP-security tests | **14 / 14 PASS** | `final-frontend.log` |
| Clean schema replay and SQL regressions | **32 / 32 PASS; all seven migrations applied** | `final-test-db.log`, `database.json` |
| Populated original-schema upgrades | **6 / 6 PASS** | `final-test-upgrade.log`, `database-upgrade.json` |
| Browser journeys | **22 / 22 PASS** | `final-browser.log`, `browser-full.json` |
| Production build on clean installation | PASS; exit 0, Cloudflare worker/client/SSR output generated | `clean-build.log` |
| Dependency advisory scan | PASS; `bun audit --json` returned `{}`; exit 0 | `dependency-audit.json` |
| Original archive and extracted source | PASS; both supplied ZIP copies have the same original hash; all 114 extracted files unchanged | `original-integrity.json` |
| Original migration preservation | PASS; original five SQL files byte-identical | `original-integrity.json` |
| Native PostgreSQL multi-session cases | **NOT RUN — external gate** | `tests/database-concurrency.mjs` |
| Hosted Supabase / production operations | **NOT RUN — external gate** | `EXTERNAL_VERIFICATION_GATES.md` |

Evidence filenames refer to the `verification/` folder in the final package and source archive. Source tests, CI and scripts are included. Browser screenshots contain only synthetic test data.

## Exact commands and execution context

The working project was `/workspace/scratch/70954d3560cb/remediation/project`. A second source-only copy at `../clean-verify` started with **no node_modules** and was installed from the lock, then independently typechecked and built. Source files were compared before packaging to ensure the build copy matched the deliverable code.

The runtime's Node binary was `/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node`; that directory was added to PATH for npm commands. Bun was invoked from `/workspace/scratch/70954d3560cb/audit/tooling/node_modules/@oven/bun-linux-x64/bin/bun` (version 1.4.2).

These exact package commands ran in the working project; the runner recorded their exit codes in `final-check-commands.json`:

```sh
npm run typecheck
npm run lint
npm test
npm run test:db
npm run test:upgrade
```

The install and scan commands (using the Bun binary above) were:

```sh
bun install --frozen-lockfile --ignore-scripts
bun audit --json
```

In the clean install directory:

```sh
bun install --frozen-lockfile --ignore-scripts
npm run typecheck
npm run build
bun audit --json
```

The complete application source and configuration matched the clean build copy. A subsequent SQL-only isolation guard was verified by the fresh SQL/upgrade suites and targeted browser checks; it does not change compiled frontend output.

The clean build used synthetic public Supabase fixture configuration, matching the browser suite's local intercepted origin. It contained no service-role key. Set your own public configuration before building for a real deployment. The bundle was generated; it was **not deployed or claimed to have run successfully on a hosted worker**.

For browser execution, the local runner command was `node run-browser.mjs` from `remediation/tooling`. It selected the locally extracted Chromium executable via `BROWSER_EXECUTABLE_PATH` and `BROWSER_ARGS`, then spawned this command in the project:

```sh
node node_modules/@playwright/test/cli.js test
```

The Playwright config started `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4173` automatically. It used one worker and no retries. In an ordinary environment the equivalent supported project commands are `bunx playwright install --with-deps chromium` and `npm run test:e2e`. The browser binary/tooling directory is not shipped in source.

## Runtime versions actually used

- Node: v24.19.0; Bun: 1.4.2.
- PGlite: 0.5.8, PostgreSQL **18.3** compiled to WASM, single backend.
- Playwright: 1.62.1; Chromium: 153.0.8010.0.
- `@supabase/supabase-js`: `2.112.2`.
- `@tanstack/react-start`: `1.168.32`.
- `@tanstack/react-router`: `1.170.18`.
- `@tanstack/react-query`: `5.101.4`.
- `react`: `19.2.8`.
- `typescript`: `5.9.3`.
- `vite`: `8.2.0`.
- `nitro`: `3.0.260603-beta`.

## What the tests prove, and what they do not

### Database and migration verification

The SQL harness creates synthetic `auth.users`, an `auth.uid()` claim reader and anon/authenticated/service_role roles, then executes the actual migration files chronologically. Negative tests execute under the corresponding SQL roles and use savepoints to prove rejection and rollback. This exercises PostgreSQL grants, RLS, views, triggers and security-definer functions. It is not a GoTrue/JWT verification test.

The populated-upgrade suite first applies the original five migrations. It then tests valid data preservation and invalid cross-owner/category, future, NaN and negative-timeline inputs against both new migrations. Failure paths preserve the legacy row and roll back schema and access changes; no “repair” by deletion is performed.

Financial writers also reject fixed-snapshot caller isolation modes (REPEATABLE READ and SERIALIZABLE). The final guard was followed by a fresh 32-case SQL run, six populated-upgrade cases and two targeted dashboard/create browser checks, all passing. The earlier complete 22-case browser result is preserved separately.

Financial cases cover mixed fees, transfer principal cancellation, fees greater than income, active/archived scope, historical moves/deletions, corrections and reversals, opening locks/dates, strict decimals and future dates. A deliberately defective endpoint view yields a nonzero reconciliation gap. Pagination covers identical timestamps, unique cursors, filters and search beyond the initial page.

The native runner has two independent `pg.Client` connections, a deliberately held member row lock, explicit transactions, statement timeouts and final-balance assertions for overspending and duplicate requests. **Those two cases did not run locally.** A native PostgreSQL service was unavailable in this environment, and the attempted unprivileged process setup was denied. No permission boundary was bypassed. Run the supplied native CI/staging gate before release.

### Browser scope

Financial browser requests execute the actual migrated SQL against a local PGlite fixture under authenticated claims. Auth and HTTP transport are intercepted; this does not verify hosted PostgREST serialization/grants or Auth email/token infrastructure. No production/demo amounts are hardcoded into application components.

Cases cover public/unauthenticated guards, pending/missing-profile recovery, desktop dashboard, four mobile widths, decimal save/invalidation, malformed amount rejection, transfer editing after an existing debit, real onboarding, archive/restore, corrections, full-history search/pagination, profile/privacy, dashboard/account read failures and recovery, empty-state action, logout, keyboard focus trap/restoration, login failure/recovery, expired reset journey, narrow accounts/activity/settings, and income whose additional fee exceeds principal.

Dashboard and entry-dialog widths: **320, 375, 390, 430px**. Accounts/activity/settings: **320 and 390px**. Tests check document/dialog overflow and mobile navigation target height; screenshots were visually reviewed. No physical phone, Safari/Firefox, mobile operating-system keyboard or complete assistive-technology audit was run.

### Cache and Auth isolation

Unit tests prove all financial query roots and cached periods invalidate, private cache/defaults clear at identity changes, and stale session-restoration results cannot override a newer event or unmount. Browser checks confirm loss of private screens on logout and recovery after login failure. Hosted token refresh, real cross-tab sessions and global refresh-token revocation remain external checks.

## Earlier failures and their disposition

- Initial Chromium extraction attempted ownership changes unsupported by the container; a partial binary also failed to launch. The test-only browser was extracted without archive ownership metadata and verified as Chromium 153. Subsequent browser runs executed successfully. These setup failures were not counted as passing tests.
- The first SQL-backed browser adapter serialized PostgreSQL DATE as a JavaScript timestamp. The fixture was corrected to use PostgreSQL `row_to_json`, matching database JSON date semantics. Production response validation was kept strict.
- An early lint run exposed the inherited preview-storage `prefer-const` error. It was fixed; formatting errors were corrected. The remaining 13 Fast Refresh warnings are reported below.
- A final browser run exposed early interaction with the server-rendered login form before hydration. Auth routes now render on the client and login input waits for session initialization. The failed-then-successful login regression passes.
- A history test expected filters to discard previously loaded pages. Actual correct query-cache behavior retained all 36 loaded rows; the test now verifies that preserved complete result set.
- Visual review found cramped 320px metric values; those cards now stack at that width. Signed income previews now correctly show a net loss when fees exceed principal, covered by SQL and browser regressions.

## Remaining non-fatal output

- ESLint: **13 react-refresh/only-export-components warnings**, from mixed component/helper exports in UI primitives and Auth/privacy. Zero lint errors; no failing rule was disabled to make the run pass.
- Vite: existing `vite-tsconfig-paths` is redundant with native path support; some client chunks exceed 500 kB after minification.
- Nitro/Rolldown: `inlineDynamicImports` is ignored with the supplied code-splitting option. Build still completes and emits the expected Cloudflare output.
- Tool environment: npm reports an inherited http-proxy environment-config deprecation; Playwright reports NO_COLOR/FORCE_COLOR overlap. These are execution-environment messages, not application failures.

## Objective release checklist

- [x] Updated source exists independently of the original, with a complete ZIP.
- [x] Security and financial regressions pass locally, including direct API-role SQL denial.
- [x] Clean and populated migration replay tests pass locally.
- [x] Independent endpoints detect a deliberately introduced reconciliation disagreement.
- [x] Unit/state tests, typecheck, lint and clean production build succeed.
- [x] Main product journeys render and operate in browser tests; requested mobile widths verified.
- [x] Reports, source tests, operational runbook and synthetic screenshots are included.
- [x] Original ZIP/source and original migration bytes remain unchanged.
- [ ] Native multi-session contention cases pass on real PostgreSQL and staging Supabase.
- [ ] Real legacy data and prior entitlements are reviewed; recovery/backups proven.
- [ ] Hosted Auth/PostgREST and production worker/security/operational gates pass.
- [ ] Physical-device, cross-browser and full accessibility checks pass.

The unchecked items are explicit release blockers/acceptance gates, not claims of completed verification. See `EXTERNAL_VERIFICATION_GATES.md` for executable steps and responsible deployment boundaries.
