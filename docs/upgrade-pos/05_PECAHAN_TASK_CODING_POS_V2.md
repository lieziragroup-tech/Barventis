# Pecahan Task Coding: Upgrade POS v2

> Kontrak handoff untuk pelaksana (agen coding atau manusia) menurut format Ayling: satu tujuan per task, berkas terdampak, branch terisolasi, acceptance criteria, dan perintah verifikasi deterministik. Spesifikasi: `01_PRD_UPGRADE_POS_V2_20261226.md`. Rancangan: `02_BLUEPRINT_ARSITEKTUR_POS_V2.md`. Keputusan arsitektur: `03_ADR_POS_V2.md`.

## Aturan eksekusi

1. **Model branch.** Branch integrasi: `feat/pos-sales-upgrade`. Setiap task punya branch sendiri `feat/pos-v2-<slug>` yang dibuat dari branch integrasi dan digabung kembali ke branch integrasi. Dilarang commit atau push ke `main`; penggabungan ke `main` butuh persetujuan eksplisit user setiap kali (dan tidak otomatis lewat PR atau merge MCP).
2. **Tes dulu.** Setiap task: tulis tes yang gagal, jalankan dan lihat gagal, ubah minimal, jalankan sampai lulus, commit. Perubahan fungsional wajib `npm test` hijau. e2e dijalankan terpisah.
3. **Migrasi.** Berkas migrasi ditulis di `supabase/migrations/` dengan stempel waktu lebih baru dari `20261222000001` (migrasi terakhir yang tercatat pada manifes rilis, OBSERVED). Diuji di PostgreSQL lokal sekali pakai lebih dulu (pola `supabase/tests/retest-p0-ibt/run.sh`). **Penerapan ke Supabase hosted hanya setelah user menyetujui**, lewat `apply_migration`; jangan `supabase db push`.
4. **Data bersama.** Produksi dan Preview berbagi database. Uji tulis hanya pada tenant fixture sekali pakai (label `QA-POS`), bukan tenant demo; enam akun demo tidak boleh dinonaktifkan atau diubah. Kata sandi akun demo tidak ditulis ke berkas mana pun; dibaca lewat variabel lingkungan saat runtime.
5. **Satuan dan HPP.** Lewat `costUtils.js`, `quantityUnits.js`, `dailyInventoryMath.js`. Tidak ada konversi baru.
6. **Pesan commit.** Akhiri dengan baris atribusi yang berlaku di sesi pelaksana.
7. **Bahasa.** UI dan dokumen Bahasa Indonesia; tanpa em-dash.

Perintah dasar yang dipakai di semua task (OBSERVED dari `package.json`): `npm test` (= `vitest run`), `npm run lint`, `npm run build`, `npm run test:e2e` (`playwright test`; di lingkungan sesi cloud jalankan dengan `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome npx playwright test --trace off`).

## Urutan dan dependensi

```
T0 (spike) -> T1 -> T2 -> T3 -> T4
                          T3 -> T5 -> T6 -> T7 -> T8 (T8 juga butuh T1, T3)
T0 -> T9 (butuh juga T2)
T1 -> T10 -> T11 (T11 juga butuh T3)
T13 (hardening tenants) tidak bergantung pada task lain dan dikerjakan paling awal
T12 terakhir
```

Prioritas: P0 = T0..T7, T9, dan T13; P1 = T8, T10, T11, T12 (lihat PRD bagian 9). T10 harus selesai sebelum cabang mana pun diaktifkan untuk native.

---

## T0: Spike dan verifikasi hal yang masih UNKNOWN

- **Branch:** `feat/pos-v2-spike`
- **Objective:** mengubah setiap butir `UNKNOWN` di PRD dan blueprint menjadi `OBSERVED` (dengan rujukan berkas atau query) atau menetapkan bahwa ia tetap tidak diketahui beserta alasannya. Tidak mengubah kode aplikasi dan tidak menulis ke database.
- **Berkas:** keluaran `docs/upgrade-pos/07_HASIL_SPIKE_T0.md` (baru); pembaruan ADR/blueprint bila hasilnya mengubah keputusan.
- **Butir yang dijawab:**
  1. Apakah keputusan pemetaan menu ESB terbawa lintas batch (baca `esbImport.js`, `PosUpload.jsx`, `api.js` jalur impor ESB) dan jenis `type` keputusan selain `map`.
  2. Apakah `api.adjustStock` dari modal cek stok terminal melewati persetujuan Penyesuaian Stok.
  3. Perilaku trigger kunci periode terhadap INSERT dan UPDATE `transactions` bertanggal lampau (dibaca dari migrasi F-14, diuji di PostgreSQL lokal).
  4. Arti `recipes.basic_cost` versus `subtotal` (HPP per porsi) dari `Recipes.jsx` dan `costUtils.getRecipeCost`.
  5. Apakah `total` ESB net atau gross terhadap pajak dan service: bandingkan `pos_upload_logs.source_rows` (baca saja) dengan angka workbook Oktober di dokumen release.
  6. Keunikan `branches.code` per tenant: **terjawab OBSERVED** (indeks `branches_tenant_code_key`, 0 kode kosong); tersisa memastikan perilaku nomor order untuk cabang tanpa kode.
  7. Seluruh pemanggil `deduct_stock_atomic` (grep kode dan SQL) dan apakah `authenticated` boleh memanggilnya langsung. **Sebagian terjawab OBSERVED:** `authenticated` boleh; fungsi memanggil `bv2_assert_branch_access` (non-admin dibatasi ke cabangnya); delapan pemanggil di `api.js`, tiga di antaranya sah memakai qty negatif (PX-13). Tersisa: pemanggil SQL dan jalur data per pemanggil.
  8. Ketersediaan server PostgreSQL lokal untuk uji SQL (`psql` ada; server `UNKNOWN`) dan dukungan pg-mem untuk plpgsql.
  9. Apakah SQL dashboard Owner mengecualikan `is_reversed` untuk `POS_SALE`.
  10. Ada tidaknya tautan ke `/dashboard/pos-terminal`: **terjawab OBSERVED**, tidak ada (PX-14).
  11. Baseline performa: waktu muat katalog dan waktu bayar kode lama (checkout hanya pada tenant fixture dengan persetujuan; bila tidak disetujui, tulis `NOT RUN`).
  12. Penggunaan `tenants.pos_daily_limit`: default di database live 50 (OBSERVED query), berkas migrasi v13 menulis 0, form Superadmin 50; tersisa menentukan arti nilai 0 (tanpa batas atau tertutup) untuk D6.
  13. Siapa yang boleh memanggil `api.updateTenantSettings` (pajak dan service) dari modal Setup terminal: **terjawab OBSERVED**. `bv60_tenants_owner_update` mengizinkan owner, admin, head bar, supervisor, superadmin; Bar biasa ditolak (PX-15). Kebijakan yang sama membuka kolom entitlement (PX-16), ditangani T13.
- **Acceptance criteria:** (a) setiap dari 13 butir berstatus OBSERVED atau UNKNOWN dengan alasan; (b) ADR atau blueprint yang terpengaruh diperbarui dalam commit yang sama; (c) tidak ada perubahan di `src/` dan `supabase/migrations/`.
- **Verifikasi:** `git diff --stat feat/pos-sales-upgrade...HEAD` hanya memuat `docs/upgrade-pos/`; `npm test` tetap hijau.

## T1: Skema order aditif

- **Branch:** `feat/pos-v2-schema`
- **Objective:** menambah kolom, tabel counter, dan indeks untuk order v2 tanpa mengubah perilaku yang ada.
- **Berkas:** `supabase/migrations/<ts>_pos_v2_orders_schema.sql`; `supabase/tests/pos-v2/{00_harness.sql,01_seed.sql,02_t1_schema.sql,run.sh}`; daftar penghapusan reset tenant di `src/services/api.js` (OBSERVED menghapus `pos_orders`, `pos_order_items`, `pos_daily_aggregates`) bila tabel baru tidak cascade.
- **Langkah:** tulis `02_t1_schema.sql` (asersi kolom, indeks, CHECK, RLS) dan lihat gagal; tulis migrasi (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, indeks unik parsial, `ENABLE ROW LEVEL SECURITY` pada `pos_order_counters` tanpa policy); jalankan sampai lulus.
- **Acceptance criteria:**
  1. Semua kolom pada blueprint 3.1, 3.2, 3.4 ada dan nullable atau berdefault sehingga baris lama tetap sah.
  2. Dua insert dengan `(tenant_id, client_order_id)` sama ditolak; dua insert dengan `client_order_id` NULL diterima.
  3. Migrasi dijalankan dua kali tanpa galat (idempoten).
  4. `status` menolak nilai di luar `COMPLETED`/`VOIDED`.
  5. `pos_order_counters` tidak bisa dibaca atau ditulis peran `authenticated` secara langsung.
  6. Nomor order untuk cabang berkode memakai `branches.code`; untuk cabang tanpa kode memakai delapan karakter pertama `branch_id`; keduanya diuji.
- **Verifikasi:** `PGHOST=<host> PGPORT=5432 PGUSER=postgres bash supabase/tests/pos-v2/run.sh` (database uji sekali pakai); `npm test`.

## T2: Faktor stok resep (konversi satu sumber)

- **Branch:** `feat/pos-v2-recipe-factors`
- **Objective:** menyimpan `stock_qty_per_portion` per bahan resep hasil `convertQtyToStockUnit`, dengan invalidasi otomatis dan tombol backfill.
- **Berkas:** `supabase/migrations/<ts>_pos_v2_recipe_stock_factors.sql`; `src/services/recipeStockFactors.js`; `src/services/api.js` (simpan resep menyertakan faktor); `src/pages/shared/Recipes.jsx`; `src/services/__tests__/recipeStockFactors.test.js`; `supabase/tests/pos-v2/03_t2_factors.sql`.
- **Interface:** `computeRecipeFactors(recipe, materialsById, unitConversionMap) -> [{ingredient_id, stock_qty_per_portion|null, stock_unit|null, reason|null}]`; RPC `refresh_recipe_stock_factors_v1(p_rows jsonb) -> jsonb {updated, rejected:[{ingredient_id, reason}]}`.
- **Acceptance criteria:**
  1. Untuk seluruh resep tenant fixture, nilai tersimpan sama dengan `convertQtyToStockUnit` langsung (toleransi `unitFactorsMatch`).
  2. Mengubah baris `unit_conversions`, atau `materials.unit`/`materials.full_pack`, mengosongkan faktor bahan terkait; mengubah `qty_in_use`/`unit`/`material_id` tanpa faktor baru mengosongkan faktor barisnya.
  3. RPC menolak: bahan lain tenant/cabang, `stock_unit <> materials.unit`, nilai non-positif atau tak hingga, dan role selain `head_bar`/`owner`.
  4. Recipes menampilkan lencana "siap jual" atau alasan ("Konversi satuan ... tidak tersedia") per menu dan tombol "Hitung ulang faktor resep" yang bekerja berkelompok.
  5. Tidak ada kode konversi baru di SQL maupun komponen.
- **Verifikasi:** `npx vitest run src/services/__tests__/recipeStockFactors.test.js`; `bash supabase/tests/pos-v2/run.sh`; `npm test`.

## T3: `checkout_pos_v2` dan `list_pos_catalog_v1`

- **Branch:** `feat/pos-v2-checkout-rpc`
- **Objective:** RPC checkout server-authoritative yang idempoten, plus RPC katalog baca-saja.
- **Berkas:** `supabase/migrations/<ts>_pos_v2_checkout_void_catalog.sql` (bagian checkout dan katalog); `supabase/tests/pos-v2/04_t3_checkout.sql` dan skrip paralel `05_t3_parallel.sh`.
- **Interface:** blueprint 4.1 dan 4.3 persis (parameter, galat berawalan kode, bentuk hasil).
- **Acceptance criteria (semua diuji di PostgreSQL lokal):**
  1. Payload dengan harga atau total palsu: order tersimpan dengan harga server.
  2. Lima panggilan paralel `client_order_id` sama: tepat satu order, satu baris `POS_SALE`, satu set `POS_DEDUCTION`, stok terpotong sekali; sisanya `duplicate: true`.
  3. Seratus order paralel di dua cabang: nol tabrakan nomor, nomor berurutan per cabang-hari.
  4. Dua order paralel dengan urutan bahan berlawanan: tidak ada deadlock (dua puluh pasangan).
  5. Role `purchasing`/`central`, cabang lain, `native_pos_since` NULL atau di atas `sales_date`: ditolak dengan kode yang sesuai.
  6. Menu tanpa bahan atau faktor kosong atau `stock_unit` berbeda: `MENU_NOT_READY` menyebut nama menu.
  7. `qty` <= 0, > 999, bukan bilangan bulat, atau > 100 baris: `INVALID`.
  8. Kebijakan `WARN`: order jadi, peringatan bahan minus di hasil dan `stock_warnings`; kebijakan `BLOCK`: `STOCK_BLOCKED` dan tidak ada perubahan.
  9. Batas harian: order online ke-(limit+1) ditolak `POS_LIMIT`; replay (`taken_at` > 5 menit lalu) diterima dan `over_limit = true`; limit 0 = tanpa batas.
  10. `taken_at` 00:30 WIB dan 23:30 WIB menghasilkan `sales_date` WIB yang benar.
  11. `list_pos_catalog_v1` mengembalikan `ready` dan `reason` benar dan `catalog_version` berubah saat resep atau bahan berubah.
  12. `REVOKE ... FROM PUBLIC, anon` berlaku: pemanggilan anon ditolak.
- **Verifikasi:** `bash supabase/tests/pos-v2/run.sh`; `npm test`.

## T4: `void_pos_order_v1`

- **Branch:** `feat/pos-v2-void`
- **Objective:** membatalkan order dengan mengembalikan stok tepat sekali dan menandai ledger.
- **Berkas:** migrasi yang sama dengan T3 (bagian void) atau berkas lanjutan; `supabase/tests/pos-v2/06_t4_void.sql`.
- **Acceptance criteria:**
  1. Void menambah kembali stok persis `abs(qty)` setiap `POS_DEDUCTION` dan menandai `POS_SALE` dan `POS_DEDUCTION` `is_reversed = true`; `status = 'VOIDED'`; agregat harian berkurang.
  2. Void kedua pada order yang sama ditolak; stok tidak berubah lagi.
  3. Role `bar` dan lain-lain ditolak; alasan kosong atau < 5 karakter ditolak.
  4. Order yang di-void tidak muncul dalam omzet (query contoh dari blueprint 8 dan 9) dan tidak masuk teori internal (diuji di T5).
  5. Perilaku pada periode terkunci sesuai temuan T0 (`PERIOD_LOCKED` atau berhasil), tertulis di tes.
- **Verifikasi:** `bash supabase/tests/pos-v2/run.sh`.

## T5: Layanan klien checkout dan penyesuaian pembacaan

- **Branch:** `feat/pos-v2-client-service`
- **Objective:** mengganti jalur klien memakai `checkout_pos_v2` tanpa mengubah kontrak yang dipakai UI sekarang, dan menyesuaikan pembacaan riwayat serta teori.
- **Berkas:** `src/services/posCheckoutService.js` (baru); `src/services/api.js` (`processPosCheckout` menjadi shim ke layanan, `getPOSOrders` dengan `status` dan paginasi, `getInternalPosTheory` hanya `COMPLETED`); `src/services/__tests__/posCheckoutService.test.js`.
- **Interface:** `submitPosOrder({clientOrderId, takenAt, branchId, paymentMethod, customerName, items:[{recipeId, qty}]}) -> {ok, orderNo, orderId, duplicate, totals, warnings} | {ok:false, code, message, retryable}`; shim `processPosCheckout(cartItems, paymentMethod, customerName) -> {success, orderNo, warnings} | {success:false, error}` (bentuk lama).
- **Acceptance criteria:**
  1. Payload ke RPC tidak memuat harga, total, pajak, deduction, atau baris ledger (asersi pada mock).
  2. Pemetaan kode galat ke pesan Indonesia dan `retryable` (jaringan/5xx/timeout true; `FORBIDDEN`, `NOT_ENABLED`, `MENU_NOT_READY`, `STOCK_BLOCKED`, `INVALID`, `PERIOD_LOCKED`, `POS_LIMIT` false).
  3. `duplicate: true` diperlakukan sukses.
  4. `getInternalPosTheory` mengabaikan order `VOIDED`; riwayat menampilkan `status` dan `customer_name`.
  5. Tidak ada lagi pembacaan `tenants`, pemuatan peta konversi, hitung limit, atau update nama di jalur checkout klien.
- **Verifikasi:** `npx vitest run src/services/__tests__/posCheckoutService.test.js`; `npm test`; `npm run lint`.

## T6: Antrean offline dan cache katalog

- **Branch:** `feat/pos-v2-offline-queue`
- **Objective:** menyimpan order lokal sebelum dikirim dan mengirimnya berurutan, idempoten, tahan reload.
- **Berkas:** `src/services/posOfflineQueue.js`, `src/services/posCatalogCache.js` (baru); tes `src/services/__tests__/posOfflineQueue.test.js`, `posCatalogCache.test.js`.
- **Interface:** `enqueue(order)`, `startSender({getSession, submit, onChange})`, `getQueueState() -> {pending, failed, sending, lastError}`, `retryFailed(id)`, `exportFailed() -> Blob`; cache: `saveCatalog(branchId, payload)`, `loadCatalog(branchId)`.
- **Acceptance criteria:**
  1. Order tersimpan sebelum panggilan jaringan dan bertahan setelah instance dibuat ulang (simulasi reload).
  2. Pengirim single-flight: dua pemicu bersamaan hanya satu pengiriman berjalan.
  3. Galat sementara diulang dengan backoff dan jitter (jam palsu); galat terminal menghentikan item itu saja.
  4. `duplicate: true` menghapus item; urutan menurut `taken_at`.
  5. Antrean terikat tenant, cabang, user; user lain tidak mengirim item orang lain; tidak ada token atau kata sandi dalam penyimpanan (asersi isi).
  6. Item lebih dari 7 hari menjadi gagal terminal dan bisa diekspor.
- **Verifikasi:** `npx vitest run src/services/__tests__/posOfflineQueue.test.js src/services/__tests__/posCatalogCache.test.js`; `npm test`.

## T7: Refaktor UI terminal, guard role, dan perbaikan WIB

- **Branch:** `feat/pos-v2-terminal-ui`
- **Objective:** memecah `PosTerminal.jsx`, memasang antrean dan katalog baru, menyelaraskan guard role, dan memperbaiki tanggal WIB.
- **Berkas:** `src/pages/pos/PosTerminal.jsx` (container), `src/pages/pos/components/*.jsx`, `src/pages/pos/PosTerminal.css`; `src/App.jsx` (guard); `src/config/sidebarMenuConfig.js` dan tesnya (item menu "Kasir", FR-B8); tes `src/pages/pos/__tests__/*.test.jsx`; `e2e/pos-v2.spec.ts`. Spesifikasi visual: `04_SPEC_UX_KASIR_POS_V2.md`.
- **Acceptance criteria:**
  1. Tidak ada berkas terminal melebihi 300 baris `[ASUMSI]`; modal cek stok tidak punya tabel konversi sendiri (memakai faktor atau `quantityUnits`).
  2. Guard rute hanya memuat role model 6 (Bar, Head Bar via Bar, Owner); e2e memastikan Purchasing dan Central diarahkan ke `/unauthorized`.
  3. Order 00:30 WIB masuk "hari ini" pada riwayat dan ekspor.
  4. e2e dua viewport (Desktop Chrome dan Pixel 7): jualan online, putuskan jaringan, jualan offline, sambung, order tersinkron tanpa duplikat; keranjang bertahan saat reload dan saat ganti filter kategori.
  5. Indikator sinkron terlihat dan terbaca pembaca layar; semua target sentuh >= 44 px; fokus terlihat.
  6. Jalur `api.adjustStock` dari terminal sesuai temuan T0 (dipindah atau dihapus bila melewati persetujuan).
  7. Modal Setup pajak dan service dihapus dari terminal; item menu "Kasir" muncul untuk Bar, Head Bar, Owner pada cabang aktif dan tidak untuk Purchasing dan Central (tes `sidebarMenuConfig` dan e2e).
- **Verifikasi:** `npm test`; `npm run lint`; `npm run build`; e2e `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=... npx playwright test e2e/pos-v2.spec.ts --trace off`.

## T8: Shift kasir

- **Branch:** `feat/pos-v2-shift`
- **Objective:** buka dan tutup shift dengan kas ekspektasi versus kas dihitung per metode bayar.
- **Berkas:** `supabase/migrations/<ts>_pos_v2_shifts.sql`; `src/pages/pos/components/ShiftBar.jsx`; `supabase/tests/pos-v2/07_t8_shift.sql`; tes komponen.
- **Acceptance criteria:**
  1. Satu shift terbuka per kasir per cabang (indeks unik parsial); buka kedua ditolak.
  2. `expected` per metode bayar = jumlah order `COMPLETED` shift itu (void dikecualikan) ditambah kas awal untuk CASH; `variance = counted - expected`.
  3. `tenants.pos_require_shift = true` membuat checkout tanpa shift ditolak; default false tidak mengubah perilaku.
  4. Selisih melebihi ambang menulis audit; nilai ambang diputuskan Owner (`[DATA DIPERLUKAN]`).
- **Verifikasi:** `bash supabase/tests/pos-v2/run.sh`; `npm test`.

## T9: Pemetaan menu persisten dan laporan cakupan

- **Branch:** `feat/pos-v2-menu-aliases`
- **Objective:** keputusan pemetaan menu tersimpan lintas upload, dipakai ESB dan kasir, dengan pemetaan massal.
- **Berkas:** `supabase/migrations/<ts>_pos_v2_menu_aliases.sql`; `src/services/modules/esbImport.js`; `src/pages/shared/PosUpload.jsx`; tes `src/pages/pos/esb-import.test.js` (diperluas) dan tes komponen baru.
- **Acceptance criteria:**
  1. Upload kedua dengan menu yang sudah dipetakan tidak meminta keputusan ulang; keputusan dari upload pertama dipakai.
  2. Bentuk `p_decisions` yang dikirim ke `commit_esb_sales_import_v1` tidak berubah (tes kompatibilitas atas fixture yang ada).
  3. Layar "Perlu Ditinjau" menyediakan pemetaan massal untuk menu beverage belum terpetakan dan laporan cakupan per cabang (menu terjual tanpa resep atau tanpa faktor) dengan tautan ke Recipes.
  4. Keputusan hanya berlaku pada tenant dan cabang pemiliknya (tes isolasi).
- **Verifikasi:** `npx vitest run src/pages/pos/esb-import.test.js`; `npm test`.

## T10: Aturan satu sumber per cabang-hari

- **Branch:** `feat/pos-v2-sales-source-rule`
- **Objective:** menegakkan `branches.native_pos_since` di checkout, impor ESB, dan pengaturan tanggal.
- **Berkas:** `supabase/migrations/<ts>_pos_v2_sales_source_rule.sql` (termasuk `CREATE OR REPLACE` penuh `commit_esb_sales_import_v1` dengan pemeriksaan tambahan di awal; badan fungsi lain tidak diubah); UI Pengaturan Owner (aktifkan kasir native per cabang); `supabase/tests/pos-v2/08_t10_source_rule.sql`.
- **Acceptance criteria:**
  1. Impor ESB dengan satu baris `salesDate >= native_pos_since` ditolak dengan pesan yang menyebut cabang dan tanggal; impor sebelum tanggal itu berjalan seperti biasa (tes regresi atas fixture yang ada).
  2. `set_branch_native_pos_since_v1` menolak tanggal yang bertabrakan dengan ESB aktif, menolak memundurkan tanggal setelah ada order native, dan hanya bisa NULL bila belum ada order native; hanya Owner.
  3. Query audit "cabang-hari dengan dua sumber" mengembalikan nol baris setelah rangkaian uji.
  4. Perilaku impor ESB yang sudah ada (duplikat hash, mode overwrite, struktur `p_decisions`) tidak berubah (tes ESB yang ada tetap hijau).
- **Verifikasi:** `bash supabase/tests/pos-v2/run.sh`; `npx vitest run src/pages/pos`; `npm test`.

## T11: Cost Control dan dashboard Owner

- **Branch:** `feat/pos-v2-owner-cost-control`
- **Objective:** satu basis omzet dengan rincian sumber dan metode bayar, margin dari snapshot HPP, dan default periode yang berdata.
- **Berkas:** `src/pages/shared/CostControl.jsx`, `src/pages/shared/Dashboard.jsx`, `src/services/ownerPeriodMetrics.js`; SQL dashboard Owner bila `POS_SALE` belum mengecualikan `is_reversed` (temuan T0); tes yang ada diperluas.
- **Acceptance criteria:**
  1. Jumlah rincian per metode bayar dan per sumber sama dengan omzet total.
  2. Dashboard Owner default ke periode terakhir yang punya data; demo (data ESB Agustus sampai Oktober) tidak membuka Desember kosong.
  3. Margin menu memakai `unit_hpp` snapshot; mengubah resep setelah penjualan tidak menggeser periode lalu.
  4. Tiga selisih workbook Oktober (Rp502.000, Rp937.424, Rp106.000) tetap ditandai "butuh keputusan owner" dan tidak ada angka yang diubah.
- **Verifikasi:** `npm test`; `npm run build`; e2e `e2e/barventis-v4.spec.ts` tetap lulus.

## T12: Panduan pengguna dan panduan Codex

- **Branch:** `feat/pos-v2-docs-guide`
- **Objective:** menyelaraskan Guidebook, Onboarding, dan panduan uji dengan fitur yang benar-benar rilis.
- **Berkas:** `src/components/GuidebookModal.jsx`, `src/components/Onboarding.jsx`, `docs/release/BARVENTIS_PANDUAN_CODEX_TEST_EVAL_*.md` (tambahan bagian `CX-POS-*`), `docs/upgrade-pos/06_RENCANA_UJI_DAN_RILIS_POS_V2.md` (status).
- **Acceptance criteria:** (a) setiap kalimat panduan merujuk fitur yang lulus uji; (b) `CX-POS-01..24` ada di panduan Codex dengan oracle yang bisa diperiksa; (c) tidak ada kata sandi, token, atau email pribadi di berkas yang berubah (grep).
- **Verifikasi:** `npm test`; grep pemeriksaan keamanan di `06_RENCANA_UJI_DAN_RILIS_POS_V2.md` bagian 7.

---

## T13: Pelindung kolom entitlement `tenants`

- **Branch:** `feat/pos-v2-tenants-guard`
- **Objective:** mencegah role tenant yang lolos RLS (Owner; juga Admin, Supervisor, Head Bar enum bila ada) mengubah kolom entitlement `plan_type`, `pos_daily_limit`, `recipe_limit`, `status` pada `tenants`. Pencabutan baca `whatsapp_token` (FR-H3) **tidak** termasuk: `select('*')` dipakai aplikasi.
- **Berkas:** migrasi baru `supabase/migrations/<stempel setelah 20261222000001>_guard_tenant_entitlement_columns.sql`; rollback `supabase/rollback/<stempel>_rollback_guard_tenant_entitlement_columns.sql`; tes SQL `supabase/tests/tenants-guard/{00_harness.sql,01_seed.sql,02_scenario.sql,run.sh}` (pola `supabase/tests/retest-p0-ibt/`); tes vitest `src/services/__tests__/tenantsGuard.test.js` (pola `hardening21Des.test.js`: membaca teks migrasi dan rollback).
- **Interface:** fungsi `public.bv2_guard_tenant_entitlement()` (trigger `BEFORE UPDATE ON public.tenants`); tidak ada perubahan API klien.
- **Acceptance criteria:**
  1. Sebagai Owner dan sebagai Head Bar: UPDATE `plan_type`, `pos_daily_limit`, `recipe_limit`, atau `status` ditolak dengan 42501; kolom lain pada baris yang sama tidak berubah.
  2. Sebagai Superadmin dan `service_role`: keempat kolom tetap bisa diubah (jalur `SuperAdminPanel.jsx`).
  3. Sebagai Owner: UPDATE `company_name`, `overhead_pct`, `pos_tax_rate`, `pos_service_charge`, `locked_until_month`, `locked_until_year`, `is_pos_enabled` tetap berhasil (jalur `updateTenantSettings` dan `TenantAdminPanel.jsx`).
  4. UPDATE yang menulis nilai terlindung yang sama dengan nilai lama tidak ditolak (klien yang mengirim seluruh baris tidak rusak).
  5. Migrasi tidak mengubah hak akses, kebijakan RLS, atau data (tes membaca teks migrasi); rollback menghapus trigger lalu fungsi.
  6. Mutasi: menghapus pemeriksaan `is_super_admin()` membuat kriteria 2 gagal; menghapus trigger membuat kriteria 1 gagal.
- **Status (26 Des 2026):** kode dan tes selesai di branch `feat/pos-v2-tenants-guard`. Tes SQL lokal (PostgreSQL 16, skema minimal): 30 asersi OK; mutasi `no_super_admin` gagal di "Superadmin ubah plan_type", `no_trigger` gagal di asersi pemasangan trigger, dan tanpa trigger asersi perilaku "Owner ubah plan_type ditolak" gagal. Vitest `tenantsGuard.test.js` 10 tes; tiga mutasi (hapus `recipe_limit`, Owner mengirim `plan_type`, migrasi mengubah RLS) masing-masing membuat satu tes gagal. `npm test` 51 file / 619 tes, lint 0 error, build berhasil. **Diterapkan ke database hosted 26 Des 2026** atas persetujuan Owner lewat `apply_migration` (versi tercatat `20261226082329`); isi fungsi hosted identik dengan berkas migrasi (md5 sama, 515 karakter); manifes rilis memuat `20261226000000`. Uji pada hosted dengan transaksi yang dibatalkan (tidak ada yang tersimpan): Owner ubah `plan_type`, `pos_daily_limit`/`recipe_limit`, dan `status` ditolak 42501; Owner menulis nilai sama dan kolom biasa berhasil (1 baris); Bar dan Head Bar nyata ditahan RLS (0 baris). **Jalur Superadmin pada hosted `NOT RUN`** (akun dipegang Owner; tercakup di tes SQL lokal): Owner perlu mengubah paket tenant uji dari panel Superadmin sebagai uji akhir. Pemeriksaan live sebelumnya: kolom, hak, kebijakan, dan nol trigger pada `tenants`, serta `delete_tenant_permanently` tidak menulis keempat kolom.
- **Verifikasi:** `PGHOST=<host> PGPORT=5432 PGUSER=postgres bash supabase/tests/tenants-guard/run.sh`; `npx vitest run src/services/__tests__/tenantsGuard.test.js`; `npm test`; `npm run lint`; `npm run build`. Penerapan ke database hosted hanya atas persetujuan Owner (lewat `apply_migration`, bukan `supabase db push`); untuk T13 sudah dilakukan.
