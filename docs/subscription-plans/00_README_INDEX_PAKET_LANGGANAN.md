# Paket Dokumen: Sistem Paket Langganan Barventis (UMKM, Resto, Custom)

Tanggal: 26 Des 2026. Branch: `feat/subscription-plans` (dari `feat/pos-v2-tenants-guard` @ `5be7880`). Tahap ini **hanya dokumen**: tidak ada perubahan kode aplikasi, tidak ada migrasi, tidak ada penulisan ke Supabase. Pekerjaan berikutnya dikerjakan bertahap per task dengan persetujuan sebelum menyentuh database hosted.

## Peta dokumen

| # | Berkas | Isi |
|---|---|---|
| 00 | `00_README_INDEX_PAKET_LANGGANAN.md` | Indeks ini |
| 01 | `01_PRD_PAKET_LANGGANAN_20261226.md` | Temuan PL-01..PL-12, tujuan, matriks paket, FR-P1..P11, keputusan D-P1..D-P11, risiko, keterlacakan |
| 02 | `02_BLUEPRINT_ARSITEKTUR_PAKET_LANGGANAN.md` | Skema aditif, status efektif, hak akses, fungsi, penegakan, migrasi data, perubahan klien |
| 03 | `03_ADR_PAKET_LANGGANAN.md` | ADR-P1..P8 dan daftar fitur yang ditolak |
| 04 | `04_HARGA_DAN_MARGIN_PAKET_LANGGANAN.md` | Ekonomi per tenant, titik impas, risiko harga (semua biaya `[ASUMSI]`) |
| 05 | `05_PECAHAN_TASK_PAKET_LANGGANAN.md` | TP-0..TP-6 dengan branch, berkas, kriteria, perintah uji |
| 06 | `06_RENCANA_UJI_DAN_RILIS_PAKET_LANGGANAN.md` | Lapisan uji, CX-PLAN-01..19, MUT-PL-1..12, gerbang, rilis, rollback, daftar periksa Owner |

## Paket yang diusulkan (ringkas)

| | UMKM | RESTO | CUSTOM |
|---|---|---|---|
| Harga per bulan | Rp50.000 | Rp199.000 | kontrak (mulai Rp399.000 `[ASUMSI]`) |
| Cabang / akun aktif | 1 / 3 | 3 / 15 | per kontrak |
| Resep / bahan (nama unik) | 100 / 300 | 500 / 1.500 | tak terbatas |
| Order kasir bawaan per hari | 150 | 1.500 | per kontrak |
| Central, mutasi antar cabang, PO 7 tahap | tidak | ya | ya |

## Temuan terpenting

1. **Batas paket yang dijual belum ada di sistem.** Batas resep 50 tidak ditegakkan di mana pun (tiga tenant memakai 64 sampai 74 resep); batas kasir 50 hanya di klien dengan hari UTC; tidak ada tabel langganan, pembayaran, atau trial (PL-02, PL-03, PL-04).
2. **Landing menjanjikan hal yang tidak ada:** AI tanpa batas, add-on, dan uji coba 14 hari tanpa mekanisme; ada juga berkas harga mati yang bertentangan (PL-05, PL-06).
3. **`materials` menyimpan satu baris per cabang**, jadi batas bahan harus menghitung nama unik, bukan baris (PL-10).
4. **Fungsi pendaftaran tenant mandiri** dapat dipanggil `authenticated`, mengisi paket `PRO` dan status `ACTIVE` yang tidak dikenal login, dan dapat menimpa nama perusahaan tenant yang ada; klien tidak memanggilnya. Jalur pengguna baru belum diuji (PL-09).
5. **Margin:** pada asumsi biaya yang ditulis, satu tenant Resto menyumbang sekitar lima kali kontribusi satu tenant UMKM; UMKM hampir tidak menutup biayanya sendiri setelah dukungan. Harga Resto Rp199.000 memangkas pendapatan kotor 33,4% dibanding harga publik lama Rp299.000.

## Keputusan yang menunggu Owner

D-P1 sampai D-P11 (PRD bagian 6), masing-masing dengan default. Yang paling berpengaruh: D-P2 (PPN, `[DATA DIPERLUKAN]` status PKP), D-P7 (tenant yang ada menjadi CUSTOM tanpa batas), D-P8 (menutup pendaftaran mandiri), D-P10 (nomor WhatsApp penjualan).

## Hasil verifikasi pada tahap dokumen

| Pemeriksaan | Hasil | Status |
|---|---|---|
| Sebaran paket dan status 10 tenant, pemakaian cabang, akun, resep, bahan | Sesuai PRD bagian 1 | OBSERVED SQL, 26 Des 2026 |
| Tidak ada tabel plan, subscription, billing, entitlement | Terkonfirmasi | OBSERVED |
| Penegakan batas resep dan kasir di klien dan server | Tidak ada selain cek kasir klien | OBSERVED grep dan SQL |
| Tidak ada integrasi penyedia AI di `src` dan `server.ts` | Terkonfirmasi | OBSERVED grep |
| `register_new_tenant_with_profile` sebagai Bar yang ada (transaksi dibatalkan) | Ditolak 42501 | OBSERVED |
| `register_new_tenant_with_profile` sebagai pengguna baru | Tidak diuji | NOT RUN |
| Pengaturan pendaftaran Supabase Auth | Tidak dapat dibaca dari sesi ini | UNKNOWN |
| Biaya infrastruktur, dukungan, PPN, jumlah struk nyata | Belum ada data | `[DATA DIPERLUKAN]` |

## Pembaruan 28 Des 2026

Branch `feat/plans-catalog-schema` menambah TP-1 di atas dokumen ini: migrasi, rollback, tes SQL lokal, dan tes vitest. Migrasi **sudah diterapkan ke database hosted** (versi hosted `20261228033210`, atas persetujuan Owner) dan dicatat di manifes rilis; bukti ada di berkas 05. Perilaku aplikasi tidak berubah: semua tenant CUSTOM tanpa batas dan saklar penegakan `false`. Temuan baru PL-11 (jalur hapus tenant menemukan tabel ber-`tenant_id` secara otomatis) memengaruhi desain trigger buku pembayaran.

## Pembaruan 28 Des 2026 (TP-2)

Branch `feat/plans-superadmin-rpc` menambah TP-2: lima RPC Superadmin (`set_tenant_plan_v1`, `record_subscription_payment_v1`, `void_subscription_payment_v1`, `set_limit_overrides_v1`, `set_plan_setting_v1`), panel Langganan per tenant, dan form tenant tanpa kolom paket atau batas bebas. Migrasi `20261227000100` **sudah diterapkan ke database hosted** (versi hosted `20261228081219`, atas persetujuan Owner) dan dicatat di manifes rilis; bukti dan daftar `NOT RUN` ada di berkas 05. Jalur sukses RPC dengan identitas Superadmin belum diuji sesi ini; itu daftar periksa 7a berkas 06 untuk Owner. Temuan baru **PL-12**: saklar global `enforcement_enabled` tidak dapat ditulis ke `audit_logs` karena `tenant_id NOT NULL`; jejaknya `plan_settings.updated_by` dan `updated_at`. Owner memilih **opsi D** (28 Des 2026): tabel append-only `plan_setting_changes`. Dikerjakan sebagai TP-2.1 (migrasi `20261227000110`, rollback, skenario SQL 186 asersi, panel menampilkan lima perubahan terakhir); **sudah diterapkan ke hosted 29 Des 2026** (versi hosted `20261229160741`, atas persetujuan Owner) dan dicatat di manifes rilis; bukti dan daftar `NOT RUN` ada di berkas 05. Jalur sukses dengan identitas Superadmin belum diuji sesi ini (langkah 8 daftar periksa 7a berkas 06). Stempel `20261227000200` tetap milik TP-3.

## Pembaruan 29 Des 2026 (TP-3)

Branch `feat/plans-enforce-limits` menambah TP-3: migrasi `20261227000200` (indeks `pos_orders (tenant_id, created_at)`, empat fungsi penegak internal, tujuh trigger BEFORE ROW pada cabang, akun, resep, bahan, order kasir, transfer Central, dan PO), rollback, harness SQL lokal (157 asersi, konkurensi dua sesi, rollback dan pasang ulang, pengukuran impor 1.500 bahan), 25 mutasi yang semuanya tertangkap, `src/services/planErrors.js` (galat paket menjadi pesan jelas), dan penghapusan batas 50 transaksi per hari yang tertanam di klien. **Diterapkan ke hosted pada 29 Des 2026** atas persetujuan Owner (versi hosted dicatat sistem sebagai `plans_enforce_limits`; bukti di berkas 05): data, 200 fungsi lama, 13 trigger lama, dan advisor tidak berubah; 50 dari 50 asersi perilaku lulus dalam transaksi yang dibatalkan, termasuk redeem undangan asli lewat `auth.users`. Saklar `enforcement_enabled` tetap `false`, jadi perilaku aplikasi tidak berubah sampai Owner menyalakannya sendiri setelah daftar periksa 7b (berkas 06). Keputusan yang diambil dari data hosted (hanya baca): pembeda PO pada `invoices` tidak diperlukan karena setiap INSERT pada `invoices` adalah pembuatan PO. Batas yang diterima dan yang masih `UNKNOWN` (galat redeem undangan lewat `auth.users` di klien) tercatat di berkas 02 bagian 5 dan berkas 05. Stempel `20261227000300` tetap milik TP-6.

## Pembaruan 29 Des 2026 (TP-4)

Branch `feat/plans-owner-view` menambah TP-4: halaman **Langganan** untuk Owner (paket, status, masa berlaku, meter pemakaian terhadap batas, daftar fitur), banner (masa tenggang, uji coba tujuh hari terakhir, kuota kasir 80 persen dan 100 persen, batas keras kasir, SUSPENDED), penyembunyian menu Mutasi Gudang, Kirim ke Cabang, dan PO bagi paket tanpa fiturnya, pra-cek ramah di Kelola Akun (tombol Undang Akun mati di batas akun aktif), dan pesan pendaftaran yang menyebut kemungkinan batas akun. **Tidak ada migrasi dan tidak ada tulis ke hosted.** Semua penyembunyian menu, banner, dan pra-cek hanya aktif bila saklar `enforcement_enabled` menyala; saat saklar mati (keadaan hosted sekarang) tampilan hanya bertambah menu dan halaman Langganan bagi Owner. Aplikasi gagal terbuka bila data paket tidak dapat dimuat. Hasil uji lokal: 821 tes vitest, 59 e2e Playwright pada dua proyek, 30 dari 30 mutan tertangkap; tinjauan visual Desktop, tablet 768, dan Pixel 7. Satu **celah terbuka (PL-13)**: kartu dan tombol dashboard Head Bar dan role lain masih menampilkan Mutasi dan PO bagi tenant tanpa fiturnya (aksi tulis tetap ditolak server); keputusan ada di berkas 05. Bukti dan daftar `NOT RUN` di berkas 05; daftar periksa Owner 7c di berkas 06.

## Pembaruan 30 Des 2026 (TP-5)

Branch `feat/plans-landing-pricing` menambah TP-5: tiga kartu harga dari `src/config/planCatalog.js` (dijaga paritas dengan seed TP-1), klaim landing yang tidak didukung sistem diperbaiki, dan berkas harga mati dihapus. **Temuan PL-14:** landing page saat ini tidak terpasang di rute mana pun sejak 11 Des 2026, jadi perubahan ini belum terlihat sampai Owner memutuskan memasangnya lagi. Rincian di berkas 05.

## Langkah berikutnya

1. Owner menjawab D-P1 sampai D-P11 atau "pakai default".
2. TP-1 (skema dan backfill netral) selesai: diuji lokal dan diterapkan ke hosted (rincian di berkas 05). TP-2 (RPC Superadmin dan panel langganan) selesai dibangun, diuji lokal, dan migrasinya sudah diterapkan ke hosted (branch `feat/plans-superadmin-rpc`); panel baru baru tampil di Production setelah branch digabung ke `main`, yang menunggu persetujuan eksplisit. Berikutnya: Owner menjalankan daftar periksa 7a lalu 7b (berkas 06) pada tenant uji; TP-3 sudah diterapkan ke hosted dengan saklar `false` (branch `feat/plans-enforce-limits`, belum digabung ke `main`). Catatan sebelum menyalakan saklar: dua tenant lama berstatus `suspended` (0 akun aktif, login sudah ditolak aplikasi) akan ditolak penuh `PLAN_SUSPENDED` begitu saklar menyala; delapan tenant `ACTIVE` tidak terpengaruh. Branch `feat/plans-catalog-schema` dan `feat/plans-superadmin-rpc` belum digabung ke `main` dan penggabungan menunggu persetujuan eksplisit.
3. TP-4 selesai dibangun dan diuji lokal (branch `feat/plans-owner-view`, belum digabung ke `main`); Owner meninjau tampilan lewat daftar periksa 7c. TP-5 (landing) dapat berjalan paralel setelah D-P1 dan D-P2 dijawab karena tidak menyentuh database.
