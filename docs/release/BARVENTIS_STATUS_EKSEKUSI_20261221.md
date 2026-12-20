# Barventis · Status Eksekusi Lanjutan (20–22 Des 2026)

Tindak lanjut dari `BARVENTIS_RETEST_P0_LINTAS_ROLE_20261219.md`, `BARVENTIS_PRD_FIX_RILIS_20261219.md` dan jawaban pemilik atas 12 pertanyaan. Semua data uji adalah data uji (tenant `test1`, "Resto Umatis"). Tidak ada kata sandi, token, atau tautan bertanda tangan di dokumen ini.

Lapisan bukti dipisah supaya tidak tertukar:

- **DB live** = project Supabase "Barventis" (`nooqzgaagmiaykxjqoaj`), migrasi sudah diterapkan langsung.
- **Browser lokal** = kode di repo ini dijalankan lokal (Vite) tetapi memakai Supabase live dan akun demo.
- **Tes otomatis** = Vitest, tanpa jaringan.
- **Belum di Vercel** (hanya berlaku bila baris tidak bertanda Live): kode klien belum dideploy. Per 20 Des 2026, seluruh kode sampai F-22 sudah live (lihat bagian "Keadaan rilis produksi"). Matriks 86 TC (`..._20261219.csv`) sengaja **tidak** diubah putaran ini, karena belum ada eksekusi TC pada build yang terpasang.

## 1. Keputusan pemilik → hasil

| Butir | Keputusan | Hasil | Bukti |
|---|---|---|---|
| F-3 | Pengeluaran Owner tidak menghitung OUT mutasi antar cabang | Sudah berlaku (migrasi `20261219000000`, live) | DB: laporan Des Rp56.038 cocok hitungan independen (19 Des) |
| F-4 | Dispatch bernilai WAC | Sudah berlaku. Putaran ini: Central OUT −1 @ Rp9 (tx-3328), Resto IN +1 @ Rp9 (tx-3329). Sebelum perbaikan OUT bernilai 0 (tx-3323) | DB live + browser lokal |
| F-2 | Audit dispatch/receive | `INTER_BRANCH_DISPATCH` dan `INTER_BRANCH_RECEIVE` tercatat pada alur baru (05:40 dan 05:42 UTC) | DB live + browser lokal |
| F-7 | Form terima menampilkan nama dan satuan | Dialog memuat "QA Staging Isolasi Cabang D 20261211", dikirim 1, diterima 1, satuan pck | Tangkapan layar browser lokal |
| F-5 | Hanya foto bukti terima dan jumlah diterima yang wajib; foto pengirim tidak | Perilaku sudah demikian; tidak ada perubahan kode | Browser 19 Des + tes |
| F-6 | PO merujuk stok masuk | Stok masuk = jumlah diterima, perilaku dipertahankan. **Tafsir saya**: waste pada penerimaan tidak dipotong lagi dari stok masuk. Koreksi bila maksud Anda lain | Tidak ada perubahan |
| O-a | WAC di samping harga terakhir; kolom stok mengikuti lokasi role | Selesai (commit `4d9d2f0`) | Tes + browser lokal |
| O-b | PO ditolak = satu acuan (`CLOSED_REJECTED`) dan cek dampak ke kasus lain | Selesai: klien memakai satu acuan, migrasi `20261220000000` menjaga di DB (live). PO `INV-20261219-001` berakhir `CLOSED_REJECTED`; "Total Belanja" lokal Rp209.043 (produksi lama Rp259.047 karena ikut menghitung PO ditolak) | DB live + browser lokal |
| O-e | Dashboard Owner default BSD, bukan semua cabang | Sudah berlaku; "Semua Cabang" tidak disimpan, pilihan cabang per tab. Toast checklist PO muncul sekitar 5 detik setelah Simpan (unggah foto) dan tampil 4 detik: bukan defect | Browser lokal |
| O-c | Anda akan kirim berkas | **Menunggu berkas** | - |
| ESB / closing | Berkas akan dilampirkan | **Menunggu berkas** | - |
| Superadmin | Anda cek sendiri | Checklist `BARVENTIS_QA_CHECKLIST_SUPERADMIN_20261221.md` disiapkan, dengan fixture tenant `qafixture20des` | - |
| Bar / Head Bar per cabang, RLS terpisah | Dibuktikan lewat simulasi role di DB live (bagian 4) | PASS | DB live |

## 2. Temuan baru dan perbaikannya

| ID | Temuan | Perbaikan | Status |
|---|---|---|---|
| F-8 | Konfirmasi ketik-nama untuk hapus tenant dan setujui reset hilang; alasan tolak penyesuaian stok tidak diminta | `promptAction` + `ConfirmDialogHost` mode prompt; `SuperAdminPanel` wajib ketik nama; `StockAdjustments` wajib alasan | Fix, tes 6/6 + mutasi (5/6 gagal di kode lama) |
| F-9 | Rute Superadmin `logs` dan `reset-approvals` tidak terdaftar | Rute dan 4 menu Superadmin ditambahkan; Owner/Purchasing/Head Bar ke `/unauthorized` | Fix, browser lokal |
| F-10 | Hasil reset `COMPLETED` tidak dikenali | `describeResetOutcome` | Fix, tes |
| S-1 | `anon` boleh mengeksekusi `factory_reset_atomic`, `request_tenant_reset`, `bulk_pos_sync`; `approve_tenant_reset` bisa dipakai non-Superadmin | Migrasi `20261221000000` | **Live**, diverifikasi |
| S-3 | Role apa pun (Head Bar, Bar, Purchasing, Central) bisa `INSERT` langsung ke `tenant_reset_requests` dengan status APPROVED; `approve_tenant_reset` tidak memeriksa status | Migrasi `20261221000001`: policy INSERT dihapus, approve hanya untuk `PENDING` | **Live**, diverifikasi |
| S-2 | 17 fungsi `SECURITY DEFINER` ber-`p_tenant_id` tanpa cek identitas. `delete_branch_cascade_v16` bahkan tanpa otorisasi sama sekali (Head Bar dapat menghapus seluruh data cabang lewat modal UI karena RPC melewati RLS `branches`) | Migrasi `20261221000002`: `bv_assert_tenant_scope_v21` disuntikkan sebagai penginisialisasi DECLARE (agar tidak tertelan `EXCEPTION WHEN OTHERS`); `clone_branch_data` dan `delete_branch_cascade_v16` khusus Owner/Superadmin | **Live**, diverifikasi |
| S-1b | 17 fungsi penulis lain masih bisa dieksekusi `anon` | Migrasi `20261221000003` mencabut `PUBLIC`/`anon` | **Live**, diverifikasi |
| F-11 | Owner tidak punya UI untuk tambah/ubah/hapus cabang (tab "Akses & Toko" hanya untuk Head Bar/Supervisor/Superadmin) | Tab "Cabang" khusus Owner pada Pengaturan (`TenantAdminPanel onlyTabs`). Panel penuh tidak dibuka untuk Owner karena memuat "Reset Data Permanen" lama | Fix, tes 4/4 + browser lokal |
| F-13 | Berita Acara memanggil RPC ampas dengan cabang kosong pada render pertama → 403 dua kali per kunjungan Head Bar (data akhirnya benar) | Panggilan ditunda sampai cabang aktif ada (Owner/Superadmin tetap boleh cabang kosong) | Fix, browser lokal: 0 respons ≥400 |
| F-14 | Trigger kunci periode pada `transactions` dan `stock_opnames` berakhir `RETURN NEW`, yang NULL pada DELETE, sehingga **setiap DELETE dibatalkan diam-diam**. Akibat: impor ESB "Timpa Baru" menyisakan penjualan lama dan menghitung ganda di Cost Control (ditemukan saat uji data Oktober) | Migrasi `20261222000000`: kembalikan `OLD` pada DELETE. Rincian dan bukti: `BARVENTIS_UJI_ESB_COST_CONTROL_20261222.md` | **Live**, diverifikasi DB (dibatalkan) dan browser produksi |
| F-15 | Impor Pembelian Harian dan Stock Opname hanya membaca sheet pertama workbook, sehingga workbook SO BARISTA utuh ditolak ("Kolom wajib tidak ditemukan") | `BulkImport` memeriksa semua sheet, memilih yang kolomnya cocok (petunjuk nama sheet per halaman), menampilkan sheet yang dibaca dan kotak pilih sheet bila lebih dari satu cocok | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Tes otomatis dan browser lokal (pratinjau, 0 tulis) |
| F-16 | Kolom TANGGAL berisi angka hari 1–31 dibaca sebagai nomor seri Excel, ditolak, lalu diam-diam diganti tanggal form (semua pembelian Oktober bertanggal 20 Des) | Angka 1–31 dibaca sebagai hari pada bulan dan tahun di form; sel kosong mewarisi tanggal baris sebelumnya; hari yang tidak ada pada bulan itu jadi galat baris; pratinjau menampilkan rentang tanggal | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Tes otomatis dan browser lokal: tanggal tersebar 2026-10-01 s/d 10-30 |
| F-17 | Header opname workbook ("Name Of Item", "Sisa Stok", baris header ke-5) tidak dikenali | Alias header, pencarian baris header sampai baris 15, pencocokan nama tanpa beda huruf besar/kecil dan spasi ganda | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Tes otomatis dan browser lokal: Resto 92 cocok / 27 nama tidak ada; Central 38 / 17 |
| F-18 | Nama bahan di workbook beda ejaan dari master ("jeruuk pontianak", "Dilmah (...)", "Coffee Bean") menggagalkan baris tanpa jalan keluar (opname Resto 27, Central 17, pembelian 69 baris) | Panel "Perlu keputusan Anda": kandidat master dengan skor, "Pilih rekomendasi (≥85%)", "Daftarkan sebagai bahan baru" (pembelian), ulang hanya baris yang dipilih. Tidak ada penebakan diam-diam | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Tes otomatis dan browser lokal (0 tulis): Resto 85→90 berhasil, Central 32→36, pembelian 71→100 setelah rekomendasi |
| F-19 | Satuan opname workbook ("pck/grm", "grm", "pcs") dan FULL/BROKEN tidak dipetakan; satuan di workbook ditentukan oleh harga, bukan label | `opnameImportUnits`: faktor dipilih dari kecocokan harga file vs master (satuan label, satuan stok, atau isi kemasan); total dipecah FULL (bulat) + BROKEN (pecahan); harga tak sejalan ditolak dengan pesan dan jadi pilihan manual; kuantitas 0 selalu diterima | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Tes otomatis (17) dan browser lokal |
| F-20 | Sheet MARKETLIST ikut terdaftar pada opname; kolom TOTAL pembelian yang diketik manual (4 baris, Rp106.000) tidak terdeteksi; satuan pembelian yang tak bisa dikonversi menggagalkan penyimpanan di RPC | `sheetExclude` untuk MARKETLIST; peringatan TOTAL vs QTY x harga (sistem memakai QTY x harga); satuan yang tak bisa dikonversi menunggu keputusan faktor (qty dikali N, harga dibagi N), bukan diganti label | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Tes otomatis dan browser lokal |
| F-21 | Tampilan kuantitas opname dibulatkan ke bilangan bulat (`toFixed(0)`): 0,2 pck tampil 0 dengan selisih 0 (bug lama) | `formatQty` (maks. 3 desimal) pada buku, fisik, selisih, dan ringkasan | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Browser lokal: Cinamon powder total 0,2 |
| F-22 | Impor pembelian menyimpan harga file sebagai harga master tanpa pemeriksaan harga (mis. Nutrijelly Lychee Rp50.000 vs master Rp5.600) sehingga HPP resep bergeser diam-diam | Peringatan penyimpangan harga >25% (per satuan master) di panel peringatan impor | **Live di Vercel** (verifikasi produksi, lihat "Keadaan rilis produksi"). Tes otomatis dan browser lokal: 3 baris ditandai pada workbook Oktober |
| F-23 | Pembelian (termasuk impor) menimpa `price/new_price` master dengan harga nota, sehingga HPP resep dan nilai stok bergeser tiap pembelian. Dikerjakan Codex dan disebut "F-22" pada WBS v29 miliknya; di repo diberi nomor F-23 karena F-22 sudah dipakai peringatan harga | DB: migrasi `20261222000001` (RPC `atomic_record_purchase_location_wac` tidak lagi mengubah harga master). Klien: Master Bahan hanya mengirim harga bila diubah eksplisit, audit pembelian tidak ditulis ulang pada retry duplikat, teks peringatan harga diperbarui | **DB live** (versi `20261220092455`, diverifikasi MD5 dengan berkas repo). **Klien live di Vercel** sejak push `main` `26111c4..9677027` atas persetujuan pemilik. Bukti Codex di Vercel Preview `5f7e79b`: 6 dari 6 pemeriksaan lulus; spot-check DB oleh saya: nota #958 2 pck x Rp110.000, `prev_unit_price` Rp220.000, harga master akhir Rp240.000 (edit eksplisit) |
| F-24 | Kolom "Expired (Opsional)" pada keranjang Pembelian tetap terlihat opsional untuk bahan yang dilacak kedaluwarsanya (FEFO); tanpa tanggal, stok masuk tanpa lot dan bahan ditandai "perlu rekonsiliasi lot" (temuan Codex) | Bahan dengan `expiry_tracking_enabled` membawa penanda `expiry_required` ke keranjang: label "Wajib", input berborder merah, dan penyimpanan diblok dengan pesan nama bahan (`findMissingExpiry`). Bahan lain tetap opsional. Di tenant demo saat ini 0 bahan yang dilacak, jadi alur demo tidak berubah | Fix + tes. **Live di Vercel** sejak push `main` `9677027..0707203` atas persetujuan pemilik; diverifikasi di produksi (browser, 0 tulis). Spesifikasi e2e Head Bar ikut diperbarui (lihat catatan e2e di bawah) |
| F-25 | (F-12 terdahulu) Menu "Pengaturan" Head Bar menuju `/sistem?tab=config`, tetapi Head Bar nyata (`role=Bar`, `sub_role=HEAD_BAR`) hanya melihat tab Buku Stok, sehingga menu itu buntu | Tautan hanya tampil bila `canAccessSettings` benar. Izin Head Bar tidak diperluas (Stock Ledger sudah ada di menu kerja); keputusan akses Head Bar ke Akses & Toko tetap milik pemilik | Fix + tes. **Live di Vercel** sejak push `main` `9677027..0707203` atas persetujuan pemilik; diverifikasi di produksi (browser, 0 tulis). Spesifikasi e2e Head Bar ikut diperbarui (lihat catatan e2e di bawah) |
| F-26 | Dashboard Central menampilkan PO `CLOSED_REJECTED` sebagai "Requested" (temuan Codex pada putaran uji commit `4eae30e`, P1, 2 dari 2 reload). Layar PO Central benar ("Selesai (Rejected)"), DB benar (nol posting), dan `isPoAwaitingWork` tidak menghitungnya sebagai antrean; yang salah hanya label. Penyebab: `getWorkflowStatusVisual` (`roleBoundaryUtils.js`) tidak mengenal `CLOSED_REJECTED`, `ACCEPTED`, dan `ON_CHECKED`, sehingga ketiganya jatuh ke label bawaan "Requested". Tabel label kedua ini terpisah dari `PO_STATUS_BADGE_META` yang dipakai layar PO. Status `ACCEPTED` sudah ada di data nyata, jadi salah label yang sama bisa terlihat di produksi. Dipakai juga oleh dashboard Purchasing dan Head Bar | Tiga cabang ditambahkan pada `getWorkflowStatusVisual`: `CLOSED_REJECTED` jadi "Selesai (Rejected)" (merah, label sama dengan layar PO), `ACCEPTED` jadi "Accepted", `ON_CHECKED` jadi "On Checked". Penjaga kesamaan: tes gagal bila status baru ditambah ke `PO_STATUS_BADGE_META` tetapi terlupa di dashboard | Fix + 8 tes (`poStatusVisualDashboard.test.jsx`, termasuk render nyata `CentralDashboardView`); tanpa perbaikan 6 dari 8 gagal. Vitest 609/609, e2e 22/22. **Live di Vercel** sejak push `main` `4eae30e..6554322` atas persetujuan pemilik; diverifikasi di produksi (lihat di bawah) |

### Hasil verifikasi per perbaikan keamanan (rolled-back, akun demo asli)

- **S-3**: INSERT langsung oleh Head Bar ditolak (42501). `request_tenant_reset` oleh Head Bar ditolak. Owner mengajukan untuk tenantnya: berhasil. Owner approve: ditolak ("Hanya Super Admin"). Superadmin approve/reject pada baris `COMPLETED`/`APPROVED` ditolak ("sudah diproses"). Approve `PENDING` → `COMPLETED`; reject `PENDING` → `REJECTED`; approve kedua pada baris yang sama ditolak. Tidak ada sisa data.
- **S-2**: Head Bar hapus cabang ditolak (pesan khusus Owner). Head Bar `generate_invoice_number` tenant lain ditolak. Bar Kasuna `clone_branch_data` dan `atomic_record_waste` tenant lain ditolak. Owner `delete_branch_cascade_v16` dan `bulk_pos_sync` tenant lain ditolak (42501 keras). Owner hapus cabang fixture tenantnya sendiri: berhasil. Purchasing `generate_invoice_number` tenantnya: berhasil. Superadmin lolos. Pemanggil tanpa `auth.uid()` lolos (jalur internal). Skrip rollback mengembalikan 17 fungsi identik byte-per-byte (md5).
- **Klien**: semua pemanggilan `p_tenant_id` di `src/` memakai tenant sesi (`requireTenantId`, `getActiveTenantId`, `ctx.tenantId`), jadi tidak ada pemanggil sah yang kena guard baru.

## 3. Pengujian browser lokal setelah S-1/S-1b/S-2 (Supabase live, akun demo)

| Alur | Hasil |
|---|---|
| Owner: Pengaturan → Cabang → Tambah → Salin Data (membuka modal) → Hapus dengan ketik kode | Berhasil; tombol hapus nonaktif sebelum centang; kode salah menolak; sesudah hapus daftar kembali 3 cabang; tidak ada sisa di DB; 0 respons ≥400 |
| Navigasi menu seluruh role (Head Bar BSD, Head Bar Kasuna, Bar BSD, Bar tanpa cabang, Central, Purchasing, Owner) | 0 respons ≥400 dan 0 error halaman, kecuali F-13 (sudah diperbaiki, diuji ulang) |
| Alur transfer: Head Bar BSD minta → Central kirim → Bar BSD terima dengan foto | Berhasil; 1 OUT, 1 IN, 2 audit |

## 4. RLS antar cabang dan tenant (simulasi role di DB live, dibatalkan)

Pembanding tanpa RLS: transactions BSD 2643 / Kasuna 22 / Central 16 / tanpa cabang 4 / tenant lain 428; materials BSD 147 / Kasuna 6 / Central 3 / tenant lain 650.

| Role | Hasil |
|---|---|
| Head Bar BSD, Bar BSD | Hanya baris BSD (transactions 2643, invoices 5 semua RESTO) |
| Head Bar Kasuna, Bar Kasuna | Hanya baris Kasuna (transactions 22, materials 6, waste 2, opname 1, invoices 0) |
| Central | Hanya baris Central (transactions 16, materials 3, invoices 10 CENTRAL, purchase_entries 2) |
| Purchasing | Baris BSD dan 15 PO (CENTRAL 10, RESTO 5) |
| Owner | Semua cabang tenantnya |
| Semua role | Tidak ada baris tenant lain (0), tenant terlihat 1 |
| Ubah role/cabang/status sendiri atau akun lain lewat tabel `users` | Ditolak 42501 pada ketujuh akun |
| UPDATE lintas cabang pada waste_logs/transactions | 0 baris untuk non-admin |

Catatan: "Bar Kasuna" diuji lewat profil `barista.kasuna@umatis.id` (terhubung ke Kasuna). Akun `bar.kasuna@umatis.id` tetap tidak terhubung ke cabang, dan kredensial `barista.kasuna` tidak sama dengan akun demo, sehingga **tidak ada pengujian browser untuk Bar Kasuna**.

## 5. Tes otomatis dan build

- Vitest penuh: **49 berkas, 596 tes lulus**.
- ESLint pada berkas yang diubah: 0 error (peringatan lama tetap ada).
- `npm run build`: lulus.
- Tes baru: `retestDecisions20Des`, `hardening21Des` (31), `superAdminPanel.destructive` (6), `confirmDialogPrompt`, `systemAdminHubTabs` (4), `periodLockDelete22Des` (10), `excelImportParsing` (18), `BulkImport.workbookSheets` (5), `materialNameMatch` (17), `opnameImportUnits` (17), `opnameImportApply` (10), `purchaseImportChecks` (15), `BulkImport.resolutions` (8).

## 6. Migrasi yang sudah diterapkan langsung ke Supabase

| Versi | Nama | Berkas rollback |
|---|---|---|
| 20261220000000 | `fix_po_rejected_guard_central_stock_rpc` | `supabase/rollback/20261220000000_*` |
| 20261221000000 | `harden_anon_rpc_reset_approval` | `supabase/rollback/20261221000000_*` |
| 20261221000001 | `harden_reset_request_integrity` | `supabase/rollback/20261221000001_*` |
| 20261221000002 | `enforce_tenant_boundary_legacy_rpc` | `supabase/rollback/20261221000002_*` |
| 20261221000003 | `revoke_anon_remaining_writer_rpc` | `supabase/rollback/20261221000003_*` |
| 20261222000000 | `fix_period_lock_delete_trigger_return` | `supabase/rollback/20261222000000_*` |

Tabel `supabase_migrations.schema_migrations` mencatat **cap waktu penerapan** sebagai versi (mis. `20261221000002` tercatat sebagai `20261220051413`; nama berkas ada di kolom nama), sama seperti migrasi 19 Des dan sebelumnya. Karena itu `supabase db push` akan menganggap versi berprefiks berkas belum diterapkan. Jangan dijalankan ulang tanpa perlu. Bila terlanjur, keenamnya idempoten (`CREATE OR REPLACE`, `DROP POLICY IF EXISTS`, dan penanda `bv-guard-s2` yang dilewati bila sudah ada).

## 7. Masih terbuka (tidak diubah)

| ID | Butir | Perlu |
|---|---|---|
| T-1 | Owner masih punya "Reset Data Permanen" di panel lama (`executeTenantResetImmediate`, hapus dari klien, tanpa Superadmin). Tidak terjangkau dari UI Owner maupun Head Bar saat ini (lihat F-12), tetapi tetap ada di kode untuk Supervisor/Superadmin | Keputusan: hapus atau arahkan ke `request_tenant_reset` |
| T-2 | Tidak ada UI yang memanggil `requestTenantReset` | Keputusan bersama T-1 |
| T-3 | `delete_tenant_permanently` dan `approve_tenant_reset` tidak menulis audit | Perlu persetujuan menambah audit |
| T-4/T-6 | Tidak ada bukti backup/restore. `restore_tenant_backup_atomic` hanya **stub** (memvalidasi parameter lalu mengembalikan true tanpa memulihkan apa pun) | Jangan menjanjikan restore sampai diimplementasikan (WBS-08, G3) |
| T-5 | Fungsi legacy lain ber-`p_tenant_id` yang sudah punya cek identitas parsial belum diaudit satu per satu untuk gerbang role | Audit lanjutan |
| F-12 (dikerjakan sebagai F-25: menu buntu disembunyikan; keputusan izin tetap terbuka) | Menu Head Bar "Pengaturan" (`/sistem?tab=config`) buntu: Head Bar nyata memakai `role=Bar, sub_role=HEAD_BAR`, sedangkan cek memakai `'head bar'`; hanya tab Buku Stok tampil. Head Bar juga memang tidak boleh membuat/menghapus cabang (RLS) | Keputusan: apa yang boleh dilihat Head Bar di Pengaturan |
| O-g | Dashboard Purchasing memakai kode status lama untuk bucket | Persetujuan mengubah |
| O-c | Berkas diterima 20 Des. Hasil uji Upload POS dan Cost Control: `BARVENTIS_UJI_ESB_COST_CONTROL_20261222.md`. F-15 s/d F-22 sudah dikerjakan dan live di Vercel (bagian 5b dan 5c dokumen itu): sheet, tanggal, header, nama bahan, satuan dan FULL/BROKEN, MARKETLIST, peringatan TOTAL. Sisa: baris yang masih butuh keputusan di panel (satuan ambigu, nama tak ada di master), resep beverage yang belum terpetakan, apakah impor pembelian boleh menimpa harga master, dan konfirmasi tiga selisih di workbook (Rp502.000 pada 6 Okt, Rp937.424 pemakaian, Rp106.000 kolom TOTAL pembelian) | Keputusan pemilik |
| O-f, F-1 | Penyebab F-1 belum terbukti | - |
| Info F-14 | 4 transaksi (id 274–277, 19 Agustus) milik tenant yang sudah tidak ada. Penyebab tidak terbukti, tidak disentuh | Persetujuan membersihkan |
| Info | `audit_logs` (10.133 baris), daftar `users`, dan permintaan reset terbaca tenant-wide oleh semua role, tidak per cabang. `pos_templates` dan `seed_data_files` terbaca `anon` (RLS permisif disengaja untuk templat) | Keputusan scoping |
| Closing harian | Menunggu berkas | - |
| Superadmin | UI hanya diuji lewat tes komponen; pengujian nyata di tangan Anda (checklist) | Eksekusi manual |

## 8. Yang tidak terbukti

- Perilaku UI Superadmin pada build yang dideploy.
- Bar Kasuna di browser.
- F-1 (saldo/ledger Central basi): penyebab belum diketahui, tidak ada perubahan kode.
- Catatan: destruktif Superadmin (hapus tenant, setujui reset) kembali aktif di UI lewat F-8 dengan konfirmasi ketik-nama dan RPC khusus Superadmin, tetapi **belum pernah dijalankan end-to-end**. Jalankan hanya pada tenant fixture, dan ingat tidak ada backup.

## 9. Urutan rilis

1. `git push` branch ini lalu promosikan ke `main` (Vercel Production). Migrasi sudah live, jadi klien baru dan DB sudah selaras. Perbaikan F-14 hanya di DB dan sudah berlaku di produksi saat ini.
2. Buka `/barventis-release.json`, cocokkan `source_revision` dan daftar migrasi dengan berkas ini.
3. Jalankan checklist Superadmin pada tenant `qafixture20des`.
4. Bila perlu mundur: jalankan berkas rollback bernomor terbalik (`20261222000000`, lalu `…0003` → `…0000`, lalu `20261220000000`). Rollback F-14 mengembalikan DELETE yang dibatalkan diam-diam; lakukan hanya bila terpaksa; klien lama kompatibel karena semua perubahan DB bersifat membatasi.

## Keadaan rilis produksi (20 Des 2026)

| Butir | Bukti |
|---|---|
| Push ke `main` | Fast-forward `a5e4a63..26111c4` atas persetujuan pemilik. Tanpa PR |
| Deploy Vercel | Status commit `26111c4`: `success` |
| Manifest produksi | `/barventis-release.json` memuat `source_revision` `91c485a` (commit kode terakhir; commit `26111c4` hanya menambah manifest) |
| Migrasi DB wajib | Seluruh seri 20261219 s/d 20261222 terdaftar di Supabase live; push ini tidak menambah migrasi |
| Impor Pembelian (produksi, Head Bar BSD, 0 tulis) | Sheet Pembelian Harian dibaca, rentang tanggal 2026-10-01 s/d 10-31; 68 berhasil / 72 gagal; panel 34 keputusan; peringatan TOTAL (Rp106.000) dan harga (3 baris); setelah 4 rekomendasi 97 / 43 |
| Satuan pembelian (produksi) | Fresh Milk 3 Carton @236.868 → 36 pck @19.739 setelah memilih faktor 12 |
| Impor Opname (produksi, 0 tulis) | Resto 85 → 90 berhasil; Central 32 → 36; MARKETLIST dilewati; Cinamon powder total 0,2 |
| Smoke lintas role (produksi) | Tujuh login (Head Bar BSD/Kasuna, Bar BSD/Kasuna, Central, Purchasing, Owner): 0 respons Supabase >= 400, 0 galat halaman |
| Advisor keamanan Supabase | 0 level ERROR; WARN: `anon_security_definer_function_executable` 27 (trigger dan helper RLS tanpa argumen, bukan RPC yang bisa dipanggil), dan temuan lama lain |

### Go-live F-23 (klien), bukti produksi

| Butir | Bukti |
|---|---|
| Deploy | Vercel `success` untuk `9677027`; manifest produksi `source_revision` `e47695c`, memuat `20261222000001`, tanpa penanda Preview |
| Master Bahan, edit hanya supplier (produksi, akun Purchasing, permintaan tulis dicegat dan dibatalkan, 0 tulis) | Payload PATCH hanya `name, category, unit, full_pack, supplier, shelf_life_days`; tidak ada `price` maupun `new_price` |
| Impor Pembelian (produksi, Head Bar BSD, 0 tulis) | Teks peringatan baru: "memiliki selisih harga lebih dari 25% terhadap master ... Ubah harga master melalui menu Master Bahan"; 3 baris ditandai; 68/72, lalu 97/43 setelah rekomendasi |
| Smoke lintas role (produksi) | 7 login: 0 respons Supabase >= 400, 0 galat halaman |
| Belum diuji | Simpan pembelian lewat UI produksi (tidak ditekan agar tidak menulis); unggah ulang workbook sebagai batch baru; label "Expired (Opsional)" untuk bahan wajib kedaluwarsa (temuan Codex): diperbaiki (F-24) dan live sejak `0707203` |

## Pembersihan data QA sebelum presentasi klien (20 Des 2026)

Dilakukan atas instruksi pemilik ("bersihkan aja"). Semua penghapusan memakai transaksi basis data dengan latihan kering (dibatalkan) lebih dulu; trigger pengaman yang sempat dinonaktifkan di dalam transaksi (`bv2_transfer_items_guard`, `protect_prep_posting_v18`) dipastikan aktif kembali (`tgenabled = O`). Penghapusan bahan/nota/resep/pembelian tercatat otomatis oleh trigger audit.

| Sasaran | Tindakan | Jumlah |
|---|---|---|
| Tenant fixture Codex "QA F22 Preview 5f7e" (suspended) | Dihapus utuh: 1 pengguna (juga di Auth), 1 cabang, 1 bahan "QA F22 Coffee", 1 pembelian #958, 1 transaksi, 1 resep, 15 baris audit milik tenant itu | tenant −1 |
| Tenant kosong "qafixture20des" (fixture sesi ini, berisi 1 permintaan reset PENDING) | Dihapus | tenant −1 (8 → 6) |
| Bahan QA di tenant demo (`QA_KEI_001…`, `QA Staging …`, `QA-PO01…`, `QA-BA-ID…`, `QA OCT 2026…`, `QA WEB 9ba1fd6 …`) | Dihapus bersama seluruh jejaknya | 13 bahan, 45 transaksi, 11 nota PO (+11 item), 9 transfer antar cabang (+9 item), 5 log limbah, 2 pembelian, 2 resep QA (+2 bahan resep), 7 gerakan lot, 21 pemakaian harian terduga, 2 item inventori harian, 2 batch trimming |
| Permintaan transfer QA yang masih "Menunggu" (transaksi 3254) | Dihapus (tidak mengubah stok) | 1 |
| Catatan transaksi berlabel QA pada bahan nyata (3240–3243) | Hanya teks `notes` dinetralkan; kuantitas, tanggal, dan relasi tidak diubah | 4 |
| Berita Acara QA, aset "QA-PO01-20261214-Gelas", log upload ESB `QA-ESB-*` | Dihapus | 1 + 1 + 3 |
| Cabang "Gudang Central QA" | Diganti nama jadi "Gudang Central" (cabang itu menyimpan stok dan dipakai akun Central) | 1 |

Sebelum → sesudah (tenant demo): bahan 156 → 143 (semua aktif), transaksi 2.735 → 2.690, nota 15 → 4, resep 71 → 69, transfer antar cabang 11 → 2, log limbah 5 → 0, pembelian 141 → 139, pengguna 14 → 14. Enam akun demo `@umatis.id` tetap aktif.

Tidak disentuh dan perlu keputusan pemilik: tenant lama `test`, `demoresto`, `demobarventis`, `resto umatis`; 12 akun Auth yatim `test_*@example.com` (tanpa profil, sisa tes otomatis lama); 4 transaksi yatim id 274–277 milik tenant yang sudah terhapus; dua kunci idempotensi internal berawalan `qa-central-` (tidak tampil di UI).

### Go-live F-24, F-25 dan perbaikan dropdown (klien), bukti produksi

| Butir | Bukti |
|---|---|
| Push | `main` `9677027..0707203` (fast-forward, tanpa PR) atas persetujuan pemilik |
| Bundel produksi | Berkas lazy `Purchasing-*.js` memuat teks "Isi tanggal expired untuk bahan" |
| Expired wajib (produksi, bahan dipalsukan "dilacak" lewat intersepsi GET, semua tulis dicegat) | Header Expired Date dan keterangan "wajib bila bahan dilacak" tampil; "Wajib diisi" tampil; tanpa "(Opsional)"; simpan tanpa tanggal diblok dengan pesan nama bahan dan modal konfirmasi tidak muncul; setelah tanggal diisi modal muncul; 0 permintaan tulis lolos |
| Dropdown pencarian | `elementFromPoint` pada baris hasil = `SPAN Tap untuk tambah` (sebelumnya `TH Hapus`) |
| Menu Head Bar BSD | 0 tautan `tab=config`; 12 menu lain utuh. Menu Owner tidak berubah |
| Manifest | Tidak diubah: masih `source_revision` `e47695c`. Commit kode `0707203` belum tercatat di manifest |

**Catatan e2e.** `npm test` tidak menjalankan e2e. Spesifikasi `e2e/barventis-v4.spec.ts` masih mengharapkan menu "Pengaturan" untuk Head Bar, sehingga 1 dari 11 tes (di tiap proyek) gagal setelah F-25. Tes itu mengunci perilaku lama yang buntu, jadi tesnya yang diperbarui: "Pengaturan" dikeluarkan dari daftar menu Head Bar dan ditambah pemeriksaan bahwa tautan itu tidak tampil. Setelah itu e2e **22 dari 22 lulus** (Desktop Chrome dan Mobile Pixel 7). Pelajaran: jalankan `npx playwright test --trace off` bersama `npm test` untuk perubahan menu atau guard.

### Putaran uji Codex pertama (commit `4eae30e`, 20 Des 2026)

Dilaporkan pemilik dari laporan Codex (berkas laporannya tidak ada di repo). Ringkasan: Vitest 601/601, Playwright 22/22, build dan lint hijau; 52 kasus dievaluasi dengan hasil 13 PASS, 1 FAIL, 29 PARTIAL, 9 BLOCKED. Satu-satunya FAIL adalah F-26 di atas. Transaksi uji dilakukan di tenant `QA-CODEX` terisolasi, lalu tenant ditangguhkan dan enam akun sintetis dinonaktifkan. Sweep enam akun demo terblokir karena secret demo belum tersedia di runner Codex (sweep yang sama sudah saya jalankan di produksi pada 20 Des: 0 halaman bermasalah, sebelum F-26). Rekomendasi Codex: NO-GO sampai F-26 diperbaiki. Rincian 29 PARTIAL dan 9 BLOCKED belum saya terima.

### Go-live F-26, bukti produksi (20 Des 2026)

| Butir | Bukti |
|---|---|
| Push | `main` `4eae30e..6554322` (fast-forward, tanpa PR) atas persetujuan pemilik. Status commit Vercel: `success` |
| Bundel produksi | `roleBoundaryUtils-*.js` memuat "Selesai (Rejected)" |
| Dashboard Central (produksi, akun Central, periode November 2026; hasil RPC baca `list_central_purchase_orders_v16` diubah di memori browser, semua tulis dicegat, 0 tulis lolos) | Baris berstatus `CLOSED_REJECTED` tampil "Selesai (Rejected)"; `ACCEPTED` tampil "Accepted"; baris yang aslinya `CANCELLED` tetap "Canceled" (normalisasi data menang, perilaku benar) |
| Sweep enam akun demo (produksi, sesudah deploy) | headbarBSD 12, headbarKasuna 12, barBSD 6, central 4, purchasing 7, owner 8 halaman: 0 respons Supabase >= 400, 0 galat halaman, 0 galat konsol, 0 teks rusak (NaN/undefined/Infinity/Invalid Date), 0 label QA, 0 overflow horizontal. Head Bar 12 halaman (sebelumnya 13) karena tautan Pengaturan yang buntu sudah dihapus (F-25) |
| Manifest | `source_revision` diperbarui ke `6554322…` (commit kode F-26), mencakup F-24, F-25, dan F-26 |
