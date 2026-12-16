# Barventis · Penahanan hapus cabang dan persetujuan reset

Skrip opsional `OPTIONAL_HOLD_DESTRUCTIVE_ADMIN_ACTIONS.sql` menahan dua tindakan selama uji restore penuh dan rekonsiliasi data Oktober masih terbuka. Kandidat memakai signature RPC yang sudah dipanggil aplikasi. Aplikasi dapat menampilkan pesan dari database dengan frontend yang ada.

| Aksi | Perilaku kandidat |
| --- | --- |
| Owner tenant meminta hapus cabang | RPC mengembalikan `55000` dan pesan bahwa tindakan ditahan. Akses hapus dan truncate langsung melalui role klien juga dicabut dari tabel `branches`. |
| Superadmin menyetujui reset | RPC mengembalikan `55000` sebelum menyentuh permintaan. Status permintaan tetap `PENDING`. |
| Owner mengajukan atau membatalkan permintaan | Alur yang tersedia tetap dipakai. Uji fixture mencakup pengajuan dan pembatalan permintaan sendiri. |
| Superadmin menolak permintaan | Status berpindah ke `REJECTED` dan audit tercatat sekali. Ulangi penolakan untuk memperoleh status yang sama. |
| Baca, tambah, dan ubah cabang | Hak klien untuk ketiga operasi dipertahankan. |

## Bukti dan gerbang buka kembali

- Katalog staging 14 Desember 2026 WIB menunjukkan ketiga foreign key `expected_usage_daily` terhadap tenant, cabang, dan material memiliki `ON DELETE CASCADE`. `expected_usage` juga cascade terhadap cabang dan material. `pos_upload_logs` cascade terhadap cabang dan tenant. Penghapusan parent dapat ikut menghapus fakta dan jejak impor ini. Uji clone perlu membuktikan cakupan jatuhnya cascade dan saldo di cabang lain.
- `20261214000001_guard_admin_actions.sql` menyediakan pemeriksaan Owner tenant dan Superadmin, serta audit. Jalur `reset_pos` pada versi tersebut membersihkan tabel POS lama dan `pos_upload_logs`. Omzet ESB pada `transactions`, `expected_usage_daily`, dan proyeksi `expected_usage` perlu kebijakan pembersihan yang konsisten. Jalur `reset_stock_history` memengaruhi `transactions`, sehingga kombinasi pilihan POS dan histori juga perlu diuji.
- Restore target saat pembacaan katalog baru memuat dua tabel probe privat. Uji pemulihan aplikasi lengkap, cakupan penghapusan pada clone, rollback bila transaksi gagal, dan pembandingan audit diperlukan sebelum memasang kembali implementasi penghapusan.
- Cakupan kandidat ini adalah hapus cabang dan persetujuan reset. Penghapusan tenant permanen melalui RPC tersendiri tetap memerlukan audit dan uji pemulihan. Hak `anon EXECUTE` yang masih terlihat pada RPC pengajuan dan pembatalan reset juga perlu peninjauan tersendiri.

## Uji lokal

`node src/services/__tests__/db/destructive-admin-hold.retest.mjs` menjalankan PostgreSQL terisolasi. Gunakan `BARVENTIS_PGLITE_MODULE` bila PGlite dipasang di luar proyek. Uji membuktikan fakta ESB Oktober, omzet, stok, daftar cabang, dan penugasan pengguna tetap identik setelah kedua tindakan ditahan. Uji juga memeriksa katalog hak role klien serta satu audit untuk penolakan yang diulang. Kandidat disimpan untuk review terpisah dan belum dijalankan pada staging.
