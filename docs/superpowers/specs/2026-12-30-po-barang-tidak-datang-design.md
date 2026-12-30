# Rancangan: barang PO yang tidak datang

Tanggal: 30 Des 2026. Status: **pendekatan A disetujui dan sudah dikerjakan di branch kerja**. Migrasi sudah diterapkan ke database live pada 30 Des (`20261230092049`), disusul rilis aplikasi ke `main`.
Ukuran: perubahan kecil (satu fitur, satu migrasi, beberapa layar).

## Tujuan dan alasan

Bila sebagian barang PO tidak datang, penerima bisa mencatatnya dan tetap menerima sisanya. Sekarang satu-satunya jalan adalah Reject seluruh PO, sehingga barang yang sudah ada di tempat tidak tercatat sebagai stok.

Keputusan pemilik (30 Des): barang yang tidak datang **ditutup**, tidak ditunggu susulannya. Bila masih perlu, Purchasing membuat PO baru.

## Keadaan sekarang (OBSERVED)

- Database menolak jumlah 0 pada baris PO (`invoice_items_qty_positive`). Jalur Central menolaknya juga di dalam fungsinya.
- Kurang kirim sebagian (pesan 10, datang 6) bisa disimpan. Di baris PO, 6 menimpa 10, sehingga detail PO dan cetakan hanya menampilkan 6.
- Angka 10 tidak hilang: ia tersimpan di catatan checklist (`receipt_check_items[].po_qty` di dalam `notes`) dan dipakai saat checklist dibuka lagi.
- Di database live belum ada PO dengan hasil checklist (0 PO).
- Kolom jumlah yang dikosongkan terbaca sebagai 0.
- Fungsi penerimaan memproses setiap baris PO ke stok dan WAC. Riwayat harga membaca setiap baris PO yang sudah diterima.

## Di luar cakupan

- Menunggu susulan atau menerima satu PO lebih dari sekali.
- Alasan per barang yang wajib diisi. Catatan checklist yang ada sudah cukup.
- Mengisi ulang data PO lama. Belum ada PO lama yang pernah diperiksa.

Yang harus dihindari: barang yang tidak datang masuk ke stok, total, atau riwayat harga; dan kolom yang lupa diisi dianggap "tidak datang".

## Yang dilihat pengguna

```
Checklist penerimaan
Nama barang   Qty PO   Qty datang
Susu UHT        10       [10]
Gula Aren        2       [ 0]   [x] Tidak datang

Detail PO (setelah diperiksa): satu kolom, angka pesanan hanya bila berbeda
Nama barang   Datang          Subtotal
Susu UHT      10              Rp ...
Sirup         3               Rp ...
              dipesan 5
Gula Aren     Tidak datang    Rp 0
              dipesan 2

Cetakan PO (setelah diperiksa)
Nama barang   Dipesan   Datang
Sirup           5 btl    3 (kurang 2)
Gula Aren       2 kg     Tidak datang
```

Kolom "Dipesan" terpisah di detail PO membuat tabel 639 px di panel 601 px dan memotong Subtotal, karena itu angkanya dipindah ke bawah "Datang".

## Aturan

1. Angka 0 hanya sah bila kotak "Tidak datang" dicentang. Kolom kosong atau 0 tanpa centang ditolak seperti sekarang.
2. Kotak itu hanya ada di checklist penerimaan (status On Checked). Membuat dan memproses PO tetap menolak 0.
3. Minimal satu barang harus datang. Bila tidak ada satu pun, pakai Reject.
4. Angka pesanan dicatat oleh database saat checklist pertama disimpan, dan tidak tertimpa saat checklist disimpan ulang.
5. Barang yang tidak datang tidak menambah stok, total, WAC, atau riwayat harga.

## Pendekatan

| Pendekatan | Isi | Untung | Rugi |
|---|---|---|---|
| **A. Baris tetap ada, tambah kolom "dipesan"** (disarankan) | `qty` tetap berarti jumlah datang (boleh 0), kolom baru `ordered_qty` menyimpan pesanan | Baris pesanan utuh sebagai data, centang salah tinggal dibatalkan, mudah dilaporkan | Kolom baru, aturan `qty` dilonggarkan, fungsi penerimaan (termasuk WAC) dan riwayat harga ikut diubah |
| B. Hapus baris yang tidak datang | Pesanan tetap tercatat di catatan checklist yang sudah ada | Paling kecil: tanpa kolom baru, fungsi stok, WAC, dan harga tidak diubah | Baris pesanan hilang dari tabel, catatannya hanya di teks `notes`, pembatalan centang harus membuat ulang baris (Central perlu jalur tambah baris), baris dan catatan harus ditulis dalam satu transaksi |
| C. `qty` tetap pesanan, tambah kolom "diterima" | Semua hitungan memakai jumlah diterima | Arti kolom paling rapi | Satu pembaca yang terlewat akan memasukkan barang yang tidak datang ke stok, tanpa pesan error |

A disarankan karena pesanan adalah catatan yang sebaiknya tidak dihapus, dan baris serta angkanya tidak bisa saling berbeda. Arti `qty` juga sama dengan perilaku sekarang. Bila yang diutamakan perubahan sekecil mungkin, pilih B.

## Perubahan

### Database (migrasi `20261230000009`, dengan berkas rollback)

- Kolom `invoice_items.ordered_qty numeric`, boleh kosong, harus lebih dari 0 bila diisi.
- Ganti aturan `qty > 0` menjadi `qty > 0 OR (qty = 0 AND ordered_qty IS NOT NULL AND ordered_qty > 0)`. Bagian `IS NOT NULL` wajib: tanpa itu aturan CHECK meloloskan nilai kosong.
- `replace_po_items_v1`: bila PO berstatus On Checked, isi `ordered_qty` dari nilai lama per bahan (`ordered_qty` lama, atau `qty` lama bila belum ada). Terima `qty = 0` hanya dengan tanda `not_arrived` dan status On Checked. Tolak bila semua baris 0.
- `check_central_purchase_order_v16`: aturan yang sama untuk jalur Central. Aplikasi harus ikut meneruskan `not_arrived` di jalur ini (`updateCentralPoReceipt` sekarang hanya mengirim `id`, `qty`, `unit_price`).
- `atomic_receive_invoice_wac_v3` dan cabang Central di `receive_purchase_order_v15`: lewati baris `qty = 0`, dan tolak bila tidak ada baris di atas 0.

### Aplikasi

- Checklist (`PoReceiptCheckModal.jsx`): kotak "Tidak datang" mengunci jumlah di 0 dan mematikan tanda "Sesuai". "Qty PO" memakai `ordered_qty` bila ada.
- Pemeriksaan jumlah (`poItemQtyError` di `costUtils.js`): meloloskan 0 hanya bila barang ditandai, dan menolak bila semua ditandai.
- Daftar, detail, cetakan, dan ekspor PO (`api.js`, `Invoicing.jsx`, `PoItemsTable.jsx`): bawa `ordered_qty`; detail menampilkan kolom Datang dengan angka pesanan di bawahnya, cetakan menampilkan kolom Dipesan dan Datang.
- Tabel checklist diberi `flex-shrink: 0`. Cacat lama: di layar HP tabel itu menyusut menjadi 71 px, lalu 0 px begitu ada satu barang tidak sesuai, sehingga centang "Tidak datang" tidak bisa dipakai.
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

- Fungsi lama `receive_invoice_atomic` masih bisa dipanggil pengguna login tetapi tidak dipakai aplikasi. Tidak diubah di sini. Bila dipanggil langsung pada PO dengan baris 0, stok tidak bertambah, tetapi bisa tercatat riwayat pembelian berjumlah 0 (menurut kode).
- Modal Goods Receipt lama di `Invoicing.jsx` tidak pernah dibuka. Tidak diubah.

## Hasil pengerjaan (30 Des)

| Pemeriksaan | Hasil |
|---|---|
| Harness SQL lokal `po-not-arrived` (termasuk rollback dan migrasi dua kali) | 25 kasus sesuai |
| Harness lama `replace-po-items` dan `purchasing-cross-branch` | lulus |
| 9 mutasi pada migrasi | semua tertangkap tes |
| Cek layar lokal (desktop 1280 px dan HP 412 px) dengan database tiruan | centang, simpan, buka lagi, dan detail PO berjalan |
| Database live sesudah migrasi (baca saja) | hash keempat fungsi sama dengan berkas teruji, 22 baris PO lama tetap, tidak ada baris 0 |
| Alur centang di database live dan situs live | NOT RUN |
| Isi PDF dan berkas Excel hasil unduhan | NOT RUN (hanya fungsi penyusunnya yang diuji) |

Sebelum diterapkan, md5 fungsi live sumber sudah dicocokkan. Fungsi live lama `atomic_receive_invoice_wac_v3` berakhir baris CRLF; berkas rollback mengembalikannya dengan LF, isinya sama.
