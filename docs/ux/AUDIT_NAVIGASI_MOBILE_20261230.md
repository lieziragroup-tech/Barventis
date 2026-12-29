# Audit Navigasi Mobile dan Sidebar Barventis (30 Des 2026)

Status: evaluasi dan rekomendasi. **Belum ada perubahan kode navigasi.**

Bukti diambil dari kode Production (`main`, `722d04a`) yang dijalankan lokal di ukuran Pixel 7 (lebar 412 px) dengan backend tiruan dan data kosong.

## 1. Ringkasan

- Keluhan Anda benar. Bar bawah ditulis manual per role di `src/components/AppLayout.jsx`, terpisah dari sidebar (`src/config/sidebarMenuConfig.js`).
- **Bug 1 (Purchasing):** tombol "Komparasi Harga" dan "Supplier" membuka halaman daftar PO, sementara bar menandai tombol itu sebagai halaman aktif.
- **Bug 2 (Owner):** bar bawah membuka halaman input (Stok Harian dengan tombol "Kunci EOD", Olah Bahan) yang tidak ada di sidebar Owner.
- **Rekomendasi:** satu sumber menu. Bar bawah berisi 4 tujuan utama yang diambil dari konfigurasi sidebar, ditambah satu tombol **Menu** di kanan bawah yang membuka sidebar. Tombol melayang tidak disarankan.

## 2. Bukti per role (OBSERVED)

| Role | Bar bawah sekarang | Sidebar sekarang | Ketidaksesuaian |
|---|---|---|---|
| Owner | Beranda, Stok Harian, Olah Bahan, Belanja | Dashboard, Cost Control, Kelola Akun, Pantauan, Berita Acara | 3 dari 4 tombol tidak ada di sidebar |
| Head Bar | Beranda, Stok Harian, Olah Bahan, Opname | 12 menu | Tujuan sama, nama beda (Stok Harian / Daily Inventory, Opname / Stock Opname) |
| Rekan Bar | Beranda, Stok Harian, Olah Bahan, Opname | Dashboard Bar, Daily Inventory, Olah Bahan, Permintaan PO, Penerimaan Barang | "Opname" tidak ada di sidebar; PO dan penerimaan barang tidak ada di bar |
| Central | Dashboard Central, Mutasi ke Cabang, PO Central, Stok | Dashboard Central, Kirim ke Cabang, PO Central, Cek Stok Gudang | Tujuan sama, 2 nama beda |
| Purchasing | Total PO Bulanan, Pembuatan PO, Komparasi Harga, Supplier | Daftar & Buat PO, Ringkasan PO, Bandingkan Harga, Supplier & Rekap, Pantau Stok Cabang | 2 tombol salah tujuan, 4 nama beda |
| Superadmin | Tidak punya bar bawah (dibaca dari kode) | Menu platform | Tidak diuji di layar |

Temuan lain:

- Tombol "Komparasi Harga" menuju `?tab=marketlist` dan "Supplier" menuju `?tab=pembelian`. Tab yang ada hanya `invoicing`, `rekap`, `supplier`; tab tak dikenal jatuh diam-diam ke `invoicing` (`TabContainer.jsx`). Tautan yang sama dipakai 5 tombol di Beranda Purchasing (`Dashboard.jsx`) dan 6 langkah tur panduan (`roleSpotlightSteps.js`). Untuk tombol dashboard dan tur ini buktinya dari kode, belum diklik satu per satu.
- Sidebar di ponsel bisa dibuka dari dua tombol: ikon di kiri atas dan "Menu Lain" di kanan bawah.
- Kode tidak terpakai: `mobile-more-menu` (tidak pernah dibuka), `ROLE_SIDEBAR_CONFIG`, dan `ContextualFloatingNav` (mengembalikan `null`).
- Ukuran tombol bar bawah 77 x 44 px, teks 10 px (diukur). Tinggi 44 px lebih kecil dari 48 dp yang umum dipakai di Android.

## 3. Rujukan

| Sumber | Isi yang relevan | Tingkat bukti |
|---|---|---|
| [Apple HIG, Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | "Use a tab bar to support navigation, not to provide actions." "If you hide the tab bar, people can forget which area of the app they're in." "Avoid overflow tabs." | Halaman dibaca |
| [Android, Navigation bar](https://developer.android.com/develop/ui/compose/components/navigation-bar) | Untuk "Three to five destinations of equal importance" dan "Consistent destinations across app screens" | Halaman dibaca |
| [Android, Floating action button](https://developer.android.com/develop/ui/compose/components/fab) | Tombol melayang untuk "a primary action" | Halaman dibaca |
| [Android, Navigation drawer](https://developer.android.com/develop/ui/compose/components/drawer) | Laci cocok untuk banyak fitur di aplikasi kompleks | Halaman dibaca |
| [NN/g, Hamburger Menus (studi 2016)](https://www.nngroup.com/articles/hamburger-menus/) | 179 peserta, 6 situs. Di ponsel, menu tersembunyi dipakai pada 57% kasus, menu gabungan (sebagian terlihat) pada 86%; kemudahan menemukan konten turun lebih dari 20% | Ringkasan hasil pencarian, halaman penuh tidak bisa dibuka |
| [NN/g, Consistency and standards](https://www.nngroup.com/articles/consistency-and-standards/) | Kata dan tindakan yang sama jangan dibuat berbeda-beda | Ringkasan hasil pencarian |

Batas rujukan: studi NN/g menguji situs web, bukan aplikasi kerja yang dipakai staf tiap hari. Staf akan hafal letak menu, jadi dampaknya kemungkinan lebih kecil `[ASUMSI]`.

## 4. Tiga opsi

### A. Usulan Anda: hapus bar bawah, satu tombol melayang membuka sidebar

- Untung: hanya ada satu menu, jadi tidak mungkin beda. Ruang layar bertambah.
- Rugi: semua tujuan tersembunyi; tugas harian butuh 2 ketukan; tombol melayang lazimnya untuk aksi utama, bukan navigasi.
- Risiko nyata di aplikasi ini: kanan bawah sudah dipakai tombol **Kunci EOD** di Stok Harian. Versi tombol melayang sebelumnya juga dimatikan karena menutupi checkbox, tombol aksi, dan pagination (komentar di `ContextualFloatingNav.jsx`).

### B. Bar bawah dibangun dari konfigurasi sidebar (direkomendasikan)

- Untung: nama, ikon, tujuan, dan gerbang paket langganan selalu sama karena sumbernya satu. Tugas utama tetap 1 ketukan. "Satu tombol menu di kanan bawah" yang Anda mau tetap ada, dan tombol menu kiri atas dihapus di ponsel.
- Rugi: harus memilih 4 tujuan utama per role. Apple menyarankan menghindari tab penampung, tetapi dengan 5 sampai 12 tujuan hal itu tidak terhindarkan.

```
+------------------------------------------------------------+
|  Beranda  |  Stok Harian  |  Olah Bahan  |  PO  |  Menu    |
+------------------------------------------------------------+
                                                    ^ membuka sidebar
```

### C. Hanya tombol menu di kiri atas, tanpa bar bawah

- Untung: paling sederhana, tidak menutupi konten.
- Rugi: semua tersembunyi, dan kiri atas sulit dijangkau satu tangan `[ASUMSI]`.

## 5. Usulan susunan untuk opsi B `[ASUMSI]`

Belum ada data menu mana yang paling sering dipakai `[DATA DIPERLUKAN]`. Susunan ini perkiraan dari tugas harian tiap role.

| Role | 4 tujuan di bar | Sisanya di Menu |
|---|---|---|
| Owner | Beranda, Cost Control, Pantauan, Berita Acara | Kelola Akun, Langganan |
| Head Bar | Beranda, Stok Harian, Olah Bahan, Permintaan PO | Mutasi, Opname, Laporan, dll. |
| Rekan Bar | Beranda, Stok Harian, Olah Bahan, Permintaan PO | Penerimaan Barang |
| Central | Beranda, Kirim ke Cabang, PO Central, Stok Gudang | Profil, keluar |
| Purchasing | Daftar PO, Ringkasan PO, Bandingkan Harga, Supplier | Stok Cabang |

Bila paket tenant tidak memuat PO atau Mutasi, tombolnya hilang otomatis dari bar dan sidebar.

## 6. Istilah: satu tujuan, satu nama

| Sekarang | Usulan |
|---|---|
| Dashboard, Beranda, Dashboard Bar, Dashboard Central | Beranda |
| Daily Inventory, Stok Harian | Stok Harian |
| Opname, Stock Opname | Stock Opname |
| Daftar & Buat PO, Pembuatan PO | Daftar PO |
| Ringkasan PO, Total PO Bulanan | Ringkasan PO |
| Bandingkan Harga, Komparasi Harga | Bandingkan Harga |
| Supplier, Supplier & Rekap | Supplier |
| Kirim ke Cabang, Mutasi ke Cabang | Kirim ke Cabang |
| Cek Stok Gudang, Stok | Stok Gudang |
| Menu Lain | Menu |

Nama yang panjang perlu dicek muat atau tidaknya di layar 360 px (belum diuji). Teks bar bawah sebaiknya 11 sampai 12 px, bukan 10 px.

## 7. Rekomendasi tambahan

1. **Perbaiki sekarang, apa pun opsinya:** arahkan tautan Purchasing ke tab yang sama dengan sidebar (`supplier` dan `rekap`), 13 tempat.
2. Tambah tes otomatis: setiap tujuan bar bawah harus ada di sidebar role tersebut, dan setiap `?tab=` harus tab yang ada.
3. Putuskan apakah Owner boleh input dari ponsel. Bila tidak, hilangkan jalurnya dan periksa juga izin di server (belum diperiksa di audit ini).
4. Hapus tiga kode tidak terpakai di bagian 2.
5. Uji singkat dengan 3 sampai 5 staf sebelum dan sesudah: minta mereka mencari "bandingkan harga", "catat limbah", dan "terima barang", lalu catat waktu dan salah ketuk.

## 8. Apakah Barventis sudah ERP?

Belum ERP penuh. ERP umumnya menyatukan keuangan, SDM, rantai pasok, dan persediaan dalam satu sistem ([TechTarget](https://www.techtarget.com/enterprise-software/definition/ERP-enterprise-resource-planning), [IEEE TechNav](https://technav.ieee.org/topic/enterprise-resource-planning/); ringkasan hasil pencarian).

- Ada: persediaan, pembelian, resep dan HPP, cost control, POS, multi-cabang, pencatatan petty cash.
- Tidak ditemukan di rute maupun kode: akuntansi (buku besar, neraca, laba rugi) dan SDM atau penggajian.

Sebutan yang jujur: **"sistem operasional dan cost control F&B"**. Gaya bahasa dan kerapiannya boleh mengikuti produk ERP, tetapi sebaiknya jangan diklaim sebagai ERP di materi penjualan.

## 9. Batas audit

Belum diuji dengan pengguna asli. Tidak ada data frekuensi pemakaian. Data kosong dan backend tiruan. Hanya lebar 412 px. Superadmin tidak diuji di layar.

## 10. Keputusan yang dibutuhkan

1. Pilih opsi A, B, atau C.
2. Owner boleh input dari ponsel: ya atau tidak.

## 11. Penerapan opsi B (30 Des 2026)

Bagian 1 sampai 10 menggambarkan keadaan sebelum perubahan. Bagian ini mencatat yang diterapkan.

### Cara kerjanya

- Satu sumber: `src/config/sidebarMenuConfig.js`. Sidebar desktop, drawer ponsel, footer ponsel, dan judul halaman memakai item yang sama.
- Footer: empat tujuan utama per role dan tombol **Menu** di kanan bawah. Menu membuka drawer yang sama dengan sidebar.
- Tombol menu di kiri atas disembunyikan di ponsel (di bawah 768 px). Di tablet tetap ada karena footer tidak tampil di sana.
- Footer lama, menu "more" yang tidak pernah dipakai, `ROLE_SIDEBAR_CONFIG`, dan `ContextualFloatingNav` dihapus.
- Tautan Purchasing `?tab=marketlist` dan `?tab=pembelian` (tab yang tidak ada) diganti `?tab=supplier` dan `?tab=rekap`.

### Susunan footer (OBSERVED di aplikasi dengan data tiruan)

| Role | Empat tujuan | Sisanya lewat Menu |
|---|---|---|
| Owner | Beranda, Cost Control, Pantauan, Berita Acara | Kelola Akun |
| Head Bar | Beranda, Stok Harian, Olah Bahan, PO Cabang | 8 menu |
| Rekan Bar | Beranda, Stok Harian, Olah Bahan, PO Cabang | Penerimaan Barang |
| Central | Beranda, Kirim Stok, PO Central, Stok Gudang | (tidak ada) |
| Purchasing | Beranda, Daftar PO, Supplier, Rekap | Stok Cabang |

Owner tidak lagi punya pintasan input di footer (sebelumnya ada di footer, tidak ada di sidebar). Route dan hak akses tidak diubah. Keputusan "apakah Owner boleh input dari ponsel" masih terbuka.

### Alasan desain

| Keputusan | Alasan | Acuan |
|---|---|---|
| Lima slot, satu di antaranya Menu | Tiga sampai lima tujuan; selebihnya di drawer | Material, Navigation bars |
| Tinggi 56 px, ikon 22 px, label 12 px (11 px di bawah 360 px) | Ukuran tab bar yang lazim; muat dari 320 px tanpa terpotong | Ionic `tab-bar`, `tab-button` |
| Aktif: bidang di balik ikon dan warna `--accent-text` | Tidak bergantung pada warna saja; kontras teks 5,48:1 (`--accent` hanya 3,77:1) | WCAG 1.4.1 dan 1.4.3 |
| Tebal huruf aktif sama dengan yang tidak aktif | Versi tebal memotong "Stok Gudang" di 360 px, dan lebar label jadi berubah saat diketuk | Pengukuran, tab bar iOS |
| Tanpa bayangan, blur, atau tombol melayang | Satu garis pemisah cukup; tombol melayang menutupi isi | Bagian 3 dan 4A |
| "Rekap Belanja" menjadi "Rekap", "Prep & Potong" menjadi "Olah Bahan" | Nama lama terpotong; satu tujuan satu nama | Bagian 6 |
| Ikon Supplier dan Rekap disamakan dengan ikon tab halamannya | Satu tujuan, satu ikon | Bagian 6 |
| Footer berada di bawah lapisan gelap drawer | Sebelumnya tetap terang dan bisa diketuk saat drawer terbuka | Temuan saat uji |

### Verifikasi (30 Des 2026)

- `npm test`: 52 berkas, 642 tes lulus. `npm run build` berhasil. Lint 0 error.
- Playwright e2e: 28 dari 28 lulus (Desktop Chrome dan Pixel 7).
- Klik setiap menu footer dan drawer untuk Owner, Head Bar, Rekan Bar, Central, Purchasing pada 360 px: tujuan, judul, dan penanda aktif cocok; 0 gagal.
- 320 px: tidak ada label terpotong atau geser samping. 820 px: footer hilang, tombol menu kiri atas tampil dan membuka drawer. 1440 px: sidebar saja.
- Keyboard: cincin fokus terlihat, Enter pada Menu membuka drawer, fokus pindah ke drawer, Escape menutupnya dan mengembalikan fokus (Escape dan fokus baru ditambahkan di perubahan ini, diuji di e2e).
- Panduan interaktif dijalankan penuh di ponsel untuk Purchasing, Owner, Head Bar, Central.

### Belum dilakukan

- `NOT RUN`: perangkat fisik, Safari iOS, uji dengan pengguna.
- Data tiruan kosong, jadi tampilan dengan data penuh belum diperiksa.
- `index.html` belum memakai `viewport-fit=cover`, sehingga `safe-area-inset-bottom` bernilai 0 di iPhone berponi.
- Temuan lama di luar tugas ini: beberapa langkah panduan Owner masih membahas menu yang tidak ada di sidebar Owner (hanya menyorot area umum).

### Delivery Gate antislop

Arah desain (Design Read): navigasi untuk staf F&B yang bekerja sambil berdiri, satu ketukan ke pekerjaan harian, tenang dan minimalis. Dial: ENERGY 1, RHYTHM 1, MOTION 1 (hanya transisi warna). Arah berasal dari permintaan pemilik produk dan bagian 4B serta 5; angka dial baru ditulis saat pencatatan, bukan sebelum membangun.

| Butir | Hasil | Bukti |
|---|---|---|
| R-02 tanpa em dash pada teks baru | PASS | Dipindai pada baris yang ditambahkan |
| R-03 tanpa luapan di ponsel | PASS | 320 px: geser samping 0, label utuh |
| R-23, R-24 struktur disetujui, tautan nyata | PASS | Opsi B dipilih pemilik; tes memindai tab `procurement` yang tidak ada |
| R-25 kontras AA | PASS | Footer 7,38:1 dan 5,48:1; sidebar aktif 4,98:1 |
| R-26, R-35 semua kontrol bekerja dan diklik | PASS | Klik setiap menu footer dan drawer untuk 5 role |
| R-32 keyboard dan fokus | PASS | Tab, Enter, Escape; cincin fokus terlihat |
| R-33 tanpa menambal lewat skrip | PASS | Perubahan isi ditulis di sumber; blok kode mati dihapus per rentang baris lalu diperiksa |
| R-04 ikon relevan | PASS | Lucide sesuai konvensi proyek; ikon sama untuk tujuan yang sama |
| R-31 alasan tiap keputusan | PASS | Tabel "Alasan desain" di atas |
| Satu aksen, satu titik fokus | PASS | Hanya `--accent` pada item aktif |
| R-20 tidak generik | PASS dengan catatan | Bentuk tab bar sengaja mengikuti konvensi; identitas dari font, warna, dan susunan per role |
| R-17, R-18, R-28, R-34, R-36, R-38 | Tidak berlaku | Tidak ada statistik, testimoni, FAQ, toggle tema, atau klaim baru |
| R-27 state kosong, loading, error | Tidak berlaku | Footer tidak memuat data |
