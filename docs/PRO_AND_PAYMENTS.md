# Lifetime Pro — runbook pembayaran (Midtrans)

Status: kode + 7 tes unit sudah siap. **Belum diuji ke Midtrans sandbox sungguhan** — jalankan sandbox dulu (langkah 5) sebelum pindah ke production.

## 1. Database

Jalankan migrasi berikut di Supabase (SQL editor atau `supabase db push`):

- `supabase/migrations/20261213000000_lifetime_pro.sql`

Semua profil yang sudah ada otomatis jadi Pro (grandfathered) dengan referensi audit `grandfather:<user_id>`. Pengguna yang mendaftar setelahnya mulai dari Free (maks 3 akun, laporan kebocoran biaya hanya total bulan ini, admin bulanan otomatis terkunci).

Verifikasi:

```sql
select plan, count(*) from public.profiles group by plan;
select source, count(*) from private.plan_grants group by source;
```

Jumlah profil `pro` harus sama dengan jumlah baris `grandfather`.

## 2. Secrets Edge Function

Set di Supabase Dashboard → Project Settings → Edge Functions → Secrets, atau CLI:

```sh
supabase secrets set \
  MIDTRANS_SERVER_KEY=SB-Mid-server-xxxxxxxxxxxxxxxxxxxxxxxx \
  PRO_PRICE_IDR=149000 \
  MIDTRANS_IS_PRODUCTION=false \
  APP_URL=https://maylis.app \
  ALLOWED_ORIGINS=https://maylis.app,https://your-project.vercel.app
```

- `MIDTRANS_SERVER_KEY` adalah **Server Key** Midtrans. Dari key ini Midtrans menghitung `signature_key` di notifikasi. **Tidak ada `MIDTRANS_SIGNATURE_KEY` terpisah.**
- `PRO_PRICE_IDR` **wajib integer** (tanpa desimal). Webhook hanya memberi Pro jika pembayaran settle dengan nominal **persis** sama.
- `APP_URL` adalah tujuan redirect balik setelah bayar (akan diarahkan ke `${APP_URL}/app/settings?paid=1`).
- `ALLOWED_ORIGINS` adalah daftar origin https yang diizinkan memanggil `create-checkout` dari browser. Comma-separated. Wajib exact match (protocol + host).

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY` otomatis disediakan runtime Edge Function. Tidak perlu diset manual.

## 3. Deploy Edge Functions

```sh
supabase functions deploy create-checkout
supabase functions deploy payment-webhook --no-verify-jwt
```

`--no-verify-jwt` wajib pada `payment-webhook` karena pemanggil adalah Midtrans (bukan user). Otentikasi dilakukan lewat `signature_key` (SHA-512).

## 4. Midtrans dashboard

Settings → Configuration → **Payment Notification URL**:

```
https://<project-ref>.supabase.co/functions/v1/payment-webhook
```

Finish/Unfinish/Error URL **tidak perlu** diset manual di dashboard — `create-checkout` kirim `callbacks.finish` eksplisit per transaksi.

## 5. Uji sandbox (WAJIB sebelum production)

1. Set `MIDTRANS_IS_PRODUCTION=false`, pakai sandbox Server Key.
2. Login sebagai akun Free → Pengaturan → tombol **Upgrade ke Pro** → bayar dengan simulator sandbox Midtrans.
3. Verifikasi di SQL:
   ```sql
   select plan from public.profiles where user_id = '<id>';
   -- hasil: pro
   select source, reference from private.plan_grants where user_id = '<id>';
   -- hasil: payment, midtrans:MAY-<uuid>-<nonce>
   ```
4. **Resend** notifikasi yang sama dari dashboard Midtrans → tidak boleh membuat grant ganda (idempoten per reference).
5. Kirim notifikasi dengan `signature_key` salah → webhook harus balas `200 ignored` tanpa memberi Pro (jangan pernah 401; itu memberi tahu attacker signature mereka valid atau tidak).
6. Kirim notifikasi dengan `gross_amount` beda → webhook balas `200 ignored reason: wrong_amount`.
7. Coba panggil `create-checkout` dari origin yang tidak di `ALLOWED_ORIGINS` → harus 403 `origin_not_allowed`.
8. Coba double-klik tombol Upgrade dengan jaringan lambat → hanya satu order masuk di dashboard Midtrans (guard `useRef` di UI).

## 6. Pindah ke production

Setelah semua langkah 5 lulus:

```sh
supabase secrets set \
  MIDTRANS_SERVER_KEY=<MIDTRANS_PRODUCTION_SERVER_KEY> \
  MIDTRANS_IS_PRODUCTION=true
```

Jangan ubah `PRO_PRICE_IDR` kecuali kamu memang mengubah harga Lifetime Pro. Jika diubah:

- Semua pembayaran dengan nominal lama akan ditolak `wrong_amount`.
- Order yang sedang berjalan harus disesuaikan nominalnya atau dibatalkan.

Setelah set `MIDTRANS_IS_PRODUCTION=true`, redeploy function **wajib**:

```sh
supabase functions deploy create-checkout
supabase functions deploy payment-webhook --no-verify-jwt
```

## Catatan operasional

- **Refund** tidak mencabut Pro otomatis; belum ada RPC `revoke_pro`. Cabut manual lewat SQL service role:
  ```sql
  update public.profiles set plan='free' where user_id = '<id>';
  insert into private.plan_grants(user_id, plan, source, reference)
    values ('<id>', 'pro', 'manual', 'revoke:<midtrans-order-id>');
  ```
  (Audit trail tetap konsisten: `plan_grants` menyimpan setiap transisi.)
- **Nonce order_id** 12 karakter hex dari `crypto.randomUUID` → ~1 tabrakan per 10^7 order (jauh lebih aman dari 9-char base36 dari `Date.now()` sebelumnya).
- **Signature** dibandingkan dengan constant-time (tidak membocorkan posisi karakter salah).
- **CORS** dibatasi exact origin — tidak ada `*` wildcard.
- Untuk ganti penyedia pembayaran (misal Xendit), rewrite hanya `_shared/payments.ts` + dua file Edge Function. Tes di `tests/payments.test.ts` harus tetap merefleksikan kontrak baru.
