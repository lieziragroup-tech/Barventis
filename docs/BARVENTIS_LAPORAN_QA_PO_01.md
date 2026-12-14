# Barventis · Hasil QA-PO-01 dan keputusan rilis

**13 Desember 2026 WIB** · Kandidat lokal `39149985b0c2edd14dd3bdc364ced968fb1d04d6`.

**Keputusan produksi · NO-GO.** Perbaikan QA-PO-01 lulus pada fixture browser desktop dan mobile. Build kandidat di staging dan riwayat migrasi database remote belum terverifikasi. Sebagian dari 86 TC masih memerlukan fixture penerimaan. WBS-09 tetap terbuka.

## Perbaikan dan retest

Catatan PO menyimpan metadata checklist dalam bagian JSON. Parser lama memotong JSON pada penutup array yang menyerupai akhir metadata. Selain itu, respons daftar PO belum meneruskan tiga field checklist yang diperlukan modal sesudah reload. Patch memakai parser dan serialisasi yang sama, meneruskan field checklist ke daftar, serta memakai jumlah dan harga PO asli saat membuka kembali pemeriksaan yang sudah disimpan.

| Pemeriksaan | Actual kandidat | Hasil |
| --- | --- | --- |
| Dua simpan dan reload Central | Chromium 1440 px dan 390 px. Qty datang 1, harga nota Rp17, checkbox tidak sesuai, qty waste 0,5, keterangan waste, nomor nota, dan perubahan catatan umum bertahan. Qty PO asli 2 dan harga PO Rp1 tetap tampil. | PASS lokal |
| Detail PO | Catatan pesanan tampil persis sebagai teks operator setelah dua simpan dan reload. Tidak ada fragmen metadata di detail fixture. | PASS lokal |
| Posting stok | Fixture UI mengamati dua simpan checklist dan nol panggilan RPC penerimaan saat status `ON_CHECKED`. Fixture PostgreSQL mengonfirmasi alur Accept, satu pembelian, nama pengesah, WAC fixture, dan retry tanpa posting ulang. | PASS lokal |
| Kompatibilitas | Uji unit mencakup JSON bersarang, karakter penutup dan marker literal dalam nilai, simpan berulang, serta catatan lama/rusak. Catatan historis yang sudah terpotong saat ditulis ulang oleh versi lama memerlukan bukti atau rekonsiliasi tersendiri. | PASS lokal |

### Verifikasi kandidat

- Build Vite dan server Express berhasil dengan konfigurasi Supabase fixture. Vitest `src` lulus **350/350** pada 23 file dengan timeout 30 detik. Percobaan pertama sempat timeout di TC-INV-029 saat pekerjaan paralel. Perintah umum `npm test` juga mengambil spec Playwright sehingga pemeriksaan Vitest dijalankan terpisah dari Chromium.
- Lint pada empat file berubah menghasilkan **0 error**. Perbandingan McCabe file berubah menunjukkan **34 → 34** fungsi di atas 20 pada set yang diukur. Modul parser baru tidak punya fungsi di atas 20. Ukuran global terakhir pada source baseline v17 adalah 102 fungsi di atas 20.
- Retest SQL enam role dan PO pada PGlite menghasilkan **18 PASS dan 8 PARTIAL**, tanpa FAIL. TC-INV-029 juga lulus pada fixture rollback PostgreSQL setelah fault injection.
- Stress lokal menghasilkan **100 HTTP 200 dan 220 HTTP 429** untuk 320 request pada 32 klien. Burst SPA menghasilkan 400/400 HTTP 200. Angka ini berlaku untuk fixture dan runtime lokal.
- Lima pasangan route utama dan legacy diarahkan ke `/unauthorized` pada pengulangan Chromium dengan role fixture. Percobaan awal menunggu layout dashboard yang memang tidak ada pada halaman penolakan. Percobaan awal mobile QA-PO-01 juga mengalami timeout navigasi. Pengulangan mobile dan run browser utama membuktikan skenario checklist lulus.

## Identitas deployment dan migrasi

| Pemeriksaan | Evidence | Status |
| --- | --- | --- |
| GitHub dan Vercel | GitHub melaporkan status Vercel `success` untuk commit `2cd7db757e8d322bf233aeb916564e39d338bc5a`, dengan Deployment ID `8qp5oDs1wzoYNrKCR6fF6h443dT1`. Enam blob yang diperiksa, termasuk tiga file yang akan ditambal dan migrasi v17, identik dengan baseline lokal `c43c1e9`. | Metadata commit tersedia |
| Alias staging | URL staging masih menyajikan `index-o-TbbpLF.js`, sama seperti retest v17 sebelumnya. Bundle kandidat QA lokal menyajikan `index-CGEL1ZSJ.js` dengan konfigurasi build fixture. Nama bundle tidak menetapkan commit alias. Dashboard Vercel meminta login, sehingga hubungan alias staging dengan Deployment ID/commit tertentu dan pemasangan patch QA-PO-01 belum bisa disahkan. | BLOCKED |
| Supabase | Pengujian fungsional v17 sebelumnya membuktikan alur PO dapat dipakai dari staging. Query katalog juga lulus lokal pada schema fixture, dengan tujuh RPC, counter, trigger aktif, dan enam policy receipt. Dashboard Supabase remote tidak memberikan akses ke katalog atau histori dalam sesi ini. Histori versi `20261213000001` dan objek remote perlu dikonfirmasi memakai `VERIFIKASI_SUPABASE_STAGING.sql`. | BLOCKED untuk pembuktian database remote |

## Matriks 86 TC

**59 PASS, 14 PARTIAL, 0 FAIL, 13 BLOCKED.** 18 P0 masih memerlukan bukti untuk mencapai PASS kandidat.

`BARVENTIS_MATRIKS_86_TC_KANDIDAT_QA_PO_01.csv` memuat 86 baris dengan requirement, hasil kandidat, bukti terbaru, dan pekerjaan tersisa. PASS berlaku pada lapisan uji yang tertulis. Baris BLOCKED belum mencapai skenario yang dapat dieksekusi secara bermakna, termasuk alur yang memerlukan tenant sekali pakai untuk restore, reset atau penghapusan cabang, snapshot pembanding, sesi role yang sah, serta fixture laporan dan impor. Bukti historis staging tetap dicatat pada kolom sendiri. Hasil fixture dan log keputusan tersedia dalam `BARVENTIS_BUKTI_UJI_QA_PO_01.json`.

## Gerbang WBS-09

Pasang kandidat ke staging, cocokkan Deployment ID/SHA dan katalog/migrasi SQL remote, lalu ulangi checklist Central dengan fixture baru. Lengkapi baris yang masih PARTIAL/BLOCKED, terutama isolasi akses, verifikasi WAC live, konkurensi dua koneksi PostgreSQL, operasi admin pada tenant disposable, dan sign-off release. ZIP final ditahan sampai bukti staging dan gerbang rilis terpenuhi.
