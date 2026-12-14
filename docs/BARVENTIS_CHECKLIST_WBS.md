# Checklist WBS fixing Barventis

Urutan kerja **00 Baseline → 01 Akses → 02 Inventory → 03 PO → 04 Pembelian dan transfer → 05 Produksi dan stok → 06 POS dan API → 07 Laporan → 08 Admin → 09 Kandidat rilis**. Jalankan gerbang sesuai urutan. Setelah satu paket memenuhi gerbang, simpan bukti pada tiket paket sebelum paket berikutnya masuk review. Cabang dan penanggung jawab di bawah adalah usulan berdasarkan peran tim.

## WBS-00 · Bekukan baseline

**PIC** QA Lead + Maintainer · **Branch** `fix/barventis-test-baseline` · **Temuan** F-06.

- [x] Verifikasi hash ZIP, petakan 86 TC, dan rekam hasil build, lint, Vitest, Chromium, dan pengujian lokal per lapisan.
- [ ] Kunci revisi kandidat dan urutan migration staging dari katalog fungsi/table/policy. Simpan manifest fixture sintetis dua tenant, dua cabang pada tenant utama, RESTO/CENTRAL, role sah, dan snapshot awal.
- [ ] Buat pemisahan runner Vitest dan Playwright, pin runner, lalu pastikan daftar 3 spec × 2 profil browser dan 20 file Vitest dikenali runner yang sesuai. Koreksi oracle usang melalui review asal requirement.
- [ ] **Gerbang** Baseline tes dapat diulang. Ketiga assertion yang gagal punya disposisi. Account fixture dan seed yang dibutuhkan untuk E2E dapat digunakan pada staging.

## WBS-01 · Matrik akses dan route

**PIC** Frontend + Backend + Product Owner · **Branch** `fix/barventis-role-route-parity` · **Temuan** F-02 · **TC** AUTH-001–008 dan AUTH-039–044.

- [ ] Sahkan aturan per role, cabang, aksi dan tipe data untuk route utama, shortcut Excel, dan invoice legacy tanpa cabang.
- [ ] Satukan aturan akses route yang setara di `src/App.jsx` dan `roleBoundaryUtils.js`. Buktikan batas payload finansial dan kesesuaian dengan kebijakan pencarian/list di backend.
- [ ] **Gerbang** Role yang disetujui menyelesaikan tindakan di jalur yang sah. Hasil route, menu, dan payload sesuai matriks. Bukti tersimpan per role pada desktop dan mobile.

## WBS-02 · Atomic closing dan isolasi cabang

**PIC** Backend/DB + QA · **Branch** `fix/barventis-daily-inventory-atomicity` · **Temuan** F-01, F-03 · **TC** INV-009–029.

- [ ] Tambahkan regresi untuk kegagalan setelah detail ditulis dan sebelum stok/header diperbarui, lalu kunci kontrak branch dari definisi RPC aktif.
- [ ] Terapkan kontrak transaksi pada migration maju dan hubungkan `api.saveDailyInventory`. Verifikasi strategi kolom `terpakai_qty` serta pertahankan draft saat gagal.
- [ ] Uji manual IN, net movement, konversi dan batas input. Uji dua cabang dengan tanggal/lokasi identik, retry identik, dan dua closing bersamaan.
- [ ] **Gerbang** Utuh atau rollback untuk header/detail/saldo/ledger/lot. Satu sesi per lingkup yang sah, reload konsisten, dan UI menampilkan kegagalan saat data gagal tersimpan.

## WBS-03 · Penerimaan dan penutupan PO

**PIC** Fullstack + Purchasing/Head Bar · **Branch** `fix/barventis-po-transitions` · **Temuan** F-04, F-05 (jika jalur terdampak) · **TC** PO-030–038, PO-066–067.

- [ ] Sahkan model status penerimaan dan penutupan. Fixture wajib mencakup `RECEIVED + ACCEPTED`, `REJECTED`, `COMPLETED`, dan status lama yang masih dibaca.
- [ ] Selaraskan resolver, tombol, dan kontrak perubahan status. Buktikan qty cek, penerimaan stok, dan penutupan sebagai langkah berurutan.
- [ ] **Gerbang** Accept memposting stok sekali. Close sesudah Accept menghasilkan `COMPLETED` tanpa menambah stok. Reject ditutup sebagai `CLOSED_REJECTED`. Reload/retry tidak menggandakan hasil, dan bukti sebelum/sesudah tersedia.

## WBS-04 · Pembelian dan transfer

**PIC** Backend/DB + QA Operasional · **Branch** `fix/barventis-stock-movements` · **TC** PUR-064–065 dan TRANSFER-068–069.

- [ ] Uji pembelian +2, reversal, approval transfer dan penerimaan shipment dengan qty aktual berselisih. Catat saldo cabang/lokasi asal dan tujuan, status, dan ledger.
- [ ] Perbaiki hanya titik yang gagal. Pakai ID bisnis yang sama untuk uji retry, periksa saldo dan riwayat setelah reload.
- [ ] **Gerbang** Satu mutasi terukur per operasi bisnis dan reversal hanya menutup target. Transfer/shipment mengikuti status yang disepakati dan menghasilkan saldo yang dapat direkonsiliasi.

### Retest penerimaan transfer di staging — 11 Desember 2026

- [x] **RECV-03 · PASS UI staging dan fixture DB lokal.** Kiriman D untuk BSD tidak muncul pada akun Head Bar Kasuna di tenant yang sama. Kasuna tidak memiliki aksi terima. Ayat melihat kiriman masih menunggu di BSD dan kemudian menerimanya dengan satu posting `tx-3253` sebesar 1 pck. Fixture DB lokal mencakup penolakan penerimaan langsung dari cabang lain.
- [x] **RECV-04 · PASS dua tab staging.** Dua konfirmasi untuk C menghasilkan satu entri `tx-3250` sebesar 1 pck, saldo tujuan 1 pck, dan satu pengesah. Tab kedua menampilkan bahwa kiriman sudah diterima dan stok tidak berubah. Waktu tumpang tindih transaksi PostgreSQL tidak diukur.
- [x] **RECV-05 · PASS UI staging dan fixture DB lokal.** Pada D, formulir menolak konfirmasi tanpa foto. Kiriman tetap menunggu dan bahan uji belum muncul di stok BSD. Setelah unggah foto, penerimaan sah baru memposting 1 pck sekali.
- [ ] **SHIP-01 · PARTIAL.** Dispatch, cabang tujuan, kuantitas, dan ledger terbukti. Bukti visual yang dibuat dari sisi pengirim masih perlu diverifikasi.

## Prioritas kandidat berikutnya · Dispatch dan PO Central

13 Desember 2026 WIB. Baseline blackbox tanggal 11 Desember dilengkapi dengan pemeriksaan staging dan hasil kandidat lokal `11ca8b9`. Bukti A–D di atas tercatat untuk fixture historis.

| WBS / TC | Baseline terakhir | Bukti untuk menutup |
|---|---|---|
| WBS-04 / SHIP-01 | **FAIL** pada fixture E. Permintaan tetap menunggu setelah dua konfirmasi Central. | E atau fixture pengganti yang ekuivalen terkirim, muncul di BSD, punya satu OUT per item, dan memiliki bukti pengirim sesuai SOP. Kasus stok kurang dan retry lulus. |
| WBS-04 / RECV-01–06 | Riwayat A–D dan satu posting C terverifikasi. Penerimaan baru untuk E **BLOCKED**. | Kiriman QA baru diterima melalui Bar dan Head Bar pada fixture terpisah. Foto wajib, nama pengesah, isolasi Kasuna, satu posting pada dua tab, dan varians qty terverifikasi. |
| WBS-03 / PO-01 | **PARTIAL**. Tujuan PO pada form tersimpan benar. Central belum melihat PO CENTRAL 003. | Central melihat 003 dan itemnya. 002 RESTO serta PO tenant lain di luar hasil. PO QA siap terima memposting satu kali di gudang Central, lalu berakhir sesuai keputusan. |

### Bukti kandidat lokal dan baseline staging

- [x] **SHIP-01 · PASS pada fixture lokal.** Validasi menolak stok sumber 0 pck tanpa membuat kiriman. Setelah stok fixture cukup, satu konfirmasi dan retry menghasilkan satu IBT serta satu OUT. Pada staging, permintaan E tetap menunggu 1 pck dan Stock Ledger Gudang Central QA menampilkan 0 pck untuk SKU-UMT-037.
- [x] **PO-01 · PASS pada fixture lokal.** Central bisa membuka PO milik tenant yang sama walaupun cabang pencatat berbeda. PO RESTO dan tenant pembanding tidak masuk cakupan. Penerimaan menambah saldo dan WAC di material gudang Central sekali, penutupan tidak memposting ulang, dan padanan item yang hilang membatalkan seluruh posting pada fixture uji. Pada staging, antrean PO Central masih 0.
- [x] **TC-INV-029 · PASS lokal.** Runner DB mengonfirmasi rollback closing. Tes UI kegagalan closing dan pemulihan draft lulus saat dijalankan terisolasi.
- [ ] **Gerbang staging.** Pasang migration `20261213000000_central_flow_readiness.sql` dan rangkaian perubahan aplikasi dari kandidat yang sama. Jalankan retest SHIP-01, PO-01, RECV-01–06 dan catat versi deployment, bukti dan ledger sebelum sign-off.

### Diagnosis dan implementasi

- [ ] QA merekam build/migrasi, status dan ID permintaan E, hasil RPC, profil serta gudang Central, kecocokan master dan saldo sumber aktual.
- [ ] Backend dan frontend mengatasi penyebab dispatch yang terkonfirmasi. UI menunjukkan status, nomor IBT atau penyebab yang dapat ditindaklanjuti. Kunci satu shipment per permintaan dan satu OUT per item lulus uji retry.
- [ ] QA dan backend membandingkan tenant, cabang asal, lokasi PO 002/003 dan cakupan baca akun Central. Catat filter dari API, wrapper dan RLS aktif.
- [ ] Frontend dan backend menyatukan cakupan daftar, detail/item, statistik, ringkasan dashboard dan export PO Central. Verifikasi kondisi tenant dengan tujuan Central ambigu sebelum memperluas jangkauan.
- [x] Backend memetakan material ke gudang tujuan yang sah. Fixture lokal menguji stok, WAC, ledger, retry dan penutupan tanpa posting tambahan.

### Retest staging dan sign-off

- [ ] Jalankan TS-01 sampai TS-03 pada build yang sama. Sematkan bukti expected/actual per TC dan saldo sebelum/sesudah untuk semua mutasi.
- [ ] Jalankan regresi desktop/mobile dan tutup gerbang SHIP-01 serta PO-01 setelah bukti lolos. Jalankan regresi WBS-01 atau TC-INV-029 jika patch menyentuh guard akses atau jalur stok/closing terkait.
- [ ] Catat langkah deploy dan pemulihan, hasil review QA dan pemilik proses, serta keputusan rilis di WBS-09.

Blueprint dan langkah eksekusi tersedia di `BARVENTIS_BLUEPRINT_FIXING_FLOW_UTAMA.md` dan `BARVENTIS_RUNBOOK_FIXING_FLOW_UTAMA_STAGING.md`.

### Hasil retest staging pascadeploy — 13 Desember 2026 WIB

- [x] **WBS-04 · Dispatch dan retry.** Tiga IBT muncul di BSD. Dua konfirmasi atas satu permintaan mengembalikan IBT yang sama dan hanya menghasilkan OUT `tx-3259`. Fixture E ditolak karena sumber 0 pck dan tetap menunggu.
- [x] **RECV-01–06 dan varians · PASS UI staging.** Irpan dan Ayat tercatat sebagai pengesah. Dua tab menerima satu IBT dan menghasilkan hanya satu IN `tx-3263`. Tab kedua menampilkan bahwa kiriman sudah diterima dan stok tidak berubah. Varians 2 → 1 menambah 1 pck. Bukti visual dari sisi pengirim tetap terbuka pada SHIP-01.
- [x] **PO-01 · PASS visibilitas Central.** PO 003 dan itemnya tampil. 002 RESTO tersembunyi dari Central. XLSX hasil filter 003 hanya memuat PO 003.
- [ ] **WBS-03 · FAIL penerimaan PO Central.** QA PO `INV-20261213-001` tetap On Checked. Checklist melaporkan tersimpan, lalu Accept ditolak karena bukti wajib belum tercatat.
- [ ] **WBS-03 · FAIL tampilan penutupan Reject.** QA PO `INV-20261213-002` menampilkan In Order setelah Purchasing menutup PO Rejected. Verifikasi status database dan ledger masih terbuka.
- [ ] **WBS-03 · FAIL pembuatan PO RESTO baru.** Form dan review menampilkan Resto cabang. Simpan ditolak constraint nomor invoice duplikat.
- [ ] **WBS-09 · Sign-off tertahan.** Runbook 16 baris berisi 11 PASS, 2 PARTIAL dan 3 FAIL. Isolasi tenant pembanding belum diuji dengan akun staging yang sesuai. Audit McCabe mengukur 105 fungsi/callback di atas 20 pada source kandidat.

Bukti rinci dan cakupan retest tersedia di `BARVENTIS_RETEST_STAGING_PASCA_DEPLOY.md` dan `BARVENTIS_MATRIKS_86_TC_PASCA_DEPLOY.csv`.

### Kandidat PO v17 · Verifikasi lokal

- [x] **TC-PO-066/067 · PASS lokal.** Checklist menolak foto gagal. Bukti privat dan akses tenant diuji. Accept dan retry menghasilkan satu posting, dengan nama pengesah.
- [x] **TC-PO-036/037 · PASS lokal.** Closed Rejected dipertahankan setelah gagal terima, penutupan, dan retry. Badge, filter dan status di jalur ekspor memakai workflow terminal.
- [x] **Regresi RESTO · PASS lokal.** RPC nomor tenant/tanggal WIB menghasilkan serial berbeda untuk Purchasing dan Head Bar. Kasus serial 999 dan kegagalan item setelah header tertulis lulus.
- [x] **McCabe · AUDIT LOKAL.** 102 fungsi/callback di atas 20 pada kandidat. getInvoicesPaged 21 → 17 dan updatePoWorkflowAndSupplier 21 → 16 berdasarkan ESLint classic.
- [ ] **WBS-03 dan WBS-09 · NOT RUN staging v17.** Terapkan migrasi v17 serta build kandidat, ulangi tiga blocker pada web staging, rekonsiliasi WAC/ledger, dan verifikasi dua sesi pembuatan nomor.
- [ ] **WBS-04 · Smoke pascadeploy.** Buat satu fixture QA dispatch dan penerimaan, lalu cek pengesah, foto dan satu posting. Bukti historis staging untuk IBT dua tab tetap tercatat.

Blueprint, bukti lokal, dan langkah retest ada di `BARVENTIS_BLUEPRINT_TIGA_BLOCKER_PO_V17.md` dan `BARVENTIS_LAPORAN_DAN_RUNBOOK_PO_V17.md`.


### Retest staging PO v17 · 13 Desember 2026 WIB

- [x] **WBS-03 / PO-01 · PASS.** Central menampilkan `INV-20261211-003` tujuan `CENTRAL` dengan satu item.
- [x] **WBS-03 / TC-PO-066/067 · PASS bukti, pengesahan, dan posting.** Foto barang wajib. Foto barang dan nota QA tampil setelah reload. PO `INV-20261213-001` diterima oleh `Staf Gudang Central`, dengan satu `PURCHASE_IN +4` (`tx-3265`). Saldo Central 0 → 4 pck setelah penerimaan. Purchasing menutup PO menjadi `Completed` dan jumlah posting tetap satu.
- [x] **WBS-03 / TC-PO-036/037 · PASS status terminal.** PO QA baru `INV-20261213-003` ditolak lalu ditutup oleh Purchasing. Setelah reload, daftar dan detail tetap `Selesai (Rejected)` dan tidak ada posting pembelian untuk fixture tersebut. PO historis `INV-20261213-002` muncul pada filter `Canceled / Rejected`, tersaring dari `In Order`, dan XLSX berisi `CLOSED_REJECTED`.
- [x] **WBS-03 / regresi nomor PO · PASS di browser.** Dua tab Purchasing menghasilkan PO Central `INV-20261213-003` dan `-004`. Dua pengajuan Head Bar menghasilkan `-005` dan `-006` untuk RESTO. Semua nomor unik.
- [x] **WBS-04 / SHIP-01 dan RECV-04 · PASS smoke dan dua tab.** Kiriman `IBT-23220337AA524D80A2A19C92547719F4` mencatat satu OUT (`tx-3267`), pengesah `Ayat (Bar BSD)`, serta satu IN +1 (`tx-3268`). Foto bisa dibuka. Tab kedua menampilkan “Kiriman sudah diterima sebelumnya. Stok tidak berubah.” Saldo akhir Central 3 pck dan BSD 5 pck pada material QA.
- [ ] **WBS-03 / QA-PO-01 · FAIL tampilan catatan.** Detail PO 001 menampilkan fragmen metadata checklist di Catatan PO. Orkestrasi Ayling menelusuri parser metadata pada kandidat dan mencatat uji regresi yang diperlukan.
- [ ] **WBS-09 · Sign-off belum ditutup.** WAC live, metrik pending, tenant/cabang pembanding, penomoran simultan pada koneksi PostgreSQL independen, 86 TC penuh, serta kecocokan SHA staging masih perlu bukti. McCabe kandidat lokal mencatat 102 fungsi/callback di atas 20.

Lihat `BARVENTIS_RETEST_STAGING_PO_V17.md` untuk Requirement vs Actual, referensi ledger, dan batas cakupan.

### Kandidat QA-PO-01 · 13 Desember 2026 WIB

- [x] **WBS-03 / QA-PO-01 · PASS lokal.** Source `3914998` mempertahankan catatan PO, qty/harga asli dan aktual, kesesuaian, waste, serta nomor nota pada dua kali simpan dan reload di Chromium 1440/390 px. Checklist tetap `On Checked` dan tidak memanggil RPC penerimaan.
- [ ] **WBS-03 / QA-PO-01 · BLOCKED retest staging kandidat.** Ulangi kasus dengan fixture Central pada deployment yang bisa dipetakan ke patch. Metadata yang sudah hilang dari catatan lama memerlukan rekonsiliasi tersendiri.
- [x] **WBS-09 / Verifikasi lokal kandidat.** Build berhasil, Vitest source 350/350, lint file berubah 0 error, dan fixture DB PO/role 18 PASS serta 8 PARTIAL. Bukti retest, batas cakupan, dan case terbuka dicatat di matriks.
- [ ] **WBS-09 / Identitas deployment dan migrasi remote.** GitHub menghubungkan `2cd7db7` dengan Vercel `8qp5oDs1wzoYNrKCR6fF6h443dT1`. Alias staging masih menampilkan fingerprint v17 sebelumnya. SHA kandidat pada alias dan migrasi Supabase remote belum terbukti.
- [ ] **WBS-09 / Matriks 86 TC.** 59 PASS, 14 PARTIAL, 0 FAIL, 13 BLOCKED pada lapisan uji yang tercatat. Ada 18 P0 dengan status selain PASS sebelum menjalankan ulang kasus pada deployment kandidat. Sign-off dan ZIP final belum diterbitkan.

Bukti ada di `BARVENTIS_LAPORAN_QA_PO_01.md`, `BARVENTIS_MATRIKS_86_TC_KANDIDAT_QA_PO_01.csv` dan `BARVENTIS_BUKTI_UJI_QA_PO_01.json`.

## WBS-05 · Produksi, costing, opname, master, aset, dan waste

**PIC** QA Operasional + Fullstack · **Branch induk usulan** `fix/barventis-operations-regression`. Pisahkan PR per jalur yang gagal. **TC** COGS-045–048, OPNAME-049, PREP-050–055, PREP-070, COGS-071–072, OPNAME-073, ASSET-074, WASTE-075, MASTER-076–077.

- [ ] Jalankan urutan master material/satuan → produksi dan waste → resep/harga → pemeriksaan saldo/opname. Jalankan breakage dan approval koreksi secara terpisah pada fixture yang dapat di-reset.
- [ ] Verifikasi foto wajib, input qty, source/hasil/ampas, HPP, pricing/POS, serta opname 85 terhadap buku 90. Kunci kebijakan perubahan saldo opname dengan pemilik proses.
- [ ] **Gerbang** Dampak ke stock dan costing sesuai fixture. Kesalahan validasi terlihat di form. Duplikasi commit dan perubahan stok di luar transaksi sasaran tidak muncul pada snapshot.

## WBS-06 · Penjualan, impor, dan analisis resep

**PIC** Fullstack + QA · **Branch induk usulan** `fix/barventis-pos-and-ai-regression`. Pisahkan PR POS dan Express jika ada perubahan. **TC** POS-056–059, AI-060–063, IMPORT-080.

- [ ] Uji cart kosong, respons checkout sukses/gagal/exception dan preservasi keranjang yang benar pada cabang yang sama. Cocokkan order, ledger, dan refresh stok.
- [ ] Sahkan aturan duplikat impor. Uji file yang sama, dua file dengan sebagian baris sama, dan import ulang setelah gagal.
- [ ] Jalankan ulang Express lokal untuk 400, fallback tanpa key, kegagalan provider mock, dan 429. Gunakan schema payload yang disepakati jika ada perubahan endpoint.
- [ ] **Gerbang** Checkout dan import tidak menggandakan order atau stok. Respons AI cocok dengan kontrak. Pengecekan API utama lulus pada baseline yang direvisi.

## WBS-07 · Laporan, expiry, dan konsistensi layar

**PIC** Frontend + QA Reporting · **Branch** `fix/barventis-report-integrity` · **Temuan** F-05 · **TC** REPORT-078–079, REPORT-082, EXPIRY-083.

- [ ] Jalankan sinkronisasi waste dua kali pada cabang/periode tetap, pembacaan workbook Cost Control, dan generate + unduh laporan barista dari fixture yang sama.
- [ ] Uji expiry melewati batas kritis dan peringatan, reload browser, dan pastikan label memberi arti tanpa mengandalkan warna saja.
- [ ] Jalankan alur terkait pada 1440 px dan 390 px, termasuk keyboard, fokus, error, serta kontrol form di modal. Pertahankan judul laporan dan isi workbook sesuai output yang disetujui.
- [ ] **Gerbang** Total, baris, periode, dan cabang hasil cocok sumber. Sinkronisasi stabil saat diulang. Export bisa dibuka dan cocok dengan filter layar.

## WBS-08 · Backup, restore, dan administrasi tenant

**PIC** Owner sistem + Backend/DB + QA · **Branch** `fix/barventis-admin-integrity` · **TC** BACKUP-081 dan ADMIN-084–086.

- [ ] Buat fixture sekali pakai dan snapshot pemulihan. Jalankan restore, penghapusan cabang sasaran, assignment user, dan approval reset sesuai matriks role.
- [ ] Catat target, dampak yang disetujui, konfirmasi, payload hasil, audit log, dan perbandingan snapshot tenant pembanding.
- [ ] **Gerbang** Scope perubahan sesuai target sah, approval dan audit dapat ditelusuri, serta hasil restore sesuai kontrak data.

## WBS-09 · Verifikasi kandidat rilis

**PIC** QA Lead + Maintainer + Product Owner · **Temuan** F-01–F-06 · **TC** Seluruh 86.

- [ ] Jalankan build, lint, Vitest, E2E desktop dan mobile, serta integrasi DB pada kandidat yang sama. Catat versi app/schema, fixture, command, hasil, dan lokasi bukti.
- [ ] Perbarui matriks 86 TC. Semua P0 wajib lulus pada lapisan penerimaannya setelah oracle final. Catat keputusan rilis per P1 yang tersisa.
- [ ] Verifikasi rencana rollback app/schema dan dokumentasikan migrasi serta perubahan perilaku per TC. Dapatkan sign-off QA, pemilik proses, dan maintainer.
- [ ] **Gerbang** Kandidat memiliki sign-off, bukti P0, dan langkah pemulihan yang sudah diuji.

## Kartu review per PR

- [ ] Tujuan tunggal, ID WBS/TC, branch, file yang disentuh, serta oracle yang telah disetujui.
- [ ] Bukti sebelum dan sesudah dari fixture yang sama, dengan lapisan uji jelas.
- [ ] Regresi jalur normal, error, dan retry telah dijalankan sesuai dampak patch.
- [ ] Jika perubahan menyentuh schema, dokumentasikan urutan deploy, kompatibilitas dan pemulihan.
- [ ] Jika scope bergeser, rekam alasan dan keputusan pemilik proses sebelum perubahan ikut masuk PR.
