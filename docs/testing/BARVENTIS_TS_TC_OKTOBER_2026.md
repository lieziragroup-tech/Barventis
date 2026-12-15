# Barventis · Blackbox Oktober 2026 · TS dan TC

Periode data 1–31 Oktober 2026. Target barventis-v2.vercel.app. Dasar requirement adalah dokumentasi Barventis GitHub 7e0d946 dan keputusan di WBS. Status awal seluruh TC NOT RUN.

## Oracle workbook

| Outlet | Semua kategori · baris / qty / subtotal | MINUMAN · baris / qty / subtotal |
| --- | --- | --- |
| Umatis | 2.841 / 13.911 / Rp621.515.000 | 1.184 / 6.040 / Rp150.488.000 |
| Kasuna | 610 / 1.529 / Rp82.529.000 | 218 / 483 / Rp10.527.000 |

Jumlah qty adalah kuantitas menu. Subtotal ESB menjadi basis omset. Baris MINUMAN cocok dengan tab ESB workbook SO pada kedua outlet. Kasuna memiliki 610 baris tanpa Menu Code. Bandingkan HPP lintas sumber setelah resep, harga efektif, overhead dan konversi disamakan.

## Skenario

| TS | Kriteria |
| --- | --- |
| TS-OCT-01 · Impor ESB | File asli dikenali. Periode, cabang, subtotal dan filter MINUMAN cocok. Simpan dan ulang tidak memotong stok fisik atau menggandakan omzet. |
| TS-OCT-02 · Mapping resep | Cocokkan kode atau nama dalam cabang. Menu tanpa pasangan serta pilihan tindakan terlihat. |
| TS-OCT-03 · HPP | Periksa satu resep per outlet. Rekalkulasi bahan, konversi, harga efektif dan overhead. COGS dan Pricing konsisten. |
| TS-OCT-04 · GAP closing | Bandingkan EOD dan POS pada periode/cabang sama. Verifikasi selisih, kondisi data kosong dan closing atomik. |

## Test case

| TC | TS | Langkah blackbox | Requirement |
| --- | --- | --- | --- |
| OCT-01 | 01 | Buka pratinjau file asli Umatis untuk semua kategori. | Qty 13.911 dan subtotal Rp621.515.000, periode Oktober 2026. |
| OCT-02 | 01 | Batasi pratinjau Umatis ke MINUMAN. | 1.184 baris, 6.040 qty dan Rp150.488.000. |
| OCT-03 | 01 | Buka pratinjau file asli Kasuna untuk semua kategori. | Qty 1.529 dan subtotal Rp82.529.000, periode Oktober 2026. |
| OCT-04 | 01 | Batasi pratinjau Kasuna ke MINUMAN. | 218 baris, 483 qty dan Rp10.527.000. |
| OCT-05 | 01 | Konfirmasi impor MINUMAN pada fixture dan cek riwayat. | Penjualan dan teori tersimpan di cabang tujuan. Stok fisik tetap. |
| OCT-06 | 01 | Ulang impor yang sama pada fixture. | Riwayat, penjualan, teori dan stok tidak ganda. |
| OCT-07 | 02 | Inspeksi menu yang sudah punya atau belum punya pasangan di Umatis. | Hasil cocok hanya memakai master cabang aktif. Kekurangan mapping terlihat. |
| OCT-08 | 02 | Inspeksi Kasuna tanpa Menu Code dan pilih satu pasangan resep. | Nama menjadi jalur pencocokan, target terlihat sebelum simpan. |
| OCT-09 | 02 | Tinjau menu tak cocok dan ubah filter kategori. | Pilihan mapping, abaikan, atau buat baru jelas. Perubahan baru tersimpan saat konfirmasi. |
| OCT-10 | 03 | Bandingkan Espresso Umatis di COGS, Pricing dan rincian. | HPP antar layar sama. SO Rp4.410 bila dasar biaya identik. |
| OCT-11 | 03 | Bandingkan Latte Kasuna di COGS, Pricing dan rincian. | HPP antar layar sama. SO Rp6.137,25 bila dasar biaya identik. |
| OCT-12 | 03 | Periksa satu bahan sampel dan satuan kemasan serta resep. | Konversi dilakukan sekali. Biaya = jumlah biaya baris + overhead yang berlaku. |
| OCT-13 | 04 | Buka rekap/komparasi 1–31 Oktober untuk tiap outlet. | Cabang dan tanggal tepat. UI membedakan belum ada data dari GAP nol terverifikasi. |
| OCT-14 | 04 | Rekonsiliasi satu material, satu tanggal dengan ESB, resep dan closing di fixture. | GAP = aktual EOD − teoretis POS pada satuan sama. |
| OCT-15 | 04 | Uji retry dan kegagalan closing pada fixture. | Posting sukses sekali. Gagal mengembalikan draft/saldo/lot/ledger. |
| OCT-16 | 01 | Buka file Kasuna di BSD atau sebaliknya tanpa konfirmasi. | Cabang tujuan jelas. Catat deteksi bila outlet file berbeda. |

## Rujukan

- [Workbook Oktober](https://drive.google.com/drive/folders/1ZXh6LiHbpNPuCKZvKaTwxD9jmSpAAlKk)
- [Testing Blueprint](https://github.com/lieziragroup-tech/Barventis/blob/7e0d9468cffc5e638083e8a7458202f2052c9438/docs/testing/TESTING_BLUEPRINT.md)
- [Checklist WBS](https://github.com/lieziragroup-tech/Barventis/blob/7e0d9468cffc5e638083e8a7458202f2052c9438/docs/BARVENTIS_CHECKLIST_WBS.md)
