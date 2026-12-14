# Project State — Barventis

- Project: Barventis (Daily Inventory & Cost Control — F&B Bar & Kitchen, Multi-Branch ERP)
- Baseline version: 1.0.0 (Arsitektur DB v12 — Strict Branch Isolation)
- Current stage: Ready for Staging Verification
- Current objective: Isolasi data ketat per cabang (`branch_id` fail-closed API, RLS PostgreSQL, `NOT NULL`) & sinkronisasi dokumentasi penuh
- Current branch / commit: main
- Worktree changes: supabase/migrations/ (v7–v12), src/lib/supabase.js, src/contexts/, src/data/materialsRepo.js, src/services/ (api.js, upgradeModulesApi.js, __tests__), src/pages/shared/, docs/
- Last confirmed verification run: 2026-11-13 (Vitest: 322/322 PASS across 18 test files; Build `vite build && esbuild`: PASS; ESLint: 0 errors, 186 warnings)
- Known blockers: Migrasi SQL v9–v12 (termasuk `20261115000000_strict_branch_isolation_v12.sql`) belum dieksekusi pada instance Supabase produksi/staging yang terhubung eksternal
- Risks / limitations: Mengikuti spesifikasi Barventis & alur bisnis F&B (13 sheets / multi-cabang); pastikan seluruh pengguna non-admin di Supabase memiliki `branch_id` valid sebelum menerapkan constraint `NOT NULL` & RLS v12
- Next smallest useful action: Terapkan migrasi `v9 → v10 → v11 → v12` di Supabase staging dan verifikasi skenario CRUD non-admin lintas cabang secara end-to-end
- Last updated: 2026-11-13
- Updated by: Ayling / Izumi

## Verifikasi rilis · 14 Desember 2026 WIB

- Baseline staging yang dibaca `415e16346c51f062cb9bf775143437795e06fb53`. Kandidat lokal memperbarui gerbang pengujian, API Vercel, Olah Bahan, Cost Control, keamanan aksi admin dan ekspor cadangan.
- Kandidat menunggu deploy staging. WBS-09 tetap terbuka. Staging belum menyimpan backup baru karena bucket belum tersedia pada saat uji. Data COGS dan material asli perlu cadangan yang direkonsiliasi sebelum uji destruktif.
- Target produksi terpisah dan latihan pemulihan belum terverifikasi. Lihat `DEPLOY_STAGING_GO_LIVE.md` pada paket staging.

## Kandidat enam role — 11 Desember 2026

- Tiga regresi dari laporan sebelumnya sudah selesai. Vitest 344/344, build produksi, dan enam pemeriksaan Chromium untuk dialog lulus lokal.
- Kandidat menunggu verifikasi staging untuk lima kasus yang masih PARTIAL pada matriks enam role.

## Kandidat perbaikan Mutasi Gudang — 11 Desember 2026

- Scope mencakup akses Head Bar, pemisahan tindakan Bar dan Central, serta riwayat penerimaan cabang.
- Temuan web REQ-01 tetap berstatus FAIL pada deployment yang diamati sampai kandidat dipasang dan lulus retest staging.

## Kandidat penerimaan ulang dan riwayat stok — 11 Desember 2026

- Toast penerimaan membedakan kiriman baru dan kiriman yang sudah tercatat. Riwayat bahan memakai ID bahan dan enum lokasi yang tepat.
- Kandidat lulus build dan regresi lokal. Deployment serta percobaan dua koneksi pada staging masih terbuka.

## Kandidat koreksi tujuan PO — 11 Desember 2026

- Staging menerima PO uji Head Bar tetapi menyimpan tujuan RESTO walau form lama mengizinkan pemilihan Central.
- Kandidat menyelaraskan tujuan form dan review dengan kontrak per role. Deployment dan retest staging masih terbuka.

## Kandidat tiga blocker PO — 13 Desember 2026

- Cabang `fix/po-staging-blockers-v17` dengan kandidat kode `b93b7cc`.
- Foto PO menggunakan bucket privat, penutupan Reject mempertahankan status terminal, dan pengajuan membuat nomor serta item dalam satu transaksi server.
- Gerbang staging terbuka. Terapkan migrasi `20261213000001_po_staging_blockers_v17.sql` dan build kandidat yang sama. Verifikasi TS-03 dengan fixture staging, kemudian smoke dispatch dan penerimaan.

## Retest deployment 15171db

- Staging menayangkan frontend baru. Pengarsipan lewat Owner gagal karena bucket cadangan belum tersedia. Katalog migration Supabase masih perlu diverifikasi.
- Arsip COGS dan material yang dikirim terverifikasi pada 954 baris. Pemulihan penuh proyek belum terverifikasi.
- Health dan analisis resep mendapat HTTP 500 di runtime Vercel. Hotfix Web handler diuji lokal dan menunggu deploy staging.
