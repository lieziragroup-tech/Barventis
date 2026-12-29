# Pecahan Task Coding: Sistem Paket Langganan

Tanggal: 26 Des 2026. Penulis: Ayling. Setiap task memuat branch `feat/*`, satu tujuan, berkas, minimal dua kriteria penerimaan, dan perintah uji deterministik. **Estimasi waktu `[DATA DIPERLUKAN]`** (tidak ada data kecepatan tim). Semua migrasi ke database hosted hanya atas persetujuan Owner lewat `apply_migration`, bukan `supabase db push`; database dipakai bersama Production dan Preview.

## Urutan dan dependensi

```
TP-0 (keputusan D-P) -> TP-1 skema + backfill (netral)
                          -> TP-2 RPC Superadmin + panel
                          -> TP-3 penegakan (saklar) -> TP-4 tampilan Owner
TP-5 landing (setelah D-P1, D-P2) tidak bergantung pada database
TP-6 tutup pendaftaran mandiri (opsional, persetujuan terpisah)
```

Harness uji SQL lokal memakai pola `supabase/tests/tenants-guard/` (PostgreSQL 16 sementara). Perintah umum: `PGHOST=<host> PGPORT=5432 PGUSER=postgres bash supabase/tests/<nama>/run.sh`, `npm test`, `npm run lint`, `npm run build`.

## TP-0: Jawaban keputusan

Owner menjawab D-P1 sampai D-P11 (PRD bagian 6) atau "pakai default". Hasil: dokumen PRD diperbarui. Tanpa kode.

## TP-1: Skema, seed, dan backfill netral

- **Branch:** `feat/plans-catalog-schema`
- **Objective:** menambah katalog, langganan, buku pembayaran, dan pengaturan, lalu memindahkan tenant yang ada ke CUSTOM tanpa batas tanpa mengubah perilaku apa pun.
- **Berkas:** `supabase/migrations/20261227000000_plans_catalog_and_subscriptions.sql`; rollback `supabase/rollback/20261227000000_rollback_plans_catalog_and_subscriptions.sql`; tes SQL `supabase/tests/plans-schema/{00_harness.sql,01_seed.sql,02_scenario.sql,run.sh}`; tes vitest `src/services/__tests__/plansSchema.test.js`; manifes `public/barventis-release.json` (ditambah setelah diterapkan).
- **Antarmuka:** tabel `subscription_plans`, `tenant_subscriptions`, `subscription_payments`, `plan_settings`; fungsi `bv2_tenant_limits`, `bv2_tenant_effective_state`, `bv2_plan_usage`, `bv2_plan_enforcement_enabled`, `bv2_subscription_payments_guard`, `get_my_entitlements_v1` (hanya yang terakhir dapat dipanggil `authenticated`).
- **Kriteria penerimaan:**
  1. Seed tiga paket sama persis dengan PRD bagian 3 (tes membaca teks migrasi).
  2. Setiap tenant yang ada punya tepat satu langganan CUSTOM ACTIVE tanpa batas; `legacy_plan_type` terisi; `tenants.plan_type` **tidak berubah** (lihat blueprint bagian 6, langkah 3).
  3. `bv2_tenant_effective_state` benar pada: akhir periode hari ini, hari tenggang terakhir, satu hari sesudahnya, trial habis, `tenants.status = 'suspended'`.
  4. `authenticated` tidak punya INSERT/UPDATE/DELETE pada empat tabel baru; `anon` tidak punya akses apa pun (tes membaca `has_table_privilege` pada harness dan teks migrasi).
  5. `plan_settings.enforcement_enabled = false` sesudah migrasi.
  6. Rollback menghapus fungsi dan tabel, dan berhenti bila ada pembayaran atau langganan yang sudah berbeda dari hasil backfill.
  8. Jalur hapus tenant tetap jalan: DELETE per `tenant_id` pada buku pembayaran dan langganan diterima pemilik fungsi, dan menghapus tenant ikut menghapus keduanya (PL-11).
  7. Mutasi: seed `RESTO` diubah menjadi 4 cabang membuat kriteria 1 gagal; menghapus REVOKE membuat kriteria 4 gagal; trigger pembayaran yang ikut menahan DELETE membuat kriteria 8 gagal.
- **Verifikasi:** `bash supabase/tests/plans-schema/run.sh`; `npx vitest run src/services/__tests__/plansSchema.test.js`; `npm test`; `npm run lint`; `npm run build`; sweep baca-saja enam role sebelum dan sesudah penerapan harus identik.
- **Status (28 Des 2026): DITERAPKAN KE HOSTED.** Versi hosted `20261228033210` (nama `plans_catalog_and_subscriptions`); file repo memakai stempel `20261227000000` dan manifes mengikuti stempel file. Percobaan pertama `apply_migration` gagal tanpa efek karena konfirmasi konektor tidak terjawab (hosted diperiksa sesudahnya: tidak ada objek baru, hash tabel `tenants` sama); percobaan kedua berhasil. OBSERVED lokal (PostgreSQL 16 sekali pakai, skema minimal, bukan Supabase): `run.sh` 99 asersi lulus, migrasi dijalankan dua kali (idempotent), dua pengaman rollback berfungsi, rollback bersih, 12 mutasi SQL masing-masing gagal pada asersi terkait; vitest `plansSchema.test.js` 18 lulus dan 6 mutasi teks tertangkap; `npm test` 52 file / 637 tes lulus; lint 0 error / 244 warning; build sukses. OBSERVED hosted: hash isi keenam fungsi sama dengan file; tiga paket sesuai PRD; 10 baris `tenant_subscriptions` CUSTOM ACTIVE tanpa periode, tanpa override, grace 7 (`legacy_plan_type`: 9 LANGKAH_AWAL, 1 TUMBUH_BERSAMA); 0 tenant tanpa langganan; `enforcement_enabled = false`; hash tabel `tenants` tidak berubah; RLS aktif dengan satu kebijakan SELECT per tabel; `anon` tanpa hak apa pun, `authenticated` hanya SELECT, dan hanya `get_my_entitlements_v1` yang dapat dieksekusi `authenticated`. Uji transaksi dibatalkan pada enam akun demo: semuanya CUSTOM ACTIVE; hanya Owner menerima `usage` dan `over_limit` (users 14, recipes 69, branches 3, materials 142, pos 0, over_limit kosong); non-Owner tidak melihat baris langganan; semua penulisan klien dan pemanggilan fungsi bantu ditolak `42501`, juga untuk `anon`. Jalur hapus tenant (PL-11): fungsi penemu tabel menemukan 62 tabel ber-`tenant_id` termasuk dua tabel baru, tanpa FK masuk dari tabel lain; DELETE per `tenant_id` dan cascade pada tenant uji menyisakan 0 baris; pelindung pembayaran menolak ubah nominal (`42501`), menerima void dengan alasan, dan menolak ubah alasan sesudah void (`42501`). Sweep enam role sebelum dan sesudah identik (12/12/6/4/7/8 halaman, 0 masalah, panjang teks per halaman sama). Security advisor: satu temuan baru yang disengaja (`get_my_entitlements_v1` dapat dieksekusi `authenticated` sebagai SECURITY DEFINER; fungsi memeriksa `auth.uid()` sendiri) dan tidak ada temuan pada empat tabel baru. `NOT RUN`: `delete_tenant_permanently` asli dan `get_my_entitlements_v1` untuk identitas Superadmin di hosted (butuh identitas Superadmin; dicek pengguna dari panel pada tenant fixture), e2e Playwright, dan perilaku pada trafik nyata.
- **Deviasi dari rancangan awal:** (a) `tenants.plan_type` tidak diubah; (b) trigger buku pembayaran hanya `BEFORE UPDATE` (alasan di blueprint bagian 3); (c) definisi pemakaian dipusatkan di `bv2_plan_usage` agar TP-3 tidak menulis ulang predikat hitung.
- **Urutan yang dijalankan:** baseline (SQL dan sweep enam role) -> `apply_migration` sekali -> bandingkan hash fungsi, seed, backfill, ACL, RLS -> uji Owner dan role lain dalam transaksi dibatalkan -> uji jalur hapus tenant dan pelindung pembayaran dalam transaksi dibatalkan -> sweep sesudah dan diff advisor -> manifes `20261227000000` dan penyesuaian tes `plansSchema` dan `tenantsGuard` (urutan terakhir tidak lagi diwajibkan).
## TP-2: RPC Superadmin dan panel langganan

- **Branch:** `feat/plans-superadmin-rpc`
- **Objective:** Superadmin mengelola paket dan pembayaran hanya lewat RPC tercatat; form tidak lagi menerima paket atau batas sebagai input bebas.
- **Berkas:** `supabase/migrations/20261227000100_plans_superadmin_rpcs.sql` (+ rollback); `src/pages/superadmin/SuperAdminPanel.jsx`; `src/pages/superadmin/__tests__/superAdminPanel.destructive.test.jsx` (penyesuaian); `src/services/api.js` (pembungkus RPC); tes SQL `supabase/tests/plans-rpc/`; tes vitest `src/services/__tests__/plansRpc.test.js`.
- **Antarmuka:** `set_tenant_plan_v1`, `record_subscription_payment_v1`, `void_subscription_payment_v1`, `set_limit_overrides_v1`, `set_plan_setting_v1`.
- **Kriteria penerimaan:**
  1. Role selain Super Admin ditolak 42501 pada kelima RPC; `anon` tidak punya EXECUTE.
  2. `record_subscription_payment_v1` dengan 1 bulan pada tenant yang aktif sampai 15 Jan menghasilkan 15 Feb; pada tenant yang kedaluwarsa menghasilkan hari ini + 1 bulan; `void_subscription_payment_v1` mengembalikan `period_end`.
  3. Setiap RPC berbasis tenant (`set_tenant_plan_v1`, `record_subscription_payment_v1`, `void_subscription_payment_v1`, `set_limit_overrides_v1`) menulis tepat satu baris `audit_logs`. **Pengecualian PL-12:** `set_plan_setting_v1` bersifat global dan tidak dapat menulis `audit_logs` (`tenant_id NOT NULL`); jejaknya `plan_settings.updated_by`, `updated_at`, dan nilai lama dan baru pada hasil RPC (dilengkapi tabel `plan_setting_changes` oleh TP-2.1 di bawah).
  4. `set_limit_overrides_v1` ditolak pada paket selain CUSTOM.
  5. Panel tidak memuat input teks bebas untuk paket dan batas (tes render).
  6. Mutasi: menghapus `is_super_admin()` pada RPC mana pun membuat kriteria 1 gagal; menghapus pemanggilan audit pada keempat RPC berbasis tenant membuat kriteria 3 gagal.
- **Verifikasi:** `bash supabase/tests/plans-rpc/run.sh`; `npx vitest run src/services/__tests__/plansRpc.test.js src/pages/superadmin`; `npm test`; `npm run lint`; `npm run build`. Uji akhir manual oleh Owner (pemegang akun Superadmin) pada tenant uji disposable (daftar periksa 7a di berkas 06).
- **Status (28 Des 2026): DITERAPKAN KE HOSTED (atas persetujuan Owner "Terapkan TP-2").** Versi hosted `20261228081219` (nama `plans_superadmin_rpcs`); file repo memakai stempel `20261227000100` dan manifes mengikuti stempel file. `apply_migration` berhasil pada percobaan pertama. OBSERVED lokal (PostgreSQL 16 sekali pakai, skema minimal, bukan Supabase): `run.sh` 160 asersi lulus; migrasi dijalankan dua kali (idempotent); rollback menghapus kelima RPC, fungsi bantu audit, dan CHECK tanpa mengubah data (5 langganan, 8 pembayaran, 41 baris audit, hash isi langganan sama) lalu pasang ulang berhasil; 30 mutasi SQL masing-masing gagal pada asersi terkait (guard dihapus pada tiap RPC, audit dihapus pada tiap RPC berbasis tenant, CHECK override, override tidak dikosongkan saat turun paket, void tanpa hitung ulang atau selalu hitung ulang atau sisa kosong jadi NULL atau void ganda, periode pembayaran mulai hari ini, tanpa penolak klik ganda, tanggal masa depan diterima, trial tidak dikosongkan, override tanpa normalisasi, override pada paket mana pun, features sebagian, kunci atau nilai saklar bebas, trial 30 hari, `plan_type` tidak disinkronkan, trial dengan periode, GRANT ke anon, GRANT pembantu audit, EXECUTE PUBLIC dibiarkan). Kriteria 2 dibuktikan dengan tanggal 15 bulan depan (stabil di akhir bulan) dan kasus 31 Januari 2031 + 1 bulan = 28 Februari 2031. Vitest: `plansRpc.test.js` 29 tes (6 mutasi teks tertangkap), `planState.test.js` 10 tes (5 mutasi), `plansApi.test.js` 11 tes (5 mutasi; nama parameter RPC dicocokkan dengan tanda tangan SQL), `superAdminPanel.subscription.test.jsx` 16 tes render (8 mutasi UI tertangkap: plan_type atau pos_daily_limit kembali pada payload, kolom Limit POS kembali, paket atau override menjadi input teks, override tampil pada paket selain CUSTOM, alasan void tidak wajib, konfirmasi ganti paket dihapus); `superAdminPanel.destructive.test.jsx` 6 tes tetap lulus; `npm test` 56 file / 703 tes lulus (sebelumnya 52 / 637); lint 0 error / 244 warning (sama dengan baseline); build sukses.
- **Bukti hosted (OBSERVED, 28 Des 2026, proyek `nooqzgaagmiaykxjqoaj`):** sebelum penerapan: tidak ada objek TP-2, semua kolom dan fungsi yang dipakai RPC ada (pemeriksaan statis), hash isi `tenant_subscriptions` (10 baris CUSTOM ACTIVE), tabel `tenants`, dan fungsi yang sudah ada dicatat. Sesudah: hash isi keenam fungsi (`md5(prosrc)`) sama dengan teks file; semuanya SECURITY DEFINER, `search_path=public, pg_temp`, pemilik `postgres`; `anon` dan `PUBLIC` tanpa EXECUTE pada keenamnya, `authenticated` hanya pada kelima RPC dan tidak pada `bv2_plan_write_audit`; CHECK `tenant_subscriptions_overrides_plan_chk` terpasang dan tervalidasi dan kesepuluh langganan lolos; hash `tenant_subscriptions`, hash `tenants`, hash fungsi yang sudah ada, jumlah pembayaran (0), dan saklar (`false`) tidak berubah; satu trigger pada `tenants` (T13). Uji penolakan dalam transaksi dibatalkan: enam akun demo (bukan Superadmin) masing-masing memanggil kelima RPC, fungsi bantu audit, dan menulis langsung ke tiga tabel (9 panggilan), ditambah `anon` dan `authenticated` tanpa sesi: 72 dari 72 ditolak `42501`, 0 menyimpang, jumlah `audit_logs`, isi langganan, dan saklar tidak berubah. Security advisor: tepat lima temuan baru `authenticated_security_definer_function_executable` (kelima RPC) dan tidak ada temuan lain yang berubah (104 menjadi 109). Sweep enam role sebelum dan sesudah identik (12/12/6/4/7/8 halaman, 0 masalah, panjang teks per halaman sama). Penambahan 5 baris `audit_logs` antara baseline dan sesudah seluruhnya `LOGIN` dari sweep baseline.
- **Deviasi dari rancangan awal:** (a) **PL-12** di atas: saklar global tidak masuk `audit_logs`; Owner memilih opsi D (tabel append-only `plan_setting_changes`) pada 28 Des 2026, dikerjakan sebagai TP-2.1; (b) CHECK baru `tenant_subscriptions_overrides_plan_chk` (override hanya boleh pada CUSTOM) agar invarian berlaku juga bila tabel diubah di luar RPC; (c) `set_limit_overrides_v1` mensyaratkan `features` lengkap karena penimpaan dangkal `||` pada `bv2_tenant_limits` menghapus kunci yang hilang; (d) tema panel dipindah ke `src/pages/superadmin/panelTheme.js` dan panel langganan ke `SubscriptionManager.jsx` agar `SuperAdminPanel.jsx` (sudah sekitar 1.800 baris) tidak membengkak; (e) `planState.js` meniru `bv2_tenant_effective_state` hanya untuk label di panel (diuji pada batas hari WIB), penegakan tetap memakai fungsi SQL; (f) form tenant tidak lagi menulis `plan_type`, `pos_daily_limit`, `recipe_limit`; tenant baru menerima paket lewat RPC (uji coba 14 hari) dan kolom lama tetap bernilai bawaan sampai TP-3 menghapus batas 50 per hari yang masih tertanam di `api.js`; (g) `register_new_tenant_with_profile` tidak disentuh (TP-6).
- **Dampak advisor:** lima temuan baru `authenticated_security_definer_function_executable` (kelima RPC; pemeriksaan `is_super_admin()` ada di dalam fungsi, pola sama dengan `get_my_entitlements_v1`). Terukur sesuai perkiraan; tidak ada tindakan, kecuali Owner ingin menyalurkan pemanggilan lewat jalur lain.
- **NOT RUN:** pemanggilan RPC dengan identitas Superadmin di hosted (jalur sukses: pengaturan paket, pembayaran, void, override, saklar, dan baris audit; tidak disimulasikan oleh sesi ini, dicek Owner dari panel lewat daftar periksa 7a di berkas 06); PostgREST nyata (pemetaan nama parameter hanya dicocokkan dengan teks migrasi); `delete_tenant_permanently` asli terhadap baris langganan dan pembayaran; e2e Playwright dan tinjauan visual panel (hanya render jsdom; panel baru belum dideploy ke Production karena `main` tidak berubah); perilaku pada trafik nyata.
- **Urutan yang dijalankan:** baseline (hash, advisor, sweep enam role, pemeriksaan kolom) -> `apply_migration` sekali -> bandingkan hash fungsi, ACL, CHECK, hash data -> uji penolakan pada enam akun demo, `anon`, dan tanpa sesi dalam transaksi dibatalkan -> advisor diff -> sweep sesudah -> manifes `20261227000100` dan penyesuaian tes `plansRpc` (manifes wajib memuatnya tepat sekali).

## TP-2.1: Jejak perubahan saklar (PL-12 opsi D)

- **Branch:** `feat/plans-superadmin-rpc` (lanjutan TP-2).
- **Objective:** setiap perubahan saklar penegakan global meninggalkan jejak yang tidak dapat diubah, tanpa menyentuh `audit_logs`.
- **Berkas:** `supabase/migrations/20261227000110_plan_setting_changes.sql` (+ rollback `supabase/rollback/20261227000110_rollback_plan_setting_changes.sql`); `src/services/api.js` (`getPlanSettingChanges`); `src/pages/superadmin/SuperAdminPanel.jsx` (riwayat saklar, lima terakhir); tes SQL `supabase/tests/plans-rpc/04_setting_trail.sql` dan `run.sh`; tes vitest `planSettingChanges.test.js`, `plansApi.test.js`, `superAdminPanel.subscription.test.jsx`. Stempel `20261227000110` dipilih karena `20261227000200` sudah dipesan TP-3.
- **Antarmuka:** tabel `plan_setting_changes(id, key, old_value, new_value, changed_by, changed_at)`; trigger `bv2_plan_setting_changes_guard_trg` (UPDATE, DELETE) dan `bv2_plan_setting_changes_truncate_trg` (TRUNCATE); `set_plan_setting_v1` menulis satu baris per panggilan yang berhasil; bentuk hasil RPC tidak berubah.
- **Kriteria penerimaan:**
  1. Setiap panggilan yang berhasil menulis tepat satu baris (kunci, nilai lama, nilai baru, pelaku Super Admin, waktu); panggilan yang ditolak (bukan Super Admin, anon, tanpa sesi, kunci atau nilai tidak sah) tidak menulis apa pun.
  2. UPDATE, DELETE, dan TRUNCATE ditolak 42501 bahkan untuk pemilik tabel; klien tidak punya hak tulis (Super Admin pun tidak); anon tidak dapat membaca; Owner tenant tidak melihat baris (RLS); hanya Super Admin yang membaca.
  3. Rollback tidak pernah menghapus riwayat: bila berisi, tabel dan pelindung dipertahankan dan fungsi kembali ke versi TP-2; bila kosong, tabel dan pelindung dihapus; aman dijalankan ulang; pasang ulang berhasil dalam kedua keadaan.
  4. Bentuk hasil RPC dan seluruh skenario TP-2 (01..03) tetap lulus terhadap versi baru; saklar tetap tidak menulis `audit_logs`.
  5. Panel menampilkan lima perubahan terakhir (waktu WIB, arah nilai) dan tidak menyembunyikan saklar bila riwayat gagal dimuat (mis. migrasi belum diterapkan).
- **Verifikasi:** `bash supabase/tests/plans-rpc/run.sh` (PostgreSQL lokal sekali pakai); `npx vitest run src/services/__tests__/planSettingChanges.test.js src/services/__tests__/plansApi.test.js src/pages/superadmin`; `npm test`; `npm run lint`; `npm run build`.
- **Status (29 Des 2026): DITERAPKAN KE HOSTED (versi hosted `20261229160741`, atas persetujuan Owner "Terapkan sekarang"); jalur sukses dengan identitas Superadmin belum diuji.** Bukti hosted ada di subbagian "Bukti penerapan hosted TP-2.1" di bawah. OBSERVED lokal (sebelum diterapkan) (PostgreSQL 16 sekali pakai, skema minimal, bukan Supabase): `run.sh` 186 asersi lulus (160 TP-2 + 26 baru: J1a..c, K0..K5g, L1..L8); migrasi dijalankan dua kali (idempotent); rollback pada riwayat berisi mempertahankan tabel dan seluruh baris (hash sama) dan mengembalikan fungsi ke versi TP-2, rollback pada riwayat kosong menghapus tabel dan pelindung lalu dapat dijalankan ulang, pasang ulang berhasil dari kedua keadaan; rollback TP-2 lalu pasang ulang TP-2 dan TP-2.1 berhasil; 48 mutasi SQL (30 TP-2 dijalankan terpisah tanpa TP-2.1 agar tidak tertutup penggantian fungsi, ditambah 18 baru) semuanya gagal pada asersi terkait; 23 mutasi teks, api, dan panel semuanya tertangkap; `planSettingChanges.test.js` 13 tes, `plansApi` dan panel diperluas. Tidak ada mutasi yang lolos; satu temuan proses: PL-12 menggantikan `set_plan_setting_v1` dan hak aksesnya, sehingga mutasi TP-2 pada fungsi itu akan tertutup bila TP-2.1 ikut dipasang, maka `run.sh` menjalankan mutasi TP-2 tanpa TP-2.1.
- **NOT RUN (setelah penerapan):** pemanggilan RPC dengan identitas Superadmin di hosted (jalur sukses: baris jejak muncul di panel); PostgREST nyata untuk pembacaan tabel baru (nama kolom hanya dicocokkan dengan teks migrasi); tinjauan visual kartu riwayat (hanya render jsdom). Perkiraan advisor `[ASUMSI]` (tidak ada temuan baru) terbukti pada pengukuran hosted di bawah.
- **Urutan penerapan (dijalankan 29 Des 2026 setelah persetujuan Owner):** baseline hosted (hash, hitungan, advisor) -> `apply_migration` sekali -> bandingkan hash fungsi dan tabel, ACL, RLS -> uji penolakan akun demo dan anon dalam transaksi dibatalkan -> advisor diff -> sweep enam role sebelum dan sesudah -> manifes `20261227000110` dan balik tes `planSettingChanges` (manifes wajib memuatnya tepat sekali) -> dokumen bukti.

### Bukti penerapan hosted TP-2.1 (29 Des 2026)

Semua angka OBSERVED pada proyek hosted bersama (Production dan Preview memakai database yang sama), memakai `apply_migration` sekali (nama `plan_setting_changes`, versi hosted `20261229160741`; repo `20261227000110`). Tidak ada data tenant yang diubah. Akun Superadmin tidak dipakai dan tidak disimulasikan.

- **Baseline sebelum:** migrasi terakhir `20261228081219`; tabel `plan_setting_changes` belum ada; `md5(prosrc)` `set_plan_setting_v1` = versi TP-2; hash langganan `acbac814…`, hash tenant `2034ef97…`, hash fungsi yang ada `f67ed10e…`, hash lima fungsi TP-2 lain `93ccd3f2…`; pembayaran 0; saklar `false` (diubah terakhir 28 Des 03:32 UTC); sweep enam role 12/12/6/4/7/8 halaman, 0 masalah.
- **Fungsi:** `md5(prosrc)` `set_plan_setting_v1` (`108b15ec…`) dan `bv2_plan_setting_changes_guard` (`e005cfbe…`) sama dengan teks berkas migrasi. `set_plan_setting_v1` tetap SECURITY DEFINER, `search_path` `public, pg_temp`, hak EXECUTE hanya `authenticated`, `postgres`, `service_role` (tanpa `anon` dan PUBLIC). Fungsi pelindung bukan SECURITY DEFINER dan EXECUTE-nya hanya `postgres` dan `service_role`.
- **Tabel:** RLS aktif (tidak dipaksa), pemilik `postgres`; hak klien hanya `SELECT` untuk `authenticated`; satu kebijakan `SELECT` (`is_super_admin()`); dua trigger pelindung (BEFORE UPDATE atau DELETE per baris, BEFORE TRUNCATE per pernyataan); kolom dan default sesuai rancangan; 0 baris jejak.
- **Data tidak berubah:** hash langganan, hash tenant, hash fungsi yang ada, hash lima fungsi TP-2 lain, pembayaran 0, dan saklar (nilai dan waktu) identik dengan baseline. `audit_logs` bertambah 3 baris, seluruhnya `LOGIN` dari sweep browser sesi ini, bukan dari migrasi (migrasi tidak menulis `audit_logs`).
- **Uji penolakan (transaksi dibatalkan):** enam akun demo non-Superadmin, `anon`, dan `authenticated` tanpa sesi, masing-masing tujuh pernyataan terlarang (panggil `set_plan_setting_v1`, INSERT, UPDATE, DELETE, TRUNCATE pada tabel jejak, UPDATE `plan_settings`, panggil fungsi pelindung): 56 dari 56 ditolak `42501`, 0 menyimpang. Pembacaan tabel jejak oleh akun demo dan tanpa sesi mengembalikan 0 baris walau satu baris uji ada (penyaringan RLS), `anon` ditolak `42501` (8 dari 8 sesuai). Pemilik tabel (`postgres`) ditolak `42501` pada UPDATE, DELETE, dan TRUNCATE (3 dari 3). Sesudah pembatalan: 0 baris jejak, `audit_logs`, langganan, dan saklar tidak berubah.
- **Advisor keamanan:** 161 temuan sebelum dan sesudah, selisih per temuan kosong, tidak ada temuan yang menyebut tabel baru (`authenticated_security_definer_function_executable` tetap 109).
- **Sweep enam role sesudah:** 12/12/6/4/7/8 halaman, 0 masalah, identik dengan sebelum.
- **Manifes rilis:** `20261227000110` ditambahkan tepat sekali dan terurut; tes `planSettingChanges.test.js` dibalik agar mewajibkannya (mutasi hapus, duplikat, dan tak terurut tertangkap).
- **NOT RUN:** panggilan sukses `set_plan_setting_v1` dengan identitas Superadmin di hosted (baris jejak muncul dan kartu riwayat menampilkannya): langkah 8 daftar periksa 7a berkas 06, untuk Owner pada tenant uji; pembacaan tabel baru lewat PostgREST nyata; tinjauan visual kartu riwayat. Panel TP-2 dan riwayat saklar baru terlihat di Production setelah branch digabung ke `main` (butuh persetujuan); Preview Vercel dari branch memakai database yang sama.

## TP-3: Penegakan batas dan fitur

- **Branch:** `feat/plans-enforce-limits`
- **Objective:** menolak di server setiap pembuatan yang melampaui batas atau fitur paket, dengan saklar yang dapat dimatikan seketika.
- **Berkas:** `supabase/migrations/20261227000200_plans_enforce_limits.sql` (+ rollback); `src/services/api.js` (hapus batas 50 dan pesan "Langkah Awal" ~3262-3272; tambah `parsePlanError`); tes SQL `supabase/tests/plans-enforce/`; tes vitest `src/services/__tests__/plansEnforce.test.js`.
- **Antarmuka:** `bv2_assert_plan_limit`, `bv2_assert_plan_feature`, trigger `bv2_plan_limit_{branches,users,recipes,materials,pos_orders}_trg`, trigger fitur pada `inter_branch_transfers` dan tujuan PO, kontrak error `53400` dengan awalan `PLAN_LIMIT|`, `PLAN_FEATURE|`, `PLAN_SUSPENDED`.
- **Kriteria penerimaan:**
  1. Untuk setiap sumber batas: tepat di batas lolos, satu di atasnya ditolak; batas NULL tidak pernah menolak; override CUSTOM menang atas paket.
  2. Bahan: menambah baris cabang untuk nama yang sudah aktif tidak menaikkan hitungan; nama berbeda huruf besar atau spasi tepi dihitung sama (`lower(trim(...))`).
  3. Reaktivasi (`is_active` false ke true, `deleted_at` ke NULL) tidak melewati batas; menonaktifkan membebaskan slot.
  4. Kasir: batas dihitung dengan hari WIB (order 23:59 WIB dan 00:01 WIB berada pada hari berbeda); ditolak pada `floor(batas x 1,10)`; dua sesi bersamaan tidak keduanya lolos pada slot terakhir (kunci per tenant).
  5. Tenant di atas batas (turun paket) tetap dapat membaca dan mengedit, tidak dapat menambah; tidak ada data berubah.
  6. SUSPENDED menolak pembuatan baru dengan `PLAN_SUSPENDED`; GRACE tidak menolak.
  7. UMKM tidak dapat membuat transfer Central dan PO dengan panggilan langsung; RESTO bisa; jalur undangan staf pada batas akun ditolak lewat redeem nyata.
  8. Saklar mati: tidak ada penolakan sama sekali; saklar hidup: penolakan kembali.
  9. Mutasi (daftar MUT-PL pada `06_...`): setiap mutasi membuat tepat satu kriteria gagal.
  10. Pengukuran: impor 1.500 bahan pada tenant 3 cabang tercatat waktunya (garis dasar dan sesudah); keputusan lanjut atau optimasi berdasarkan angka itu.
- **Prasyarat pembuktian:** pembeda "baris ini PO" pada `invoices` dipastikan dari `pg_get_functiondef('create_purchase_order_v17')` sebelum trigger ditulis.
- **Verifikasi:** `bash supabase/tests/plans-enforce/run.sh`; `npx vitest run src/services/__tests__/plansEnforce.test.js`; `npm test`; `npm run lint`; `npm run build`; e2e `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=<chromium> npx playwright test --trace off`; uji hosted pada transaksi yang dibatalkan. Penerapan ke hosted pada jendela tenang dengan saklar `false`, lalu `true` setelah uji asap.

## TP-4: Tampilan Owner dan banner

- **Branch:** `feat/plans-owner-view`
- **Objective:** Owner melihat paket, masa berlaku, dan pemakaian; menu fitur yang tidak termasuk paket disembunyikan.
- **Berkas:** `src/hooks/useEntitlements.js`, `src/pages/shared/Subscription.jsx`, `src/components/PlanBanner.jsx`, `src/components/AppLayout.jsx`, `src/config/sidebarMenuConfig.js`, `src/App.jsx` (rute), tes `src/hooks/__tests__/useEntitlements.test.js`, `src/pages/shared/__tests__/Subscription.test.jsx`, `src/config/__tests__/sidebarMenuConfig.plans.test.js`.
- **Kriteria penerimaan:**
  1. Meter menampilkan nilai yang sama dengan `get_my_entitlements_v1` (tes dengan data tiruan) dan lolos pemeriksaan teks tanpa overflow pada Pixel 7.
  2. Menu "Mutasi Gudang", "Kirim ke Cabang", dan PO tidak muncul untuk tenant tanpa fitur; "Langganan" hanya untuk Owner.
  3. Banner GRACE, trial akan habis (7 hari terakhir), kuota kasir 80% dan 100% muncul sesuai status; tidak ada banner untuk CUSTOM tanpa akhir periode.
  4. Pesan `PLAN_LIMIT` dari server menjadi ajakan naik paket, bukan galat mentah.
- **Verifikasi:** `npm test`; `npm run lint`; `npm run build`; Playwright untuk Owner, Head Bar, Bar pada Desktop Chrome dan Pixel 7.

## TP-5: Landing dan konfigurasi harga

- **Branch:** `feat/plans-landing-pricing`
- **Objective:** satu sumber harga publik, tiga kartu paket, tanpa klaim yang tidak didukung sistem.
- **Berkas:** `src/config/planCatalog.js`, `src/pages/landing/NewLandingPage.tsx` (bagian harga ~845-940), hapus `src/data/landingCopy.js`, tes `src/config/__tests__/planCatalog.parity.test.js`.
- **Kriteria penerimaan:**
  1. Tes paritas: nilai di `planCatalog.js` sama dengan seed migrasi TP-1 (harga dan batas).
  2. Teks landing tidak memuat "Add-On", "AI Assistant", atau frasa "Tanpa Batas" untuk resep; kartu Resto menyebut batas 500.
  3. `landingCopy.js` tidak ada dan tidak diimpor.
  4. Hasil build tidak memuat string "Rp 25K" dan "299K".
- **Verifikasi:** `npm test`; `npm run build`; pemeriksaan visual tiga viewport.

## TP-6: Tutup pendaftaran tenant mandiri (opsional, persetujuan terpisah)

- **Branch:** `feat/plans-close-self-register`
- **Objective:** `authenticated` dan `anon` tidak dapat lagi memanggil `register_new_tenant_with_profile`.
- **Berkas:** `supabase/migrations/20261227000300_revoke_register_new_tenant.sql` (+ rollback), `src/services/__tests__/hardening21Des.test.js` (daftar fungsi yang menyebut fungsi ini, OBSERVED baris ~196, disesuaikan), tes SQL.
- **Kriteria penerimaan:** (1) `has_function_privilege('authenticated', ..., 'EXECUTE')` false; (2) panel Superadmin tetap dapat membuat tenant; (3) rollback memulihkan GRANT.
- **Pembuktian terlebih dahulu:** apakah pendaftaran Supabase Auth terbuka `UNKNOWN`; jalur pengguna baru tanpa baris `users` belum diuji dan tidak akan diuji pada produksi tanpa fixture.
- **Verifikasi:** `bash supabase/tests/plans-register/run.sh`; `npm test`.

## Ringkasan

| Task | Menyentuh DB hosted | Dapat di-rollback | Risiko |
|---|---|---|---|
| TP-0 | tidak | n/a | rendah |
| TP-1 | ya (netral) | ya | rendah |
| TP-2 | ya (diterapkan 28 Des 2026) | ya | sedang |
| TP-2.1 | ya (diterapkan 29 Des 2026) | ya, riwayat tidak pernah dihapus | rendah |
| TP-3 | ya (trigger pada tabel inti) | ya, plus saklar | **tinggi** |
| TP-4 | tidak | ya | rendah |
| TP-5 | tidak | ya | rendah |
| TP-6 | ya | ya | sedang |
