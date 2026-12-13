# Kandidat rilis Barventis — dispatch dan PO Central

Paket WBS-04/SHIP-01 dan WBS-03/PO-01 berdasarkan retest staging 11 Desember 2026. Baseline aplikasi `2a73de3`. Staging terakhir yang tercatat menahan permintaan E di antrean dan menyembunyikan PO CENTRAL `INV-20261211-003` dari akun Central.

## Perubahan dan batas

- Antrean Central menghitung ketersediaan dari master material pada gudang asal aktif. Kode item diprioritaskan. Padanan nama lama membutuhkan satuan sama dan tanpa konflik kode. Stok nol, padanan hilang atau ganda, dan ketidakjelasan gudang memiliki pesan tersendiri. Saldo yang ditampilkan Head Bar ditandai untuk diverifikasi oleh Central.
- Dispatch menyimpan satu kiriman untuk satu permintaan. UI menampilkan nomor kiriman yang dikembalikan server atau alasan kegagalan pada permintaan.
- Daftar, detail, statistik, dashboard dan ekspor PO Central menggunakan satu cakupan server dari sesi Central. PO RESTO dan tenant lain dikeluarkan dari hasil. Operasi Central bergantung pada satu gudang aktif yang ditugaskan. Tenant dengan beberapa gudang Central memerlukan routing tujuan secara eksplisit.
- Pemeriksaan item PO Central mempertahankan ID tiap baris. Penerimaan memetakan bahan dan posting WAC ke gudang tujuan dan menyimpan cabang pencatat pada invoice. Penutupan Purchasing tidak menambah stok.

## Deploy staging

- [ ] Pastikan project ref dan profil demo terhubung ke Supabase staging Barventis. Verifikasi migrasi v14/v15, satu gudang Central aktif, dan master fixture sebelum deploy.
- [ ] Terapkan `supabase/migrations/20261213000000_central_flow_readiness.sql`, lalu deploy aplikasi dari commit yang sama. Migrasi mempertahankan signature dispatch, list request dan penerimaan v15 untuk kompatibilitas aplikasi lama.
- [ ] Rekonsiliasi fixture E terhadap stok gudang aktif dan cek IBT/OUT yang sudah tercatat sebelum konfirmasi. Gunakan satu fixture stok kosong dan satu fixture baru dengan saldo cukup.
- [ ] Jalankan Head Bar → Central → Bar BSD, lalu fixture terpisah untuk penerima Head Bar dan dua tab. Simpan nama pengesah, bukti foto, referensi/ledger, dan saldo sebelum/sesudah. Verifikasi bukti pengirim sesuai SOP SHIP-01.
- [ ] Verifikasi PO 003 terlihat di Central. Cek 002 tidak ikut tampil. Jalankan PO QA baru hingga diterima di Central dan ditutup Purchasing, termasuk bukti WAC, saldo dan jumlah posting. Verifikasi daftar, statistik dan ekspor sesuai cakupan.
- [ ] Catat commit deployment dan hasil Requirement vs Actual sebelum sign-off WBS-09.

Jika deployment perlu dipulihkan, kembalikan aplikasi ke build sebelumnya yang kompatibel. Simpan referensi dan saldo transaksi yang telah diposting sebelum koreksi. Rilis perubahan database kompensasi melalui migrasi maju jika diperlukan.

## Verifikasi pada fixture lokal

`npm run build` membangun aplikasi. Suite unit tersedia lewat `npm test -- src`. Runner DB memakai PGlite dan dapat dijalankan dengan `BARVENTIS_PGLITE_MODULE` menunjuk paket `@electric-sql/pglite` yang terpasang.

- `node src/services/__tests__/db/internal-roles-v15.retest.mjs` memuat v15 dan migrasi kandidat serta menguji stok kurang, retry dispatch, PO lintas cabang satu tenant, isolasi tenant/role, penerimaan ke gudang, rollback bila padanan salah satu item hilang dan penutupan PO.
- `node src/services/__tests__/db/tc-inv-029.retest.mjs` menjaga bukti rollback closing dan draft pada fixture inventory.
