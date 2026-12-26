# Spesifikasi UX: Kasir POS v2

Peran penulis: Nia (UI/UX) dengan filter Antislop. Bahasa Indonesia lugas, tanpa em-dash. Dokumen ini menetapkan keputusan desain; ia **tidak** mengklaim hasil uji usability. Hipotesis yang bisa diuji ada di bagian 10 dan berstatus `NOT RUN`.

Rujukan: PRD (`01_...`), blueprint (`02_...`), task T7 dan T8 (`05_...`).

## 1. Tugas utama dan pengguna

| Pengguna | Tugas utama | Konteks |
|---|---|---|
| Bar / Head Bar | Menerima pesanan, mengetuk menu, memilih metode bayar, menutup order dengan cepat | Berdiri di meja bar, tangan basah, satu tangan, layar ponsel atau tablet, sinyal tidak stabil, cahaya remang |
| Head Bar | Membatalkan order dengan alasan, buka dan tutup shift, memeriksa menu "belum siap jual" | Di sela jam sibuk atau saat tutup |
| Owner | Mengaktifkan kasir native per cabang, melihat ringkasan | Di kantor atau ponsel, tidak operasional |

Ukuran keberhasilan kasir: kecepatan (jumlah ketukan dari pilih menu sampai bayar) dan kepercayaan (selalu jelas apakah order sudah tersimpan atau belum tersinkron). Angka baseline belum ada (`[DATA DIPERLUKAN]`, T0 butir 11).

## 2. Urutan prioritas konten

1. Menu yang bisa dijual dan keranjang (dua hal yang paling sering dipakai).
2. Total yang harus dibayar dan tombol Bayar.
3. Status sinkron (apakah order aman).
4. Riwayat, cek stok, shift.
5. Pengaturan pajak dan service: **bukan** bagian terminal kasir. Modal "Setup" yang sekarang ada di terminal (OBSERVED, mengubah `tenants.pos_tax_rate` dan `pos_service_charge` lewat `api.updateTenantSettings` dari klien) dipindah ke Pengaturan Owner. Siapa yang boleh mengubahnya sekarang bergantung pada kebijakan RLS `tenants` (`UNKNOWN`, T0 butir 13).

## 3. Kalibrasi Design Dials (1 sampai 10)

| Dial | Nilai | Alasan |
|---|---|---|
| Variance (layout) | 3 | Kasir butuh pola yang dikenali dan bisa ditebak; tidak ada eksperimen tata letak |
| Motion | 2 | Hanya umpan balik: tekan, tambah item, sheet masuk dan keluar. Tanpa animasi dekoratif |
| Density | 7 desktop/tablet, 5 ponsel | Banyak menu terlihat sekaligus, tetapi target sentuh tetap 44 px |

## 4. Token tiga lapis

Kondisi sekarang (OBSERVED): `PosTerminal.css` memuat 126 warna hex dan 0 pemakaian `var(--`; token global ada di `src/index.css` (`--bg-primary`, `--text-primary`, `--accent`, `--success`, dan lain-lain). Semua token POS baru memakai awalan `--pos-` dan mengacu ke token global; tidak ada hex mentah di komponen.

```css
/* Lapis 1: Primitive (nilai yang sudah ada di index.css dipakai ulang) */
--pos-emerald-600: #059669;   /* sama dengan --accent */
--pos-emerald-700: #047857;   /* sama dengan --accent-hover */
--pos-neutral-0: #ffffff;
--pos-neutral-900: #2d2a26;   /* sama dengan --text-primary */
--pos-amber-700: #a16207;     /* peringatan; kontras diperiksa di T7 */
--pos-red-700: #b91c1c;       /* galat; sama dengan warna status F-26 */

/* Lapis 2: Semantic */
--pos-surface: var(--bg-secondary);
--pos-canvas: var(--bg-primary);
--pos-text: var(--text-primary);
--pos-text-muted: var(--text-secondary);
--pos-action: var(--pos-emerald-700);          /* latar tombol utama, teks putih */
--pos-action-hover: #065f46;
--pos-warn: var(--pos-amber-700);
--pos-danger: var(--pos-red-700);
--pos-focus-ring: #1d4ed8;

/* Lapis 3: Component */
--pos-btn-primary-bg: var(--pos-action);
--pos-btn-primary-fg: var(--pos-neutral-0);
--pos-menu-card-bg: var(--pos-surface);
--pos-cart-bg: var(--pos-surface);
--pos-sync-ok: var(--pos-emerald-700);
--pos-sync-wait: var(--pos-warn);
--pos-sync-fail: var(--pos-danger);
```

Catatan kontras (hitungan manual dengan rumus WCAG 2.1, **belum** diverifikasi alat): putih di atas `#059669` sekitar 3,8:1, tidak memenuhi 4,5:1 untuk teks normal; putih di atas `#047857` sekitar 5,5:1, memenuhi. Karena itu tombol utama memakai `#047857`, bukan `--accent`. T7 memeriksa semua pasangan warna dengan alat otomatis dan menulis hasilnya.

## 5. Layout per viewport

| Viewport | Layout |
|---|---|
| Desktop >= 1024 px | Tiga kolom: rel kategori (kiri), grid menu (tengah), panel keranjang tetap (kanan). Header berisi pencarian, `SyncStatus`, `ShiftBar`, riwayat |
| Tablet 768 sampai 1023 px | Kategori menjadi chip horizontal di atas grid; keranjang panel kanan lebih sempit |
| Ponsel < 768 px (acuan Pixel 7, 412 px) | Grid menu penuh lebar; bilah bawah menetap berisi jumlah item, total, dan tombol "Lihat keranjang"; keranjang dan pembayaran muncul sebagai sheet dari bawah |

Titik putus sekarang 1024, 768, 480 px (OBSERVED di `PosTerminal.css`); spesifikasi ini mempertahankan 1024 dan 768. Kolom ponsel diuji pada 360 dan 412 px.

## 6. Komponen dan state

| Komponen | State yang wajib dirancang |
|---|---|
| `MenuGrid` / kartu menu | default, ditekan, **tidak siap jual** (label "Belum siap jual", alasan singkat, tidak bisa dimasukkan keranjang), peringatan stok rendah (lencana, tidak memblokir), memuat (skeleton), kosong ("Tidak ada menu yang cocok"), galat muat katalog (pakai cache bila ada, tampilkan umur cache) |
| `CartPanel` | kosong, berisi (stepper jumlah dengan target 44 px, hapus item), jumlah tidak valid ditolak di stepper |
| `CheckoutSheet` | pilih metode bayar (grup radio: Tunai, QRIS, Debit, Transfer), nama pelanggan opsional, ringkasan subtotal, service, pajak, total; tombol Bayar nonaktif saat memproses; hasil sukses menampilkan nomor order server |
| `SyncStatus` | tersinkron, offline, menunggu N order, mengirim, N gagal (butuh tindakan, tombol "Lihat" membuka daftar dengan Coba lagi dan Ekspor) |
| `OrderHistory` | memuat, kosong, daftar dengan filter metode bayar dan status, kebijakan void hanya tampil untuk Head Bar dan Owner |
| Void sheet | alasan wajib (min. 5 karakter), konfirmasi dengan ringkasan order, hasil sukses atau galat |
| `ShiftBar` | tanpa shift, shift terbuka (jam buka dan kas awal), tutup shift (input hitung kas per metode bayar, selisih ditampilkan sebelum konfirmasi) |
| `StockCheckSheet` | hanya baca; memakai faktor resep; tidak ada tombol penyesuaian stok di terminal bila temuan T0 butir 2 menunjukkan jalur itu melewati persetujuan |

Prinsip tampilan uang: total yang tampil sebelum Bayar adalah **perkiraan** dari tarif katalog. Setelah server menjawab, total server menjadi acuan; bila berbeda dari perkiraan, kasir diberi tahu ("Total dihitung ulang server: Rp ...") sebelum struk dicetak.

## 7. Teks antarmuka (Indonesia)

| Situasi | Teks |
|---|---|
| Offline saat Bayar | "Tersimpan di perangkat. Akan dikirim saat online." |
| Menunggu sinkron | "3 order menunggu dikirim" |
| Gagal terminal | "Order tidak bisa dikirim: <alasan>. Buka daftar untuk tindakan." |
| `MENU_NOT_READY` | "<Menu> belum siap dijual. Minta Head Bar melengkapi resep." |
| `POS_LIMIT` | "Batas transaksi harian paket ini sudah tercapai." |
| `STOCK_BLOCKED` | "Stok <bahan> tidak cukup untuk order ini." |
| `NOT_ENABLED` | "Kasir belum diaktifkan untuk cabang ini. Hubungi Owner." |
| `FORBIDDEN` | "Akun ini tidak boleh membuat penjualan di cabang ini." |
| Struk offline | "Belum tersinkron" |
| Void sukses | "Order dibatalkan. Stok dikembalikan." |

Kalimat pendek, kata kerja di awal tombol (Bayar, Batalkan order, Coba lagi, Ekspor), tanpa em-dash.

## 8. Aksesibilitas dan interaksi

Kondisi sekarang (OBSERVED lewat grep `PosTerminal.jsx`): 30 handler `onClick`, 25 elemen `<button`, 0 atribut `aria-`. Kartu menu, item kategori, dan tombol Setup adalah `div` yang diklik, sehingga tidak bisa difokus lewat keyboard atau dibaca pembaca layar sebagai tombol.

Persyaratan:
1. Semua elemen interaktif adalah `button`, `a`, atau kontrol form asli; kartu menu menjadi `button` dengan nama yang memuat nama menu dan harga.
2. Kontras teks >= 4,5:1 dan komponen UI >= 3:1; status tidak bergantung warna saja (ikon lucide-react plus teks).
3. Target sentuh >= 44 x 44 px (stepper jumlah, tombol sheet, chip kategori).
4. `:focus-visible` jelas (cincin `--pos-focus-ring`), urutan fokus mengikuti urutan visual, sheet menjebak fokus dan kembali ke pemicu saat ditutup.
5. Status sinkron dan toast memakai `aria-live="polite"`; galat terminal `role="alert"`.
6. Input pencarian dan nama pelanggan memiliki label tampak atau `aria-label`, ukuran font >= 16 px agar iOS tidak memperbesar (sudah dipakai di pencarian ponsel, OBSERVED).
7. Ikon SVG dari lucide-react (sudah dependensi), tanpa emoji untuk navigasi.
8. Mendukung `prefers-reduced-motion`: transisi dimatikan.

## 9. Gerak

Hanya `transform` dan `opacity`. Sheet masuk 220 ms, keluar 150 ms (keluar lebih cepat dari masuk). Umpan balik tekan 80 sampai 120 ms. Tidak ada animasi pada properti tata letak (`width`, `height`, `top`, `left`). Framer Motion sudah dependensi proyek (CLAUDE.md); boleh dipakai tetapi tidak wajib.

## 10. Hipotesis uji (NOT RUN)

| ID | Hipotesis | Cara ukur |
|---|---|---|
| H1 | Kasir menyelesaikan order tiga item dalam jumlah ketukan yang tidak lebih banyak dari terminal sekarang | Hitung ketukan pada skenario yang sama, kedua versi |
| H2 | Kasir selalu bisa menjawab "apakah order ini sudah tersimpan?" hanya dari layar | Uji dengan lima orang, tutup sinyal di tengah sesi |
| H3 | Target sentuh 44 px mengurangi salah ketuk di ponsel | Hitung salah ketuk per sesi |
| H4 | Tidak ada tautan yang hanya bisa dioperasikan dengan mouse | Telusuri seluruh alur dengan keyboard saja |

Tidak ada hasil yang diklaim di dokumen ini. Peserta dan jadwal uji `[DATA DIPERLUKAN]`.

## 11. Cek Antislop

- Tidak ada gradien dekoratif, kaca buram, bayangan berlapis, atau ikon emoji; permukaan datar dengan batas halus mengikuti token global.
- Tidak ada teks pengisi atau slogan di layar kasir; setiap elemen punya tugas.
- Tidak ada angka kinerja di UI yang tidak berasal dari data.
- Palet mengikuti token proyek yang sudah ada; tidak memperkenalkan palet baru.

## 12. Trade-off

- Tombol utama memakai hijau yang lebih gelap dari `--accent`, sedikit berbeda dari tombol aksen lain di aplikasi, demi kontras. Diterima.
- Pengaturan pajak dan service keluar dari terminal: satu langkah lebih jauh bagi Owner, tetapi menutup jalur perubahan tarif dari meja kasir.
- Menu "belum siap jual" tetap terlihat (bukan disembunyikan) agar kasir tahu kenapa menu favorit tidak bisa dipilih; biayanya sedikit kekacauan visual.
