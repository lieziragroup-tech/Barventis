# Barventis — Retest menyeluruh dan koreksi tujuan PO

11 Desember 2026. Retest memakai kandidat lokal, Supabase berfixture, dan browser pada [Barventis staging](https://barventis-v2.vercel.app/). Bukti staging yang telah terdokumentasi untuk penerimaan A–D digunakan sebagai baseline, termasuk ledger dan uji dua tab. Query diagnostik Fieldwork yang ditempel sebelumnya tidak dipakai sebagai data atau langkah uji Barventis.

## Requirement vs Actual

| Area | Requirement | Actual | Status |
|---|---|---|---|
| Tujuan PO Head Bar | Tujuan yang ditampilkan saat membuat dan meninjau PO sama dengan tujuan yang disimpan. PO Head Bar masuk ke Resto cabangnya. | Pada deployment staging yang diperiksa, Head Bar memilih Central pada form, tetapi PO sintetis INV-20261211-001 tersimpan sebagai RESTO dan berstatus Requested. Purchasing bisa melihat dan membuka PO tersebut. Central tidak melihat PO Resto itu. Kandidat lokal menampilkan tujuan tetap Resto untuk Head Bar. | FAIL di staging saat diuji, perbaikan menunggu deploy |
| Tujuan PO Purchasing | Purchasing membuat PO Central. Pengajuan mutasi barang cabang tetap dikerjakan Head Bar. | Kandidat menampilkan Central pada form dan review Purchasing. Kontrol pengajuan mutasi berbasis cakupan stok Central hanya aktif pada form Head Bar. | Perbaikan kandidat lokal |
| PO-01 | Alur Head Bar–Purchasing–Central dapat ditelusuri pada lingkup tujuan yang sah. | Head Bar berhasil membuat satu PO QA dan Purchasing membuka form proses untuk referensi yang sama. Dokumen RESTO itu tidak terlihat pada Central. Pesanan tidak diteruskan ke supplier dan transisi lebih lanjut tidak dijalankan. | PARTIAL |
| TC-INV-029 | Kegagalan closing mempertahankan draft dan membatalkan seluruh perubahan stok. | Fixture PostgreSQL menguji rollback header, detail, material, lot, dan ledger. Uji retry dan isolasi cabang juga lulus. | PASS lokal |
| RECV-03/04/05 | Kiriman dibatasi cabang, bukti wajib, dan penerimaan tidak memposting ganda. | Bukti staging terdahulu mencakup penolakan akses Kasuna atas kiriman BSD, penolakan form tanpa foto, dan satu entri ledger untuk dua konfirmasi pada fixture C. Regresi kandidat mencakup langkah pengulangan dan riwayat. | PASS pada cakupan yang tercatat |
| ROLE-02/03 | Form pengelolaan role, tindakan Superadmin, dan penerimaan laporan Owner. | Belum ada sesi Superadmin atau fixture laporan masuk Owner yang dapat menutup pengujian staging. | PARTIAL |
| SHIP-01 | Dispatch memiliki tujuan, jumlah, dan bukti yang dapat ditelusuri. | Tujuan, jumlah dan ledger sudah diverifikasi. Bukti dari sisi pengirim belum diuji. | PARTIAL |

Perbaikan PO mengikuti kontrak database yang sudah terpasang. Head Bar membuat PO RESTO, sedangkan Purchasing membuat PO CENTRAL. Review memperlihatkan tujuan yang sama. Kandidat tidak menambah migrasi SQL dan tidak mengubah PO QA yang telah tersimpan di staging.

## Cakupan rilis

Audit ini menjalankan kembali suite yang tersedia dan satu fixture PO baru di staging. Checklist WBS induk mencakup 86 skenario. Kelulusan runner lokal dan pengujian ulang terarah belum menggantikan verifikasi staging untuk seluruh 86 skenario.

## Hasil runner lokal

| Suite | Hasil |
|---|---|
| Build produksi | PASS. |
| Vitest | 344 PASS pada 22 file. |
| Chromium dengan backend fixture | 88 PASS. Sebanyak 62 pemeriksaan akses route dan 26 pemeriksaan fungsional. Pemeriksaan fungsional mencakup pengujian tujuan serta payload PO Head Bar dan Purchasing pada desktop/mobile. |
| PostgreSQL matriks enam role | 14 PASS dan 8 PARTIAL dari 22 pada fixture DB lokal. |
| TC-INV-029 | PASS. Rollback, isolasi cabang, dan retry. |
| Uji beban inventory lokal | Lima ulangan per ukuran 10, 50, 200, dan 500 bahan. Pengujian memverifikasi stok, ledger, dan retry. Median closing pada 500 bahan 5,80 detik, maksimum 7,30 detik. Ini bukan pengukuran latensi production. |
| Lint file yang diubah | 0 error dan 36 warning. |
| E2E legacy v4 | 6 gagal pada langkah mencari tombol login lama `Head Barista.*Irpan`. Ketiganya berhenti pada login di kedua viewport. Langkah bisnis berikutnya pada suite legacy belum berjalan. |

Retest staging terakhir juga membuka ulang riwayat penerimaan A, B, C, dan D. Keempatnya tampil **Diterima**, dengan Irpan sebagai pengesah B dan Ayat sebagai pengesah A, C, dan D. PO QA `INV-20261211-001` tetap tersedia dalam status `Requested` untuk penelusuran. Kandidat dengan perbaikan form belum dipasang di staging.
