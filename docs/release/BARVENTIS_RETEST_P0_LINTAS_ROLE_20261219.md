# Barventis · Retest P0 lintas role di staging · Requirement vs Actual

**Tanggal** 19 Desember 2026, ±22.30–23.55 WIB (15.30–16.55 UTC)
**Lingkungan** https://barventis-v2.vercel.app (staging), proyek Supabase `nooqzgaagmiaykxjqoaj`
**Build** `ecb2d2878c784067f8224105b2e8d6dcc566a072` (manifest `/barventis-release.json`, purpose `staging-qa`, 14 migrasi)
**Lapisan** Web staging (Chromium headless, satu konteks per akun) dan pembacaan arsip Backup JSON Owner sebagai pembanding ledger. Tidak ada akses SQL langsung dan tidak ada perubahan kode.
**Akun** enam akun demo terverifikasi. Kata sandi tidak ditulis di dokumen ini. Tidak ada akun yang diubah atau dinonaktifkan.
**Keputusan rilis** **NO-GO produksi.** Alasan ada pada bagian "Keputusan rilis".

## 1. Ringkasan

52 langkah diuji atau dicatat: **30 PASS · 3 FAIL · 3 PARTIAL · 11 BLOCKED · 5 NOT RUN**. Hitungan berasal dari tabel pada bagian 3.

| Role | PASS | FAIL | PARTIAL | BLOCKED | NOT RUN |
|---|---|---|---|---|---|
| Lingkungan, login dan guard | 4 | 0 | 0 | 0 | 1 |
| Head Bar BSD | 4 | 0 | 0 | 3 | 1 |
| Head Bar Kasuna | 3 | 0 | 0 | 0 | 0 |
| Central | 7 | 1 | 2 | 0 | 1 |
| Bar BSD | 3 | 1 | 0 | 1 | 0 |
| Purchasing | 5 | 0 | 0 | 0 | 2 |
| Owner | 3 | 1 | 1 | 4 | 0 |
| Superadmin | 1 | 0 | 0 | 2 | 0 |
| Bar Kasuna | 0 | 0 | 0 | 1 | 0 |
| **Total** | **30** | **3** | **3** | **11** | **5** |

Yang terbukti pada staging `ecb2d28`:

- Guard enam role di desktop, termasuk penolakan `/superadmin` untuk semua role yang tersedia.
- Alur transfer Head Bar → Central → Bar: permintaan, dispatch, retry idempoten, penerimaan dengan foto, dan dua sesi. Arsip membuktikan tepat satu OUT dan satu IN untuk `IBT-C2A89C8580DC…`.
- Alur PO Central: Accept memposting satu `PURCHASE_IN` dengan WAC Rp9 yang benar; Close menghasilkan COMPLETED tanpa posting tambahan; Reject dan Close menghasilkan `CLOSED_REJECTED` dengan nol posting; checklist (nota, catatan, foto) bertahan setelah reload.
- Berita Acara Head Bar Kasuna dan BSD stabil pada tiga baris dan tidak bocor antar cabang.
- Backup JSON Owner dapat dibuat, diunduh dan cocok dengan ledger.

Yang gagal atau butuh keputusan: audit IBT tidak tercatat (F-2), tampilan saldo Central basi setelah dispatch (F-1), Owner menghitung perpindahan antar-cabang sebagai pengeluaran (F-3), nilai OUT dispatch memakai harga terakhir, bukan WAC (F-4). Detail pada bagian 4.

## 2. Hal yang perlu diketahui sebelum membaca hasil

1. **Penerimaan PO 004 tanpa snapshot sebelum.** Skrip pemeriksaan saya menekan "Terima Barang" pada INV-20261213-004 sebelum saldo Central MAT-5790 sempat dibaca. Aksi itu masuk cakupan retest (PUR-064), tetapi saldo awal 2,0 hanya disimpulkan (4,0 − 2). Posting sendiri terbukti benar lewat arsip (satu `PURCHASE_IN` tx-3321 +2, WAC Rp9).
2. **Percobaan checklist pertama kosong adalah artefak uji.** Halaman dimuat ulang saat tombol masih "Menyimpan…". Percobaan kedua, yang menunggu simpan selesai, menunjukkan semua nilai bertahan.
3. **Data di staging bersama tidak dapat di-rollback dari sesi ini.** Daftar data yang dibuat ada pada bagian 6. Semuanya berlabel `QA-19DES` bila memungkinkan.
4. **Allowlist jaringan lingkungan Default diubah** (disetujui pengguna): ditambah `barventis-v2.vercel.app` dan `nooqzgaagmiaykxjqoaj.supabase.co`, sehingga sesi ini bisa mencapai staging.
5. **Saya sempat mengganti cabang aktif Owner** di header saat eksplorasi. Login baru kembali ke BSD, jadi tidak ada preferensi permanen yang berubah.
6. Bukti layar dan skrip ada di scratchpad sesi dan tidak dikomit. Bukti yang dapat diperiksa ulang secara tetap adalah arsip `barventis-backup-2026-12-19T16-30-17-842Z-0b0306fc-3d4a-47cc-b123-a38a46d44ac7.json` pada riwayat Backup Owner.

## 3. Requirement vs Actual per langkah

Status memakai definisi dokumen: PASS, FAIL (hasil menyimpang), PARTIAL (sebagian assertion atau lapisan), BLOCKED (prasyarat belum ada), NOT RUN.

| ID | Role | TC / WBS | Requirement atau oracle | Actual | Status | Level bukti |
|---|---|---|---|---|---|---|
| E-01 | Semua | WBS-09 / G0 | Manifest staging memuat revisi kandidat dan 14 migrasi. | `/barventis-release.json`: source_revision `ecb2d28…` (cocok dengan dokumen), purpose `staging-qa`, 14 migrasi. | **PASS** | Web staging |
| L-01 | Enam akun | G1 | Login akun demo terverifikasi menuju /dashboard. | Head Bar BSD, Head Bar Kasuna, Bar BSD, Central, Purchasing, Owner: 6/6 masuk ke /dashboard. | **PASS** | Web staging |
| L-02 | Tanpa sesi | TC-AUTH-001 | Redirect /login. | /dashboard, /dashboard/kelola-akun, /superadmin dan /dashboard/transfer tanpa sesi berpindah ke /login. | **PASS** | Web staging |
| L-03 | Enam akun | TC-AUTH-002 / WBS-01 | Rute di luar izin menuju /unauthorized (403); rute sah terbuka. | Lihat Lampiran A. /superadmin ditolak untuk keenam role (termasuk Owner). Rute di luar izin tiap role ditolak dan rute sah terbuka. Hanya desktop 1440 px. | **PASS** | Web staging |
| L-04 | Enam akun | WBS-01 (mobile) | Guard sama pada 390 px. | Tidak dijalankan pada retest ini. | **NOT RUN** | - |
| HB-01 | Head Bar BSD | REQ-01 / TC-TRANSFER-068 | Keranjang kosong memblokir simpan. | Tombol "Simpan (0 Item)" nonaktif saat keranjang kosong. | **PASS** | Web staging |
| HB-02 | Head Bar BSD | REQ-01 | Minta Barang berstatus Menunggu dan bertahan setelah reload. | QA-19DES-REQ-A (bahan QA Staging Isolasi Cabang D, Central → BSD, 1 pck) berstatus Menunggu; tetap ada setelah reload. | **PASS** | Web staging |
| HB-03 | Head Bar BSD | G1 Head Bar | Ledger dan saldo aman sebelum dispatch. | Saldo Central (4,0) dan BSD tidak berubah sebelum dispatch. Arsip: tx-3322 `TRANSFER_REQUEST` +1 RESTO dibuat saat permintaan, tetapi tidak masuk saldo (BSD 7 tanpa baris itu, 14 dengan). Catatan: baris ledger positif ini dapat menyesatkan konsumen ledger lain. | **PASS** | Web staging + arsip backup (baca) |
| HB-04 | Head Bar BSD | TC-REPORT-078 / WBS-07 | Berita Acara BSD: tanpa duplikasi; periode dan cabang tepat. | Desember: 3 baris milik BSD (QA-BA-ID-20261214 A/B dan QA-PO01-20261214-Master); November: 0; lima pergantian cepat berakhir Desember 3 baris; Tarik Ulang ×2 dan reload tetap 3. Tidak ada baris Kasuna. | **PASS** | Web staging |
| HB-05 | Head Bar BSD | G1 Head Bar / TC-INV-023–027 | Closing harian normal menutup hari dan memposting OUT sekali. | Tidak dijalankan. "Kunci EOD" menutup 146 bahan BSD sekaligus dan tidak ada fixture/cabang sekali pakai. | **BLOCKED** | - |
| HB-06 | Head Bar BSD | G1 Head Bar / TC-INV-029 | Closing gagal terkontrol: draft dan snapshot utuh. | Tidak dijalankan. Kegagalan terkontrol tidak dapat diinjeksi dari UI dan tidak ada fixture sekali pakai. | **BLOCKED** | - |
| HB-07 | Head Bar BSD | G1 Head Bar / TC-IMPORT-080 | Unggah ESB fixture, receipt, GAP dan paket bukti periode. | Tidak dijalankan. Tidak ada berkas ESB fixture pada sesi ini; rute /dashboard/pos-upload hanya terbukti terbuka untuk Head Bar. | **BLOCKED** | - |
| HB-08 | Head Bar BSD | CLAUDE.md #3 | Draft closing tidak hilang saat filter atau pagination berganti. | Tidak dijalankan (mengubah draf pada cabang bersama). | **NOT RUN** | - |
| HK-01 | Head Bar Kasuna | TC-AUTH-002 / WBS-01 | Kelola Akun, Pantauan dan /superadmin ditolak. | 403 pada ketiganya; Mutasi, Procurement, PO Bar, Daily Inventory, ESB, Berita Acara, Olah Bahan dan Cost Control terbuka. | **PASS** | Web staging |
| HK-02 | Head Bar Kasuna | RECV-03 / TC-TRANSFER-069 | Cabang lain tidak melihat dan tidak dapat menerima kiriman BSD. | Mutasi Gudang Kasuna: 0 kiriman; tidak melihat QA-19DES-REQ-A atau IBT-C2A89C8580DC…; tidak ada tombol Terima. | **PASS** | Web staging |
| HK-03 | Head Bar Kasuna | TC-REPORT-078 / WBS-07 | Respons lama tidak menimpa periode terbaru; tanpa duplikasi. | Desember: 3 baris (2 Waste "QA WEB 9ba1fd6" qty 2 dan 1, 1 ampas 100 gr ref PREP-20261216-…); November: 0; lima pergantian cepat berakhir Desember 3; Tarik Ulang ×2 dan reload tetap 3; November lagi 0. Tombol "Kirim Berita Acara ke Owner" tidak ditekan. | **PASS** | Web staging |
| C-01 | Central | TC-AUTH-042 / PO-01 | Central melihat harga satuan, subtotal dan total PO CENTRAL; PO RESTO di luar hasil. | PO 004: Rp17 per pck, subtotal Rp34, total Rp34. Daftar Central 8 PO, semuanya CENTRAL; Purchasing melihat 13 (RESTO + CENTRAL). Payload API tidak diperiksa. | **PASS** | Web staging |
| C-02 | Central | SHIP-01 | Dispatch dengan stok sumber kurang ditolak tanpa delta. | Permintaan E (Avocado Base Denali, Central 0): toast "Saldo gudang Central tidak cukup. Tersedia 0.0000, diminta 1.0000."; tetap Menunggu setelah reload. | **PASS** | Web staging |
| C-03 | Central | SHIP-01 / TC-TRANSFER-068 | Satu OUT per item dan IBT konsisten; retry tidak menggandakan. | REQ-A dikirim: IBT-C2A89C8580DC4576BFF42C77026D0AE0. Retry dari tab basi memberi nomor IBT yang sama dan antrean tidak berubah. Arsip: tepat dua transaksi untuk IBT ini, tx-3323 OUT −1 CENTRAL (dibuat 16.00.45 UTC saat dispatch) dan tx-3324 IN +1 RESTO. | **PASS** | Web staging + arsip backup (baca) |
| C-04 | Central | SHIP-01 | Bukti foto pengirim sesuai SOP. | Alur Kirim hanya memiliki dialog "Konfirmasi Tindakan" (Batal/Lanjutkan); tidak ada unggah foto pengirim. Perlu kepastian SOP apakah foto dispatch wajib. | **PARTIAL** | Web staging |
| C-05 | Central | TC-PUR-064 / TC-PO-067 | Penerimaan PO Central memposting satu PURCHASE_IN di gudang Central dan WAC sesuai oracle. | PO INV-20261213-004 (MAT-5790, 2 pck × Rp17): satu `PURCHASE_IN` tx-3321 +2 CENTRAL. WAC Central MAT-5790 = Rp9 (`PURCHASE_WAC`; (2×Rp1 + 2×Rp17) / 4 = Rp9). Kolom Harga/Pack di UI menampilkan Rp17 (harga beli terakhir). Keterbatasan: tidak ada snapshot saldo sebelum aksi (saldo awal 2,0 disimpulkan dari 4,0 − 2). | **PASS** | Web staging + arsip backup (baca) |
| C-06 | Central | TC-PO-066 / QA-PO-01 | Checklist menyimpan nota, catatan, qty, harga, waste dan foto setelah reload; status tetap On Checked; nol posting. | PO INV-20261219-002: setelah simpan selesai (±5 dtk) dan reload, centang, qty datang 1, harga nota 1, waste 0, No. Nota `QA-19DES-NOTA-002B` dan catatan terbaca ulang. Arsip: foto nota dan foto fisik tersimpan, tidak ada transaksi untuk PO ini. Percobaan pertama kosong karena halaman dimuat ulang saat tombol masih "Menyimpan…" (artefak uji). | **PASS** | Web staging + arsip backup (baca) |
| C-07 | Central | WBS-03 gerbang (Reject) | Reject mewajibkan alasan dan menolak PO. | Dialog "Tolak Penerimaan PO (Rejected)": alasan kosong → dialog tetap terbuka dan status tetap On Checked; alasan terisi → status Rejected setelah reload, tombol tersisa Detail dan PDF. | **PASS** | Web staging |
| C-08 | Central | PO-01 (waste penerimaan) | Waste pada penerimaan PO tercermin pada stok masuk. | Checklist PO 004 (fixture 14 Des) mencatat datang 2 dan waste 1 ("kardus rusak"), tetapi `PURCHASE_IN` tx-3321 = +2 dan tidak ada transaksi waste. Dokumen tidak menetapkan apakah waste mengurangi stok masuk; butuh keputusan spesifikasi. | **PARTIAL** | Web staging + arsip backup (baca) |
| C-09 | Central | SHIP-01 / TC-INV-022 | Saldo dan ledger Central segera mencerminkan OUT dispatch. | Sesudah dispatch, ledger/saldo Central masih 4,0 tanpa tx-3323 pada +25 dtk, ±3 menit dan sesaat setelah penerimaan BSD (sesi browser baru tiap pembacaan). Pembacaan berikutnya (±16.08 UTC) menampilkan tx-3323 dan 3,0. Arsip membuktikan OUT diposting saat dispatch (16.00.45), jadi yang tertunda adalah tampilan, bukan posting. Lihat F-1. | **FAIL** | Web staging + arsip backup (baca) |
| C-10 | Central | G1 Central | Waste Central. | Tidak dijalankan pada retest ini. | **NOT RUN** | - |
| C-11 | Central, Purchasing, Bar, Head Bar | WBS-01 | Tombol aksi sesuai role di Mutasi Gudang. | Central: Kirim dan Buat Mutasi. Head Bar BSD: Minta Barang. Purchasing dan Bar BSD: tidak ada Kirim, Minta Barang, Buat Mutasi maupun Terima (Purchasing juga tidak melihat antrean). | **PASS** | Web staging |
| B-01 | Bar BSD | TC-AUTH-002 / WBS-01 | POS, Berita Acara, Cost Control, Pantauan, Kelola Akun dan /superadmin ditolak. | 403 pada keenamnya; Mutasi, Procurement, PO Bar, Daily Inventory dan Olah Bahan terbuka. | **PASS** | Web staging |
| B-02 | Bar BSD | RECV-01 / RECV-05 | Terima kiriman wajib foto; tanpa foto ditolak. | Form memuat unggah foto, Dikirim 1, Diterima 1. Tanpa foto: validasi bawaan browser "Please select a file."; dialog tetap terbuka dan kiriman tetap menunggu setelah reload. Penegakan di server tidak diuji dari UI. | **PASS** | Web staging |
| B-03 | Bar BSD | RECV-03/04 / TC-TRANSFER-069 | Satu IN, pengesah dari sesi pertama, saldo sekali bergerak, retry tidak mengubah ledger. | Dengan foto: "Diterima · Pengesah: Ayat (Bar BSD)". Sesi basi Head Bar BSD mengonfirmasi sesudahnya: toast "Kiriman sudah diterima sebelumnya. Stok tidak berubah."; pengesah tetap Ayat. Arsip: satu IN (tx-3324 +1, kunci idempoten terisi); BSD MAT-5791 6 → 7. | **PASS** | Web staging + arsip backup (baca) |
| B-04 | Bar BSD | G1 Bar | Bar cabang lain tidak melihat kiriman BSD. | Akun Bar Kasuna tidak terhubung ke cabang (di luar cakupan dokumen). Pembanding Head Bar Kasuna lulus (HK-02). | **BLOCKED** | - |
| B-05 | Bar BSD | UX | Baris item pada form terima menampilkan nama dan satuan bahan. | Baris menampilkan teks "Bahan" dan satuan "-". Lihat F-7. | **FAIL** | Web staging |
| P-01 | Purchasing | TC-AUTH-002 / WBS-01 | Hanya Dashboard, Mutasi, Procurement dan PO Bar yang terbuka. | Keenam rute lain 403 (termasuk Daily Inventory dan Olah Bahan). | **PASS** | Web staging |
| P-02 | Purchasing | TC-PO-036 / TC-PO-067 | Selesaikan PO sesudah Accept menghasilkan COMPLETED tanpa menambah stok. | PO 004: "Selesaikan PO" → toast Completed; reload Completed. Arsip: status RECEIVED / workflow COMPLETED, tetap satu `PURCHASE_IN` tx-3321. | **PASS** | Web staging + arsip backup (baca) |
| P-03 | Purchasing | PO penomoran | Dua sesi pembuatan PO menghasilkan nomor unik. | Dua tab menyimpan bersamaan: INV-20261219-001 dan INV-20261219-002 (CENTRAL, 1 pck × Rp1). Keterbatasan: hanya satu akun Purchasing, jadi dua tab pada satu akun. | **PASS** | Web staging + arsip backup (baca) |
| P-04 | Purchasing | WBS-03 gerbang (Reject) | Close sesudah Reject menghasilkan CLOSED_REJECTED dengan nol posting. | PO 002: "Selesaikan PO" → setelah reload "Selesai (Rejected)", tombol Detail dan PDF. Arsip: workflow_status dan approval_status `CLOSED_REJECTED`; tidak ada transaksi untuk PO ini; Central MAT-5790 tetap 3,0. | **PASS** | Web staging + arsip backup (baca) |
| P-05 | Purchasing | TC-PO-037 | Status terminal tidak menawarkan aksi. | PO Completed dan Selesai (Rejected) hanya menampilkan Detail dan PDF. | **PASS** | Web staging |
| P-06 | Purchasing | G1 Purchasing | Filter status setelah close (Canceled/Rejected) dan ekspor sesuai. | Tidak diperiksa. | **NOT RUN** | - |
| P-07 | Purchasing | TC-PO-038 | Finalisasi ulang pada status terminal ditolak backend. | Tidak dijalankan. | **NOT RUN** | - |
| O-01 | Owner | TC-AUTH-002 / WBS-01 | Kelola Akun, Pantauan, Berita Acara, Cost Control terbuka; /superadmin dan ESB ditolak. | Sesuai; /dashboard/pos-upload dan /superadmin 403. | **PASS** | Web staging |
| O-02 | Owner | G1 Owner | Ringkasan satu cabang dan gabungan cocok dengan ledger. | Desember 2026: Semua Cabang Rp269.085 = Central 209.785 + BSD 47.000 + Kasuna 12.300; estimasi rugi −257.085 = omzet 12.000 − 269.085. BSD Rp47.000 = Belanja 44.000 + Limbah 3.000 (cocok Cost Control dan ledger PURCHASE_IN + WASTE). Kasuna 12.300 = OUT 12.000 + WASTE 300. Namun seluruh Rp209.785 Central adalah OUT dispatch antar-cabang, bukan pengeluaran. Lihat F-3 dan F-4. | **PARTIAL** | Web staging + arsip backup (baca) |
| O-03 | Owner | G1 Owner | Daftar akun dan cakupan role/cabang terlihat. | 8 akun aktif, 0 nonaktif, 0 undangan; filter role memuat Head Bar, Bar, Central, Purchasing. `bar.kasuna@umatis.id` tidak ada dalam daftar; `barista.kasuna@umatis.id` (Bar, Kasuna) terdaftar tetapi bukan akun demo terverifikasi. | **PASS** | Web staging |
| O-04 | Owner | TC-ADMIN-085 | Undang, pindah cabang, ubah role dan nonaktifkan hanya pada akun fixture. | Panel undangan memuat Email, Role dan Cabang tugas; "Buat undangan" nonaktif saat kosong. Tidak dijalankan: undangan memerlukan alamat email nyata dan tidak ada kotak masuk fixture; keenam akun demo tidak boleh diubah. | **BLOCKED** | - |
| O-05 | Owner | TC-BACKUP-081 | Backup JSON terbuat, tercatat di riwayat, dapat diunduh dan sesuai data sumber. | "Buat Backup (JSON)" menambah arsip `barventis-backup-2026-12-19T16-30-17-842Z-0b…` (12.582,84 KB); total 3 → 4, tetap ada setelah reload. Unduhan JSON valid, 13 tabel (materials 156, transactions 2.681, invoices 15, audit_logs 10.100, dst.). Isi memuat tx-3321..3324 dan invoice 004/002 sama dengan UI. | **PASS** | Web staging + arsip backup (baca) |
| O-06 | Owner | TC-BACKUP-081 / WBS-08 | Restore database dan Storage penuh terbukti. | Layar "Pulihkan Data" mengarahkan ke administrator; tidak dijalankan. Snapshot database dan restore penuh tetap terbuka (G3). | **BLOCKED** | - |
| O-07 | Owner | G1 Owner (audit) | Audit mencatat perubahan, termasuk dispatch dan penerimaan IBT. | Arsip: CREATE_PO ×2, SENT_PO, RECEIVE_PO_WAC, UPDATE_PO_WORKFLOW dan perubahan invoice/material tercatat. Tidak ada entri audit untuk dispatch/receipt IBT 19 Des; seluruh arsip hanya memuat satu INTER_BRANCH_DISPATCH dan satu INTER_BRANCH_RECEIVE (16 Nov), padahal ada 10 pasang transaksi dispatch/receipt. Lihat F-2. | **FAIL** | Web staging + arsip backup (baca) |
| O-08 | Owner | G1 Owner | Cakupan tenant lain tidak terlihat. | Tidak dijalankan: tidak ada akun/tenant pembanding. | **BLOCKED** | - |
| O-09 | Owner | TC-ADMIN-084 / 086 | Hapus cabang dan reset tenant hanya pada fixture sekali pakai setelah G3. | Tidak dijalankan sesuai runbook (aksi destruktif). | **BLOCKED** | - |
| S-01 | Superadmin | G1 Superadmin | Konsol pengaturan tenant terbuka untuk Superadmin. | Tidak ada akun Superadmin terverifikasi pada dokumen. | **BLOCKED** | - |
| S-02 | Superadmin | G1 / TC-AUTH-002 | Role operasional ditolak dari /superadmin. | Keenam akun demo (Head Bar ×2, Bar, Central, Purchasing, Owner) → /unauthorized. | **PASS** | Web staging |
| S-03 | Superadmin | G1 / TC-ADMIN-086 | Aksi tenant disetujui, audit tindakan dan pembanding aman. | Tidak dijalankan: tidak ada akun Superadmin dan fixture disposable. | **BLOCKED** | - |
| K-01 | Bar Kasuna | G1 Bar | Sesi Bar cabang Kasuna. | Akun `bar.kasuna@umatis.id` tidak terhubung ke cabang Kasuna dan tidak ada di Kelola Akun. | **BLOCKED** | - |

## 4. Temuan (templat eskalasi defect)

**F-1 · Saldo dan ledger Central basi setelah dispatch · usulan P1 · Central / Stock Ledger**
- Build `ecb2d28`, tenant Resto Umatis, cabang Central, 19 Des 2026 ±23.00 WIB. Role Central; fixture MAT-5790 / IBT-C2A89C8580DC…
- Ulangi: Central mengirim permintaan; buka Stock Ledger MAT-5790 (filter Central) dalam sesi baru pada +25 dtk dan +3 menit.
- Expected: saldo 3,0 dan tx-3323 OUT segera tampil. Actual: 4,0 tanpa tx-3323 sampai lebih dari 5 menit; pembacaan ±16.08 UTC benar. Arsip: tx-3323 dibuat 16.00.45 UTC pada saat dispatch.
- Dampak: tampilan saldo menyesatkan operator. Server tetap menolak stok 0 (kasus E), tetapi penolakan pada saldo yang sudah terpakai di jendela basi tidak diuji. Tidak ada dampak posting. Penyebab (cache, read replica, atau materialisasi) tidak terbukti dari UI.
- ID: tx-3323, tx-3324. Retest: C-09, TC-INV-022.

**F-2 · Dispatch dan receipt IBT tidak menulis audit log · usulan P1 · Audit**
- Build `ecb2d28`, Owner membaca arsip. Expected: entri audit untuk setiap dispatch dan receipt. Actual: `INTER_BRANCH_DISPATCH`/`INTER_BRANCH_RECEIVE` hanya satu kali di seluruh arsip (16 Nov); 10 pasang transaksi `inter_branch_dispatch`/`inter_branch_receipt` sampai 19 Des tidak punya entri.
- Dampak: aktor tetap dapat ditelusuri lewat `transactions.created_by` dan `source_module`, tetapi Audit Trail Owner tidak menampilkan aksi ini. G1 Owner mensyaratkan audit perubahan.
- ID: tx-3323, tx-3324. Retest: O-07.

**F-3 · "Pengeluaran aktual" Owner memasukkan perpindahan antar-cabang · usulan P1, menunggu putusan oracle · Dashboard Owner**
- Desember 2026: Central Rp209.785 seluruhnya adalah OUT `inter_branch_dispatch` (dua dispatch Rp104.880, ditambah kiriman kecil termasuk tx-3323 Rp17). Cabang penerima mencatat IN tanpa biaya, sehingga total Semua Cabang Rp269.085 dan estimasi rugi −Rp257.085 menghitung perpindahan stok sebagai pengeluaran.
- Dampak: laporan Owner gabungan membengkak. Dashboard cocok dengan ledger secara aritmetika, jadi pertanyaannya ada pada definisi. Butuh keputusan Product Owner apakah OUT dispatch dikecualikan dari konsolidasi. Retest: O-02.

**F-4 · Nilai OUT dispatch memakai harga terakhir, bukan WAC · usulan P2, menunggu putusan · Costing**
- tx-3323: qty −1, amount Rp17, `unit_cost_snapshot` 0, sedangkan WAC Central MAT-5790 = Rp9. Tx-3324 (IN) juga Rp17. Memperkuat F-3. Retest: C-05, O-02.

**F-5 · Tidak ada bukti foto pengirim pada dispatch · menunggu SOP · Transfer**
- Alur Kirim hanya dialog konfirmasi. G1 Central menyebut "bukti foto". Butuh kepastian apakah foto dispatch wajib. Retest: C-04 (SHIP-01).

**F-6 · Waste pada penerimaan PO tidak mengurangi stok masuk · menunggu spesifikasi · PO**
- PO 004: datang 2, waste 1, `PURCHASE_IN` +2, tanpa transaksi waste. Retest: C-08.

**F-7 · Form terima menampilkan "Bahan" dan satuan "-" · usulan P2 · UX**
- Bar BSD, form Konfirmasi Terima: baris item tidak menunjukkan nama dan satuan bahan. Operator tidak bisa memeriksa barang yang diterima dari form. Retest: B-05.

**Observasi (tidak dihitung pada tabel):**
- O-a. Kolom "Harga/Pack" di Stock Ledger menampilkan harga beli terakhir (Rp17), bukan WAC (Rp9). Kolom "STOK (RESTO)" menampilkan 0,0 untuk bahan gudang Central; panel "Proses PO" untuk PO CENTRAL menampilkan stok material BSD (Resto 7 · Central 0).
- O-b. PO 002 setelah Reject dan Close: kolom `status` = `SENT`, `workflow_status` = `CLOSED_REJECTED`, metadata `approval_status` = `REJECTED`, dan alasan tersimpan di metadata (kolom `rejection_reason` kosong). Representasi tidak seragam; periksa laporan dan ekspor yang membaca kolom berbeda.
- O-c. Cost Control BSD Desember: rumus menampilkan Stok Awal Rp23.492.769 + Belanja Rp44.000 − Stok Akhir Rp42.628.499 = HPP Rp0 (hasil negatif ditampilkan 0). Perlu ditinjau.
- O-d. Audit Trail UI: total 10.103 aktivitas (arsip 10.100; +3 sejak arsip), daftar tidak berurutan kronologis dan halaman pertama tidak memuat entri 19 Des. Pencarian entri 19 Des lewat UI NOT RUN.
- O-e. Checklist PO tidak menampilkan toast saat simpan; dialog hanya menutup. Filter "Semua Cabang" pada dashboard Owner tidak bertahan setelah reload (kembali ke cabang terakhir).
- O-f. Persetujuan dan ID pengesah pada layar Bar hanya tampil sebagai nama (Ayat); identitas pengesah di basis data tidak diperiksa (tabel header IBT tidak ada pada arsip 13 tabel).

## 5. Kasus BLOCKED

| ID | Kasus | Penyebab | Prasyarat untuk membuka | Usulan owner |
|---|---|---|---|---|
| HB-05 | Head Bar BSD · Closing harian normal menutup hari dan memposting OUT sekali. | Tidak dijalankan. "Kunci EOD" menutup 146 bahan BSD sekaligus dan tidak ada fixture/cabang sekali pakai. | Cabang atau tanggal closing sekali pakai (atau snapshot yang dapat dipulihkan) agar "Kunci EOD" tidak mengunci hari cabang bersama. | QA Lead + Backend/DB |
| HB-06 | Head Bar BSD · Closing gagal terkontrol: draft dan snapshot utuh. | Tidak dijalankan. Kegagalan terkontrol tidak dapat diinjeksi dari UI dan tidak ada fixture sekali pakai. | Mekanisme injeksi kegagalan terkontrol (flag uji/RPC fault) pada fixture sekali pakai. | Backend/DB |
| HB-07 | Head Bar BSD · Unggah ESB fixture, receipt, GAP dan paket bukti periode. | Tidak dijalankan. Tidak ada berkas ESB fixture pada sesi ini; rute /dashboard/pos-upload hanya terbukti terbuka untuk Head Bar. | Berkas ESB fixture sintetis (xlsx) untuk Head Bar BSD serta file kedua yang beririsan untuk TC-IMPORT-080. | QA Operasional |
| B-04 | Bar BSD · Bar cabang lain tidak melihat kiriman BSD. | Akun Bar Kasuna tidak terhubung ke cabang (di luar cakupan dokumen). Pembanding Head Bar Kasuna lulus (HK-02). | Perbaiki profil `bar.kasuna@umatis.id` (hubungkan ke cabang Kasuna) atau tetapkan akun Bar Kasuna pengganti yang sah. `barista.kasuna@umatis.id` sudah ada, tetapi pemilik harus memutuskan dan mengonfirmasi kredensialnya. | Owner sistem |
| O-04 | Owner · Undang, pindah cabang, ubah role dan nonaktifkan hanya pada akun fixture. | Panel undangan memuat Email, Role dan Cabang tugas; "Buat undangan" nonaktif saat kosong. Tidak dijalankan: undangan memerlukan alamat email nyata dan tidak ada kotak masuk fixture; keenam akun demo tidak boleh diubah. | Kotak masuk fixture untuk undangan (alias email QA) dan izin memakai akun hasil undangan; jangan memakai enam akun demo. | Owner sistem + QA |
| O-06 | Owner · Restore database dan Storage penuh terbukti. | Layar "Pulihkan Data" mengarahkan ke administrator; tidak dijalankan. Snapshot database dan restore penuh tetap terbuka (G3). | G3: verifikasi project ref target, snapshot database (plan Free tidak menyediakan backup proyek), restore penuh dan uji akses role. | Owner sistem + Backend/DB |
| O-08 | Owner · Cakupan tenant lain tidak terlihat. | Tidak dijalankan: tidak ada akun/tenant pembanding. | Akun dan tenant pembanding kedua. | QA Lead |
| O-09 | Owner · Hapus cabang dan reset tenant hanya pada fixture sekali pakai setelah G3. | Tidak dijalankan sesuai runbook (aksi destruktif). | G3 lulus lebih dulu; cabang dan tenant disposable dengan backup dan daftar dampak. | Owner sistem + Backend/DB |
| S-01 | Superadmin · Konsol pengaturan tenant terbuka untuk Superadmin. | Tidak ada akun Superadmin terverifikasi pada dokumen. | Akun Superadmin QA terverifikasi dan terpisah dari enam akun demo. | Owner sistem |
| S-03 | Superadmin · Aksi tenant disetujui, audit tindakan dan pembanding aman. | Tidak dijalankan: tidak ada akun Superadmin dan fixture disposable. | Akun Superadmin serta fixture disposable setelah G3. | Owner sistem + QA |
| K-01 | Bar Kasuna · Sesi Bar cabang Kasuna. | Akun `bar.kasuna@umatis.id` tidak terhubung ke cabang Kasuna dan tidak ada di Kelola Akun. | Sama dengan B-04. | Owner sistem |

Kasus lain di luar tabel yang tetap terbuka: **TC-INV-023–027 dan TC-INV-029** (BLOCKED, closing), **TC-INV-009–022 dan TC-INV-028** (NOT RUN pada staging), **TC-PUR-065** (reversal), **OCT-11, OCT-16 dan TC-IMPORT-080** (butuh dasar biaya Latte, keputusan mismatch outlet, dan file ESB kedua), verifikasi SQL level database (tidak ada akses database dari sesi ini), serta uji mobile 390 px.

## 6. Data yang dibuat atau diubah di staging

| Data | Keterangan |
|---|---|
| PO INV-20261213-004 | Fixture lama dipindahkan ke Accepted lalu Completed (tx-3321 PURCHASE_IN +2 CENTRAL MAT-5790). |
| PO INV-20261219-001 | Dibuat Purchasing (catatan QA-19DES-PUR-B). Tetap On Review, tidak disentuh. |
| PO INV-20261219-002 | Dibuat Purchasing (QA-19DES-PUR-A), checklist, Reject oleh Central, Selesai (Rejected). Nol posting. |
| Permintaan QA-19DES-REQ-A | Head Bar BSD → IBT-C2A89C8580DC4576BFF42C77026D0AE0, diterima Ayat. tx-3322 (TRANSFER_REQUEST), tx-3323 (OUT −1 Central), tx-3324 (IN +1 BSD). Central MAT-5790 sekarang 3,0; BSD MAT-5791 sekarang 7,0. |
| Permintaan E (Avocado Base Denali) | Tidak diubah, tetap Menunggu (fixture lama, Central 0). |
| Arsip backup | `barventis-backup-2026-12-19T16-30-17-842Z-0b0306fc-3d4a-47cc-b123-a38a46d44ac7.json` (12.582,84 KB) pada riwayat Backup Owner. |
| Audit/login | Entri LOGIN dari sesi QA dan entri backup. |
| Jaringan | Dua host ditambahkan ke allowlist lingkungan Default (disetujui pengguna). |

## 7. Keputusan rilis

**NO-GO produksi.** Penyebab yang belum terpenuhi:

1. Closing harian normal dan gagal terkontrol, serta ESB dan GAP, belum terbukti di staging (BLOCKED).
2. Superadmin dan Bar Kasuna tidak punya akun terverifikasi; hanya penolakan `/superadmin` untuk enam role yang terbukti.
3. Restore database penuh, snapshot database dan aksi destruktif admin (G3) belum terbukti.
4. Dua FAIL baru (F-1 tampilan saldo basi, F-2 audit IBT tidak tercatat) dan dua temuan menunggu keputusan (F-3, F-4) mempengaruhi kontrol G1 Owner dan Central.
5. Tidak ada sign-off QA, pemilik proses dan maintainer.

Prioritas berikutnya: tutup F-2 dan putuskan F-3/F-4, sediakan akun Superadmin dan Bar Kasuna, siapkan fixture closing dan ESB sekali pakai, lalu jalankan G3.

## Lampiran A. Hasil guard route (desktop 1440 px)

Setiap sel adalah hasil URL langsung pada sesi login role tersebut. "403" berarti halaman "Akses Dibatasi" di /unauthorized.

| Role | Dashboard | Kelola Akun | Superadmin | Mutasi | Procurement | PO Bar | Daily Inv. | ESB | Berita Acara | Pantauan | Olah Bahan | Cost Control |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Head Bar BSD | terbuka | 403 | 403 | terbuka | terbuka | terbuka | terbuka | terbuka | terbuka | 403 | terbuka | terbuka |
| Head Bar Kasuna | terbuka | 403 | 403 | terbuka | terbuka | terbuka | terbuka | terbuka | terbuka | 403 | terbuka | terbuka |
| Bar BSD | terbuka | 403 | 403 | terbuka | terbuka | terbuka | terbuka | 403 | 403 | 403 | terbuka | 403 |
| Central | terbuka | 403 | 403 | terbuka | terbuka | terbuka | 403 | 403 | 403 | 403 | 403 | 403 |
| Purchasing | terbuka | 403 | 403 | terbuka | terbuka | terbuka | 403 | 403 | 403 | 403 | 403 | 403 |
| Owner | terbuka | terbuka | 403 | terbuka | terbuka | terbuka | terbuka | 403 | terbuka | terbuka | terbuka | terbuka |

## Lampiran B. Cara mengulang

Skrip Playwright berada di scratchpad sesi (tidak dikomit). Pola umum: `chromium.launch` melalui proxy, satu `newContext` per akun, login lewat `/login` dengan kata sandi dari variabel lingkungan `QA_PW` (tidak pernah ditulis ke berkas), tutup modal "Panduan" dan "Pengingat Operasional", lalu jalankan langkah. Cek ledger lewat Stock Ledger → Riwayat Stok → Filter Lokasi. Cek DB-level lewat unduhan Backup JSON Owner.
