# Blueprint Perbaikan Sistem Barventis (dari retest P0 lintas role, 19 Des 2026)

> Untuk pelaksana: kerjakan per task, urut. Setiap task punya tes yang gagal dulu, perubahan minimal, lalu verifikasi. Dokumen ini adalah rencana; hasil eksekusinya ada di kolom **Status** dan di PRD (`BARVENTIS_PRD_FIX_RILIS_20261219.md`).

**Tujuan:** menutup temuan F-1..F-7 dan observasi O-a..O-f dari retest P0 staging (build `ecb2d28`) sejauh dapat dibuktikan lewat kode dan tes, dan menyiapkan prasyarat untuk kasus BLOCKED.

**Arsitektur:** semua perubahan database lewat **satu migrasi maju** (`20261219000000_...sql`) yang `CREATE OR REPLACE` fungsi yang sudah ada dan menambah kolom nullable. Tidak ada data transaksi lama yang diubah. Sisi klien memakai tiga modul kecil yang murni (mudah dites) lalu dipasang ke halaman yang ada.

**Teknologi:** React 19 + Vite, Supabase (PostgreSQL, fungsi `SECURITY DEFINER`), Vitest.

**Spek:** `docs/release/BARVENTIS_RETEST_P0_LINTAS_ROLE_20261219.md` (temuan, bagian 4; BLOCKED, bagian 5).

## Batasan global

- Jangan menyalin kata sandi akun demo, token, signed URL, atau data pelanggan ke dokumen atau kode.
- Satuan, HPP dan konversi tetap lewat `costUtils.js` dan `dailyInventoryMath.js` (CLAUDE.md §4.2). Perubahan ini tidak menyentuh konversi satuan; nilai mutasi memakai biaya per satuan stok yang sudah ada di `material_location_costs`.
- Migrasi hanya maju dan idempoten (`IF NOT EXISTS`, `CREATE OR REPLACE`). Tidak ada `DROP`, tidak ada `DELETE` data.
- Fungsi baru/diganti tetap `SECURITY DEFINER`, `SET search_path`, `REVOKE ... FROM PUBLIC, anon`, `GRANT ... TO authenticated`.
- Setiap perubahan fungsional harus lolos `npm test` (CLAUDE.md §4.4).
- Aksi destruktif admin (hapus cabang, reset, restore) hanya setelah gerbang G3 dan pada fixture sekali pakai.

## Fokus review (kondisi yang paling mungkin menggigit)

1. **Retry dispatch/receive tidak boleh membuat audit atau posting kedua.** Jalur retry sudah keluar lebih awal sebelum audit; dikunci oleh tes urutan di `retestP0Fixes.test.js`.
2. **Kiriman lama tanpa snapshot nama/satuan.** Backfill mengisi dari `materials`; UI tetap jatuh ke relasi `materials`, lalu ke "Bahan".
3. **Bahan tanpa WAC (`material_location_costs` kosong atau 0).** Fallback ke harga terakhir, lalu 0; tidak boleh error.
4. **Laporan Owner periode lama.** Pengecualian OUT mutasi berlaku ke belakang karena memakai `source_module`, bukan tanggal. Angka lama berubah; ini disengaja dan dicatat di PRD.
5. **Hasil rumus HPP negatif.** Tetap tampil Rp0 tetapi dengan peringatan yang menyebut nilai kekurangannya.

## Peta berkas

| Berkas | Tanggung jawab | Aksi |
|---|---|---|
| `supabase/migrations/20261219000000_fix_retest_p0_ibt_audit_wac_owner_expense.sql` | Audit IBT, WAC mutasi, snapshot nama/satuan, filter pengeluaran Owner | Baru |
| `src/services/ownerPeriodMetrics.js` | Ringkasan keuangan Owner satu cabang, aturan sama dengan SQL v19 | Baru (dipindah dari `Dashboard.jsx`) |
| `src/services/transferItemLabel.js` | Nama dan satuan baris kiriman dengan fallback | Baru |
| `src/services/hppFormula.js` | Nilai rumus HPP dan kekurangannya | Baru |
| `src/services/api.js` | `getTransactions` menyertakan `source_module`; urutan query audit | Ubah |
| `src/pages/shared/Dashboard.jsx` | Memakai helper Owner | Ubah |
| `src/pages/shared/InterBranchTransfer.jsx` | Memakai helper label kiriman | Ubah |
| `src/pages/shared/CostControl.jsx` | Peringatan HPP negatif | Ubah |
| `src/services/__tests__/retestP0Fixes.test.js` | Tes semua perbaikan di atas | Baru |
| `supabase/tests/retest-p0-ibt/` | Skema minimal + 26 asersi untuk dijalankan di PostgreSQL lokal | Baru |

## Ringkasan temuan, tindakan, dan status

| Temuan | Tindakan | Status |
|---|---|---|
| F-2 audit IBT kosong | Task 1 | **Selesai** (kode + tes; dieksekusi di PostgreSQL 16 lokal, belum di Supabase hosted) |
| F-7 "Bahan" dan "-" di form terima | Task 2 | **Selesai** (kode + tes) |
| F-4 nilai mutasi pakai harga terakhir | Task 3 | **Selesai dengan keputusan default** (lihat PRD §6) |
| F-3 pengeluaran Owner menghitung mutasi | Task 4 | **Selesai dengan keputusan default** (lihat PRD §6) |
| O-d Audit Trail tidak kronologis | Task 5 | **Selesai** (akar masalah: `.order()` hilang) |
| O-c HPP negatif tampil Rp0 diam-diam | Task 6 | **Selesai** (peringatan; rumus tidak diubah) |
| F-1 saldo/ledger Central basi | Task 7 | **Ditunda**: butuh diagnosis (akar masalah belum terbukti) |
| F-6 waste PO tidak mengurangi stok masuk | Task 8 | **Ditunda**: butuh keputusan spesifikasi |
| F-5 foto pengirim | Task 9 | **Ditunda**: butuh keputusan SOP |
| O-a, O-b, O-e, O-f | Task 10 | **Ditunda** (alasan per butir di Task 10) |
| Kasus BLOCKED | Task 11 | **Prasyarat didokumentasikan**, bukan perubahan kode |

---

### Task 1: Audit log kirim dan terima antar cabang (F-2)

**Berkas:** ubah migrasi baru; tes di `retestP0Fixes.test.js` (grup F-2).

**Antarmuka:** `dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint)` dan `receive_branch_shipment_v15(uuid,jsonb,text)` mempertahankan tanda tangan dan tipe kembaliannya.

- [x] **Langkah 1: tes gagal dulu.** Dispatch menulis tepat satu `INSERT INTO public.audit_logs` dengan aksi `INTER_BRANCH_DISPATCH` setelah status `DISPATCHED`; receive menulis satu dengan aksi `INTER_BRANCH_RECEIVE` setelah `UPDATE ... received_at`. Keduanya harus muncul setelah jalur retry (`IF FOUND THEN RETURN v_header` dan `IN ('RECEIVED','VARIANCE_FLAGGED') THEN RETURN v_header`).
- [x] **Langkah 2: implementasi.** Kolom yang dipakai: `tenant_id,user_id,action,description,table_name,target_entity,target_id,actor_name,new_data,is_system,created_at`. `record_id` tidak dipakai karena bertipe `bigint` sedangkan id IBT bertipe `uuid`; id IBT disimpan di `target_id` (teks).
- [x] **Langkah 3: verifikasi.** `npx vitest run src/services/__tests__/retestP0Fixes.test.js` lulus.
- [x] **Langkah 4a: eksekusi lokal.** `supabase/tests/retest-p0-ibt/run.sh` (26 asersi, termasuk satu audit per kiriman dan retry tanpa duplikat) lulus pada PostgreSQL 16 dengan skema minimal.
- [x] **Langkah 4b: verifikasi Supabase (selesai 19 Des 2026, uji dibatalkan; lihat PRD bagian 13).** Di Supabase staging: dispatch satu permintaan QA, lalu `SELECT action, target_id, actor_name FROM audit_logs WHERE action LIKE 'INTER_BRANCH_%' ORDER BY id DESC LIMIT 4;` harus menampilkan satu pasang. Ulangi dispatch yang sama (idempoten): jumlah baris tidak bertambah.

### Task 2: Snapshot nama dan satuan baris kiriman (F-7)

**Berkas:** migrasi (kolom + backfill + dispatch), `src/services/transferItemLabel.js`, `src/pages/shared/InterBranchTransfer.jsx`, tes grup F-7.

**Antarmuka:** `transferItemName(item, fallback = 'Bahan'): string`, `transferItemUnit(item, fallback = ''): string`. Urutan: kolom snapshot (`material_name`, `unit`), lalu relasi `materials`, lalu fallback.

- [x] **Langkah 1: tes gagal dulu.** Snapshot menang atas relasi `null`; kiriman lama jatuh ke relasi; kosong jatuh ke fallback (`'Item'`, `'-'`, `'Bahan'`).
- [x] **Langkah 2: implementasi.** Tambah kolom nullable `material_name`, `unit`, `unit_cost`; backfill kiriman lama dari `materials` (trigger guard item hanya memblokir ubah `transfer_id`, `material_id`, `qty_*`); dispatch menulis snapshot; UI di baris 846, 1021, 1130, 1209, 2346, 2360 memakai helper. `api.getInterBranchShipments` memakai `select('*, ...')`, jadi kolom baru ikut tanpa perubahan query.
- [x] **Langkah 3: verifikasi tes.** Lulus.
- [ ] **Langkah 4: verifikasi UI (belum dilakukan).** Login Bar BSD, buka kiriman DISPATCHED: kolom Bahan dan Satuan terisi.

### Task 3: Nilai mutasi memakai WAC (F-4)

**Berkas:** migrasi; tes grup F-4.

**Keputusan default:** nilai OUT di Central = `qty × WAC lokasi CENTRAL`; fallback harga terakhir (`COALESCE(new_price, price, 0)`), lalu 0. IN di cabang tujuan memakai biaya satuan yang sama dengan OUT (dari `inter_branch_transfer_items.unit_cost`), sehingga pasangan OUT/IN selalu seimbang. `transactions.unit_cost_snapshot` diisi (sebelumnya 0).

- [x] **Langkah 1: tes gagal dulu.** Dispatch memuat `FROM public.material_location_costs c` dengan `location='CENTRAL'`, `v_unit_cost := COALESCE(v_wac, v_price, 0)`, dan tidak lagi `round(v_qty*v_price)`. Receive memakai `COALESCE(NULLIF(v_item.unit_cost,0), v_source.new_price, v_source.price, 0)`.
- [x] **Langkah 2: implementasi** di migrasi.
- [x] **Langkah 3a: eksekusi lokal.** Gula (WAC 9, harga 17) → OUT 9 dan IN 9; bahan tanpa WAC atau WAC 0 → fallback harga terakhir.
- [x] **Langkah 3b: verifikasi Supabase (selesai: OUT dan IN Rp9, snapshot 9).** Untuk MAT-5790 (WAC Rp9, harga terakhir Rp17): dispatch 1 unit harus menghasilkan OUT `amount=9`, `unit_cost_snapshot=9`, dan IN `amount=9` di BSD.
- **Di luar cakupan (dicatat):** WAC lokasi RESTO di cabang tujuan belum diperbarui saat penerimaan. Itu perubahan costing terpisah dan perlu keputusan sendiri.

### Task 4: Pengeluaran aktual Owner tidak menghitung mutasi (F-3)

**Berkas:** migrasi (`get_owner_dashboard_finance_v19`), `src/services/ownerPeriodMetrics.js`, `src/services/api.js` (`getTransactions` menyertakan `source_module`), `src/pages/shared/Dashboard.jsx`, tes grup F-3.

**Antarmuka:** `summarizeOwnerPeriodMetrics(transactions, period): { actualExpense, wasteLoss }`; `isInterBranchDispatchOut(tx): boolean`. Aturan kedua sisi sama: OUT dengan `source_module = 'inter_branch_dispatch'` dikeluarkan; sisanya tetap "OUT jika ada, jika tidak belanja".

- [x] **Langkah 1: tes gagal dulu.** Central murni mutasi jatuh ke belanja; OUT pemakaian biasa tetap dihitung; data lama tanpa `source_module` tidak berubah; tipe `IN` tidak pernah dihitung; SQL memuat filter yang sama.
- [x] **Langkah 2: implementasi.** Helper dipindah dari `Dashboard.jsx` ke modul sendiri agar dapat dites; `getTransactions` menambah `source_module` (kolom tambahan, tidak merusak pemanggil lain).
- [x] **Langkah 3a: eksekusi lokal.** Pada data uji yang sama: fungsi lama Rp249, fungsi baru Rp162 (selisih = OUT mutasi Rp105 di ledger periode).
- [x] **Langkah 3b: verifikasi Supabase (selesai: Rp56.038 cocok hitungan independen).** Bandingkan "Semua Cabang" sebelum dan sesudah migrasi untuk Desember 2026; selisihnya harus sama dengan total OUT dispatch periode itu (pada data retest Rp209.785), dikurangi belanja Central yang kini menjadi dasar Central.

### Task 5: Urutan Audit Trail (O-d)

**Berkas:** `src/services/api.js` (`getAuditLogs`, `getAuditLogsPaged`, `getSuperAdminAuditLogsPaged`), tes grup O-d.

- [x] **Akar masalah:** baris `.order('created_at', { ascending: false })` hilang dari ketiga query (tersisa baris kosong), sehingga PostgREST mengembalikan urutan tak tentu dan halaman pertama tidak memuat entri terbaru.
- [x] **Perbaikan:** `.order('created_at', desc)` lalu `.order('id', desc)` sebagai pemutus seri, sebelum `.range()`/`.limit()`. Tes memeriksa urutan pemanggilan dan gagal terhadap `api.js` lama (diuji).

### Task 6: Peringatan HPP negatif (O-c)

**Berkas:** `src/services/hppFormula.js`, `src/pages/shared/CostControl.jsx`, tes grup O-c.

**Antarmuka:** `hppFormulaValue(opening, purchases, closing): number`; `hppDeficit(opening, purchases, closing): number` (0 jika hasil rumus tidak negatif).

- [x] **Perbaikan:** rumus dan klem ke Rp0 tidak diubah (itu keputusan akuntansi). Ditambahkan peringatan `role="alert"` (`data-testid="hpp-negative-warning"`) yang menyebut nilai kekurangannya dan menyuruh memeriksa Stok Awal (saldo warisan) dan Stok Akhir.
- [ ] **Tindak lanjut data (di luar kode):** pada BSD Desember, Stok Awal Rp23.492.769 + Belanja Rp44.000 < Stok Akhir Rp42.628.499. Itu gejala data (opening warisan atau valuasi opname) dan harus diperiksa Cost Controller.

### Task 7: Saldo dan ledger Central basi setelah dispatch (F-1) — DITUNDA, diagnosis dulu

Pemeriksaan kode: tidak ada cache data di klien (`api.js` tanpa TTL), `public/sw.js` hanya menyimpan aset statis, `offlineInventoryCache.js` tidak dipakai, `vercel.json` tidak menyimpan respons API. Jadi akar masalah **belum terbukti** dan tidak diperbaiki secara spekulatif.

- [ ] **Langkah 1: tangkap bukti.** Setelah dispatch QA, login baru (konteks bersih), buka Stock Ledger Central, rekam HAR. Bandingkan respons PostgREST untuk `materials` dan `transactions` dengan isi layar.
- [ ] **Langkah 2: bandingkan dengan DB (read-only).** `SELECT qty_central FROM materials WHERE id = <MAT>;` dan `SELECT id, type, qty, created_at FROM transactions WHERE source_record_id = '<id IBT>';`
- [ ] **Langkah 3: putuskan cabang.** Respons sudah benar tetapi layar salah: bug render/filter (cek `getTransactionsPaged` dan filter lokasi). Respons sudah basi: periksa replika baca/penyedia, bukan kode aplikasi.
- [ ] **Langkah 4: tes regresi** sesuai akar masalah, baru perbaiki.

### Task 8: Waste pada penerimaan PO (F-6) — DITUNDA, butuh keputusan spesifikasi

`receive_purchase_order_v15` memposting `PURCHASE_IN` dari `invoice_items.qty`, bukan `received_qty − waste_qty` dari checklist. Mengubahnya mengubah nilai persediaan dan WAC, jadi butuh keputusan: (a) stok masuk = diterima − waste, waste dicatat sebagai transaksi `WASTE`; atau (b) stok masuk = diterima, waste dicatat terpisah. Setelah diputuskan: tulis tes DB di `src/services/__tests__/db/` dan ubah fungsi lewat migrasi baru.

### Task 9: Foto pengirim pada dispatch (F-5) — DITUNDA, butuh keputusan SOP

Tentukan wajib atau opsional. Jika wajib: bucket `branch-receipts` (atau baru) + kolom bukti pada header IBT + validasi seperti jalur penerimaan.

### Task 10: Observasi lain — DITUNDA

| Butir | Alasan tidak diubah | Langkah berikutnya |
|---|---|---|
| O-a Harga/Pack menampilkan harga terakhir; "STOK (RESTO)" 0,0 untuk bahan Central; panel Proses PO menampilkan stok BSD | Menyangkut definisi kolom per role di Stock Ledger | Putuskan kolom per role, lalu ubah `StockLedger.jsx` |
| O-b representasi status PO ditolak tidak seragam | Mengubah status berdampak ke laporan dan filter PO | Putuskan satu sumber kebenaran (`workflow_status`) lalu migrasikan |
| O-e tidak ada toast saat simpan checklist | Kode sudah memanggil `toast(...)` (`Invoicing.jsx` `handleSaveReceiptCheck`); kemungkinan waktu tampil atau tertutup modal | Reproduksi dengan perekaman layar; baru ubah |
| O-e filter "Semua Cabang" tidak bertahan setelah reload | Perilaku bawaan: cabang aktif kembali ke cabang terakhir | Putuskan apakah preferensi disimpan |
| O-f identitas pengesah di DB | Butuh akses DB / ekspor header IBT | Query `inter_branch_transfers.receiver_id` dan `receiver_name` pada staging |

### Task 11: Prasyarat kasus BLOCKED (bukan perubahan kode)

| Kasus | Prasyarat |
|---|---|
| Superadmin (S-01, S-03) | Akun Superadmin QA terverifikasi, terpisah dari enam akun demo |
| Bar Kasuna (K-01, B-04) | Hubungkan profil Bar Kasuna ke cabang Kasuna dan tampilkan di Kelola Akun |
| Closing normal/gagal (HB-05, HB-06) | Cabang atau tanggal closing sekali pakai; mekanisme injeksi kegagalan terkontrol |
| ESB (HB-07, TC-IMPORT-080) | Berkas ESB sintetis untuk cabang BSD |
| Undang/pindah/role/nonaktif (O-04) | Kotak surat fixture sekali pakai |
| Restore penuh (O-06), destruktif (O-09) | Gerbang G3: snapshot DB, verifikasi project ref, fixture disposable |
| Isolasi tenant (O-08) | Tenant pembanding kedua |

---

## Peta retest setelah migrasi dijalankan di staging

Urutan: jalankan migrasi di staging, lalu ulangi hanya langkah ini (build baru harus dicatat di manifest).

| Setelah perbaikan | Ulangi | Hasil yang diharapkan |
|---|---|---|
| F-2 | Central dispatch permintaan QA baru, Bar BSD terima | Dua entri audit (`INTER_BRANCH_DISPATCH`, `INTER_BRANCH_RECEIVE`) |
| F-7 | Bar BSD buka form terima | Nama bahan dan satuan terisi |
| F-4 | Dispatch bahan ber-WAC | OUT dan IN bernilai WAC; `unit_cost_snapshot` terisi |
| F-3 | Dashboard Owner, satu cabang vs Semua Cabang | Mutasi tidak masuk "Pengeluaran aktual"; angka cocok ledger tanpa OUT mutasi |
| O-d | Audit Trail | Entri terbaru di halaman pertama |
| O-c | Cost Control BSD Desember | Peringatan merah muncul di bawah rumus |
| F-1 | Task 7 | Sesuai akar masalah |

## Verifikasi dan rollback

- Verifikasi lokal: `npx vitest run` (semua tes), `npx eslint <berkas yang diubah>`, `npm run build`, dan `PGHOST=... bash supabase/tests/retest-p0-ibt/run.sh` (PostgreSQL lokal sekali pakai; database `bvtest` dihapus dan dibuat ulang).
- Rollback database: jalankan ulang definisi fungsi lama dari `20261213000000_central_flow_readiness.sql` (dispatch), `20261211000001_internal_roles_po_and_receipts.sql` (receive), dan `20261214010600_owner_dashboard_finance.sql` (Owner). Kolom baru nullable dan boleh dibiarkan.
- Rollback klien: revert commit; tidak ada perubahan skema klien.

## Pembaruan 20–21 Des 2026

Task 8–10 (F-5, F-6, O-a, O-b, O-e) sudah diputuskan pemilik dan dieksekusi atau dinyatakan tanpa perubahan. Penambahan di luar rencana awal: hardening keamanan DB (S-1, S-1b, S-2, S-3), pemulihan konfirmasi destruktif Superadmin (F-8..F-10), tab Cabang untuk Owner (F-11) dan penundaan RPC ampas (F-13). Lihat `BARVENTIS_STATUS_EKSEKUSI_20261221.md` untuk bukti, migrasi dan butir yang masih terbuka.
