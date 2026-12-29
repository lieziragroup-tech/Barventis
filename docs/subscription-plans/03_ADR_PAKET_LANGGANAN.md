# ADR: Keputusan Arsitektur Sistem Paket Langganan

Tanggal: 26 Des 2026. Penulis: Ayling. Format: Konteks, Keputusan, Trade-off, Dampak. Nomor `ADR-P` dipisahkan dari `ADR-001..007` milik POS v2.

## ADR-P1: Katalog paket di database, harga tampilan di konfigurasi klien yang diuji paritasnya

**Konteks.** `plan_type` saat ini teks bebas (PL-01) dan harga publik hidup di dua berkas yang saling bertentangan (PL-05).
**Keputusan.** Batas dan fitur disimpan di `subscription_plans` dan menjadi satu-satunya sumber untuk penegakan. Landing memakai `src/config/planCatalog.js` karena halaman publik tidak boleh bergantung pada panggilan database; tes vitest membaca seed migrasi dan membandingkannya dengan berkas itu.
**Trade-off.** Dua tempat harus tetap sama; tes paritas menutup risiko ini tetapi tidak menghilangkannya. Alternatif (landing membaca katalog lewat RPC publik) ditolak: membuka permukaan `anon` baru untuk data yang berubah setahun sekali.
**Dampak.** Mengubah harga berarti satu migrasi ditambah satu berkas; tes gagal bila salah satunya terlewat.

## ADR-P2: Penegakan di trigger server, klien hanya menampilkan

**Konteks.** Batas kasir 50 hanya dicek di klien (PL-03); `recipe_limit` tidak dicek sama sekali (PL-02); `authenticated` memiliki INSERT langsung pada `branches`, `recipes`, `materials`, `users` (OBSERVED).
**Keputusan.** Trigger `BEFORE INSERT` (dan `UPDATE OF` kolom reaktivasi) pada tabel tujuan, bukan pemeriksaan di setiap RPC. Trigger menangkap jalur apa pun yang menulis ke tabel: RPC, impor, atau REST langsung.
**Trade-off.** Trigger berjalan untuk semua tenant dan semua tulis; bug pada trigger memengaruhi seluruh sistem di database bersama. Mitigasi: saklar `enforcement_enabled` (ADR-P6), tes SQL batas-tepat, mutasi, dan rollback. Kinerja hitung per baris diukur (R-P8).
**Dampak.** Klien tidak lagi memuat angka batas; ia memetakan `PLAN_LIMIT|...` menjadi ajakan naik paket.

## ADR-P3: Batas membatasi pembuatan, tidak pernah menghapus data

**Konteks.** Tenant dapat turun paket atau sudah melampaui batas sebelum sistem ada (tiga tenant memakai 64 sampai 74 resep versus batas lama 50).
**Keputusan.** Pemakaian di atas batas dipertahankan. Yang ditolak hanya penambahan atau reaktivasi yang menaikkan hitungan. Menghapus atau menonaktifkan membebaskan slot.
**Trade-off.** Tenant bisa tetap berada di atas batas tanpa membayar paket yang sesuai; ini diterima karena menghapus data pelanggan demi penagihan adalah risiko yang jauh lebih besar. Daftar `over_limit` pada `get_my_entitlements_v1` membuatnya terlihat oleh Owner dan Superadmin.
**Dampak.** Tidak ada jalur penghapusan paksa; turun paket aman dilakukan.

## ADR-P4: Penagihan manual dengan buku pembayaran append-only; gateway ditunda

**Konteks.** Tidak ada alur penagihan sama sekali (PL-04). ADR-006 POS v2 menolak gateway untuk pembayaran **di kasir**; keputusan ini terpisah karena menyangkut langganan Barventis.
**Keputusan.** Superadmin menerima transfer atau QRIS di luar sistem dan mencatatnya lewat RPC. Klien tidak punya hak tulis langsung ke buku pembayaran; trigger menolak UPDATE selain void sekali dengan alasan, jadi koreksi lewat void. Baris hanya dihapus oleh penghapusan tenant permanen oleh Superadmin (PL-11), yang ikut menghapus pembayarannya. Periode diperpanjang per bulan.
**Trade-off.** Tidak ada perpanjangan otomatis dan tidak ada pengingat ke pelanggan dari sistem; beban kerja Superadmin tumbuh linear terhadap jumlah tenant. Cukup untuk puluhan tenant pertama; di atas itu gateway menjadi task terpisah. Biaya integrasi, akun merchant, dan kewajiban rahasia webhook dihindari sekarang. Riwayat pembayaran tenant yang dihapus permanen ikut hilang (trigger penahan DELETE akan menggagalkan fungsi hapus tenant), jadi MRR historis diekspor sebelum penghapusan.
**Dampak.** MRR dihitung dari buku pembayaran, bukan dari harga paket, sehingga diskon dan tunggakan terlihat jujur.

## ADR-P5: Status efektif dihitung dari tanggal, tanpa cron

**Konteks.** `pg_cron` terpasang (OBSERVED) tetapi job yang mati tidak memberi tanda, dan hasilnya adalah tenant yang tidak pernah ditangguhkan.
**Keputusan.** `bv2_tenant_effective_state` menghitung dari `trial_ends_at`, `period_end`, `grace_days`, dan `tenants.status` setiap kali dipanggil. `tenants.status` tetap berfungsi sebagai saklar manual Superadmin.
**Trade-off.** Setiap pemeriksaan membaca satu baris langganan; tidak ada riwayat transisi status (dapat direkonstruksi dari buku pembayaran dan audit). Notifikasi proaktif ke pelanggan tidak dihasilkan oleh perhitungan lazy; banner di aplikasi menggantikannya.
**Dampak.** Tidak ada job terjadwal untuk dipantau atau diuji.

## ADR-P6: Saklar penegakan global

**Konteks.** Database dipakai bersama Production dan Preview; trigger pada `users`, `branches`, `recipes`, `materials`, dan `pos_orders` memengaruhi setiap tulis.
**Keputusan.** `plan_settings.enforcement_enabled` dibaca oleh semua `bv2_assert_*`. TP-1 menaruhnya `false`; TP-3 mengaktifkannya setelah tes lulus. Mematikan membutuhkan satu panggilan RPC Superadmin, tanpa deploy dan tanpa migrasi.
**Trade-off.** Satu baris konfigurasi tambahan dan satu titik yang, bila salah dimatikan, membuat semua batas tidak berlaku; perubahan saklar tercatat di `plan_settings.updated_by` dan `updated_at` serta nilai lama dan baru pada hasil RPC; `audit_logs` tidak dapat memuatnya karena `tenant_id` wajib terisi (PL-12); Owner memilih opsi D, lihat ADR-P9.
**Dampak.** Rilis TP-3 dapat dibatalkan dalam hitungan detik bila ada penolakan yang tidak diharapkan.

## ADR-P7: Cabang sebagai metrik nilai utama, resep dan bahan longgar

**Konteks.** Harga harus tumbuh bersama nilai yang diterima pelanggan, dan batas harus mendorong naik paket tanpa merusak inti produk (HPP).
**Keputusan.** Dinding keras pada cabang (1, 3), akun (3, 15), dan fitur logistik multi-lokasi; batas resep dan bahan hanya anti-penyalahgunaan (100 dan 300, 500 dan 1.500). Bahan dan resep dihitung sebagai nama unik, bukan baris (PL-10).
**Trade-off.** Tenant UMKM dengan satu cabang tetapi katalog besar tidak terdorong naik oleh batas resep; ia terdorong oleh kuota kasir atau kebutuhan cabang kedua. Arbitrase tiga tenant UMKM versus satu Resto (R-P4) dibiarkan dan dipantau.
**Dampak.** Matriks angka berada pada PRD bagian 3 dan seed TP-1; mengubahnya bukan perubahan arsitektur.

## ADR-P8: Tenant yang ada menjadi CUSTOM tanpa batas

**Konteks.** Sepuluh tenant sudah ada, sebagian untuk demo dan QA, dan sebagian melampaui batas paket baru bila diterapkan mentah (misalnya tenant dengan 2 sampai 3 cabang versus batas UMKM 1).
**Keputusan.** Backfill ke `CUSTOM` dengan override kosong dan `period_end` NULL. Tidak ada perilaku yang berubah; Superadmin memindahkan tenant ke paket sebenarnya saat kontrak disepakati.
**Trade-off.** Tenant demo dan tenant uji tidak pernah "berbayar" secara otomatis; itu benar adanya sampai Owner memutuskan lain.
**Dampak.** Rilis TP-1 dapat dibuktikan netral: sweep enam role sebelum dan sesudah harus identik.

## ADR-P9: Jejak saklar global di tabel append-only tersendiri (PL-12, opsi D)

**Konteks.** `audit_logs.tenant_id` bersifat `NOT NULL` dan trigger `audit_logs_validate_insert` mewajibkan tenant ada, sedangkan saklar `enforcement_enabled` berlaku untuk semua tenant. Tanpa jejak yang layak, orang yang mematikan penegakan seluruh paket tidak dapat dilacak. Dua pilihan: (A) membuat `audit_logs.tenant_id` nullable, atau (D) tabel kecil tersendiri.
**Keputusan.** Owner memilih D pada 28 Des 2026. Tabel `plan_setting_changes` (kunci, nilai lama, nilai baru, pelaku, waktu), tanpa `tenant_id`, hanya Super Admin yang dapat membaca, ditulis hanya oleh `set_plan_setting_v1` dalam transaksi yang sama dengan perubahan nilai, dengan trigger yang menolak UPDATE, DELETE, dan TRUNCATE. Setiap panggilan yang berhasil menulis satu baris, termasuk panggilan tanpa perubahan nilai (terlihat sebagai nilai lama sama dengan nilai baru): yang dicatat adalah siapa menekan saklar, bukan hanya perubahan efektifnya.
**Trade-off.** Satu tabel dan satu trigger tambahan, dan jejak saklar tidak muncul di tab Audit (panel menampilkan lima perubahan terakhir di kartu saklar). Opsi A ditolak karena menyentuh tabel immutable yang dipakai semua modul, mengubah batasan yang diandalkan pembaca audit lain, dan sulit di-rollback.
**Dampak.** Rollback tidak pernah menghapus riwayat: tabel hanya di-DROP bila kosong, sebaliknya dipertahankan bersama pelindungnya. Tabel tanpa `tenant_id` tidak ikut terhapus saat tenant dihapus permanen. Bila kelak ada pengaturan global kedua, tabel ini sudah memuat kolom `key`.

## ADR-P10: Penegakan lewat trigger generik; hanya order kasir yang diserialkan; nama dicari malas

- **Konteks.** TP-3 menegakkan lima batas dan dua fitur di server. Jalur tulis ke tabel berbatas banyak (klon cabang, impor ESB, redeem undangan, sinkron kasir), jadi menaruh pemeriksaan di tiap RPC mudah terlewat. Impor bahan massal menjalankan trigger per baris.
- **Keputusan.** Dua fungsi trigger generik (`bv2_plan_limit_trg`, `bv2_plan_feature_trg`) memilih sumber dari `TG_ARGV`, tujuh trigger BEFORE ROW pada tabelnya (bukan pada RPC). Kunci advisory per tenant hanya untuk `pos_orders`. Untuk bahan dan resep, nama diteruskan ke `bv2_assert_plan_limit(p_tenant, p_resource, p_name)` dan pencarian "nama sudah aktif" baru berjalan setelah batas numerik diketahui ada. Status SUSPENDED diperiksa sebelum pengembalian batas NULL. Fitur yang kuncinya hilang ditolak.
- **Trade-off jujur.** Trigger pada tabel menangkap semua jalur tulis termasuk fungsi definer, tetapi pesan galat lewat `auth.users` (redeem undangan) mungkin disamarkan Supabase Auth (`UNKNOWN`). Tidak menyerialkan cabang, akun, resep, dan bahan menghemat penguncian pada impor massal dan menerima kemungkinan melampaui batas satu atau dua baris pada tabrakan tepat di slot terakhir. Pencarian malas membuat 10 tenant CUSTOM tanpa batas tidak membayar biaya per baris, dengan harga satu tanda tangan fungsi yang lebih lebar daripada blueprint awal.
- **Dampak.** Rollback adalah drop trigger lalu fungsi tanpa menyentuh data; saklar `false` menghentikan seluruh penegakan seketika. Setiap jalur baru yang menulis ke tabel berbatas otomatis tercakup; jalur baru yang menulis `invoices` selain PO memerlukan pembeda (lihat blueprint bagian 5).

## Fitur yang ditolak (barventis-architect, YAGNI)

| Fitur | Alasan |
|---|---|
| Add-on à la carte dan penagihan berdasarkan pemakaian | Tidak ada pelanggan berbayar untuk mengujinya; menambah tabel, laporan, dan sengketa tagihan |
| Kupon, referral, diskon bertingkat otomatis | Diskon dicatat sebagai nominal pembayaran sebenarnya di buku pembayaran |
| Pendaftaran dan checkout mandiri | Membutuhkan gateway, verifikasi, dan perlindungan penyalahgunaan; fungsi pendaftaran yang ada justru ditutup (TP-6) |
| Pemutusan sesi aktif saat SUSPENDED | Membutuhkan pemeriksaan status di setiap RPC atau RLS; ditunda (R-P3) |
| Fitur AI sebagai butir paket | Tidak ada integrasi AI di kode (PL-06); menjual yang belum ada adalah klaim palsu |
