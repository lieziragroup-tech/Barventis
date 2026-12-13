# Hasil verifikasi kandidat Barventis

13 Desember 2026 WIB. Kandidat `11ca8b9` dari baseline `2a73de3`.

| Pemeriksaan | Hasil |
|---|---|
| Build aplikasi | PASS. |
| SHIP-01 pada DB fixture | PASS untuk pengiriman, stok kurang tanpa mutasi, retry dengan satu IBT dan satu OUT per item. Bukti visual pengirim masih perlu dikonfirmasi sesuai SOP di staging. |
| PO-01 pada DB fixture | PASS untuk visibilitas Central dalam tenant yang sama, isolasi tenant/role, posting ke gudang Central, retry, penutupan, dan rollback ketika padanan item hilang. |
| Suite integrasi enam role | 16 PASS, 8 PARTIAL, 0 FAIL. PARTIAL mencakup tindakan yang butuh bukti staging atau uji simultan nyata. |
| TC-INV-029 | PASS pada DB fixture. Tes UI rollback/draft sempat timeout dalam suite gabungan dan lulus saat dijalankan sendiri. |
| Browser desktop dengan backend fixture | PASS untuk pengajuan Head Bar, penolakan akses pengajuan Bar, dispatch Central, pesan stok kurang, akses detail PO Central, serta penerimaan Bar dan validasi foto/pengesah. |
| Baseline staging | Fixture E masih menunggu 1 pck Avocado Base Denali (SKU-UMT-037). Stock Ledger Gudang Central QA menunjukkan 0 pck, dan antrean PO Central menunjukkan 0 PO. |

Status paket **kandidat untuk deploy staging**. Migrasi baru dan build ini belum terpasang pada staging. Sign-off membutuhkan retest REQ-01–RECV-06, PO-01, bukti kirim/terima sesuai SOP, dan rekonsiliasi ledger sesudah deployment.

Buka `docs/BARVENTIS_CENTRAL_FLOW_RELEASE.md` untuk urutan deploy. Untuk staging yang sudah menjalankan v14/v15, file perubahan pada paket ini ialah `supabase/migrations/20261213000000_central_flow_readiness.sql`.
