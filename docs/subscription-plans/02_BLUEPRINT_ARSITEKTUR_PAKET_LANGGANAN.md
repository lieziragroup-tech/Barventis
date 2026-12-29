# Blueprint Arsitektur: Sistem Paket Langganan

Tanggal: 26 Des 2026. Penulis: Ayling dengan penjaga YAGNI `barventis-architect`. Pasangan dokumen: `01_PRD_PAKET_LANGGANAN_20261226.md`. Semua perubahan **aditif** dan bergerak lewat migrasi terpisah yang dapat di-rollback.

## 1. Prinsip

1. **Server menegakkan, klien hanya menampilkan.** Pelajaran PX-13 dan PX-16: apa pun yang dikontrol lewat tombol di layar tetapi bisa ditulis lewat REST langsung bukan kontrol.
2. **Nol perubahan perilaku pada rilis pertama.** Skema dan backfill (TP-1) tidak menolak apa pun; penegakan (TP-3) hidup lewat saklar yang bisa dimatikan.
3. **Satu sumber kebenaran.** Batas efektif dihitung di database; konfigurasi harga klien hanya salinan tampilan yang dijaga tes paritas.
4. **Tidak ada penghapusan data oleh sistem paket.**

## 2. Skema (aditif)

```sql
subscription_plans(
  code text PRIMARY KEY,                 -- 'UMKM' | 'RESTO' | 'CUSTOM'
  name text NOT NULL, sort_order int NOT NULL,
  price_idr int,                         -- NULL untuk CUSTOM
  is_public boolean NOT NULL DEFAULT true,
  max_branches int, max_active_users int, max_recipes int,
  max_materials int, max_pos_orders_per_day int,   -- NULL = tak terbatas
  pos_soft_buffer_pct int NOT NULL DEFAULT 10,
  features jsonb NOT NULL DEFAULT '{}'::jsonb      -- {"central_ibt":true,"po_flow":true}
);

tenant_subscriptions(
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  plan_code text NOT NULL REFERENCES subscription_plans(code),
  state text NOT NULL CHECK (state IN ('TRIAL','ACTIVE')),
  trial_ends_at timestamptz, period_start date, period_end date,   -- period_end NULL = tanpa akhir
  grace_days int NOT NULL DEFAULT 7,
  limit_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,              -- kunci seperti kolom batas; null JSON = tak terbatas
  legacy_plan_type text,                                           -- diisi hanya saat backfill (untuk rollback)
  note text, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now()
);

subscription_payments(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  amount_idr int NOT NULL CHECK (amount_idr > 0),
  paid_at date NOT NULL, period_start date NOT NULL, period_end date NOT NULL,
  method text NOT NULL CHECK (method IN ('TRANSFER','QRIS','CASH','OTHER')),
  reference_note text,                                             -- tanpa data kartu atau rekening lengkap
  recorded_by uuid, created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz, void_reason text
);

plan_settings(key text PRIMARY KEY, value jsonb NOT NULL);         -- 'enforcement_enabled' = true|false

-- PL-12 opsi D (TP-2.1, migrasi 20261227000110): jejak perubahan saklar global, append-only, tanpa tenant_id.
plan_setting_changes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text NOT NULL,
  old_value jsonb, new_value jsonb NOT NULL,
  changed_by uuid NOT NULL, changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
```

Status yang **disimpan** hanya `TRIAL` dan `ACTIVE`. Status efektif dihitung (ADR-P5):

| Kondisi | Efektif |
|---|---|
| `tenants.status <> 'active'` | SUSPENDED (saklar manual lama tetap berlaku) |
| TRIAL dan `now() <= trial_ends_at` | TRIAL |
| TRIAL dan `now() > trial_ends_at` | SUSPENDED |
| ACTIVE dan `period_end` NULL, atau `today <= period_end` | ACTIVE |
| ACTIVE dan `today <= period_end + grace_days` | GRACE |
| ACTIVE dan `today > period_end + grace_days` | SUSPENDED |

`pg_cron` 1.6.4 terpasang (OBSERVED) tetapi **tidak dipakai**: perhitungan lazy menghindari ketergantungan pada job yang bisa mati diam-diam.

## 3. Hak akses dan RLS

- `subscription_plans`: SELECT untuk `authenticated`. Tidak ada INSERT/UPDATE/DELETE untuk `anon` dan `authenticated`.
- `tenant_subscriptions`: SELECT bagi Owner pada tenantnya sendiri (role `Admin / Owner` dan `Owner`) dan Super Admin; tanpa tulis langsung.
- `subscription_payments` dan `plan_settings`: SELECT hanya Super Admin; tanpa tulis langsung.
- `plan_setting_changes` (TP-2.1): SELECT hanya Super Admin; tanpa tulis langsung; trigger menolak UPDATE, DELETE (per baris), dan TRUNCATE (per pernyataan) dengan 42501 untuk siapa pun termasuk pemilik tabel. Tanpa kolom `tenant_id`, jadi `delete_tenant_permanently` tidak menyentuhnya dan jejak saklar tidak hilang saat tenant dihapus.
- Semua penulisan lewat RPC `SECURITY DEFINER` dengan `SET search_path TO 'public','pg_temp'`, pemeriksaan `is_super_admin()` di baris pertama, dan satu entri `audit_logs` per aksi berbasis tenant (pengecualian: `set_plan_setting_v1` bersifat global dan tidak dapat menulis `audit_logs`, lihat PL-12; jejaknya satu baris `plan_setting_changes` per panggilan sejak TP-2.1). `REVOKE EXECUTE ... FROM anon, PUBLIC` pada setiap RPC baru (pelajaran S-1).
- Pelindung buku pembayaran (trigger `BEFORE UPDATE`) menolak UPDATE selain void sekali dengan alasan. DELETE **sengaja tidak** diblokir trigger: klien tidak punya hak DELETE (REVOKE), sedangkan `delete_tenant_permanently` (SECURITY DEFINER) menghapus setiap tabel ber-`tenant_id` (PL-11) dan akan gagal bila trigger menahan DELETE. Konsekuensi: pembayaran ikut hilang saat tenant dihapus permanen, jadi ekspor dulu bila riwayatnya dibutuhkan.
- Tulis ke `tenants.plan_type` oleh RPC (mulai TP-2) melewati pelindung T13 karena `is_super_admin()` benar; pelindung tetap menolak role tenant.

## 4. Fungsi

| Fungsi | Peran |
|---|---|
| `bv2_tenant_limits(p_tenant uuid) returns jsonb` | Batas efektif: nilai paket ditimpa `limit_overrides`; kunci ada dengan nilai JSON null berarti tak terbatas |
| `bv2_tenant_effective_state(p_tenant uuid) returns text` | Tabel status efektif di atas |
| `bv2_plan_enforcement_enabled() returns boolean` | Internal (TP-1): membaca `plan_settings.enforcement_enabled`; baris hilang dianggap `false` |
| `bv2_plan_usage(p_tenant uuid, p_resource text) returns bigint` | Internal (TP-1): satu-satunya definisi pemakaian (`branches`, `users`, `recipes`, `materials`, `pos_orders`) sesuai predikat di bawah; dipakai `get_my_entitlements_v1` sekarang dan `bv2_assert_plan_limit` di TP-3 |
| `bv2_assert_plan_limit(p_tenant uuid, p_resource text, p_name text DEFAULT NULL)` | Internal (TP-3, dibangun 29 Des 2026): kembali segera bila saklar mati; `PLAN_SUSPENDED` bila tenant SUSPENDED (sebelum pengembalian batas NULL); kembali bila batas NULL; untuk bahan dan resep kembali bila nama sudah aktif di tenant; untuk `pos_orders` mengambil kunci advisory per tenant dan membandingkan dengan `floor(batas x (100 + buffer) / 100)`; `RAISE` bila `pemakaian >= batas` (pemakaian dihitung sebelum baris baru, jadi "pemakaian + 1 melampaui") |
| `bv2_assert_plan_feature(p_tenant uuid, p_feature text)` | Internal: tolak bila `features->>p_feature` bukan `true` |
| `get_my_entitlements_v1() returns jsonb` | Untuk klien: paket, status, `period_end`, `days_left`, batas, pemakaian `{branches,users,recipes,materials,pos_orders_today}`, fitur, daftar `over_limit` |
| `set_tenant_plan_v1(p_tenant, p_plan, p_state, p_trial_ends_at, p_period_end, p_note)` | Superadmin; menyetel paket dan sinkron `tenants.plan_type`; turun paket tidak menghapus data. Status tersimpan hanya TRIAL atau ACTIVE; TRIAL tanpa tanggal berlangsung 14 hari dan menolak `p_period_end`; ACTIVE menolak `p_trial_ends_at`; `limit_overrides` dikosongkan bila paket bukan CUSTOM; audit `SET_TENANT_PLAN` memuat sebelum dan sesudah |
| `record_subscription_payment_v1(p_tenant, p_amount, p_paid_at, p_months, p_method, p_reference)` | Superadmin; periode baru mulai dari `max(period_end bila ACTIVE, hari ini WIB)`, panjang `p_months` bulan kalender (1..36); nominal bilangan bulat > 0, metode TRANSFER/QRIS/CASH/OTHER, tanggal bayar tidak di masa depan; tenant tanpa langganan ditolak (55000, setel paket dulu); pembayaran identik dalam 2 menit ditolak (23505, klik ganda); status ACTIVE dan `trial_ends_at` dikosongkan; status tenant `suspended` tidak dibuka oleh pembayaran; audit `RECORD_SUBSCRIPTION_PAYMENT` |
| `void_subscription_payment_v1(p_payment, p_reason)` | Superadmin; alasan wajib, void sekali saja (55000 untuk yang kedua); `period_end` dihitung ulang hanya bila pembayaran itu penentu akhir periode saat ini: menjadi `max(period_end)` pembayaran yang tersisa, atau `period_start` pembayaran yang dibatalkan bila tidak ada sisa; perpanjangan manual yang lebih panjang tidak disentuh; audit `VOID_SUBSCRIPTION_PAYMENT` memuat akhir periode sebelum dan sesudah |
| `set_limit_overrides_v1(p_tenant, p_overrides jsonb)` | Superadmin; hanya untuk paket CUSTOM (22023 selain itu; CHECK `tenant_subscriptions_overrides_plan_chk` menjaga invarian yang sama pada tabel). Mengganti seluruh objek (`{}` mengosongkan). Kunci batas: `null` atau bilangan bulat 0..1.000.000 (2.0 dan 1e1 dinormalkan ke 2 dan 10); `pos_soft_buffer_pct` bilangan bulat 0..100 dan tidak boleh null; `features` harus memuat tepat `central_ibt` dan `po_flow` bertipe boolean (penimpaan dangkal `||` akan menghapus kunci yang hilang, jadi sebagian ditolak); kunci tak dikenal ditolak; audit `SET_LIMIT_OVERRIDES` |
| `set_plan_setting_v1(p_key, p_value jsonb)` | Superadmin; hanya kunci `enforcement_enabled` dengan nilai boolean; hasil memuat nilai lama dan baru; **tidak menulis `audit_logs`** (PL-12); sejak TP-2.1 menulis satu baris `plan_setting_changes` (kunci, nilai lama, nilai baru, pelaku, waktu) per panggilan yang berhasil, termasuk panggilan tanpa perubahan nilai; bentuk hasil tidak berubah. Sebelum TP-2.1 jejaknya hanya `plan_settings.updated_by` dan `updated_at` |

## 5. Penegakan

**Kontrak error.** SQLSTATE `53400` (configuration_limit_exceeded). Pesan: `PLAN_LIMIT|<sumber>|<batas>|<saat_ini>` untuk batas, `PLAN_FEATURE|<fitur>` untuk fitur, `PLAN_SUSPENDED` untuk langganan berakhir. Klien mengurai awalan `error.message`, pola yang sudah dipakai pemanggil RPC di `api.js` (misalnya `error.message.replace('AUTH: ', '')`, OBSERVED ~5423); tidak ada normalizer terpusat, jadi TP-3 menambah satu fungsi kecil `parsePlanError` dan memakainya di jalur tulis yang terdampak.

**Predikat hitung (satu per sumber).**

| Sumber | Tabel dan pemicu | Hitungan |
|---|---|---|
| `branches` | `BEFORE INSERT OR UPDATE OF is_active` pada `branches` | cabang dengan `tenant_id = X AND is_active` |
| `users` | `BEFORE INSERT OR UPDATE OF is_active` pada `public.users` (bukan `auth.users`); dilewati bila `tenant_id` NULL | akun `is_active` pada tenant (termasuk Owner) |
| `recipes` | `BEFORE INSERT OR UPDATE OF deleted_at` pada `recipes` | `count(DISTINCT lower(trim(menu_name)))` dengan `deleted_at IS NULL`; baris yang namanya sudah aktif tidak menambah hitungan |
| `materials` | `BEFORE INSERT OR UPDATE OF is_active` pada `materials` | `count(DISTINCT lower(trim(name)))` aktif lintas cabang; menambah baris cabang untuk nama yang sudah aktif **tidak** dihitung (PL-10) |
| `pos_orders` | `BEFORE INSERT` pada `pos_orders` | order tenant sejak 00:00 WIB hari ini; `pg_advisory_xact_lock(hashtext('bv2_plan_limit:pos_orders'), hashtext(tenant_id::text))` menyerialkan penghitung per tenant (dua bilangan bulat agar ruang kunci terpisah dari kunci lain); ditolak bila hitungan >= `floor(batas * (100 + buffer) / 100)`; pesan memuat batas paket, bukan ambang ber-buffer |

Urutan trigger pada `public.users`: trigger yang ada (`guard_direct_staff_access_v19`, `trg_enforce_role_change`, OBSERVED) tidak diubah; trigger baru bernama `bv2_plan_limit_users_trg` dan diuji lewat jalur redeem undangan nyata (R-P2). Jalur undangan membuat akun lewat fungsi definer, jadi pembatasan di trigger `users` sekaligus menutup jalur itu; pra-cek ramah di pembuatan undangan ditambahkan di klien.

**Gerbang fitur.** `central_ibt`: trigger `BEFORE INSERT` pada `inter_branch_transfers` (terpisah dari `bv2_transfer_guard` yang ada). `po_flow`: trigger `BEFORE INSERT` pada `invoices`, **tanpa pembeda**. Pertanyaan "apakah `invoices` juga memuat faktur pembelian harian" terjawab pada 29 Des 2026 (OBSERVED hosted, hanya baca): `create_purchase_order_v17` satu-satunya fungsi yang menyisipkan `invoices`, seluruh 22 baris hidup memuat `workflow_status`, penjaga `internal_po_write` hanya mengizinkan INSERT langsung untuk pembuatan PO, dan jalur penerimaan (`receive_invoice_atomic`, `atomic_receive_invoice_wac_v3`, `receive_purchase_order_v15`) tidak menyisipkan `invoices`. Maka setiap INSERT pada `invoices` adalah pembuatan PO dan pendekatan salinan badan RPC tidak diperlukan. Bila kelak ada jalur lain yang menyisipkan `invoices`, uji `plansEnforce` dan skenario P harus diperluas dengan pembeda `workflow_status IS NOT NULL`.

**Batas yang diterima (TP-3).** (a) Hanya `pos_orders` yang diserialkan. Cabang, akun, resep, dan bahan tidak memakai kunci: dua sesi yang tepat bersamaan pada slot terakhir dapat sama-sama lolos dan melampaui batas satu atau dua baris; konsekuensinya tampil di `over_limit` dan penegakan berikutnya menolak. (b) Mengganti nama baris menjadi nama unik baru tidak dihitung (trigger hanya pada `is_active` dan `deleted_at`); menaikkan hitungan lewat penggantian nama memerlukan akses tulis yang sama dengan membuat baris, dan impor memakai INSERT. (c) Saat pendaftaran staf ditolak di trigger `auth.users`, teks `PLAN_LIMIT|users|...` terbukti keluar dari trigger dengan SQLSTATE `53400` pada hosted (29 Des 2026, transaksi dibatalkan), tetapi apakah API Supabase Auth meneruskannya ke klien atau menyamarkannya menjadi pesan umum tetap `UNKNOWN` (butuh pendaftaran nyata dengan saklar menyala); pra-cek ramah di pembuatan undangan dikerjakan di TP-4. (d) Status tenant selain `active` berarti efektif SUSPENDED sejak TP-1, jadi tenant yang dinonaktifkan Superadmin juga ditolak penuh `PLAN_SUSPENDED` begitu saklar menyala; pesan klien netral ("Langganan Anda sedang ditangguhkan").

**SUSPENDED.** Trigger di atas menolak pembuatan baru dengan `PLAN_SUSPENDED`. Login: setelah `tenants` dibaca (`api.js` ~1309), klien memanggil `get_my_entitlements_v1()`; status SUSPENDED memutus sesi dengan pesan langganan (berbeda dari pesan "dinonaktifkan"). Super Admin (tenant NULL) dilewati. Sesi yang sudah berjalan tidak terputus (R-P3).

**Saklar.** Semua `bv2_assert_*` membaca `plan_settings.enforcement_enabled`; bila `false`, kembali tanpa memeriksa. Nilai awal setelah TP-3 diterapkan: `true`, dengan jalur mematikan seketika lewat `set_plan_setting_v1`.

## 6. Migrasi data (TP-1)

1. Seed tiga paket (angka pada PRD bagian 3; `CUSTOM` semua batas NULL).
2. Untuk setiap tenant yang ada (10 pada 26 Des 2026): baris `tenant_subscriptions` dengan paket `CUSTOM`, status `ACTIVE`, `period_end` NULL, override kosong, `legacy_plan_type` = nilai lama, catatan "grandfathered 26 Des 2026".
3. `tenants.plan_type` **tidak diubah** pada TP-1 (deviasi dari rancangan awal yang menuliskan `'CUSTOM'`). Alasan: panel Superadmin hanya mengenal `LANGKAH_AWAL` pada badge dan logikanya (`SuperAdminPanel.jsx` ~812-815), jadi mengubah nilainya hanya mengubah tampilan tanpa manfaat dan menyentuh tabel `tenants` hosted. Kolom menjadi cermin lama yang disinkronkan `set_tenant_plan_v1` mulai TP-2.
4. `pos_daily_limit` dan `recipe_limit` pada `tenants` menjadi usang (tidak dibaca lagi); kolom tidak dihapus pada rilis ini.
5. `plan_settings.enforcement_enabled` diisi `false` pada TP-1 dan baru `true` pada TP-3.

Rollback TP-1: drop fungsi dan tabel. Skrip berhenti bila `subscription_payments` berisi data atau `tenant_subscriptions` sudah berbeda dari hasil backfill, supaya data tidak hilang diam-diam. `tenants.plan_type` tidak perlu dipulihkan karena tidak diubah; rollback TP-2 ke atas wajib memulihkannya dari `legacy_plan_type`.

## 7. Klien

| Berkas | Perubahan |
|---|---|
| `src/config/planCatalog.js` (baru) | Salinan tampilan harga dan batas untuk landing; dijaga tes paritas dengan seed migrasi |
| `src/hooks/useEntitlements.js` (baru) | Memanggil `get_my_entitlements_v1`, menyimpan per sesi, menyegarkan saat fokus |
| `src/pages/shared/Subscription.jsx` (baru) | Halaman Owner: paket, masa berlaku, meter, ajakan naik paket (nomor WhatsApp D-P10) |
| `src/components/PlanBanner.jsx` (baru), `AppLayout.jsx` | Banner trial akan habis, GRACE, kuota kasir 80% dan 100% |
| `src/config/sidebarMenuConfig.js` | Sembunyikan "Mutasi Gudang", "Kirim ke Cabang", dan menu PO bila fitur mati; item "Langganan" untuk Owner |
| `src/pages/superadmin/SuperAdminPanel.jsx` | Pilih paket dari katalog, catat pembayaran, override Custom, saklar; hapus input bebas paket dan batas |
| `src/services/api.js` | Hapus batas 50 yang dikodekan keras dan pesan "Langkah Awal" (~3262-3272); petakan `PLAN_*`; gerbang login |
| `src/pages/landing/NewLandingPage.tsx` | Tiga kartu dari `planCatalog.js`; buang klaim AI dan add-on; hapus `src/data/landingCopy.js` |

## 8. Urutan migrasi

`20261227000000_plans_catalog_and_subscriptions.sql` (TP-1), `20261227000100_plans_superadmin_rpcs.sql` (TP-2), `20261227000200_plans_enforce_limits.sql` (TP-3), `20261227000300_revoke_register_new_tenant.sql` (TP-6, opsional). Cap waktu yang tercatat di hosted ditentukan `apply_migration` dan berbeda dari nama berkas (OBSERVED pada T13: berkas `20261226000000`, hosted `20261226082329`); manifes rilis memakai nama berkas. Setiap migrasi punya rollback pada `supabase/rollback/`.

## 9. Dampak ke dokumen lain

- POS v2 (`docs/upgrade-pos/`, branch `feat/pos-sales-upgrade`): keputusan D6 (batas 50 transaksi paket Langkah Awal) **digantikan** dokumen ini. `checkout_pos_v2` tidak mengulang cek batas; trigger `pos_orders` menanganinya dan klien memetakan `PLAN_LIMIT|pos_orders`. Replay offline (T5) harus lolos dengan penanda `over_limit` (D-P11).
- `register_new_tenant_with_profile`: lihat TP-6.
