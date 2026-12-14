# Barventis · Retest staging ecc95dd

14 Desember 2026 WIB. GitHub mencatat deployment Vercel untuk ecc95ddd72259cacc3103fbdfad376043a5b6efe berhasil. Endpoint health dan analisis diuji langsung melalui alias staging. UI Owner memperlihatkan aset frontend index-D0tkX59s.js.

| Pemeriksaan | Requirement | Actual staging | Hasil |
| --- | --- | --- | --- |
| Health | GET mengembalikan HTTP 200 dan JSON status ok. | Respons JSON berisi status ok. | PASS |
| TC-AI-060 | Payload analisis yang tidak valid ditolak. | POST kosong mengembalikan 400 dan pesan validasi dalam JSON. | PASS |
| Analisis resep valid | Request valid menghasilkan analisis dengan estimasi yang benar. | POST fixture 2 porsi, biaya Rp4.000 mengembalikan HTTP 200 dan estimasi Rp2.000 per porsi. | PASS |
| TC-BACKUP-081 / simpan dan unduh | Owner membuat arsip, melihat entri baru, dan dapat membacanya kembali. | Arsip JSON pukul 13.23 WIB muncul pada riwayat Owner dan berhasil diunduh ulang. JSON valid, 12.685.597 byte, 13 tabel dan 13.899 baris. | PASS simpan dan unduh |
| TC-BACKUP-081 / cakupan data | Arsip Owner mencakup data operasional cabang tenant yang diizinkan. | Ekspor SQL pembanding memiliki 150 material dan 300 biaya lokasi. Arsip aplikasi hanya berisi 147 dan 294. Selisih adalah seluruh 3 material dan 6 biaya lokasi Gudang Central QA. Ketujuh puluh resep, 292 bahan resep dan 142 konversi cocok jumlahnya. | FAIL kelengkapan |
| Olah Bahan Head Bar | Head Bar BSD membuka modul dari menu pada build staging. | Sesi aktif adalah Owner dan shortcut demo tidak muncul. | BLOCKED staging |
| Pemulihan | Pulihkan backup database serta Storage pada target uji terpisah. | Arsip operasional dapat dibaca. Restore penuh belum dijalankan. | BLOCKED |

SHA-256 unduhan yang dibandingkan adalah 0ffa3068d96c1dc03f29e67ce26db3917cf74c2808c3a879c7f815b05d44433d. Tidak ada payload pelanggan di laporan ini.

## Patch cakupan arsip Owner · 2ea2f1e

Penyebab selisih cakupan adalah filter cabang aktif yang disisipkan oleh pembungkus Supabase pada pembacaan tabel operasional. Patch memakai jalur baca lintas cabang yang sudah tersedia untuk Owner, tetap menambahkan tenant_id di setiap halaman, dan mempertahankan kebijakan RLS Supabase. Akun Head Bar ditolak sebelum pembacaan arsip lintas cabang. Perubahan hanya menyentuh aplikasi. Build lokal lulus. Vitest 361/361, termasuk fixture BSD dan Central dalam satu tenant serta pemisahan tenant pembanding. ESLint melaporkan 0 error dan 261 warning.

Salin overlay ZIP di atas baseline ecc95dd dan deploy ke staging. Setelah deploy, buat arsip baru sebagai Owner saat cabang aktif BSD. Bandingkan ulang ID material dan ID biaya lokasi Gudang Central QA dengan ekspor SQL privat. Untuk smoke Head Bar, gunakan sesi QA atau shortcut demo yang diaktifkan pada lingkungan staging dengan akun terisolasi.

Fallback provider dan batas per instance sudah diuji secara lokal pada hotfix API sebelumnya. Respons analisis yang valid di staging saja belum membuktikan kegagalan provider atau 429 lintas instance. Go-live menunggu cakupan arsip, uji pemulihan, dan gerbang operasional yang masih terbuka.
