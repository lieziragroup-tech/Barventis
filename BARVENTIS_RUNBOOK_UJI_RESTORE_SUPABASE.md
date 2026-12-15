# Barventis · Persiapan uji restore Supabase (TC-BACKUP-081)

14 Desember 2026 WIB. Sumber staging Barventis terverifikasi pada project ref `nooqzgaagmiaykxjqoaj`. Target pemulihan harus merupakan proyek Supabase uji terpisah. Daftar proyek akun yang terhubung belum menampilkan target khusus Barventis.

## Status persiapan

| Pemeriksaan | Hasil |
| --- | --- |
| Arsip Owner sebagai pembanding | **PASS.** Arsip bertanggal 14.54 WIB berisi 13 tabel dan 13.937 baris. SHA-256 cocok dengan laporan retest staging. Sembilan record Central QA cocok dengan ekspor SQL read-only pengguna. |
| Kueri validasi Central QA | **PASS lokal.** Tiga material dan enam biaya lokasi dimuat ke PostgreSQL in-memory dengan DDL tabel Barventis. Kueri meluluskan semua record dan mendeteksi perubahan nilai, record hilang, pindah cabang dan record tambahan. |
| Pemeriksa salinan Storage | **PASS fixture lokal.** Dua gambar QA identik lulus. Perubahan satu byte dan file hilang menghasilkan FAIL. |
| Database staging sumber | **PASS pembanding live pada 15.15 WIB.** Seluruh kolom 3 material dan 6 biaya lokasi Central QA cocok dengan arsip Owner. ID hilang, tambahan, dan berubah semuanya kosong. |
| Snapshot database | **BLOCKED verifikasi.** Organisasi sumber ada di plan Free. Jalur yang sesuai adalah dump logis Supabase CLI. File dump dan waktu snapshot belum tersedia. |
| Storage sumber | **PARTIAL.** Katalog mencatat 20 objek, 25.558.867 byte, di tiga bucket privat. Satu arsip Owner yang telah diunduh cocok ukuran dan ETag katalog. Salinan 19 objek lainnya belum terverifikasi. |
| Restore Supabase dan hasil pascarestore | **BLOCKED.** Menunggu prasyarat di atas. |

## 1. Verifikasi sebelum restore

1. Di dashboard, catat project ref dan nama staging sumber serta project ref target uji jika sudah tersedia. Jika alur yang dipilih membuat proyek baru, cocokkan organisasi, nama target, biaya yang ditampilkan, dan kewenangan administrator sebelum menyetujui pembuatan. Pastikan proyek target terisolasi dari aplikasi dan integrasi yang melayani data aktif.
2. Untuk plan Free saat ini, buat cadangan logis dari staging dengan alur **Backup and Restore using the CLI**. Simpan artefak roles, schema, dan data secara privat. Catat waktu UTC dan checksum. Rekonsiliasi pembanding pada waktu pengambilan dump, serta catat perubahan data dan Storage selama pengambilan. Jalankan CLI dengan koneksi database yang diotorisasi secara lokal. Proyek staging ini menyimpan 2 job Cron aktif. Tinjau keduanya sebelum mengaktifkan pekerjaan terjadwal pada target uji. Untuk alur backup terkelola, catat ID, waktu, jenis, dan status snapshot di **Database → Backups**. Arsip Owner 14.54 WIB merupakan pembanding operasional. Jika nilai bisnis sudah berubah pada saat dump, pakai pembanding dari titik dump.
3. Jalankan **BARVENTIS_PREFLIGHT_RESTORE.sql** pada proyek sumber. Simpan ringkasan database, scope tenant/cabang, katalog bucket dan jumlah objeknya. Tinjau job dan integrasi eksternal sebelum memakai restore fisik. Supabase menjelaskan bahwa restore biner dapat menyalakan kembali operasi terjadwal dari database sumber.
4. Gunakan inventaris sumber sebagai acuan. Pada 15.15 WIB, `branch-receipts` berisi 14 objek (147.959 byte), `po-receipts` 4 objek (17.562 byte), dan `tenant-backups` 2 objek (25.393.346 byte). Seluruh objek berkaitan dengan prefix tenant QA. Arsip Owner 14.54 WIB yang sudah diunduh berukuran 12.707.749 byte dan cocok dengan satu ETag katalog. Periksa ulang inventaris sedekat mungkin dengan waktu dump. Unduh objek sumber yang termasuk cakupan snapshot ke direktori dengan struktur `bucket/object-path`. Bandingkan jumlah hasil unduhan dengan inventaris sumber dan simpan backup privat. Jika ada salinan cadangan lain, bandingkan byte dan SHA-256:

   ```bash
   python3 bandingkan_storage.py /path/objek-sumber /path/salinan-backup
   ```

   Pencocokan file harus memakai direktori unduhan yang terpisah. Nama, ukuran dan hash objek harus cocok. Katalog database dapat berisi metadata meskipun file sebenarnya belum tersedia.

## 2. Eksekusi pada proyek uji terpisah

- Gunakan alur pemulihan Supabase yang sesuai dengan snapshot dan akses proyek. Bila menggunakan **Restore to a New Project**, pilih titik snapshot yang sudah diverifikasi. Simpan bukti status keberhasilan dan project ref target yang dihasilkan. Untuk target uji yang sudah ada, gunakan rute restore yang berlaku dan cocokkan identitas target sebelum menyetujui perubahan.
- Pulihkan atau salin objek Storage secara terpisah dengan jalur objek yang sama. Cek konfigurasi bucket dan akses privat sesuai kebutuhan fixture. Unduh ulang objek dari target, lalu jalankan pembanding Storage dengan salinan sumber. Verifikasi file bukti terpilih dapat dibuka sebagai role yang diizinkan.

## 3. Kriteria penerimaan

Jalankan **BARVENTIS_VERIFIKASI_RESTORE_CENTRAL_QA.sql** pada target terpisah untuk titik pemulihan yang sesuai arsip 14.54 WIB. Query hanya membaca dan mengeluarkan status serta ID jika ada selisih.

| Pemeriksaan | Kriteria |
| --- | --- |
| Material Central QA | 3 record cocok pada seluruh kolom. ID 5787, 5788, 5790. |
| Biaya lokasi Central QA | 6 record cocok pada seluruh kolom. ID 4926, 4927, 4928, 4929, 4932, 4933. |
| Scope | ID hilang, tambahan, atau berubah kosong. Snapshot pembanding staging tetap seperti bukti pra-restore. |
| Storage | Jumlah, ukuran, dan SHA-256 objek target cocok dengan salinan sumber. Bukti terpilih dapat dibuka sesuai hak akses. |

Tutup TC-BACKUP-081 setelah hasil target Supabase dan Storage terdokumentasi. Bukti rehearsal lokal tetap dicatat terpisah.

- [Restore ke proyek baru dan keterbatasannya](https://supabase.com/docs/guides/platform/clone-project)
- [Backup dan restore lewat Supabase CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Database backup dan cakupan Storage](https://supabase.com/docs/guides/platform/backups)
