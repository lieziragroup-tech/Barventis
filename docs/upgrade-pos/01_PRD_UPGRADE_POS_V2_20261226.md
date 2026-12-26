# PRD: Upgrade POS v2 dan Penyelarasan Basis Penjualan (26 Des 2026)

| | |
|---|---|
| Versi dokumen | 1.0 DRAFT (26 Des 2026) |
| Basis kode | `main` pada `722d04a`; branch kerja `feat/pos-sales-upgrade` |
| Sumber kebutuhan | Permintaan Owner produk pada 26 Des 2026 dan empat keputusan cakupan (bagian 1) |
| Dokumen terkait | `02_BLUEPRINT_ARSITEKTUR_POS_V2.md`, `03_ADR_POS_V2.md`, `04_SPEC_UX_KASIR_POS_V2.md`, `05_PECAHAN_TASK_CODING_POS_V2.md`, `06_RENCANA_UJI_DAN_RILIS_POS_V2.md` |
| Status | Perencanaan saja. Tidak ada kode, migrasi, atau tulis database yang dijalankan untuk dokumen ini. Menunggu jawaban keputusan D1..D10 (bagian 10) |

Penanda bukti: `OBSERVED` (dibaca langsung dari kode, skema, atau data live pada 26 Des 2026), `ASSUMPTION`, `UNKNOWN`, `NOT RUN`. Angka yang bukan hasil pengukuran ditandai `[ASUMSI]`; bahan yang belum ada ditandai `[DATA DIPERLUKAN]`.

## 1. Latar belakang

Barventis dibangun sebagai sistem Daily Inventory dan Cost Control untuk F&B. Sumber penjualan produksi saat ini hanya satu: impor laporan ESB. Kasir bawaan (`src/pages/pos/PosTerminal.jsx`) sudah ada tetapi belum pernah dipakai data nyata.

Keputusan Owner produk (26 Des 2026):
1. Arah POS: **kasir bawaan menjadi POS utama**; ESB tetap didukung sebagai jalur impor.
2. Upgrade lain yang ikut: pemetaan menu dan resep; Cost Control dan dashboard Owner; offline dan performa lapangan.
3. Tidak ikut (ditunda): backup, restore, dan audit admin (T-1..T-6).
4. Pekerjaan berjalan di branch baru `feat/pos-sales-upgrade`, tanpa PR dan tanpa menyentuh `main`.

Kondisi data live (OBSERVED, 26 Des 2026): `pos_orders` 0 baris, `pos_order_items` 0 baris; 397 transaksi `POS_SALE` seluruhnya dari impor ESB (10 log upload); `tenants.pos_daily_limit` ada; 202 dari 214 resep (seluruh database) punya minimal satu bahan; `expected_usage_daily` 1922 baris. Konsekuensi: risiko migrasi data rendah karena belum ada order native, tetapi alur native juga belum pernah diuji dengan beban nyata (`NOT RUN` oleh sesi ini).

Pada tinjauan kode, kasir bawaan belum layak jadi POS utama. Daftar masalah di bagian 5.

## 2. Tujuan

1. Setiap penjualan kasir dihitung ulang di server sehingga harga, pajak, service, dan total tidak bisa diubah dari klien.
2. Retry, double tap, dan sinkron ulang tidak pernah membuat order atau pemotongan stok kedua.
3. Kasir tetap bisa menjual saat internet putus; order masuk antrean dan tersinkron tanpa duplikat.
4. Satu cabang pada satu hari hanya punya satu sumber penjualan (native atau ESB), sehingga omzet, teori pemakaian, dan variansi saling konsisten.
5. Pemetaan menu ke resep persisten dan cakupan resep terlihat, supaya menu yang terjual selalu punya efek ke stok.
6. Cost Control dan dashboard Owner membaca satu basis penjualan, menampilkan rincian metode bayar, dan margin dari snapshot HPP saat penjualan.

## 3. Bukan tujuan

- Payment gateway (QRIS dinamis, kartu), split bill, manajemen meja, program loyalti, integrasi printer thermal. Alasan di `03_ADR_POS_V2.md` ADR-006.
- Mengubah rumus HPP, aturan closing FULL/BROKEN, FEFO, atau aturan konversi satuan di `quantityUnits.js`.
- Backup, restore, audit admin (T-1..T-6), dan keputusan O-c (tiga selisih workbook) kecuali Owner memutuskan. Dicatat ditunda.
- Menghapus jalur impor ESB. ESB tetap jalur sah untuk cabang yang memilihnya.
- Mengubah data order atau transaksi yang sudah ada (tidak ada order native; transaksi ESB tidak disentuh).

## 4. Role terdampak

| Role | Dampak |
|---|---|
| Bar | Memakai kasir; antrean offline; melihat status sinkron; tidak bisa void |
| Head Bar | Semua yang Bar lakukan, plus void/refund (D7), buka-tutup shift, pemetaan menu, aktivasi kasir cabang bila D3 default |
| Owner | Mengaktifkan kasir native per cabang (`native_pos_since`), melihat omzet dan margin satu basis, rincian metode bayar |
| Purchasing, Central | Tidak terdampak langsung |
| Superadmin | Mengatur `pos_daily_limit` per tenant (sudah ada); batas itu mulai ditegakkan server |

Catatan: model yang berlaku 6 role (Head Bar = `role=Bar, sub_role=HEAD_BAR`). Tidak ada role Kasir di model ini (lihat PX-07 dan D3).

## 5. Masalah yang diselesaikan (kondisi sekarang)

| ID | Temuan | Bukti |
|---|---|---|
| PX-01 | RPC `checkout_pos_atomic` memercayai payload klien: `p_total_amount`, harga item, `p_deductions`, `p_transactions`. Cek hanya tenant, tanpa cek role. `deduct_stock_atomic` tidak punya batas bawah dan menerima qty negatif | OBSERVED `supabase/migrations/20261201000002_fix_checkout_pos_atomic_enum_and_branch.sql`; `20261115000000_strict_branch_isolation_v12.sql` (definisi `deduct_stock_atomic`) |
| PX-02 | Tidak ada idempotency. `order_no` dibuat klien (`ORD-` + 6 digit `Date.now()` + angka acak 0..999). Retry setelah timeout membuat order baru | OBSERVED `src/services/api.js` `processPosCheckout` (~3262). Perilaku runtime `NOT RUN` |
| PX-03 | `customer_name` di-update ke `pos_orders`, padahal tabel tidak punya kolom itu; error update tidak dicek, nama pelanggan hilang diam-diam. Riwayat dan ekspor membaca `o.customer_name` | OBSERVED skema `pos_orders` (id, tenant_id, order_no, total_amount, payment_method, created_by, created_at, updated_at, branch_id) dan `api.js` setelah RPC checkout |
| PX-04 | Batas 50 transaksi per hari ditulis mati (hardcode) di klien, memakai batas UTC `${todayWIB()}T00:00:00Z`; kolom `tenants.pos_daily_limit` yang bisa diatur Superadmin tidak dipakai. Server tidak menegakkan batas. Ekspor riwayat "hari ini" memakai `toISOString()` (tanggal UTC) | OBSERVED `api.js` (~3257), `SuperAdminPanel.jsx` (field `pos_daily_limit`), `PosTerminal.jsx` `exportHistory` |
| PX-05 | Pajak dan service dihitung di klien dari pengaturan tenant dan tidak disimpan per order. Tidak ada kolom subtotal, pajak, service, status (void/refund), shift, serta snapshot nama menu dan HPP. Baris `POS_SALE` native bernilai total termasuk pajak dan service, tanpa `source_module` | OBSERVED skema `pos_orders`, `pos_order_items`; `api.js` blok `transactionRows` |
| PX-06 | Offline: transaksi ditolak, keranjang bertahan di `localStorage` per cabang. `offlineInventoryCache.js` (localforage) tidak diimpor modul lain, jadi tidak ada antrean tulis | OBSERVED `api.js` awal `processPosCheckout`; grep impor `offlineInventoryCache` |
| PX-07 | Guard rute `/dashboard/pos-terminal` memuat nama role lama (`Kasir`, `Service`, `Supervisor`, `Barista`, `Staff`) yang tidak ada di model 6 role; RPC checkout tidak memeriksa role | OBSERVED `src/App.jsx` ~254; RPC di PX-01 |
| PX-08 | Modal cek stok di terminal punya logika konversi sendiri (hanya gr/ml ke kg/l ×1000), terpisah dari `quantityUnits.js`. Jalur `api.adjustStock` dari terminal: apakah melewati alur persetujuan penyesuaian stok | OBSERVED `PosTerminal.jsx` `handleCheckStock`; jalur persetujuan `UNKNOWN` |
| PX-09 | `PosTerminal.jsx` 915 baris dan CSS 1065 baris dalam satu komponen; folder `src/pages/pos` tidak punya tes terminal (hanya `esb-import.test.js`, `poStagingBlockers.test.js`) | OBSERVED |
| PX-10 | Basis penjualan tidak sejajar. Teori pemakaian harian memakai ESB bila ada data ESB bertanggal (`hasDatedEsb ? {} : getInternalPosTheory`), sedangkan omzet `POS_SALE` menjumlah semua baris. Cabang-hari yang berisi ESB dan order native akan punya omzet ganda tetapi teori hanya dari ESB. Juga: baris ESB per cabang-hari bernilai `SUM(total)` ESB (basis net/gross `UNKNOWN`), baris native per order bernilai total termasuk pajak dan service | OBSERVED `api.js` `getDailyPosTheoreticalUsage` (~6533), `20261214010200_commit_esb_sales_import.sql` |
| PX-11 | Konversi satuan resep ke satuan stok hanya ada di JS (`convertMaterialQuantity` memakai keluarga satuan baku, definisi `full_pack`, dan tabel `unit_conversions`). Tidak ada padanan SQL. RPC ESB pun menerima angka teori hasil hitung klien dan hanya memvalidasi cakupan dan struktur | OBSERVED `src/services/quantityUnits.js`; `commit_esb_sales_import_v1` |
| PX-12 | Keputusan pemetaan menu ESB disimpan per batch (`pos_upload_logs.mapping_decisions`); apakah terbawa ke upload berikutnya `UNKNOWN`. Impor ESB juga membuat resep kosong (`INSERT INTO recipes`, biaya 0) untuk menu baru. Sisa menu beverage belum terpetakan: BSD 58, Kasuna 22 | OBSERVED RPC ESB dan data demo; lintas batch `UNKNOWN` (diverifikasi di T0) |
| PX-13 | `deduct_stock_atomic(bigint, numeric)` (`SECURITY DEFINER`) dapat dipanggil langsung oleh role `authenticated`. Fungsi memanggil `bv2_assert_branch_access`, jadi lintas cabang ditolak untuk non-admin; tetapi di dalam cabangnya sendiri user role apa pun dapat mengubah `materials.qty_resto` dengan jumlah bertanda apa pun, tanpa baris ledger dan tanpa cek role. Qty negatif dipakai secara sah oleh tiga pemanggil di `api.js` (tambah stok hasil olahan, koreksi selisih), sehingga tidak bisa ditutup dengan menolak qty negatif | OBSERVED: `pg_get_functiondef` dan grant pada database live 26 Des 2026; `api.js` pemanggil di baris ~292, 3146, 5559, 5619, 6069, 6113, 6421, 6431. Eksploitasi `NOT RUN` (tidak diuji di produksi) |
| PX-14 | Terminal kasir tidak punya jalan masuk. Satu-satunya referensi literal ke `/dashboard/pos-terminal` di `src`, `e2e`, dan `server.ts` adalah definisi rute `src/App.jsx:254`; menu ada di `src/config/sidebarMenuConfig.js` dan tidak memuatnya. Pengguna hanya bisa masuk dengan mengetik URL. Konsisten dengan `pos_orders` 0 baris | OBSERVED grep 26 Des 2026. Penyusunan path secara dinamis `UNKNOWN` (kecil kemungkinannya) |
| PX-15 | Tombol "Setup" terminal meng-UPDATE tabel `tenants` langsung dari klien (`api.updateTenantSettings`). Kebijakan RLS `bv60_tenants_owner_update` mencocokkan `bv2_auth_role()` (yang hanya mengembalikan `users.role`, tanpa `sub_role`) dengan daftar owner, admin, `head bar`, supervisor, superadmin; `tenant_update_policy` hanya `Admin / Owner`. Akun Head Bar nyata berperan `Bar` dengan `sub_role = HEAD_BAR`, jadi tidak cocok dengan `head bar` (nilai enum itu tidak dimiliki pengguna aktif mana pun). Akibatnya tombol Setup gagal untuk Bar **dan** Head Bar (ditolak dengan "Izin ditolak atau data resto tidak ditemukan"); hanya akun Owner yang berhasil, padahal terminal dipakai Bar dan Head Bar. Ini memperkuat FR-A9 | OBSERVED `pg_policies`, definisi `bv2_auth_role()`, dan uji UPDATE pada transaksi yang dibatalkan dengan akun Head Bar dan Bar nyata (0 baris) pada 26 Des 2026. Perilaku UI `NOT RUN`. Koreksi: versi dokumen sebelumnya menulis Head Bar berhasil, hanya berdasarkan teks kebijakan |
| PX-16 | Kebijakan yang sama membuka seluruh baris `tenants` milik sendiri untuk role itu. Role `authenticated` punya hak UPDATE pada kolom `plan_type`, `pos_daily_limit`, `recipe_limit`, `status`, dan tidak ada trigger yang melindunginya. Secara teori Owner dapat menaikkan paket dan batasnya sendiri lewat panggilan REST langsung (Head Bar dan Bar nyata ditahan RLS, 0 baris). UI Owner tidak memuat kontrol ini; Superadmin menulisnya lewat tabel langsung (`SuperAdminPanel.jsx` ~297-332), jadi pelindung harus membiarkan `is_super_admin()` lolos. Ini temuan keamanan di luar POS yang ditemukan saat tinjauan | OBSERVED: `pg_policies`, `information_schema.column_privileges`, `pg_trigger` (0 trigger non-internal) pada 26 Des 2026. Eksploitasi `NOT RUN` (tidak diuji di produksi). Kolom `whatsapp_token` juga dapat dibaca role `authenticated` dan `anon` pada tingkat hak akses (baris dibatasi RLS); 0 dari 10 tenant memiliki token terisi saat ini |

## 6. Persyaratan fungsional

Paket kerja (WP): A POS Core v2, B Offline dan performa, C Shift kasir, D Resep dan pemetaan menu, E Basis penjualan, Cost Control, Owner, F Dokumentasi dan uji. Prioritas P0/P1 di bagian 9.

### WP-A POS Core v2 (P0)
| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-A1 | Klien mengirim hanya `recipe_id`, `qty`, metode bayar, nama pelanggan opsional. Server menghitung harga dari `recipes.selling_price`, service, pajak (aturan D5), dan total | Payload dengan harga atau total palsu tidak berpengaruh: order tercatat dengan harga server. Tes SQL dan unit |
| FR-A2 | `client_order_id` (uuid) dibuat klien; unik per `(tenant_id, client_order_id)`. Panggilan ulang dengan id yang sama mengembalikan order yang sama, tanpa pemotongan atau ledger kedua | 5 panggilan paralel dengan id sama: tepat 1 order, 1 set ledger |
| FR-A3 | Nomor order dibuat server: counter per cabang per hari WIB, format memuat `branches.code`, tanpa angka acak | Dua cabang dan 100 order paralel: nol tabrakan; nomor berurutan per cabang-hari |
| FR-A4 | Order menyimpan `customer_name`, `subtotal`, `service_amount`, `tax_amount`, `status`, `sales_date` (WIB), `client_order_id`; item menyimpan `menu_name`, `unit_price`, `unit_hpp` saat penjualan | Mengubah resep atau harga setelah penjualan tidak mengubah riwayat order |
| FR-A5 | Batas harian memakai `tenants.pos_daily_limit` (default database live 50; arti nilai 0 `[ASUMSI]` tanpa batas, perlu konfirmasi D6), dihitung per tenant dengan batas hari WIB, ditegakkan di server | Order ke-(limit+1) ditolak dengan pesan jelas walau klien dimanipulasi |
| FR-A6 | Hanya Bar, Head Bar, Owner pada cabang aktif miliknya (Owner: cabang terpilih) yang boleh checkout; `branches.native_pos_since` harus terisi dan `<=` tanggal penjualan | Role lain dan cabang lain ditolak 42501 |
| FR-A7 | Void/refund oleh Head Bar atau Owner (D7), alasan wajib, mengembalikan stok dan menandai ledger `is_reversed`, menulis audit; tidak bisa dua kali | Void dua kali: kedua kalinya ditolak; stok kembali tepat sekali |
| FR-A8 | Baris ledger native memakai `source_module = 'pos_native'`, `source_record_id` = id order; `POS_SALE.amount` = subtotal sebelum pajak dan service (D5) | Dashboard dapat memisahkan sumber; HPP% tidak terdorong pajak |
| FR-A9 | Pajak dan service dipindah dari modal Setup terminal ke Pengaturan Owner dan ditulis lewat RPC `set_pos_settings_v1` (Owner saja `[ASUMSI]`, nilai 0..100, tercatat di `audit_logs`) | Bar dan Head Bar tidak bisa mengubah tarif; terminal tidak memuat modal Setup; perubahan tarif tidak mengubah order lama (snapshot) |

### WP-B Offline dan performa (P0)
| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-B1 | Order saat offline masuk antrean IndexedDB (localforage) dengan `client_order_id`, dikirim berurutan saat online | Putus jaringan, 5 order, sambung: 5 order tersinkron, 0 duplikat, urutan terjaga |
| FR-B2 | Indikator status sinkron selalu terlihat: online, menunggu N order, gagal (dengan tindakan) | Terlihat di mobile 412 px dan desktop; terbaca pembaca layar |
| FR-B3 | Antrean tahan reload, tab ditutup, dan logout; order milik user lain tidak dikirim lewat sesi berbeda | Tes reload dan ganti akun |
| FR-B4 | Katalog menu, tarif pajak/service, dan status "siap jual" di-cache agar kasir bisa memulai saat offline | Muat terminal dalam mode pesawat setelah sekali dibuka online |
| FR-B5 | Pecah `PosTerminal.jsx` menjadi komponen berfokus tunggal; ganti logika konversi modal cek stok dengan faktor resep (FR-D1) | Tidak ada berkas terminal melebihi 300 baris `[ASUMSI]`; modal cek stok tidak punya tabel satuan sendiri |
| FR-B6 | Ekspor riwayat dan filter "hari ini" memakai hari WIB | Order pukul 00:30 WIB masuk "hari ini" |
| FR-B7 | Anggaran performa: waktu dari ketuk Bayar sampai konfirmasi online, dan waktu muat katalog | Angka dasar diukur dulu (`[DATA DIPERLUKAN]`); target ditetapkan setelah baseline T0, bukan sekarang |
| FR-B8 | Terminal punya pintu masuk: item menu "Kasir" di `src/config/sidebarMenuConfig.js` untuk Bar, Head Bar, Owner pada cabang yang `native_pos_since` terisi; Owner mengaktifkan cabang lewat `set_branch_native_pos_since_v1`. Cabang belum aktif: item tersembunyi untuk Bar dan Head Bar, Owner melihat tombol "Aktifkan kasir" | e2e: item muncul untuk tiga role dan tidak untuk Purchasing dan Central; mengetik URL pada cabang belum aktif menampilkan pesan `NOT_ENABLED`, bukan terminal kosong |

### WP-C Shift kasir (P1)
| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-C1 | Buka shift dengan kas awal; satu shift terbuka per cabang per kasir | Checkout tanpa shift terbuka ditolak bila tenant mengaktifkan wajib-shift `[ASUMSI]` |
| FR-C2 | Tutup shift: kas ekspektasi dihitung per metode bayar dari order shift (dikurangi void), kas dihitung manual, selisih disimpan | Selisih = hitung − ekspektasi; terlihat di ringkasan |
| FR-C3 | Selisih di atas ambang menulis audit dan tampil ke Owner | Ambang `[DATA DIPERLUKAN]` (D-keputusan di T8) |

### WP-D Resep dan pemetaan menu (P0)
| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-D1 | `recipe_ingredients` menyimpan `stock_qty_per_portion` hasil konversi JS yang sudah ada, plus jejak satuan saat dihitung; berubah atau hilang bila satuan, `full_pack`, atau `unit_conversions` bahan berubah | Mengubah `unit_conversions` membuat faktor kadaluarsa, menu ditandai "perlu hitung ulang" |
| FR-D2 | Katalog kasir hanya menjual menu "siap jual" (semua bahan punya faktor valid); menu tanpa bahan diblokir (D10) dengan pesan ke Head Bar | Menu tanpa faktor tidak bisa masuk keranjang; alasan tampil |
| FR-D3 | Pemetaan menu persisten (`pos_menu_aliases`) dipakai ESB dan kasir; keputusan lintas batch terbawa | Upload ESB kedua dengan menu yang sudah dipetakan tidak meminta keputusan ulang |
| FR-D4 | Laporan cakupan: menu terjual tanpa resep atau tanpa faktor, per cabang, dengan tombol langsung ke pemetaan | Daftar menu beverage belum terpetakan (BSD 58, Kasuna 22 pada data demo) tampil dan bisa diselesaikan massal |
| FR-D5 | Tombol Owner/Head Bar "Hitung ulang faktor resep" mengisi backfill semua resep aktif | Setelah backfill, jumlah resep tanpa faktor hanya yang memang tidak valid, dengan alasan per bahan |

### WP-E Basis penjualan, Cost Control, Owner (P1)
| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-E1 | Aturan satu sumber per cabang-hari: `branches.native_pos_since` (NULL = native nonaktif). Impor ESB untuk tanggal `>= native_since` ditolak; checkout native sebelum tanggal itu ditolak | Dua arah ditolak dengan pesan yang menyebut tanggal dan cabang |
| FR-E2 | Teori pemakaian harian dan omzet memakai sumber yang sama untuk satu cabang-hari | Tidak ada cabang-hari dengan omzet dari satu sumber dan teori dari sumber lain |
| FR-E3 | Dashboard Owner membuka periode terakhir yang punya data (bukan bulan berjalan kosong); pilihan periode tetap bisa diubah | Demo (data ESB Agu-Okt) tidak menampilkan Desember kosong sebagai default |
| FR-E4 | Rincian omzet per metode bayar dan per sumber (native/ESB) | Jumlah rincian = omzet total |
| FR-E5 | Margin per menu dan HPP% memakai `unit_hpp` snapshot untuk order native | Mengubah resep tidak menggeser margin periode lalu |
| FR-E6 | Tiga selisih workbook Oktober (Rp502.000, Rp937.424, Rp106.000) tetap ditandai "butuh keputusan owner" sampai D9 dijawab | Tidak ada angka diubah diam-diam |

### WP-F Dokumentasi dan uji (P1)
| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-F1 | `GuidebookModal.jsx` dan `Onboarding.jsx` memuat alur kasir bawaan, offline, shift | Teks panduan sesuai fitur yang rilis |
| FR-F2 | Kasus Codex `CX-POS-*` ditambahkan ke panduan uji | Memuat kasus idempotency, offline, void, aturan satu sumber, WIB |

### WP-H Hardening database (P0, tidak bergantung pada POS)
Temuan PX-13 dan PX-16 berlaku pada sistem yang sedang berjalan, bukan hanya pada kasir v2, sehingga dibuat paket tersendiri yang boleh dirilis lebih dulu (T13).

| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-H1 | Trigger `BEFORE UPDATE` pada `tenants` menolak (42501) perubahan `plan_type`, `pos_daily_limit`, `recipe_limit`, `status` kecuali oleh `is_super_admin()` atau `service_role`. Kolom lain (`company_name`, `overhead_pct`, `pos_tax_rate`, `pos_service_charge`, `locked_until_*`, `is_pos_enabled`, `whatsapp_*`) tetap bisa ditulis sesuai kebijakan RLS yang ada | Owner yang mengubah `plan_type` lewat REST langsung ditolak (Head Bar dan Bar nyata sudah ditahan RLS); Superadmin tetap bisa lewat panel; `updateTenantSettings` normal tetap berhasil; baris tak berubah bila nilai kolom terlindung sama |
| FR-H2 | Daftar pemanggil `deduct_stock_atomic` dan rancangan pemisahan tambah-stok dan kurang-stok bertipe (RPC terpisah, dengan baris ledger) disusun; belum mengubah perilaku | T0 butir 7 terjawab; keputusan pemisahan ditulis di ADR sebelum ada perubahan kode. Tidak ada penolakan qty negatif sebelum pemanggil sah dipindah |
| FR-H3 (ditunda) | Pembacaan `whatsapp_token` oleh role tenant ditutup tanpa merusak aplikasi. Mencabut hak `SELECT` kolom itu **tidak dilakukan**: `api.js` memakai `select('*')` pada `tenants` (`getTenantSettings`, `updateTenantSettings`, `SuperAdminPanel`), sehingga pencabutan akan membuat pemuatan pengaturan gagal. Opsi yang tidak merusak: pindahkan token ke tabel khusus tanpa hak baca role tenant, atau simpan terenkripsi di sisi server | Dikerjakan bila ada tenant yang mengisi token (saat ini 0 dari 10). Tanpa uji perilaku sampai desain dipilih |

## 7. Persyaratan non-fungsional

- **Atomik:** seluruh perubahan stok dan ledger satu transaksi di RPC `SECURITY DEFINER` dengan `SET search_path`, `REVOKE ... FROM PUBLIC, anon`, `GRANT ... TO authenticated` (prinsip barventis-architect nomor 5).
- **Aditif dan maju:** migrasi hanya menambah kolom/tabel/fungsi (`IF NOT EXISTS`, `CREATE OR REPLACE`); `checkout_pos_atomic` tetap sampai klien baru terbukti, baru di-`REVOKE`.
- **Satuan:** tidak ada logika konversi baru; faktor stok selalu hasil `convertQtyToStockUnit` yang sudah ada (CLAUDE.md butir 2).
- **Preservasi state:** keranjang dan antrean tidak hilang saat filter, pagination, atau reload (CLAUDE.md butir 3).
- **Keamanan:** tenant dan cabang diisolasi RLS dan cek di RPC; antrean offline tidak menyimpan token atau kata sandi.
- **Zona waktu:** semua batas hari memakai WIB (`todayWIB`, `getJakartaDayBounds`).
- **Verifikasi:** setiap perubahan fungsional lolos `npm test`; e2e Playwright dijalankan terpisah karena `npm test` tidak memuatnya.
- **Data bersama:** produksi dan Preview berbagi database `nooqzgaagmiaykxjqoaj`; uji tulis hanya pada tenant fixture sekali pakai.

## 8. Metrik keberhasilan

Metrik berikut bisa diuji tanpa data klien. Target numerik performa ditetapkan setelah baseline.

| Metrik | Cara ukur | Target |
|---|---|---|
| Order dengan total berbeda dari harga server | Tes SQL dengan payload dimanipulasi | 0 |
| Order atau ledger ganda pada retry | Tes paralel `client_order_id` sama | 0 |
| Order antre yang tersinkron setelah online | e2e mode offline | 100%, 0 duplikat |
| Cabang-hari dengan dua sumber penjualan | Query audit pada data uji | 0 |
| Menu terjual tanpa faktor stok | Laporan cakupan (FR-D4) | Turun ke 0 untuk menu aktif, atau terdaftar dengan alasan |
| Waktu bayar ke konfirmasi, waktu muat katalog | Pengukuran di perangkat uji | `[DATA DIPERLUKAN]` baseline dulu |
| Adopsi kasir bawaan per cabang | Jumlah order native per cabang pilot | `[DATA DIPERLUKAN]` tidak ada klien nyata saat ini |

## 9. MVP cut (peran Akari)

**ICP dan masalah.** Pembeli: operator F&B (restoran, bar, lounge, kafe) dengan satu atau lebih outlet yang butuh kontrol selisih stok fisik versus penjualan (CLAUDE.md bagian 1). Bukti yang ada hanya demo Umatis Resto & Venue BSD; jumlah dan profil klien nyata `[DATA DIPERLUKAN]`. Masalah yang paling menyakitkan menurut data: penjualan dan stok tidak nyambung (menu terjual tanpa resep, selisih workbook yang tidak terjelaskan).

**Kritik terhadap arah.** Mengganti ESB dengan kasir bawaan adalah penjualan yang berat bila klien sudah memakai ESB. Yang mendorong nilai Barventis adalah kecocokan penjualan dengan stok, bukan fitur kasir. Karena itu urutan yang disarankan: kasir native dipilot di **satu cabang**, cabang lain tetap ESB (aturan satu sumber per cabang-hari memungkinkan ini). Keputusan arah tetap milik Owner produk dan dicatat sebagai keputusan, bukan sebagai terbukti.

**Potongan:**
- **P0:** WP-A, WP-B, WP-D, dan WP-H (FR-H1; FR-H3 ditunda). Tanpa tiga yang pertama kasir bawaan tidak aman dijadikan POS utama; WP-H berlaku pada sistem yang sudah berjalan dan boleh dirilis lebih dulu.
- **P1:** WP-C (shift) dan WP-E, WP-F. Shift tidak mendorong akuisisi atau retensi nilai kontrol biaya; ia hanya menaikkan kredibilitas sebagai pengganti kasir. Masuk setelah P0 terbukti di pilot.
- **Ditunda:** backup/restore/audit admin, gateway pembayaran, hardware, loyalti, split bill, meja.
- **Dibuang dulu:** desain ulang visual menyeluruh di luar kasir; fitur yang tidak punya acceptance criteria di bagian 6.

**Monetisasi.** Batas 50 transaksi per hari untuk paket "Langkah Awal" (OBSERVED di kode dan konfigurasi tenant) tidak cocok untuk POS utama sebuah venue ramai; apakah batas itu dipertahankan, dinaikkan, atau diganti adalah keputusan komersial D6. Tidak ada angka harga atau proyeksi di dokumen ini.

## 10. Keputusan terbuka Owner produk

Setiap keputusan punya default yang dipakai dokumen ini bila tidak dijawab. Jawab "pakai default" untuk semuanya bila setuju.

| ID | Pertanyaan | Default yang dipakai | Bila diubah |
|---|---|---|---|
| D1 | Aturan satu sumber per cabang-hari lewat `branches.native_pos_since` | Ya; impor ESB `>=` tanggal itu diblokir, native sebelum tanggal itu diblokir | Mode campuran per hari butuh rekonsiliasi dua sumber; FR-E1/E2 dan ADR-004 ditulis ulang |
| D2 | Stok minus saat penjualan | `WARN`: penjualan jalan, peringatan tercatat (per tenant bisa `BLOCK`) | `BLOCK` membuat antrean offline bisa menolak order yang sudah terjadi |
| D3 | Role kasir | Pakai role Bar/Head Bar/Owner; tanpa role baru | Role baru menambah migrasi `users`, guard, dan e2e |
| D4 | Pembayaran | Label manual (CASH, QRIS, DEBIT, TRANSFER); tanpa gateway | Gateway menambah rekonsiliasi dan kepatuhan; di luar cakupan |
| D5 | Pajak dan service | Harga menu belum termasuk pajak; service dihitung dari subtotal, pajak dari subtotal + service (sama dengan kode sekarang); dibulatkan ke rupiah terdekat; `POS_SALE` = subtotal | Harga termasuk pajak mengubah rumus dan laporan |
| D6 | Batas harian paket Langkah Awal | Pakai `tenants.pos_daily_limit` (kolom ada, default live 50), ditegakkan server, hari WIB; nilai 0 = tanpa batas | Batas baru atau dihapus = keputusan komersial |
| D7 | Wewenang void/refund | Head Bar dan Owner, alasan wajib, audit, tanpa batas waktu `[ASUMSI]` | Batas waktu atau Owner-only mengubah FR-A7 |
| D8 | Struk | PDF `Resi_<order_no>.pdf` yang sudah ada + cetak browser; tanpa thermal | Thermal = hardware, di luar cakupan |
| D9 | Tiga selisih workbook Oktober (O-c) | Tetap ditandai butuh keputusan; tidak diubah | Keputusan koreksi butuh dokumen terpisah |
| D10 | Menu tanpa bahan atau faktor belum valid di kasir | Diblokir dengan pesan ke Head Bar | Boleh jual tanpa efek stok melemahkan inti produk |

## 11. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Database dibagi produksi dan Preview | Uji tulis di Preview mengotori data klien | Tenant fixture sekali pakai; migrasi aditif; tidak ada uji tulis di tenant demo |
| Faktor stok kadaluarsa (FR-D1) | Pemotongan stok salah | Invalidasi lewat trigger pada `unit_conversions`/`materials`; kasir menolak menu tidak valid; uji paritas JS dan hasil tersimpan |
| Antrean offline menahan order lama | Stok dan omzet terlambat | Batas umur antrean, indikator, ekspor manual, tes reload |
| Tabrakan sumber ESB dan native | Omzet ganda | FR-E1 menolak dua arah; audit query di rencana uji |
| Kasir bawaan menggeser prinsip "POS parser lebih utama dari input manual" | Bertentangan dengan arsitektur | ADR-001 dan ADR-004: native menghasilkan model penjualan yang sama dengan ESB, plus pilot satu cabang |
| `plpgsql` tidak bisa diuji di pg-mem | Tes RPC lemah | T0 memastikan; cadangan: skema SQL minimal di PostgreSQL lokal seperti `supabase/tests/retest-p0-ibt/` (sudah ada, dipakai pada rilis 19 Des) |
| Estimasi waktu | Rencana melenceng | Tidak ada estimasi; `[DATA DIPERLUKAN]` kecepatan tim |
| Perubahan Preview langsung memengaruhi presentasi klien | Reputasi | Branch tidak digabung ke `main` tanpa persetujuan eksplisit setiap kali |
| Pelindung kolom `tenants` (FR-H1) salah memblokir alur sah | Owner atau Superadmin gagal menyimpan pengaturan | Uji SQL untuk tiga peran; Superadmin lolos lewat `is_super_admin()`; rollback = hapus trigger (aditif); diterapkan ke database hosted hanya atas persetujuan |
| Menutup `deduct_stock_atomic` terlalu cepat | Pemanggil sah (Daily Inventory, olah bahan, transfer) berhenti | FR-H2 hanya rancangan; tidak menolak qty negatif sebelum pemanggil dipindah |

## 12. Rencana rilis

| Fase | Isi | Gerbang keluar |
|---|---|---|
| 0 | T0 spike dan jawaban D1..D10 | Bagian UNKNOWN di dokumen ini terjawab atau tetap tertulis |
| 0b | T13 (FR-H1) boleh dirilis sebelum fase lain karena tidak bergantung pada POS | Uji SQL tiga peran lulus; advisor tanpa temuan baru; persetujuan Owner untuk migrasi hosted |
| 1 | T1, T2, T3, T4 (database aditif, tidak terlihat pengguna) | Tes SQL lulus di PostgreSQL lokal; advisor Supabase tanpa temuan baru |
| 2 | T5, T6 (klien dan antrean) di balik cabang `native_pos_since` NULL | `npm test` lulus; e2e offline lulus |
| 3 | T7, T8, T9 (UI, shift, pemetaan) | e2e 2 viewport; audit aksesibilitas |
| 4 | T10, T11 (aturan sumber, Owner/Cost Control) | Query audit nol cabang-hari ganda |
| 5 | Pilot satu cabang pada tenant fixture, lalu putaran Codex, lalu keputusan Owner untuk merge | GO/NO-GO di `06_RENCANA_UJI_DAN_RILIS_POS_V2.md` |

## 13. Keterlacakan

| Persyaratan | Masalah | Blueprint | Task | Uji |
|---|---|---|---|---|
| FR-A1..A8 | PX-01..05, PX-07 | §3, §4, §6, §11 | T1, T3, T4, T5 | CX-POS-01..07 |
| FR-A9 | PX-15 | §4, §11 | T3, T7 | CX-POS-21 |
| FR-B8 | PX-14 | §2, §4 | T7, T10 | CX-POS-22 |
| FR-H1 | PX-16 | §4, §11 | T13 | CX-POS-23 |
| FR-H3 | PX-16 (sebagian) | §4 | ditunda | (tidak ada) |
| FR-H2 | PX-13 | §11 | T0, T13 | (rancangan, tanpa uji perilaku) |
| FR-B1..B4, B7 | PX-06 | §7, §12 | T6 | CX-POS-08..10 |
| FR-B5, B6 | PX-08, PX-09, PX-04 | §2 | T7 | CX-POS-11, 12 |
| FR-C1..C3 | (kebutuhan baru) | §3, §4 | T8 | CX-POS-13 |
| FR-D1..D5 | PX-11, PX-12 | §5 | T2, T9 | CX-POS-14..16 |
| FR-E1, E2 | PX-10 | §8 | T10 | CX-POS-17, 18 |
| FR-E3..E6 | PX-10 | §9 | T11 | CX-POS-19, 20 |
| FR-F1, F2 | - | §2 | T12 | (panduan) |

## 14. Status

Seluruh persyaratan: belum dikerjakan. Dokumen ini adalah paket perencanaan; hasil eksekusi dicatat di bagian ini pada rilis berikutnya.
