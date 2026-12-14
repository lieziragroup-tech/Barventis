# Barventis · Deploy kandidat QA-PO-01 ke staging

Paket source dari commit `39149985b0c2edd14dd3bdc364ced968fb1d04d6`. Perbaikan QA-PO-01 sudah termasuk dalam source. Paket disiapkan untuk staging dan masih menunggu verifikasi deployment serta sign-off produksi.

1. Ekstrak ZIP dan pakai folder `Barventis/` sebagai root project Vercel staging. File `package.json`, `package-lock.json` dan `vercel.json` berada di root itu.
2. Gunakan runtime Node yang kompatibel dengan lockfile. Pengujian lokal memakai Node 24. Jalankan `npm ci`, lalu `npm run build`. Pada Vercel gunakan `dist` sebagai Output Directory.
3. Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` dari proyek Supabase staging melalui pengaturan environment sebelum build. `.env.example` hanya berisi contoh konfigurasi.
4. QA-PO-01 tidak menambah migrasi. Pastikan objek PO v17 `20261213000001` telah terpasang memakai `docs/VERIFIKASI_SUPABASE_STAGING.sql` yang bersifat read-only. Riwayat migrasi disertakan untuk reproduksi dan audit. Hindari menjalankan ulang seed dan skrip historis pada database staging yang sudah terisi.
5. Catat Deployment ID dan commit Vercel sesudah deploy. Buka fixture Central **On Checked**, isi jumlah, harga, kesesuaian, waste, catatan dan bukti, lalu simpan dan reload dua kali. Bandingkan dengan hasil pada `docs/BARVENTIS_LAPORAN_QA_PO_01.md` dan perbarui WBS-09 setelah retest live.

Bukti kandidat lokal mencakup build, 350/350 Vitest, dan dua siklus simpan/reload Chromium di desktop dan mobile. Matriks 86 TC dalam folder `docs` mencatat 59 PASS, 14 PARTIAL, dan 13 BLOCKED pada lapisan uji yang tertera.
