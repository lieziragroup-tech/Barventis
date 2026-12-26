# Rencana Uji dan Rilis: Upgrade POS v2

Rujukan: PRD (`01_...`), blueprint (`02_...`), task (`05_...`). Kasus `CX-POS-01..24` dan mutasi `MUT-P1..P11`. Penanda bukti: `OBSERVED`, `ASSUMPTION`, `UNKNOWN`, `NOT RUN`. Seluruh hasil uji di dokumen ini berstatus **NOT RUN**: ini rencana, belum ada kode yang diuji.

## 1. Prinsip

1. Setiap persyaratan PRD punya minimal satu kasus uji yang bisa gagal. Kasus yang tidak bisa gagal tidak dihitung.
2. Uji tulis hanya pada tenant fixture sekali pakai berlabel `QA-POS`. Tenant demo dan enam akun demo tidak disentuh; kata sandi akun demo tidak ditulis ke berkas, dibaca dari variabel lingkungan saat runtime.
3. Produksi dan Preview berbagi database `nooqzgaagmiaykxjqoaj` (OBSERVED). Karena itu: migrasi hanya dengan persetujuan user, uji tulis hanya di fixture, dan uji terhadap produksi memakai pemblokir tulis (rute RPC tulis diblokir pada tingkat browser; hanya RPC baca dalam daftar putih yang lolos).
4. Hasil uji ditulis apa adanya. Tes yang dilewati atau tidak dijalankan ditulis `NOT RUN` dengan alasan.
5. `npm test` tidak memuat e2e (OBSERVED). Perubahan alur kasir harus lolos keduanya.

## 2. Lapisan uji

| Lapisan | Alat | Cakupan | Perintah |
|---|---|---|---|
| L0 Statis | ESLint, Vite build | Sintaks, impor, bundel | `npm run lint`, `npm run build` |
| L1 Unit dan komponen | Vitest + Testing Library | Layanan klien, antrean offline, faktor resep, komponen terminal | `npm test` atau `npx vitest run <berkas>` |
| L2 SQL | PostgreSQL lokal sekali pakai | RPC, trigger, idempotensi paralel, deadlock, role | `PGHOST=<host> PGPORT=5432 PGUSER=postgres bash supabase/tests/pos-v2/run.sh` |
| L3 e2e | Playwright (Desktop Chrome + Pixel 7) | Alur kasir, offline, guard role, tanpa menyentuh DB sungguhan (rute disimulasikan) | `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome npx playwright test --trace off` |
| L4 Browser terhadap Preview/produksi | Playwright skrip, tulis diblokir | Sweep halaman per role: nol galat Supabase >= 400, nol pageerror, nol teks cacat | skrip sweep (pola putaran sebelumnya) |
| L5 Putaran Codex | Panduan Codex + `CX-POS-*` | Evaluasi independen | panduan di `docs/release/` |

Catatan ketersediaan: `psql` ada di lingkungan sesi (OBSERVED); server PostgreSQL lokal `UNKNOWN` (T0 butir 8). Bila tidak tersedia, L2 ditandai `NOT RUN` dan rilis tidak boleh melewati gerbang G2 sebelum dijalankan di mesin yang punya server.

## 3. Kasus uji `CX-POS-*`

Oracle adalah sesuatu yang bisa diperiksa, bukan "terlihat benar".

| ID | Lapisan | Persyaratan | Langkah ringkas | Oracle |
|---|---|---|---|---|
| CX-POS-01 | L2 | FR-A1 | Panggil `checkout_pos_v2` dengan item valid sambil mengirim harga dan total palsu di payload tambahan | Order tersimpan dengan harga server; parameter palsu tidak diterima |
| CX-POS-02 | L2 | FR-A2 | Lima sesi paralel dengan `client_order_id` sama | Tepat 1 `pos_orders`, 1 `POS_SALE`, 1 set `POS_DEDUCTION`; stok turun sekali; 4 respons `duplicate: true` |
| CX-POS-03 | L2 | FR-A3 | 100 order paralel di dua cabang, satu hari | 0 galat unik; nomor berurutan tanpa celah per cabang-hari |
| CX-POS-04 | L2 | FR-A4 | Ubah harga dan resep setelah order | `menu_name`, `unit_price`, `unit_hpp` order lama tidak berubah |
| CX-POS-05 | L2 | FR-A5 | `pos_daily_limit = 2`; order online ke-3; lalu replay ke-3 | Online: `POS_LIMIT`; replay: diterima dengan `over_limit = true`; limit 0: tanpa batas |
| CX-POS-06 | L2 | FR-A6 | Panggil sebagai Purchasing, Central, Bar cabang lain, anon; `native_pos_since` NULL | `FORBIDDEN`, `NOT_ENABLED`, atau ditolak hak akses; tidak ada baris tersimpan |
| CX-POS-07 | L2 | FR-A7, A8 | Void order dua kali | Stok kembali tepat sekali; kedua kalinya `INVALID`; `POS_SALE` dan `POS_DEDUCTION` `is_reversed`; `source_module = 'pos_native'` pada ledger |
| CX-POS-08 | L1, L3 | FR-B1, B2 | Putus jaringan, jual 5 order, sambung | 5 order tersinkron, 0 duplikat, urutan terjaga; `SyncStatus` berubah menunggu lalu tersinkron |
| CX-POS-09 | L1 | FR-B3 | Muat ulang di tengah antrean; ganti akun | Antrean bertahan; akun lain tidak mengirim item akun pertama; tidak ada token di penyimpanan |
| CX-POS-10 | L3 | FR-B4 | Buka terminal sekali online, lalu mode pesawat dan muat ulang | Katalog tampil dari cache dengan tanda umur cache |
| CX-POS-11 | L1 | FR-B5 | Periksa ukuran berkas terminal dan tabel konversi | Tidak ada berkas > 300 baris `[ASUMSI]`; modal cek stok memakai faktor atau `quantityUnits` |
| CX-POS-12 | L1, L2 | FR-B6, A5 | Order 00:30 WIB dan 23:30 WIB | `sales_date` WIB benar; "hari ini" pada riwayat dan ekspor benar |
| CX-POS-13 | L2, L1 | FR-C1..C3 | Buka shift kedua; tutup shift dengan void di dalamnya | Buka kedua ditolak; `expected` tanpa order void; `variance = counted - expected` |
| CX-POS-14 | L1, L2 | FR-D1 | Ubah `unit_conversions`, `materials.unit`, `qty_in_use` | Faktor terkait kosong; menu menjadi "belum siap jual" |
| CX-POS-15 | L2, L3 | FR-D2 | Coba jual menu tanpa bahan atau tanpa faktor | `MENU_NOT_READY` menyebut nama menu; kartu menu tidak bisa dimasukkan keranjang |
| CX-POS-16 | L1 | FR-D3..D5 | Dua upload ESB berurutan; pemetaan massal; hitung ulang faktor | Keputusan terbawa; `p_decisions` kompatibel; laporan cakupan sesuai data fixture |
| CX-POS-17 | L2 | FR-E1 | Impor ESB `salesDate >= native_pos_since`; checkout sebelum tanggal itu | Keduanya ditolak dengan pesan yang menyebut cabang dan tanggal |
| CX-POS-18 | L2 | FR-E2 | Query audit "cabang-hari dengan dua sumber" setelah seluruh rangkaian | 0 baris |
| CX-POS-19 | L1, L3 | FR-E3, E4 | Dashboard Owner pada data ESB Agustus sampai Oktober; rincian metode bayar dan sumber | Default periode berdata; jumlah rincian = omzet total |
| CX-POS-20 | L1 | FR-E5, E6 | Ubah resep setelah penjualan; periksa tiga selisih workbook | Margin periode lalu tidak bergeser; tiga angka tetap ditandai "butuh keputusan owner" |
| CX-POS-21 | L1, L2 | FR-A9 | Bar dan Head Bar memanggil `set_pos_settings_v1`; Owner memanggilnya; lalu ubah tarif dan baca order lama | Bar dan Head Bar ditolak, Owner berhasil dan tercatat di `audit_logs`; order lama tidak berubah |
| CX-POS-22 | L1, L3 | FR-B8 | Login sebagai Bar, Head Bar, Owner, Purchasing, Central pada cabang aktif dan belum aktif | Item menu "Kasir" hanya untuk tiga role pada cabang aktif; URL langsung pada cabang belum aktif menampilkan `NOT_ENABLED` |
| CX-POS-23 | L2 | FR-H1 | Owner, Head Bar, Superadmin, `service_role` mengubah `plan_type`, `pos_daily_limit`, `recipe_limit`, `status` dan kolom lain | Owner ditolak 42501 pada kolom terlindung dan berhasil pada kolom lain; Head Bar nyata ditahan RLS sebelum trigger (0 baris); Superadmin dan `service_role` berhasil |
| CX-POS-24 | - | FR-H3 | Ditunda (pencabutan baca `whatsapp_token` merusak `select('*')`); kasus ditulis setelah desain pengganti dipilih | - |

Tambahan lintas fase: guard role e2e (Purchasing dan Central ke `/unauthorized`), sweep L4 enam role tanpa galat setelah deploy Preview.

## 4. Mutation check (bukti bahwa tes menggigit)

Setiap mutasi dibuat sementara, tes yang ditarget dijalankan dan **harus gagal**, lalu mutasi dikembalikan. Hasilnya dicatat per mutasi di berkas hasil uji.

| ID | Mutasi | Tes yang harus gagal |
|---|---|---|
| MUT-P1 | `checkout_pos_v2` memakai harga dari payload | CX-POS-01 |
| MUT-P2 | Hapus kunci advisory idempotensi | CX-POS-02 |
| MUT-P3 | Hapus `ORDER BY id` pada kunci bahan | Tes deadlock T3 |
| MUT-P4 | Nonaktifkan trigger invalidasi `unit_conversions` | CX-POS-14 |
| MUT-P5 | Hapus pemeriksaan `native_pos_since` di guard ESB | CX-POS-17 |
| MUT-P6 | Antrean mengirim tanpa `client_order_id` yang sama | CX-POS-08, 09 |
| MUT-P7 | Void mengembalikan stok tanpa memeriksa `status` | CX-POS-07 |
| MUT-P8 | `getInternalPosTheory` tanpa filter `COMPLETED` | Tes T5 |
| MUT-P9 | Hitung hari dengan UTC pada riwayat | CX-POS-12 |
| MUT-P10 | Hapus pengecualian `is_super_admin()` pada pelindung `tenants` | CX-POS-23 (jalur Superadmin) |
| MUT-P11 | Hapus trigger pelindung `tenants` | CX-POS-23 (jalur Owner) |

## 5. Gerbang rilis (GO/NO-GO)

Rilis ke klien hanya bila semua gerbang berikut terpenuhi. Gerbang yang belum terpenuhi ditulis apa adanya.

| Gerbang | Syarat |
|---|---|
| G0 | Seluruh `UNKNOWN` di T0 terjawab atau tetap tertulis dengan alasan; D1..D10 dijawab Owner |
| G1 | `npm test`, `npm run lint` (0 error), `npm run build` hijau; e2e hijau di dua viewport |
| G2 | Suite SQL `supabase/tests/pos-v2/` hijau di PostgreSQL lokal, termasuk uji paralel dan deadlock |
| G3 | Semua mutasi MUT-P1..P11 membuat tes yang ditarget gagal |
| G4 | Advisor Supabase tanpa temuan baru dibanding baseline (leaked-password protection dan peringatan `SECURITY DEFINER` anon yang sudah ada adalah baseline, OBSERVED pada rilis sebelumnya) |
| G5 | Sweep L4 enam role di Preview: nol galat Supabase >= 400, nol pageerror, nol teks cacat |
| G6 | Pilot pada tenant fixture selesai tanpa defect P0 atau P1: online, offline, void, shift, impor ESB bertabrakan ditolak |
| G7 | Putaran Codex menyelesaikan `CX-POS-01..24` tanpa FAIL; kasus BLOCKED terdaftar dengan alasan |
| G8 | Persetujuan eksplisit Owner untuk: menerapkan migrasi ke database hosted, menggabungkan ke `main`, dan mengaktifkan `native_pos_since` pada cabang klien pertama |

## 6. Urutan rilis dan rollback

Mengikuti blueprint bagian 10. Ringkas:
1. Fase 1 (database aditif): terapkan M1..M3 ke hosted atas persetujuan; tidak terlihat pengguna.
2. Fase 2 sampai 3 (klien): deploy ke Preview; `native_pos_since` NULL berarti kasir baru tidak aktif di cabang mana pun.
3. Fase 4: aturan sumber penjualan dan Owner/Cost Control.
4. Fase 5: aktifkan satu cabang pilot (tenant fixture dahulu); cabang lain tetap ESB.
5. Pencabutan `checkout_pos_atomic` lama: migrasi terpisah setelah pilot, dengan persetujuan eksplisit. Sampai saat itu risiko PX-01 pada jalur lama tetap ada dan dinyatakan di laporan rilis.

Rollback: kosongkan `native_pos_since` (hanya bila belum ada order native, atau semua sudah void atau diekspor), cabut hak eksekusi RPC baru, redeploy klien lama. Perubahan skema tidak di-undo karena aditif dan tidak merusak klien lama.

Catatan Preview: push branch non-`main` memicu Preview Vercel yang memakai database yang sama dengan produksi (OBSERVED dari konfigurasi sebelumnya). Preview boleh dipakai untuk uji hanya dengan tenant fixture.

## 7. Pemeriksaan keselamatan sebelum setiap commit

Jalankan dari akar repo; semua keluaran harus 0 baris.

```bash
# em-dash (U+2014) pada berkas dokumen yang berubah
git diff --name-only --cached | xargs -r grep -n $'\xe2\x80\x94' 2>/dev/null
# rahasia dan data pribadi
git diff --cached | grep -nE "$SCAN_PATTERNS|sb_publishable_|eyJhbGciOiJIUzI1NiIs" || true
# hanya berkas yang diharapkan
git diff --cached --stat
```

`SCAN_PATTERNS` adalah variabel lingkungan lokal pelaksana (bukan berkas repo) yang memuat awalan kata sandi akun demo dan bagian lokal serta domain email pribadi pemilik, dipisah `|`. Nilainya tidak boleh ditulis ke dokumen, kode, atau pesan commit.

Aturan tambahan: tidak ada kata sandi, token, kunci, signed URL, atau data pelanggan di dokumen, kode, tes, atau fixture; domain generik `@umatis.id` boleh, alamat lengkap akun demo tidak.

## 8. Status

Semua kasus: **NOT RUN**. Dokumen ini diperbarui setelah setiap fase dengan hasil sebenarnya, termasuk mutasi yang gagal membuat tes gagal (itu berarti tesnya lemah, dan harus diperbaiki sebelum lanjut).
