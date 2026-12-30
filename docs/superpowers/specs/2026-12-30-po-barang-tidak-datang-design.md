# Rancangan: barang PO yang tidak datang

Tanggal: 30 Des 2026. Status: **menunggu persetujuan**. Belum ada kode yang diubah.
Ukuran: perubahan kecil (satu fitur, satu migrasi, beberapa layar).

## Tujuan dan alasan

Bila sebagian barang PO tidak datang, penerima bisa mencatatnya dan tetap menerima sisanya. Sekarang satu-satunya jalan adalah Reject seluruh PO, sehingga barang yang sudah ada di tempat tidak tercatat sebagai stok.

Keputusan pemilik (30 Des): barang yang tidak datang **ditutup**, tidak ditunggu susulannya. Bila masih perlu, Purchasing membuat PO baru.

## Keadaan sekarang (OBSERVED)

- Database menolak jumlah 0 pada baris PO (`invoice_items_qty_positive`). Jalur Central menolaknya juga di dalam fungsinya.
- Kurang kirim sebagian (pesan 10, datang 6) bisa disimpan, tetapi 6 menimpa 10. Detail PO dan cetakan hanya menampilkan 6.
- Membuka checklist kedua kali menampilkan 6 sebagai "Qty PO", karena angka pesanan sudah hilang.
- Kolom jumlah yang dikosongkan terbaca sebagai 0.
- Fungsi penerimaan memproses setiap baris PO ke stok dan WAC. Riwayat harga membaca setiap baris PO yang sudah diterima.

## Di luar cakupan

- Menunggu susulan atau menerima satu PO lebih dari sekali.
- Alasan per barang yang wajib diisi. Catatan checklist yang ada sudah cukup.
- Mengisi ulang angka pesanan PO lama. Angkanya sudah tidak ada.

Yang harus dihindari: barang yang tidak datang masuk ke stok, total, atau riwayat harga; dan kolom yang lupa diisi dianggap "tidak datang".

## Yang dilihat pengguna

```
Checklist penerimaan
Nama barang   Qty PO   Qty datang
Susu UHT        10       [10]
Gula Aren        2       [ 0]   [x] Tidak datang

Detail PO dan cetakan (setelah diperiksa)
Nama barang   Dipesan   Datang         Subtotal
Susu UHT        10        10           Rp ...
Sirup            5         3 (kurang 2) Rp ...
Gula Aren        2         Tidak datang  Rp 0
```

## Aturan

1. Angka 0 hanya sah bila kotak "Tidak datang" dicentang. Kolom kosong atau 0 tanpa centang ditolak seperti sekarang.
2. Kotak itu hanya ada di checklist penerimaan (status On Checked). Membuat dan memproses PO tetap menolak 0.
3. Minimal satu barang harus datang. Bila tidak ada satu pun, pakai Reject.
4. Angka pesanan dicatat oleh database saat checklist pertama disimpan, dan tidak tertimpa saat checklist disimpan ulang.
5. Barang yang tidak datang tidak menambah stok, total, WAC, atau riwayat harga.

## Pendekatan

| Pendekatan | Isi | Untung | Rugi |
|---|---|---|---|
| **A. Baris tetap ada, tambah kolom "dipesan"** (dipilih) | `qty` tetap berarti jumlah datang (boleh 0), kolom baru `ordered_qty` menyimpan pesanan | Angka pesanan tersimpan sebagai data, kurang kirim sebagian ikut terlihat | Perlu migrasi dan setiap pembaca baris harus melewati baris 0 |
| B. Hapus baris yang tidak datang | Catatannya disimpan di teks `notes` PO | Fungsi stok dan harga tidak berubah | Catatan pesanan hanya ada di teks bebas, sulit dilaporkan, dan baris harus dibuat ulang bila centang dibatalkan |
| C. `qty` tetap pesanan, tambah kolom "diterima" | Semua hitungan memakai jumlah diterima | Arti kolom paling rapi | Satu pembaca yang terlewat akan memasukkan barang yang tidak datang ke stok, tanpa pesan error |

A dipilih karena arti `qty` sama dengan perilaku sekarang (checklist sudah menimpanya dengan jumlah datang). Bila ada pembaca yang terlewat, ia melihat 0, bukan stok fiktif.

## Perubahan

### Database (migrasi `20261230000009`, dengan berkas rollback)

- Kolom `invoice_items.ordered_qty numeric`, boleh kosong, harus lebih dari 0 bila diisi.
- Ganti aturan `qty > 0` menjadi `qty > 0 OR (qty = 0 AND ordered_qty IS NOT NULL AND ordered_qty > 0)`. Bagian `IS NOT NULL` wajib: tanpa itu aturan CHECK meloloskan nilai kosong.
- `replace_po_items_v1`: bila PO berstatus On Checked, isi `ordered_qty` dari nilai lama per bahan (`ordered_qty` lama, atau `qty` lama bila belum ada). Terima `qty = 0` hanya dengan tanda `not_arrived` dan status On Checked. Tolak bila semua baris 0.
- `check_central_purchase_order_v16`: aturan yang sama untuk jalur Central.
- `atomic_receive_invoice_wac_v3` dan cabang Central di `receive_purchase_order_v15`: lewati baris `qty = 0`, dan tolak bila tidak ada baris di atas 0.

### Aplikasi

- Checklist (`PoReceiptCheckModal.jsx`): kotak "Tidak datang" mengunci jumlah di 0 dan mematikan tanda "Sesuai". "Qty PO" memakai `ordered_qty` bila ada.
- Pemeriksaan jumlah (`poItemQtyError` di `costUtils.js`): meloloskan 0 hanya bila barang ditandai, dan menolak bila semua ditandai.
- Daftar, detail, dan cetakan PO (`api.js`, `Invoicing.jsx`): bawa `ordered_qty`, tampilkan kolom Dipesan dan Datang bila PO sudah diperiksa.
- Riwayat harga (`getLatestInvoiceMaterialPrices`, `syncMarketListPricesFromInvoice`): abaikan baris 0.

## Urutan rilis dan rollback

1. Migrasi dulu. Untuk data yang ada sekarang perilakunya sama, dan aplikasi lama tetap jalan.
2. Baru rilis aplikasi.

Rollback: kembalikan aplikasi dulu. Berkas rollback database berhenti dengan pesan bila sudah ada baris 0, karena menghapusnya berarti menghapus catatan barang yang tidak datang. Penghapusan data live butuh persetujuan pemilik.

## Bukti yang diminta sebelum dianggap selesai

- Kolom kosong atau 0 tanpa centang: ditolak, baris lama utuh.
- Satu barang tidak datang: PO bisa diterima; stok, total, WAC, dan riwayat harga hanya memuat barang yang datang. Diuji untuk Resto dan Central.
- Semua barang ditandai: ditolak.
- Checklist disimpan dua kali: angka "Dipesan" tidak berubah.
- Centang dibatalkan lalu disimpan: barang kembali dihitung.
- Cabang lain dan tenant lain tetap ditolak seperti sekarang.
- Seluruh tes aplikasi dan harness SQL lokal lulus.

## Catatan

- Dua versi `receive_invoice_atomic` masih bisa dipanggil pengguna login tetapi tidak dipakai aplikasi. Tidak diubah di sini. Bila dipanggil langsung pada PO dengan baris 0, stok tidak berubah, tetapi harga bahan bisa ikut diperbarui.
- Modal Goods Receipt lama di `Invoicing.jsx` tidak pernah dibuka. Tidak diubah.
