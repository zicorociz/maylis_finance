# Maylis Finance

Maylis Finance adalah aplikasi pencatat keuangan pribadi berbasis React dan
TypeScript yang dirancang untuk melacak kekayaan dalam rupiah secara manual.
Data keuangan bersifat pribadi, bersumber dari PostgreSQL milik Supabase, dan
seluruh operasi finansial utama dijalankan melalui RPC database yang dilindungi
oleh RLS, member lock, validasi harian, serta audit trail.

Dokumentasi ini ditujukan untuk developer dan AI coding assistant. Bagian
terakhir menjelaskan masalah asli yang diselesaikan, batasan saat ini, serta
aturan yang wajib dipertahankan saat mengubah project.

> **Status rilis:** implementasi keamanan dan kontrak keuangan telah ditulis,
> tetapi deployment produksi belum boleh dianggap aman sampai seluruh gate
> eksternal selesai. PGlite dan browser fixture membuktikan banyak perilaku
> lokal, namun belum membuktikan konfigurasi Supabase yang benar-benar hosted,
> native PostgreSQL multi-session, maupun proses provisioning pembelian.

## Ringkasan fitur

- Dashboard kekayaan aktual dan perubahan per periode.
- Empat pos virtual lintas bank: dana darurat, tabungan, pengeluaran bulanan aman, dan pengeluaran harian aman.
- Tanggal gajian kustom untuk jatah harian (Pro).
- Simulasi beli barang dan pilihan sumber pos saat mencatat pengeluaran.
- Tema putih (default) dan hitam dengan aksen biru langit.
- Akun bank, e-wallet, tunai, dan lainnya.
- Pemasukan, pengeluaran, bunga, biaya bank/admin, dan transfer internal.
- Koreksi saldo bertanggal yang tidak dapat diedit atau dihapus.
- Riwayat transaksi berhalaman dengan pencarian dan filter.
- Arsip akun tanpa mengubah kekayaan atau riwayat historis.
- Profil, privasi tampilan saldo, reset password, dan pengaturan akun.
- Antarmuka bilingual Indonesia/Inggris dengan penyimpanan pilihan bahasa lokal.
- Jadwal admin bulanan otomatis dan idempoten dengan opsi "Bulan ini gratis" per sesi.
- Klasifikasi kanal fee transfer: BI-FAST, Online/SKN/RTGS, ATM, Top-up, QRIS, dan Lainnya.
- Pajak bunga (PPh 20%) disimpan terpisah, dikurangi dari bunga diterima, dan dilaporkan di dashboard.
- Tombol cepat Tarik Tunai dan Top-up E-wallet dengan preset fee default.
- Registrasi member berstatus `pending`, `inactive`, atau `active`.
- Pendaftaran hanya dapat diaktivasi melalui proses pihak tepercaya di luar
  browser.

## Masalah yang ingin diselesaikan

Versi dasar project memiliki risiko kritis pada beberapa area:

1. **Autorisasi member dapat diubah sendiri**
   - Pengguna lama dapat mengubah atau memulihkan status akses sendiri.
   - Versi ini membuat profil tidak dapat ditulis lewat API umum dan memperlakukan
     status lama sebagai tidak tepercaya.

2. **Penulis finansial berada terlalu dekat dengan browser**
   - `INSERT`, `UPDATE`, dan `DELETE` langsung dapat melewati validasi saldo.
   - Versi ini mencabut DML langsung untuk financial tables dan memakai RPC
     terverifikasi sebagai satu-satunya write boundary.

3. **Referensi akun/kategori lintas pengguna dapat diterima**
   - Versi ini memperkuat foreign key komposit, trigger kepemilikan, validasi
     RPC, RLS, dan preflight migrasi.

4. **Saldo dan dashboard dapat tidak konsisten**
   - Arsip, tanggal pembukuan, opening balance, koreksi, transfer, dan fee pernah
     dihitung dengan scope yang berbeda.
   - Versi ini menghitung wealth, period endpoints, dan operating flows secara
     independen, lalu mengecek reconciliation gap.

5. **Uang dapat menjadi negatif atau bernilai pecahan tidak valid**
   - Versi ini memakai sent integer di TypeScript, decimal canonical di RPC,
     batas maksimum, serta pemeriksaan saldo harian melalui seluruh riwayat.

6. **Pembelian tidak memiliki verifikasi tepercaya**
   - Project tidak mengandung payment SDK, webhook, atau pembuktian pembelian.
   - Aktivasi/penonaktifan member harus dilakukan melalui service/trusted
     operator yang terpisah dan memiliki audit evidence.

Rincian dan bukti per temuan tersedia di
[REMEDIATION_REPORT.md](REMEDIATION_REPORT.md).

## Teknologi

| Area | Teknologi |
| --- | --- |
| Framework | React 19, TanStack Start, TanStack Router |
| Bahasa | TypeScript |
| State server | TanStack Query |
| Backend | Supabase Auth dan PostgreSQL |
| Styling | Tailwind CSS 4, Radix UI, CSS application |
| Validasi browser | Zod |
| Date | `date-fns` dan aturan Asia/Jakarta UTC+7 |
| Testing SQL/browser | PGlite, PostgreSQL native, Playwright |
| Build/host target | Vite, Nitro preset `vercel` (Node 22.x) |
| Dependency manager | Bun 1.4.2; lock file `bun.lock` |

Versi Node yang didukung dalam `package.json`: Node `>=22.16 <25`.

## Struktur project

```text
src/
  routes/                    Route TanStack berbasis file
  components/                Layout, dialog, ledger, dan UI primitives
  lib/                       Auth, profile, privacy, money, finance, dashboard
  integrations/supabase/     Supabase browser/server clients dan generated types

supabase/
  migrations/                Lima migration asli dan migration remediasi/aktivasi
  operations/preflight.sql   Pemeriksaan legacy sebelum migrasi forward

tests/
  *.test.ts                  Money, state, dan hardening unit tests
  database*.mjs              Schema, SQL, upgrade, permission, dan concurrency
  browser/app.spec.ts        UI dan database-backed browser journeys

docs/
  FINANCIAL_CONTRACT.md      Kontrak keuangan lengkap
  DEPLOYMENT_RUNBOOK.md      Langkah deployment dan trusted provisioning
  REMEDIATION_MAP.json       Mapping temuan ke perubahan

.github/workflows/verify.yml  CI application dan native PostgreSQL
```

> Jangan mengubah `src/routeTree.gen.ts` secara manual. Route ditambahkan sebagai
> file `.tsx` di `src/routes/`.

## Route utama

| Route | Fungsi |
| --- | --- |
| `/` | Landing/public entry |
| `/login`, `/register` | Sign-in dan registrasi |
| `/forgot-password`, `/reset-password` | Pemulihan password |
| `/app` | Beranda: total uang, aksi cepat, pos, transaksi terakhir |
| `/app/report` | Laporan lengkap: grafik, biaya bank, pencocokan saldo |
| `/app/accounts` | Daftar dan pengelolaan akun |
| `/app/accounts/:accountId` | Detail akun dan koreksi |
| `/app/transactions` | Ledger, pencarian, filter, dan pagination |
| `/app/onboarding` | Onboarding member aktif |
| `/app/settings` | Profil, bahasa/privasi, dan password |
| `/app/money-plan` | Pos virtual, simulasi beli barang, siklus gajian (Pro) |
| `/app/budget` | Halaman scope yang belum diimplementasikan |

Protected route `/app` memerlukan:

1. Supabase session valid.
2. Profile yang tersedia.
3. `access_status === "active"`.
4. Onboarding selesai, kecuali route onboarding itu sendiri.

Status `pending`, `inactive`, atau profile yang hilang tidak memberi akses ke
data finansial.

## Setup lokal

Gunakan Node 22.16–24 dan Bun 1.4.2.

```sh
bun install --frozen-lockfile --ignore-scripts
cp .env.example .env
npm run dev
```

Aplikasi default dijalankan melalui Vite. Browser suite menyediakan server dan
konfigurasi Supabase fixture sintetis sendiri.

## Konfigurasi environment

Salin `.env.example` ke `.env`, lalu isi dengan nilai Supabase milik project
staging atau pengembangan:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_replace_with_your_public_key
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_replace_with_your_public_key
VITE_SUPPORT_EMAIL=support@example.com
```

Jangan pernah memasukkan salah satu dari berikut ke variabel `VITE_*`:

- `service_role` key
- Secret key
- Database password
- JWT/admin credential

Browser hanya boleh menggunakan public/publishable key. Aktivasi member,
rotasi credential, dan provisioning entitlement membutuhkan service/trusted
environment di luar aplikasi browser.

## Arsitektur data dan keamanan

### Penulis finansial

PostgreSQL adalah sumber kebenaran. Browser tidak boleh mengubah tabel
`accounts`, `transactions`, `transfers`, atau tabel financial lainnya secara
langsung.

RPC utama:

- `mutate_entry` untuk create/edit/delete entry dan transfer (mendukung `feeKind`, `feeAccountId`, `taxAmount`).
- `manage_account` untuk lifecycle akun.
- `manage_category` untuk kategori yang boleh dikelola.
- `save_profile` untuk perubahan profil yang aman.
- `provision_access` untuk trusted activation/revoke; hanya boleh dipanggil oleh
  trusted role.
- `manage_fee_schedule` untuk buat/ubah/nonaktifkan jadwal admin bulanan.
- `post_due_fees` untuk posting admin bulanan yang belum tercatat (idempoten per periode).
- `skip_fee_posting` untuk membatalkan posting bulan ini ("Bulan ini gratis").
- `set_pockets` dan `save_money_profile` untuk pos virtual dan pengaturannya (tidak memindahkan uang).

Setiap mutation member harus:

- Mengunci row profile member dengan `private.lock_member()`.
- Memvalidasi status `active`.
- Berjalan pada `READ COMMITTED`.
- Memvalidasi kepemilikan seluruh akun dan kategori.
- Memeriksa saldo harian yang terdampak.
- Menyimpan audit before/after pada tabel private.
- Menggunakan idempotency key untuk create yang tidak aman jika diulang.

Retry create yang sama mengembalikan efek yang sama. Mengubah payload dengan
idempotency key yang sama ditolak.

### RLS dan grants

RLS tetap mengizinkan authenticated member membaca hanya data miliknya, tetapi
direct mutation dicabut. `private` tidak boleh diexpose sebagai API schema.
Pending, inactive, dan missing-profile pengguna ditolak pada read/write financial
boundaries.

## Kontrak keuangan penting

Aturan lengkap berada di [docs/FINANCIAL_CONTRACT.md](docs/FINANCIAL_CONTRACT.md).
Ringkasannya:

- Mata uang IDR, maksimum dua desimal.
- Format input hanya angka dan satu separator `.` atau `,`.
- Tidak boleh ada grouping, exponent, atau currency prefix.
- Booking date tunggal mengikuti Asia/Jakarta UTC+7.
- Future date, blank/malformed money, dan negative principal ditolak.
- Opening balance efektif pada tanggal pembukaannya.
- Akun archived tetap dihitung dalam wealth historis dan saat ini.
- Income/interest menambah wealth; expense dan fee mengurangi wealth.
- Transfer internal membatalkan principal antar akun; hanya fee yang mengurangi
  wealth. Fee dapat dibebankan dari akun sumber atau akun lain (`fee_account_id`).
- Bunga: `tax_amount` dikurangi dari principal diterima; dilaporkan sebagai `interest_tax` di dashboard.
- Admin bulanan: diposting sekali per periode via `post_due_fees`; bisa dilewati bila saldo sehari sebelum tanggal potong memenuhi syarat waive, atau dibatalkan manual via `skip_fee_posting`.
- Koreksi saldo adalah signed adjustment, bukan income atau expense.
- Opening dan type akun dikunci setelah akun memiliki ledger history.
- Koreksi lampau tidak boleh diedit/dihapus; buat koreksi pembalik baru.
- Saldo akhir setiap hari tidak boleh negatif.
- Dated entry yang dipindah dapat mengubah pemeriksaan saldo pada setiap hari
  terdampak.

### Aturan archived account

Arsip bukan penghapusan financial history:

- Aktif/nonaktif hanya memilih akun untuk entry baru.
- Semua active dan archived account berkontribusi pada current wealth.
- Historical flow, period endpoint, chart, dan reconciliation tetap mencakup
  archived account.
- Account dengan history tidak dapat dihapus; gunakan archive/restore.
- Account unused dapat dihapus setelah konfirmasi dampak opening balance.

### Reconciliation

Dashboard menggunakan dua jalur perhitungan independen:

1. Starting/ending money dihitung dari normalized movement stream.
2. Income, expense, interest, opening, correction, dan fee dihitung langsung
   dari tabel operasi.

Gap adalah perbedaan ending minus starting minus net financial change. Gap nol
berarti kedua jalur project setuju; gap nol bukan bukti bahwa pencatatan pengguna
sudah cocok dengan rekening bank.

## Migrasi database

Urutan migrasi yang dikenali project:

1. `20260812040843_7813ff40-980a-4dc5-ab42-0b1959084e64.sql`
2. `20260812040908_428ba38d-df9d-49d6-9a5e-d321e13e044f.sql`
3. `20260814232310_46f9897b-8557-4c33-af2e-b2f5ddef3d95.sql`
4. `20260906221126_1fe18b39-1972-4590-8282-11c11e0b66c4.sql`
5. `20260906221158_6399c676-307d-4acd-863e-3b31b4614ee4.sql`
6. `20260918000000_secure_financial_boundary.sql`
7. `20260918010000_reconciled_reads.sql`
8. `20261101000000_activate_on_email_confirmation.sql`
9. `20261211000000_bank_fees.sql`
10. `20261212000000_reconciliation.sql`
11. `20261213000000_lifetime_pro.sql`
12. `20261228000000_money_allocation.sql`
13. `20261229000000_virtual_pockets.sql`
14. `20261229003000_payday_month_end.sql`
15. `20261229010000_remove_legacy_money_fields.sql` (hanya setelah frontend baru aktif di production)

Jangan mengedit lima migration asli. Jangan replay migration lama pada database
yang sudah berisi data. Untuk database existing, jalankan
`supabase/operations/preflight.sql` pada staging dan ikuti
[deployment runbook](docs/DEPLOYMENT_RUNBOOK.md).

Migration forward pertama menutup write boundary lama dan mengubah semua access
lama menjadi pending. Migration kedua membangun read/RPC reconciliation.
Migration ketiga menyelaraskan activation setelah konfirmasi email. Migration
keempat (`20261211`) menambahkan `account_fee_schedules`, `fee_postings`,
kolom `fee_kind`/`fee_account_id` pada transfers, dan kolom `tax_amount`/
`schedule_id`/`schedule_period` pada transactions; memperbarui semua view dan
RPC terdampak; menambahkan RPC `manage_fee_schedule`, `post_due_fees`, dan
`skip_fee_posting`.

## Perintah pengembangan

```sh
npm run dev          # start Vite development server
npm run build        # production bundle
npm run preview      # preview bundle
npm run typecheck    # TypeScript --noEmit
npm run lint         # ESLint
npm test             # money/state/hardening tests
npm run test:db      # PGlite SQL test, atau native PostgreSQL jika env diset
npm run test:upgrade # replay migrated original schema
npm run test:e2e     # Playwright browser suite
npm run check        # typecheck + lint + unit + db + upgrade + build
npm run types:generate # generate Supabase TypeScript types
bun audit            # dependency advisory scan
```

Native PostgreSQL multi-session hanya boleh diarahkan ke database baru, kosong,
dan disposable:

```sh
TEST_DATABASE_URL='<disposable-database-url>' \
ALLOW_DISPOSABLE_DATABASE=yes \
npm run test:db
```

Jangan menjalankan mode ini terhadap production atau database Supabase existing.
Harness membuat mock Auth schema dan roles sendiri.

## Cakupan verifikasi

Catatan verifikasi lokal terakhir (2026-12-28, setelah pos virtual dan redesign):

| Cek | Status lokal |
| --- | --- |
| TypeScript (`npm run typecheck`) | PASS |
| ESLint (`npm run lint`) | PASS — 0 error, 16 warning React Fast Refresh lama |
| Unit, state, dan payments (`npm test`) | PASS — 58/58 |
| SQL regression PGlite (`npm run test:db`) | PASS — 87/87 (PGlite) |
| Populated original-schema upgrade (`npm run test:upgrade`) | PASS — 11/11 (PGlite) |
| Vercel production build (`npm run build`) | PASS (`.vercel/output/`) |
| Dependency audit (`bun audit --prod`) | PASS — 0 vulnerabilities |
| Browser journeys (Playwright, fixture lokal) | PASS — 44/44 |
| Native two-connection PostgreSQL | BELUM DILAKSANAKAN |
| Hosted Supabase Auth/PostgREST | BELUM DILAKSANAKAN |

Lihat [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md) untuk command dan bukti
yang tepat. Status PASS hanya berarti boundary lokal yang disebutkan telah
terverifikasi; status tersebut bukan klaim bahwa staging atau production sudah
aman.

CI mencakup application checks dan PostgreSQL 17 native service pada
`.github/workflows/verify.yml`. CI tetap harus dijalankan dan hasilnya ditinjau.

## Gate yang masih terbuka

Deployment tidak boleh dilanjutkan sampai gate berikut selesai:

- [ ] Native concurrency PostgreSQL dijalankan dan lolos.
- [ ] Populated staging database melewati preflight dan forward migration.
- [ ] Data legacy serta inferred opening date ditinjau oleh pemilik akun.
- [ ] Legacy entitlements direaktivasi hanya dari evidence pembelian tepercaya.
- [ ] Hosted Auth email, reset, refresh, session, RLS, grant, dan direct-DML
  denial diverifikasi.
- [ ] Vercel runtime, redirect, CSP, headers, telemetry, dan secret isolation
  diverifikasi.
- [ ] Backup/restore, monitoring, support ownership, dan retention ditetapkan.
- [ ] Physical iOS/Android, Safari/Firefox, screen reader, dan contrast diuji.

Detail gate tersedia di
[EXTERNAL_VERIFICATION_GATES.md](EXTERNAL_VERIFICATION_GATES.md).

## Scope yang sengaja belum tersedia

Fitur berikut tidak ada atau tidak boleh diklaim sudah tersedia:

- Sinkronisasi bank/API.
- Scheduled atau future transaction (admin bulanan diposting otomatis oleh sistem, bukan oleh user).
- Budget dan survival-mode calculation.
- Payment processing.
- Purchase receipt/webhook verification.
- Automatic activation/pembelian.
- OCR atau bank statement import.
- Full off-platform tax/reporting.
- Strict CSP nonce-based XSS protection.
- Cross-browser/device/accessibility audit lengkap.

Budget route adalah placeholder/placeholder disclosure, bukan implementasi
budget.

## Panduan untuk AI coding assistant

Saat mengubah project ini, ikuti urutan berikut:

1. Jelaskan akar masalah dan file yang diperkirakan terlibat.
2. Baca migration, RPC, Zod contract, dan test terkait sebelum mengubah money
   atau authorization.
3. Pertahankan PostgreSQL sebagai authoritative ledger; jangan memindahkan
   balance validation ke browser.
4. Jangan menambah `INSERT`/`UPDATE`/`DELETE` langsung pada financial tables.
5. Pertahankan sent integer, decimal canonical, dan strict Zod response mapping.
6. Jangan mengubah lima migration asli. Tambahkan forward migration baru untuk
   perubahan schema.
7. Pertahankan semua akun active dan archived dalam wealth scope.
8. Jangan membuat opening balance, archived status, fee, atau correction menjadi
   income/expense secara diam-diam.
9. Jangan menganggap status `active` lama sebagai bukti pembelian sah.
10. Setiap mutation finansial harus refresh semua account, ledger, dashboard
   period, dan paginated history yang relevan.
11. Gunakan test terkecil yang membuktikan perubahan, lalu jalankan typecheck,
   lint, SQL test, upgrade test, dan browser test sesuai dampak.
12. Jangan mengklaim hosted/Supabase/native verification PASS hanya karena test
   PGlite atau browser fixture PASS.
13. Jika requirement bertentangan dengan kontrak finansial, catat konflik dan
   jangan mendiamkan atau mengubah kontrak tanpa eksplisit.

File yang paling sering menjadi titik perubahan:

- `src/lib/finance.ts`: financial RPC wrapper dan React Query.
- `src/lib/dashboard.ts`: period and reconciliation query.
- `src/lib/money.ts`: parsing dan minor-unit conversion.
- `src/lib/contracts.ts`: Zod validation response.
- `src/lib/auth.tsx` dan `src/lib/profile.ts`: identity/access state.
- `src/routes/app.tsx`: protected app gate.
- `src/components/entry-dialog.tsx`: transaction/transfer input.
- `src/components/account-dialog.tsx`: account lifecycle.
- `src/components/correction-dialog.tsx`: signed adjustment.
- `supabase/migrations/`: financial database authority.
- `tests/`: regression yang harus ditambah bila perilaku berubah.
