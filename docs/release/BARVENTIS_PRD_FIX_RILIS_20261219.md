# PRD: Perbaikan Rilis Barventis pasca-Retest P0 (19 Des 2026)

| | |
|---|---|
| Versi dokumen | 1.0 (19 Des 2026) |
| Basis kode | Build staging `ecb2d28` (identik dengan `Barventis-main_1.zip` yang diunggah) |
| Sumber kebutuhan | `BARVENTIS_RETEST_P0_LINTAS_ROLE_20261219.md` (temuan F-1..F-7, observasi O-a..O-f, BLOCKED) |
| Rencana teknis | `BARVENTIS_BLUEPRINT_FIX_SISTEM_20261219.md` |
| Keputusan rilis | Go live atas perintah Owner pada 19 Des 2026 (lihat bagian 13: yang terbukti dan risiko yang masih terbuka). Gerbang G1 penuh, G3 dan sign-off **belum** terpenuhi |

## 1. Latar belakang

Retest P0 lintas role di staging menemukan 3 FAIL, 3 PARTIAL, dan 11 BLOCKED dari 52 langkah. Defect yang dapat dibuktikan dari kode dan data: jejak audit transfer antar cabang kosong, laporan Owner menghitung perpindahan stok sebagai biaya, nilai mutasi memakai harga terakhir bukan WAC, form terima menampilkan "Bahan" dan satuan "-", daftar Audit Trail tidak kronologis, dan hasil HPP negatif disembunyikan sebagai Rp0.

## 2. Tujuan

1. Setiap kirim dan terima antar cabang meninggalkan satu jejak audit yang dapat dicari.
2. Angka "Pengeluaran aktual" Owner mencerminkan biaya pemakaian, bukan perpindahan persediaan antar gudang.
3. Nilai persediaan yang berpindah antar cabang konsisten dengan WAC dan seimbang antara OUT dan IN.
4. Cabang penerima selalu melihat nama dan satuan bahan yang diterima.
5. Audit Trail menampilkan entri terbaru lebih dulu.
6. Pengguna Cost Control tahu saat hasil rumus HPP negatif, bukan melihat Rp0 tanpa penjelasan.

## 3. Bukan tujuan

- Mengubah data transaksi yang sudah ada. Migrasi hanya menambah kolom, mengisi snapshot nama/satuan, dan mengganti tiga fungsi (bagian 13 mencatat penerapannya).
- Mengubah rumus HPP, aturan closing, FEFO, atau konversi satuan.
- Memperbaiki F-1, F-5, F-6, O-a, O-b, O-e, O-f (butuh diagnosis atau keputusan; lihat bagian 6 dan 8).
- Membuka kasus BLOCKED (butuh akun, fixture, atau gerbang G3 dari pemilik sistem).

## 4. Role terdampak

| Role | Dampak |
|---|---|
| Central | Dispatch menghasilkan audit dan nilai WAC |
| Head Bar / Bar | Form terima menampilkan nama dan satuan; IN bernilai WAC |
| Owner | Angka "Pengeluaran aktual" berubah (bagian 7); Audit Trail berurutan |
| Cost Controller / Owner | Peringatan HPP negatif di Cost Control |
| Purchasing | Tidak terdampak |
| Superadmin | Audit Trail superadmin ikut berurutan |

## 5. Persyaratan fungsional

| ID | Persyaratan | Kriteria penerimaan |
|---|---|---|
| FR-1 | Dispatch menulis satu audit `INTER_BRANCH_DISPATCH`; receive menulis satu `INTER_BRANCH_RECEIVE` | Setelah satu dispatch+receive, `audit_logs` memuat tepat dua entri baru dengan `target_id` = id IBT dan `actor_name` pelaku. Dispatch ulang untuk permintaan yang sama dan receive ulang tidak menambah entri maupun transaksi |
| FR-2 | Baris kiriman menyimpan snapshot `material_name`, `unit`, `unit_cost` | Bar BSD melihat nama dan satuan pada form terima walau baris `materials` Central tidak terbaca. Kiriman lama terisi lewat backfill |
| FR-3 | OUT dispatch bernilai `qty × WAC CENTRAL` (fallback harga terakhir, lalu 0); IN penerimaan bernilai `qty_diterima × biaya satuan OUT`; `unit_cost_snapshot` terisi | Contoh MAT-5790 (WAC Rp9, harga terakhir Rp17): dispatch 1 unit → OUT Rp9, IN Rp9 |
| FR-4 | "Pengeluaran aktual" Owner (SQL dan sisi klien) mengabaikan OUT `source_module = 'inter_branch_dispatch'` | Cabang Central tanpa pemakaian tidak lagi menampilkan nilai mutasi sebagai pengeluaran; "satu cabang" dan "Semua Cabang" tetap saling cocok |
| FR-5 | Query audit mengurutkan `created_at` menurun lalu `id` menurun | Entri terbaru berada di halaman pertama; total dan isi tidak berubah |
| FR-6 | Cost Control menampilkan peringatan saat Stok Awal + Belanja − Stok Akhir < 0 | Peringatan menyebut nilai kekurangannya; tidak muncul saat hasil ≥ 0; angka HPP tidak berubah |

## 6. Keputusan produk

**Diterapkan sebagai default (butuh persetujuan Owner produk; mudah dibalik, lihat bagian 10):**

| Keputusan | Pilihan yang diterapkan | Alasan |
|---|---|---|
| F-3: apakah mutasi Central → cabang termasuk biaya | **Tidak.** Mutasi memindahkan persediaan; biaya terjadi saat cabang memakainya | Dengan aturan lama, Central Rp209.785 seluruhnya mutasi dihitung sebagai biaya, sehingga biaya terhitung ganda begitu cabang memakainya |
| F-4: dasar nilai mutasi | **WAC lokasi sumber**, fallback harga terakhir | Konsisten dengan penerimaan PO yang sudah memperbarui WAC (Rp9 terbukti benar pada retest) |

**Belum diputuskan (tidak diubah):**

| Butir | Pertanyaan untuk pemilik | Opsi |
|---|---|---|
| F-5 | Foto pengirim pada dispatch wajib atau opsional? | Wajib / opsional / tidak perlu |
| F-6 | Waste pada penerimaan PO mengurangi stok masuk? | Stok masuk = diterima − waste, waste jadi transaksi `WASTE`; atau stok masuk = diterima, waste dicatat terpisah |
| O-b | Satu sumber kebenaran status PO ditolak | `workflow_status = CLOSED_REJECTED` sebagai acuan |
| O-a | Kolom Stock Ledger per role | Tampilkan WAC vs harga terakhir; kolom stok sesuai lokasi role |

## 7. Dampak pada angka laporan

- **Berlaku ke belakang.** Pengecualian memakai `source_module`, jadi periode lama yang memuat dispatch ikut berubah. Pada data retest, "Pengeluaran aktual" Semua Cabang Desember (Rp269.085) turun sebesar OUT dispatch Central (Rp209.785), lalu Central jatuh ke dasar belanja (PURCHASE_IN Central pada periode itu). Angka akhir harus dihitung ulang dari ledger, bukan dari dokumen ini.
- Transaksi lama **tidak diubah**: OUT/IN lama tetap bernilai harga terakhir. Hanya kiriman baru yang bernilai WAC. Selisih nilai antara kiriman lama dan baru adalah akibat yang diterima.
- Beri tahu Owner dan Cost Controller sebelum migrasi dijalankan agar angka sebelum/sesudah dapat dibandingkan.

## 8. Persyaratan non-fungsional

- **Keamanan:** fungsi tetap `SECURITY DEFINER` dengan `search_path` terkunci, `REVOKE` dari `PUBLIC, anon`, `GRANT` ke `authenticated`. Aturan akses dan RLS tidak diubah. Tidak ada kata sandi, token, atau data pelanggan di dokumen dan kode.
- **Kompatibilitas data:** semua kolom baru nullable; backfill tidak menyentuh `qty_*`, `material_id`, `transfer_id`. UI menangani baris tanpa snapshot.
- **Idempotensi:** retry dispatch/receive tetap mengembalikan hasil yang sama tanpa posting atau audit kedua.
- **Performa:** satu `SELECT` tambahan per baris dispatch (pencarian `tenant, material, location`; indeks unik dibuat di migrasi v13); satu `INSERT` audit per kiriman.
- **Observabilitas:** aksi audit baru `INTER_BRANCH_DISPATCH` dan `INTER_BRANCH_RECEIVE`.

## 9. Kriteria keluar dan retest

Perbaikan dianggap terbukti hanya setelah migrasi dijalankan di **staging** dan langkah berikut lulus (detail di Blueprint, "Peta retest"): FR-1 (dua entri audit, tanpa duplikat saat retry), FR-2 (form terima terisi), FR-3 (OUT/IN Rp9), FR-4 (Owner sebelum/sesudah), FR-5 (entri terbaru di halaman 1), FR-6 (peringatan tampil pada BSD Desember).

Yang sudah terbukti pada pekerjaan ini:

- `npm test`: 35 berkas / 426 tes lulus (408 sebelumnya + 18 baru). Tes baru gagal terhadap `api.js` lama (dicek), jadi bukan tes kosong.
- `eslint` pada berkas yang diubah: 0 error; 34 peringatan, jumlah sama dengan sebelum perubahan. `npm run build` berhasil.
- Parser PostgreSQL asli (`pglast`) menerima seluruh migrasi dan tiga badan PL/pgSQL-nya.
- **Eksekusi nyata di PostgreSQL 16 lokal** (`supabase/tests/retest-p0-ibt/run.sh`, skema minimal, bukan skema Supabase): 26 asersi lulus. Mencakup WAC 9 vs harga terakhir 17, fallback harga saat WAC kosong/0, snapshot dan backfill, satu audit per kiriman, retry dispatch dan receive tanpa efek ganda, penolakan peran lain, kiriman dengan varians, dan laporan Owner (Rp162 dengan fungsi baru vs Rp249 dengan fungsi lama pada data uji yang sama). Migrasi juga dijalankan dua kali tanpa error.
- **Belum terbukti:** tampilan di browser untuk F-7 (form terima) dan F-3 sisi klien pada akun asli, dan alur penerimaan dengan foto bukti asli. Lihat bagian 13 untuk apa yang sudah dibuktikan langsung di database Supabase.

Gerbang rilis lain (G1 lintas role penuh, G3 restore, sign-off) tidak berubah dan tetap menahan GO.

## 10. Risiko dan mitigasi

| Risiko | Mitigasi |
|---|---|
| Skema hosted berbeda dari skema minimal harness (RLS, trigger, fungsi bantu asli) | Jalankan lebih dulu di staging dalam transaksi (`BEGIN/COMMIT` sudah ada); ambil Backup JSON Owner sebelum menjalankan; cek `\df+` hasilnya |
| Angka Owner berubah dan mengejutkan pengguna | Komunikasikan bagian 7; catat angka sebelum migrasi |
| Keputusan default F-3/F-4 ditolak | Rollback: jalankan ulang definisi lama dari `20261213000000_central_flow_readiness.sql`, `20261211000001_internal_roles_po_and_receipts.sql`, dan `20261214010600_owner_dashboard_finance.sql`; kolom baru boleh dibiarkan |
| Klien baru dipasang sebelum migrasi | Aman: UI jatuh ke relasi `materials`; helper Owner bekerja dengan atau tanpa `source_module` di data lama |
| Migrasi dijalankan sebelum klien | Aman: kolom baru tidak dipakai klien lama |

## 11. Rencana rilis

1. Backup JSON Owner dan catat angka dashboard Desember (sebelum).
2. Jalankan migrasi `20261219000000_...sql` di **staging** (SQL Editor atau CLI migrasi proyek).
3. Commit berkas rilis ini, lalu perbarui `public/barventis-release.json`: isi `source_revision` dengan hash commit hasil Anda (saya tidak mengubahnya karena hash itu baru ada setelah Anda commit; nilai sekarang `ecb2d28…` adalah build lama) dan tambahkan `"20261219000000"` ke `required_application_migrations` (formatnya awalan versi migrasi, mis. `"20261214011020"`). Deploy klien ke staging.
4. Retest langkah bagian 9; catat bukti.
5. Produksi hanya setelah gerbang G1, G3 dan sign-off dipenuhi.

## 12. Keterlacakan

| Temuan | Persyaratan | Berkas utama | Tes |
|---|---|---|---|
| F-2 | FR-1 | migrasi (dispatch, receive) | `retestP0Fixes.test.js` › F-2 |
| F-7 | FR-2 | migrasi, `transferItemLabel.js`, `InterBranchTransfer.jsx` | › F-7 |
| F-4 | FR-3 | migrasi | › F-4 |
| F-3 | FR-4 | migrasi, `ownerPeriodMetrics.js`, `Dashboard.jsx`, `api.js` | › F-3 |
| O-d | FR-5 | `api.js` | › O-d |
| O-c | FR-6 | `hppFormula.js`, `CostControl.jsx` | › O-c |
| F-1, F-5, F-6, O-a, O-b, O-e, O-f | belum ada | lihat Blueprint Task 7–10 | - |
| BLOCKED | belum ada | lihat Blueprint Task 11 | - |

## 13. Status eksekusi (19 Des 2026)

| Langkah | Hasil |
|---|---|
| Definisi fungsi live dibaca sebelum migrasi | Identik dengan definisi di migrasi lama; disimpan sebagai `supabase/rollback/20261219000000_rollback_ibt_audit_wac_owner_expense.sql` (lolos parser PostgreSQL) |
| Migrasi diterapkan ke project Supabase `nooqzgaagmiaykxjqoaj` ("Barventis", dipakai Vercel `barventis-v2`) | Berhasil, tercatat di `schema_migrations` sebagai `20261219000000_fix_retest_p0_ibt_audit_wac_owner_expense` |
| Verifikasi live (baca saja) | Tiga fungsi memuat audit, WAC dan filter Owner; `anon` tidak bisa mengeksekusi, `authenticated` bisa; kolom snapshot ada; backfill 10 dari 10 baris terisi; 10 OUT mutasi lama (Rp209.785) tidak berubah |
| Uji fungsional pada data asli dalam transaksi yang dibatalkan (tanpa jejak) | 9 asersi lulus: dispatch MAT-5790 bernilai WAC Rp9 (bukan Rp17), snapshot item terisi, saldo Central 3 → 2, satu audit dispatch, receive RECEIVED dengan IN Rp9, satu audit receive, retry receive tanpa efek, Head Bar ditolak dispatch (42501), laporan Owner Des 2026 Rp56.038 cocok dengan hitungan independen tanpa OUT mutasi. Sesudahnya saldo, jumlah kiriman, audit dan objek bukti kembali seperti semula |
| Build Vercel dari kode baru | Preview untuk `9ca9239` sukses |
| Advisor keamanan Supabase | Satu temuan menyebut objek yang diubah: fungsi `SECURITY DEFINER` dapat dieksekusi `authenticated`. Disengaja dan sama dengan sebelumnya (akses dijaga di dalam fungsi) |

Angka Owner yang berubah akibat F-3: sebelum migrasi OUT mutasi Rp209.785 (10 transaksi) ikut dihitung sebagai pengeluaran; sesudahnya tidak. Nilai pasti per periode dihitung dari ledger oleh fungsi.

**Risiko yang masih terbuka saat go live** (tidak dibuktikan di sini): F-1 (saldo/ledger Central basi, penyebab belum diketahui), F-5, F-6, O-a, O-b, O-e, O-f, kasus BLOCKED (Superadmin, Bar Kasuna, closing, ESB, restore G3), dan keputusan default F-3/F-4 yang belum Anda konfirmasi secara tertulis. Jika F-3/F-4 ditolak, jalankan berkas rollback di atas.

## 14. Pembaruan 20–21 Des 2026

Keputusan pemilik atas F-3/F-4 (disetujui), F-5, F-6, O-a, O-b, O-e, temuan keamanan S-1/S-1b/S-2/S-3, temuan F-8..F-13, dan lima migrasi lanjutan (`20261220000000`, `20261221000000` sampai `20261221000003`, sudah live) dicatat di `BARVENTIS_STATUS_EKSEKUSI_20261221.md`. Risiko F-3/F-4 pada bagian 13 tidak lagi terbuka: keduanya disetujui dan terbukti pada alur baru. F-1, O-c, O-f, ESB, closing, restore (G3) dan Superadmin tetap terbuka.
