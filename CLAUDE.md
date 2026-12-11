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

### 🔲 Langkah 2 — Rekonsiliasi Saldo Real + Laporan Kebocoran Biaya Bank

Belum dikerjakan. Scope:

- **RPC `reconcile_account(account_id, date, statement_balance, note, request_id)`**: server hitung delta = saldo m-banking − saldo sistem, insert `balance_adjustment` bila ≠ 0, simpan ke tabel `account_reconciliations(account_id, date, statement_balance, computed_balance, adjustment_id)`.
- **UI `correction-dialog.tsx`**: ubah input dari "selisih" menjadi "saldo real m-banking per tanggal"; server hitung delta.
- **Badge "Terakhir dicocokkan"** di account card — tanggal rekonsiliasi terakhir.
- **Laporan kebocoran**: fee per bank/kanal/bulan dari `fee_by_kind`, proyeksi tahunan ("BCA memakan Rp 312rb/tahun"), filter per akun.
- File yang diperkirakan terlibat: `supabase/migrations/20261212??????_reconciliation.sql`, `src/components/correction-dialog.tsx`, `src/routes/app.index.tsx`, `src/lib/finance.ts`, `src/lib/contracts.ts`.

---

### 🔲 Langkah 3 — Siap Jual (Lokalisasi + Lifetime Pro + PWA)

Belum dikerjakan. Scope:

- **Lokalisasi penuh Indonesia**: semua dialog (entry, account, correction, onboarding, settings), kategori default dalam Bahasa Indonesia.
- **Entitlement Lifetime Pro**: kolom `plan` di `profiles` (`free` / `pro`), gate fitur di RLS/RPC, integrasi `provision_access` webhook dari payment provider eksternal. Model: **sekali bayar (lifetime)**. Tidak ada payment SDK di browser.
- **Free vs Pro**:
  - Free: entri tak terbatas, maks 3 akun, transfer+fee, rekonsiliasi manual, ringkasan biaya.
  - Pro: akun tak terbatas, auto-posting admin, laporan kebocoran lengkap + proyeksi, preset bank terupdate, export CSV/PDF, budget.
- **PWA**: manifest, service worker, install prompt.
- File yang diperkirakan terlibat: `src/lib/i18n.tsx`, `src/lib/profile.ts`, `supabase/migrations/`, `public/manifest.json`, `src/routes/app.tsx` (feature gate).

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
