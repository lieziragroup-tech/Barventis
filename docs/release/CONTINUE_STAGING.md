# Barventis · Paket tindak lanjut staging

## Perbaikan pergantian periode Berita Acara

Respons rekap yang terlambat untuk bulan atau cabang sebelumnya diabaikan. Tarik Ulang memakai cakupan yang sedang dipilih, dan pengiriman dokumen dinonaktifkan selama data dimuat. Uji desktop dan ponsel memakai dua Waste dengan material sama dan satu ampas produksi. Cakupan bulan, dua tarikan ulang, dan reload diverifikasi terhadap tiga baris yang sama.

Untuk staging yang sudah memakai build `9ba1fd6`, perbarui frontend dengan ZIP ini. Paket memakai 14 migrasi aplikasi yang sudah terpasang. Sesudah pemasangan, cocokkan SHA di `/barventis-release.json`, lalu buka Berita Acara Kasuna dan ulangi November → Desember dengan cepat. Verifikasi tiga baris Desember serta hasil dua kali Tarik Ulang dan reload.

## Isi paket

- Label dan navigasi login serta link undangan sudah diperbaiki. Dashboard Owner memakai total pengeluaran aktual per cabang, waste, dan teori dari periode yang sama.
- Waste v19 mencatat dan membatalkan stok master, lot FEFO, ledger, dan audit secara atomik. Catatan lama yang tidak punya alokasi lot perlu direkonsiliasi sebelum dibatalkan.
- Olah Bahan dan Split Bahan memakai satu RPC atomik dengan jumlah mentah, satuan stok, lokasi, lot, dan biaya tersimpan. `300 ml` dan `0,3 L` memiliki dampak stok dan HPP yang sama. Gram dan ml tampil sebagai pengukuran terpisah, dan persentase rendemen hanya tersedia untuk dimensi sejenis. Biaya Split dibagi menurut kuantitas terukur dari hasil yang dapat disetarakan. Hasil baru dapat didaftarkan di transaksi produksi yang sama. Berita Acara menarik ampas lewat ID batch. Pengurangan bruto sudah memuat ampas, sehingga ampas tidak menambah posting stok.

## Pemasangan staging

Paket merupakan overlay source di atas Barventis v4 yang sudah mempunyai skema inti, closing v14, dan role v15. Urutan migrasi aplikasi ialah 10000, 10010, 10100, 10200, 10300, 10400, 10500, 10600, 10800, 10900, 10910, 11000, 11010, lalu 11020. Jika proyek sudah memakai migrasi tersebut, cocokkan identitas skema dengan skrip verifikasi. Gunakan variabel deployment proyek staging dari konfigurasi yang sudah ada. `.env.example` hanya memuat placeholder.

RPC baru tersedia terpisah dari kontrak frontend lama. Setelah memasang database, deploy frontend ZIP ini untuk mengaktifkan penulisan Waste, Olah Bahan, dan Split lewat RPC baru. Pada frontend terpasang, buka `/barventis-release.json` untuk mencocokkan `source_revision` dan daftar migrasi aplikasi dengan isi ZIP.

File `OPTIONAL_HOLD_DESTRUCTIVE_ADMIN_ACTIONS.sql` adalah opsi menahan hapus cabang dan persetujuan reset selama latihan restore penuh tertunda. File itu berada di luar folder migrasi. File `OPTIONAL_OWNER_STAFF_STORAGE_POLICY.sql` dapat dipakai pada proyek tanpa policy Storage akun aktif. Pada staging utama, policy `RESTRICTIVE FOR ALL TO authenticated` sudah aktif.

## Retest sesudah deploy

1. Jalankan `VERIFY_OKTOBER_P0_STAGING.sql`, `VERIFY_OWNER_DASHBOARD_STAGING.sql`, `VERIFY_REPORTING_ACCESS_STAGING.sql`, `VERIFY_WASTE_LOTS_STAGING.sql`, `VERIFY_PRODUCTION_STAGING.sql`, dan `VERIFY_TRACKED_STOCK_STAGING.sql`.
2. Uji Owner melalui browser untuk daftar akun, undangan terikat email, pemindahan cabang, penonaktifan, dan rollback fixture. Pakai sesi berbeda untuk memeriksa Data API dan akses file. Cocokkan dashboard Owner satu cabang dan Semua Cabang dengan ledger.
3. Uji Waste pada fixture RESTO dan CENTRAL dengan dua lot. Catat, ulangi request, batalkan, dan ulangi pembatalan. Cocokkan master, lot asal, satu ledger, operator, audit, dan Berita Acara.
4. Uji trimming 500 gr menjadi 300 ml dengan 100 gr ampas. Rendemen tidak muncul. Berita Acara menampilkan ampas sekali setelah dua kali Tarik Ulang, dan ledger hanya mengurangi bahan asal bruto sekali. Pada Split, uji pembagian biaya dua output dalam satuan sejenis yang berbeda skala. Periksa HPP yang sama saat ukuran setara dimasukkan sebagai liter atau mililiter. Ulangi setelah reload dan pakai fixture lot aktif serta expired.
5. Uji Head Bar, Bar, Purchasing, Central, dan Superadmin dengan fixture terpisah. Periksa PO, transfer dan konfirmasi dua sesi, closing dengan lot, ekspor, serta guard akses role dan cabang.
6. Lengkapi restore penuh di proyek uji dan uji dampak reset/hapus cabang sebelum persetujuan produksi. Status per lapisan dan bukti yang masih perlu ada di `QA_STAGING_GO_LIVE.md` dan matriks 86 TC.
