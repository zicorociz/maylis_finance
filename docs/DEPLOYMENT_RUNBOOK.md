# Deployment runbook — Vercel + Supabase + Midtrans

Target hosting final: **Vercel** (SSR via Nitro `vercel` preset, Node 22.x). Backend dan pembayaran tetap di Supabase (PostgreSQL + Auth + Edge Functions) dan Midtrans (Snap). Bagian ini menggantikan runbook Cloudflare sebelumnya.

## Sebelum menyentuh project hosted

1. **Backup**. Backup schema, Auth users, dan data finansial Supabase. Restore ke project staging terisolasi dan buktikan restore bekerja. Jangan pernah mengarahkan harness fixture (`tests/database.mjs`) ke Supabase sungguhan — harness membuat mock schema `auth` & roles sendiri.
2. **Preflight**. Jalankan `supabase/operations/preflight.sql` sebagai database owner di copy staging. Tinjau pelanggaran ownership/kategori, nilai non-finite, tanggal di masa depan, dan saldo historis negatif dengan bukti asli. Migrasi menolak data kotor dan rollback; tidak ada baris yang dihapus, diubah, dibulatkan, atau dikonversi diam-diam.
3. **Inferred opening dates**. Legacy opening dates menggunakan minimum dari tanggal pembuatan akun dan riwayat tercatat, dengan `opening_date_assumed=true`. Konfirmasi dengan pemilik tiap akun legacy sebelum deploy.
4. **Member list**. Export daftar member ke operator trusted workflow. Flag `active` lama tidak tepercaya. Kumpulkan bukti pembelian terverifikasi secara terpisah.
5. **Maintenance window**. Rencanakan window dan hentikan writer lama. Migrasi baru menghapus RPC finansial lama; frontend baru bergantung pada schema baru. Deployment campuran old/new sengaja tidak kompatibel di write boundary.

## Urutan migrasi (hosted)

Lima migrasi asli + enam migrasi forward:

1. `20260812040843_7813ff40-…sql`
2. `20260812040908_428ba38d-…sql`
3. `20260814232310_46f9897b-…sql`
4. `20260906221126_1fe18b39-…sql`
5. `20260906221158_6399c676-…sql`
6. `20260918000000_secure_financial_boundary.sql`
7. `20260918010000_reconciled_reads.sql`
8. `20261101000000_activate_on_email_confirmation.sql`
9. `20261211000000_bank_fees.sql`
10. `20261212000000_reconciliation.sql`
11. `20261213000000_lifetime_pro.sql`

Setiap migrasi transaksional. **Jangan edit** lima migrasi asli; untuk perubahan skema, selalu tambahkan forward migration baru.

Member aktivasi lewat `service_role` + `provision_access` (sebelum Lifetime Pro) dan `grant_pro` (Pro):

```sql
-- Verifikasi member (service_role):
select public.provision_access('<auth-uuid>'::uuid, 'active', '<unique-reference>');
-- Berikan Lifetime Pro manual (service_role, misal untuk refund balik):
select public.grant_pro('<auth-uuid>'::uuid, 'manual:<reason>', 'manual');
```

`service_role` key tidak boleh ada di frontend, di `VITE_*`, atau di Vercel Environment Variables. Simpan hanya di Supabase (otomatis tersedia ke Edge Functions) dan di admin workflow terpisah.

## Deploy ke Vercel

### Konfigurasi project

- **Framework Preset**: *Other* (Vercel otomatis mendeteksi `.vercel/output/` dari Nitro, jangan pilih "Vite" karena akan override).
- **Build Command**: `npm run build`
- **Install Command**: `bun install --frozen-lockfile --ignore-scripts` (sesuai `packageManager`), atau biarkan default `npm install`.
- **Output Directory**: kosongkan — Nitro menulis ke `.vercel/output/` yang Vercel kenali native.
- **Node.js Version**: **22.x** (match `engines` di `package.json`). Nitro build output menandai runtime `nodejs22.x`.

### Environment Variables (Vercel → Project → Environment Variables)

Set untuk setiap environment (Development, Preview, Production):

| Nama | Nilai |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` (public key) |
| `SUPABASE_URL` | sama seperti `VITE_SUPABASE_URL` |
| `SUPABASE_PUBLISHABLE_KEY` | sama seperti `VITE_SUPABASE_PUBLISHABLE_KEY` |
| `VITE_SUPPORT_EMAIL` | opsional, email support yang tampil di layar access pending/inactive |

**Jangan** set `SUPABASE_SERVICE_ROLE_KEY`, `MIDTRANS_SERVER_KEY`, atau secret apa pun di Vercel. Secret pembayaran dan service role hanya hidup di Supabase Edge Function secrets (lihat `docs/PRO_AND_PAYMENTS.md`).

### Security headers

`vercel.json` memasang baseline keamanan di semua route (termasuk aset statis yang tidak lewat SSR handler):

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `X-Frame-Options: DENY`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Content-Security-Policy: base-uri 'self'; object-src 'none'; frame-ancestors 'none'`
- `Strict-Transport-Security: max-age=63072000; includeSubDomains`

SSR responses dari `src/server.ts` menambahkan `Cache-Control: no-store` via `secureResponse()`. Aset statis di `/assets/*` di-cache 1 tahun immutable. Service worker (`/sw.js`) `max-age=0, must-revalidate`.

### Build output verifikasi

Setelah build pertama kali:

```sh
ls .vercel/output/
# config.json  functions/  nitro.json  static/
cat .vercel/output/nitro.json | grep preset
# "preset": "vercel"
```

Tes `tests/vercel-build.test.ts` (BUILD-01, BUILD-02) mem-pin preset Vercel di `vite.config.ts` dan header keamanan di `vercel.json`, sehingga sebuah commit yang tanpa sengaja mengembalikan preset Cloudflare atau menghapus header akan menggagalkan CI.

## Supabase Auth

- **Site URL**: origin production Vercel-mu (contoh `https://maylis.app`).
- **Redirect URL allowlist**: `https://maylis.app/*`, dan setiap preview domain `https://<id>-<project>.vercel.app/*` yang ingin kamu test. Tanpa allowlist, link email konfirmasi/reset akan ditolak oleh Supabase.
- **Custom SMTP**: wajib untuk production (default SMTP Supabase rate-limited dan dari domain `supabase.io` yang sering masuk spam). Gunakan Resend/Postmark/SES, set DKIM + SPF untuk domain pengirim.
- **Password policy & rate limiting**: aktifkan di Auth → Rate Limits.

## Supabase Edge Functions

Deploy `create-checkout` dan `payment-webhook` sesuai `docs/PRO_AND_PAYMENTS.md`. Set Payment Notification URL di dashboard Midtrans ke `https://<project-ref>.supabase.co/functions/v1/payment-webhook`.

## Gate yang masih terbuka

- [ ] Native concurrency PostgreSQL dijalankan dan lolos (CI `native-postgres` job).
- [ ] Populated staging database melewati preflight dan forward migration.
- [ ] Data legacy serta inferred opening date ditinjau oleh pemilik akun.
- [ ] Legacy entitlements direaktivasi hanya dari evidence pembelian tepercaya.
- [ ] Hosted Auth email, reset, refresh, session, RLS, grant, dan direct-DML denial diverifikasi.
- [ ] Payment webhook signature + idempotency + wrong-amount diverifikasi di sandbox Midtrans.
- [ ] Vercel deploy berhasil, semua security headers verifikasi di `curl -sI` production URL.
- [ ] Backup/restore, monitoring, support ownership, dan retention ditetapkan.
- [ ] Physical iOS/Android, Safari/Firefox, screen reader, dan contrast diuji.

## Rollback

Deployment tidak boleh "revert ke schema insecure lama" sebagai cara rollback rutin. Opsi:

1. Rollback deployment Vercel (git revert) → UI lama tetap kompatibel dengan schema terbaru selama migrasi tidak menghapus kolom yang masih dipakai UI lama.
2. Kalau migrasi SQL yang gagal, restore dari backup verifikasi, bukan drop-and-recreate.
