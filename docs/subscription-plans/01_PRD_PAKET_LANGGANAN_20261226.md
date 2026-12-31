# PRD: Sistem Paket Langganan Barventis (UMKM, Resto, Custom)

Tanggal: 26 Des 2026. Status: DRAFT untuk persetujuan Owner. Branch: `feat/subscription-plans` (dari `feat/pos-v2-tenants-guard` @ `5be7880`, T13 sudah terpasang di database hosted).
Penulis: Ayling (PM/arsitek) dengan Akari (pemangkas MVP dan analis bisnis). Protokol bukti: `OBSERVED` / `ASSUMPTION` / `UNKNOWN` / `NOT RUN`. Estimasi bertanda `[ASUMSI]`, bahan yang belum ada bertanda `[DATA DIPERLUKAN]`.

## 1. Masalah yang ditemukan (kondisi 26 Des 2026)

| ID | Temuan | Bukti |
|---|---|---|
| PL-01 | Tidak ada katalog paket. `tenants.plan_type` adalah teks bebas (default `LANGKAH_AWAL`). Sebaran: 9 tenant `LANGKAH_AWAL`, 1 `TUMBUH_BERSAMA`; status 8 `active`, 2 `suspended` (fixture QA) | OBSERVED SQL |
| PL-02 | Batas resep tidak ditegakkan di mana pun (tidak ada cek klien, trigger, atau RPC). Semua tenant bernilai `recipe_limit = 50`, tetapi tiga tenant memakai 64, 69, dan 74 resep aktif | OBSERVED SQL dan grep `src` |
| PL-03 | Batas kasir 50 per hari hanya dicek di klien (`api.js` ~3262-3272): angka dikodekan keras, pesan menyebut "Langkah Awal", hari dihitung UTC (bagian lain memakai WIB), kolom `pos_daily_limit` tidak dibaca. `pos_orders` 0 baris dalam 30 hari terakhir, jadi kasir bawaan belum dipakai nyata | OBSERVED kode dan SQL |
| PL-04 | Tidak ada tabel langganan, pembayaran, masa berlaku, atau trial. Klaim "Coba Gratis Selama 14 Hari" di landing tidak punya mekanisme. Tidak ada tabel dengan nama plan, subscription, billing, entitlement | OBSERVED SQL dan grep |
| PL-05 | Harga publik tidak konsisten: `NewLandingPage.tsx` (Langkah Awal Rp25K, Tumbuh Bersama Rp299K) berbeda dari `src/data/landingCopy.js` (Starter gratis, Growth Rp299K, Enterprise). Berkas kedua tidak diimpor modul mana pun | OBSERVED grep |
| PL-06 | Klaim pemasaran tanpa dukungan sistem: "Analis HPP AI Assistant Tanpa Batas" (tidak ada pemanggilan penyedia AI di `src` maupun `server.ts`), "Mendukung Pembelian Fitur Add-Ons" (tidak ada sistem add-on), "Buku Resep Tanpa Batas" (bertentangan dengan matriks baru). Perilaku "AI Hemat" pada playground landing `UNKNOWN` (diduga simulasi di klien) | OBSERVED grep; perilaku `UNKNOWN` |
| PL-07 | Superadmin menulis `plan_type`, `pos_daily_limit`, `recipe_limit` langsung ke tabel dengan input bebas (`SuperAdminPanel.jsx` ~297-332). Penulisan oleh role tenant sudah ditutup T13 | OBSERVED kode |
| PL-08 | Gerbang status hanya saat login (`api.js` ~1309: `tenant.status !== 'active'`). Sesi yang sedang berjalan tidak terputus dan RLS tidak memeriksa status tenant | OBSERVED kode; perilaku `NOT RUN` |
| PL-09 | `register_new_tenant_with_profile` dapat dieksekusi `anon` dan `authenticated`, mengisi `plan_type = 'PRO'` (tidak dikenal) dan `status = 'ACTIVE'` huruf besar (login menolak karena bukan `'active'`), dan `ON CONFLICT (name) DO UPDATE` mengubah `company_name` tenant yang sudah ada. Klien tidak memanggilnya. Dicoba sebagai pengguna Bar yang ada (transaksi dibatalkan): ditolak 42501 oleh trigger perubahan role. Jalur pengguna baru tanpa baris `users` dan pengaturan pendaftaran Supabase Auth: `UNKNOWN` / `NOT RUN` | OBSERVED SQL |
| PL-10 | `materials` menyimpan satu bahan sebagai satu baris per cabang (tenant `test`: 368 baris aktif, 184 nama unik). Batas bahan yang menghitung baris akan menghitung tenant multi-cabang dua sampai tiga kali lipat. `recipes` tidak terduplikasi per cabang (74 baris = 74 menu unik) | OBSERVED SQL |
| PL-11 | `delete_tenant_permanently` (Superadmin) menemukan sendiri setiap tabel `public` ber-kolom `tenant_id uuid` selain `audit_logs` dan `tenants`, lalu menjalankan `DELETE ... WHERE tenant_id = $1` per tabel dalam urutan berdasarkan FK. Tabel baru ber-`tenant_id` ikut terhapus; trigger yang menahan DELETE pada buku pembayaran akan menggagalkan penghapusan tenant | OBSERVED isi fungsi live 28 Des 2026; fungsi asli terhadap tabel baru `NOT RUN` (menunggu penerapan; harness lokal menguji DELETE per `tenant_id` dan cascade) |
| PL-12 | `audit_logs.tenant_id` bersifat `NOT NULL` dan trigger `audit_logs_validate_insert` mewajibkan tenant ada, sehingga tidak ada baris audit tanpa tenant. Saklar `enforcement_enabled` bersifat global (tanpa tenant), jadi `set_plan_setting_v1` tidak dapat menulis `audit_logs`; jejaknya hanya `plan_settings.updated_by` dan `updated_at` ditambah nilai lama dan baru pada hasil RPC. Keempat RPC berbasis tenant tetap menulis tepat satu baris audit | OBSERVED skema dan trigger live 28 Des 2026; perilaku RPC diuji lokal (skenario F1c). **Diputuskan Owner 28 Des 2026: opsi D**, tabel kecil append-only `plan_setting_changes` (tanpa `tenant_id`, hanya Super Admin yang membaca, UPDATE, DELETE, dan TRUNCATE ditolak) yang ditulis `set_plan_setting_v1` dalam transaksi yang sama; opsi A (`audit_logs.tenant_id` nullable, menyentuh tabel immutable) ditolak. Dikerjakan sebagai TP-2.1 (migrasi `20261227000110`), **diterapkan ke hosted 29 Des 2026** (versi hosted `20261229160741`); jalur sukses Superadmin belum diuji |

## 2. Tujuan dan bukan-tujuan

**Tujuan.** (1) Tiga paket dengan harga Rp50.000 (UMKM), Rp199.000 (Resto), dan kontrak (Custom) per bulan. (2) Batas dan fitur ditegakkan **di server**, bukan hanya disembunyikan di layar. (3) Batas masuk akal dan memberi dorongan naik paket tanpa memutus layanan di jam sibuk. (4) Tenant yang ada tidak berubah perilakunya saat rilis awal. (5) Owner melihat paket dan pemakaian; Superadmin mencatat pembayaran dan mengubah paket lewat jalur tercatat.

**Bukan-tujuan.** Payment gateway dan perpanjangan otomatis, add-on à la carte, penagihan berdasarkan pemakaian, kupon, multi-mata uang, faktur pajak otomatis, pendaftaran mandiri, sistem tiket dukungan, penghapusan data saat turun paket.

## 3. Matriks paket (disetujui Owner sebagai dasar, 26 Des 2026)

| Dimensi | UMKM | RESTO | CUSTOM |
|---|---|---|---|
| Harga per bulan | Rp50.000 | Rp199.000 | kontrak (mulai Rp399.000 `[ASUMSI]`) |
| Cabang aktif (termasuk Central) | 1 | 3 | per kontrak |
| Akun aktif (termasuk Owner) | 3 | 15 | per kontrak |
| Resep aktif (menu unik) | 100 | 500 | tak terbatas |
| Bahan baku aktif (nama unik, lintas cabang) | 300 | 1.500 | tak terbatas |
| Order kasir bawaan per hari (per tenant, hari WIB) | 150 (buffer 165) | 1.500 (buffer 1.650) | per kontrak |
| Impor ESB dan Excel (tidak dihitung ke batas kasir) | ya | ya | ya |
| Daily Inventory, Stock Ledger, Resep dan HPP, Cost Control | ya | ya | ya |
| Gudang Central dan mutasi antar cabang | tidak | ya | ya |
| Alur PO 7 tahap | tidak | ya | ya |
| Dukungan (proses, tidak ditegakkan sistem) | email dan panduan | WhatsApp jam kerja `[ASUMSI]` | SLA kontrak dan onboarding |
| Uji coba 14 hari | dibuat Superadmin, memakai batas RESTO | | |

**Dasar tiap batas.**
- **Cabang** adalah metrik nilai utama: biaya dan manfaat tumbuh dengan jumlah lokasi. Dinding keras 1 ke 3 adalah dorongan naik paket yang paling jelas dan paling sulit diakali.
- **Resep dan bahan** sengaja longgar karena itulah inti HPP; batas hanya mencegah penyalahgunaan. Pemakaian terobservasi (aktif, nama unik): resep 0 sampai 74, bahan 0 sampai 184 (`test`), 142 (`test1`). Semua di bawah batas UMKM (100 dan 300).
- **Kasir** `[ASUMSI]` 150 dan 1.500 per hari. Data struk nyata `[DATA DIPERLUKAN]`: impor ESB menunjukkan maksimum 120 baris `POS_SALE` per tenant per hari, tetapi apakah satu baris sama dengan satu struk `UNKNOWN`.
- **Central dan PO** adalah pembeda fungsional tingkat Resto: segitiga logistik Resto, Central, Purchasing baru bermakna bila ada lebih dari satu lokasi.
- Dashboard Owner lintas cabang tidak menjadi gerbang terpisah; ia otomatis relevan hanya bila tenant punya lebih dari satu cabang.

## 4. Persyaratan fungsional

| ID | Persyaratan | Penerimaan |
|---|---|---|
| FR-P1 | Katalog paket di database (`subscription_plans`) dengan batas dan flag fitur; harga publik berasal dari satu konfigurasi klien yang diuji paritasnya dengan seed | Tiga paket ada; tes paritas gagal bila harga landing berbeda dari seed |
| FR-P2 | Satu langganan per tenant (`tenant_subscriptions`): paket, status TRIAL atau ACTIVE, akhir trial, akhir periode, masa tenggang 7 hari, override batas (CUSTOM), catatan. Status efektif TRIAL, ACTIVE, GRACE, SUSPENDED **dihitung dari tanggal**, tanpa cron | Fungsi `bv2_tenant_effective_state` benar pada batas tanggal (hari terakhir, hari tenggang terakhir, sehari sesudahnya) |
| FR-P3 | Buku pembayaran manual append-only (`subscription_payments`): nominal, tanggal, metode, catatan referensi, periode; pembatalan lewat void bertanda alasan, bukan hapus | Pencatatan memperpanjang periode per bulan; void mengembalikan periode; tidak ada UPDATE/DELETE langsung |
| FR-P4 | Batas numerik ditegakkan trigger server pada cabang, akun aktif, resep, bahan, dan order kasir; penghitungan memakai nama unik untuk bahan dan resep, hari WIB untuk kasir, buffer 10% pada kasir | Tepat di batas lolos, satu di atasnya ditolak `PLAN_LIMIT`; reaktivasi dan hitung ulang tidak melewati batas; hapus membebaskan slot |
| FR-P5 | Gerbang fitur `central_ibt` dan `po_flow` di server (trigger pada tabel tujuan) dan di menu | Tenant UMKM tidak dapat membuat transfer Central atau PO lewat panggilan langsung; Resto bisa |
| FR-P6 | Superadmin mengelola langganan hanya lewat RPC (`set_tenant_plan_v1`, `record_subscription_payment_v1`, `void_subscription_payment_v1`, `set_limit_overrides_v1`, `set_plan_setting_v1`), keempat RPC berbasis tenant tercatat di `audit_logs`, saklar global tercatat di `plan_setting_changes` (append-only; PL-12 opsi D) dan di `plan_settings.updated_by` dan `updated_at`; form tidak lagi menerima paket atau batas sebagai input bebas | Role tenant tidak dapat memanggil atau menulis langsung; setiap aksi tercatat |
| FR-P7 | Owner melihat halaman "Langganan" (paket, masa berlaku, meter pemakaian) dan banner pada masa trial akan habis, GRACE, dan kuota kasir 80% dan 100% | Meter cocok dengan hitungan SQL; Bar dan role lain tidak melihat menu |
| FR-P8 | Landing menampilkan tiga kartu dari konfigurasi paket; klaim yang tidak didukung sistem dihapus; `src/data/landingCopy.js` dihapus | Tidak ada kata "AI tanpa batas", "Add-Ons", atau "tanpa batas" untuk resep; satu sumber harga |
| FR-P9 | Tenant yang ada dipindah ke CUSTOM tanpa batas dengan periode tanpa akhir, sehingga **tidak ada perubahan perilaku** saat rilis | Semua alur lama (e2e CX-REG) tetap lulus; tidak ada penolakan baru |
| FR-P10 | Saklar penegakan global (`plan_settings.enforcement_enabled`) yang dapat dimatikan Superadmin seketika tanpa deploy | Saklar mati: semua trigger melewatkan; saklar hidup: batas berlaku |
| FR-P11 | Pendaftaran tenant mandiri ditutup: cabut EXECUTE `register_new_tenant_with_profile` dari `anon` dan `authenticated` (butuh persetujuan terpisah) | Pemanggilan `authenticated` ditolak; panel Superadmin tetap bisa membuat tenant |

## 5. Persyaratan non-fungsional

- **Tanpa kehilangan data.** Batas hanya menolak pembuatan atau reaktivasi. Turun paket dengan pemakaian di atas batas tidak menghapus apa pun; hanya penambahan baru yang ditolak (ADR-P3).
- **Tanpa penulisan langsung.** `authenticated` tidak diberi INSERT/UPDATE/DELETE pada tabel langganan (pelajaran PX-16).
- **Kinerja.** Hitung pemakaian per baris pada impor massal harus tetap wajar: impor 1.500 bahan pada tenant 3 cabang diukur sebelum rilis. `UNKNOWN` sampai diukur.
- **Pesan error** berbahasa Indonesia, dengan kontrak mesin `PLAN_LIMIT|sumber|batas|saat_ini` dan `PLAN_SUSPENDED` agar klien menampilkan ajakan naik paket.
- **Privasi.** Catatan pembayaran tidak boleh memuat nomor kartu, rekening lengkap, atau data pribadi; tidak ada email atau token di dokumen dan tes.
- **Rollback** tiap migrasi tersedia; tabel dipertahankan bila sudah berisi data pembayaran.

## 6. Keputusan terbuka (default diberikan; jawab "pakai default" bila setuju)

| ID | Keputusan | Default |
|---|---|---|
| D-P1 | Nama tampilan paket | UMKM, Resto, Custom; nama Langkah Awal dan Tumbuh Bersama dipensiunkan |
| D-P2 | Harga termasuk PPN 11%? | Tampilkan "Rp50.000 / bulan" tanpa klaim PPN sampai status PKP diketahui `[DATA DIPERLUKAN]` |
| D-P3 | Matriks batas | Sesuai bagian 3 (usulan disetujui sebagai dasar) |
| D-P4 | Uji coba | 14 hari, dibuat Superadmin, batas RESTO, tanpa kartu; habis tanpa pembayaran menjadi SUSPENDED |
| D-P5 | Masa tenggang | 7 hari setelah akhir periode: semua fungsi jalan dengan banner; sesudahnya SUSPENDED |
| D-P6 | Diskon bayar tahunan | Tidak ada pada rilis awal; kandidat 10 bulan bayar untuk 12 `[ASUMSI]`, dibahas di `04_HARGA_DAN_MARGIN` |
| D-P7 | Tenant yang ada | Semua menjadi CUSTOM tanpa batas dan tanpa akhir periode; Superadmin memindahkan ke paket nyata satu per satu |
| D-P8 | Pendaftaran mandiri | Tidak ada; cabut EXECUTE fungsi pendaftaran (FR-P11) |
| D-P9 | Harga dasar Custom | Mulai Rp399.000 `[ASUMSI]`, selebihnya per kontrak |
| D-P10 | Nomor WhatsApp penjualan untuk ajakan naik paket | `[DATA DIPERLUKAN]` |
| D-P11 | Buffer kasir | 10%; peringatan 80% dan 100%; order hasil replay offline (POS v2) tidak pernah ditolak, hanya ditandai |

## 7. Metrik keberhasilan

Garis dasar `[DATA DIPERLUKAN]`; target tidak dikarang. Kandidat yang diukur: jumlah tenant berbayar per paket, MRR dari buku pembayaran, rasio UMKM ke Resto, jumlah penolakan `PLAN_LIMIT` per hari per sumber, jumlah tenant GRACE dan SUSPENDED, waktu Superadmin per pencatatan pembayaran.

## 8. Risiko

| ID | Risiko | Mitigasi |
|---|---|---|
| R-P1 | Kasir terblokir di jam sibuk | Buffer 10%, peringatan 80% dan 100%, replay offline tidak ditolak, ESB tidak dihitung |
| R-P2 | Trigger baru pada `users` bertabrakan dengan `guard_direct_staff_access_v19` dan `trg_enforce_role_change` (alur undangan staf) | Tes SQL memakai jalur redeem nyata; urutan trigger diuji |
| R-P3 | Sesi yang sudah login tetap berjalan setelah SUSPENDED (hanya login baru dan pembuatan entitas baru yang ditolak) | Dicatat; penguatan lewat pemeriksaan status di RPC bernilai tinggi ditunda |
| R-P4 | Arbitrase: tiga tenant UMKM (Rp150.000) lebih murah dari satu Resto (Rp199.000) | Central, PO, dan konsolidasi hanya ada di Resto; pantau pola tenant ganda `[DATA DIPERLUKAN]` |
| R-P5 | Harga Resto Rp199.000 menurunkan pendapatan kotor 33,4% dibanding harga publik lama Rp299.000 (kontribusi `[ASUMSI]` turun 44,7%) | Keputusan Owner; angka ada di `04_HARGA_DAN_MARGIN` |
| R-P6 | Database dipakai bersama Production dan Preview; semua migrasi langsung nyata | Saklar penegakan, rollback siap, penerapan hanya atas persetujuan, tes pada transaksi yang dibatalkan |
| R-P7 | Klaim pemasaran melebihi kemampuan sistem | FR-P8 dan tes pemeriksa kata terlarang |
| R-P8 | Hitung per baris memperlambat impor massal | Lewati hitung bila batas tak terbatas atau bahan sudah ada; ukur sebelum rilis |
| R-P9 | Perlakuan PPN dan faktur belum jelas | `[DATA DIPERLUKAN]` status PKP |

## 9. Keterlacakan

| Temuan | Persyaratan | Task | Kasus uji |
|---|---|---|---|
| PL-01, PL-07 | FR-P1, FR-P2, FR-P6 | TP-1, TP-2 | CX-PLAN-01, 02, 15 |
| PL-02, PL-03, PL-10 | FR-P4 | TP-3 | CX-PLAN-03 sampai 08 |
| PL-11 | FR-P3 | TP-1 | L1 skenario J (SQL lokal) |
| PL-12 | FR-P6, FR-P10 | TP-2, TP-2.1 | L1 skenario F1c, G, J, K, L (SQL lokal), `plansRpc.test.js`, `planSettingChanges.test.js`, panel (riwayat saklar) |
| PL-04 | FR-P2, FR-P3, FR-P7 | TP-1, TP-2, TP-4 | CX-PLAN-10 sampai 12, 17 |
| PL-05, PL-06 | FR-P8 | TP-5 | CX-PLAN-16 |
| PL-08 | FR-P2, FR-P4 | TP-3 | CX-PLAN-10 |
| (pembeda paket) | FR-P5 | TP-3, TP-4 | CX-PLAN-09, 17 |
| PL-09 | FR-P11 | TP-6 | CX-PLAN-18 |
| (rilis aman) | FR-P9, FR-P10 | TP-1, TP-3 | CX-PLAN-13, 19 |
