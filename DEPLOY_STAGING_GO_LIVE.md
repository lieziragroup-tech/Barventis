# Barventis · Kandidat verifikasi staging sebelum go-live

Kandidat lokal 4caa1e890db7eff51a3e41a999c554df766d4a13.

14 Desember 2026 WIB. Baseline GitHub `415e16346c51f062cb9bf775143437795e06fb53`. File di ZIP merupakan patch yang ditimpa di atas baseline tersebut. ZIP ini ditujukan untuk verifikasi staging.

## Simpan cadangan sebelum pengujian yang mengubah data

1. Buka proyek Supabase **staging Barventis**. Cocokkan project ref pada dashboard dengan konfigurasi staging Vercel. `BARVENTIS_BACKUP_COGS_READ_ONLY.sql` mengekspor satu tenant staging dalam satu snapshot baca. Simpan hasil lengkap secara privat dan cocokkan setiap entri `counts` dengan jumlah baris `payload`. Hasil kosong berarti tenant tidak ditemukan di proyek tersebut.
2. Untuk latihan pemulihan sistem menyeluruh, simpan backup database Supabase dan salin file Storage secara terpisah, terutama bukti PO, penerimaan dan waste. Arsip operasional JSON dari UI hanya mencakup tabel yang tercantum di dalam file. Latih restore pada proyek atau tenant disposable. Gunakan `BACKUP-081`, `ADMIN-084`, `ADMIN-085`, dan `ADMIN-086` sebagai skenario yang terpisah, lalu bandingkan snapshot data asli dan tenant kontrol.

## Pasang kandidat staging

1. Dari folder repo baseline, timpa dengan isi ZIP. Pertahankan variabel Supabase staging yang ada. Set `VITE_ENABLE_TRIAL_SHORTCUT=true` hanya pada deployment staging dengan akun demo terpisah. Build tanpa flag itu menyembunyikan shortcut. Produksi memerlukan akun staf sendiri serta isolasi akun demo pada database dan Auth.
2. Dari SQL Editor **staging yang sudah dicadangkan**, jalankan `supabase/migrations/20261214000001_guard_admin_actions.sql`, lalu `20261214000002_private_tenant_backup_bucket.sql`. Kedua migration mengubah fungsi, privilege, bucket dan policy. Penghapusan cabang, reset tenant, dan pengisian data demo tidak dijalankan saat migration diterapkan.
3. Deploy kandidat frontend pada proyek Vercel staging. Catat commit kandidat, ID deployment Vercel dan project ref Supabase. Jalankan `BARVENTIS_VERIFIKASI_GO_LIVE_READ_ONLY.sql`. RPC operasional harus ada, dapat dijalankan oleh `authenticated`, dan ditolak untuk `anon`. Bucket cadangan harus privat. Pemeriksaan katalog tidak menggantikan blackbox dengan role terkait.
4. Buka `/api/health` dan pastikan responsnya JSON `{"status":"ok"}`. Ulangi permintaan analisis resep tidak valid dan fallback lokal. Rate limiting lokal sudah diverifikasi. Verifikasi batas penggunaan lintas instance Vercel pada konfigurasi staging sebelum mengaktifkan kunci provider untuk produksi.
5. Uji Head Bar dari menu **Olah Bahan**. Uji **Backup & Keamanan** sebagai Owner. Buat dan unduh arsip yang sama, lalu periksa bahwa material, resep dan bahan resep ada di payload. Simpan hash arsip dan ringkasan jumlah baris secara privat.
6. Sesudah cadangan valid, retest penghapusan cabang dan reset pada fixture disposable. Pastikan tenant pembanding tetap utuh, satu audit per aksi, dan retry reset tidak menghapus data yang ditulis setelah reset pertama.

Skrip konsolidasi v13 dan `20261117000000_clean_demo_keep_auth_seed_umatis_aug2026.sql` menyertakan eksekusi seed demo. Terapkan hanya migration maju yang sudah ditinjau terhadap katalog target yang berisi data. Jika kendala muncul pada staging, pertahankan database dan arsip, batasi aksi admin dari pengguna sampai akar masalah terverifikasi, lalu ulangi verifikasi kandidat. Rollback aplikasi memakai deployment yang sudah diketahui revisinya. Jangan mengembalikan privilege yang sudah ditutup hanya untuk membuka aksi admin.

## Gerbang sebelum pelanggan pertama

- Kandidat yang sudah lulus staging, target Vercel dan Supabase produksi yang teridentifikasi, serta konfigurasi demo yang terisolasi.
- Seluruh kasus P0 lulus pada lapisan penerimaan masing-masing. Kasus yang masih terbuka meliputi pemulihan cadangan, assignment cabang lintas tenant, impor ESB overlap, serta sebagian jalur EOD, PO dan operasi stok yang menunggu fixture staging.
- Arsip data asli dan Storage terverifikasi, latihan pemulihan selesai, dan jalur rollback aplikasi diuji. Rekam penanggung jawab alert, pemulihan dan sign-off rilis.
