# Lifetime Pro — runbook pembayaran (Midtrans)

Status: kode, tes simulasi, dan migrasi siap. **Belum diuji ke Midtrans sandbox sungguhan** — lakukan langkah di bawah sebelum menjual.

## 1. Database
Jalankan `supabase/migrations/20261213000000_lifetime_pro.sql` (SQL editor / `supabase db push`).
Semua profil yang sudah ada saat migrasi dijalankan otomatis menjadi Pro (grandfathered). Pengguna baru setelahnya Free.

## 2. Secrets Edge Function (server saja, jangan `VITE_*`)
```
supabase secrets set MIDTRANS_SERVER_KEY=SB-Mid-server-xxxx PRO_PRICE_IDR=149000
supabase secrets set MIDTRANS_IS_PRODUCTION=false   # true hanya setelah sandbox lulus
```
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` disediakan runtime Edge Function.

## 3. Deploy
```
supabase functions deploy create-checkout
supabase functions deploy payment-webhook --no-verify-jwt
```

## 4. Midtrans dashboard
Settings → Configuration → Payment Notification URL: `https://<project-ref>.supabase.co/functions/v1/payment-webhook`.

## 5. Uji sandbox (wajib)
1. Login sebagai akun Free → Pengaturan → "Upgrade ke Pro" → bayar dengan simulator sandbox.
2. Pastikan `select plan from profiles` menjadi `pro` dan baris muncul di `private.plan_grants` (source `payment`).
3. Kirim ulang notifikasi dari dashboard: tidak boleh membuat grant ganda.
4. Coba bayar nominal berbeda / notifikasi dengan signature salah: harus tidak memberi Pro.

## Catatan
- Harga hanya ada di secret `PRO_PRICE_IDR`; ubah di sana, bukan di browser.
- Refund tidak mencabut Pro otomatis; cabut manual lewat SQL service role bila perlu (belum ada RPC revoke).
