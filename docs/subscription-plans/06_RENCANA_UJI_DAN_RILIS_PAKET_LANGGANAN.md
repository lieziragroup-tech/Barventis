# Rencana Uji dan Rilis: Sistem Paket Langganan

Tanggal: 26 Des 2026. Penulis: Ayling dengan Izumi. Pasangan: `05_PECAHAN_TASK_PAKET_LANGGANAN.md`. Protokol bukti: `OBSERVED` / `ASSUMPTION` / `UNKNOWN` / `NOT RUN`.

## 1. Aturan keselamatan (database bersama)

Production dan Preview memakai database yang sama (`nooqzgaagmiaykxjqoaj`). Setiap penulisan ke hosted nyata. Karena itu:

1. Perilaku trigger diuji **lokal** pada PostgreSQL 16 sementara (pola `supabase/tests/tenants-guard/`), lalu diverifikasi pada hosted hanya dengan **transaksi yang selalu dibatalkan** (blok `DO` yang diakhiri `RAISE EXCEPTION`), seperti verifikasi T13.
2. Uji yang menulis dan tidak dapat dibatalkan hanya pada tenant fixture disposable yang dibuat Owner lewat panel Superadmin.
3. Akun demo (enam akun `@umatis.id`) tidak diubah atau dinonaktifkan. Tidak ada login sebagai Superadmin oleh sesi ini; uji jalur Superadmin dilakukan Owner.
4. Kata sandi demo, token, kunci, dan email pribadi tidak masuk berkas, laporan, atau permintaan luar. Pemindaian sebelum commit: pola rahasia nol, em-dash nol.
5. Mendorong branch memicu pratinjau Vercel yang berbagi database; kode tidak menulis, jadi aman. Mendorong ke `main` (Production) butuh persetujuan Owner setiap kali.
6. Migrasi hanya lewat `apply_migration` atas persetujuan; tidak ada `supabase db push`.

## 2. Lapisan uji

| Lapisan | Alat | Cakupan |
|---|---|---|
| L1 Statis | vitest membaca teks migrasi, rollback, dan kode klien | Bentuk trigger, tidak ada GRANT berlebih, paritas harga, tidak ada klaim terlarang |
| L2 SQL lokal | PostgreSQL 16 sementara, harness per task | Perilaku batas, status, RPC, hak akses; asersi dan mutasi |
| L3 Hosted dibatalkan | `execute_sql` dengan `RAISE EXCEPTION` akhir | Isi fungsi identik (md5), perilaku dengan akun nyata, tanpa data tersisa |
| L4 Unit dan komponen | vitest, Testing Library | Hook, halaman Langganan, banner, menu |
| L5 e2e | Playwright (Desktop Chrome dan Pixel 7) | Tenant grandfathered tidak berubah; Owner melihat halaman; role lain tidak |
| L6 Manual Owner | Daftar periksa Superadmin | Panel mengubah paket, mencatat pembayaran, saklar |

Garis dasar yang harus tetap hijau: `npm test` 51 file / 619 tes, `npm run lint` 0 error, `npm run build` berhasil, e2e 28 lulus (OBSERVED pada basis `722d04a`; tidak dijalankan ulang pada `5be7880` karena T13 tidak mengubah UI).

## 3. Kasus uji `CX-PLAN` (untuk Codex dan QA)

| ID | Lapisan | Persyaratan | Langkah | Hasil diharapkan |
|---|---|---|---|---|
| CX-PLAN-01 | L1, L3 | FR-P1 | Baca `subscription_plans` | Tiga paket sesuai PRD bagian 3 |
| CX-PLAN-02 | L2, L3 | FR-P6 | Owner dan Bar mencoba INSERT/UPDATE pada empat tabel baru lewat REST | Ditolak (izin) |
| CX-PLAN-03 | L2 | FR-P4 | UMKM tambah cabang ke-2; RESTO cabang ke-3 lalu ke-4 | UMKM ke-2 ditolak `PLAN_LIMIT|branches|1|1`; RESTO ke-3 lolos, ke-4 ditolak |
| CX-PLAN-04 | L2 | FR-P4 | Redeem undangan staf pada tenant UMKM dengan 3 akun aktif | Akun ke-4 ditolak lewat jalur redeem nyata |
| CX-PLAN-05 | L2 | FR-P4 | Resep ke-100 dan ke-101 pada UMKM; menu bernama sama dengan beda huruf | Ke-101 ditolak; nama kembar tidak menambah hitungan |
| CX-PLAN-06 | L2 | FR-P4, PL-10 | Bahan ke-300 dan ke-301 (nama unik); baris cabang kedua untuk nama yang sudah aktif | Nama baru ke-301 ditolak; baris cabang untuk nama lama lolos |
| CX-PLAN-07 | L2 | FR-P4 | Nonaktifkan bahan lalu aktifkan kembali pada batas | Reaktivasi pada batas ditolak; setelah menghapus satu, lolos |
| CX-PLAN-08 | L2 | FR-P4 | Order kasir ke-165 dan ke-166 pada UMKM; order 23:59 WIB dan 00:01 WIB | Ke-166 ditolak; hari berganti pada 00:00 WIB; dua sesi bersamaan tidak keduanya lolos pada slot terakhir |
| CX-PLAN-09 | L2 | FR-P5 | UMKM membuat transfer Central dan PO lewat panggilan langsung; RESTO melakukan hal sama | UMKM `PLAN_FEATURE|...`; RESTO lolos |
| CX-PLAN-10 | L2, L5 | FR-P2 | Majukan tanggal melewati periode + 7 hari; login | Login baru ditolak dengan pesan langganan; pembuatan baru lewat sesi yang sudah berjalan ditolak `PLAN_SUSPENDED` |
| CX-PLAN-11 | L2, L4 | FR-P2, FR-P7 | Periode + 3 hari | Banner GRACE; semua fungsi berjalan |
| CX-PLAN-12 | L2 | FR-P3 | Catat pembayaran 1 bulan, 2 bulan; void yang terakhir; Owner membaca buku | Periode benar; void mengembalikan; Owner tidak dapat membaca buku |
| CX-PLAN-13 | L5 | FR-P9 | Jalankan seluruh e2e `CX-REG` pada tenant grandfathered | Semua lulus; tidak ada penolakan baru |
| CX-PLAN-14 | L2 | FR-P4, ADR-P3 | Turunkan tenant dengan 3 cabang ke UMKM | Data utuh; edit jalan; tambah cabang ditolak; daftar `over_limit` memuat cabang |
| CX-PLAN-15 | L4 | FR-P6 | Render panel Superadmin | Tidak ada input teks bebas paket atau batas; override hanya untuk CUSTOM |
| CX-PLAN-16 | L1 | FR-P8 | Periksa build dan sumber landing | Tiga kartu; tanpa "Add-On", "AI Assistant", "Rp 25K", "299K"; `landingCopy.js` tidak ada |
| CX-PLAN-17 | L4, L5 | FR-P7 | Owner membuka Langganan; Bar mencoba | Meter cocok dengan SQL; Bar tidak melihat menu dan rute ditolak |
| CX-PLAN-18 | L2, L3 | FR-P11 | `authenticated` memanggil fungsi pendaftaran | Ditolak (izin) |
| CX-PLAN-19 | L2 | FR-P10 | Saklar `false`, lalu `true`, lalu sekali lagi | `false`: tidak ada penolakan; `true`: penolakan kembali; setiap perubahan tercatat: nilai lama dan baru pada hasil RPC, `plan_settings.updated_by` dan `updated_at`, dan sejak TP-2.1 satu baris `plan_setting_changes` per panggilan, termasuk panggilan tanpa perubahan nilai (PL-12: tidak ada baris `audit_logs` untuk saklar global); jejak tidak dapat diubah atau dihapus |

## 4. Mutation check

Setiap mutasi diterapkan pada salinan, dijalankan terhadap tes terkait, lalu dikembalikan; tepat satu kriteria yang diharapkan harus gagal.

| ID | Mutasi | Harus gagal |
|---|---|---|
| MUT-PL-1 | Ubah `>=` menjadi `>` pada batas cabang | CX-PLAN-03 |
| MUT-PL-2 | Hitung baris, bukan nama unik, pada bahan | CX-PLAN-06 |
| MUT-PL-3 | Hapus `UPDATE OF is_active` dari trigger bahan | CX-PLAN-07 |
| MUT-PL-4 | Ganti batas hari WIB dengan UTC | CX-PLAN-08 |
| MUT-PL-5 | Hapus kunci advisory per tenant | CX-PLAN-08 (dua sesi) |
| MUT-PL-6 | Hapus gerbang fitur Central | CX-PLAN-09 |
| MUT-PL-7 | Hapus masa tenggang (SUSPENDED mulai sehari setelah periode) | CX-PLAN-11 |
| MUT-PL-8 | `void` menghapus baris alih-alih menandai | CX-PLAN-12 |
| MUT-PL-9 | Cabut `REVOKE` pada RPC Superadmin | CX-PLAN-02 |
| MUT-PL-10 | Hapus pemeriksaan saklar | CX-PLAN-19 |
| MUT-PL-11 | Ubah harga di `planCatalog.js` | CX-PLAN-01, tes paritas |
| MUT-PL-12 | Backfill ke UMKM alih-alih CUSTOM | CX-PLAN-13 |
| MUT-PL-13 | Hapus penulisan baris jejak pada `set_plan_setting_v1` | CX-PLAN-19, skenario K |
| MUT-PL-14 | Lepas pelindung append-only (UPDATE, DELETE, atau TRUNCATE) | CX-PLAN-19, skenario L |
| MUT-PL-15 | Beri klien hak tulis, buka kebijakan baca, atau matikan RLS pada `plan_setting_changes` | CX-PLAN-19, skenario J dan L |
| MUT-PL-16 | Lewati panggilan tanpa perubahan nilai, tukar nilai lama dan baru, atau catat pelaku acak | CX-PLAN-19, skenario K |

Pemetaan TP-3 (dijalankan 29 Des 2026 oleh `bash supabase/tests/plans-enforce/run.sh --mutations`, 25 dari 25 tertangkap, rincian di berkas 05): MUT-PL-1 = `ge_to_gt` (asersi B2); MUT-PL-2 = `rows_not_names` (D3) dan `case_sensitive_names` (E3); MUT-PL-3 = `reactivate_materials` (E10); MUT-PL-4 = `utc_day` (F1); MUT-PL-5 = `no_lock` (konkurensi dua sesi); MUT-PL-6 = `no_central_gate` (P1); MUT-PL-7 = `grace_blocks` (S2); MUT-PL-10 = `no_saklar_limit` (A1) dan `no_saklar_feature` (P10). Mutasi TP-3 tambahan yang tidak punya ID: gerbang PO, reaktivasi akun dan resep, hitungan nama pada baris tidak aktif atau terhapus lunak, penghitungan edit baris aktif, pengecualian `ON CONFLICT` redeem, batas NULL, buffer (diabaikan atau dibulatkan ke atas), pesan batas, SUSPENDED (dihapus atau dipindah sesudah batas NULL), fitur gagal terbuka, dan pencabutan EXECUTE.

## 5. Gerbang GO / NO-GO

| Gerbang | Syarat |
|---|---|
| G0 | D-P1 sampai D-P11 terjawab atau default disetujui |
| G1 | TP-1: tes SQL, vitest, `npm test`, lint, build hijau; mutasi gagal sesuai harapan; persetujuan Owner untuk `apply_migration`; sweep enam role sebelum dan sesudah identik. **LULUS 28 Des 2026** (bukti di berkas 05, TP-1) |
| G2 | TP-2: tes hijau; persetujuan Owner untuk `apply_migration`; Owner mengubah paket tenant uji dari panel dan mencatat pembayaran uji (daftar periksa pada bagian 7a). **Sebagian lulus 28 Des 2026:** tes lokal hijau, migrasi diterapkan dan diverifikasi di hosted (bukti di berkas 05); **menunggu** daftar periksa 7a oleh Owner, yang baru bisa dijalankan sesudah panel baru tampil (branch digabung ke `main` atau lewat Preview) |
| G3 | TP-3: tes SQL batas-tepat, 12 mutasi, pengukuran impor 1.500 bahan; penerapan pada jendela tenang dengan saklar `false`; uji asap pada fixture; baru `true`. **Sebagian lulus 29 Des 2026:** tes SQL lokal (157 asersi, konkurensi dua sesi, rollback), 25 mutasi tertangkap, pengukuran impor selesai; migrasi diterapkan ke hosted dengan saklar `false` atas persetujuan Owner, data dan fungsi lama tidak berubah, 50 dari 50 asersi perilaku lulus pada fixture dalam transaksi yang dibatalkan (termasuk redeem undangan asli), sapuan 8 tenant aktif 0 penolakan, advisor 161 tidak berubah, sweep enam role identik (bukti di berkas 05); **menunggu** daftar periksa 7b oleh Owner dan keputusan menyalakan saklar |
| G4 | TP-4 dan TP-5: tes dan e2e hijau; tinjauan visual tiga viewport. **TP-4 sebagian lulus 29 Des 2026:** `npm test` 821 tes, lint 0 galat, build, e2e Playwright (Desktop Chrome, Pixel 7, ditambah tablet 768) hijau, 30 dari 30 mutan tertangkap, tangkapan layar tiga viewport ditinjau; **menunggu** tinjauan visual Owner (daftar periksa 7c) dan keputusan celah PL-13 (dashboard); **TP-5 sebagian lulus 30 Des 2026:** 831 tes, build, dan tinjauan visual tiga viewport; **menunggu** keputusan PL-14 (landing belum terpasang di rute) sebelum dapat ditinjau di Preview |
| G5 | Persetujuan Owner untuk mendorong ke `main` (Production Vercel) |

NO-GO otomatis bila: sweep enam role menunjukkan respons >= 400 atau galat konsol baru; penolakan `PLAN_LIMIT` muncul pada tenant grandfathered; atau tes baseline turun.

## 6. Urutan rilis dan rollback

1. TP-1 diterapkan (netral). Verifikasi: sweep enam role identik, `get_my_entitlements_v1` untuk satu akun Owner, hitung 10 langganan CUSTOM.
2. TP-2 diterapkan, lalu panel diuji Owner.
3. TP-3 diterapkan dengan saklar `false`; uji asap pada fixture; saklar `true`.
4. TP-4 dan TP-5 dikirim lewat branch dan digabung ke `main` hanya atas persetujuan.
5. TP-6 secara terpisah bila disetujui.

Rollback tiap tahap: saklar `false` (detik); drop trigger lalu fungsi (menit, skrip rollback); pemulihan `tenants.plan_type` dari `legacy_plan_type` (relevan sejak TP-2; TP-1 tidak mengubah kolom itu). Tabel pembayaran dipertahankan bila sudah berisi data.

## 7. Daftar periksa manual Owner (jalur Superadmin)

Dilakukan Owner pada tenant uji disposable; sesi ini tidak masuk sebagai Superadmin.

1. Buat tenant uji dengan paket UMKM; periksa halaman Langganan Owner tenant itu menampilkan batas UMKM.
2. Ubah ke RESTO; periksa batas berubah dan menu Central muncul.
3. Catat pembayaran 1 bulan; periksa akhir periode; void; periksa kembali.
4. Matikan saklar penegakan; tambah cabang ke-2 pada UMKM berhasil; nyalakan; ditolak.
5. Ubah paket tenant lama ke UMKM; data tetap utuh, penambahan baru ditolak, daftar `over_limit` muncul.

## 7a. Daftar periksa TP-2 (setelah migrasi diterapkan)

Dilakukan Owner (pemegang akun Superadmin) pada tenant uji disposable yang dibuat khusus; jangan memakai tenant demo dan jangan memakai tenant produksi.

Catatan: migrasi TP-2 sudah ada di database bersama, tetapi panel baru hanya terlihat di Production setelah merge ke `main` (butuh persetujuan). Preview Vercel dari branch `feat/plans-superadmin-rpc` memakai database yang sama, jadi semua langkah di bawah menulis ke data nyata: pakai hanya tenant uji.

1. Panel Superadmin, tab Tenant: daftar menampilkan kolom Paket / Langganan; tenant lama tampil Custom, Aktif.
2. Buat Tenant Baru: kolom paket awal berupa pilihan dari katalog (tidak ada kolom Limit POS atau Limit Resep). Pilih UMKM; tenant muncul dengan status Uji coba sekitar 14 hari.
3. Tombol Langganan pada tenant uji: ubah ke RESTO dengan status Aktif dan akhir periode 15 bulan depan; ubah paket meminta konfirmasi.
4. Catat pembayaran 1 bulan (mis. Rp199.000, metode Transfer): akhir periode bergeser 1 bulan dari 15 bulan depan. Catat pembayaran identik dua kali berturut-turut: yang kedua ditolak.
5. Batalkan pembayaran terakhir dengan alasan: akhir periode kembali; tombol Batalkan tanpa alasan tidak dapat dikonfirmasi.
6. Ubah tenant uji ke CUSTOM: bagian Override batas muncul (hanya kolom angka dan dua kotak centang); simpan batas cabang 1; kosongkan lagi. Pada paket selain CUSTOM bagian itu tidak ada.
7. Tab Audit: filter aksi `SET_TENANT_PLAN`, `RECORD_SUBSCRIPTION_PAYMENT`, `VOID_SUBSCRIPTION_PAYMENT`, `SET_LIMIT_OVERRIDES` masing-masing menampilkan baris sesuai langkah di atas.
8. Saklar penegakan: nyalakan dan matikan kembali (konfirmasi muncul). Selama TP-3 belum terpasang saklar hanya menyimpan nilai; pastikan akhirnya **MATI**. Migrasi TP-2.1 sudah diterapkan di hosted (29 Des 2026): buka "Riwayat saklar (5 terakhir)" di kartu saklar; kedua perubahan tadi muncul dengan waktu WIB dan arah nilai yang benar, terbaru di atas. Bila kartu itu justru menampilkan "Riwayat belum dapat dimuat.", pembacaan tabel jejak lewat PostgREST gagal (belum diuji sesi ini): laporkan, jangan abaikan.
9. Hapus tenant uji lewat Hapus (konfirmasi ketik nama): berhasil, dan langganan serta pembayarannya ikut terhapus (PL-11).

## 7b. Daftar periksa TP-3 (setelah migrasi diterapkan, saklar masih MATI)

Migrasi TP-3 sudah ada di database bersama (29 Des 2026) dan pesan galat baru di klien baru terlihat di Production setelah branch `feat/plans-enforce-limits` digabung ke `main` (butuh persetujuan); Preview Vercel dari branch itu memakai database yang sama, jadi semua langkah menulis ke data nyata. Dilakukan Owner pada tenant uji disposable (bukan tenant demo atau produksi). Saklar penegakan bersifat global: **selama saklar menyala, seluruh tenant diperiksa**. Tenant yang ada semuanya CUSTOM tanpa batas dan hanya SUSPENDED yang dapat menolak mereka; tenant tanpa langganan tidak dibatasi. Terukur 29 Des 2026 (saklar menyala dalam transaksi yang dibatalkan): 8 tenant `ACTIVE` 0 penolakan; 2 tenant `suspended` lama (0 akun aktif, login sudah ditolak aplikasi) ditolak penuh `PLAN_SUSPENDED`, sesuai rancangan. Nyalakan hanya sebentar dan matikan lagi bila ada kejutan.

1. Tenant uji paket UMKM dengan satu cabang. Saklar MATI: tambah cabang ke-2 berhasil (uji bahwa penegakan belum aktif). Hapus cabang ke-2.
2. Nyalakan saklar dari kartu saklar panel Superadmin (konfirmasi muncul). Tambah cabang ke-2 pada tenant uji: ditolak dengan pesan "Batas cabang aktif pada paket Anda (1) sudah tercapai" tanpa teks mentah `PLAN_LIMIT`.
3. Ubah tenant uji ke RESTO: cabang ke-2 dan ke-3 berhasil, ke-4 ditolak. Buat transfer Central dan PO: berhasil. Kembalikan ke UMKM: transfer Central dan PO ditolak dengan pesan fitur; data lama tetap ada dan dapat dibaca.
4. Kasir: pada tenant uji (UMKM) kirim transaksi POS; berhasil. (Uji batas 165 per hari tidak disarankan pada hosted; sudah diuji lokal.)
5. Matikan saklar: penolakan hilang seketika. Periksa kartu "Riwayat saklar" memuat dua perubahan terakhir dengan arah nilai benar.
6. Pastikan akhir pemeriksaan saklar **MATI**; hapus tenant uji (konfirmasi ketik nama).

## 7c. Daftar periksa TP-4 (tinjauan Owner, tanpa menyalakan saklar)

Berlaku setelah branch `feat/plans-owner-view` tampil di Preview Vercel atau digabung ke `main` (butuh persetujuan). Semua langkah hanya membaca; Preview memakai database yang sama dengan Production, tetapi kode TP-4 tidak menulis apa pun selain yang sudah dilakukan aplikasi (login).

1. Masuk sebagai Owner (bukan Superadmin). Menu "Langganan" ada di bawah "Kelola Akun". Buka: paket tertulis **Custom**, status **Aktif**, "Tanpa akhir periode (sesuai kontrak)", lima meter berstatus "tanpa batas", fitur Transfer Central dan Alur PO **Termasuk**. Tidak ada banner.
2. Bandingkan angka pemakaian (cabang aktif, akun aktif, resep, bahan, transaksi kasir hari ini) dengan yang Anda ketahui dari Dashboard dan Kelola Akun. Selisih besar dilaporkan sebagai temuan (acuan: CX-PLAN-17, "meter cocok dengan SQL").
3. Masuk sebagai Head Bar dan Bar (akun demo): menu tidak berubah dibanding sebelumnya (saklar mati dan paket Custom), tidak ada menu "Langganan", dan membuka `/dashboard/langganan` langsung mengalihkan ke halaman "Akses Dibatasi".
4. Di ponsel (atau lebar 412 px): halaman Langganan tidak bergeser ke samping, meter bertumpuk satu kolom, teks tidak terpotong.
5. Kelola Akun: tombol "Undang Akun" aktif (paket tanpa batas akun). Tidak ada pesan batas.
6. **Hanya bila Owner ingin melihat tampilan paket nyata:** pada tenant uji disposable, ubah paket ke UMKM lewat panel Superadmin dan nyalakan saklar sebentar sesuai 7b; ulangi langkah 1 sampai 3 (menu Mutasi Gudang dan Permintaan PO hilang bagi Head Bar, meter terisi, "Penuh" berwarna kuning, banner kuota muncul bila order hari ini >= 120). Matikan saklar lagi; hapus tenant uji.
7. Catat celah PL-13: dashboard Head Bar masih memuat tombol "Minta Barang" dan kartu PO untuk tenant UMKM (terlihat pada langkah 6). Putuskan apakah dibereskan.

## 8. Hal yang tidak diuji pada tahap dokumen

`NOT RUN`: seluruh migrasi dan kode TP-1 sampai TP-6 belum ada; uji penetrasi jalur pendaftaran pengguna baru; kinerja impor massal; kebenaran angka kasir 150 dan 1.500 terhadap data struk nyata; perilaku "AI Hemat" pada playground landing.
