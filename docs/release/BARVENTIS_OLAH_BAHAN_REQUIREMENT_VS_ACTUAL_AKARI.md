# Akari — Requirement vs Actual Olah Bahan

**Keputusan QA: tahan rilis alur yang menulis stok.** Saldo master, lot FEFO dan ledger dapat berbeda setelah aplikasi menyatakan berhasil. Temuan ini berlaku untuk kandidat yang dibaca di workspace dan harus diuji ulang sesudah perbaikan.

## Bukti lokal

Saya menjalankan badan fungsi aktual `api.recordOlahBahan` dengan adapter Supabase ke PGlite. Database memuat migrasi Barventis terkonsolidasi, closing atomik, presisi kuantitas, satuan Oktober, dan FEFO EOD. Fixture memakai role Bar, izin tabel untuk operasi yang diuji, dan dua lot bahan asal. Foto menggunakan referensi dummy. Adapter merekam respons `{data,error}` per operasi dan menyimulasikan satu kegagalan target. Ledger dan lot memakai tabel dari migrasi. Panggilan audit dan helper pengubahan HPP menggunakan adapter fixture. Uji ini memberikan bukti perilaku lokal tanpa menyentuh staging.

Bahan mentah memiliki stok 2 btl RESTO dan 4 btl CENTRAL. Harga Rp22.000 per btl dan isi 1.000 ml. Bahan olahan berstok nol dan juga memakai btl isi 1.000 ml. Kasus normal memasukkan 500 ml asal, 300 ml hasil, dan 200 ml ampas.

| ID | Requirement | Actual PGlite | Status |
|---|---|---|---|
| PREP-01 | RESTO mengurangi 0,5 btl asal. Lot FEFO pertama berkurang 0,5. Master, lot dan ledger hasil bertambah 0,3 btl. | Master asal 2 → 1,5 dan hasil 0 → 0,3. Ledger −0,5/+0,3. Dua lot asal tetap 1+1, dan lot hasil menjadi 300 btl. | FAIL |
| PREP-02 | 300 ml dan 0,3 L menghasilkan lot 0,3 btl dan HPP yang sama. Rp11.000 ÷ 0,3 btl ≈ Rp36.667 per btl. | Master dan ledger memakai 0,3 pada keduanya. Input 300 ml memberi lot 300 dan harga Rp37.000. Input 0,3 L memberi lot 0,3 dan harga Rp36.667.000. | FAIL |
| PREP-03 | Jika lokasi CENTRAL diterima server, semua perubahan harus berada di CENTRAL. | Ledger dan lot ditulis sebagai CENTRAL. Saldo RESTO berubah dari 2 ke 1,5 dan hasil RESTO menjadi 0,3. Saldo CENTRAL tetap 4 dan 0. | FAIL |
| PREP-04 | Input 3 btl saat tersedia 2 harus ditolak dengan snapshot identik. | Fungsi mengembalikan sukses, saldo asal menjadi −1, dan hasil ikut diposting. | FAIL |
| PREP-05 | Hasil 300 ml terhadap master hasil gr memerlukan faktor sah pada material tersebut. Tanpa faktor seluruh operasi ditolak. | Fungsi mengembalikan sukses, memotong bahan asal, menulis satu OUT, dan membuat lot hasil 300 pada master gr. Saldo master hasil tetap. | FAIL |
| PREP-06 | Retry dengan identitas tindakan sama harus memakai hasil pertama. | Pemanggilan ulang menggandakan ledger 2 → 4 dan batch 1 → 2, serta saldo hasil 0,3 → 0,6. | FAIL |
| PREP-07 | Jika penambahan stok target gagal, semua perubahan harus batal dan UI menerima error. | Kegagalan RPC target yang disimulasikan diabaikan. Stok asal menjadi 1,5, stok hasil tetap 0, tetapi ledger IN +0,3 dan lot output 300 masih tersimpan. | FAIL |
| PREP-08 | Produk hasil 700 ml dari input 500 ml pada proses trimming setara dimensi harus ditolak atau memakai proses yang punya input tambahan. | Riwayat membatasi `clean_weight` ke 500, sementara master dan ledger menambah sekitar 0,7 btl. | FAIL |
| PREP-09 | Ampas harus tercatat dalam riwayat bersama satu pengurangan total bahan asal. | Catatan trimming menyimpan angka ampas. Insert kedua untuk transaksi WASTE gagal dengan SQLSTATE 42703 karena kolom `transactions.quantity` tidak ada. Mengubah nama kolom menjadi `qty` saja berisiko mengurangi ampas dua kali pada EOD. | FAIL |

Dua konversi standar di jalur aktual telah bekerja. Input 500 ml dinormalisasi menjadi 0,5 btl, dan setiap input hasil setara 300 ml memberi ledger IN +0,3 btl ketika kedua master ditemukan. Perubahan ini belum menjamin integritas lot, valuasi, atau rollback.

## Penyebab dan dampak

- `SimplePrep.jsx` menghitung rendemen dengan konversi yang menerima gram ⇄ mililiter tanpa faktor. Helper juga mengembalikan nilai awal ketika unit tak dikenal. Perlakuan itu berpengaruh pada ampas otomatis, persentase, dan validasi.
- `api.recordOlahBahan` membuat header dan lot dengan nilai raw, lalu memakai RPC `deduct_stock_atomic` dua kali. RPC tersebut mengubah `qty_resto` saja. Keduanya terpisah dari ledger, HPP dan audit. Fungsi dapat mengembalikan hasil sintetis berhasil saat header gagal.
- Bahan hasil dapat dicari atau dibuat otomatis di luar transaksi, dan jalur akhir menggunakan ID bahan asal jika target belum ditemukan. Ini memerlukan validasi identitas eksplisit untuk target yang sudah dipilih dan pembuatan master atomik bagi target baru.
- Riwayat bergantung pada localStorage untuk nama target, raw qty, unit, dan catatan. Bukti lintas sesi/perangkat memerlukan snapshot di database. Dalam ringkasan, angka campuran gr/kg/ml/pcs dijumlah lalu diberi label kg.
- EOD menjumlahkan `OUT` produksi sebagai pemakaian produksi dan `WASTE` sebagai pengurang tersendiri. Ampas yang sudah termasuk bahan mentah bruto perlu dikenal sebagai rincian event produksi agar saldo dan GAP tidak berkurang dua kali.
- Jalur Excel Split Bahan memiliki masalah tersendiri. `ZeroWasteSplitAndBarcode.jsx` mencoba `atomic_split_material_zero_waste_v18` yang tidak ditemukan di rantai migrasi repository. Setelah RPC berhasil pun loop penambahan output langsung tetap berjalan. Jika RPC gagal, fallback mengubah master dengan nilai raw dan mengabaikan kegagalan individual. Temuan split ini berasal dari inspeksi kode dan katalog migration source.
- `wb05-olah-bahan-integrity.test.js` menguji fungsi simulasi buatan test pada pg-mem, bukan `api.recordOlahBahan` atau RPC aktual yang dipakai form. Hasil hijau suite tersebut tidak membuktikan atomicity jalur aktif.

## Desain minimum migrasi

1. Sediakan satu RPC atomic untuk trimming. Validasi role, tenant, cabang, lokasi, syarat foto, state EOD, bahan aktif dan ID target berbeda. Gunakan request key unik untuk identitas tiap operasi, ikat ke actor, scope dan fingerprint payload, lalu kembalikan hasil yang sudah tersimpan pada retry. Simpan draft form di UI ketika server menolak.
2. Gunakan helper SQL Oktober untuk konversi input ke unit stok masing-masing material. Simpan kuantitas mentah, satuan, serta hasil konversi. Nol tidak boleh menjadi fallback untuk unit atau faktor yang invalid. Target baru hanya dapat dibuat di transaksi yang sama dengan basis satuan eksplisit dan saldo awal nol.
3. Kunci master dan lot relevan dengan urutan deterministik. Cek stok cukup di lokasi terpilih. Kurangi lot asal FEFO, buat lot hasil dalam unit stok dengan expiry yang sah, dan verifikasi saldo lot terhadap master untuk bahan yang dilacak. Simpan mutasi lot bertanda dan expiry snapshot. Stok tanpa lot yang sudah tidak rekonsiliasi memerlukan pemeriksaan data terpisah sebelum penyesuaian.
4. Simpan ledger produksi OUT bruto dan IN hasil dengan `source_module='production'`, source record ID, dan snapshot operator, tanggal dan biaya. Simpan ampas sebagai bagian dari posting yang sama. Jika Berita Acara harus menampilkan ampas, baca kejadian produksi yang tertaut atau gunakan log nonposting eksplisit yang tidak dihitung ulang oleh EOD. Jangan panggil mutasi WASTE biasa untuk ampas yang telah termasuk OUT bruto.
5. Hitung HPP di server dari biaya per unit stok asal di lokasi terkait, kalikan stok dipakai, lalu bagi stok hasil. Simpan biaya batch dan WAC lokasi dengan presisi sebelum pembulatan harga. Bedakan harga master per kemasan dengan biaya per unit stok pada label dan sumber data COGS/Menu Pricing.
6. Ganti bagian write JavaScript dengan satu pemanggilan RPC. History membaca snapshot server. Pada kegagalan upload atau server, simpan foto yang dibutuhkan agar pengguna dapat mencoba ulang dan cegah fallback penulisan lokal yang mengklaim berhasil.
7. Tangani Split Bahan dengan RPC tersendiri dan alokasi biaya per output yang disepakati. Uji jumlah alokasi 100%, output multi-satuan, transaksi/lot, request simultan, pembatasan role, dan tidak ada write setelah retry/sukses. Paling aman menahan posting dari varian yang belum memiliki jalur atomik.

## Keputusan requirement yang memengaruhi implementasi

| Topik | Perilaku yang dapat diterapkan sekarang | Keputusan sebelum klaim lengkap |
|---|---|---|
| Perasan berbasis kg → L | Catat masing-masing kuantitas terukur. HPP per L tetap bisa dihitung dari total biaya input dan volume output. Jangan tampilkan persentase atau berat ampas otomatis bila dimensi berbeda tanpa faktor sah. | Jika persentase wajib, tentukan faktor material yang disetujui atau minta massa dan volume output diukur terpisah. Contoh dokumen lama 5 kg jeruk → 3 L jus tidak menetapkan satu faktor densitas universal. |
| Ampas dan Berita Acara | Ledger hanya mengurangi bruto sekali. Ampas punya snapshot kuantitas, unit, nama bahan, operator, foto dan ID event. | Tentukan apakah Berita Acara menampilkan ampas terpisah, bagaimana kategori ditetapkan, dan pastikan jalurnya bersifat nonposting. |
| Split multi-output | Dukung kg, L, pcs sebagai kuantitas terpisah dengan konversi per material. | Tentukan cara membagi biaya antarhasil berbeda dimensi, terutama jika harga jual atau kadar guna masing-masing berubah. Pembagian rata tanpa persetujuan dapat mendistorsi HPP. |
| Rekonsiliasi data lama | Audit selisih master–lot–ledger per tenant, cabang, lokasi dan ID posting sebelum perubahan. | Pilih sumber koreksi per kasus dan simpan jejak audit. Koreksi massal dari nama material atau rasio asumsi tidak aman. |

## Gerbang retest

Jalankan PREP-01–09 terhadap RPC dan staging melalui form. Tambahkan satu kasus penyegaran sesi untuk memeriksa nama hasil, satuan raw dan foto, satu kasus sumber lot expired, satu kasus akses silang cabang, dan EOD setelah posting untuk membuktikan ampas tidak dihitung dua kali. Verifikasi dua klik simultan menurut request key, rollback dengan kegagalan yang diperkenalkan sesudah penulisan pertama, dan persamaan saldo master = saldo lot = saldo awal ditambah mutasi bertanda pada fixture yang dilacak. Uji COGS dan Menu Pricing memakai bahan hasil setara 300 ml dan 0,3 L dengan nilai yang sama.
