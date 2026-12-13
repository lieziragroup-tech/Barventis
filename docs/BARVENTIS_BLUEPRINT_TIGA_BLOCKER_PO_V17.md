# Blueprint PO v17 · Tiga blocker staging Barventis

13 Desember 2026 WIB. Orkestrasi Ayling. Baseline `11ca8b9`; cabang implementasi `fix/po-staging-blockers-v17`. Runbook sebelumnya mencatat 11 PASS, 2 PARTIAL, dan tiga FAIL. Bukti staging sebelumnya tersimpan di `BARVENTIS_RETEST_STAGING_PASCA_DEPLOY.md`.

| Paket | Bukti dan sebab kandidat | Perubahan | Gerbang verifikasi |
|---|---|---|---|
| PO-01/03 dan TC-PO-066/067 | QA 001 tetap On Checked. Checklist mengabaikan uploader yang hilang atau gagal. Accept kemudian menolak bukti kosong. | Simpan foto fisik dan surat jalan yang dipilih ke bucket privat. Gunakan kunci tenant, PO dan pengguna. Kirim referensi permanen ke checklist dan URL bertanda tangan untuk melihat foto. Tampilkan kegagalan upload dan pertahankan form. Terima hanya dengan foto barang tercatat. | Upload gagal → modal tetap terbuka; bukti tersimpan dan bisa dibuka ulang; penerimaan masuk ke gudang tujuan sekali; retry dan tutup tanpa posting tambahan. |
| PO-03 dan TC-PO-036/037/038 | Setelah Purchasing menutup QA 002, tampilan kembali In Order. Normalisasi menghapus CLOSED_REJECTED jika status dasar SENT. Detail mengabaikan workflow. | Gunakan status workflow terminal yang konsisten pada daftar, detail, filter, badge, dan kontrol. Pertahankan kompatibilitas PO tertutup dengan status dasar SENT. | Reject → Closed Rejected pada semua layar setelah reload. Tidak ada aksi ulang atau posting stok. |
| Regresi RESTO | Head Bar mendapat benturan `invoices_tenant_id_invoice_no_key`. Nomor dihitung dari hasil baca cabang dan data yang terlihat oleh role. | Buat PO dan item melalui satu RPC atomik yang mengalokasikan nomor per tenant/tanggal WIB. Ambil angka tertinggi yang sudah digunakan. Pertahankan bentuk `INV-YYYYMMDD-XXX`, termasuk ketika melewati 999. | Purchasing CENTRAL dan Head Bar RESTO di tenant yang sama memperoleh nomor berbeda. Tutup celah konkurensi, verifikasi dua tenant, cabang dan saldo. Kegagalan item tidak menyisakan header. |

## Eksekusi dan rilis

- File implementasi utama `src/services/api.js`, `src/pages/shared/Invoicing.jsx`, modul PO, dan satu migrasi additive setelah `20261213000000`. Bukti per langkah disimpan dalam dokumen kandidat dan checklist WBS.
- Jalankan integrasi database pada fixture, Vitest dan build, lalu browser fixture untuk form, kegagalan upload, badge dan pengajuan. Jalankan McCabe ESLint classic pada baseline dan kandidat dengan metode sama. Jangan memperluas threshold sebagai bagian dari perbaikan.
- Siapkan satu ZIP privat dengan source, migrasi, blueprint, hasil uji, dan checklist. Deployment staging terpisah mencakup pemasangan migrasi, build yang sama, dan blackbox ulang dengan akun demo.
- Nomor lama tetap menjadi identitas PO. Foto historis yang sudah tersimpan tetap dapat dibaca melalui tampilan yang sesuai. Backup dan rollback aplikasi mengikuti mekanisme rilis sebelumnya. Pada staging, jalankan hanya migrasi baru setelah migrasi dependensi terverifikasi.

Referensi [_bucket privat Supabase_](https://supabase.com/docs/guides/storage/buckets/fundamentals) dan [unggah file Supabase](https://supabase.com/docs/guides/storage/uploads/standard-uploads).
