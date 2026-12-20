# Barventis · Checklist QA Superadmin (diisi manual oleh pemilik)

Tanggal disusun: 21 Desember 2026 (WIB)
Build yang diuji: isi dari `/barventis-release.json` (`source_revision`) sebelum mulai: `__________`
Penguji: `__________`  Tanggal uji: `__________`

Akun Superadmin dipegang pemilik sistem dan tidak pernah dipakai dari sesi otomatis. Dokumen ini hanya memuat langkah, hasil yang diharapkan, dan kolom bukti. **Jangan menulis kata sandi, token, atau tautan bertanda tangan di dokumen ini.** Simpan tangkapan layar tanpa data pelanggan.

## Aturan aman

1. Aksi yang tidak bisa dibatalkan (Hapus permanen tenant, Setujui reset) hanya dijalankan pada tenant fixture di bawah. Jangan menyentuh tenant `test1`, `test`, `demoresto`, `demobarventis`, `resto umatis`, dan tenant sistem `superadmin`.
2. Plan Supabase Free belum punya backup dan uji restore penuh belum terbukti (WBS-08). Anggap setiap hapus atau reset permanen.
3. Catat angka Bahan dan Resep semua tenant pada tabel "Kelola Tenant" sebelum dan sesudah setiap aksi destruktif. Tenant lain harus tidak berubah.
4. Status memakai: PASS, FAIL, PARTIAL, BLOCKED, NOT RUN. FAIL wajib disertai langkah, hasil aktual, dan nama berkas bukti.

## Fixture yang sudah disiapkan

> **Diperbarui 20 Des 2026:** tenant `qafixture20des` dan permintaan reset di bawah **sudah dihapus** saat pembersihan data sebelum presentasi klien. Buat ulang tenant fixture lewat langkah SA-B02 (subdomain baru, mis. `qafixture20des3`) dan minta permintaan reset baru dibuatkan sebelum menjalankan bagian C (tidak ada UI untuk mengajukannya, lihat T-2 pada dokumen status, jadi harus dibuat lewat RPC oleh pengembang). Isi tabel di bawah menjelaskan keadaan semula.

| Item | Nilai |
| --- | --- |
| Tenant fixture | Nama bisnis `QA FIXTURE 20DES (boleh dihapus)`, subdomain `qafixture20des` |
| Permintaan reset | Satu permintaan berstatus Menunggu Persetujuan untuk tenant fixture (opsi: Data Kasir, Riwayat Stok, Pembelian). Pemohon yang tampil adalah akun Owner demo karena kolom pemohon wajib terisi. Itu hanya rujukan, bukan Owner demo yang mengajukan |
| Isi tenant fixture | Tidak ada bahan, resep, atau cabang. Hapus dan reset menguji alur dan pesan, bukan volume data |

Pengujian pembuatan tenant (SA-B02) memakai subdomain lain, mis. `qafixture20des2`. Hapus keduanya di akhir.

## A. Akses dan navigasi

| ID | Langkah | Hasil yang diharapkan | Hasil aktual | Status | Bukti |
| --- | --- | --- | --- | --- | --- |
| SA-A01 | Login sebagai Superadmin | Masuk ke `/superadmin` dengan judul Kelola Tenant | | | |
| SA-A02 | Lihat sidebar grup Platform | Empat menu: Kelola Tenant, Persetujuan Reset, Log Audit Sistem, Template POS. Tiap menu membuka halamannya dan judul header sesuai | | | |
| SA-A03 | Muat ulang halaman pada `/superadmin/logs` dan `/superadmin/reset-approvals` | Halaman yang sama terbuka, bukan kembali ke Kelola Tenant | | | |
| SA-A04 | Klik lonceng notifikasi bila ada permintaan reset | Daftar "Permintaan Reset Data"; klik satu item membuka Persetujuan Reset | | | |
| SA-A05 | Pada jendela privat, login sebagai akun non-Superadmin lalu buka `/superadmin`, `/superadmin/logs`, `/superadmin/reset-approvals`, `/superadmin/templates` | Dialihkan ke `/unauthorized`, tanpa konten Superadmin. Sudah terbukti otomatis untuk Owner, Purchasing, Head Bar BSD pada 21 Des; ulangi hanya bila ingin bukti sendiri | | | |

## B. Kelola Tenant

Catat dulu angka **Bahan** dan **Resep** per tenant: `__________`

| ID | Langkah | Hasil yang diharapkan | Hasil aktual | Status | Bukti |
| --- | --- | --- | --- | --- | --- |
| SA-B01 | Buka Kelola Tenant | Kartu ringkasan (total, aktif, ditangguhkan, bahan, resep) cocok dengan baris tabel. Tenant fixture tampil | | | |
| SA-B02 | Tambah tenant: subdomain `qafixture20des2`, nama bisnis bebas, plan Langkah Awal | Toast "Tenant baru berhasil dibuat." Tenant muncul di daftar dengan status aktif | | | |
| SA-B03 | Ulangi SA-B02 dengan subdomain yang sama | Toast galat "Subdomain ... sudah digunakan". Tidak ada baris ganda | | | |
| SA-B04 | Tambah tenant dengan subdomain berisi spasi dan simbol saja (mis. `@@ !!`) | Toast galat "Subdomain tenant tidak valid!" | | | |
| SA-B05 | Ubah tenant fixture: nama bisnis, plan Tumbuh Bersama, Limit POS Harian, Limit Resep Menu, Overhead, kunci periode | Toast "Tenant berhasil diperbarui." Buka ulang formulir: nilai tersimpan | | | |
| SA-B06 | Klik tombol jeda pada tenant fixture | Toast "Status tenant ... berhasil diubah ke SUSPENDED." Baris berstatus ditangguhkan; kartu ringkasan ikut berubah | | | |
| SA-B07 | Catat apa yang terjadi bila akun Owner tenant yang ditangguhkan mencoba login (bila ada akun) | Catat perilaku apa adanya. Perilaku yang diharapkan produk belum didefinisikan di dokumen, jadi tulis sebagai temuan bila akun masih bisa masuk | | | |
| SA-B08 | Klik tombol aktifkan pada tenant fixture | Toast status berubah ke ACTIVE | | | |
| SA-B09 | Klik tombol tautan "Buat Link Undangan Owner" | Toast "Link OTP/Undangan disalin! (Berlaku 24 Jam)", atau toast info berisi tautan bila clipboard diblokir. Tautan berbentuk `/login?invite=...`; tempel di jendela privat: halaman login terbuka dalam mode undangan. Jangan menyelesaikan pendaftaran kecuali memakai email uji milik sendiri | | | |
| SA-B10 | Coba tombol Hapus pada tenant `superadmin` | Tombol nonaktif (tooltip "Tenant sistem tidak dapat dihapus") | | | |
| SA-B11 | Klik nama tenant | Modal detail tenant terbuka dan bisa ditutup | | | |

### Hapus permanen (hanya tenant fixture hasil SA-B02)

| ID | Langkah | Hasil yang diharapkan | Hasil aktual | Status | Bukti |
| --- | --- | --- | --- | --- | --- |
| SA-B12 | Klik Hapus pada `qafixture20des2` | Dialog "Hapus permanen tenant" dengan kolom isian dan peringatan. Tombol **Hapus permanen** nonaktif | | | |
| SA-B13 | Ketik nama bisnis (bukan subdomain), lalu ketik subdomain dengan satu huruf salah | Tombol tetap nonaktif; tidak ada yang terhapus | | | |
| SA-B14 | Klik Batal atau tekan Esc | Dialog menutup; tenant tetap ada | | | |
| SA-B15 | Ketik subdomain persis `qafixture20des2`, klik Hapus permanen | Toast "Tenant ... beserta seluruh datanya berhasil dihapus permanen." Baris hilang setelah muat ulang | | | |
| SA-B16 | Bandingkan angka Bahan dan Resep semua tenant lain dengan catatan awal | Tidak berubah sama sekali | | | |

## C. Persetujuan Reset Data Tenant

| ID | Langkah | Hasil yang diharapkan | Hasil aktual | Status | Bukti |
| --- | --- | --- | --- | --- | --- |
| SA-C01 | Buka Persetujuan Reset | Judul "Persetujuan Reset Data Tenant". Kartu ringkasan memuat jumlah Menunggu. Ada satu permintaan Menunggu untuk tenant fixture, dan riwayat lama (Agustus sampai September 2026) dengan status Gagal, Ditolak, Disetujui | | | |
| SA-C02 | Pada permintaan fixture, klik **Tolak**, isi alasan, klik Kirim Penolakan | Toast "Permintaan reset ditolak." Status menjadi Ditolak dan alasan tampil | | | |
| SA-C03 | Minta permintaan PENDING baru untuk fixture (lihat catatan di bawah tabel) lalu klik **Setujui & Hapus** | Dialog "Setujui reset data tenant". Tombol **Setujui & hapus data** nonaktif | | | |
| SA-C04 | Ketik nama bisnis dengan satu huruf salah | Tombol tetap nonaktif | | | |
| SA-C05 | Klik Batal | Status permintaan tetap Menunggu | | | |
| SA-C06 | Ketik nama bisnis tenant fixture persis, klik Setujui & hapus data | Toast hijau "Reset untuk ... berhasil dieksekusi." (bukan toast merah "GAGAL"). Status menjadi Disetujui & Dieksekusi | | | |
| SA-C07 | Bandingkan angka Bahan dan Resep semua tenant | Tenant lain tidak berubah | | | |

Catatan SA-C03: sistem tidak punya tombol Owner untuk mengajukan reset ke Superadmin (lihat Temuan terbuka T-2). Bila perlu satu permintaan baru, minta tim teknis membuatnya, atau lewati SA-C03 sampai SA-C06 dan catat BLOCKED dengan alasan "tidak ada permintaan PENDING".

## D. Log Audit Sistem

| ID | Langkah | Hasil yang diharapkan | Hasil aktual | Status | Bukti |
| --- | --- | --- | --- | --- | --- |
| SA-D01 | Buka Log Audit Sistem | Judul "Log Audit Sistem Terpusat", daftar bertanggal terbaru lebih dulu, ada paginasi | | | |
| SA-D02 | Cari kata dari deskripsi yang pasti ada, mis. nama user demo | Daftar tersaring; angka total ikut berubah | | | |
| SA-D03 | Filter satu tenant, lalu satu aksi (mis. INVOICE_RECEIVE) | Hanya baris yang cocok. Kembali ke "Semua Tenant" dan "Semua Aksi" memulihkan daftar | | | |
| SA-D04 | Pindah halaman 1, 2, 3, lalu ubah filter | Kembali ke halaman 1 saat filter berubah | | | |
| SA-D05 | Setelah SA-B15 dan SA-C06, cari jejak penghapusan tenant dan persetujuan reset | **Catat apa adanya.** Fungsi database penghapusan tenant dan persetujuan reset tidak menulis audit sendiri (diverifikasi dari kode fungsi). Bila tidak ada jejak, ini temuan T-3, bukan kegagalan uji | | | |

## E. Template POS

| ID | Langkah | Hasil yang diharapkan | Hasil aktual | Status | Bukti |
| --- | --- | --- | --- | --- | --- |
| SA-E01 | Buka Template POS | Judul "Daftar Mapping Kolom Excel POS" dengan template yang ada, termasuk `UMATIS_DEFAULT` | | | |
| SA-E02 | Tambah template: kode `QA_TEST_20DES`, nama tampilan `QA Test 20Des`, mapping JSON valid | Toast "Template POS baru berhasil dibuat." Template muncul di daftar (kode otomatis huruf besar, simbol menjadi garis bawah) | | | |
| SA-E03 | Ulangi dengan JSON tidak valid (mis. kurung kurawal tidak ditutup) | Toast galat "Gagal menyimpan template: Format Mapping JSON tidak valid! Harap cek tanda kurung dan koma." Tidak ada baris baru | | | |
| SA-E04 | Ubah nama tampilan `QA_TEST_20DES` | Toast "Template POS berhasil diperbarui." Perubahan tersimpan setelah muat ulang | | | |
| SA-E05 | Hapus `QA_TEST_20DES` | Dialog konfirmasi; setelah Lanjutkan, toast "Template POS berhasil dihapus." Jangan hapus `UMATIS_DEFAULT` | | | |

## F. Isolasi dan keamanan (hasil pemeriksaan otomatis, untuk diketahui)

Ini sudah diperiksa pada database live dan tidak perlu diuji ulang oleh penguji, kecuali ingin bukti sendiri.

| ID | Pemeriksaan | Hasil 21 Des 2026 |
| --- | --- | --- |
| SA-F01 | Pengguna anonim tidak dapat memanggil `factory_reset_atomic`, `request_tenant_reset`, `bulk_pos_sync` | Ditolak (kode 42501) setelah migrasi `20261221000000` |
| SA-F02 | Owner tidak dapat menyetujui reset (`approve_tenant_reset`) | Ditolak: "Hanya Super Admin yang dapat memproses permintaan reset." |
| SA-F03 | Owner hanya dapat mengajukan reset untuk tenant sendiri | Tenant lain ditolak; Head Bar ditolak |
| SA-F04 | Superadmin lolos gerbang approve dan boleh mengajukan reset untuk tenant mana pun | Lolos (id acak: "Permintaan reset tidak ditemukan.") |

## Temuan terbuka yang perlu keputusan

| ID | Temuan | Dampak | Usulan |
| --- | --- | --- | --- |
| T-1 | Owner dapat mereset data tenantnya langsung dari Sistem, tab Konfigurasi ("Reset Data Permanen"). Kode menghapus dari sisi klien dengan komentar bahwa itu untuk melewati Superadmin | Persetujuan Superadmin tidak pernah dipakai oleh jalur UI Owner | Putuskan: pertahankan reset langsung Owner, atau wajibkan alur ajukan lalu setujui |
| T-2 | Tidak ada UI Owner yang memanggil `requestTenantReset`; kotak Persetujuan Reset hanya berisi riwayat lama | Alur persetujuan tidak terhubung ujung ke ujung | Ikut keputusan T-1 |
| T-3 | `delete_tenant_permanently` dan `approve_tenant_reset` tidak menulis audit | Penghapusan tenant dan reset tidak terlacak di Log Audit | Tambah audit sebelum aksi destruktif dibuka untuk operasional |
| T-4 | Backup otomatis dan uji restore belum ada (WBS-08) | Hapus atau reset tidak bisa dipulihkan | Aktifkan backup, uji restore pada klon |
| T-5 | RPC lama yang memercayai `p_tenant_id` dari parameter masih dapat dipanggil user login tenant lain (hanya anonim yang sudah ditutup) | Pengguna login tenant A secara teknis dapat mengirim `p_tenant_id` tenant B | Tambah cek tenant per fungsi pada rilis berikutnya (S-2) |

## Penutup uji

| Butir | Nilai |
| --- | --- |
| Jumlah PASS / FAIL / PARTIAL / BLOCKED / NOT RUN | `__ / __ / __ / __ / __` |
| Tenant fixture sudah dihapus (qafixture20des, qafixture20des2) | `ya / belum` |
| Keputusan T-1 sampai T-5 | `__________` |
| Tanda tangan penguji | `__________` |
