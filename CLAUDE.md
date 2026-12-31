# CLAUDE.md — Maylis Finance

Panduan cepat untuk AI coding assistant. Baca ini sebelum menyentuh kode apapun.
Rincian lengkap ada di [README.md](README.md) dan [docs/FINANCIAL_CONTRACT.md](docs/FINANCIAL_CONTRACT.md).

---

## Aturan wajib

1. **Jangan DML langsung** ke `accounts`, `transactions`, `transfers`, atau tabel finansial lainnya. Semua mutation harus lewat RPC PostgreSQL (`mutate_entry`, `manage_account`, dll.).
2. **PostgreSQL adalah satu-satunya sumber kebenaran saldo.** Jangan pindahkan balance validation ke browser.
3. **Money di TypeScript = integer cent** (`toMinor`). Ke RPC = decimal canonical string (`decimalAmount`). Tidak boleh floating point arithmetik pada nilai uang.
4. **Jangan force-push, rebase, amend, atau squash commit yang sudah dipush.** Repo ini terhubung ke Lovable — rewrite history merusak project di sisi mereka. Lihat [AGENTS.md](AGENTS.md).
5. **Jangan commit atau push** kecuali user memintanya secara eksplisit.
6. Tambahkan migration baru untuk perubahan schema; jangan edit migration yang sudah ada.
7. Setiap mutation finansial harus `refreshMoneyQueries` setelahnya.

---

## Stack

| Layer | Teknologi |
|---|---|
| Framework | React 19, TanStack Start + Router + Query |
| Backend | Supabase Auth + PostgreSQL |
| Validasi | Zod (`src/lib/contracts.ts`) |
| Styling | Tailwind CSS 4, Radix UI |
| Testing SQL | PGlite (`npm run test:db`), upgrade replay (`npm run test:upgrade`) |
| i18n | `useLanguage()` / `t()` dari `src/lib/i18n.tsx` — semua string baru wajib ada `id` dan `en` |

---

## Status roadmap

### ✅ Langkah 1 — Akurasi Biaya Bank (selesai 2026-12-12)

Semua item di bawah sudah diimplementasikan dan lulus tes lokal:

- **Migration** `supabase/migrations/20261211000000_bank_fees.sql`:
  - Tabel `account_fee_schedules` dan `fee_postings` (idempoten per periode)
  - Kolom `fee_kind` + `fee_account_id` pada `transfers`
  - Kolom `tax_amount`, `schedule_id`, `schedule_period` pada `transactions`
  - View `account_movements`, `account_balances`, `ledger_entries`, `ledger_page`, `dashboard_summary` diperbarui
  - RPC baru: `manage_fee_schedule`, `post_due_fees`, `skip_fee_posting`
- **Frontend**: `entry-dialog.tsx` (tombol cepat Tarik Tunai/Top-up, chip preset fee, pajak bunga live preview, peringatan fee dobel), `account-dialog.tsx` (seksi jadwal admin bulanan), `app.tsx` (auto-post + toast "Bulan ini gratis"), `app.index.tsx` (rincian `fee_by_kind` + `interest_tax`)
- **Contracts**: `src/lib/contracts.ts`, `src/lib/finance.ts`, `src/lib/i18n.tsx`
- **Verifikasi**: `npm run typecheck` PASS · `npm run lint` PASS · `npm run test:db` 44/44 · `npm run test:upgrade` 7/7

---

### ✅ Langkah 2 — Rekonsiliasi Saldo Real + Laporan Kebocoran Biaya Bank (selesai 2026-12-12)

- **Migration** `supabase/migrations/20261212000000_reconciliation.sql`: tabel `account_reconciliations`, view `account_reconciliation_status`, `account_balance_as_of`, RPC `reconcile_account` (idempoten, `p_expected_computed` anti-stale), RPC `fee_leak_report`.
- **Frontend**: `reconcile-dialog.tsx`, `reconcile-badge.tsx` ("Terakhir dicocokkan"), `fee-leak-card.tsx` (+ teaser di Quick Hub), `correction-dialog.tsx` tetap sebagai koreksi manual lanjutan; dialog entry/akun/hub/register dilokalisasi via `t()`.
- Perbaikan: chip fee sinkron, tombol simpan transfer nonaktif tanpa tujuan, seksi admin bulanan tak lagi tersembunyi, bug Zod `fee_by_kind` parsial.
- **Verifikasi (PGlite lokal, bukan hosted)**: typecheck PASS · lint 0 error · `npm test` 20/20 · `test:db` 64/64 · `test:upgrade` 8/8 · e2e Playwright 31/31 · build PASS.

---

### ✅ Langkah 3 — Siap Jual (selesai 2026-12-12, kecuali uji sandbox pembayaran)

- **Migration** `supabase/migrations/20261213000000_lifetime_pro.sql`: `profiles.plan`, `private.plan_grants`, RPC `grant_pro` (service_role), batas 3 akun Free (trigger), jadwal admin bulanan Pro-only (trigger), `fee_leak_report` terkunci untuk Free (`locked`), grandfather semua profil lama.
- **Edge Functions** `supabase/functions/create-checkout` + `payment-webhook` (Midtrans, verifikasi signature, harga persis); logika murni di `_shared/payments.ts`. Runbook: `docs/PRO_AND_PAYMENTS.md`. **Belum diuji ke Midtrans sandbox sungguhan.**
- **UI**: `upgrade-card.tsx`, plan/bahasa/pasang-app di Settings, state terkunci di kartu kebocoran dan dialog akun.
- **PWA**: `public/manifest.webmanifest`, ikon, `sw.js` (hanya aset statis), `offline.html`, install prompt (`src/lib/pwa.ts`).
- **Lokalisasi**: semua halaman app + auth + nav + kategori default (tampilan saja via `src/lib/labels.ts`). Meta `<title>` per-halaman masih statis.

---

### ✅ Langkah 4 — Audit produksi + migrasi ke Vercel (selesai 2026-12-13)

- **Deploy target** diubah dari Cloudflare → Vercel. Preset Nitro di-pin di `vite.config.ts` (`nitro: { preset: "vercel" }`). `vercel.json` memasang baseline security headers di semua route (termasuk aset statis). `.wrangler/`/`.output/` dihapus, `.gitignore` disesuaikan untuk `.vercel/`.
- **Keamanan dependensi**: `bun audit --prod` → **0 vuln** (sebelumnya 10 vuln). Override seroval 1.9.1 + seroval-plugins 1.9.0 + brace-expansion + minimatch + ws + shell-quote + cross-spawn + source-map-js + zod. Zod direct dep dinaikkan ke v4.6.7 (kode kompatibel). `@tanstack/react-router` 1.170.41 + `router-plugin` 1.168.42 untuk alignment dengan `react-start@1.168.60`. 3 warning dev-only tersisa (launch-editor via Lovable devtools) — tidak masuk production bundle, di-toleransi di CI dengan `bun audit || true`.
- **Edge Functions**: migrasi dari `node:buffer`/`node:crypto` ke Web Crypto API; nonce 12-char hex via `crypto.randomUUID` (anti-tabrakan); CORS allowlist exact origin (bukan `*` wildcard); `callbacks.finish` eksplisit ke `${APP_URL}/app/settings?paid=1`; signature-tidak-valid → `200 ignored` (bukan 401); hanya satu nama env `MIDTRANS_SERVER_KEY` (bukan dua).
- **Dead code privileged dihapus**: `src/integrations/supabase/client.server.ts` + `auth-middleware.ts` (tidak pernah diimpor; mereferensikan `SUPABASE_SERVICE_ROLE_KEY` yang tidak boleh di-set di Vercel).
- **UI**: `UpgradeCard` pakai `useRef` sebagai guard double-submit sinkron (batch state React tidak cukup). Pesan error Supabase client tidak membocorkan nama variable env ke browser.
- **Dokumentasi**: `docs/DEPLOYMENT_RUNBOOK.md` di-rewrite untuk Vercel. `docs/PRO_AND_PAYMENTS.md` + checklist sandbox→production. `.env.example` memisahkan public/server/Edge Function secrets dengan jelas.
- **Tes baru**: `tests/payments.test.ts` (PAY-01..06), `tests/vercel-build.test.ts` (BUILD-01, BUILD-02), `tests/hardening.test.ts` (no-service-role-in-src, no-client-imports-server).
- **Verifikasi (PGlite lokal, bukan hosted)**: typecheck · lint 0 error · `npm test` 32/32 · `test:db` 71/71 · `test:upgrade` 8/8 · `bun audit --prod` 0 vuln · `npm run build` PASS (`.vercel/output/`, Node 22.x).

---

### ✅ Langkah 5 — Empat Pos Virtual + Redesign (2026-12-28)

- **Migration** `20261229000000_virtual_pockets.sql` (jurnal `pocket_moves`, `transactions.pocket`, RPC `set_pockets` dan `pocket_summary`) dan `20261229003000_payday_month_end.sql` (tanggal gajian 1–31). Jalankan sebelum deploy frontend.
- **Perhitungan murni** `src/lib/{pockets,emergency-fund}.ts`; rumus di `docs/FINANCIAL_CONTRACT.md`.
- **Beranda** `/app`: `home-hero`, `info-banner`, `quick-actions`, `pocket-summary-card`. Dashboard lama ada di `/app/report`.
- **Pos** `/app/money-plan`: `pocket-breakdown`, `pocket-setup-dialog`, `purchase-simulator`, `payday-card` (Pro), `money-profile-sheet`. Sumber pos di form pengeluaran: `pocket-source.tsx`.
- **Free**: 4 pos, simulasi, sumber pos. **Pro**: tanggal gajian, pengali, dan target dana darurat kustom.
- **Paling akhir**: `20261229010000_remove_legacy_money_fields.sql`, hanya setelah frontend ini aktif di production. Sesudahnya jangan ulangi dua migrasi di atas.

---

## Pedoman desain (Clean Modern Fintech, terang/gelap, biru langit)

- Pakai token, jangan warna mentah: `bg-card`, `bg-surface`, `bg-tint`, `text-foreground`, `text-muted-foreground`, `border-border`. Semua token ada di `src/styles.css` untuk `:root` dan `.dark`.
- `bg-primary` (#0369A1) hanya untuk isian solid dengan teks putih. Tautan, ikon, dan teks aktif memakai `text-brand`. Teks bahaya/sukses: `text-danger`, `text-success`.
- #38BDF8 hanya cahaya dekoratif atau aksen di mode hitam, jangan jadi latar teks putih.
- Sudut `rounded-2xl`/`rounded-3xl`, border 1px, bayangan lembut (`shadow-soft`, `shadow-card`). Border hitam tebal dan bayangan keras dilarang.
- Tema diatur `src/lib/theme.ts` (kunci `maylis_theme`, skrip anti-FOUC di `__root.tsx`).
- Gerak: semua animasi ada di `src/motion.css` + `src/lib/motion.ts`, tanpa library tambahan. Umpan balik 200–250ms, masuk halaman 400ms, scroll reveal 600ms. Hanya transform, translate, scale, rotate, dan opacity yang bergerak.
- Kartu (`.card-surface` dkk.) otomatis muncul saat di-scroll. Pakai `lift` untuk kartu yang terangkat saat hover, `press` untuk elemen yang ditekan, `skeleton` untuk loading, `bar-grow` untuk bar, dan prop `loading` di `Button`.
- `prefers-reduced-motion` mematikan semua animasi. Jangan animasikan angka uang dengan hitungan naik, karena angka di tengah jalan salah.
- Mobile-first 360–430px, target sentuh minimal 44px, setiap teks punya ID dan EN.
- `tests/design.test.ts` menjaga kontras WCAG AA dan larangan gaya lama.

---

## File kritis yang sering diubah

- `supabase/migrations/` — otoritas finansial
- `src/lib/finance.ts` — RPC wrapper + React Query hooks
- `src/lib/contracts.ts` — Zod response mapping
- `src/lib/money.ts` — parsing + minor-unit conversion
- `src/lib/i18n.tsx` — semua string UI (wajib id + en)
- `src/components/entry-dialog.tsx` — input transaksi/transfer
- `src/components/account-dialog.tsx` — lifecycle akun + jadwal fee
- `src/routes/app.tsx` — protected gate + auto-post fees
- `tests/database*.mjs` — SQL regression

## Verifikasi sebelum selesai

```sh
npm run typecheck   # wajib 0 error
npm run lint        # wajib 0 error baru
npm run test:db     # wajib semua PASS
npm run test:upgrade
```

Jangan klaim hosted/Supabase/native PostgreSQL PASS hanya karena PGlite PASS.
