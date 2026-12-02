# Laporan Verifikasi & Perbaikan Barventis v6.0 (Full Live + White-Box + Hotfix)

**Tanggal Eksekusi:** 2026-12-01  
**Direktori Kerja:** `C:\Users\admin\Downloads\barventis`  
**Target Live:** `http://127.0.0.1:5175` (terhubung ke instance Supabase live via `.env`)  
**Checklist Excel Sumber:** `Check-Manual/Barventis v6.0 - Black-Box UAT & Checklist Verifikasi Rilis.xlsx`  
**Output Excel Terisi:** `./Barventis_v6.0_UAT_Results_Filled.xlsx`  

---

## 1. Ringkasan Eksekutif

| Kategori Verifikasi | Hasil | Rincian Bukti Teramati |
|---|---|---|
| **Production Build (`npm run build`)** | **PASS** | `vite v8.3.6` + `esbuild` (`dist/server.cjs` 11.2kb) exit code `0` dengan `.env` bersih (`VITE_SUPABASE_*` shell kosong di-unset). |
| **Unit & Boundary Tests (`vitest run`)** | **PASS (Suite Aktif)** | `3/3` file non-jsdom/non-pg-mem (`roleBoundaryUtils.test.js`, `costUtils.test.js`, `dailyInventoryMath.test.js`, `varianceCalculator.test.js`) -> `115/115` tests PASS setelah edit terakhir. *(Suite jsdom/pg-mem/playwright gagal lingkungan karena `jsdom`, `moment`, `@playwright/test` belum terpasang di `node_modules`.)* |
| **Black-Box UAT Excel (`TC-01` s.d. `TC-20`)** | **16 PASS / 1 FAIL (Menunggu Apply SQL Cast) / 3 PENDING** | `TC-17` & `TC-12` sudah **PASS live**. `TC-02` (`PGRST203` & offline fail-fast beres) menampakkan bug SQL `42804` di fungsi `checkout_pos_atomic` (kurang cast enum `transaction_type`/`stock_location`), sudah disiapkan migrasi fix. |

---

## 2. Perbaikan Kode & Migrasi SQL yang Diterapkan

### A. Perbaikan `TC-17` — Isolasi Harga & Scope PO Central (`PASS` Live)
- `src/pages/shared/InterBranchTransfer.jsx:1313, 1320, 1385-1389, 1440`: membungkus sel tabel desktop (`<td>`), nilai Rp pada kartu mobile, serta `colSpan` (`canSeeValuation ? 8 : 7`) dengan `{canSeeValuation && ...}` sehingga role Central & Barista tidak lagi melihat nominal `Rp 333.000`.
- `src/services/api.js:3446` (`getInvoicesPaged`): menambahkan filter `if (locationFilter) query = query.eq('location', locationFilter);` sehingga PO `RESTO` (`INV-20261123-001`) tidak lagi muncul di halaman PO Central.
- `src/pages/shared/Invoicing.jsx:70, 939-969, 1250, 1302, 1539-1560, 1663-1731`: menerapkan guard `canSeePoPrices = isOwner || isPurchasing || isHeadBar` secara konsisten ke modal Detail PO, modal Review PO, dan Cetak/PDF PO.
- **Verifikasi Live Orca Browser (Central `central.umatis@umatis.id`):**
  - `/dashboard/transfer`: `hasTransferRow: true`, `rpMatches: []`.
  - `/dashboard/procurement`: `hasCentralPo: true`, `hasRestoPo: false`, `rowCount: 3`, `rpMatches: []`.

### B. Perbaikan `TC-02` — POS Checkout Offline Fail-Fast + SQL Drop RPC Overload
- `src/services/api.js:4102-4107`: menambahkan pengecekan `navigator.onLine === false` pada awal `processPosCheckout` agar mode offline langsung gagal cepat dengan pesan eksplisit tanpa menghapus keranjang.
  - **Verifikasi Live Orca Browser (Owner di `/dashboard/pos-terminal`):** saat offline aktif lalu klik `Bayar Rp 14.000`, tampil toast *"Koneksi internet terputus (offline). Transaksi POS tidak dapat diproses, keranjang Anda tetap tersimpan."* dan `cartStillIntact: true`.
- `supabase/migrations/20261201000000_drop_checkout_pos_atomic_overload.sql`: menghapus signature overload lama (`PGRST203` **teratasi** setelah user apply di Supabase).
- `supabase/migrations/20261201000002_fix_checkout_pos_atomic_enum_and_branch.sql`: memperbaiki SQL error `42804` (`column "type" is of type transaction_type but expression is of type text`) dengan cast eksplisit `::public.transaction_type`, `::public.stock_location`, serta resolusi `branch_id` & `pos_daily_aggregates` (`v12+`). *(Menunggu dijalankan di Supabase SQL Editor.)*

### C. Perbaikan `TC-12` — Input `Overhead %` di Pengaturan Outlet Owner (`PASS` Live)
- `src/contexts/DataContext.jsx:378`, `src/pages/owner/TenantAdminPanel.jsx:21, 176-194, 594-615, 1055-1075`, `src/services/api.js:6072-6079`, `supabase/migrations/20261201000001_tenants_owner_update_rls.sql`:
  - **Verifikasi Live Orca Browser:** Owner mengubah `Overhead HPP / Fix Cost Default (%)` ke `8` -> klik `Simpan` -> setelah reload penuh nilai tetap `8` dari DB Supabase -> dikembalikan ke `5%` (`0.0500`, HTTP `200`).
---

## 3. Rekap Status Black-Box UAT (`TC-01` s.d. `TC-20`)

| Status | Jumlah | Daftar TC |
|---|---|---|
| **PASS** | **16** | `TC-03` *(live)*, `TC-04` *(live)*, `TC-05`, `TC-06`, `TC-07`, `TC-10` *(live)*, `TC-11`, `TC-12` *(live pasca-apply RLS)*, `TC-13`, `TC-14` *(live)*, `TC-15` *(live)*, `TC-16` *(live)*, `TC-17` *(live pasca-fix)*, `TC-18` *(live Barista)*, `TC-19` *(live tablet)*, `TC-20` *(live mobile)* |
| **FAIL** | **1** | `TC-02` *(offline fail-fast & `PGRST203` beres; checkout online gagal SQL `42804` -> butuh apply `20261201000002_fix_checkout_pos_atomic_enum_and_branch.sql`)* |
| **PENDING** | **3** | `TC-01` *(menu diuji belum punya `recipe_ingredients` di cabang aktif)*, `TC-08` *(kolom `recipes.deleted_at` terverifikasi HTTP `200`; belum hapus resep demo)*, `TC-09` *(simulasi `Promise.allSettled` PASS; belum write keranjang error live)* |
| **BLOCKED** | **0** | — |
