# Barventis v6.0 — Release Notes, WBS Verification & Engineering Changelog

**Versi Rilis:** `v6.0.0` (berbasis `Barventis-main (5).zip` / v5.7, 157 berkas sumber, 31 migrasi SQL)  
**Tanggal Rilis:** 29 November 2026  
**Tim Pelaksana & Penjaminan Mutu:** Ayling (Tech Advisor & Architect), Kei (QA/QC Supervisor & White-Box Gatekeeper), Nia (UI/UX Anti-AI-Slop Director), Izumi (Technical Documentation)

---

## 1. Ringkasan Eksekutif

Rilis **Barventis v6.0** disusun melalui verifikasi silang (*cross-audit*) langsung terhadap kode produksi `Barventis-main (5).zip` (69.682 LOC) dibandingkan dengan laporan audit eksternal (`barventis-fix-blueprint.md` & `barventis-qa-audit.md`) yang sebelumnya menganalisis snapshot lama (3 September 2026, 27.194 LOC).

Hasil verifikasi memastikan **6 temuan lama sudah tertutup di v5.x** (`SEC-01`, `SEC-03`, `AssetManagement.jsx`, `BUG-12`, `SEC-06`, `BUG-23`), sedangkan **11 cacat teknis aktif**, **1 bonus bug tersembunyi** (`ReferenceError: locationFilter` di `getPOSOrders`), **5 fungsi berisiko tinggi/sedang Cyclomatic Complexity**, serta **pola AI slop dan 6 URL gambar `aida-public` rusak di landing page** telah diselesaikan secara bertahap melalui WBS Fase 0, Fase 1, dan Fase 2.

---

## 2. Matriks Keterlacakan WBS (Fase 0, 1, dan 2)

| WBS | ID Temuan | Berkas Terdampak | Perubahan Teknis Terverifikasi | Advisor (Ayling) | Supervisor (Kei) |
|---|---|---|---|---|---|
| **WBS 0.1** | `BUG-01`, `BUG-06` | `src/pages/pos/PosTerminal.jsx` | Mengganti `api.supabase.from('materials').update(...)` dengan `api.adjustStock` (`type: 'SET_STOCK'`) bertenant/ledger; menambah cabang `else` pada `handleProcessCheckout` agar `{ success: false }` selalu memunculkan `showError`. | APPROVED | PASS (0 hit `api.supabase`) |
| **WBS 0.2** | `BUG-05` | `src/services/api.js`, `src/pages/shared/CostControl.jsx` | Mengganti batas statis `${period}-31` menjadi kalkulasi akhir bulan dinamis (`getMonthEndYmd`) agar kueri PostgreSQL dan filter input tanggal aman di bulan 28/29/30/31 hari. | APPROVED | PASS (4/4 uji tanggal, 0 hit `${period}-31`) |
| **WBS 0.3** | `BUG-02`, `BUG-03`, `BUG-04` | `src/pages/shared/Purchasing.jsx`, `src/components/BulkImport.jsx` | Mematikan fuzzy auto-map 50%/70% (hanya exact normalized match); memperbaiki *Register & Retry* agar hanya mengulang baris *missing* tanpa duplikasi keranjang + refresh `api.getMaterials()`; menulis ulang `parseExcelDate` bebas geser WIB dan aman untuk `08/31/2026` maupun `31/08/2026`. | APPROVED | PASS (6/6 uji `parseExcelDate`, 0 hit `fuzzy-low`/`fuzzy-high`) |
| **WBS 1.1** | `BUG-08` | `src/services/api.js`, `supabase/migrations/20261129_v6_0_integrity_hardening.sql` | Mengubah `deleteRecipe` menjadi soft-delete (`deleted_at`) tanpa menghapus `pos_order_items` / `pos_transaction_items`; menyaring `!r.deleted_at` di `getRecipes`. | APPROVED | PASS (0 delete ke `pos_order_items`) |
| **WBS 1.2** | `BUG-09` | `src/pages/shared/Purchasing.jsx` | Mengganti `Promise.all` pada `handleFinalSavePurchases` dengan `Promise.allSettled`; mengeluarkan hanya item sukses dari keranjang dan mempertahankan item gagal untuk retry aman. | APPROVED | PASS (isolasi partial failure terverifikasi) |
| **WBS 1.3** | `BUG-13` + Bonus Bug | `src/services/api.js` (`getPOSOrders`) | Memperbaiki `ReferenceError: locationFilter is not defined`, menambah `.order('created_at', { ascending: false })` dan paginasi `.range()` (default 200, maks 1000). | APPROVED | PASS (bounded query terverifikasi) |
| **WBS 1.4** | `BUG-15`, `BUG-16` | `src/services/api.js`, `supabase/migrations/20261129_v6_0_integrity_hardening.sql` | Menambahkan helper `todayWIB()` (`UTC+7` deterministik bebas variasi ICU browser) & `getMonthEndYmd()`, mengganti 6 pemakaian `toISOString().split('T')[0]`, serta membaca/menyimpan `overhead_pct` dinamis dari tabel `tenants` (fallback `0.05`). | APPROVED | PASS (6/6 uji `todayWIB`, 0 hit `toISOString().split('T')[0]`) |
| **WBS 1.5** | `SEC-05` | `src/components/BulkImport.jsx` | Menambahkan batas 5.000 baris / 60 kolom serta sanitasi kunci prototype-pollution (`__proto__`, `constructor`, `prototype`) sebelum pemetaan baris Excel. | APPROVED | PASS (`FORBIDDEN_KEYS` & row cap terverifikasi) |
| **WBS 1.6** | Refactor Modular | `src/services/api.js`, `src/pages/shared/Purchasing.jsx`, `src/components/BulkImport.jsx` | Memecah 5 fungsi berisiko tinggi/sedang menjadi 14 helper murni sehingga **25/25 fungsi (100%)** berada di kategori Risiko Rendah (`V(G) <= 10`). | APPROVED | PASS (`25/25` fungsi `V(G) <= 10`) |
| **WBS 2.1** | Anti-AI-Slop Landing | `src/pages/landing/NewLandingPage.tsx` | Menghapus 6 URL gambar eksternal `aida-public` yang rusak, 6 blob `blur-3xl`/`blur-md`, 2 kartu kaca miring `rotate-3`, metrik klaim fiktif (`Rp 2.4 Miliar+`, `200+ Pemilik`, `37.2%`, `A+ Profit Score`), dan testimoni fiktif (`Rina Sari`, `Budi Harsono`); menggantinya dengan pratinjau alur operasional mandiri, strip kapabilitas nyata, dan matriks 5 peran Barventis. | APPROVED | PASS (0 hit `aida-public`, `Rina`, `2.4 Miliar`, `blur-3xl`) |
| **WBS 2.2** | Flat Crisp Surface | `src/index.css`, `src/pages/landing/NewLanding.css` | Merefaktor token `.glass-card` menjadi permukaan datar berbingkai `1px solid` tanpa `backdrop-filter: blur`, meningkatkan keterbacaan dan performa di 135+ elemen lintas 15 halaman operasional. | APPROVED | PASS (0 `backdrop-filter: blur` pada `.glass-card`) |

---

## 3. Laporan White-Box Cyclomatic Complexity `V(G)` (Supervisor Kei)

Pengukuran dilakukan secara objektif dengan menelusuri AST `@babel/parser` untuk setiap titik keputusan (`IfStatement`, `ConditionalExpression`, `For*`, `While*`, `SwitchCase`, `CatchClause`, `&&`, `||`, `??`).

| No | Nama Fungsi | Berkas | `V(G)` Sebelum | `V(G)` Sesudah | Kategori McCabe |
|---:|---|---|---:|---:|---|
| 1 | `getMonthlyStockAverageFromRealData` | `src/services/api.js` | 32 | **7** | Rendah (PASS) |
| 2 | `updateTenantSettings` | `src/services/api.js` | 22 | **10** | Rendah (PASS) |
| 3 | `handleFinalSavePurchases` | `src/pages/shared/Purchasing.jsx` | 21 | **6** | Rendah (PASS) |
| 4 | `handleRegisterAndRetry` | `src/components/BulkImport.jsx` | 13 | **8** | Rendah (PASS) |
| 5 | `getRecipes` | `src/services/api.js` | 13 | **5** | Rendah (PASS) |
| 6 | `handleProcessCheckout` | `src/pages/pos/PosTerminal.jsx` | 10 | **10** | Rendah (PASS) |
| 7 | `getPOSOrders` | `src/services/api.js` | 10 | **10** | Rendah (PASS) |
| 8 | `deleteRecipe` | `src/services/api.js` | 8 | **8** | Rendah (PASS) |
| 9 | `handleUpdateStockManual` | `src/pages/pos/PosTerminal.jsx` | 6 | **6** | Rendah (PASS) |
| 10 | `getMonthEndYmd` | `src/services/api.js` | 5 | **5** | Rendah (PASS) |
| 11 | `todayWIB` | `src/services/api.js` | 3 | **3** | Rendah (PASS) |
| 12–25 | 14 Helper Murni Baru (`extractValidUsageTx`, `aggregateMonthlyUsage`, `resolveUsageMetrics`, `buildMonthlyStockReference`, `normalizeRecipeIngredient`, `normalizeRecipeRow`, `parseOptionalInt`, `buildTenantSettingsPayload`, `resolveOverheadPct`, `isInvalidPurchaseCartItem`, `buildPurchaseEntryPayload`, `summarizePurchaseBatch`, `normalizeMaterialKey`, `collectRetryMissingRows`) | `api.js`, `Purchasing.jsx`, `BulkImport.jsx` | — | **2–10** | Rendah (PASS) |

**Hasil Akhir Gerbang AST:** `157/157` berkas sumber (`src/**/*.{js,jsx,ts,tsx}`) lolos parsing `@babel/parser` dengan **0 syntax error**.

---

## 4. Runbook Deployment & Migrasi (Produksi)

1. **Jalankan Migrasi SQL di Supabase SQL Editor (Idempotent):**
   Eksekusi berkas `20261129_v6_0_integrity_hardening.sql` untuk menambahkan kolom `recipes.deleted_at`, indeks parsial `idx_recipes_active_tenant_branch`, dan kolom `tenants.overhead_pct`.
2. **Opsional — Upgrade Paket `xlsx` di Mesin Lokal / CI (`SEC-05`):**
   Karena lingkungan sandbox VM tidak memiliki akses internet untuk `npm install`, jalankan satu perintah berikut di repositori lokal sebelum `git push` ke Vercel:
   ```bash
   npm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
   ```
3. **Verifikasi Build & Deploy Vercel:**
   ```bash
   npm run build
   ```
   Pastikan `vite build` dan bundling `dist/server.cjs` selesai tanpa error, lalu deploy cabang `main` ke Vercel.
