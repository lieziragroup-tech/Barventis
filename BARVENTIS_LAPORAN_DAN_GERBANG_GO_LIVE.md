# Barventis · Hasil QA dan gerbang go-live

Kandidat lokal 4caa1e890db7eff51a3e41a999c554df766d4a13.

14 Desember 2026 WIB · Baseline staging 415e16346c51f062cb9bf775143437795e06fb53.

**Keputusan rilis: belum siap untuk operasional pelanggan.** Perbaikan tercatat pada kandidat lokal. Staging belum bisa membuat arsip baru saat diuji. Cadangan data asli dan pemulihan lengkap belum terverifikasi.

| Area | Requirement | Actual yang diamati | Status |
| --- | --- | --- | --- |
| Olah Bahan | Head Bar bisa membuka menu cabangnya. | Staging BSD diarahkan ke halaman Akses Dibatasi. Kandidat memakai guard yang sama dengan jalur Excel. Head Bar membuka form dari menu pada fixture desktop dan mobile. | FAIL staging lama, PASS lokal |
| Sidebar mobile | Menu tetap terbuka saat dibuka pengguna. | Panduan onboarding menutup drawer di luar mode tur. Kandidat membatasi kontrol drawer ke langkah tur aktif. Playwright Pixel 7 membuka drawer dan mengklik Olah Bahan. | PASS lokal |
| TC-AI-060–063 | API valid, fallback berfungsi, dan request berlebih dibatasi. | Endpoint health staging mengembalikan HTML. Kandidat memasang handler Vercel dan berbagi implementasi Express. Fixture memberi 400 untuk input tidak valid, 200 JSON untuk fallback, dan 429 sesuai batas per instance. | FAIL routing staging lama, PASS HTTP lokal |
| TC-REPORT-078 | Hanya log cabang dan periode yang dipilih muncul. | MAT-5793 muncul dua baris di BSD Desember, nol di BSD November, dan nol di Kasuna Desember. Dua tarikan sebelumnya tetap dua baris dan ledger tetap sama. | PASS staging |
| Cost Control | Perbandingan memakai nilai EOD dan stok yang tercatat. | Kandidat mempertahankan EOD nol saat nilai stokan positif. Hapus penyesuaian gagal mempertahankan baris dan memberi pesan error. Label Excel Lengkap mengakomodasi jumlah sheet yang berubah mengikuti data. | PASS regresi lokal |
| TC-BACKUP-081 | Owner dapat membuat arsip dan pemulihan bisa diverifikasi. | Staging menolak backup dengan Bucket not found. Kandidat menambah bucket privat, arsip JSON dengan pembacaan berhalaman, dan unduhan memakai ID arsip. Uji membuat backup staging dan pemulihan pembanding masih terbuka. | FAIL staging lama, PASS akses arsip lokal, restore BLOCKED |
| TC-ADMIN-084 | Penghapusan hanya memengaruhi cabang sasaran dan seluruh perubahan batal bila gagal. | Kandidat menolak role dan tenant yang tidak berhak. Simulasi gagal mengembalikan snapshot awal. Operasi sah memindahkan staf ke cabang aktif yang sesuai dan mencatat satu audit. | PASS PostgreSQL lokal, retest staging terbuka |
| TC-ADMIN-086 | Hanya Superadmin menyetujui reset dan retry menjaga data yang dibuat sesudah reset. | Owner ditolak. Approve menghapus data POS tenant fixture, tenant pembanding tetap utuh, dan retry mempertahankan data baru dan audit tunggal. | PASS PostgreSQL lokal, retest staging terbuka |

## Hasil pengujian

- Build produksi lokal berhasil. ESLint mencatat 0 error. Vite masih memberi peringatan ukuran bundle PDF.
- Vitest 356/356 pada 26 file. Playwright 6/6 pada Desktop Chrome dan Pixel 7 dengan transport Supabase sintetis. Kedua runner kini terpisah.
- Runner PostgreSQL lokal mencatat 21 PASS dan 8 PARTIAL, termasuk hapus cabang, reset, dan akses penyimpanan. TC-INV-029 lulus pada runner terpisah dengan snapshot closing gagal yang identik.
- Burst API lokal satu instance, 160 GET health dengan concurrency 16 sesudah dua request analisis. Hasil 98 respons 200 dan 62 respons 429. P95 untuk respons 200 sebesar 216,98 ms. Distribusi lintas instance Vercel belum diukur.
- Closing PostgreSQL lokal diuji lima kali pada 10, 50, 200, dan 500 material. Saldo, ledger dan retry cocok dengan fixture. Median closing berturut-turut 21 ms, 122 ms, 985 ms, dan 6,29 detik. Pengukuran staging masih diperlukan.
- McCabe classic menemukan 102 fungsi/callback di atas 20 pada source. Jalur dengan skor tinggi mencakup AppLayout, pencatatan Olah Bahan, Cost Control, dan Daily Inventory.

## Gerbang yang masih terbuka

- Cadangkan COGS, material, serta data asli lain. Terapkan kandidat dan migration maju ke staging setelah arsip terverifikasi. Gunakan fixture disposable untuk pengujian restore, penghapusan cabang, dan reset.
- Tutup P0 pada kandidat yang sama, termasuk pemulihan, cakupan assignment, impor ESB yang beririsan serta jalur operasional yang masih PARTIAL. Matriks memisahkan bukti historis dari bukti kandidat dan staging.
- Tetapkan target produksi yang terpisah. Uji pemulihan database dan Storage, rollback aplikasi dan smoke setelah deploy. Catat monitoring serta persetujuan QA, pemilik proses, dan maintainer.
