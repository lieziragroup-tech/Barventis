# Checklist WBS fixing Barventis

**Versi** 26 · rekonstruksi versi 25 dari BARVENTIS_DOKUMENTASI_LENGKAP_DAN_AKUN_DEMO.md (Bagian 4) ditambah retest staging 19 Desember 2026  
**Rekonsiliasi** bagian terakhir "Retest staging P0 lintas role · 19 Desember 2026" · laporan rinci: BARVENTIS_RETEST_P0_LINTAS_ROLE_20261219.md

Urutan kerja **00 Baseline → 01 Akses → 02 Inventory → 03 PO → 04 Pembelian dan transfer → 05 Produksi dan stok → 06 POS dan API → 07 Laporan → 08 Admin → 09 Kandidat rilis**. Jalankan gerbang sesuai urutan. Setelah satu paket memenuhi gerbang, simpan bukti pada tiket paket sebelum paket berikutnya masuk review. Cabang dan penanggung jawab di bawah adalah usulan berdasarkan peran tim.

### WBS-00 · Bekukan baseline

**PIC** QA Lead + Maintainer · **Branch** `fix/barventis-test-baseline` · **Temuan** F-06.

- [x] Verifikasi hash ZIP, petakan 86 TC, dan rekam hasil build, lint, Vitest, Chromium, dan pengujian lokal per lapisan.
- [ ] Kunci revisi kandidat dan urutan migration staging dari katalog fungsi/table/policy. Simpan manifest fixture sintetis dua tenant, dua cabang pada tenant utama, RESTO/CENTRAL, role sah, dan snapshot awal.
- [ ] Buat pemisahan runner Vitest dan Playwright, pin runner, lalu pastikan daftar 3 spec × 2 profil browser dan 20 file Vitest dikenali runner yang sesuai. Koreksi oracle usang melalui review asal requirement.
- [ ] **Gerbang** Baseline tes dapat diulang. Ketiga assertion yang gagal punya disposisi. Account fixture dan seed yang dibutuhkan untuk E2E dapat digunakan pada staging.

### WBS-01 · Matrik akses dan route

**PIC** Frontend + Backend + Product Owner · **Branch** `fix/barventis-role-route-parity` · **Temuan** F-02 · **TC** AUTH-001–008 dan AUTH-039–044.

- [ ] Sahkan aturan per role, cabang, aksi dan tipe data untuk route utama, shortcut Excel, dan invoice legacy tanpa cabang.
- [ ] Satukan aturan akses route yang setara di `src/App.jsx` dan `roleBoundaryUtils.js`. Buktikan batas payload finansial dan kesesuaian dengan kebijakan pencarian/list di backend.
- [ ] **Gerbang** Role yang disetujui menyelesaikan tindakan di jalur yang sah. Hasil route, menu, dan payload sesuai matriks. Bukti tersimpan per role pada desktop dan mobile.

### WBS-02 · Atomic closing dan isolasi cabang

**PIC** Backend/DB + QA · **Branch** `fix/barventis-daily-inventory-atomicity` · **Temuan** F-01, F-03 · **TC** INV-009–029.

- [ ] Tambahkan regresi untuk kegagalan setelah detail ditulis dan sebelum stok/header diperbarui, lalu kunci kontrak branch dari definisi RPC aktif.
- [ ] Terapkan kontrak transaksi pada migration maju dan hubungkan `api.saveDailyInventory`. Verifikasi strategi kolom `terpakai_qty` serta pertahankan draft saat gagal.
- [ ] Uji manual IN, net movement, konversi dan batas input. Uji dua cabang dengan tanggal/lokasi identik, retry identik, dan dua closing bersamaan.
- [ ] **Gerbang** Utuh atau rollback untuk header/detail/saldo/ledger/lot. Satu sesi per lingkup yang sah, reload konsisten, dan UI menampilkan kegagalan saat data gagal tersimpan.

### WBS-03 · Penerimaan dan penutupan PO

**PIC** Fullstack + Purchasing/Head Bar · **Branch** `fix/barventis-po-transitions` · **Temuan** F-04, F-05 (jika jalur terdampak) · **TC** PO-030–038, PO-066–067.

- [ ] Sahkan model status penerimaan dan penutupan. Fixture wajib mencakup `RECEIVED + ACCEPTED`, `REJECTED`, `COMPLETED`, dan status lama yang masih dibaca.
- [ ] Selaraskan resolver, tombol, dan kontrak perubahan status. Buktikan qty cek, penerimaan stok, dan penutupan sebagai langkah berurutan.
- [ ] **Gerbang** Accept memposting stok sekali. Close sesudah Accept menghasilkan `COMPLETED` tanpa menambah stok. Reject ditutup sebagai `CLOSED_REJECTED`. Reload/retry tidak menggandakan hasil, dan bukti sebelum/sesudah tersedia.

### WBS-04 · Pembelian dan transfer

**PIC** Backend/DB + QA Operasional · **Branch** `fix/barventis-stock-movements` · **TC** PUR-064–065 dan TRANSFER-068–069.

- [ ] Uji pembelian +2, reversal, approval transfer dan penerimaan shipment dengan qty aktual berselisih. Catat saldo cabang/lokasi asal dan tujuan, status, dan ledger.
- [ ] Perbaiki hanya titik yang gagal. Pakai ID bisnis yang sama untuk uji retry, periksa saldo dan riwayat setelah reload.
- [ ] **Gerbang** Satu mutasi terukur per operasi bisnis dan reversal hanya menutup target. Transfer/shipment mengikuti status yang disepakati dan menghasilkan saldo yang dapat direkonsiliasi.

#### Retest penerimaan transfer di staging — 11 Desember 2026

- [x] **RECV-03 · PASS UI staging dan fixture DB lokal.** Kiriman D untuk BSD tidak muncul pada akun Head Bar Kasuna di tenant yang sama. Kasuna tidak memiliki aksi terima. Ayat melihat kiriman masih menunggu di BSD dan kemudian menerimanya dengan satu posting `tx-3253` sebesar 1 pck. Fixture DB lokal mencakup penolakan penerimaan langsung dari cabang lain.
- [x] **RECV-04 · PASS dua tab staging.** Dua konfirmasi untuk C menghasilkan satu entri `tx-3250` sebesar 1 pck, saldo tujuan 1 pck, dan satu pengesah. Tab kedua menampilkan bahwa kiriman sudah diterima dan stok tidak berubah. Waktu tumpang tindih transaksi PostgreSQL tidak diukur.
- [x] **RECV-05 · PASS UI staging dan fixture DB lokal.** Pada D, formulir menolak konfirmasi tanpa foto. Kiriman tetap menunggu dan bahan uji belum muncul di stok BSD. Setelah unggah foto, penerimaan sah baru memposting 1 pck sekali.
- [ ] **SHIP-01 · PARTIAL.** Dispatch, cabang tujuan, kuantitas, dan ledger terbukti. Bukti visual yang dibuat dari sisi pengirim masih perlu diverifikasi.

### Prioritas kandidat berikutnya · Dispatch dan PO Central

13 Desember 2026 WIB. Baseline blackbox tanggal 11 Desember dilengkapi dengan pemeriksaan staging dan hasil kandidat lokal `11ca8b9`. Bukti A–D di atas tercatat untuk fixture historis.

| WBS / TC | Baseline terakhir | Bukti untuk menutup |
|---|---|---|
| WBS-04 / SHIP-01 | **FAIL** pada fixture E. Permintaan tetap menunggu setelah dua konfirmasi Central. | E atau fixture pengganti yang ekuivalen terkirim, muncul di BSD, punya satu OUT per item, dan memiliki bukti pengirim sesuai SOP. Kasus stok kurang dan retry lulus. |
| WBS-04 / RECV-01–06 | Riwayat A–D dan satu posting C terverifikasi. Penerimaan baru untuk E **BLOCKED**. | Kiriman QA baru diterima melalui Bar dan Head Bar pada fixture terpisah. Foto wajib, nama pengesah, isolasi Kasuna, satu posting pada dua tab, dan varians qty terverifikasi. |
| WBS-03 / PO-01 | **PARTIAL**. Tujuan PO pada form tersimpan benar. Central belum melihat PO CENTRAL 003. | Central melihat 003 dan itemnya. 002 RESTO serta PO tenant lain di luar hasil. PO QA siap terima memposting satu kali di gudang Central, lalu berakhir sesuai keputusan. |

#### Bukti kandidat lokal dan baseline staging

- [x] **SHIP-01 · PASS pada fixture lokal.** Validasi menolak stok sumber 0 pck tanpa membuat kiriman. Setelah stok fixture cukup, satu konfirmasi dan retry menghasilkan satu IBT serta satu OUT. Pada staging, permintaan E tetap menunggu 1 pck dan Stock Ledger Gudang Central QA menampilkan 0 pck untuk SKU-UMT-037.
- [x] **PO-01 · PASS pada fixture lokal.** Central bisa membuka PO milik tenant yang sama walaupun cabang pencatat berbeda. PO RESTO dan tenant pembanding tidak masuk cakupan. Penerimaan menambah saldo dan WAC di material gudang Central sekali, penutupan tidak memposting ulang, dan padanan item yang hilang membatalkan seluruh posting pada fixture uji. Pada staging, antrean PO Central masih 0.
- [x] **TC-INV-029 · PASS lokal.** Runner DB mengonfirmasi rollback closing. Tes UI kegagalan closing dan pemulihan draft lulus saat dijalankan terisolasi.
- [ ] **Gerbang staging.** Pasang migration `20261213000000_central_flow_readiness.sql` dan rangkaian perubahan aplikasi dari kandidat yang sama. Jalankan retest SHIP-01, PO-01, RECV-01–06 dan catat versi deployment, bukti dan ledger sebelum sign-off.

#### Diagnosis dan implementasi

- [ ] QA merekam build/migrasi, status dan ID permintaan E, hasil RPC, profil serta gudang Central, kecocokan master dan saldo sumber aktual.
- [ ] Backend dan frontend mengatasi penyebab dispatch yang terkonfirmasi. UI menunjukkan status, nomor IBT atau penyebab yang dapat ditindaklanjuti. Kunci satu shipment per permintaan dan satu OUT per item lulus uji retry.
- [ ] QA dan backend membandingkan tenant, cabang asal, lokasi PO 002/003 dan cakupan baca akun Central. Catat filter dari API, wrapper dan RLS aktif.
- [ ] Frontend dan backend menyatukan cakupan daftar, detail/item, statistik, ringkasan dashboard dan export PO Central. Verifikasi kondisi tenant dengan tujuan Central ambigu sebelum memperluas jangkauan.
- [x] Backend memetakan material ke gudang tujuan yang sah. Fixture lokal menguji stok, WAC, ledger, retry dan penutupan tanpa posting tambahan.

#### Retest staging dan sign-off

- [ ] Jalankan TS-01 sampai TS-03 pada build yang sama. Sematkan bukti expected/actual per TC dan saldo sebelum/sesudah untuk semua mutasi.
- [ ] Jalankan regresi desktop/mobile dan tutup gerbang SHIP-01 serta PO-01 setelah bukti lolos. Jalankan regresi WBS-01 atau TC-INV-029 jika patch menyentuh guard akses atau jalur stok/closing terkait.
- [ ] Catat langkah deploy dan pemulihan, hasil review QA dan pemilik proses, serta keputusan rilis di WBS-09.

Blueprint dan langkah eksekusi tersedia di `BARVENTIS_BLUEPRINT_FIXING_FLOW_UTAMA.md` dan `BARVENTIS_RUNBOOK_FIXING_FLOW_UTAMA_STAGING.md`.

#### Hasil retest staging pascadeploy — 13 Desember 2026 WIB

- [x] **WBS-04 · Dispatch dan retry.** Tiga IBT muncul di BSD. Dua konfirmasi atas satu permintaan mengembalikan IBT yang sama dan hanya menghasilkan OUT `tx-3259`. Fixture E ditolak karena sumber 0 pck dan tetap menunggu.
- [x] **RECV-01–06 dan varians · PASS UI staging.** Irpan dan Ayat tercatat sebagai pengesah. Dua tab menerima satu IBT dan menghasilkan hanya satu IN `tx-3263`. Tab kedua menampilkan bahwa kiriman sudah diterima dan stok tidak berubah. Varians 2 → 1 menambah 1 pck. Bukti visual dari sisi pengirim tetap terbuka pada SHIP-01.
- [x] **PO-01 · PASS visibilitas Central.** PO 003 dan itemnya tampil. 002 RESTO tersembunyi dari Central. XLSX hasil filter 003 hanya memuat PO 003.
- [ ] **WBS-03 · FAIL penerimaan PO Central.** QA PO `INV-20261213-001` tetap On Checked. Checklist melaporkan tersimpan, lalu Accept ditolak karena bukti wajib belum tercatat.
- [ ] **WBS-03 · FAIL tampilan penutupan Reject.** QA PO `INV-20261213-002` menampilkan In Order setelah Purchasing menutup PO Rejected. Verifikasi status database dan ledger masih terbuka.
- [ ] **WBS-03 · FAIL pembuatan PO RESTO baru.** Form dan review menampilkan Resto cabang. Simpan ditolak constraint nomor invoice duplikat.
- [ ] **WBS-09 · Sign-off tertahan.** Runbook 16 baris berisi 11 PASS, 2 PARTIAL dan 3 FAIL. Isolasi tenant pembanding belum diuji dengan akun staging yang sesuai. Audit McCabe mengukur 105 fungsi/callback di atas 20 pada source kandidat.

Bukti rinci dan cakupan retest tersedia di `BARVENTIS_RETEST_STAGING_PASCA_DEPLOY.md` dan `BARVENTIS_MATRIKS_86_TC_PASCA_DEPLOY.csv`.

#### Kandidat PO v17 · Verifikasi lokal

- [x] **TC-PO-066/067 · PASS lokal.** Checklist menolak foto gagal. Bukti privat dan akses tenant diuji. Accept dan retry menghasilkan satu posting, dengan nama pengesah.
- [x] **TC-PO-036/037 · PASS lokal.** Closed Rejected dipertahankan setelah gagal terima, penutupan, dan retry. Badge, filter dan status di jalur ekspor memakai workflow terminal.
- [x] **Regresi RESTO · PASS lokal.** RPC nomor tenant/tanggal WIB menghasilkan serial berbeda untuk Purchasing dan Head Bar. Kasus serial 999 dan kegagalan item setelah header tertulis lulus.
- [x] **McCabe · AUDIT LOKAL.** 102 fungsi/callback di atas 20 pada kandidat. getInvoicesPaged 21 → 17 dan updatePoWorkflowAndSupplier 21 → 16 berdasarkan ESLint classic.
- [ ] **WBS-03 dan WBS-09 · NOT RUN staging v17.** Terapkan migrasi v17 serta build kandidat, ulangi tiga blocker pada web staging, rekonsiliasi WAC/ledger, dan verifikasi dua sesi pembuatan nomor.
- [ ] **WBS-04 · Smoke pascadeploy.** Buat satu fixture QA dispatch dan penerimaan, lalu cek pengesah, foto dan satu posting. Bukti historis staging untuk IBT dua tab tetap tercatat.

Blueprint, bukti lokal, dan langkah retest ada di `BARVENTIS_BLUEPRINT_TIGA_BLOCKER_PO_V17.md` dan `BARVENTIS_LAPORAN_DAN_RUNBOOK_PO_V17.md`.


#### Retest staging PO v17 · 13 Desember 2026 WIB

- [x] **WBS-03 / PO-01 · PASS.** Central menampilkan `INV-20261211-003` tujuan `CENTRAL` dengan satu item.
- [x] **WBS-03 / TC-PO-066/067 · PASS bukti, pengesahan, dan posting.** Foto barang wajib. Foto barang dan nota QA tampil setelah reload. PO `INV-20261213-001` diterima oleh `Staf Gudang Central`, dengan satu `PURCHASE_IN +4` (`tx-3265`). Saldo Central 0 → 4 pck setelah penerimaan. Purchasing menutup PO menjadi `Completed` dan jumlah posting tetap satu.
- [x] **WBS-03 / TC-PO-036/037 · PASS status terminal.** PO QA baru `INV-20261213-003` ditolak lalu ditutup oleh Purchasing. Setelah reload, daftar dan detail tetap `Selesai (Rejected)` dan tidak ada posting pembelian untuk fixture tersebut. PO historis `INV-20261213-002` muncul pada filter `Canceled / Rejected`, tersaring dari `In Order`, dan XLSX berisi `CLOSED_REJECTED`.
- [x] **WBS-03 / regresi nomor PO · PASS di browser.** Dua tab Purchasing menghasilkan PO Central `INV-20261213-003` dan `-004`. Dua pengajuan Head Bar menghasilkan `-005` dan `-006` untuk RESTO. Semua nomor unik.
- [x] **WBS-04 / SHIP-01 dan RECV-04 · PASS smoke dan dua tab.** Kiriman `IBT-23220337AA524D80A2A19C92547719F4` mencatat satu OUT (`tx-3267`), pengesah `Ayat (Bar BSD)`, serta satu IN +1 (`tx-3268`). Foto bisa dibuka. Tab kedua menampilkan “Kiriman sudah diterima sebelumnya. Stok tidak berubah.” Saldo akhir Central 3 pck dan BSD 5 pck pada material QA.
- [ ] **WBS-03 / QA-PO-01 · FAIL tampilan catatan.** Detail PO 001 menampilkan fragmen metadata checklist di Catatan PO. Orkestrasi Ayling menelusuri parser metadata pada kandidat dan mencatat uji regresi yang diperlukan.
- [ ] **WBS-09 · Sign-off belum ditutup.** WAC live, metrik pending, tenant/cabang pembanding, penomoran simultan pada koneksi PostgreSQL independen, 86 TC penuh, serta kecocokan SHA staging masih perlu bukti. McCabe kandidat lokal mencatat 102 fungsi/callback di atas 20.

Lihat `BARVENTIS_RETEST_STAGING_PO_V17.md` untuk Requirement vs Actual, referensi ledger, dan batas cakupan.

#### Kandidat QA-PO-01 · 13 Desember 2026 WIB

- [x] **WBS-03 / QA-PO-01 · PASS lokal.** Source `3914998` mempertahankan catatan PO, qty/harga asli dan aktual, kesesuaian, waste, serta nomor nota pada dua kali simpan dan reload di Chromium 1440/390 px. Checklist tetap `On Checked` dan tidak memanggil RPC penerimaan.
- [ ] **WBS-03 / QA-PO-01 · BLOCKED retest staging kandidat.** Ulangi kasus dengan fixture Central pada deployment yang bisa dipetakan ke patch. Metadata yang sudah hilang dari catatan lama memerlukan rekonsiliasi tersendiri.
- [x] **WBS-09 / Verifikasi lokal kandidat.** Build berhasil, Vitest source 350/350, lint file berubah 0 error, dan fixture DB PO/role 18 PASS serta 8 PARTIAL. Bukti retest, batas cakupan, dan case terbuka dicatat di matriks.
- [ ] **WBS-09 / Identitas deployment dan migrasi remote.** GitHub menghubungkan `2cd7db7` dengan Vercel `8qp5oDs1wzoYNrKCR6fF6h443dT1`. Alias staging masih menampilkan fingerprint v17 sebelumnya. SHA kandidat pada alias dan migrasi Supabase remote belum terbukti.
- [ ] **WBS-09 / Matriks 86 TC.** 59 PASS, 14 PARTIAL, 0 FAIL, 13 BLOCKED pada lapisan uji yang tercatat. Ada 18 P0 dengan status selain PASS sebelum menjalankan ulang kasus pada deployment kandidat. Sign-off dan ZIP final belum diterbitkan.

Bukti ada di `BARVENTIS_LAPORAN_QA_PO_01.md`, `BARVENTIS_MATRIKS_86_TC_KANDIDAT_QA_PO_01.csv` dan `BARVENTIS_BUKTI_UJI_QA_PO_01.json`.


#### Retest web QA-PO-01 · 14 Desember 2026 WIB

- [x] **QA-PO-01 / TC-PO-066 · PASS staging untuk simpan baru.** QA PO 004 mempertahankan qty, harga, kesesuaian, waste, nota, catatan, dan bukti setelah dua siklus simpan/reload. Catatan pesanan bebas fragmen metadata dan pencatatan checklist menghasilkan nol posting pembelian.
- [ ] **Data historis PO.** Catatan PO 001 tetap memuat fragmen metadata lama. Nilai historis dibiarkan utuh untuk rekonsiliasi.
- [x] **TC-TRANSFER-068/069 dan RECV-03 · PASS web staging.** Untuk satu IBT tercatat `tx-3270 OUT -1` di Central dan `tx-3271 IN +1` di BSD. Dua tab Bar mempertahankan Ayat sebagai pengesah. Bar Kasuna tidak melihat kiriman BSD.
- [x] **TC-COGS-071/072, TC-ASSET-074, TC-MASTER-076, TC-REPORT-079 · PASS pada fixture.** Resep 100 GR, harga Rp15.000 di POS, satu breakage, master bahan dan workbook Cost Control telah diverifikasi.
- [ ] **TC-WASTE-075 · FAIL.** `waste_logs_source_type_check` menolak pembuatan waste. Saldo fixture tetap 2 pck tanpa log dan tanpa mutasi waste. TC-REPORT-078 masih memerlukan fixture sumber waste yang berhasil disimpan.
- [ ] **TC-AUTH-042 dan TC-MASTER-077 · FAIL terhadap matriks.** Central melihat nominal PO meski oracle membatasi nominal. Head Bar dapat mengubah saldo fixture langsung setelah konfirmasi sendiri, tanpa approval terpisah.
- [ ] **WBS-09 · Sign-off terbuka.** Dari 27 kasus terbuka, 7 PASS, 10 PARTIAL, 3 FAIL, dan 7 BLOCKED. GitHub `f5588277` terhubung ke deploy sukses Vercel dengan source QA-PO-01 identik. Fingerprint alias baru terlihat. Pemetaan alias resmi dan hasil katalog migrasi Supabase remote belum tersedia.

Bukti terbaru ada di `BARVENTIS_RETEST_STAGING_QA_PO_01.md` dan `BARVENTIS_MATRIKS_86_TC_LIVE_QA_PO_01.csv`.


#### Lanjutan QA · 14 Desember 2026 WIB

- [x] **TC-AUTH-042 · PASS staging setelah klarifikasi.** Central boleh melihat nominal PO Central. Detail PO 004 menampilkan harga Rp17, subtotal Rp34, dan total Rp34.
- [x] **TC-MASTER-077 · PASS staging setelah klarifikasi.** Koreksi manual Head Bar boleh langsung dengan alasan dan jejak audit. Satu `OPNAME_ADJ +2` (`tx-3272`) dan satu `ADJUST_STOCK` atas nama Irpan ditemukan untuk fixture `MAT-5792`. Rule approval justifikasi EOD dan event tetap berlaku.
- [x] **TC-WASTE-075 · PASS lokal.** Migrasi `20261214000000_align_waste_log_source_types.sql` mengatasi `23514`. Fixture PostgreSQL mencatat saldo 2 → 1 pck, satu log, satu posting, retry duplikat, dan penolakan lintas cabang serta stok kurang.
- [x] **TC-WASTE-075 · PASS web staging.** Irpan menyimpan sekali. Catatan Limbah `WST-3274` dan Stock Ledger `tx-3274` menunjukkan satu `WASTE -1`. Resto 2 → 1 pck, Central tetap 0 pck.
- [x] **TC-WASTE-075 · PASS rekonsiliasi Supabase staging.** SQL pascaretest mengonfirmasi Resto 1 pck, Central 0 pck, satu transaksi `WASTE`, delta −1, dan satu baris `waste_logs` pada `MAT-5792`.
- [x] **TC-REPORT-078 · PASS staging untuk ulang satu log.** Dua klik **Tarik dari Log Harian** di Berita Acara BSD Desember tetap satu baris × 1 pck dan tidak membuat mutasi stok tambahan.
- [x] **WBS-07 / TC-REPORT-078 · PASS lokal untuk dua kejadian waste satu material.** Penggabungan memakai ID log stabil. Dua transaksi fixture PostgreSQL `355` dan `356` tampil sebagai dua baris × 1 pck setelah kedua tarikan dan reload di Chromium desktop/mobile. Sinkronisasi tidak mengirim operasi tulis.
- [x] **WBS-07 / TC-REPORT-078 · PASS staging untuk dua log pada satu material.** Di BSD, periode Desember 2026, tab Berita Acara dimulai dari log `WST-3276` saja. Setelah log `WST-3277` dibuat, kedua tarikan menampilkan dua baris `MAT-5793`, masing-masing 1 pck. Ledger tetap memiliki dua mutasi `WASTE −1` sesudah tarikan. Saldo Resto berubah 2 → 0 pck karena kedua waste, dan Central tetap 0 pck.

Bukti live satu log ada di `BARVENTIS_RETEST_STAGING_WASTE_075_REPORT_078.md`. Bukti dua log ada di `BARVENTIS_RETEST_BERITA_ACARA_ID.md` untuk kandidat lokal dan `BARVENTIS_RETEST_STAGING_BERITA_ACARA_ID.md` untuk staging. Langkah verifikasi ada di `BARVENTIS_RETEST_DAN_RUNBOOK_WASTE_075.md`.

### WBS-05 · Produksi, costing, opname, master, aset, dan waste

**PIC** QA Operasional + Fullstack · **Branch induk usulan** `fix/barventis-operations-regression`. Pisahkan PR per jalur yang gagal. **TC** COGS-045–048, OPNAME-049, PREP-050–055, PREP-070, COGS-071–072, OPNAME-073, ASSET-074, WASTE-075, MASTER-076–077.

- [ ] Jalankan urutan master material/satuan → produksi dan waste → resep/harga → pemeriksaan saldo/opname. Jalankan breakage dan approval koreksi secara terpisah pada fixture yang dapat di-reset.
- [ ] Verifikasi foto wajib, input qty, source/hasil/ampas, HPP, pricing/POS, serta opname 85 terhadap buku 90. Kunci kebijakan perubahan saldo opname dengan pemilik proses.
- [ ] **Gerbang** Dampak ke stock dan costing sesuai fixture. Kesalahan validasi terlihat di form. Duplikasi commit dan perubahan stok di luar transaksi sasaran tidak muncul pada snapshot.

### WBS-06 · Penjualan, impor, dan analisis resep

**PIC** Fullstack + QA · **Branch induk usulan** `fix/barventis-pos-and-ai-regression`. Pisahkan PR POS dan Express jika ada perubahan. **TC** POS-056–059, AI-060–063, IMPORT-080.

- [ ] Uji cart kosong, respons checkout sukses/gagal/exception dan preservasi keranjang yang benar pada cabang yang sama. Cocokkan order, ledger, dan refresh stok.
- [ ] Sahkan aturan duplikat impor. Uji file yang sama, dua file dengan sebagian baris sama, dan import ulang setelah gagal.
- [ ] Jalankan ulang Express lokal untuk 400, fallback tanpa key, kegagalan provider mock, dan 429. Gunakan schema payload yang disepakati jika ada perubahan endpoint.
- [ ] **Gerbang** Checkout dan import tidak menggandakan order atau stok. Respons AI cocok dengan kontrak. Pengecekan API utama lulus pada baseline yang direvisi.

### WBS-07 · Laporan, expiry, dan konsistensi layar

**PIC** Frontend + QA Reporting · **Branch** `fix/barventis-report-integrity` · **Temuan** F-05 · **TC** REPORT-078–079, REPORT-082, EXPIRY-083.

- [x] Jalankan sinkronisasi waste dua kali pada cabang dan periode tetap. Pada staging BSD Desember 2026, kedua log pada `MAT-5793` tampil sekali per ID dan ledger tetap sama sesudah sinkronisasi.
- [x] **TC-REPORT-078 · PASS filter staging.** Fixture MAT-5793 tetap dua baris di BSD Desember, nol setelah tarikan BSD November, dan nol setelah tarikan Kasuna Desember.
- [ ] Lanjutkan pembacaan workbook Cost Control dan pembuatan serta unduhan laporan barista dari fixture yang sama.
- [ ] Uji expiry melewati batas kritis dan peringatan, reload browser, dan pastikan label memberi arti tanpa mengandalkan warna saja.
- [ ] Jalankan alur terkait pada 1440 px dan 390 px, termasuk keyboard, fokus, error, serta kontrol form di modal. Pertahankan judul laporan dan isi workbook sesuai output yang disetujui.
- [ ] **Gerbang** Total, baris, periode, dan cabang hasil cocok sumber. Sinkronisasi stabil saat diulang. Export bisa dibuka dan cocok dengan filter layar.

### WBS-08 · Backup, restore, dan administrasi tenant

**PIC** Owner sistem + Backend/DB + QA · **Branch** `fix/barventis-admin-integrity` · **TC** BACKUP-081 dan ADMIN-084–086.

- [ ] Buat fixture sekali pakai dan snapshot pemulihan. Jalankan restore, penghapusan cabang sasaran, assignment user, dan approval reset sesuai matriks role.
- [ ] Catat target, dampak yang disetujui, konfirmasi, payload hasil, audit log, dan perbandingan snapshot tenant pembanding.
- [ ] **Gerbang** Scope perubahan sesuai target sah, approval dan audit dapat ditelusuri, serta hasil restore sesuai kontrak data.

### WBS-09 · Verifikasi kandidat rilis

**PIC** QA Lead + Maintainer + Product Owner · **Temuan** F-01–F-06 · **TC** Seluruh 86.

- [ ] Jalankan build, lint, Vitest, E2E desktop dan mobile, serta integrasi DB pada kandidat yang sama. Catat versi app/schema, fixture, command, hasil, dan lokasi bukti.
- [ ] Perbarui matriks 86 TC. Semua P0 wajib lulus pada lapisan penerimaannya setelah oracle final. Catat keputusan rilis per P1 yang tersisa.
- [ ] Verifikasi rencana rollback app/schema dan dokumentasikan migrasi serta perubahan perilaku per TC. Dapatkan sign-off QA, pemilik proses, dan maintainer.
- [ ] **Gerbang** Kandidat memiliki sign-off, bukti P0, dan langkah pemulihan yang sudah diuji.

#### Kandidat gerbang go-live · 14 Desember 2026 WIB

- [x] Build lokal, pemisahan runner, dan retest kandidat. Vitest 356/356, Playwright 6/6 desktop/mobile, dan ESLint 0 error dengan 261 warning. McCabe mencatat 102 fungsi/callback di atas 20.
- [x] Verifikasi kandidat lokal untuk Olah Bahan Head Bar, sidebar mobile, API JSON, fallback analisis, dan Cost Control. Akses Olah Bahan dan routing API gagal pada staging lama.
- [x] **TC-ADMIN-084 dan TC-ADMIN-086 · PASS lokal.** Hapus cabang dibatasi ke Owner tenant, rollback membatalkan seluruh perubahan, dan reset memerlukan Superadmin. Retry mempertahankan data baru dan audit tunggal.
- [ ] **TC-BACKUP-081 · FAIL staging lama.** Backup Owner ditolak karena bucket tidak ada. Kandidat menambah bucket privat dan arsip JSON. COGS dan material asli perlu cadangan yang terverifikasi sebelum aksi destruktif. Restore cadangan penuh masih terbuka.
- [ ] **WBS-09 · Go-live tertahan.** Deploy kandidat staging, bukti semua P0 pada kandidat yang sama, pemetaan target produksi, dan latihan pemulihan proyek masih memerlukan bukti.

Lihat BARVENTIS_LAPORAN_DAN_GERBANG_GO_LIVE.md dan DEPLOY_STAGING_GO_LIVE.md.

#### Retest deployment staging 15171db · 14 Desember 2026 WIB

- [x] **Arsip COGS dan material · PASS rekonsiliasi.** Jumlah payload cocok dengan manifest pada 954 baris, termasuk 150 material, 70 resep dan 292 bahan resep. Tidak ditemukan ID ganda atau referensi bahan resep yang hilang dari arsip.
- [ ] **TC-AI-060–063 · FAIL staging.** Deploy Vercel tercatat sukses, tetapi health dan analisis resep memberi HTTP 500. Health mengembalikan FUNCTION_INVOCATION_FAILED. Hotfix Web handler menunggu verifikasi staging.
- [ ] **TC-BACKUP-081 · FAIL staging.** Owner melihat tombol Backup JSON, tetapi unggah masih gagal dengan Bucket not found. Katalog Supabase dan latihan pemulihan proyek perlu diverifikasi.
- [ ] **Olah Bahan Head Bar · BLOCKED retest staging.** Build baru tersedia. Sesi browser aktif adalah Owner, dan shortcut staging belum aktif di build ini.
- [ ] **WBS-09 · Go-live tertahan.** API, backup dan pemulihan masih terbuka.

#### Retest deployment staging ecc95dd · 14 Desember 2026 WIB

- [x] **API · PASS staging untuk health dan analisis.** Health mengirim JSON status ok. Payload invalid mendapat HTTP 400 dan payload valid HTTP 200 dengan HPP Rp2.000 pada fixture. HTTP 500 yang tercatat pada deployment sebelumnya tidak terulang.
- [x] **TC-BACKUP-081 / simpan dan unduh · PASS staging.** Owner membuat arsip JSON pukul 13.23 WIB dan berhasil mengunduh ulang arsip 13 tabel dari riwayat.
- [ ] **TC-BACKUP-081 / cakupan tenant · FAIL staging.** Ekspor aplikasi tertinggal 3 material dan 6 biaya lokasi Gudang Central QA dibanding ekspor SQL. Patch lokal menggunakan jalur baca lintas cabang Owner dengan filter tenant dan RLS yang sama. Ulangi unduhan dan rekonsiliasi setelah redeploy.
- [ ] **TC-BACKUP-081 / restore · BLOCKED.** Pemulihan database dan Storage masih belum dibuktikan pada target terpisah.
- [ ] **Olah Bahan Head Bar · BLOCKED staging.** Sesi yang tersedia adalah Owner dan shortcut demo tidak tampil.

#### Retest staging patch cakupan backup 2ea2f1e · 14 Desember 2026 WIB

- [x] **TC-BACKUP-081 / cakupan backup Owner · PASS staging.** Owner membuat arsip pada pukul 14.54 WIB dan mengunduh ulang JSON berisi 13 tabel. Ketiga material dan keenam biaya lokasi Gudang Central QA identik dengan hasil SQL pada semua kolom. Total tenant juga cocok sebanyak 150 material dan 300 biaya lokasi.
- [x] **Pembanding uji restore siap.** Arsip JSON dapat dipakai untuk rekonsiliasi data operasional dan mendokumentasikan sembilan record Central QA sebagai kontrol.
- [ ] **TC-BACKUP-081 / eksekusi restore penuh · BLOCKED.** Verifikasi project ref target terpisah, snapshot database Supabase, serta salinan objek Storage terkait sebelum eksekusi. Layar Pulihkan Data mengarahkan ke administrator.
- [ ] **WBS-09 · Go-live terbuka.** Lanjutkan gerbang pemulihan dan gerbang operasional lain yang masih terbuka.

Lihat BARVENTIS_RETEST_STAGING_2EA2F1E.md.

#### Persiapan uji restore Supabase · 14 Desember 2026 WIB

- [x] **TC-BACKUP-081 / verifier restore · PASS lokal.** Sembilan record dari arsip Owner dimuat ke PostgreSQL in-memory dengan DDL Barventis. Verifikasi cocok untuk 3 material dan 6 biaya lokasi Central QA. Kasus biaya berubah, record hilang, cabang salah, dan record tambahan terdeteksi.
- [x] **Pembanding Storage · PASS fixture lokal.** Dua file QA cocok. Perubahan satu byte dan file hilang terdeteksi.
- [x] **TC-BACKUP-081 / database staging sebelum restore · PASS live.** Koneksi read-only ke Barventis `nooqzgaagmiaykxjqoaj` pada 15.15 WIB. Semua kolom 3 material dan 6 biaya lokasi Central QA cocok dengan arsip Owner pukul 14.54 WIB. ID hilang, tambahan, dan berubah kosong.
- [x] **Backup Storage sumber · PASS.** 20/20 objek diunduh dari staging dan cocok dengan ukuran serta ETag katalog. Arsip privat dan manifest SHA-256 mencakup 14 bukti kiriman, 4 bukti PO dan 2 arsip tenant (25.558.867 byte).
- [x] **Restore dan verifikasi byte Storage · PASS untuk 20 key sumber.** Unduhan independen dari tiga bucket privat target cocok nama, ukuran dan SHA-256 seluruh objek.
- [ ] **Kesetaraan katalog dan akses Storage · PARTIAL.** Katalog target berisi 25 entri (20 sesuai manifest, 4 file sementara, 1 penanda folder). Uji akses sebagai role aplikasi masih menunggu restore database.
- [x] **Proyek uji terpisah · PASS.** Barventis Restore QA (`jixywvvlkjvavbcevllh`) aktif di organisasi staging, Singapura, dengan penawaran biaya USD 0 per bulan. Sumber staging `nooqzgaagmiaykxjqoaj` terpisah.
- [x] **TC-BACKUP-081 / restore terbatas Central QA · PASS target live.** Pada 15.24 WIB, SQL setelah commit mengonfirmasi 3/3 material dan 6/6 biaya lokasi dari backup Owner identik pada semua kolom di `restore_qa_probe`. ID hilang, tambahan, dan berubah kosong. Dua tabel ber-RLS dan skema tidak dapat diakses `anon` atau `authenticated`.
- [ ] **Snapshot database · BLOCKED.** Dashboard aktif mengonfirmasi bahwa plan Free tidak menyediakan project backups. Jalur CLI memerlukan koneksi PostgreSQL terotorisasi. File dump penuh belum tersedia. Siapkan penanganan dua job Cron yang aktif di sumber.
- [ ] **TC-BACKUP-081 / restore database penuh · BLOCKED.** Pada 15.59 WIB, staging dan skema probe target lulus lagi untuk 3 material dan 6 biaya lokasi. Target masih memiliki 0 tabel aplikasi di skema `public`. Penutupan membutuhkan rekonsiliasi hasil restore penuh, kesetaraan katalog dan uji akses role.

Lihat BARVENTIS_RUNBOOK_UJI_RESTORE_SUPABASE.md.

### Kandidat P0 Oktober 2026 · ESB, satuan, GAP dan lot

- [x] **WBS-06 · Mapping dan hasil simpan lokal.** Chromium dengan workbook asli memverifikasi Head Bar, pilihan ID, nama sebagai lookup bila kode kosong, tanda terima, dan retry. PostgreSQL lokal membuktikan transaksi atomik dan stok fisik tetap.
- [x] **WBS-05/06 · Paritas satuan dan HPP lokal.** Dua mode master baru tersedia. EOD OUT, POS, Resep dan Menu Pricing memakai konversi bersama. Tes mencakup 1 g, 250 g, 250 ml/750 ml, faktor konflik, dan biaya bahan langsung.
- [x] **WBS-07 · GAP harian lokal.** Aktual Kasuna 2 pcs, teori 1 pcs, GAP +1 pcs. GAP nol terverifikasi dipisah dari teori yang tidak diketahui.
- [x] **WBS-02 · Atomic closing FEFO lokal.** Penerimaan membentuk lot resmi. OUT menurunkan master dan lot dari 3 ke 1 pcs, satu ledger −2. Kegagalan alokasi mengembalikan draft, saldo, lot dan ledger ke snapshot awal.
- [ ] **WBS-02/05 · Selaraskan Waste dan Produksi dengan lot.** RPC Waste lama terbukti menurunkan master 3→2,5 sementara lot tetap 3 pcs. Closing menolak dan menjaga draft. Perbaiki posting serta pembatalan dan uji ulang kedua lokasi.
- [ ] **WBS-09 · Penerimaan staging kandidat.** Kandidat lokal 14 PASS / 2 PARTIAL dari 16 TC. Verifikasi build, lima migrasi, dua sesi independen dan kontrak ekspor. Tutup OCT-11 setelah Latte Kasuna memiliki dasar master sah, dan OCT-16 setelah kebijakan mismatch outlet disepakati.
- [ ] **WBS-09 · Sign-off lintas modul.** Retest cakupan di luar P0 dalam matriks 86 TC dan verifikasi pemulihan staging.

- [x] **Staging, 15 Desember 2026 WIB · Pemeriksaan web.** Frontend P0 menampilkan outlet, mapping Head Bar Kasuna, serta hasil MINUMAN 218 baris, 483 unit menu, Rp10.527.000.
- **Riwayat sebelum pemasangan, 15 Desember 2026 WIB · Migrasi P0 belum aktif saat pemeriksaan awal.** Simpan ESB dan teori harian belum tersedia di Supabase, presisi saldo masih dua desimal, dan guard FEFO kandidat belum terpasang. EOD fixture lama 22 masih memiliki master 1 pcs dan lot 3 pcs. Retest tulis menunggu lima migrasi dan verifikasi RPC.

#### Retest staging lanjutan · 15 Desember 2026 WIB

- [x] **WBS-02/06 · Migrasi dan transaksi fixture Oktober.** Enam migrasi inti lulus verifikasi katalog 9/9 Oktober dan 8/8 Owner. Dua tab ESB mendapat referensi #9 dengan satu omzet dan satu fakta teori. Reload web menampilkan teori POS 1 pcs dan stok fisik 1 pcs. Fixture closing menunjukkan lot/master 1 pcs, satu OUT, dan GAP +1 pcs. Fixture closing dibatalkan.
- [x] **WBS-01/07 · Follow-up database Owner.** Migrasi 10500, 10600 dan 10800 aktif. Empat view mengikuti RLS. Uji staging pada fixture membuktikan daftar, undangan terikat, perubahan role/cabang, penolakan akun nonaktif di Data API, serta total finance lintas cabang. Fixture dibatalkan.
- [x] **WBS-01 · Storage akun nonaktif di database staging.** Policy restrictive sudah aktif dan pemeriksaan skema Owner lulus 9/9. Akun QA aktif mendapat metadata bukti cabang dan akun nonaktif mendapat nol baris serta ditolak oleh Data API. Fixture dibatalkan.
- [ ] **WBS-01/07 · Uji web kandidat sesudah deploy frontend.** Dashboard Owner, undangan dan pencabutan sesi lintas perangkat, pembukaan file via browser, serta rute role lain menunggu bukti hosted. Head Bar lulus smoke pembukaan 13 modul.
- [x] **WBS-08 · Rekonsiliasi Storage untuk persiapan restore.** Arsip 20/20 objek cocok SHA-256 dan metadata live cocok kunci serta ukuran 20/20 objek sumber. Restore QA masih memiliki lima objek ekstra dan nol tabel aplikasi di public.
- [x] **WBS-02 · Uji volume closing FEFO lokal.** Closing 10–500 material dengan dua lot per bahan lulus rekonsiliasi dan penolakan retry. Median 500 bahan 5,93 detik pada PGlite satu koneksi.
- [x] **WBS-02/05 · Konsistensi Waste dan lot kandidat lokal.** RESTO 3 → 1,75 → 3, CENTRAL 4 → 3,5 → 4, serta retry dan rollback lulus.
- [x] **WBS-02/05 · Waste database staging.** 10900/10910 aktif. FEFO RESTO 3 → 1,75 → 3, CENTRAL 4 → 3,5, retry dan audit lulus dengan fixture rollback.
- [x] **WBS-02 · Rekonsiliasi fixture Oktober lama.** Master dan lot masing-masing 1 pcs, satu OUT −2 tetap tercatat, satu mutasi lot dan satu audit dipulihkan.
- [ ] **WBS-02/05 · Waste web staging.** Uji pencatatan, pembatalan, dua lokasi, retry, audit dan Berita Acara pada frontend yang memakai RPC v19.
- **WBS-05 · Temuan awal Olah Bahan dan Split Bahan.** Reproduksi lokal menemukan 9 kegagalan produksi, termasuk salah lokasi, saldo negatif, lot dan valuasi HPP berbeda satuan, posting parsial, serta retry ganda. Perlu rancangan posting atomik dan keputusan alokasi biaya multi-output serta Berita Acara ampas.
- [ ] **WBS-02/05/08/09 · Gerbang produksi.** Selesaikan penerimaan Waste dan Produksi, restore database lengkap, dan uji aman reset/hapus cabang serta transaksi lintas role. 10700 adalah opsi penahanan terpisah sampai aksi destruktif lulus.

#### Retest staging lanjutan · 16 Desember 2026 WIB

- [x] **WBS-05 · Olah Bahan dan Split Bahan di database staging.** 11000, 11010, dan 11020 aktif. Trimming 500 gr menjadi 300 ml tercatat sebagai 0,3 L dan ampas 100 gr terkait batch. Split Rp6.000 terbagi Rp2.000/Rp4.000. Satu batch untuk setiap request, saldo master cocok dengan lot, dan fixture dibatalkan.
- [x] **WBS-05 · Dua Waste sah untuk satu material di database staging.** Dua ID log aktif, satu retry deduplikatif, dan saldo master serta lot masing-masing 2,25. Fixture dibatalkan.
- [x] **WBS-07 · Ampas Berita Acara pada Chromium lokal.** Dua batch untuk material sama menghasilkan dua baris. Dua tarikan ulang mempertahankan kedua ID dan jumlah baris.
- **WBS-05/07/09 · Riwayat pemeriksaan sebelum redeploy.** URL manifest semula masih mengarah ke dashboard. Hasil setelah redeploy tercatat di bawah.
- [ ] **WBS-08/09 · Restore database dan sign-off produksi.** Restore QA belum memiliki tabel aplikasi pada skema public. Go-live menunggu bukti restore penuh dan penerimaan web lintas role.

#### Retest web staging build `9ba1fd6` · 16 Desember 2026 WIB

- [x] **WBS-09 · Identitas build.** Manifest Vercel memuat SHA `9ba1fd6ce1082727a6195818bff9a7ca534b85ca` dan 14 migrasi aplikasi, sesuai paket.
- [x] **WBS-05 / TC-WASTE-075 · Waste Resto di web.** Head Bar Kasuna menyimpan dua Waste untuk satu material uji. ID WST-3309 dan WST-3310 memiliki ledger −1 dan −2 pcs. Saldo master dan lot masing-masing 4 → 1 pcs, Central tetap 0.
- [x] **WBS-05 / TC-PREP-070 · Olah Bahan dan Split lewat web.** Trimming dengan tiga foto mencatat 500 gr → 300 ml sebagai 0,3 L pada satu lot. Ampas 100 gr terkait batch, rendemen lintas dimensi kosong, dan HPP hasil Rp20.000/L. Split 220 ml dan 0,44 L membagi Rp6.000 menjadi Rp2.000 dan Rp4.000. Dua batch debit 0,5 kg masing-masing, master dan lot asal berakhir 2 kg. Ledger memiliki dua OUT dan tiga IN produksi tanpa tambahan Waste ampas.
- [x] **WBS-07 / TC-REPORT-078 · Deduplikasi Berita Acara di web.** Dua Waste material sama dan satu ampas produksi tetap tiga baris setelah dua kali Tarik Ulang dan reload. Pemilihan periode yang menunggu pemuatan memberi November 0 dan Desember 3. Backend menyembunyikan Waste Kasuna dan menolak ampas Kasuna untuk Head Bar BSD.
- [x] **WBS-07 / TC-REPORT-078 · Respons saat periode diubah cepat. Ditutup 19 Des 2026 pada `ecb2d28`: lima pergantian cepat berakhir Desember 3 baris di Head Bar Kasuna dan BSD (web staging).** Pada satu pergantian cepat November → Desember, Desember terpilih tetapi baris kosong hingga Tarik Ulang. Reproduksi ini terpisah dari hasil deduplikasi. Verifikasi bahwa hasil permintaan lama tidak dapat menimpa periode terbaru.
- [x] **WBS-01 / TC-AUTH-002 · Guard web.** Head Bar Kasuna mendapat 403 pada Kelola Akun. Halaman Permintaan PO menawarkan aksi ajukan untuk Head Bar.
- [x] **WBS-04 / REQ-01 · Permintaan web Head Bar.** Keranjang kosong memblokir simpan. Satu permintaan Kasuna 1 pcs berstatus Menunggu, lalu pembatalan menutup antrean. Verifikasi database memberi 0 permintaan aktif, 0 kiriman dan stok Resto tetap 1 pcs.
- [x] **WBS-01/03/04 · P0 backend lintas role.** Enam role dikenali. Head Bar bisa meminta dari cabangnya, Bar serta Head Bar lintas cabang ditolak, dan Purchasing tidak bisa dispatch. Central melihat fixture READY, dispatch dan retry menghasilkan satu OUT. Cabang lain tidak melihat atau menerima kiriman. Bar cabang tujuan ditolak saat belum punya bukti. Retry Bar dan Head Bar pada kiriman historis C mempertahankan pengesah dan satu posting. RPC PO Central menampilkan subtotal/total dan mengecualikan Resto. Purchasing dapat melihat PO Central melalui aksesnya sendiri dan ditolak oleh RPC finance Owner, yang menghasilkan satu baris untuk Owner.
- [ ] **WBS-02/03/04/05/09 · Penerimaan web lintas role.** Sesi web yang tersedia adalah Head Bar Kasuna. Masih perlu uji browser Owner, Bar, Central, Purchasing dan Superadmin, termasuk PO tuntas, bukti dan konfirmasi penerimaan baru, pembatalan Waste sesuai role, serta Waste Central.
- [ ] **WBS-08/09 · Keputusan produksi.** Sign-off P0 masih terbuka. Restore penuh database aplikasi juga masih menunggu bukti.

#### Kandidat perbaikan periode Berita Acara · `ecb2d28`

- [x] **WBS-07 / TC-REPORT-078 · Respons terlambat, Chromium desktop dan ponsel.** Skenario terkontrol gagal pada `9ba1fd6`: respons November yang datang setelah Desember mengosongkan rekap Desember. Pada `ecb2d28`, hanya hasil dari permintaan aktif yang diterapkan, termasuk saat Tarik Ulang tertunda lalu pengguna berpindah bulan.
- [x] **WBS-07 / TC-REPORT-078 · Baris dan ID kandidat lokal.** Fixture dua Waste dari material yang sama dan satu ampas tetap tiga baris di Desember setelah dua kali Tarik Ulang dan reload. November menampilkan nol baris fixture. Build dari ekstraksi ZIP lulus, bersama 408/408 Vitest dan 22/22 Chromium.
- [x] **WBS-01 · P0 guard kandidat lokal.** Chromium menguji enam role pada desktop dan ponsel. Owner dapat membuka Kelola Akun. Head Bar, Bar, Central dan Purchasing dapat membuka Mutasi Gudang. Superadmin dapat membuka konsol tenant. Rute di luar izin menuju 403. Tombol Minta Barang tersedia untuk Head Bar dan Buat Mutasi tersedia untuk Central. Bar dan Purchasing tidak mendapat tombol tersebut.
- [x] **WBS-01 · Guard Superadmin di Vercel staging.** Sesi Head Bar memperoleh 403 pada `/superadmin`, pada build staging `9ba1fd6`.
- [x] **WBS-07/09 / TC-REPORT-078 · Retest web kandidat, 17 Desember 2026 WIB.** Manifest staging setelah reload memuat `ecb2d2878c784067f8224105b2e8d6dcc566a072`. Dalam sesi Head Bar Kasuna, November selesai memuat tanpa baris fixture. Lima pergantian berturut-turut berakhir di Desember dengan dua baris Waste yang berbeda dan satu ampas yang memiliki referensi batch. Setelah dua tarikan log dan reload, hasil tetap tiga baris tanpa duplikasi. Uji yang menahan respons secara terkontrol tercatat pada Chromium lokal.
- [ ] **WBS-01/03/04/09 · P0 lintas role di staging. Dijawab sebagian pada 19 Des 2026, lihat bagian terakhir: Superadmin dan Bar Kasuna BLOCKED.** Sesi browser yang tersedia pada putaran ini hanya Head Bar Kasuna. Penerimaan langsung dengan sesi QA Owner, Bar, Central, Purchasing dan Superadmin masih terbuka beserta PO dan penerimaan barang lintas sesi.

### Retest staging P0 lintas role · 19 Desember 2026

Build `ecb2d28` pada https://barventis-v2.vercel.app, enam akun demo, web staging. Rincian dan bukti: BARVENTIS_RETEST_P0_LINTAS_ROLE_20261219.md. Keputusan rilis tetap **NO-GO**.

**Ringkasan** 52 langkah: 30 PASS, 3 FAIL, 3 PARTIAL, 11 BLOCKED, 5 NOT RUN.

#### WBS-01 · Akses dan route
- [x] **TC-AUTH-001 · PASS web.** Tanpa sesi, empat rute (dashboard, kelola-akun, superadmin, transfer) menuju /login.
- [x] **TC-AUTH-002 · PASS web desktop.** `/superadmin` ditolak untuk Head Bar BSD, Head Bar Kasuna, Bar, Central, Purchasing dan Owner. Matriks guard enam role pada Lampiran A laporan.
- [x] **TC-AUTH-042 · PASS web.** Central melihat Rp17, subtotal Rp34 dan total Rp34 pada PO Central 004. Daftar Central hanya berisi PO CENTRAL.
- [ ] **Guard mobile 390 px · NOT RUN.**
- [ ] **Superadmin · BLOCKED.** Tidak ada akun verifikasi. Konsol tenant, aksi tenant dan audit tindakan belum teruji.
- [ ] **Bar Kasuna · BLOCKED.** `bar.kasuna@umatis.id` tidak terhubung ke cabang Kasuna.

#### WBS-02 · Closing dan isolasi cabang
- [ ] **Closing harian normal dan gagal terkontrol (TC-INV-023–029) · BLOCKED.** Kunci EOD menutup 146 bahan BSD sekaligus dan tidak ada fixture sekali pakai atau injeksi kegagalan dari UI.

#### WBS-03 · Penerimaan dan penutupan PO
- [x] **TC-PO-066 / QA-PO-01 · PASS web + arsip.** PO 002: setelah simpan selesai dan reload, centang, qty, harga, waste, No. Nota dan catatan bertahan; foto tersimpan; nol transaksi.
- [x] **TC-PO-067 / TC-PUR-064 · PASS web + arsip.** PO 004: satu `PURCHASE_IN` tx-3321 +2 CENTRAL; WAC Central Rp9; Close tidak menambah posting. Keterbatasan: tanpa snapshot sebelum.
- [x] **Reject · PASS web + arsip.** Alasan wajib; Reject lalu Close memberi `CLOSED_REJECTED`, nol posting, Central MAT-5790 tetap 3,0.
- [x] **TC-PO-036/037 · PASS UI.** "Selesaikan PO" pada Accepted dan Rejected; status terminal hanya Detail dan PDF.
- [ ] **TC-PO-038 · NOT RUN.** Finalisasi ulang pada status terminal belum dicoba.
- [ ] **Waste pada penerimaan · PARTIAL.** Datang 2 dan waste 1 menghasilkan `PURCHASE_IN` +2 tanpa waste; butuh keputusan spesifikasi (F-6).
- [ ] **Gerbang WBS-03 belum ditutup.** Reload/retry Accept dan bukti sebelum aksi belum lengkap.

#### WBS-04 · Pembelian dan transfer
- [x] **REQ-01 · PASS web.** Keranjang kosong memblokir simpan; QA-19DES-REQ-A Menunggu dan bertahan setelah reload.
- [x] **TC-TRANSFER-068 / SHIP-01 · PASS web + arsip.** Stok sumber kurang ditolak tanpa delta; dispatch memberi satu IBT, satu OUT (tx-3323) dan satu IN (tx-3324); retry memakai IBT yang sama.
- [x] **TC-TRANSFER-069 / RECV-01/03/04/05 · PASS web + arsip.** Foto wajib (validasi UI), satu IN, pengesah Ayat, sesi basi menerima pesan "sudah diterima" tanpa mengubah stok. Isolasi Head Bar Kasuna terbukti.
- [ ] **SHIP-01 bukti foto pengirim · PARTIAL.** Tidak ada unggah foto pada alur Kirim (F-5).
- [ ] **F-1 · FAIL (tampilan).** Saldo dan ledger Central basi beberapa menit setelah dispatch; posting benar pada 16.00.45 UTC.
- [ ] **F-2 · FAIL.** Dispatch dan receipt IBT tidak menulis audit log.
- [ ] **F-7 · FAIL (UX).** Form terima menampilkan "Bahan" dan satuan "-".
- [ ] **TC-PUR-065 (reversal) · NOT RUN.**
- [ ] **Bar cabang lain tidak melihat · BLOCKED** (Bar Kasuna).

#### WBS-06 · Penjualan dan impor
- [ ] **ESB Head Bar, GAP dan TC-IMPORT-080 · BLOCKED.** Tidak ada berkas ESB fixture.

#### WBS-07 · Laporan
- [x] **TC-REPORT-078 · PASS web staging `ecb2d28` (Kasuna dan BSD).** November 0, Desember 3, lima pergantian cepat, Tarik Ulang ×2 dan reload stabil, tanpa kebocoran antar cabang.
- [ ] **Dashboard Owner · PARTIAL.** Cabang dan Semua Cabang cocok aritmetika dengan ledger dan Cost Control, tetapi Rp209.785 Central seluruhnya OUT dispatch antar-cabang (F-3) dan nilai OUT memakai harga terakhir (F-4).

#### WBS-08 · Backup, restore dan administrasi tenant
- [x] **TC-BACKUP-081 / pembuatan dan unduh · PASS web + arsip.** `barventis-backup-2026-12-19T16-30-17-842Z-0b…`: 13 tabel, isi cocok tx-3321..3324 dan invoice 004/002.
- [ ] **TC-BACKUP-081 / restore penuh dan snapshot · BLOCKED (G3).**
- [ ] **Kelola Akun · PARTIAL.** Daftar terbukti (8 akun aktif). Undang, pindah cabang, ubah role dan nonaktifkan BLOCKED (butuh kotak masuk fixture; enam akun demo tidak boleh diubah).
- [ ] **TC-ADMIN-084/085/086 · BLOCKED.** Aksi destruktif menunggu G3 dan fixture disposable.
- [ ] **Isolasi tenant pembanding · BLOCKED.**

#### WBS-09 · Catatan G1
- [x] **Identitas build.** Manifest memuat `ecb2d2878c784067f8224105b2e8d6dcc566a072`, 14 migrasi.
- [ ] **G1 P0 lintas role belum lengkap.** Terbukti: Head Bar BSD (transfer, Berita Acara), Head Bar Kasuna, Central, Bar BSD, Purchasing, Owner (sebagian). Terbuka: closing, ESB, Superadmin, Bar Kasuna, mobile, isolasi tenant, audit IBT.
- [ ] **Sign-off QA, pemilik proses dan maintainer · belum ada.**
- [ ] **Keputusan rilis · NO-GO.**

### Tindak lanjut keputusan pemilik dan hardening · 20–22 Desember 2026

Rincian, bukti dan lapisan uji: BARVENTIS_STATUS_EKSEKUSI_20261221.md. Lapisan: DB live (migrasi sudah diterapkan), browser lokal dengan Supabase live, dan tes otomatis. Kode klien belum dideploy ke Vercel sampai dipush. Keputusan rilis tetap tergantung G1 penuh, G3 dan sign-off.

#### WBS-04 · Transfer antar cabang
- [x] **F-2 / F-4 / F-7 · PASS (DB live + browser lokal).** Alur Head Bar BSD minta, Central kirim, Bar BSD terima dengan foto: satu OUT Central −1 @ Rp9 (WAC), satu IN Resto +1 @ Rp9, audit `INTER_BRANCH_DISPATCH` dan `INTER_BRANCH_RECEIVE`, dialog terima menampilkan nama bahan dan satuan.
- [x] **F-5 · Keputusan pemilik.** Hanya foto bukti terima dan jumlah diterima yang wajib. Tanpa perubahan kode.
- [ ] **F-1 · Masih terbuka.** Penyebab saldo/ledger Central basi belum terbukti.

#### WBS-03 · Penerimaan dan penutupan PO
- [x] **F-6 · Keputusan pemilik: PO merujuk stok masuk (jumlah diterima).** Perilaku dipertahankan. Tafsir waste pada penerimaan perlu dikonfirmasi pemilik.
- [x] **O-b · PASS (DB live + browser lokal).** PO ditolak memakai satu acuan `CLOSED_REJECTED`, dijaga migrasi `20261220000000`. Tolak oleh Central lalu "Selesaikan PO" oleh Purchasing berakhir "Selesai (Rejected)".

#### WBS-07 · Laporan dan Stock Ledger
- [x] **O-a · Selesai.** WAC tampil di samping harga terakhir; kolom stok mengikuti lokasi role.
- [x] **O-e · Tanpa perubahan.** Dashboard Owner default BSD. Toast checklist PO muncul sekitar 5 detik setelah simpan karena unggah foto.
- [x] **F-13 · Selesai.** RPC ampas Berita Acara tidak lagi dipanggil dengan cabang kosong oleh peran cabang (sebelumnya 403 dua kali per kunjungan).
- [x] **Upload POS (ESB) dengan ekspor Oktober 2026 · PASS (produksi + Supabase live).** Pratinjau, filter kategori, kolom Subtotal, simpan BSD dan Kasuna, dan penolakan impor ulang file yang sama. Rincian: BARVENTIS_UJI_ESB_COST_CONTROL_20261222.md.
- [x] **F-14 · Live.** DELETE pada `transactions` dan `stock_opnames` tidak lagi dibatalkan diam-diam oleh trigger kunci periode (migrasi `20261222000000`). "Timpa Baru" terbukti tidak menggandakan penjualan: total Oktober BSD Rp150.488.000 dan Kasuna Rp10.527.000 sama dengan ekspor.
- [ ] **O-c / validasi Cost Control Oktober · Terbuka.** Sistem belum punya data pembelian dan stock opname Oktober, jadi pemakaian dan rasio workbook belum bisa direproduksi. Fitur impor Pembelian Harian dan Stock Opname ada (Head Bar bisa mengakses). Kegagalan format workbook (hanya sheet pertama F-15, tanggal harian F-16, header opname F-17) dan handler sisa temuan (nama bahan beda ejaan F-18, satuan dan FULL/BROKEN F-19, MARKETLIST dan kolom TOTAL F-20, pembulatan tampilan F-21, peringatan penyimpangan harga F-22) sudah dikerjakan, lulus 591 tes otomatis, dan live di Vercel (uji browser lokal dan produksi, 0 tulis ke database). Masih terbuka untuk pemilik: memutuskan baris di panel "Perlu keputusan Anda" (satuan ambigu seperti Cup Glass Ice/Hot, nama yang tidak ada di master), merapikan nama master, dan memutuskan apakah impor pembelian boleh menimpa harga master. Workbook Umatis memuat tiga selisih yang perlu konfirmasi pemilik: subtotal 6 Okt kurang Rp502.000, selisih Rp937.424 antara dua cara hitung pemakaian, dan Rp106.000 antara kolom TOTAL pembelian (diketik manual pada 4 baris; sistem kini memperingatkan dan memakai QTY x harga).
- [ ] **Closing harian · Menunggu berkas pemilik.**

#### WBS-01 · Akses dan isolasi (keamanan DB)
- [x] **S-1 · Live.** `anon` tidak lagi dapat mengeksekusi `factory_reset_atomic`, `request_tenant_reset`, `bulk_pos_sync`; approve reset hanya Superadmin.
- [x] **S-3 · Live.** Permintaan reset hanya lewat RPC; approve hanya untuk `PENDING`.
- [x] **S-2 · Live.** 17 fungsi `SECURITY DEFINER` ber-`p_tenant_id` kini menolak tenant bukan miliknya; hapus dan salin cabang khusus Owner/Superadmin.
- [x] **S-1b · Live.** 17 RPC penulis tidak lagi dapat dieksekusi `anon`.
- [x] **Isolasi RLS antar cabang dan tenant · PASS (DB live, simulasi role).** Head Bar dan Bar BSD/Kasuna, Central, Purchasing, Owner; tidak ada baris tenant lain.
- [ ] **T-5 · Audit lanjutan** fungsi legacy yang sudah punya cek identitas parsial.
- [ ] **Bar Kasuna di browser · BLOCKED.** `bar.kasuna@umatis.id` tidak terhubung ke cabang; kredensial `barista.kasuna@umatis.id` bukan akun demo.

#### WBS-08 · Administrasi tenant
- [x] **F-8 / F-9 / F-10 · Selesai (tes komponen + browser lokal).** Konfirmasi ketik-nama, alasan tolak, rute dan hasil `COMPLETED` Superadmin.
- [x] **F-11 · Selesai (tes + browser lokal).** Owner mengelola cabang lewat tab "Cabang": tambah, buka Salin Data, hapus dengan ketik kode, tanpa sisa data.
- [ ] **F-12 · Keputusan.** Menu "Pengaturan" Head Bar buntu (cek `sub_role` tidak cocok).
- [ ] **T-1 / T-2 · Keputusan.** "Reset Data Permanen" lama di panel Akses & Toko dan tidak ada UI `requestTenantReset`. Sejak F-14 diperbaiki, hapus dari klien pada jalur ini benar-benar menghapus.
- [ ] **T-3 · Audit untuk `delete_tenant_permanently` dan `approve_tenant_reset`.**
- [ ] **T-4 / T-6 · Backup dan restore.** `restore_tenant_backup_atomic` hanya stub; tidak ada bukti restore.
- [ ] **Superadmin · Pengujian manual pemilik** memakai BARVENTIS_QA_CHECKLIST_SUPERADMIN_20261221.md.

### Kartu review per PR

- [ ] Tujuan tunggal, ID WBS/TC, branch, file yang disentuh, serta oracle yang telah disetujui.
- [ ] Bukti sebelum dan sesudah dari fixture yang sama, dengan lapisan uji jelas.
- [ ] Regresi jalur normal, error, dan retry telah dijalankan sesuai dampak patch.
- [ ] Jika perubahan menyentuh schema, dokumentasikan urutan deploy, kompatibilitas dan pemulihan.
- [ ] Jika scope bergeser, rekam alasan dan keputusan pemilik proses sebelum perubahan ikut masuk PR.