# Barventis · Retest sinkronisasi waste Berita Acara per ID

**14 Desember 2026 WIB** · Kandidat source `336f097faad20efd8e26f11697caa3d81adaea29`.

## Perubahan

Tarik ulang Berita Acara menambahkan baris waste berdasarkan ID stabil `wl-w-WST-<transaction.id>`. Dua kejadian untuk material yang sama tetap punya dua ID. Baris tersimpan atau diedit tetap dipertahankan ketika ID yang sama dikirim lagi. Format ID rilis sebelumnya dipakai kembali agar dokumen historis cocok. Query mengambil log sesuai tenant, cabang, dan periode. Fallback dari Daily Inventory tetap agregat per material dan memakai ID material untuk menghindari hitung ganda dengan ledger.

## Requirement vs Actual

| Pemeriksaan | Actual kandidat lokal | Status |
| --- | --- | --- |
| Dua kejadian waste dengan material sama | Fixture PostgreSQL menjalankan dua pencatatan sah dengan alasan berbeda. Transaksi `355` dan `356` masing-masing `WASTE -1`, total dua baris `waste_logs`, saldo Resto **2 → 1 → 0 pck**. | PASS PostgreSQL lokal |
| Tarik ulang dua kali setelah log kedua tersedia | Browser Chromium pada 1440 px dan 390 px memulai dengan satu baris. Tarikan pertama dan kedua masing-masing menampilkan **2 baris × 1 pck**. Reload tetap dua baris, meskipun fixture transport mengulang salah satu ID dalam respons. | PASS browser lokal |
| Isolasi dan efek samping | Query browser membawa tenant, cabang BSD, serta tanggal 1–31 Desember 2026. Kontrol beda cabang dan bulan tidak tampil. Browser tidak mengirim permintaan tulis selama sinkronisasi. | PASS browser lokal dengan fixture transport |
| Baris historis dan edit | Unit test membuktikan isi baris dengan ID lama, perubahan manual, dan baris warisan tanpa ID dipertahankan. | PASS unit |
| Verifikasi build | Build produksi lokal berhasil. Vitest **352/352**, termasuk dua tes regresi baru. ESLint tidak menambah pelanggaran pada file yang diubah. File Berita Acara masih punya satu error memoization dan satu warning import yang juga ada pada baseline. | Build dan Vitest PASS |

Retest dua log di staging menunggu kandidat frontend ini dipasang. Bukti staging sebelumnya tetap berlaku untuk pengulangan satu log saja.

## Retest pada staging

1. Deploy paket kandidat ke Vercel staging dengan konfigurasi Supabase staging yang sudah digunakan. Perbaikan ini tidak memerlukan migrasi baru. Jika proyek staging baru, pastikan migrasi waste `20261214000000` dari retest sebelumnya sudah terpasang.
2. Di BSD, gunakan material QA baru dengan stok Resto 2 pck. Simpan waste A sebanyak 1 pck dengan foto sintetis. Buka Berita Acara pada bulan tanggal insiden dan tarik data sampai baris A terlihat.
3. Dari tab Daily Inventory, simpan waste B sebanyak 1 pck untuk material yang sama dengan alasan berbeda. Catat dua ID transaksi. Kembali ke tab Berita Acara dan klik **Tarik dari Log Harian** dua kali. Setelah setiap klik, pastikan ada dua baris dengan penanda A dan B, masing-masing qty 1 pck.
4. Cocokkan ledger setelah kedua tarikan. Harus ada dua mutasi `WASTE -1` dan saldo Resto 0 pck. Berita Acara tidak perlu disimpan untuk retest tarik ulang.
