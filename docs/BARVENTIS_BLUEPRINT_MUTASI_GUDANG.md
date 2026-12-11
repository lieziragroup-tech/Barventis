# Blueprint dan panduan Mutasi Gudang Barventis

Temuan acuan dari blackbox web 11 Desember 2026. Tautan **Mutasi Gudang** pada akun Head Bar BSD berakhir di **Akses Dibatasi**. Akun Bar dapat membuka halaman dari pintasan pengiriman, tetapi layar kosong menawarkan aksi **Buat Mutasi Pertama** yang tidak menjalankan apa pun.

## Matriks akses

| Role | Halaman Mutasi Gudang | Tindakan |
|---|---|---|
| Head Bar | Cabang yang terpasang pada akun | Ajukan barang dari Central untuk cabang sendiri. Batalkan permintaan yang belum dikirim. Terima kiriman untuk cabangnya. |
| Bar | Cabang yang terpasang pada akun | Terima kiriman untuk cabangnya. Buka riwayat, nama pengesah, dan bukti penerimaan. |
| Central | Gudang Central dan pengiriman dalam cakupannya | Proses atau tolak permintaan cabang. |
| Owner | Sesuai lingkup tenant | Pantau melalui akses baca yang sudah tersedia. |
| Purchasing | Sesuai lingkup tenant | Pantau melalui akses baca. Proses pembelian di modul PO. |
| Superadmin | Menu platform | Kelola tenant. |

## Alur operasi

1. **Head Bar** membuka **Mutasi Gudang**, memilih **Minta Barang**, lalu memilih bahan dan jumlahnya. Asal ditampilkan sebagai Gudang Central. Tujuan mengikuti cabang akun Head Bar. Pengajuan tercatat sebagai `TRANSFER_REQUEST`. Stok cabang belum bertambah.
2. **Central** memeriksa permintaan di **Mutasi Gudang**, lalu memilih **Kirim**. RPC `dispatch_branch_shipment_v15` memproses referensi permintaan dan mencatat keluarnya stok Central dalam satu transaksi. Kiriman menunggu penerimaan cabang.
3. **Head Bar atau Bar cabang tujuan** membuka kiriman, menghitung kuantitas fisik, dan melampirkan foto bukti penerimaan. Konfirmasi memakai akun penerima aktual. RPC `receive_branch_shipment_v15` mencatat kuantitas, saldo, status, dan pengesahan secara atomik. Pengiriman yang sama tidak menambah stok lagi saat penerimaan diulang.
4. **Head Bar dan Bar cabang tujuan** dapat membuka nama pengesah dan bukti dari **Riwayat Penerimaan Central**. Bila daftar gagal dimuat, halaman menampilkan pesan kegagalan.

## Perubahan dan batas rilis

- Guard `/dashboard/transfer` menerima role Head Bar yang sudah dinormalisasi, termasuk profil lama `Bar` dengan `sub_role=HEAD_BAR`. Label role yang di luar daftar internal ditolak.
- Layar kosong desktop dan mobile memakai izin tindakan yang sama dengan tombol utama. Menu Bar menggunakan istilah **Penerimaan Barang**.
- Cabang asal dan tujuan pengajuan Head Bar dikunci di form dan dicek ulang saat submit. Validasi role dan cabang tetap berlaku di database melalui migrasi v15 yang sudah ada.
- Kandidat ini tidak menambah migrasi. Deployment tetap membutuhkan migrasi `20261211000001_internal_roles_po_and_receipts.sql` dan Storage bukti penerimaan dari paket enam role.
- Foto bukti yang wajib di alur ini adalah bukti **penerimaan**. Bukti visual dari sisi pengirim, percobaan dua koneksi simultan, dan seluruh skenario PO lintas role tetap menunggu verifikasi staging khusus.

## Checklist retest staging

| ID | Langkah | Hasil yang harus terlihat |
|---|---|---|
| REQ-01 | Masuk Head Bar BSD. Buka Mutasi Gudang dari sidebar. Ajukan satu bahan uji berjumlah 2. | Rute terbuka. Persediaan tidak berubah saat permintaan disimpan. Baris pengajuan terkait akun Head Bar BSD. |
| REQ-02 | Masuk Bar BSD. Buka halaman dari menu penerimaan dan pintasan dashboard di desktop serta mobile. | Aksi membuat permintaan tidak tampil, termasuk saat riwayat kosong. |
| REQ-03 | Buka permintaan sebagai Head Bar BSD. Bandingkan rute yang ditampilkan dengan akun Head Bar Kasuna. | Masing-masing akun melihat tujuan cabangnya sendiri. Kontrol tukar arah tidak tampil pada permintaan. |
| SHIP-01 | Central memilih Kirim pada permintaan uji. Catat nomor kiriman dan saldo. | Stok Central berkurang 2 sekali, stok BSD belum bertambah, tujuan BSD, dan status `DISPATCHED`. |
| RECV-01/02 | Gunakan kiriman terpisah untuk Head Bar BSD dan Bar BSD. | Keduanya dapat menerima kiriman sah. Pengesahan memakai identitas penerima tiap kiriman. |
| RECV-03/04 | Buka kiriman dari cabang lain. Uji upaya konfirmasi pada kiriman yang sama dari dua sesi yang sah. | Cabang lain tidak mendapat kiriman tersebut. Hanya satu penerimaan memposting saldo. |
| RECV-05 | Coba konfirmasi kiriman uji tanpa foto penerimaan. | Penerimaan ditolak. Status kiriman dan saldo tetap. |
| RECV-06 | Muat ulang riwayat setelah penerimaan Bar yang sukses. | Nomor kiriman dan nama Bar tetap ditampilkan. Bukti bisa dibuka oleh akun cabang yang sah. |

Gunakan satu tenant staging yang terisolasi dan bahan uji yang tersedia di master Central serta cabang tujuan. Catat nomor kiriman, pengesah, dan saldo sebelum serta sesudah pengiriman dan penerimaan.

## Hasil retest kandidat

| Pemeriksaan | Hasil | Cakupan |
|---|---|---|
| Build produksi | PASS | Build aplikasi selesai. Peringatan ukuran bundel masih tercatat. |
| Vitest | 344 PASS | 22 file tes aplikasi. |
| Blackbox Chromium desktop dan mobile | 12 PASS | Pengajuan Head Bar, pembatasan Bar, permintaan Central, validasi foto, pengesah historis, kesalahan pemuatan, dan penolakan role lama. Respons backend memakai fixture. |
| Regresi route dan Excel di Chromium | 62 PASS | Menu utama, pasangan Excel, dan akses dengan role uji. |
| Fixture PostgreSQL lokal | 14 PASS, 8 PARTIAL | Termasuk pembatasan cabang, audit penerima, bukti wajib, dan retry penerimaan. Pengiriman dengan foto dari sisi pengirim dan penerimaan simultan masih PARTIAL. |
| Lint file terkait | 1 error lama | `rpcPresetKey` pada kode login akun trial. |

Kandidat belum dipasang ulang di Vercel atau diverifikasi dengan transaksi pada staging. Jalankan checklist REQ-01 sampai RECV-06 sebelum mengubah status hasil blackbox web.
