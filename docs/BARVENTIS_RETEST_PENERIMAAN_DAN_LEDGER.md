# Barventis — Retest penerimaan ulang dan riwayat stok

Tanggal 11 Desember 2026. Kandidat ini meneruskan perbaikan Mutasi Gudang serta audit staging fixture 3240 dan 3241.

## Requirement vs Actual

| Requirement | Actual staging sebelumnya | Actual kandidat |
|---|---|---|
| Konfirmasi ulang mempertahankan pengesah dan saldo. Pesan harus sesuai hasil. | Audit SQL mencatat satu posting 1 pck per fixture. Saldo tetap 3 pck. Toast masih menyatakan stok diperbarui. | Jika kiriman telah diterima, UI menampilkan **Kiriman sudah diterima sebelumnya. Stok tidak berubah.** API klien mengenali kiriman selesai sebelum mengunggah bukti. Jika penerimaan lain selesai setelah pengecekan awal, bukti asli dari RPC mengenali hasil sebagai penerimaan yang sudah tercatat. |
| Riwayat stok menampilkan entri penerimaan dari ledger | Dua transaksi masuk tercatat di SQL. Filter Resto di UI menampilkan **Belum ada riwayat**. | Query memakai ID bahan dan pencocokan enum lokasi secara tepat. Hasil dua penerimaan terlihat pada fixture Chromium. Kegagalan query menampilkan pesan error. |
| Pengesah aktual dan posting tetap satu untuk setiap kiriman | Fixture 3240 menerima 1 pck atas nama Ayat. Fixture 3241 menerima 1 pck atas nama Irpan. Audit staging menampilkan satu posting untuk masing-masing. | RPC v15 tetap dipakai. Fixture PostgreSQL memverifikasi pengesah, batas cabang, bukti wajib, dan stok tidak terposting ulang saat retry berurutan. |
| Dua penerimaan yang diajukan dalam waktu bersamaan hanya menghasilkan satu posting | Retest staging mengirim ulang dari tab yang sudah terbuka setelah penerimaan pertama berhasil. | Chromium mensimulasikan transaksi lain yang selesai di antara pengecekan awal dan balasan RPC. Eksekusi dua koneksi PostgreSQL pada staging masih perlu diuji. |

## Cakupan rilis

Kandidat memakai migrasi v15 yang sudah ada. Perubahan aplikasi tidak membutuhkan migrasi tambahan atau pemindahan data staging.

Sesudah deployment, verifikasi saldo Resto dan riwayat dua nomor kiriman yang sudah ada. Untuk menguji penerimaan simultan, buat kiriman QA baru, buka formulir yang sama di dua sesi akun cabang tujuan, lalu kirim kedua konfirmasi sebelum salah satu sesi dimuat ulang. Cocokkan pengesah, saldo sebelum dan sesudah, serta jumlah baris ledger untuk item tersebut.

Audit bukti pengiriman dari sisi Central, uji akses kiriman aktif dari cabang lain pada staging, serta beberapa skenario admin dan PO lintas role tetap mengikuti status di laporan sebelumnya.

## Bukti regresi kandidat

- Build produksi lulus. Vitest mencatat 344 tes lulus pada 22 file.
- Chromium desktop dan mobile lulus pada 22 pemeriksaan penerimaan dan ledger dengan backend fixture, serta 62 pemeriksaan regresi akses route.
- PostgreSQL lokal melaporkan 14 PASS dan 8 PARTIAL dari matriks 22 kasus. Kasus PARTIAL mencakup skenario yang membutuhkan sesi atau bukti staging.
- Reproduksi SQL enum mengonfirmasi pencocokan teks ILIKE gagal untuk lokasi stok dan pencocokan nilai RESTO menemukan entri yang benar.
- ESLint pada file yang diubah mencatat 0 error dan 25 warning. Binding demo yang sebelumnya mereferensikan variabel tidak terdefinisi sudah dihapus. Login demo tetap memakai profil yang tersimpan.
- Laporan browser, database, build, dan lint disertakan pada paket kandidat.
