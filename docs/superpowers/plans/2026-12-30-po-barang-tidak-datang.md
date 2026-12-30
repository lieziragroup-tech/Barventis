# Barang PO yang Tidak Datang: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Penerima bisa mencatat barang yang tidak datang lalu menerima sisanya.

**Architecture:** Baris PO tetap ada. `invoice_items.qty` berarti jumlah datang (boleh 0 bila ditandai), kolom baru `ordered_qty` menyimpan pesanan dan diisi oleh fungsi database saat PO diperiksa. Fungsi penerimaan melewati baris 0.

**Tech Stack:** PostgreSQL (Supabase), React 19, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-30-po-barang-tidak-datang-design.md` (pendekatan A, disetujui 30 Des).

## Global Constraints

- Tidak ada tulis atau DDL ke database live dan tidak ada push ke `main` tanpa persetujuan pemilik.
- Teks untuk pengguna dalam Bahasa Indonesia, tanpa em-dash.
- Angka 0 hanya sah dengan tanda `not_arrived` dan status On Checked. Minimal satu barang datang.
- Definisi fungsi database yang diubah disalin persis dari live (md5 cocok), lalu diubah hanya pada baris yang perlu.

## Review Focus

1. Angka 0 atau kolom kosong tanpa centang: ditolak, nama barang disebut (Task 2, 3).
2. Centang lalu batal centang sebelum simpan: jumlah kembali ke angka pesanan (Task 3).
3. Barang tidak datang yang tidak punya padanan di gudang Central: penerimaan tetap jalan (Task 1).
4. Simpan dari tab lama tanpa tanda `not_arrived`: ditolak, data utuh (Task 1).
5. Semua barang dicentang: tombol simpan mati, pesan mengarahkan ke Reject (Task 3).

---

### Task 1: Database

**Files:**
- Create: `supabase/migrations/20261230000009_po_item_not_arrived.sql`
- Create: `supabase/rollback/20261230000009_rollback_po_item_not_arrived.sql`
- Create: `supabase/tests/po-not-arrived/{01_seed.sql,02_check.sql,run.sh}`

**Interfaces:**
- Produces: kolom `invoice_items.ordered_qty numeric`; item `p_items` boleh membawa `not_arrived: true`.
- Pesan tolak: `Jumlah barang PO harus lebih dari 0.`, `Minimal satu barang harus datang. Bila tidak ada, pilih Reject.`, Central tetap `Qty atau harga item PO tidak valid.`

- [ ] **Step 1:** Tulis harness. Kasus: Resto (tandai tidak datang, kurang sebagian, 0 tanpa tanda, semua 0, simpan dua kali, batal centang, PO belum On Checked, cabang lain), Central (sama, lewat `check_central_purchase_order_v16`), penerimaan (hanya baris di atas 0 yang tercatat, total benar), constraint (0 tanpa `ordered_qty` ditolak), view Central memuat `ordered_qty`, rollback (berhasil bila tidak ada baris 0, berhenti bila ada).
- [ ] **Step 2:** Jalankan `PSQL="runuser -u postgres -- psql" bash supabase/tests/po-not-arrived/run.sh`. Harus GAGAL karena migrasi belum ada.
- [ ] **Step 3:** Tulis migrasi (kolom, constraint, `replace_po_items_v1`, `check_central_purchase_order_v16`, `atomic_receive_invoice_wac_v3`, `receive_purchase_order_v15`) dan rollback.
- [ ] **Step 4:** Jalankan lagi: SEMUA LULUS, termasuk 02_check milik `replace-po-items` di atas migrasi baru. Jalankan juga harness `purchasing-cross-branch`.
- [ ] **Step 5:** Commit.

### Task 2: Aturan jumlah dan label

**Files:**
- Modify: `src/services/costUtils.js`
- Test: `src/services/__tests__/poNotArrived.test.js`

**Interfaces:**
- Produces: `poItemQtyError(items: {item_name, qty, not_arrived?}[]): string|null`
- Produces: `poReceivedLabel(item: {qty, ordered_qty?}): string`

- [ ] **Step 1:** Tes: 0 bertanda lolos; 0 tanpa tanda menyebut nama; semua bertanda menghasilkan `Minimal satu barang harus datang. Bila tidak ada, tutup checklist lalu pilih Reject.`; label: tanpa `ordered_qty` = `"6"`, qty 0 = `"Tidak datang"`, 3 dari 5 = `"3 (kurang 2)"`, 2.7 dari 3 = `"2.7 (kurang 0.3)"`.
- [ ] **Step 2:** `npx vitest run poNotArrived` gagal.
- [ ] **Step 3:** Implementasi.
- [ ] **Step 4:** Lulus, lalu commit bersama Task 3.

### Task 3: Checklist dan pengiriman tanda

**Files:**
- Modify: `src/components/procurement/PoReceiptCheckModal.jsx`
- Modify: `src/services/api.js` (`replacePoInvoiceItems`, `updateCentralPoReceipt`)
- Test: `src/components/procurement/__tests__/poZeroQty.test.jsx`, `src/services/__tests__/poReviewSaveErrors.test.js`

**Interfaces:**
- Consumes: `poItemQtyError`.
- Produces: payload `items[i] = {..., qty, unit_price, not_arrived}`; `not_arrived` hanya dikirim bila `true`.

- [ ] **Step 1:** Tes komponen: centang `Tidak datang` pada satu barang mengunci jumlah di 0 dan tombol simpan tetap hidup; payload `onSaveAndClose` memuat `qty: 0, not_arrived: true`; batal centang mengembalikan angka pesanan; semua dicentang mematikan tombol; PO dengan `qty: 0, ordered_qty: 2` terbuka dalam keadaan tercentang dengan Qty PO 2.
- [ ] **Step 2:** Tes api: `replace_po_items_v1` dan `check_central_purchase_order_v17` menerima `not_arrived: true`.
- [ ] **Step 3:** Jalankan, gagal.
- [ ] **Step 4:** Implementasi. Ganti kalimat lama "belum bisa dicatat" dengan petunjuk mencentang.
- [ ] **Step 5:** Lulus, commit.

### Task 4: Tampilan dan riwayat harga

**Files:**
- Modify: `src/services/api.js` (dua pemetaan daftar PO, `getLatestInvoiceMaterialPrices`, `syncMarketListPricesFromInvoice`)
- Modify: `src/pages/shared/Invoicing.jsx` (detail, cetak, ekspor)
- Test: `src/services/__tests__/poNotArrived.test.js`

**Interfaces:**
- Consumes: `poReceivedLabel`.
- Produces: `items[i].ordered_qty: number|null`.

- [ ] **Step 1:** Tes: daftar PO membawa `ordered_qty`; riwayat harga melewati baris qty 0 (kedua fungsi).
- [ ] **Step 2:** Gagal, implementasi, lulus.
- [ ] **Step 3:** Cetakan PO menampilkan kolom Dipesan dan Datang hanya bila ada `ordered_qty`; detail PO memakai satu kolom Datang dengan "dipesan N" di bawahnya bila berbeda (diubah saat cek layar: kolom terpisah memotong Subtotal); ekspor menyebut angka pesanan.
- [ ] **Step 4:** Commit.

### Task 5: Gerbang

- [ ] `npm test`, `npm run lint` (tanpa peringatan baru), `npm run build`.
- [ ] Cek layar dengan aplikasi lokal dan tulisan diblokir.
- [ ] Perbarui status spec, scan rahasia dan em-dash, commit, push branch kerja.
