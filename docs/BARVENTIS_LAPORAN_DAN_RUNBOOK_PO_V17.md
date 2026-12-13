# Barventis PO v17 · Laporan QA dan runbook staging

13 Desember 2026 WIB. Ayling membuka blueprint, menetapkan gerbang, lalu melakukan review independen pada perubahan. Kandidat kode `b93b7cc` dari baseline staging yang digunakan `11ca8b9`.

| Blocker staging | Perubahan kandidat | Dampak yang diharapkan di staging |
|---|---|---|
| QA PO 001 mengumumkan checklist tersimpan tetapi Accept menolak bukti kosong | Foto fisik wajib sebelum checklist tersimpan. Foto fisik dan nota yang dipilih berada di bucket privat `po-receipts`. Authorization memakai sesi, tenant, PO, role dan tujuan. Error upload tetap terlihat di modal. UI memakai signed URL untuk membuka bukti, sementara database menyimpan referensi permanen. | Central dapat unggah, reload, membuka bukti dan Accept. Foto gagal mencegah simpan. Satu posting masuk dan nama pengesah tercatat. |
| QA PO 002 Rejected kembali terlihat In Order setelah ditutup | Workflow `CLOSED_REJECTED` dipertahankan walaupun status dasar historis `SENT`. Badge, filter, ekspor dan indikator pending memakai status workflow yang sesuai. Aksi finalisasi ulang tersingkir. | Purchasing menutup Reject. Daftar, detail, reload dan ekspor mempertahankan terminal; tidak ada aktivitas stok. |
| Pengajuan RESTO ditolak constraint nomor unik | RPC `create_purchase_order_v17` membuat nomor dari tanggal WIB dan counter tenant di server. Alokasi mengunci baris counter, mempertimbangkan serial lama terbesar, dan menyimpan header serta rincian dalam transaksi yang sama. Tombol simpan dikunci saat proses berlangsung. | Head Bar dan Purchasing dapat membuat PO untuk cabangnya pada hari yang sama dengan serial berbeda. Kegagalan rincian membatalkan header dan alokasi. |

Foto yang sudah tersimpan pada PO lama tetap ditampilkan. Bukti baru memakai format JPEG, PNG atau WebP dengan batas 6 MB per file. Surat jalan lama yang hanya tersimpan sebagai metadata tetap ditampilkan. Nomor historis tetap berlaku.

## Requirement vs Actual pada kandidat

| TS / TC | Bukti lokal | Status staging pascakandidat |
|---|---|---|
| TS-03 / PO-01 visibilitas | UI fixture masih melihat satu PO CENTRAL lintas cabang dalam tenant. PO 003 dapat dibaca pada deployment sebelumnya. | Retest |
| TS-03 / TC-PO-066 bukti | Browser fixture menguji unggah valid, baca foto ulang, gagal unggah dan modal tetap terbuka. Fixture database menguji object hilang, path pengguna salah, beda PO, terbalik jenis bukti dan akses lintas tenant. | Retest Storage dan sesi Central |
| TS-03 / TC-PO-067 Accept dan posting | Fixture DB menerima dengan bukti yang tercatat. Retry mempertahankan pengesah dan satu pembelian; saldo Central naik satu kali. | Retest stok, WAC, ledger dan pengesahan |
| TS-03 / TC-PO-036/037 penutupan Reject | DB mempertahankan `SENT + CLOSED_REJECTED` dan timestamp pada retry; PO ditolak menghasilkan nol pembelian. Browser memeriksa badge, detail, pending, filter dan XLSX. | Retest dengan PO QA baru |
| TS-03 / RESTO dan penomoran | Fixture menguji dua cabang, dua role, dua tenant, serial lama 999 → 1000, dan rollback yang sengaja dipicu saat INSERT item. | Retest dua sesi browser dan PostgreSQL independen |
| WBS-04 / SHIP dan RECV | Suite fixture tetap memeriksa pengiriman dan penerimaan baseline. Bukti staging sebelumnya untuk dua tab tetap tercatat. | Smoke setelah deployment |

## Deploy dan retest

1. Cocokkan Supabase project ref dan deployment staging Barventis. Pastikan migrasi terakhir `20261213000000_central_flow_readiness.sql` sudah ada.
2. Jalankan `supabase/migrations/20261213000001_po_staging_blockers_v17.sql` pada staging. Deploy source dari ZIP yang sama dan muat ulang tab aplikasi sebelum retest agar browser memakai RPC baru.
3. Sebagai Central, gunakan QA PO On Checked yang belum diterima atau buat fixture baru. Coba simpan tanpa foto fisik dan pastikan checklist tetap terbuka. Unggah foto sintetis, simpan, reload, buka bukti, Accept satu kali, lalu uji ulang halaman/aksi dan tutup sebagai Purchasing. Verifikasi WAC serta satu IN di gudang tujuan.
4. Gunakan PO QA lain untuk Reject dan Selesaikan PO. Setelah reload, periksa label Selesai (Rejected), filter penolakan, XLSX/PDF dan indikator pending. Verifikasi ledger nol untuk ID PO tersebut.
5. Buat PO RESTO dari Head Bar dan PO CENTRAL dari Purchasing pada hari yang sama, idealnya pada dua sesi yang dikonfirmasi berdekatan. Periksa nomor unik dalam tenant dan rincian item.
6. Jalankan smoke kiriman BSD dan penerimaan serta rekonsiliasi ledger. Checklist WBS-09 tetap terbuka sampai bukti web pascakeadaan ini lengkap.

Rollback aplikasi memakai build sebelumnya yang kompatibel. Saat investigasi, pertahankan DB v17 dan catat referensi yang sudah ditulis. Hindari menjalankan ulang seed migrasi demo yang lain untuk menyiapkan staging.

## Reproduksi

- Unit/regresi `npm test -- src --maxWorkers=2 --testTimeout=60000`.
- Integrasi `node src/services/__tests__/db/internal-roles-v15.retest.mjs`. Runner membaca `BARVENTIS_PGLITE_MODULE` bila paket PGlite tersedia di luar repository.
- Build `npm run build` atau build Vite dan esbuild dengan direktori output terisolasi.
- McCabe ESLint `complexity` varian classic. Ambang pembanding 20, sejalan dengan default ESLint. Audit ini mengukur JS/JSX dan tidak mengukur SQL.

## Hasil eksekusi

- **Vitest:** 348/348 PASS pada 23 file. Tes terfokus pada kode kandidat akhir 4/4 PASS.
- **Browser Chromium dengan backend fixture:** 12/12 pemeriksaan PO terdampak PASS, masing-masing enam pada desktop dan mobile. Cakupan meliputi sukses/gagal unggah, buka ulang foto, Accept, visibilitas Central, tutup Reject beserta filter/KPI/Excel, dan pembuatan RESTO/CENTRAL. Percobaan awal memakai locator KPI yang keliru dan timeout. Ulang dengan selector yang benar lulus pada kedua viewport.
- **PostgreSQL fixture:** 18 PASS, 8 PARTIAL, 0 FAIL. PARTIAL mencakup bukti pengirim, observasi dua transaksi simultan dan pemeriksaan role/live yang tidak tersedia pada fixture. Integrasi Supabase Storage HTTP pada staging masih menjadi gerbang rilis.
- **Build kandidat Vite dan esbuild:** PASS. Ada peringatan ukuran chunk yang juga muncul pada baseline.
- **Lint pada file JS/JSX yang diubah:** 0 error dan 64 peringatan di luar diagnostik audit complexity.
- **McCabe:** 5.040 fungsi/callback di 143 file. Fungsi di atas ambang 20 turun dari 105 menjadi 102. `getInvoicesPaged` 21 → 17. `updatePoWorkflowAndSupplier` 21 → 16. Helper Central bernilai 10 dan `createInvoice` bernilai 12. Komponen `Invoicing` 97 → 98 dan masih merupakan hutang kompleksitas. Angka global memakai baseline untuk file yang identik dan pengukuran kandidat untuk seluruh file JS/JSX yang berubah.
