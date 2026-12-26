# Paket Perencanaan: Upgrade POS v2 (branch `feat/pos-sales-upgrade`)

Tanggal: 26 Des 2026. Status: **perencanaan saja**. Tidak ada kode aplikasi, migrasi, atau tulis database yang dijalankan untuk paket ini.

## Apa isi paket ini

Permintaan Owner produk: menyiapkan PRD, blueprint, dan dokumen pendukung untuk upgrade yang berfokus pada sistem POS plus beberapa upgrade lain, di branch baru, dikerjakan oleh tim studio.

| Berkas | Isi | Peran |
|---|---|---|
| `01_PRD_UPGRADE_POS_V2_20261226.md` | Latar, tujuan, bukan-tujuan, 16 masalah terbukti (PX-01..16), persyaratan fungsional per paket kerja, MVP cut, keputusan terbuka D1..D10, risiko, keterlacakan | Ayling, Akari |
| `02_BLUEPRINT_ARSITEKTUR_POS_V2.md` | Peta berkas, model data aditif, kontrak RPC, faktor stok resep, protokol offline, aturan satu sumber penjualan, migrasi dan rollback, keamanan, performa | Ayling, barventis-architect |
| `03_ADR_POS_V2.md` | ADR-001..007: checkout server-authoritative, idempotensi, antrean offline, satu sumber per cabang-hari, snapshot, penolakan fitur, faktor stok | Ayling |
| `04_SPEC_UX_KASIR_POS_V2.md` | Tugas utama kasir, Design Dials, token tiga lapis, layout, state komponen, aksesibilitas, teks UI, hipotesis uji | Nia, Antislop |
| `05_PECAHAN_TASK_CODING_POS_V2.md` | Kontrak task T0..T13 (branch, tujuan, berkas, acceptance criteria, perintah verifikasi), urutan, aturan eksekusi | Ayling |
| `06_RENCANA_UJI_DAN_RILIS_POS_V2.md` | Lapisan uji, kasus `CX-POS-01..24`, mutation check, gerbang GO/NO-GO, urutan rilis dan rollback, pemeriksaan keselamatan | Ayling, Izumi |

Urutan baca: PRD (bagian 1, 5, 9, 10) lalu ADR lalu blueprint. UX dan task dibaca saat pekerjaan dimulai.

## Basis dan konteks

- Basis kode: `origin/main` pada `722d04a`. Commit ini satu langkah di atas `1d04163` dan hanya mengubah `src/components/dashboard/HeadBarDashboard.jsx` (hitungan "PO aktif" memakai `isPoAwaitingWork` dan `isPoRejected`) serta `e2e/barventis-v4.spec.ts` (kasus `CX-REG-15`). Tidak menyentuh area POS (OBSERVED lewat `git diff`).
- Baseline uji pada basis ini: `npm test` = 50 file, 609 tes lulus (dijalankan 26 Des 2026). Lint, build, dan e2e tidak dijalankan untuk paket ini karena tidak ada kode yang berubah (`NOT RUN`).
- Kondisi data live saat tinjauan: `pos_orders` 0 baris, `pos_order_items` 0 baris, 397 transaksi `POS_SALE` seluruhnya dari impor ESB.

## Keputusan yang sudah diambil Owner produk

1. Kasir bawaan menjadi POS utama; ESB tetap jalur impor.
2. Ikut: pemetaan menu dan resep; Cost Control dan dashboard Owner; offline dan performa lapangan.
3. Ditunda: backup, restore, audit admin (T-1..T-6).
4. Branch `feat/pos-sales-upgrade`; tanpa PR; `main` tidak disentuh.

## Temuan terpenting dari tinjauan kode (rinci di PRD bagian 5)

- **PX-01** RPC checkout lama memercayai harga, total, pemotongan, dan baris ledger dari klien; tanpa cek role.
- **PX-02** Tidak ada idempotensi; nomor order dari klien (angka acak) sehingga retry bisa menggandakan penjualan dan pemotongan stok.
- **PX-03** Nama pelanggan diperbarui ke kolom yang tidak ada di tabel dan galatnya tidak dicek, sehingga hilang diam-diam.
- **PX-04** Batas 50 transaksi per hari ditulis mati di klien dengan batas UTC; kolom `tenants.pos_daily_limit` yang ada diabaikan.
- **PX-10** Omzet dan teori pemakaian bisa berasal dari sumber berbeda pada cabang-hari yang sama; basis net/gross ESB belum diketahui.
- **PX-11** Konversi satuan resep hanya ada di JS, sehingga checkout server-authoritative butuh faktor stok tersimpan (ADR-007).
- **PX-13** `deduct_stock_atomic` dapat dipanggil langsung oleh user login mana pun di cabangnya (batas cabang ada, batas role dan ledger tidak ada); qty negatif dipakai pemanggil sah sehingga tidak bisa langsung ditutup. Eksploitasi tidak diuji.
- **PX-14** Terminal kasir tidak punya menu atau tautan; satu-satunya referensi adalah definisi rute. Ini penyebab `pos_orders` 0 baris.
- **PX-15** Tombol Setup pajak terminal gagal untuk Bar **dan** Head Bar nyata (role `Bar` + `sub_role HEAD_BAR`) karena kebijakan RLS `tenants` hanya mengenal role; hanya Owner yang berhasil. Diuji OBSERVED pada transaksi yang dibatalkan, 26 Des 2026 (versi sebelumnya menulis Head Bar berhasil; itu salah).
- **PX-16** (di luar POS, keamanan) Role tenant yang boleh mengubah baris `tenants` miliknya juga punya hak UPDATE pada `plan_type`, `pos_daily_limit`, `recipe_limit`, `status` tanpa trigger pelindung. UI tidak menyediakannya; eksploitasi lewat REST langsung tidak diuji. Ditangani T13 (FR-H1), yang boleh dirilis lebih dulu; pencabutan baca `whatsapp_token` (FR-H3) ditunda karena merusak `select('*')`.
- Terminal: 126 warna hex dan 0 `var(--` pada CSS, 30 `onClick` dengan 25 `<button` dan 0 atribut `aria-` pada JSX; kartu menu adalah `div` yang diklik.

## Keputusan yang masih menunggu jawaban (PRD bagian 10)

D1 aturan satu sumber per cabang-hari; D2 kebijakan stok minus; D3 role kasir; D4 pembayaran manual atau gateway; D5 pajak, service, dan basis `POS_SALE`; D6 batas harian paket; D7 wewenang void; D8 struk; D9 tiga selisih workbook Oktober; D10 menu tanpa bahan di kasir. Setiap keputusan sudah punya default yang dipakai dokumen; menjawab "pakai default" cukup.

## Hasil uji sesi 26 Des 2026 (basis `722d04a`)

| Uji | Hasil | Penanda |
|---|---|---|
| `npm test` (vitest) | 50 file, 609 tes lulus | OBSERVED |
| `npm run lint` | 0 error, 244 warning (sama dengan baseline) | OBSERVED |
| `npm run build` | berhasil | OBSERVED |
| e2e Playwright (Desktop Chrome dan Pixel 7) | 28 lulus, termasuk `CX-REG-15` untuk Head Bar, Central, Purchasing | OBSERVED |
| Sweep browser produksi, 6 role (Head Bar BSD, Head Bar Kasuna, Bar BSD, Central, Purchasing, Owner), hanya baca | 49 halaman, 0 respons Supabase >= 400, 0 pageerror, 0 galat konsol, 0 teks cacat atau overflow | OBSERVED |
| Advisor keamanan Supabase | 0 ERROR; WARN `anon_security_definer_function_executable` 27 (sama dengan baseline 21 Des), `function_search_path_mutable` 21, `authenticated_security_definer_function_executable` 103, `auth_leaked_password_protection` 1, `extension_in_public` 1 | OBSERVED; angka baseline selain 27 `UNKNOWN` |
| Deployment `722d04a` | status Vercel Production sukses | OBSERVED |
| T13 pelindung `tenants` di PostgreSQL lokal (branch `feat/pos-v2-tenants-guard`) | 30 asersi OK; 2 mutasi gagal sesuai harapan; vitest 10 tes; `npm test` 619 lulus | OBSERVED |
| T13 pada database hosted, 26 Des 2026 (transaksi uji dibatalkan) | Isi fungsi identik dengan berkas migrasi (md5 sama); Owner ditolak 42501 pada `plan_type`, `pos_daily_limit`/`recipe_limit`, `status`; nilai sama dan kolom biasa berhasil; Bar dan Head Bar nyata 0 baris. Jalur Superadmin pada hosted belum diuji | OBSERVED; Superadmin `NOT RUN` |
| Superadmin, tulis ke database hosted, eksploitasi PX-13 dan PX-16, performa | tidak dijalankan | NOT RUN |

Sweep produksi tidak menyentuh akun Superadmin dan tidak mengklik tombol simpan atau hapus. Daftar menu tiap role tidak memuat `/dashboard/pos-terminal`, sejalan dengan PX-14.

## Yang sengaja tidak dilakukan di tahap ini

- Tidak ada perubahan kode, migrasi, atau tulis ke Supabase (produksi dan Preview berbagi database `nooqzgaagmiaykxjqoaj`).
- Tidak ada estimasi waktu atau biaya (tidak ada data kecepatan tim): `[DATA DIPERLUKAN]`.
- Tidak ada klaim hasil usability (spesifikasi UX hanya memuat hipotesis, `NOT RUN`).
- Hal yang masih `UNKNOWN` dikumpulkan sebagai T0 (13 butir) dan dijawab sebelum tugas kode pertama.

## Langkah berikutnya

1. Owner produk menjawab D1..D10 (atau "pakai default").
2. Jalankan T0 dan tulis `07_HASIL_SPIKE_T0.md`.
3. Mulai T13 (pelindung `tenants`, mandiri) dan T1 pada branch tugas `feat/pos-v2-schema`, tes SQL lebih dulu, migrasi diterapkan ke hosted hanya atas persetujuan.
