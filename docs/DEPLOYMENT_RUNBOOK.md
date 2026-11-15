# Deployment and trusted provisioning runbook

## Before touching a hosted project

1. Back up schema, Auth users and financial data. Restore the backup to an isolated staging project and prove that restore works. Never run the fixture harness against a real Supabase project: it creates a mock Auth schema/roles.
2. Run `supabase/operations/preflight.sql` as a trusted database administrator on the staging copy. Review ownership/category violations, non-finite/out-of-range values, future dates and negative historical balances against source evidence. The migration refuses dirty data and rolls back; it does not delete, reassign, round or convert future rows silently. Record every agreed repair in an operator change log and keep the original evidence.
3. Review inferred opening dates with the owner of each legacy account. Legacy dates use the earliest of account creation and recorded history, and set `opening_date_assumed=true`. That is an explicit assumption, not proof of the real opening date. If an assumed date is materially wrong, correct it through a reviewed administrator data-repair plan before locking in deployment. Do not repurpose a dated balance correction to silently rewrite the opening.
4. Export the existing member list to a private operator workflow. **Old `active` flags are untrusted**: the original client could set them. Collect trusted purchase/provisioning evidence independently. Do not mass-reactivate by copying the old flag.
5. Plan a maintenance window and stop old clients/writers. The new migration drops the old financial RPCs. The new frontend depends on the new schema. Mixed old/new deployments are intentionally incompatible at the protected write boundary.

## Staging migration and activation

Apply the five original migrations plus, in order:

- `20260918000000_secure_financial_boundary.sql`
- `20260918010000_reconciled_reads.sql`

Existing projects already have the first five. Do not replay them over populated tables or modify their migration history. Each new migration is transactional. The first migration disables old dashboard execution until the second replaces it. The security migration records previous active states in `private.entitlement_events` and changes them to **pending**, preserving finance records. If it fails, rollback and investigate; do not remove checks to force it through.

Provision a verified member through a trusted server/operator connection. Only `service_role` is granted EXECUTE at the API boundary; the database owner can perform administrative operations.

```sql
SELECT public.provision_access(
  '<verified-member-auth-uuid>'::uuid,
  'active',
  '<unique-reviewed-purchase-or-provisioning-reference>'
);
```

Use `inactive` for revocation and `pending` for review. Supply a **new unique reference for each state transition**. Retrying the same reference/status/member is a no-op and does not undo later revocation. Reusing a reference for another member/status rejects. Missing profiles are repaired from `auth.users` as pending before the trusted transition. Registration metadata cannot activate access.

Keep service-role/secret API keys and database credentials solely in the trusted provisioning environment. They are not frontend variables and are not included in this source package. Do not expose this RPC behind an unauthenticated helper endpoint. A future purchase integration must verify provider signatures and event provenance server-side, bind the verified purchase to an Auth UUID, enforce durable event idempotency/order (refund/revocation cannot be overwritten by an old purchase event), and call this provisioning RPC. An email match or a browser-supplied `paid=true` is not verification.

No automatic purchase/webhook verification is implemented in this release. The UI says that activation requires team verification and gives receipt/seller support plus a copyable account reference. Configure a real `VITE_SUPPORT_EMAIL` if available.

## Hosted configuration and gates

- Use the host's real HTTPS origin for Supabase Auth Site URL and an exact allowlist for signup confirmation and `/reset-password` redirects. Verify delivered emails, expired links, password changes, session restoration, refresh and global sign-out. Set rate limits, password policy and abuse controls in Auth.
- Verify final RLS/grants/RPC execution against real PostgREST with anon, active, pending, inactive and missing-profile users. Ensure `private` is not an exposed API schema. Include foreign IDs and direct INSERT/UPDATE/DELETE/TRUNCATE tests. Reconcile the deployed catalog with the migration source.
- Run the native PostgreSQL two-connection suite; PGlite's single backend does not prove lock-wait snapshots, deadlock behavior or simultaneous request safety. Then stress the same paths against a staging Supabase instance.
- Run the final source build with your **public** environment values. The current Vite/Nitro configuration targets Cloudflare; confirm the host entry and runtime configuration rather than assuming a generic Node server can run the worker bundle.
- Application responses set no-store, nosniff, no-referrer, Permissions-Policy, frame denial and a baseline CSP. Verify these on actual deployed routes, redirects and errors. Configure HTTPS/HSTS at the host. Add a nonce-aware strict script CSP compatible with TanStack hydration; this package does not claim strict XSS prevention. `frame-ancestors 'none'` deliberately blocks embedded previews unless an explicitly reviewed host policy is used.
- Verify host/framework telemetry independently. Application catch paths log only event codes and random references, but provider/proxy logs must also redact tokens, request bodies, URL fragments and financial payloads. Financial audit records belong only in protected database storage.
- Verify backup retention/restoration, recovery objectives and alert ownership. Private mutation and idempotency records grow with usage; archive audit records under a retention policy that preserves provenance. Do not delete idempotency receipts without a deliberate replay-window contract.
- Review query plans with realistic history volume. Cursor indexes exist, but substring search and balance-history validation are not constant-cost. Introduce verified snapshots/search indexes only if measurements justify them, preserving the current invariants.

Deploy schema and frontend during the planned window; provision only independently verified members. Confirm active/inactive member flows and reconcile every staged account before reopening. Do not revert to the insecure original schema as a routine rollback. Restore a verified backup or ship a reviewed forward correction if rollout fails, accounting for any writes made after deployment.
