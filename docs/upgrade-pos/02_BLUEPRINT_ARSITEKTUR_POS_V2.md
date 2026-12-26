# Blueprint Arsitektur: POS v2 dan Penyelarasan Basis Penjualan

> Untuk pelaksana: kerjakan per task di `05_PECAHAN_TASK_CODING_POS_V2.md`, urut. Dokumen ini adalah rancangan; semua nama tabel, kolom, dan fungsi di bawah adalah **usulan** yang belum ada di database (kecuali yang ditandai `OBSERVED`). Nama final ditetapkan di task terkait.

**Tujuan:** menjadikan kasir bawaan aman dan tahan offline sebagai POS utama, dengan satu basis penjualan yang konsisten ke Daily Inventory, Cost Control, dan dashboard Owner.

**Arsitektur:** tetap modular monolith. Semua perubahan stok dan ledger lewat satu RPC atomik `SECURITY DEFINER` per aksi (checkout, void, shift). Klien tidak lagi menghitung uang atau pemotongan stok. Konversi satuan tetap satu sumber di JS (`quantityUnits.js`), hasilnya disimpan sebagai faktor per porsi supaya SQL cukup berhitung perkalian.

**Teknologi:** React 19 + Vite, Supabase (PostgreSQL, RPC `SECURITY DEFINER`), localforage (sudah dependensi), Vitest, Playwright, SQL uji di PostgreSQL lokal seperti `supabase/tests/retest-p0-ibt/` (OBSERVED ada: `00_harness.sql`, `01_seed.sql`, `02_scenario.sql`, `run.sh`).

**Spek:** `01_PRD_UPGRADE_POS_V2_20261226.md`.

## Ringkasan arsitektur (format barventis-architect)

**[OBJEKTIF BISNIS]** Menutup jarak antara penjualan dan stok: omzet, teori pemakaian, dan variansi dibaca dari satu sumber per cabang-hari. Menyentuh langsung metrik HPP/Beverage Cost dan kepercayaan pada angka Owner.

**[KRITIK ARSITEKTUR]**
- Menjadikan kasir bawaan POS utama bertentangan dengan prinsip "POS parser lebih utama dari input manual". Mitigasi: native menulis model penjualan yang sama dengan ESB (`POS_SALE` dan `POS_DEDUCTION` di `transactions` dengan `source_module` berbeda) dan aturan satu sumber per cabang-hari.
- Beban teknis nyata ada di tiga tempat: faktor stok resep (konversi hanya di JS), antrean offline (konsistensi saat sinkron), dan penyelarasan omzet native versus ESB (basis net/gross ESB `UNKNOWN`).
- Tabel baru: `pos_order_counters`, `pos_shifts`, `pos_menu_aliases`. Kolom baru ke tabel yang ada. Tidak ada tabel event atau antrean di server (YAGNI).

**[KEPUTUSAN & ALASAN]** Terima dengan modifikasi: server-authoritative untuk uang dan identitas order; faktor stok disimpan per bahan resep; antrean di klien; satu kolom `branches.native_pos_since` untuk aturan sumber. Detail dan trade-off di `03_ADR_POS_V2.md`.

**[TINDAKAN TEKNIS]** Bagian 3 sampai 10.

## 1. Batasan global dan fokus review

### Batasan global
- Jangan menyalin kata sandi akun demo, token, kunci, signed URL, atau data pelanggan ke dokumen atau kode.
- Migrasi hanya maju dan idempoten (`IF NOT EXISTS`, `CREATE OR REPLACE`). Tidak ada `DROP` dan tidak ada `DELETE` data. Satu-satunya pencabutan (`REVOKE` fungsi lama) adalah migrasi terpisah setelah pilot terbukti dan butuh persetujuan eksplisit.
- Fungsi baru: `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ... FROM PUBLIC, anon`, `GRANT ... TO authenticated`.
- Satuan, HPP, konversi lewat `costUtils.js`, `quantityUnits.js`, `dailyInventoryMath.js` (CLAUDE.md butir 2). Dilarang menulis konversi baru di SQL atau komponen.
- Setiap perubahan fungsional lolos `npm test`; e2e dijalankan terpisah (`npm test` tidak memuatnya).
- Produksi dan Preview berbagi database `nooqzgaagmiaykxjqoaj`. Setiap migrasi ke database hosted butuh persetujuan eksplisit user; uji tulis hanya pada tenant fixture sekali pakai.
- Push ke `main` butuh persetujuan eksplisit setiap kali; branch `feat/pos-sales-upgrade` tidak digabung tanpa itu.
- Bahasa Indonesia lugas, istilah teknis Inggris utuh, tanpa em-dash.

### Fokus review (kondisi yang paling mungkin menggigit)
1. **Retry dan double tap.** Dua panggilan dengan `client_order_id` sama harus menghasilkan satu order. Dikunci tes paralel.
2. **Order offline yang disinkron lintas hari atau periode terkunci.** `taken_at` dari perangkat menentukan `sales_date`; batas toleransi dan perilaku trigger kunci periode terhadap tanggal lampau `UNKNOWN` (T0).
3. **Faktor stok kadaluarsa.** Mengubah satuan, `full_pack`, atau `unit_conversions` setelah faktor tersimpan tidak boleh menghasilkan pemotongan salah; faktor harus gugur dan menu menolak dijual.
4. **Void setelah periode ditutup atau setelah closing.** Mengembalikan stok setelah closing harian bisa menggeser saldo; aturan dan pesan harus eksplisit.
5. **Cabang-hari ganda sumber.** Aturan `native_pos_since` ditegakkan di tiga titik (checkout, impor ESB, pengaturan tanggal) dan diaudit.
6. **Stok minus dan urutan kunci.** Kunci baris `materials` selalu menurut `id` menaik untuk menghindari deadlock antar order paralel.

## 2. Peta berkas

| Berkas | Tanggung jawab | Aksi |
|---|---|---|
| `supabase/migrations/<ts>_pos_v2_orders_schema.sql` | Kolom order/item, `pos_order_counters`, `branches.native_pos_since`, kolom `tenants` kebijakan stok minus dan wajib-shift, indeks | Baru (T1) |
| `supabase/migrations/<ts>_pos_v2_recipe_stock_factors.sql` | Kolom faktor di `recipe_ingredients`, trigger invalidasi, RPC `refresh_recipe_stock_factors_v1` | Baru (T2) |
| `supabase/migrations/<ts>_pos_v2_checkout_void_catalog.sql` | `checkout_pos_v2`, `void_pos_order_v1`, `list_pos_catalog_v1` | Baru (T3, T4) |
| `supabase/migrations/<ts>_pos_v2_shifts.sql` | `pos_shifts`, RPC buka/tutup shift | Baru (T8) |
| `supabase/migrations/<ts>_pos_v2_menu_aliases.sql` | `pos_menu_aliases` dan RPC simpan/baca keputusan | Baru (T9) |
| `supabase/migrations/<ts>_pos_v2_sales_source_rule.sql` | `set_branch_native_pos_since_v1`; guard di `commit_esb_sales_import_v1` | Baru (T10) |
| `src/services/posCheckoutService.js` | Panggilan `checkout_pos_v2`, pemetaan kode error, kontrak hasil | Baru (T5) |
| `src/services/posOfflineQueue.js` | Antrean IndexedDB, pengirim berurutan, status sinkron | Baru (T6) |
| `src/services/posCatalogCache.js` | Cache katalog, tarif, kebijakan untuk mode offline | Baru (T6) |
| `src/services/recipeStockFactors.js` | Hitung faktor per bahan memakai `convertQtyToStockUnit` | Baru (T2) |
| `src/pages/pos/PosTerminal.jsx` | Menjadi container tipis | Ubah (T7) |
| `src/pages/pos/components/` (`MenuGrid`, `CartPanel`, `CheckoutSheet`, `OrderHistory`, `SyncStatus`, `ShiftBar`, `StockCheckSheet`) | Komponen berfokus tunggal | Baru (T7, T8) |
| `src/pages/pos/PosTerminal.css` | Token tiga lapis dan gaya komponen | Ubah (T7) |
| `src/services/api.js` | `processPosCheckout` menjadi shim ke layanan baru; `getPOSOrders` memakai `status` dan paging; `getInternalPosTheory` hanya `COMPLETED`; simpan resep menyertakan faktor | Ubah (T5, T2, T11) |
| `src/pages/shared/Recipes.jsx` | Lencana "siap jual", tombol "Hitung ulang faktor" | Ubah (T2) |
| `src/pages/shared/PosUpload.jsx`, `src/services/modules/esbImport.js` | Keputusan pemetaan persisten, pesan guard sumber | Ubah (T9, T10) |
| `src/pages/shared/CostControl.jsx`, `src/pages/shared/Dashboard.jsx` | Default periode, rincian metode bayar dan sumber, margin snapshot | Ubah (T11) |
| `src/App.jsx` | Guard rute kasir mengikuti model 6 role | Ubah (T7) |
| `src/components/GuidebookModal.jsx`, `src/components/Onboarding.jsx` | Panduan kasir | Ubah (T12) |
| `supabase/tests/pos-v2/` | Skema minimal dan asersi SQL | Baru (T3, T4, T10) |
| `src/**/__tests__/` dan `e2e/pos-v2.spec.ts` | Tes unit, komponen, e2e | Baru (per task) |

Catatan: satu-satunya referensi literal ke `/dashboard/pos-terminal` di `src`, `e2e`, dan `server.ts` adalah rute `src/App.jsx:254`; menu `src/config/sidebarMenuConfig.js` tidak memuatnya (OBSERVED grep 26 Des 2026, PX-14). T7 menambahkan item menu "Kasir" (FR-B8).

## 3. Model data (aditif)

### 3.1 `pos_orders` (tabel ada; OBSERVED kolom: id, tenant_id, order_no, total_amount, payment_method, created_by, created_at, updated_at, branch_id; `UNIQUE (tenant_id, order_no)`)

| Kolom baru | Tipe | Catatan |
|---|---|---|
| `client_order_id` | uuid null | Unik parsial `(tenant_id, client_order_id) WHERE client_order_id IS NOT NULL` agar baris lama tetap sah |
| `taken_at` | timestamptz null | Waktu order di perangkat; `created_at` tetap waktu server |
| `sales_date` | date null | Hari WIB dari `taken_at`; dasar laporan dan batas harian |
| `customer_name` | text null | Menggantikan update ke kolom yang tidak ada (PX-03) |
| `subtotal`, `service_amount`, `tax_amount` | numeric null | Dibulatkan ke rupiah; `total_amount` tetap total akhir |
| `status` | text not null default `'COMPLETED'`, CHECK `COMPLETED`/`VOIDED` | |
| `voided_at`, `voided_by`, `void_reason` | timestamptz, uuid, text null | |
| `stock_warnings` | jsonb null | Peringatan stok minus saat penjualan |
| `over_limit` | boolean not null default false | Replay yang melewati batas harian (ADR-003) |
| `shift_id` | uuid null | FK ke `pos_shifts` (T8) |

Indeks tambahan: `(tenant_id, sales_date)`, `(branch_id, sales_date)`.

### 3.2 `pos_order_items` (OBSERVED kolom: id, order_id, recipe_id, qty, unit_price, subtotal, created_at, branch_id)
Tambah `menu_name text`, `unit_hpp numeric`. `recipe_id` memiliki FK `ON DELETE CASCADE` ke `recipes` (OBSERVED); resep dihapus lunak (`deleted_at`) sehingga riwayat aman, dan snapshot tetap mempertahankan nama dan HPP.

### 3.3 `pos_order_counters` (baru)
`(branch_id uuid, sales_date date, last_no int, PRIMARY KEY (branch_id, sales_date))`, FK cascade ke `branches`. RLS aktif tanpa policy; semua akses lewat RPC. Nomor order: `<branches.code>-<YYMMDD>-<NNNN>` (OBSERVED `branches.code` ada, indeks unik parsial `branches_tenant_code_key` pada `(tenant_id, code) WHERE code IS NOT NULL`, dan 0 cabang berkode kosong pada 26 Des 2026). Karena indeks parsial mengizinkan kode kosong, cabang tanpa kode memakai delapan karakter pertama `branch_id` sebagai pengganti.

### 3.4 `branches.native_pos_since date null` dan kolom `tenants`
`branches.native_pos_since` (NULL = native nonaktif). `tenants.pos_negative_stock_policy text not null default 'WARN'` (`WARN`/`BLOCK`), `tenants.pos_require_shift boolean not null default false`. Batas harian memakai kolom yang sudah ada `tenants.pos_daily_limit` (OBSERVED; default di database live 50, berkas migrasi v13 menulis 0).

### 3.5 `recipe_ingredients` (OBSERVED kolom: id, recipe_id, material_id, qty_in_use, unit, unit_price, amount, ..., tenant_id, branch_id)
Tambah `stock_qty_per_portion numeric null`, `stock_unit text null`, `factor_resolved_at timestamptz null`. Detail bagian 5.

### 3.6 `pos_shifts` (baru, T8)
`id uuid pk, tenant_id, branch_id, opened_by, opened_at, opening_cash numeric, status ('OPEN'/'CLOSED'), closed_by, closed_at, expected jsonb, counted jsonb, variance jsonb, note text`. Indeks unik parsial `(branch_id, opened_by) WHERE status = 'OPEN'`.

### 3.7 `pos_menu_aliases` (baru, T9)
`id bigint identity, tenant_id, branch_id, source_system text default 'ESB', alias_key text, decision jsonb, decided_by, decided_at, UNIQUE (tenant_id, branch_id, source_system, alias_key)`. `alias_key` adalah `esbMenuKey` yang sudah ada (OBSERVED `src/services/modules/esbImport.js`); `decision` berbentuk sama dengan yang diterima `commit_esb_sales_import_v1` (`p_decisions`, OBSERVED bentuk `type`, `target.kind`, `target.id`). Jenis `type` selain `map` `UNKNOWN`, dibaca di T0.

### 3.8 `transactions` (OBSERVED kolom termasuk `source_module`, `source_record_id`, `idempotency_key`, `unit_cost_snapshot`, `is_reversed`)
Tidak ada kolom baru. Pola yang dipakai ulang: kunci idempotensi `UNIQUE (tenant_id, idempotency_key)` (OBSERVED lewat `ON CONFLICT (tenant_id,idempotency_key)` di migrasi v5) dan penanda `is_reversed` (OBSERVED dipakai Owner dashboard `is_reversed IS NOT TRUE`).

Ledger native:
| Baris | `type` | `material_id` | `qty` | `amount` | `source_module` | `source_record_id` | `idempotency_key` |
|---|---|---|---|---|---|---|---|
| Omzet | `POS_SALE` | null | jumlah porsi | subtotal (D5) | `pos_native` | id order | `pos-sale:<client_order_id>` |
| Pemakaian | `POS_DEDUCTION` | bahan | `-need` | `-(need × unit_cost_snapshot)` | `pos_native` | id order | `pos-ded:<client_order_id>:<material_id>` |

Basis `unit_cost_snapshot`: WAC lokasi RESTO bila ada, jika tidak harga terakhir bahan. `ASSUMPTION`; T0 memastikan sumber dan konsistensi dengan baris ESB.

## 4. Kontrak RPC

Semua mengembalikan `jsonb` terstruktur; galat memakai `RAISE EXCEPTION` dengan awalan kode di pesan (`POS_LIMIT:`, `MENU_NOT_READY:`, `STOCK_BLOCKED:`, `NOT_ENABLED:`, `FORBIDDEN:`, `INVALID:`, `PERIOD_LOCKED:`) agar klien dan antrean bisa membedakan galat sementara dan terminal.

### 4.1 `checkout_pos_v2(p_branch_id uuid, p_client_order_id uuid, p_taken_at timestamptz, p_payment_method text, p_customer_name text, p_items jsonb) returns jsonb`
`p_items` = `[{"recipe_id": bigint, "qty": int}]`. Klien tidak mengirim harga, total, pajak, deduction, atau baris ledger.

Langkah dalam satu transaksi:
1. **Identitas.** `auth.uid()`, `bv2_auth_tenant_id()`, `assert_staff_account_active_v19()` (OBSERVED ada). `internal_actor_role()` (OBSERVED nilai `head_bar`, `owner`, `superadmin`, atau label peran lain huruf kecil) harus `bar`/`head_bar`/`owner`; Bar dan Head Bar hanya pada `bv2_auth_branch_id()`; Owner pada cabang aktif milik tenant. Selain itu `FORBIDDEN`.
2. **Validasi.** 1..100 baris, `qty` bilangan bulat 1..999, `recipe_id` unik (digabung), metode bayar dalam daftar (`CASH`, `QRIS`, `DEBIT`, `TRANSFER`), nama pelanggan maks 80 karakter, `taken_at` tidak lebih dari 5 menit ke depan dan tidak lebih dari 7 hari ke belakang (`[ASUMSI]`, angka dipastikan di T0). Selain itu `INVALID`.
3. **Gerbang sumber.** `sales_date` = hari WIB dari `taken_at`. `branches.native_pos_since IS NOT NULL AND sales_date >= native_pos_since` jika tidak `NOT_ENABLED`.
4. **Idempotensi.** `pg_advisory_xact_lock(hashtextextended('pos:'||tenant||':'||client_order_id, 0))`; jika order dengan `client_order_id` itu ada, kembalikan hasil yang sama dengan `duplicate: true` tanpa efek samping.
5. **Batas harian.** `tenants.pos_daily_limit` > 0: kunci per tenant-hari, hitung order `COMPLETED` pada `sales_date`; bila sudah mencapai batas: order online ditolak `POS_LIMIT`; order replay (`taken_at` lebih tua dari 5 menit dari `now()`) diterima dan ditandai `over_limit = true` (ADR-003).
6. **Resolusi menu.** Ambil `recipes` (tenant, cabang, `deleted_at IS NULL`) berikut `recipe_ingredients` dan `materials` aktif. Menu tanpa bahan, atau bahan dengan `stock_qty_per_portion IS NULL` atau `stock_unit <> materials.unit`, menghasilkan `MENU_NOT_READY` dengan nama menu (D10).
7. **Uang.** `unit_price = recipes.selling_price`; `subtotal`; `service = round(subtotal × pos_service_charge / 100)`; `tax = round((subtotal + service) × pos_tax_rate / 100)`; `total = subtotal + service + tax` (D5).
8. **Nomor order.** `INSERT ... ON CONFLICT (branch_id, sales_date) DO UPDATE SET last_no = pos_order_counters.last_no + 1 RETURNING last_no`.
9. **Simpan order dan item** dengan snapshot `menu_name` dan `unit_hpp` (`ASSUMPTION`: `recipes.basic_cost` adalah HPP per porsi; T0 memastikan dari `Recipes.jsx`).
10. **Pemotongan.** Agregasi `need = Σ qty × stock_qty_per_portion` per bahan. Kunci baris `materials` menurut `id` menaik (`FOR UPDATE`). Kebijakan `BLOCK` dan `qty_resto < need` menghasilkan `STOCK_BLOCKED`; kebijakan `WARN` mengumpulkan peringatan. Lalu panggil `deduct_stock_atomic(material_id, need)` (OBSERVED ada; sudah memeriksa cabang bahan) menurut urutan `id`.
11. **Ledger** dua jenis baris seperti tabel 3.8.
12. **Agregat dan audit.** Upsert `pos_daily_aggregates` seperti RPC lama (OBSERVED), tulis `audit_logs` `POS_CHECKOUT` dengan pola kolom yang sudah dipakai migrasi `20261219000000` (OBSERVED: `tenant_id,user_id,action,description,table_name,target_entity,target_id,actor_name,new_data,is_system,created_at`).
13. **Hasil.** `{success, duplicate, order_id, order_no, sales_date, subtotal, service_amount, tax_amount, total, warnings:[{material_id, name, remaining, needed}]}`.

### 4.2 `void_pos_order_v1(p_order_id uuid, p_reason text) returns jsonb`
Role `head_bar` atau `owner` pada cabang order; alasan wajib 5..200 karakter; kunci order `FOR UPDATE`; status harus `COMPLETED`. Untuk setiap baris `POS_DEDUCTION` order itu yang belum `is_reversed`: tambahkan kembali `abs(qty)` ke `materials.qty_resto` (kunci menurut `id`), tandai `is_reversed = true`; tandai baris `POS_SALE` `is_reversed = true`; set `status = 'VOIDED'`, `voided_*`; audit `POS_VOID`; kurangi agregat harian. Panggilan kedua: `INVALID`. Perilaku bila periode terkunci: `UNKNOWN` (T0), hasilnya `PERIOD_LOCKED`.

### 4.3 `list_pos_catalog_v1(p_branch_id uuid) returns jsonb`
Hanya baca. `{catalog_version, tax_rate, service_rate, negative_stock_policy, require_shift, native_since, items:[{recipe_id, name, code, category, price, image_url, ready, reason}]}`. `catalog_version` = hash dari `max(updated_at)` resep dan bahan terkait, dipakai cache offline.

### 4.4 Shift (T8)
`open_pos_shift_v1(p_branch_id, p_opening_cash)`, `close_pos_shift_v1(p_shift_id, p_counted jsonb, p_note text)` mengembalikan `{expected, counted, variance}` per metode bayar dari order `COMPLETED` pada shift (void dikecualikan). Satu shift terbuka per kasir per cabang.

### 4.5 `refresh_recipe_stock_factors_v1(p_rows jsonb) returns jsonb` (T2)
Menerima `[{ingredient_id, stock_qty_per_portion, stock_unit}]`; memeriksa kepemilikan tenant dan cabang, `stock_unit = materials.unit`, nilai > 0 dan terbatas; role `head_bar` atau `owner`. Tingkat kepercayaan sama dengan menyunting resep itu sendiri (penulisnya adalah role yang memang mengelola resep).

### 4.6 `set_branch_native_pos_since_v1(p_branch_id uuid, p_since date) returns jsonb` (T10)
Hanya Owner. Ditolak bila ada impor ESB aktif (`pos_upload_logs.superseded_at IS NULL`) dengan `period_end >= p_since` untuk cabang itu; ditolak memundurkan tanggal bila sudah ada order native; mengosongkan (NULL) hanya bila belum ada order native. Audit `POS_NATIVE_ENABLED`.


### 4.x Tambahan hasil tinjauan lanjutan (26 Des 2026)

**`set_pos_settings_v1(p_tax_rate numeric, p_service_rate numeric)`** (FR-A9). `SECURITY DEFINER`, `search_path = public, pg_temp`; Owner saja `[ASUMSI]`; nilai 0..100; menulis `tenants.pos_tax_rate` dan `pos_service_charge`; menulis `audit_logs`. Menggantikan UPDATE `tenants` langsung dari modal Setup (PX-15).

**Pelindung kolom `tenants`** (FR-H1, PX-16). Fungsi trigger `bv2_guard_tenant_entitlement()` pada `BEFORE UPDATE ON public.tenants`:
- Jika `NEW.plan_type`, `NEW.pos_daily_limit`, `NEW.recipe_limit`, atau `NEW.status` berbeda dari `OLD` (`IS DISTINCT FROM`) dan bukan `public.is_super_admin()` dan `auth.role() <> 'service_role'`, maka `RAISE EXCEPTION ... USING ERRCODE = '42501'`.
- Tidak mengubah kebijakan RLS yang ada (Superadmin menulis lewat tabel langsung, OBSERVED); tidak menyentuh kolom lain. Rollback: `DROP TRIGGER` dan `DROP FUNCTION` (aditif).
- FR-H3 (pencabutan baca `whatsapp_token`) **ditunda**: `select('*')` pada `tenants` dipakai aplikasi, jadi pencabutan hak kolom merusak pemuatan pengaturan. Desain pengganti dipilih bila ada token terisi (0 dari 10 tenant pada 26 Des 2026).

**`deduct_stock_atomic`** (FR-H2, PX-13): tidak diubah di rilis ini. `checkout_pos_v2` tidak memanggilnya. Rancangan pemisahan tambah dan kurang stok bertipe ditulis setelah T0 butir 7.
## 5. Faktor stok resep

**Masalah (PX-11):** konversi resep ke satuan stok hanya ada di JS dan bergantung pada tiga hal: keluarga satuan baku, definisi `full_pack` bahan, dan baris `unit_conversions` (OBSERVED `convertMaterialQuantity`). Menulis ulang di SQL berarti dua sumber kebenaran.

**Rancangan:**
- Saat resep disimpan, klien menghitung per baris `stock_qty_per_portion = convertQtyToStockUnit(material, qty_in_use, unit, unitConversionMap).qty` dan menyimpan bersama `stock_unit = material.unit` dan `factor_resolved_at = now()`. Bila `resolved = false`, kolom diisi NULL dan alasan ditampilkan di Recipes.
- **Invalidasi (trigger, deterministik):**
  1. `AFTER INSERT/UPDATE/DELETE` pada `unit_conversions`: set NULL pada baris `recipe_ingredients` dengan `material_id` itu (dan cabang yang sama bila baris berskala cabang).
  2. `AFTER UPDATE OF unit, full_pack` pada `materials`: sama.
  3. `BEFORE UPDATE OF qty_in_use, unit, material_id` pada `recipe_ingredients`: bila faktor tidak ikut diubah pada pernyataan yang sama, set NULL.
- **Backfill:** tombol Owner/Head Bar "Hitung ulang faktor resep" memanggil `refresh_recipe_stock_factors_v1` dalam kelompok. Tidak ada skrip server (konversi hanya di JS, dan sesi ini tidak punya service role).
- **Pemakaian:** `checkout_pos_v2` hanya mengalikan; tidak ada konversi di SQL.
- **Uji paritas:** untuk seluruh bahan resep tenant fixture, nilai tersimpan harus sama dengan hasil `convertQtyToStockUnit` langsung (toleransi `unitFactorsMatch`), dan perubahan `unit_conversions` harus mengosongkan faktor.
- **Kasus tepi:** bahan nonaktif, `qty_in_use = 0`, satuan paket tanpa definisi `full_pack` (alasan "Konversi satuan ... tidak tersedia" dari `convertMaterialQuantity`), data konversi tidak konsisten.

## 6. Aliran checkout (online)

1. Kasir menekan Bayar. Klien membuat `client_order_id` (UUID v4) dan menyimpan order ke antrean lokal **sebelum** mengirim (aman bila tab mati di tengah jalan).
2. `posCheckoutService` memanggil `checkout_pos_v2` (satu perjalanan jaringan; kode lama membutuhkan sekitar enam sampai tujuh: hitung limit, ambil resep, ambil tarif tenant, muat peta konversi, RPC, update nama, audit; OBSERVED urutan di `processPosCheckout`).
3. Sukses atau `duplicate: true`: hapus dari antrean, tampilkan nomor order server, struk PDF.
4. Galat terminal: item ditandai `FAILED_TERMINAL`, keranjang dipulihkan, pesan jelas.
5. Galat sementara (jaringan, 5xx, timeout, serialisasi): item tetap `PENDING`, kasir diberi tahu "tersimpan, menunggu sinkron" dan boleh lanjut.

## 7. Protokol antrean offline

- **Penyimpanan:** instance localforage `BarventisPosQueue` (pola dari `offlineInventoryCache.js`, OBSERVED tidak dipakai modul lain). Kunci `q:<tenantId>:<branchId>:<userId>`. Item: `{client_order_id, taken_at, payload, state, attempts, last_error, created_at}`. Tidak ada token atau kata sandi yang disimpan.
- **Pengirim:** satu pengirim aktif (single-flight), berurutan menurut `taken_at`. Dipicu: event `online`, saat aplikasi mulai, dan pengatur waktu 30 detik selama ada `PENDING`. Backoff 2 detik sampai 5 menit dengan jitter.
- **Klasifikasi galat:** sementara (jaringan, 5xx, `40001`, `40P01`, timeout) diulang. Terminal (`FORBIDDEN`, `NOT_ENABLED`, `MENU_NOT_READY`, `STOCK_BLOCKED`, `INVALID`, `PERIOD_LOCKED`) berhenti pada item itu saja, tidak memblokir item berikutnya.
- **Idempoten:** semua pengiriman memakai `client_order_id` yang sama; `duplicate: true` dianggap sukses.
- **Nomor sementara:** `OFF-<empat karakter terakhir client_order_id>` pada struk berlabel "Belum tersinkron"; nomor server menggantikan setelah sinkron.
- **Umur:** item lebih dari 7 hari (`[ASUMSI]`) menjadi `FAILED_TERMINAL` dengan ekspor JSON/CSV.
- **Katalog offline:** `posCatalogCache` menyimpan keluaran `list_pos_catalog_v1` dengan `catalog_version`; stok tidak diperiksa offline (peringatan muncul saat sinkron).
- **Keterbatasan jujur:** antrean hidup di perangkat; menghapus data browser atau mengganti perangkat sebelum sinkron kehilangan order. Mitigasi: indikator selalu terlihat, peringatan sebelum logout bila antrean tidak kosong, ekspor manual.

## 8. Aturan sumber penjualan (satu cabang-hari satu sumber)

`branches.native_pos_since` menentukan: tanggal `>= native_pos_since` hanya boleh dari kasir native; tanggal sebelumnya hanya dari ESB.

| Titik | Pemeriksaan |
|---|---|
| `checkout_pos_v2` | Menolak `sales_date < native_pos_since` atau `native_pos_since IS NULL` (`NOT_ENABLED`) |
| `commit_esb_sales_import_v1` (diganti dengan `CREATE OR REPLACE`, T10) | Menolak bila ada `salesDate >= native_pos_since` pada cabang itu |
| `set_branch_native_pos_since_v1` | Menolak tanggal yang bertabrakan dengan ESB aktif; menolak memundurkan setelah ada order native |

Dampak ke pembacaan:
- **Teori harian.** `getDailyPosTheoreticalUsage` (OBSERVED memilih ESB bila ada data bertanggal, jika tidak `getInternalPosTheory`) tetap benar karena aturan membuat harinya saling lepas. `getInternalPosTheory` ditambah filter `pos_orders.status = 'COMPLETED'` agar order void tidak terhitung.
- **Omzet.** `POS_SALE` dijumlah seperti sekarang; sumber dibedakan lewat `source_module` (`pos_import` untuk ESB, OBSERVED; `pos_native` untuk native).
- **Basis net/gross.** Baris ESB bernilai `SUM(total)` per cabang-hari; apakah `total` ESB sudah net sebelum pajak dan service `UNKNOWN`. T0 membandingkan dengan total workbook Oktober. Bila ESB `total` ternyata termasuk pajak dan service, D5 perlu dijawab ulang agar native sebanding.

## 9. Dampak ke modul lain

| Modul | Dampak | Task |
|---|---|---|
| Daily Inventory | Teori internal hanya order `COMPLETED`; pemotongan native menurunkan `qty_resto` real time lalu closing fisik menimpa seperti biasa | T11 |
| Cost Control | Omzet dan HPP% dari satu basis; margin menu memakai `unit_hpp` | T11 |
| Dashboard Owner (SQL `get_owner_dashboard_finance_v19`, OBSERVED membaca `POS_SALE`) | Pastikan `is_reversed IS NOT TRUE` berlaku untuk `POS_SALE`; default periode ke periode terakhir berdata | T0, T11 |
| Variance (`varianceCalculator.js`) | Tidak berubah rumus; masukan teori berubah sumber per cabang-hari | T11 |
| Superadmin: reset dan hapus tenant (OBSERVED `api.js` menghapus `pos_orders`, `pos_order_items`, `pos_daily_aggregates` pada reset) | Tabel baru memakai FK `ON DELETE CASCADE` dari `tenants`/`branches`; daftar hapus reset diperbarui | T1, T8, T9 |
| Panduan Codex | Kasus `CX-POS-*` | T12 |

## 10. Migrasi, urutan deploy, dan rollback

**Urutan:** M1 (T1) → M2 (T2) → M3 (T3, T4) → [klien T5..T7] → M4 (T8) → M5 (T9) → M6 (T10). Database dahulu, klien sesudahnya (klien baru memanggil RPC baru).

**Sifat aman:** semua migrasi aditif dan tidak aktif sampai `native_pos_since` diisi untuk suatu cabang. `checkout_pos_atomic` lama tetap berfungsi sampai klien baru terbukti. Karena `pos_orders` live masih 0 baris (OBSERVED), tidak ada backfill data order.

**Rollback:**
- Sebelum ada order native: kosongkan `native_pos_since`, `REVOKE EXECUTE` pada RPC baru, redeploy klien lama.
- Pelindung `tenants` (T13): `DROP TRIGGER` dan `DROP FUNCTION` (berkas rollback `20261226000000_rollback_guard_tenant_entitlement_columns.sql`).
- Setelah ada order native: tidak ada penghapusan data; void order bermasalah, tetapkan `native_pos_since` ke NULL hanya bila order sudah void atau diekspor. Perubahan skema tidak di-undo (kolom tambahan tidak merusak klien lama).
- `REVOKE` fungsi lama `checkout_pos_atomic`: migrasi terpisah setelah pilot dan persetujuan eksplisit; sampai itu, jalur lama tetap terbuka (risiko PX-01 tetap ada hingga saat itu, dicatat di rencana rilis).

**Penerapan:** setiap migrasi dijalankan ke Supabase hosted hanya atas persetujuan user, lewat `apply_migration`. Jangan menjalankan `supabase db push` (versi `schema_migrations` hosted adalah waktu penerapan, bukan nama berkas).

## 11. Keamanan

Model ancaman: staf terautentikasi yang mengubah harga atau jumlah, memanggil RPC langsung, memutar ulang request, menyasar cabang atau tenant lain, atau memanipulasi antrean lokal. Penyerang anon dan lintas tenant ditolak oleh `REVOKE ... FROM PUBLIC, anon`, `bv2_auth_tenant_id()`, dan RLS.

- Server menghitung semua uang dan pemotongan; antrean yang dimodifikasi di perangkat tidak berpengaruh pada harga.
- Tabel baru: RLS aktif; `pos_order_counters` tanpa policy (hanya RPC); `pos_shifts` dan `pos_menu_aliases` isolasi tenant dan cabang mengikuti pola `strict_branch_*` (OBSERVED pada `pos_orders`).
- `deduct_stock_atomic` menerima qty negatif dan memotong tanpa batas bawah (OBSERVED). `checkout_pos_v2` tidak pernah memanggilnya dengan nilai non-positif; menutup lubang pada fungsi itu sendiri (mencabut hak langsung `authenticated` atau menambah validasi) dicatat sebagai tindak lanjut karena bukan hanya jalur POS yang memanggilnya (T0 memetakan pemanggilnya).
- Jalur `api.adjustStock` dari modal cek stok terminal: `UNKNOWN` apakah melewati persetujuan; T0 memastikan. Bila ternyata tidak, pindahkan ke alur Penyesuaian Stok resmi atau hapus dari terminal.
- Data pribadi: `customer_name` opsional dan tidak ditulis ke log; audit tidak memuat nama pelanggan.

## 12. Performa

- Checkout: satu RPC (lawan enam sampai tujuh perjalanan sekarang, OBSERVED urutannya). Kunci baris menurut `id` menaik mencegah deadlock antar order paralel. Pemotongan bahan populer tetap mengantre karena `FOR UPDATE`; ini wajar untuk satu cabang.
- Katalog: satu RPC dan cache lokal; tarif dan kebijakan ikut di dalamnya sehingga tidak ada query `tenants` per checkout.
- Riwayat: paginasi sisi server; ekspor berdasarkan rentang `sales_date`.
- UI: `PosTerminal.jsx` dipecah dan daftar menu memakai kunci stabil; anggaran waktu muat dan waktu bayar ditetapkan setelah baseline T0 (tidak ada angka dikarang di sini).
- Estimasi beban: tidak ada data jumlah order per hari klien nyata; `[DATA DIPERLUKAN]`.
