# Barventis · Kelola Akun Owner dan dashboard operasional

## Cakupan

Rilis ini menambah Kelola Akun untuk Owner dan merapikan dashboard Owner serta Head Bar. Hierarki ringkasan, kelompok metrik, dan tindakan utama mengacu pada pola interaksi referensi UI. Komponen, data, istilah operasional, dan tema dibangun untuk Barventis.

| Akses Owner | Perilaku |
| --- | --- |
| Daftar akun | Hanya Head Bar, Bar, Central, dan Purchasing pada tenant Owner. Filter tersedia berdasarkan role, nama, dan email. |
| Undang | Owner memilih email, role, dan cabang aktif. Sistem menghasilkan tautan sekali pakai yang berlaku 24 jam dan terikat pada email penerima. Owner menyalin tautan untuk dibagikan. |
| Pindah cabang | Diproses bersama role dalam satu perubahan penugasan. Cabang tujuan harus aktif pada tenant Owner. |
| Ubah role | Pilih salah satu dari empat role operasional. Akun Owner, Superadmin, dan tenant lain berada di luar cakupan. |
| Nonaktifkan | Profil dan catatan audit disimpan. Login aplikasi dan permintaan Data API menuju tenant diblokir setelah akun nonaktif. |

Head Bar dan Bar ditugaskan ke cabang Resto aktif. Central ditugaskan ke gudang Central aktif. Purchasing dapat ditugaskan ke cabang Resto atau Central aktif. Akun baru memperoleh role dan cabang yang tercatat pada undangan. Pengelola dapat membuka menu **Kelola Akun** dari dashboard dan navigasi Owner.

## Dashboard

- **Owner** melihat periode dan cakupan laporan di bagian atas, ringkasan angka yang dikelompokkan, lalu panel tindak lanjut. Navigasi Kelola Akun berada di area tindakan.
- **Head Bar** melihat status cabang sendiri, stok yang perlu diperiksa, permintaan PO, dan mutasi masuk. Tindakan utama mengarah ke alur Barventis yang sudah ada.
- Data dashboard berasal dari state dan API Barventis. Mata uang menggunakan Rupiah, daftar stok mempertahankan satuan material, dan data kosong ditangani melalui pesan yang dapat dibaca.

## Pemasangan di staging

1. Pastikan target adalah proyek Supabase staging Barventis yang sudah menggunakan skema tenant, role internal, PO v17 dan closing v14. Ambil snapshot sebelum migrasi.
2. Bila patch Oktober belum aktif, jalankan lima file bertimestamp `20261214010000` hingga `20261214010300` dari folder `supabase/migrations` secara berurutan. Proyek yang sudah memasang kelimanya dapat langsung melanjutkan.
3. Terapkan `20261214010400_manage_operational_staff.sql` sekali. Jalankan `docs/release/VERIFY_OWNER_DASHBOARD_STAGING.sql` sebelum memasang frontend. Delapan pemeriksaan inti harus lulus.
4. Konfirmasi baris perlindungan Storage sebelum penggunaan di produksi. Pada hosted Supabase, pemasangan policy Storage memerlukan kewenangan pemilik tabel. Jika pemasang migrasi inti tidak memiliki kewenangan itu, terapkan `docs/release/OPTIONAL_OWNER_STAFF_STORAGE_POLICY.sql` lewat pengelolaan policy Storage yang berwenang. Ulangi verifikasi. Tautan file bertanda tangan yang sudah diterbitkan mengikuti masa berlakunya.
5. Pasang frontend dengan environment proyek staging. `.env.example` menunjukkan nama variabel dan placeholder. Masukkan kunci layanan AI di pengaturan environment server.
6. Jalankan `npm ci`, `npm test`, dan `npm run build`. Gunakan pengujian web melalui akun Owner dan akun Head Bar staging yang disiapkan pengelola.
7. Jika frontend harus dipulihkan, cek kompatibilitas dengan kebijakan akun baru. Simpan migrasi dan audit, lalu gunakan build yang mengenali status akun. Pemulihan skema memerlukan snapshot yang sesuai.

Migrasi v15 disertakan sebagai acuan tes dan merupakan prasyarat yang sudah terpasang pada staging. Alur login normal menerima email dan kata sandi milik akun yang sudah disiapkan. Undangan baru mengarah ke formulir pendaftaran yang sudah diikat ke email penerima. Supabase mengirim email konfirmasi sesuai konfigurasi proyek.

## Pemeriksaan penerimaan

| TC | Uji | Hasil yang diharapkan |
| --- | --- | --- |
| OWNER-ACC-01 | Owner membuka daftar | Empat jenis akun operasional dari tenant tersebut terlihat. |
| OWNER-ACC-02 | Owner mengundang anggota | Tautan menampilkan email dan role yang tepat. Link kedaluwarsa dan penggunaan kedua ditolak. |
| OWNER-ACC-03 | Pindahkan cabang dan ubah role | Cabang aktif sesuai role. Audit mencatat nilai sebelum dan sesudah. |
| OWNER-ACC-04 | Nonaktifkan akun dari sesi lain | Akses API tenant berikutnya ditolak. Login aplikasi berhenti pada pemeriksaan profil. |
| OWNER-ACC-05 | Coba mengelola akun lintas tenant atau role terlindungi | Perubahan ditolak dan data tetap konsisten. |
| DASH-01 | Owner dan Head Bar membuka dashboard di desktop dan handphone | Ringkasan, filter, pencarian, keadaan kosong, dan tindakan terbaca. Data sesuai role dan cabang. |

## Isi paket bersih

Paket berisi source aplikasi yang dibutuhkan untuk build, konfigurasi dengan placeholder, migrasi tambahan, tes, dan dokumentasi pemasangan. Source login memakai Supabase Auth. Package memakai source runtime dan aset branding Barventis yang dibutuhkan aplikasi. Dokumen menggunakan identitas dan email contoh untuk ilustrasi yang memerlukan data uji.

## Verifikasi kandidat lokal

Build Vite dan bundling server berhasil dari hasil ekstraksi ZIP. Vitest menjalankan 395 tes. Uji browser dengan data sintetis mencakup 8 kombinasi role–viewport untuk dashboard dan 9 skenario Kelola Akun. Uji PostgreSQL lokal memvalidasi batas tenant dan role, undangan sekali pakai, penonaktifan akun, dan rollback ketika audit gagal. Status pemasangan dan penerimaan web staging perlu diperiksa setelah deploy.
