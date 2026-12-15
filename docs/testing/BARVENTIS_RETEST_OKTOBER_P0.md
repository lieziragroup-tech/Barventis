# Barventis · Retest P0 Oktober 2026

Kandidat bersumber dari `7e0d9468cffc5e638083e8a7458202f2052c9438`. Baseline staging yang sudah dicatat adalah **6 PASS, 6 PARTIAL, 4 FAIL**. Pada kandidat lokal, seluruh 16 TC diperiksa sesuai matriks di bawah. **14 PASS lokal, 2 PARTIAL lokal**. Aplikasi kandidat dan kelima migrasi menunggu deployment staging.

Chromium lokal memuat komponen aplikasi dan jalur API kandidat dengan profil dan database fixture. File yang dipakai pada pengujian impor adalah dua ekspor ESB Oktober asli dan dua file satu baris. Pengujian database independen memakai PostgreSQL lokal melalui PGlite dengan skema Barventis dan fixture sintetis. Bukti ini belum menguji jaringan, role Supabase staging asli, konkurensi antarkoneksi atau data master bisnis yang belum tersedia.

| TC | Requirement dan baseline staging | Actual kandidat lokal | Status lokal |
| --- | --- | --- | --- |
| OCT-01 | Pratinjau Umatis semua kategori. PASS | Chromium 2.841 baris, 13.911 unit menu, Rp621.515.000. | PASS |
| OCT-02 | Filter MINUMAN Umatis. PASS | Chromium 1.184 baris, 6.040 unit menu, Rp150.488.000. Tabel detail menampilkan 500 baris dan jumlah sisanya. | PASS |
| OCT-03 | Pratinjau Kasuna semua kategori. PASS | Chromium 610 baris, 1.529 unit menu, Rp82.529.000. | PASS |
| OCT-04 | Filter MINUMAN Kasuna. PASS | Chromium menampilkan seluruh 218 baris, 483 unit menu, Rp10.527.000. | PASS |
| OCT-05 | Simpan penjualan dan teori dengan stok tetap. PARTIAL, UI berhenti pada Menyimpan. | Chromium kedua cabang menampilkan tanda terima impor meski animasi gagal dan refresh tertunda. Rp34.000 Umatis menghasilkan tiga baris teori. Rp12.000 Kasuna menghasilkan 1 pcs pada 1 Oktober. SQL lokal menegaskan commit atomik dan stok fisik tetap. | PASS |
| OCT-06 | Retry tidak menggandakan hasil. PARTIAL, UI tidak menampilkan akhir. | Chromium dua percobaan per file mengembalikan referensi sama dan satu batch. SQL lokal membuktikan replay append dan overwrite mengembalikan referensi sama tanpa audit/posting kedua. Fault setelah penulisan memulihkan snapshot sebelumnya. | PASS |
| OCT-07 | Head Bar BSD bisa tinjau dan ubah mapping. FAIL | Chromium profil `Bar/HEAD_BAR` memilih ID resep dari cabang aktif. SQL lokal menolak Bar biasa dan mapping di luar cabang. | PASS |
| OCT-08 | Kasuna tanpa Menu Code bisa mapping dari nama. FAIL | Chromium memperlihatkan pasangan Air Mineral, lalu keputusan ID ikut tersimpan pada impor fixture. SQL lokal menguji persistensi ID. | PASS |
| OCT-09 | Pilihan mapping, abaikan, buat resep, dan filter jelas. FAIL | Chromium menu tak cocok memperlihatkan pilihan, filter kosong menonaktifkan simpan dan Bar biasa tidak bisa membuka kontrol. Keputusan dikirim saat konfirmasi. | PASS |
| OCT-10 | HPP Espresso konsisten di COGS, detail, Pricing. PASS | Chromium kedua layar dan detail Rp4.620. Subtotal 20 g dari pack 1.000 g Rp220.000 = Rp4.400, overhead Rp220. SO Rp4.410 memakai komposisi dan harga berbeda. | PASS |
| OCT-11 | HPP Latte Kasuna sesuai resep asli. PARTIAL | Chromium kontrol Air Mineral Rp2.415 di COGS, detail, dan Pricing. Latte Kasuna memerlukan master/BOM dan basis harga yang sah untuk membandingkan oracle Rp6.137,25. | PARTIAL |
| OCT-12 | Konversi dan HPP sekali pada satuan yang sama. PASS | Vitest dan SQL lokal 250 g = 0,2500 pack isi 1.000 g, 250 ml = 0,3333 btl isi 750 ml, 1 g = 0,0010 pack. HPP pack vs gram sama. Konflik faktor dan konversi tanpa faktor spesifik ditolak. | PASS |
| OCT-13 | Cabang dan rentang tepat. GAP nol dibedakan dari teori yang belum diketahui. PARTIAL | SQL dan tes aplikasi menguji tanggal, bulan, isolasi cabang, serta `GAP 0 pcs` dengan dua nilai diketahui. Teori lama hanya teralokasi pada periode penuh. Tanggal tanpa bukti teori diberi status tersendiri. | PASS |
| OCT-14 | GAP harian memakai aktual minus teori pada satuan sama. FAIL, Baseline Kasuna +1,97 dan +2 pada dua layar. | PostgreSQL dan tes aplikasi pada tanggal 1 Oktober menghasilkan aktual 2 pcs, teori 1 pcs, GAP **+1 pcs**. Rekap rentang penuh menampilkan teori yang sama karena fixture seluruhnya terjadi pada satu tanggal. | PASS |
| OCT-15 | Closing atomik, saldo master dan lot sama, posting satu kali. PARTIAL | Penerimaan manual v14 membuat lot RESTO/lot CENTRAL. SQL lokal master dan lot RESTO 3→1, ledger satu OUT −2, FEFO mengambil −1 dari tiap lot RESTO dan saldo CENTRAL tetap. Gagal alokasi lot kedua dan penolakan lintas cabang mengembalikan snapshot identik. Retry ditolak. | PASS |
| OCT-16 | Tujuan jelas dan outlet file berbeda ditangani. PARTIAL | Chromium menampilkan Kasuna by Umatis dan tujuan BSD, dengan peringatan. Kasus dihentikan sebelum simpan. Alias resmi dan kebijakan blok lintas outlet masih terbuka. | PARTIAL |

## Bukti regresi kandidat

- Vitest **388/388** pada 30 file. Build produksi berhasil. Vite masih menampilkan peringatan ukuran chunk.
- Chromium dengan workbook asli lulus pratinjau, filter, mapping, simpan, dan retry. Uji menghambat animasi dan refresh agar tanda terima tetap diuji setelah respons sukses.
- Chromium COGS dan Menu Pricing lulus pada Espresso dan Air Mineral dengan fixture scope masing-masing.
- PostgreSQL lokal lulus empat runner P0. Pengujian FEFO memuat kelima migrasi dalam urutan paket. Reproduksi baseline Waste dilaporkan terpisah. Runner **TC-INV-029** juga lulus.
- ESLint dan batas McCabe 20 bersih pada empat modul yang baru dibuat untuk proyeksi ESB, unit, indexing dan cakupan teori. Cakupan ini terbatas pada modul tersebut.

## Temuan lanjutan yang memengaruhi sign-off

- **WBS-02/05 · Waste pada material expiry-tracked.** RPC lama merekam WASTE −0,5 dan satu log, master 3→2,5, lot tetap 3. Closing kandidat menolak selisih dan mempertahankan draft. Perbaikan posting dan pembatalan Waste perlu memulihkan lot dan master secara atomik. Jalur konsumsi bahan Produksi memiliki pola master tanpa alokasi lot dari pemeriksaan kode.
- **WBS-06 · Histori ESB.** Keputusan mapping tersimpan per impor. Alias lintas impor dan tinjauan histori mapping lengkap di UI memerlukan pekerjaan lanjutan. Untuk histori yang hanya menyimpan total periode, fakta tanggal dibuat dengan impor ulang file asli pada cakupan yang sudah diaudit.
- **WBS-07 · Rentang GAP.** Untuk rentang yang baru ditutup sebagian, pilih tanggal dengan EOD final yang mencakup teori yang dibandingkan. Agregat periode belum memiliki indikator cakupan final per material dan tanggal.
- **Satuan di luar P0.** Pembanding konversi silang di PO, transfer, Waste, Produksi, koreksi stok, dan ekspor masing-masing menunggu regresi terpisah. Label dua mode baru tersedia pada pembuatan master di Marketlist dan Stock Ledger. EOD OUT memakai konversi yang sama. IN otomatis dan tambahan IN manual pada EOD memakai satuan stok yang tercantum di form.

## Staging acceptance

1. Cocokkan commit app dan lima migration ID. Uji Head Bar dari BSD dan Kasuna serta Bar biasa. Rekam mapping, ID tanda terima, cabang, tanggal dan status setelah reload.
2. Jalankan 16 TC pada fixture yang dapat ditelusuri. Untuk retry ESB dan closing, gunakan dua sesi independen. Bandingkan batch, penjualan, teori, master, lot dan ledger sebelum serta sesudah.
3. Ulangi satu GAP +1 pcs dan satu GAP 0 pcs. Verifikasi tanggal tanpa teori serta hasil dari Hari, Rekap, dan ekspor. Catat cakupan EOD final setiap rentang.
4. Gunakan lot dari penerimaan normal. Ulangi posting sekali, rollback, isolasi cabang/lokasi dan pembukaan ulang oleh role sah. Simpan temuan Waste/Produksi pada WBS sampai alurnya lulus.
5. Tutup OCT-11 setelah resep Latte Kasuna terverifikasi. Catat kebijakan pemilik proses untuk mismatch outlet sebelum menutup OCT-16.
