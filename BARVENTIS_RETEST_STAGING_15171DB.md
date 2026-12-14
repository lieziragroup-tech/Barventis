# Barventis · Retest staging 15171db

14 Desember 2026 WIB. GitHub mencatat deploy Vercel berhasil untuk commit 15171db7141bba516af258481df2cad369a5345c. Alias staging memuat asset index-D0tkX59s.js dan tombol Buat Backup (JSON) pada akun Owner.

| Pemeriksaan | Requirement | Actual staging | Status |
| --- | --- | --- | --- |
| Arsip COGS dan material | Jumlah aktual cocok dengan manifest dan relasi bahan resep utuh. | Arsip hasil SQL pukul 12.55 WIB berisi 150 material, 70 resep, 292 bahan resep, 142 konversi, 300 biaya lokasi, dan 0 versi resep. Seluruh 954 baris cocok, tanpa ID ganda pada masing-masing tabel dan tanpa referensi resep atau material yang hilang dari bahan resep. | PASS rekonsiliasi arsip terbatas |
| Backup lewat Owner | Cadangan baru tersimpan dan bisa diunduh. | Tombol JSON sudah aktif di build baru. Proses gagal saat unggah dengan Bucket not found. Riwayat hanya memuat arsip lama. | FAIL staging |
| Health dan analisis resep | Health dan hasil analisis berformat JSON. Payload tidak valid ditolak 400. | Health dan analisis memberi HTTP 500. Respons health mengandung kode FUNCTION_INVOCATION_FAILED. GitHub tetap menunjukkan status build sukses. | FAIL staging |
| Olah Bahan sebagai Head Bar | Head Bar bisa membuka modul dari menu. | Sesi aktif adalah Owner dan shortcut demo tidak tersedia pada build terbaru. Jalur Head Bar menunggu sesi demo atau akun QA. | BLOCKED staging |
| Restore | Pemulihan diuji pada target yang terpisah dan data pembanding cocok. | Input yang diverifikasi adalah ekspor COGS dan material. Snapshot database dan Storage lengkap serta pemulihan pada proyek tersendiri masih terbuka. | BLOCKED |

## Hotfix API

Handler health dan analisis kini memakai ekspor Web standar Vercel. Health tidak memuat router Express atau SDK Gemini. Analisis resep memakai mesin yang sama dengan Express lokal, dengan fallback jika provider gagal, validasi JSON, dan pembatasan permintaan per instance. Cakupan uji lokal meliputi HTTP 200, 400, 413 dan 429. Log exception dari runtime Vercel belum tersedia, sehingga penyebab spesifik HTTP 500 belum terkonfirmasi. Hotfix masih menunggu deploy staging untuk membuktikan perbaikan.

## Retest berikutnya

1. Terapkan migration bucket privat pada Supabase staging Barventis jika masih belum terpasang. Pakai migration 20261214000002_private_tenant_backup_bucket.sql dari kandidat sebelumnya. Jalankan BARVENTIS_VERIFIKASI_GO_LIVE_READ_ONLY.sql dan cocokkan bucket privat serta policy backup. Migration mengatur bucket dan policy tanpa memulihkan atau mereset tenant.
2. Pasang hotfix di atas commit 15171db. ZIP memuat overlay source. Jika memakai Git, patch juga menghapus adapter Express lama yang sudah tidak dirujuk. Gunakan VITE_ENABLE_TRIAL_SHORTCUT=true pada build staging yang memakai akun demo terisolasi.
3. Verifikasi health dengan GET, lalu analisis resep dengan dua POST sintetis (invalid dan valid). Buat dan unduh arsip Owner. Verifikasi isi tanpa membagikan payload bisnis. Uji Head Bar dari menu Olah Bahan.
4. Pertahankan status go-live terbuka hingga backup database serta Storage dan pemulihan berhasil dibuktikan. Arsip COGS dan material yang lolos tetap tersimpan privat.

## Verifikasi kandidat b1de713

- Build lulus, Vitest 359/359, Playwright desktop/mobile 6/6, dan ESLint 0 error dengan 261 warning. Handler Web hasil bundling juga lulus smoke lokal. Retest runtime Vercel untuk hotfix masih terbuka.
