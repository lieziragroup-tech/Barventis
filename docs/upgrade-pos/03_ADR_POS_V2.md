# ADR: Upgrade POS v2

Status semua ADR: **Diusulkan** (26 Des 2026). Menjadi **Diterima** setelah Owner produk menjawab keputusan terkait di PRD bagian 10. Format: Konteks dan Masalah, Keputusan, Trade-off, Dampak Eksekusi. Penanda bukti: `OBSERVED`, `ASSUMPTION`, `UNKNOWN`, `NOT RUN`.

| ADR | Judul | Bergantung pada |
|---|---|---|
| 001 | Checkout server-authoritative | D2, D3, D5 |
| 002 | Idempotensi dan nomor order dari server | - |
| 003 | Antrean offline di klien | D2, D6 |
| 004 | Satu sumber penjualan per cabang-hari | D1 |
| 005 | Snapshot saat penjualan | D5 |
| 006 | Penolakan fitur di luar cakupan | D4, D8 |
| 007 | Faktor stok resep disimpan per bahan | D10 |

## ADR-001: Checkout server-authoritative

**Konteks dan masalah.** `checkout_pos_atomic` menyimpan apa pun yang dikirim klien: total, harga item, daftar pemotongan stok, dan baris ledger (OBSERVED `20261201000002_...sql`). Fungsi itu hanya memeriksa tenant, tidak role. `deduct_stock_atomic` menerima qty negatif tanpa batas bawah (OBSERVED). Untuk bar dan restoran, ancaman yang realistis bukan peretas luar melainkan staf terautentikasi yang menurunkan harga, memanggil RPC langsung, atau memutar ulang request.

**Keputusan.** RPC baru `checkout_pos_v2` hanya menerima `recipe_id`, `qty`, metode bayar, `client_order_id`, `taken_at`, dan nama pelanggan opsional. Server menentukan harga (`recipes.selling_price`), service, pajak, total, pemotongan stok, dan baris ledger. Role dibatasi `bar`, `head_bar`, `owner` pada cabang yang sah. `checkout_pos_atomic` tetap ada sampai klien baru terbukti, lalu dicabut lewat migrasi terpisah dengan persetujuan eksplisit.

**Trade-off.** Dikorbankan: kecepatan menambah fitur sisi klien (aturan uang pindah ke SQL), dan untuk sementara dua jalur checkout hidup berdampingan (risiko PX-01 tetap terbuka sampai `REVOKE`). Syarat revisi: bila konversi satuan ternyata bisa diandalkan penuh di SQL, ADR-007 dapat disederhanakan.

**Dampak eksekusi.** Tabel `pos_orders`, `pos_order_items`, `pos_order_counters`; fungsi `checkout_pos_v2`; `src/services/posCheckoutService.js`; `api.processPosCheckout` menjadi shim. Tes: `supabase/tests/pos-v2/` (payload dimanipulasi, role salah, cabang salah, qty tidak valid) dan Vitest layanan klien. Perintah verifikasi di task T3 dan T5.

## ADR-002: Idempotensi dan nomor order dari server

**Konteks dan masalah.** `order_no` dibuat klien dari 6 digit `Date.now()` dan angka acak 0..999 (OBSERVED `api.js`). Tidak ada kunci idempotensi, sehingga retry setelah timeout bisa membuat order kedua dan memotong stok dua kali. Tabel punya `UNIQUE (tenant_id, order_no)` (OBSERVED), jadi tabrakan acak menghasilkan galat, bukan deduplikasi.

**Keputusan.** `client_order_id` (UUID) dibuat klien dan disimpan dengan indeks unik parsial `(tenant_id, client_order_id)`. Panggilan ulang mengembalikan order yang sama dengan `duplicate: true`. Pola ini mengikuti `transactions.idempotency_key` yang sudah dipakai (OBSERVED `ON CONFLICT (tenant_id,idempotency_key)`). Nomor order dibuat server dari counter `(branch_id, sales_date)` dengan format `<branches.code>-<YYMMDD>-<NNNN>`.

**Trade-off.** Dikorbankan: nomor order tidak lagi tersedia sebelum sinkron (struk offline memakai nomor sementara `OFF-xxxx`). Counter per cabang-hari menyerialkan checkout satu cabang pada satu baris counter; wajar karena pemotongan bahan populer sudah mengantre. Keunikan `(tenant_id, code)` sudah dijamin indeks `branches_tenant_code_key` (OBSERVED); cabang tanpa kode memakai delapan karakter pertama `branch_id`. Syarat revisi: bila cabang berkode kosong menjadi umum, wajibkan kode saat cabang dibuat.

**Dampak eksekusi.** Kolom `client_order_id`, tabel `pos_order_counters`, indeks unik parsial. Tes: lima panggilan paralel dengan id sama menghasilkan tepat satu order dan satu set ledger; seratus order paralel dua cabang tanpa tabrakan nomor.

## ADR-003: Antrean offline di klien

**Konteks dan masalah.** Saat ini transaksi offline ditolak dan keranjang disimpan di `localStorage` (OBSERVED). Bar dan lounge sering kehilangan sinyal; menolak penjualan di meja bukan pilihan operasional. `offlineInventoryCache.js` (localforage) sudah ada tetapi tidak dipakai modul lain (OBSERVED), sehingga infrastruktur penyimpanan ada tanpa antrean tulis.

**Keputusan.** Antrean IndexedDB lewat localforage, dikunci per tenant, cabang, dan user. Order disimpan ke antrean sebelum dikirim, dikirim berurutan dengan `client_order_id` yang sama, dengan klasifikasi galat sementara dan terminal (rancangan di blueprint bagian 7). Stok tidak diperiksa offline. Penjualan yang sudah terjadi tidak ditolak karena batas harian: replay melewati batas diterima dan ditandai `over_limit`. Umur antrean maksimum 7 hari `[ASUMSI]`.

**Trade-off.** Dikorbankan: kesederhanaan klien (modul baru, tes baru) dan jaminan "server tahu setiap order segera"; antrean hidup di perangkat sehingga data browser yang terhapus sebelum sinkron menghilangkan order. Mitigasi: indikator sinkron permanen, peringatan sebelum logout, ekspor manual. Syarat revisi: bila klien pilot melaporkan sinyal stabil, antrean bisa disederhanakan menjadi sekadar retry.

**Dampak eksekusi.** `src/services/posOfflineQueue.js`, `src/services/posCatalogCache.js`, komponen `SyncStatus`. Tes: Vitest (reload, ganti user, klasifikasi galat), e2e mode offline di dua viewport. `PERIOD_LOCKED` untuk order replay pada tanggal terkunci `UNKNOWN` (T0).

## ADR-004: Satu sumber penjualan per cabang-hari

**Konteks dan masalah.** Dua sumber (ESB dan kasir native) menulis `POS_SALE`. Teori pemakaian harian memilih ESB bila ada data bertanggal, jika tidak order internal (OBSERVED `api.js` `getDailyPosTheoreticalUsage`), sedangkan omzet menjumlah semua `POS_SALE`. Cabang-hari yang berisi keduanya akan punya omzet ganda dengan teori dari satu sumber. Selain itu basis angka berbeda: baris ESB `SUM(total)` per hari, baris native total per order termasuk pajak dan service (OBSERVED).

**Keputusan.** `branches.native_pos_since date` (NULL = native nonaktif). Tanggal `>=` itu hanya dari native, sebelumnya hanya dari ESB. Ditegakkan di `checkout_pos_v2`, `commit_esb_sales_import_v1`, dan `set_branch_native_pos_since_v1`. `POS_SALE` native bernilai subtotal (sebelum pajak dan service) dan memakai `source_module = 'pos_native'` agar sumber terlihat di laporan.

**Trade-off.** Dikorbankan: fleksibilitas mencampur kasir dan ESB pada hari yang sama (mis. dua kasir berbeda). Klien yang butuh itu belum ada datanya (`[DATA DIPERLUKAN]`). Keputusan ini sejalan dengan prinsip "POS parser lebih utama" hanya sebagian: native sekarang setara sumber, bukan pengganti, sampai pilot terbukti. Syarat revisi: bila ada klien yang memakai dua sumber di hari yang sama, rancang rekonsiliasi per menu terlebih dulu.

**Dampak eksekusi.** Kolom `branches.native_pos_since`; penggantian fungsi ESB (`CREATE OR REPLACE`, salin penuh badan fungsi lalu tambah pemeriksaan di awal); tes SQL kedua arah. Pertanyaan terbuka `UNKNOWN`: apakah `total` ESB sudah net (T0 membandingkan dengan workbook Oktober).

## ADR-005: Snapshot saat penjualan

**Konteks dan masalah.** `pos_orders` hanya menyimpan `total_amount`; `pos_order_items` hanya `recipe_id`, `qty`, `unit_price`, `subtotal` (OBSERVED). Mengubah resep atau harga mengubah arti riwayat, dan margin menu tidak dapat dihitung ulang tanpa HPP saat itu.

**Keputusan.** Order menyimpan `subtotal`, `service_amount`, `tax_amount`, `sales_date`, `status`; item menyimpan `menu_name` dan `unit_hpp`. `unit_hpp` diambil dari kolom HPP resep saat checkout (`ASSUMPTION`: `recipes.basic_cost`; T0 memastikan).

**Trade-off.** Dikorbankan: sedikit ruang baris dan satu sumber HPP yang harus benar saat penjualan. Bila HPP resep salah saat itu, snapshot mengabadikan kesalahan; mitigasi: peringatan HPP negatif yang sudah ada di Cost Control (OBSERVED rilis 19 Des) dan laporan cakupan resep.

**Dampak eksekusi.** Kolom pada `pos_orders` dan `pos_order_items`; pembacaan margin di T11. Tes: ubah harga dan resep setelah order, riwayat tidak berubah.

## ADR-006: Penolakan fitur di luar cakupan (barventis-architect)

**Konteks dan masalah.** Permintaan "POS utama" mudah melebar ke payment gateway, split bill, manajemen meja, loyalti, dan printer thermal.

**Keputusan.** Ditolak untuk branch ini: payment gateway QRIS/kartu, split bill, manajemen meja, loyalti, integrasi thermal. Alasan teknis: tidak mempercepat layanan bar, menambah tabel dan relasi dan beban rekonsiliasi serta kepatuhan pembayaran, dan tidak ada data klien yang meminta. Alternatif murah: label metode bayar manual (CASH, QRIS, DEBIT, TRANSFER) dan struk PDF yang sudah ada (OBSERVED `Resi_<order_no>.pdf`) dengan cetak browser.

**Trade-off.** Dikorbankan: klien yang butuh gateway atau thermal tidak terlayani oleh branch ini. Syarat revisi: permintaan tertulis dari klien nyata plus keputusan komersial.

**Dampak eksekusi.** Tidak ada kode. Daftar ini dirujuk di PRD bagian 3.

## ADR-007: Faktor stok resep disimpan per bahan

**Konteks dan masalah.** Pemotongan stok butuh jumlah dalam satuan stok. Konversi dari satuan resep hanya ada di JS dan memakai keluarga satuan baku, definisi `full_pack`, dan tabel `unit_conversions` (OBSERVED `quantityUnits.js`). RPC ESB sendiri menerima angka teori hasil hitung klien dan hanya memvalidasi cakupan (OBSERVED). Modal cek stok terminal membawa tabel konversi sendiri yang hanya paham gr/ml ke kg/l (OBSERVED), tanda bahwa konversi sudah mulai bercabang.

**Opsi.**
- **A. Port konversi ke SQL.** Dua sumber kebenaran, mudah menyimpang, melanggar CLAUDE.md butir 2.
- **B. Klien mengirim pemotongan, server hanya memvalidasi cakupan.** Seperti sekarang; staf tetap bisa mengirim jumlah apa pun.
- **C. Simpan hasil konversi per bahan resep (`stock_qty_per_portion`) dan gugurkan otomatis saat satuan berubah.** Konversi tetap satu sumber di JS; SQL hanya mengalikan; menu tanpa faktor valid bisa diblokir dari kasir.
- **D. Kolom turunan di SQL dari JSON konversi.** Kompleks tanpa manfaat di atas C.

**Keputusan.** Opsi C. Invalidasi lewat trigger pada `unit_conversions`, `materials(unit, full_pack)`, dan `recipe_ingredients(qty_in_use, unit, material_id)`. Backfill lewat tombol dan RPC `refresh_recipe_stock_factors_v1`. Menu tanpa faktor valid ditolak di kasir (D10).

**Trade-off.** Dikorbankan: penulis faktor adalah klien (Head Bar/Owner), jadi kepercayaan setara menyunting resep itu sendiri; faktor bisa kosong sampai backfill dijalankan sehingga menu "belum siap jual" muncul pada awalnya. Syarat revisi: bila uji paritas menemukan penyimpangan antara JS dan nilai tersimpan, tambahkan pemeriksaan ulang di klien sebelum checkout.

**Dampak eksekusi.** Kolom `stock_qty_per_portion`, `stock_unit`, `factor_resolved_at` pada `recipe_ingredients`; `src/services/recipeStockFactors.js`; `Recipes.jsx`. Tes: paritas JS versus tersimpan untuk seluruh resep fixture; ubah `unit_conversions` mengosongkan faktor.
