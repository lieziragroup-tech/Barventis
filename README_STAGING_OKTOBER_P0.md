# Barventis · Kandidat staging P0 Oktober 2026

Paket source aplikasi dan lima migrasi maju. Gunakan **proyek Supabase staging Barventis yang sudah berjalan** dengan alur closing v14, enam role internal, dan v15/v17 sesuai baseline aplikasi. Gunakan snapshot staging sebelum mengubah schema. Simpan fixture Oktober lama sebagai bukti. Pilih clone atau periode/cabang QA yang terisolasi untuk uji tulis.

## Penerapan

1. Cocokkan target Vercel dan Supabase dengan staging. Catat source saat ini, riwayat migrasi, dan snapshot database. Jalankan semua migrasi versi kandidat secara berurutan.
2. Untuk deployment berbasis migrasi, terapkan lima file berikut dari `supabase/migrations`. Jika staging memakai SQL Editor, jalankan file satu per satu dan catat hasil setiap file. Gunakan satu metode yang konsisten dengan riwayat proyek.
3. Jalankan `NOTIFY pgrst, 'reload schema';` di SQL Editor setelah semua file berhasil, lalu jalankan pemeriksaan read-only `docs/testing/VERIFY_OKTOBER_P0_STAGING.sql`.
4. Deploy source paket ini ke target Vercel staging dengan environment milik proyek itu. Jalankan `npm ci`, `npm test`, dan `npm run build` dari root. Variabel deployment mengacu ke `.env.example`. Verifikasi fingerprint deployment sebelum retest.
5. Jalankan [matriks retest](docs/testing/BARVENTIS_RETEST_OKTOBER_P0.md), lalu catat bukti pada WBS.

| Urutan | File | Tujuan |
| --- | --- | --- |
| 1 | `20261214010000_preserve_stock_quantity_precision.sql` | Saldo, ledger, lot dan detail menyimpan hingga setidaknya empat desimal. |
| 2 | `20261214010010_align_material_stock_units.sql` | Normalisasi unit, faktor dalam lingkup material, dan presisi posting EOD. |
| 3 | `20261214010100_expected_usage_by_sales_date.sql` | Fakta teoretis harian dan pembacaan sesuai cabang/rentang. |
| 4 | `20261214010200_commit_esb_sales_import.sql` | Transaksi impor atomik, replay, mapping dan jejak audit. |
| 5 | `20261214010300_restore_daily_inventory_fefo_out.sql` | Alokasi OUT EOD ke lot serta pemulihan saat gagal. |

Satu gram dari pack 1.000 g tercatat sebagai 0,0010 pack. Nilai posting berulang seperti 250 ml dari btl 750 ml dibulatkan sekali ke empat desimal dalam satuan stok. Input positif yang menjadi nol ditolak. Materi lama dipertahankan dalam basis stok semula. Riwayat ESB hanya dipetakan ke tanggal ketika ada bukti data sumber.

Overwrite ESB mengganti penjualan impor dan teori pada cakupan yang dipilih. Periksa cabang, kategori, periode, dan snapshot sebelum memakai Timpa Baru. Gunakan file yang mewakili seluruh cakupan pengganti. Impor ulang yang sama melalui Tambahkan mempertahankan tanda terima dan data yang sudah tercatat.

Jika deployment harus dihentikan, simpan ID migrasi terakhir yang berhasil dan pertahankan snapshot. Tahan impor ESB dan closing pada build yang belum kompatibel. Pulihkan dengan runbook staging atau lanjutkan dengan migrasi koreksi yang mempertahankan log dan posting. Build terdahulu mungkin tidak bisa memakai RPC lama untuk teori harian setelah perubahan izin di migrasi ketiga.

## Bukti lokal yang bisa diulang

- `npm test` dan `npm run build`.
- Empat runner PostgreSQL dalam `src/services/__tests__/db` dengan PGlite tersedia melalui `BARVENTIS_PGLITE_MODULE`. Jalankan `stock-unit-precision.retest.mjs`, `expected-usage-daily.retest.mjs`, `esb-atomic-commit.retest.mjs`, dan `closing-fefo-october.retest.mjs`.
- [Checklist WBS](docs/BARVENTIS_CHECKLIST_WBS.md) memuat sisa penerimaan staging dan temuan Waste/Produksi.
