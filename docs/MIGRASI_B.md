# Migrasi B: hapus kolom dan fungsi lama

File: `supabase/migrations/20261229010000_remove_legacy_money_fields.sql`

Jalankan **paling akhir**, hanya setelah frontend Tahap 3 aktif di production. Aplikasi versi lama masih memanggil fungsi yang dihapus di sini.

## Sebelum menjalankan

1. Pastikan `20261229000000` dan `20261229003000` sudah terpasang. Migrasi B menolak berjalan jika belum.
2. Buka aplikasi production, lalu pastikan Beranda dan halaman Pos tampil dan bisa menyimpan.
3. Tunggu sekitar satu hari supaya tab lama yang masih terbuka sempat dimuat ulang.
4. Buat backup database. Kolom yang dihapus tidak bisa dikembalikan tanpa backup.

Jangan jalankan `supabase db push` sebelum langkah 2 selesai jika file ini sudah ada di folder `supabase/migrations`, karena perintah itu ikut menjalankannya.

## Menjalankan

Tempel seluruh isi file di Supabase SQL Editor, lalu Run. Semuanya satu transaksi: jika ada yang gagal, tidak ada yang berubah.

## Memeriksa

```sql
select to_regclass('public.account_purposes') as tabel_lama,
       to_regprocedure('public.money_health_snapshot()') as fungsi_lama,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'money_profiles'
           and column_name in ('risk_profile', 'horizon', 'has_high_interest_debt')) as kolom_lama,
       to_regprocedure('public.pocket_summary()') as fungsi_baru;
```

Hasil yang benar: `tabel_lama` dan `fungsi_lama` NULL, `kolom_lama` 0, `fungsi_baru` terisi.

Setelah itu buka halaman Pos, ubah sisihan, dan simpan pengaturan. Jangan jalankan ulang `20261229000000` atau `20261229003000`.
