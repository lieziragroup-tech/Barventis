# Barventis · Uji Upload POS (ESB) dan Cost Control dengan Data Oktober 2026

Tanggal uji: 20 Des 2026 (UTC). Sumber: berkas unggahan pemilik (dua ekspor "Daily Sales Menu Report" dan dua workbook analisis "SO BARISTA" untuk Umatis dan Kasuna, periode Oktober 2026). Semua angka di bawah dihitung dari berkas itu atau dibaca dari sistem. Tidak ada kata sandi, token, atau data pribadi di dokumen ini.

Lapisan bukti:

- **Produksi Vercel** (`barventis-v2.vercel.app`, build `a5e4a63`) + **Supabase live**, akun demo Head Bar BSD dan Head Bar Kasuna, lewat browser (Playwright).
- **DB live**: query langsung dan DELETE dalam transaksi yang dibatalkan.
- Semua data adalah data uji (tenant `test1`), sesuai izin pemilik untuk menguji bebas.

## 1. Isi berkas

| Berkas | Isi |
|---|---|
| Ekspor POS Umatis | Cabang "UMATIS RESTO & VENUE", 01–31 Okt 2026, 2.841 baris, 157 menu unik |
| Ekspor POS Kasuna | Cabang "Kasuna by Umatis", 610 baris |
| Workbook SO BARISTA Umatis dan Kasuna | MARKETLIST, Pembelian Harian, Pemakaian Harian, Penjualan Beverage (ESB), Daily Inventory Bahan, SO Glass & Tool, Stock Opname Resto (+Central untuk Umatis), Proses Produksi Bahan, Menu Pricing, COGS All Beverage, COST CONTROL |

Walau nama berkas menyebut "MINUMAN", ekspor memuat semua kategori:

| Cabang | Kategori | Baris | Qty | Subtotal (Rp) |
|---|---|---|---|---|
| Umatis | MINUMAN | 1.184 | 6.040 | 150.488.000 |
| Umatis | MAKANAN | 1.569 | 7.507 | 455.963.000 |
| Umatis | LAINNYA | 75 | 350 | 14.955.000 |
| Umatis | Extra | 13 | 14 | 109.000 |
| Umatis | **Total** | 2.841 | 13.911 | **621.515.000** |
| Kasuna | MINUMAN | 218 | 483 | 10.527.000 |
| Kasuna | MAKANAN | 392 | 1.046 | 72.002.000 |

Sheet "Penjualan Beverage (ESB)" di tiap workbook sama persis dengan baris MINUMAN ekspor (Umatis 1.184 baris, Kasuna 218 baris).

## 2. Hasil uji Upload POS

| Langkah | Hasil | Status |
|---|---|---|
| Pratinjau file Umatis, semua kategori | 13.911 unit, Rp621.515.000, 157 menu, 138 menu "Perlu Ditinjau". Periode terdeteksi 10/2026 | PASS |
| Filter hanya MINUMAN | 6.040 unit, 75 menu, Rp150.488.000 (cocok dengan ekspor dan sheet analisis) | PASS |
| Kolom omzet | Memakai kolom **Subtotal** (sebelum service charge dan pajak). Cost Control menampilkan label "Basis Omzet POS ESB: Kolom SUBTOTAL" | PASS |
| Simpan Kasuna (MINUMAN) | Log #11, 218 baris, 483 unit, Rp10.527.000 | PASS |
| Simpan BSD (MINUMAN), mode "Timpa Baru" | Log #12, 1.184 baris, "87 bahan dihitung". Log stub QA lama #7 dan #8 ditandai digantikan | PASS |
| Impor ulang file yang sama | Ditolak aman: "File ESB sudah pernah diimpor. Penjualan dan pemakaian tetap sama. Referensi impor #12." | PASS |
| Cocokkan Otomatis | Tidak mengurangi 58 menu "Perlu Ditinjau" di BSD (hanya 70 resep di BSD, 1 di Kasuna) | Bukan bug; data resep belum ada |
| Total penjualan Oktober setelah impor pertama | BSD tampil Rp150.522.000 (seharusnya Rp150.488.000, selisih Rp34.000 pada 1 Okt); Kasuna Rp10.539.000 (selisih Rp12.000) | **FAIL → F-14, sudah diperbaiki** |
| Total penjualan setelah perbaikan F-14 | BSD Rp150.488.000 (31 baris), Kasuna Rp10.527.000 (22 baris), keduanya sama dengan ekspor | PASS |

Catatan UX (tidak diubah): semua kategori terpilih secara default pada layar pratinjau, jadi pengguna harus mematikan MAKANAN, LAINNYA dan Extra sendiri bila hanya ingin beverage. Nama berkas yang tersimpan di log mengikuti nama salinan uji (`umatis.xlsx`, `kasuna.xlsx`).

## 3. F-14: DELETE pada `transactions` dan `stock_opnames` dibatalkan diam-diam

**Gejala.** Setelah "Timpa Baru", Cost Control Oktober BSD menampilkan Rp34.000 lebih besar dari ekspor.

**Akar masalah.** Fungsi trigger `check_transaction_period_lock` (trigger BEFORE INSERT/UPDATE/DELETE pada `transactions`) dan `check_opname_period_lock` (pada `stock_opnames`) berakhir dengan `RETURN NEW`. Pada DELETE, `NEW` bernilai NULL, dan trigger BEFORE ROW yang mengembalikan NULL membatalkan operasi untuk baris itu tanpa error. Bukti pada DB live sebelum perbaikan: `DELETE FROM transactions WHERE id = 3278` menghapus 0 baris.

**Dampak yang dapat ditelusuri di kode dan DB:**

- `commit_esb_sales_import_v1` mode timpa tidak menghapus POS_SALE lama. Penjualan pada tanggal yang tumpang tindih terhitung ganda di Cost Control. Terbukti pada dua baris yatim dari impor stub QA 14 Des (tx 3278 BSD Rp34.000, tx 3279 Kasuna Rp12.000).
- Penghapusan dari klien (`api.js`: reset legacy sekitar baris 5374, hapus stock opname sekitar baris 3448, 3509, 3527) tidak berefek.
- RPC yang menghapus transaksi (hapus cabang, reset tenant) tidak benar-benar menghapus transaksi.
- Pemindaian setelah perbaikan: tidak ada transaksi atau opname dengan cabang yang hilang. Ada 4 transaksi dengan tenant yang sudah tidak ada (id 274–277, dibuat 19 Agustus 2026, `branch_id` kosong). Konsisten dengan penghapusan tenant yang dulu tidak menghapus transaksi, tetapi penyebabnya **tidak terbukti**. Tidak disentuh.

**Perbaikan.** Migrasi `20261222000000_fix_period_lock_delete_trigger_return.sql`: pada DELETE kembalikan `OLD`, selain itu `NEW`. Badan fungsi, atribut `SECURITY DEFINER`, `search_path`, dan pesan periode terkunci tidak berubah. Rollback: `supabase/rollback/20261222000000_rollback_fix_period_lock_delete_trigger_return.sql`. Migrasi **sudah diterapkan ke Supabase live**.

**Verifikasi (DB live, dibatalkan, tanpa residu):**

- DELETE pada `transactions` menghapus 1 baris (sebelumnya 0).
- DELETE pada `stock_opnames` menghapus 1 baris.
- Dengan periode Oktober 2026 dikunci pada tenant uji, DELETE ditolak: "Akses ditolak: Periode transaksi 10/2026 telah dikunci oleh Owner / Super Admin."

**Verifikasi end-to-end lewat browser (produksi, Head Bar BSD):**

1. Dua baris yatim dihapus: BSD Oktober Rp150.488.000, Kasuna Rp10.527.000.
2. Salinan file dengan satu angka diubah (+Rp1.000 pada satu baris MINUMAN 1 Okt; hash berbeda, periode sama) diunggah dengan "Timpa Baru": log #13, total BSD **Rp150.489.000** (bukan dua kali lipat), 31 baris dari satu hash, 1 Okt menjadi satu baris Rp3.449.000, log #12 ditandai digantikan.
3. File asli diunggah lagi: log #12 aktif kembali, #13 digantikan, total BSD **Rp150.488.000**, 31 baris, satu hash. Kasuna tidak berubah.
4. Cost Control Oktober di UI: BSD "PENJUALAN POS Rp150.488.000", Kasuna "Rp10.527.000".

**Efek samping yang perlu diketahui.** Penghapusan yang dulu tidak berefek sekarang benar-benar menghapus, termasuk jalur "Reset Data Permanen" lama dari klien (T-1). Ini memperkuat alasan memutuskan T-1 sebelum rilis.

## 4. Temuan pada workbook analisis pemilik

**Kesalahan rumus di workbook Umatis.** Subtotal 6 Oktober pada sheet "Penjualan Beverage (ESB)" adalah `=SUM(J217:J248)`, padahal blok hari ke-6 berlanjut sampai baris 252. Empat baris terakhir tidak ikut: Pistachio Matcha 114.000, Tea by Pot 48.000, Teh Tawar Hot 70.000, Teh Tawar Ice 270.000 (total Rp502.000). Akibatnya sheet COST CONTROL menampilkan total penjualan beverage Rp149.986.000 dan 6 Okt Rp2.725.000, sedangkan data ekspor adalah Rp150.488.000 dan Rp3.227.000. Angka sistem cocok dengan ekspor.

**Selisih internal Rp937.424.** Di sheet COST CONTROL Umatis, "Pemakaian Bulan" = Rp30.710.843 (`='Pemakaian Harian'!E35 + 'Pembelian Harian'!O153`), sekitar 20,4–20,5% dari penjualan. Blok pembanding di sheet yang sama (SO Resto Sept 19.746.905,9 + SO Central Sept 23.570.960 + Pembelian 37.274.151 − SO Resto Okt 26.182.951,5 − SO Central Okt 22.760.798) menghasilkan Rp31.648.267,4. Selisihnya sekitar Rp937.424 dan penyebabnya tidak terjelaskan dari berkas.

**Cakupan perhitungan workbook.** Hanya beverage; tidak memasukkan makanan, service charge, pajak, MDR, atau buffet. Ambang yang tertulis: aman di bawah 27%, dengan catatan "Menu Pricing Average Beverage Cost 23,24% ditambah 3% kelebihan stok".

## 5. Mengapa Cost Control sistem belum bisa mereproduksi workbook

Setelah penjualan benar, kartu Cost Control Oktober BSD menunjukkan: Pembelian Rp0, "Stok Awal Rp23.492.769 + Belanja Rp0 − Stok Akhir Rp42.628.500", HPP Aktual Rp0 (peringatan negatif Rp19.135.731), dan "Teori POS (Resep)" Rp42.984.246 pada uji pertama (28,6% dari penjualan, dari resep QA yang belum lengkap). Penyebab: sistem menghitung pemakaian dari **stock opname berstatus APPROVED** dan transaksi **PURCHASE_IN** bulan itu, dan data Oktober dari workbook belum ada di sistem. Nilai stok awal dan akhir di atas bukan data Oktober.

**Koreksi.** Versi pertama dokumen ini menulis bahwa tidak ada fitur impor untuk sheet SO BARISTA. Itu keliru: fiturnya ada dan terbuka untuk Head Bar (lihat bagian 5a). Yang benar adalah fiturnya belum cocok dengan format workbook, sehingga data Oktober belum bisa masuk dan pemakaian serta rasio belum bisa divalidasi terhadap sistem.

### 5a. Uji impor dengan akun Head Bar BSD (produksi, hanya pratinjau, 0 tulis ke database)

| Fitur (halaman) | Berkas uji | Hasil | Status |
|---|---|---|---|
| Import Pembelian Harian (`/dashboard/excel-pembelian-harian`, tombol "Import Excel") | Workbook SO BARISTA Umatis utuh | Ditolak: "Kolom wajib tidak ditemukan: QTY, HARGA/KG". Importer hanya membaca **sheet pertama** (MARKETLIST) | FAIL (F-15), diperbaiki (lihat 5b) |
| Sama | Hanya sheet "Pembelian Harian" (144 baris item, total Rp37.274.151) | Pratinjau 140 baris terpilih, 416 baris kosong atau subtotal dilewati. Kolom TANGGAL tampil `1899-12-31`, `1900-01-01`, `1900-01-02` | PARTIAL |
| Sama, tekan "Import 140 Baris" | Sheet yang sama | 71 baris masuk keranjang, 69 gagal. **Semua 71 bertanggal 2026-12-20** (tanggal di form), bukan tanggal harian Oktober | FAIL (F-16), diperbaiki (lihat 5b) |
| Sama | Kegagalan 69 baris | Nama bahan harus persis sama dengan master. Contoh: "jeruuk pontianak" vs master "Jeruk Pontianak", "Manggo Yogurt" vs "Manggo Yougurt", "PINAPPLE Juice" vs "Peinapple juivce", "Orange juice Premium 1 L" vs "Orange juice premium". Sistem menawarkan daftarkan-dan-ulangi untuk nama yang benar-benar baru | Sesuai desain (BUG-04), tetapi menggagalkan impor |
| Import Hasil Opname (`/dashboard/opname-assets`, setelah "Mulai Opname" Resto, Oktober) | Hanya sheet "STOCK OPNAME RESTO" (119 item, Rp26.182.951,5) | Ditolak: "Kolom wajib tidak ditemukan: NAMA ITEM, KUANTITI". Workbook memakai "Name Of Item" dan "Sisa Stok" | FAIL (F-17), diperbaiki (lihat 5b) |
| Sama | Sheet "STOCK OPNAME CENTRAL" (55 item, Rp22.760.798) | Header identik dengan Resto, jadi gagal dengan penyebab yang sama (header diperiksa, tidak diunggah ke UI). Judul sheet masih "Stock Opname MEI 2025" | FAIL (F-17), diperbaiki (lihat 5b) |

Penjelasan F-16: kolom TANGGAL di sheet Pembelian Harian hanya berisi angka hari (1–31) dan hanya pada baris pertama tiap hari. `parseExcelDate` memperlakukan angka itu sebagai nomor seri tanggal Excel (1 = 1900-01-01), menolaknya (tahun < 1970), lalu diam-diam memakai tanggal form. Bila keranjang itu disimpan, pembelian Oktober tercatat di Desember 2026 dan Cost Control Oktober tetap Rp0. Pembelian Harian juga bukan alur PO: halaman itu menandai dirinya untuk "Belanja Dadakan / Petty Cash di luar alur PO".

Catatan F-17: impor Stock Opname hanya mengisi jumlah fisik pada opname yang sedang dibuka (state di browser) berdasarkan nama item persis, dan baru tersimpan setelah langkah tanda tangan dan kirim. Satuan workbook ("pck/grm", "pcs") dan input FULL/BROKEN sistem belum dipetakan. Item master di tenant uji (156 bahan, sebagian besar bernama versi bulan lalu, ditambah bahan QA) tidak semuanya bernama sama dengan workbook, misalnya master "Coffee Bean 50:50" dan "Teh Tong tji harum" vs workbook "Coffee Bean" dan "Teh Tongtji".

### 5b. Perbaikan F-15, F-16, F-17 dan verifikasinya

Kode: `src/utils/excelImportParsing.js` (baru), `src/components/BulkImport.jsx`, `src/pages/shared/Purchasing.jsx`, `src/pages/shared/StockOpname.jsx`. Sudah live di produksi sejak push ke `main` (`26111c4`, 20 Des 2026).

| Temuan | Perbaikan |
|---|---|
| F-15 sheet pertama saja | `BulkImport` memeriksa 15 baris pertama tiap sheet, memilih sheet yang memuat kolom wajib (petunjuk nama sheet: `/pembelian/i`, `/resto/` atau `/central/` menurut lokasi opname), menampilkan "Sheet dibaca: <nama>", dan memberi kotak pilih sheet bila lebih dari satu sheet cocok |
| F-16 hari 1–31 dibaca sebagai nomor seri | Angka 1–31 pada kolom TANGGAL dibaca sebagai hari pada bulan dan tahun di form. Hari yang tidak ada pada bulan itu (mis. 31 pada bulan 30 hari) menjadi galat baris. Sel kosong mewarisi tanggal baris sebelumnya (hanya kolom bertanda `fillDown`). Pratinjau menampilkan "Rentang TANGGAL: min s/d max (N hari)" |
| F-17 header "Name Of Item" dan "Sisa Stok" | Alias ditambahkan (`NAMA ITEM`/`NAME OF ITEM`/`NAMA BAHAN`, `KUANTITI`/`SISA STOK`, `Price`/`Harga`). Header dicari pada baris dengan kecocokan terbanyak (sampai baris 15), sehingga header di baris 5 terbaca. Pencocokan nama pada opname kini mengabaikan huruf besar/kecil dan spasi ganda |

Verifikasi:
- Tes otomatis: 18 tes helper (`excelImportParsing.test.js`) dan 5 tes komponen (`BulkImport.workbookSheets.test.jsx`, memakai file `.xlsx` sungguhan). Suite penuh: 43 file, 524 tes lulus. `npm run build` berhasil. ESLint 0 galat (3 peringatan impor tak terpakai lama di `Purchasing.jsx`).
- Browser lokal (Vite memakai Supabase live, akun Head Bar BSD, hanya pratinjau, 0 permintaan tulis):
  - Pembelian Harian, workbook utuh, tanggal form 2026-10-15: "Sheet dibaca: Pembelian Harian", "Rentang TANGGAL: 2026-10-01 s/d 2026-10-31 (30 hari)", 140 baris terpilih, 416 dilewati. Setelah "Import": 71 baris di keranjang dengan tanggal tersebar 2026-10-01 s/d 2026-10-30 (sebelumnya semua 2026-12-20), 69 gagal karena nama.
  - Cocok dengan isi file (dihitung terpisah dengan Python): 140 baris terpilih, 30 hari berbeda, hari ke-7 tanpa item ("tidak ada orderan"). Empat baris dilewati: Bintang Beer (tanpa harga), "tidak ada orderan", "fresh milk tidak datang", "stiker buram" (tanpa harga).
  - Stock Opname Resto, workbook utuh: "Sheet dibaca: STOCK OPNAME RESTO", 119 baris terpilih, 9 dilewati, setelah "Import" 92 cocok dan 27 gagal "Nama item tidak ditemukan di sistem". Central: "Sheet dibaca: STOCK OPNAME CENTRAL", 55 baris, 38 cocok, 17 gagal (nama).

Batas pada tahap 5b (sebagian besar sudah ditangani oleh handler di bagian 5c):
- Pencocokan nama bahan tetap persis (setelah normalisasi huruf dan spasi). Selisih ejaan antara workbook dan master (mis. "jeruuk pontianak") masih menggagalkan baris. Pemilik perlu merapikan nama di master atau di file.
- Daftar sheet pada opname juga memuat MARKETLIST karena kolomnya identik dengan templat opname (NO, NAMA ITEM, KUANTITI, UNIT, Full, Price, SUPPLIER). Sheet yang dipilih otomatis mengikuti lokasi, tetapi pengguna bisa memilih sheet yang keliru.
- Satuan workbook ("pck/grm", "pcs") dan pemetaan FULL/BROKEN belum diputuskan. Impor opname hanya mengisi jumlah fisik pada opname yang sedang berjalan; tidak ada yang tersimpan sebelum langkah tanda tangan dan kirim.
- Impor Pembelian Harian tetap mengisi keranjang lokal, bukan alur PO; belum tersimpan sebelum tombol "Simpan".

Temuan baru pada workbook: kolom TOTAL di sheet Pembelian Harian memuat angka yang diketik manual dan tidak sama dengan QTY x HARGA/KG pada empat baris.

| Baris sheet | Hari | Item | QTY x harga | TOTAL tertulis |
|---|---|---|---|---|
| 343 | 18 | daun mint | 6 x 10.000 = 60.000 | 50.000 |
| 376 | 20 | Kelapa Muda Utuh | 40 x 11.500 = 460.000 | 345.000 |
| 415 | 22 | daun mint | 6 x 10.000 = 60.000 | 50.000 |
| 470 | 25 | air kelapa 1 L | 8 x 14.500 = 116.000 | 145.000 |

Jumlah QTY x harga seluruh 140 baris Rp37.380.151, sedangkan jumlah kolom TOTAL Rp37.274.151 (selisih Rp106.000). Sistem menghitung dari QTY x harga, jadi angka setelah impor akan Rp106.000 berbeda dari total workbook. Pemilik perlu memastikan mana yang benar (kuantitas, harga, atau total).

### 5c. Handler untuk sisa temuan impor (nama bahan, satuan dan FULL/BROKEN, MARKETLIST, TOTAL)

Prinsip: sistem tidak menebak diam-diam. Baris yang tidak bisa dipastikan masuk panel **"Perlu keputusan Anda (N)"** di langkah Selesai. Pengguna memilih bahan atau satuan untuk tiap baris, lalu "Terapkan pilihan & ulangi import" mengulang hanya baris itu, tanpa unggah ulang. Baris yang tidak dipilih tetap gagal. Panel ada di atas daftar galat panjang.

Kode baru: `src/utils/materialNameMatch.js`, `opnameImportUnits.js`, `opnameImportApply.js`, `purchaseImportChecks.js`. Diubah: `BulkImport.jsx` (panel keputusan, prop `sheetExclude`), `excelImportParsing.js` (`inspectWorkbookSheets` dengan `exclude`), `Purchasing.jsx`, `StockOpname.jsx`.

| Sisa temuan | Handler |
|---|---|
| Nama bahan beda ejaan (mis. "jeruuk pontianak", "Dilmah (...)" vs "Teh Dilmah (...)") | Nama persis (setelah normalisasi huruf dan spasi) tetap dipetakan otomatis. Selain itu sistem menawarkan sampai 3 kandidat master dengan skor kemiripan (minimal 65%). Tombol "Pilih rekomendasi (≥85%)" hanya mengisi baris yang kandidat terbaiknya ≥85% dan tidak seri. Skor turun bila kedua nama memuat angka yang berbeda (mis. "Coffee Bean 50:50" vs "Coffee Bean 100"), dan nama kembar di master diberi peringatan. Pilihan hanya berlaku pada sesi itu (alias tidak disimpan) |
| Bahan belum ada di master (pembelian) | Pilihan "Daftarkan sebagai bahan baru" per baris atau lewat tombol massal untuk baris tanpa saran. Tidak ada pendaftaran otomatis. Hanya di Pembelian Harian |
| Satuan opname ("pck/grm", "grm", "pcs") dan FULL/BROKEN | Di 174 baris opname workbook, Harga x Sisa Stok selalu sama dengan Total Price, jadi satuan kuantitas ditentukan oleh **harga**, bukan oleh label "Unit". Sistem membandingkan harga file dengan harga master untuk memilih faktor: satuan label, satuan stok, atau isi kemasan (1/isi). Bila tidak ada yang cocok dalam toleransi, baris ditolak dengan pesan berisi kedua harga dan satuan menjadi pilihan manual. Kuantitas 0 selalu diterima. Total dipecah ke FULL = bagian bulat dan BROKEN = sisa pecahan, dalam satuan yang sama dengan kolom opname |
| Sheet MARKETLIST ikut terdaftar pada opname | Prop `sheetExclude` (`/marketlist/i`) memindahkan sheet itu ke daftar "Sheet dilewati (bukan data yang dimaksud)". Bila hanya sheet terlewati yang kolomnya cocok, impor ditolak dengan pesan jelas |
| Kolom TOTAL pembelian diketik manual | Kolom TOTAL opsional dibaca. Bila selisih dengan QTY x harga lebih dari Rp1, muncul satu peringatan ringkas (jumlah baris, selisih bersih, rincian maksimal 10 baris). Sistem tetap memakai QTY x harga. Pemeriksaan tidak diulang saat ulang-coba |
| Satuan pembelian tidak bisa dikonversi (mis. "Carton" untuk bahan master "pck") | Tidak ditebak dan tidak sekadar diganti labelnya, karena qty dan harga di file masih dalam satuan file. Baris masuk panel dengan pilihan faktor "1 satuan file = N satuan master" (N dari rasio harga bila bilangan bulat, ditambah "apa adanya"). Setelah dipilih, qty dikali N dan harga dibagi N, sehingga total rupiah tetap. Contoh nyata: Fresh Milk 3 Carton @236.868 → 36 pck @19.739 |
| Harga file pembelian jauh dari harga master | Peringatan bila harga file (dinyatakan per satuan master) menyimpang lebih dari 25% dari harga master: ringkasan plus rincian terbesar dulu. Pada workbook Oktober ditandai 3 baris: Nutrijelly Lychee Rp50.000 vs Rp5.600 (+793%), Biji Selasih Rp56.000 vs Rp11.000 (+409%), Daun Pandan Rp5.000 vs Rp3.000 (+67%). Bengkoang (+25% tepat) tidak ditandai karena ambang "lebih dari" 25%. Hanya peringatan; sejak F-23 (di bawah) harga master tidak lagi berubah oleh pembelian, jadi selisih ini menandakan kemungkinan salah kemasan, satuan, atau ketik pada nota |
| Tampilan kuantitas opname dibulatkan ke bilangan bulat (bug lama, `toFixed(0)`) | Memakai `formatQty` (maksimal 3 desimal): 0,2 pck tampil 0,2, bukan 0 |

Hasil pada data nyata (Head Bar BSD, Vite lokal memakai Supabase live, **0 permintaan tulis ke database** pada semua uji). Catatan koreksi: versi awal handler ini mengganti label satuan yang tak bisa dikonversi menjadi satuan master tanpa mengubah qty dan harga (Fresh Milk 3 Carton @236.868 menjadi 3 pck @236.868: stok kurang 12x, harga master naik 12x). Cacat itu ditemukan sebelum naik ke produksi dan sudah diganti dengan keputusan faktor di atas:

| Alur | Impor pertama | Setelah "Pilih rekomendasi (≥85%)" | Sisa perlu keputusan |
|---|---|---|---|
| Opname Resto (119 baris) | 85 berhasil, 34 gagal (27 nama + 7 satuan) | 5 rekomendasi: 90 berhasil, 29 gagal | 29 |
| Opname Central (55 baris) | 32 berhasil, 23 gagal (17 nama + 6 satuan, dihitung dari selisih) | 4 rekomendasi: 36 berhasil, 19 gagal | 19 |
| Pembelian Harian (140 baris, 54 nama unik) | 68 berhasil, 72 gagal; panel memuat 31 nama unik + 3 satuan (Chocolate souce "btl", Fresh Milk "Carton", Nanas Honi "pcs"); peringatan TOTAL 4 baris, Rp106.000 | 4 rekomendasi: 97 berhasil, 43 gagal | 30 (27 nama + 3 satuan); tombol "Daftarkan ... sebagai bahan baru" untuk 11 nama tanpa saran |

Rekomendasi yang dipilih otomatis pada data nyata: "Coffee Bean" → "Coffee Bean 50:50" (86%), empat varian "Dilmah (...)" → "Teh Dilmah (...)" (91–95%), "jeruuk pontianak" (97%), "Manggo Yogurt" (88%), "plastik take away ice" (90%), "Orange juice Premium 1 L" → "Orange juice premium" (94%). Nilai grid sesudah impor (Resto): Coffee Bean 50:50 FULL 13 / BROKEN 0, Charger Co2 ISI 2 / 0,2 (2,2 lewat isi kemasan), Cinamon powder 0 / 0,2 (total 0,2), Gula Stick 1 / 0,3333, Bintang Pilsener 1 / 0,7083. Tiga baris Dilmah lain di workbook (Peppermint, Fragrant Jasmine, Rose) namanya terlalu berbeda dari master (skor di bawah 85%), jadi tidak terisi otomatis dan tetap menunggu pilihan di panel.

Baris opname yang ditolak karena harga file dan master tidak sejalan adalah kasus yang memang ambigu, misalnya Daun Pandan (5.000 vs 3.000), Coconut Srispy (95.000 vs 200.000), Chocolate Souce, Gas Revil Butane, Berry Much dan Manggo Yougurt (11.655 vs 93.240, bisa 1/8 atau satu pak isi 6), Cup Glass Ice dan Cup Glass Hot (selisih 25 kali), Butterscoth syrup. Semuanya menunggu pilihan manual di panel, bukan ditebak.

Batas yang tersisa:
- Alias nama bahan hanya berlaku selama sesi impor itu. Untuk menghilangkan keputusan berulang bulan depan, rapikan nama di master atau di file.
- Semantik harga pembelian (berubah pasca go-live): versi RPC sebelumnya menimpa `price/new_price` master dengan harga transaksi. Migrasi `20261222000001` (diterapkan Codex ke Supabase live, versi tercatat `20261220092455`, berkas disusun ulang di repo dan dibuktikan identik dengan fungsi live lewat MD5) menghapus penimpaan itu: harga nota tersimpan di `purchase_entries`, WAC per lokasi tetap dihitung, harga master hanya berubah lewat edit eksplisit di Master Bahan (F-23). Catatan: fungsi lama `atomic_record_purchase` (tanpa WAC lokasi) masih menimpa harga master di database. Klien tidak memanggilnya (satu-satunya pemanggil pembelian adalah `atomic_record_purchase_location_wac_v4`), tetapi pengguna yang login masih bisa memanggilnya langsung; perlu keputusan apakah dihapus atau dicabut haknya (bagian dari audit T-5).
- Cup Glass Ice/Hot dan kasus selisih 25 kali lainnya tidak bisa diputuskan sistem tanpa konfirmasi pemilik tentang isi kemasan yang benar.
- Baris pembelian yang namanya tidak ada di master dan tidak dipilih "daftarkan baru" tetap gagal. Opname tidak punya jalur "daftarkan baru".
- Verifikasi browser dilakukan di build lokal dan diulang di produksi Vercel setelah deploy dengan hasil yang sama (angka pada tabel di atas identik).

## 6. Yang dibutuhkan untuk validasi penuh

1. Perbaikan impor: F-15, F-16, F-17 (bagian 5b) dan handler sisa temuan (bagian 5c) sudah dikerjakan dan live. Masih perlu keputusan pemilik:
   - Putuskan baris yang masih di panel "Perlu keputusan Anda" (satuan ambigu, nama yang tidak ada di master) atau rapikan master. Panel membantu, tetapi pilihan benar tetap milik pemilik.
   - Selisih Rp106.000 antara TOTAL tertulis dan QTY x harga (empat baris pada bagian 5b). Sistem sekarang memperingatkan dan memakai QTY x harga.
2. Resep untuk menu beverage yang belum terpetakan (BSD: 58 menu "Perlu Ditinjau" pada pratinjau, 6 menu belum memiliki teori setelah simpan; Kasuna: 22 menu belum memiliki teori setelah simpan).
3. Konfirmasi pemilik atas selisih Rp502.000 (6 Okt) dan Rp937.424 di workbook, supaya acuan validasi sistem benar.
4. Berkas closing harian (masih ditunggu).

## 7. Keadaan data uji setelah pengujian

| Item | Keadaan |
|---|---|
| `pos_upload_logs` Oktober 2026 | #11 Kasuna aktif, #12 BSD aktif, #13 BSD digantikan, #7 dan #8 digantikan |
| POS_SALE Oktober BSD | 31 baris, Rp150.488.000, satu hash |
| POS_SALE Oktober Kasuna | 22 baris, Rp10.527.000, satu hash |
| Baris yatim tx 3278 dan 3279 | Dihapus |
| Transaksi tenant tak ada (id 274–277) | Tidak disentuh |
| Berkas `umatis_mod.xlsx` (salinan uji) | Hanya di folder kerja sesi, bukan di repo |
