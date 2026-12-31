# Harga dan Margin: Analisis Paket Langganan

Tanggal: 26 Des 2026. Penulis: Akari (analis bisnis) dengan Ayling. **Semua angka biaya adalah `[ASUMSI]`**: tidak ada faktur infrastruktur, data biaya dukungan, atau status pajak yang diberikan. Ganti nilai pada bagian 1 dengan angka nyata; semua tabel di bawahnya mengikuti rumus yang tertulis.

## 1. Asumsi masukan

| Variabel | Nilai | Status |
|---|---|---|
| Biaya tetap infrastruktur (database Supabase Pro dan hosting Vercel Pro) | US$45 per bulan dengan kurs Rp16.500 = **Rp742.500** | `[ASUMSI]`; paket dan tagihan sebenarnya `[DATA DIPERLUKAN]` |
| Biaya pembayaran | 0,7% dari nominal (batas atas untuk QRIS; transfer bank mendekati 0) | `[ASUMSI]` |
| Waktu dukungan per tenant per bulan | UMKM 0,5 jam, Resto 1,5 jam | `[ASUMSI]` |
| Nilai satu jam dukungan | Rp50.000 | `[ASUMSI]` |
| Biaya variabel per tenant (AI, WhatsApp) | Rp0: tidak ada pemanggilan AI di kode; token WhatsApp (Fonnte) milik tenant sendiri | OBSERVED kode (grep `src`, `server.ts`); tarif Fonnte tidak ditanggung Barventis |
| PPN 11% | Belum diterapkan | `[DATA DIPERLUKAN]` status PKP |

Biaya penyimpanan dan transfer per tenant tidak dimodelkan: data tenant terobservasi kecil (maksimum 368 baris bahan, 74 resep). Ambang pertumbuhan database `UNKNOWN`.

## 2. Ekonomi per tenant

Rumus: kontribusi = harga x (1 - 0,007) - biaya dukungan.

| | UMKM | RESTO |
|---|---|---|
| Harga | Rp50.000 | Rp199.000 |
| Setelah biaya pembayaran | Rp49.650 | Rp197.607 |
| Biaya dukungan | Rp25.000 | Rp75.000 |
| **Kontribusi** | **Rp24.650 (49,3%)** | **Rp122.607 (61,6%)** |
| Bila harga sudah termasuk PPN 11% (dasar pengenaan) | Rp45.045 | Rp179.279 |
| Harga per cabang pada batas penuh | Rp50.000 | Rp66.333 |

Satu tenant Resto menyumbang kira-kira **5 kali** kontribusi satu tenant UMKM (122.607 dibanding 24.650). Itulah dasar logika tangga: UMKM adalah pintu masuk, Resto adalah sumber margin.

## 3. Titik impas terhadap biaya tetap Rp742.500

| Ukuran | UMKM saja | RESTO saja | Campuran |
|---|---|---|---|
| Pendapatan kotor menutup biaya infrastruktur | 15 tenant | 4 tenant | 2 Resto + 7 UMKM = Rp748.000 |
| Kontribusi (setelah biaya bayar dan dukungan) menutup biaya infrastruktur | 31 tenant | 7 tenant | 5 Resto + 10 UMKM = surplus Rp117.035 |

Skala campuran (kontribusi dikurangi biaya tetap):

| Campuran | Pendapatan kotor | Kontribusi | Kontribusi dikurangi biaya tetap |
|---|---|---|---|
| 3 Resto + 10 UMKM | Rp1.097.000 | Rp614.321 | -Rp128.179 |
| 4 Resto + 8 UMKM | Rp1.196.000 | Rp687.628 | -Rp54.872 |
| 5 Resto + 10 UMKM | Rp1.495.000 | Rp859.535 | Rp117.035 |
| 10 Resto + 20 UMKM | Rp2.990.000 | Rp1.719.070 | Rp976.570 |
| 20 Resto + 50 UMKM | Rp6.480.000 | Rp3.684.640 | Rp2.942.140 |

Pembacaan jujur: pada asumsi ini, **UMKM hampir tidak menutup biayanya sendiri** setelah dukungan (49% margin kontribusi dari harga yang rendah). Pada daftar campuran di atas, campuran pertama yang menutup biaya tetap adalah 5 Resto + 10 UMKM (campuran lain tidak dihitung); pembeda utama adalah jumlah tenant Resto. Karena itu dukungan UMKM sengaja dibatasi pada email dan panduan, dan tidak ada WhatsApp.

## 4. Mengapa batas ini cocok dengan angka

- **Dinding cabang 1 ke 3** membuat tenant dengan lebih dari satu lokasi hanya punya satu jalan: Resto. Ini pendorong naik paket yang paling kuat karena tidak bergantung pada kebiasaan pemakaian.
- **Kuota kasir 150 per hari pada UMKM** melindungi paket Rp50.000 dari tenant ramai yang seharusnya membayar Resto, dengan buffer 10% dan peringatan 80% dan 100% agar tidak memutus layanan di jam sibuk. Angka 150 dan 1.500 `[ASUMSI]`; data jumlah struk nyata `[DATA DIPERLUKAN]`.
- **Resep dan bahan yang longgar** menjaga nilai inti (HPP) sehingga tidak ada alasan berhenti berlangganan karena katalog penuh. Pemakaian terobservasi (nama unik aktif): maksimum 74 resep dan 184 bahan.
- **Central dan PO hanya di Resto** memberi alasan fungsional, bukan sekadar angka, untuk membayar empat kali lipat.

## 5. Risiko harga

| Risiko | Angka | Catatan |
|---|---|---|
| Harga Resto Rp199.000 versus harga publik lama Rp299.000 | Pendapatan kotor turun 33,4%; kontribusi `[ASUMSI]` turun dari Rp221.907 menjadi Rp122.607 (44,7%); titik impas "Resto saja" bergeser dari 4 ke 7 tenant | Keputusan Owner; dokumen ini mencatat harga, bukan menolaknya. Bila Rp199.000 dipilih untuk mengejar adopsi, tetapkan kapan harga dievaluasi ulang |
| Arbitrase tiga tenant UMKM (Rp150.000) versus satu Resto (Rp199.000) | Selisih Rp49.000 per bulan bagi pelanggan | Tenant UMKM kehilangan Central, PO, dan konsolidasi; pantau pola nama tenant ganda `[DATA DIPERLUKAN]` |
| UMKM terlalu murah untuk didukung | Kontribusi Rp24.650 hanya bila dukungan <= 0,5 jam per bulan | Dukungan self-serve; ukur waktu dukungan nyata setelah tiga bulan |
| PPN | 11% dari harga bila harga belum termasuk PPN dan perusahaan PKP | Tentukan sebelum harga dipublikasikan (D-P2) |
| Biaya tetap bertambah | Bila database naik kelas atau ada tim | Tabel bagian 3 dihitung ulang dengan rumus yang sama |

## 6. Opsi yang tidak dimasukkan pada rilis awal

- **Diskon tahunan 10 bulan bayar untuk 12 `[ASUMSI]`:** harga efektif UMKM Rp41.667 dan Resto Rp165.833 per bulan. Memperbaiki arus kas dan menurunkan churn, tetapi menurunkan kontribusi UMKM ke Rp16.375 setelah biaya pembayaran dan dukungan (41.667 x 0,993 - 25.000); ditunda sampai ada data churn (D-P6).
- **Add-on kuota kasir:** ditolak (ADR-P7 dan daftar fitur ditolak); naik paket adalah jalur tunggal.
- **Harga per cabang tambahan di atas 3:** CUSTOM mencakup kebutuhan ini lewat kontrak.

## 7. Yang perlu diisi sebelum harga dipublikasikan

`[DATA DIPERLUKAN]`: tagihan infrastruktur nyata; status PKP dan perlakuan PPN; jumlah struk per hari tenant ramai (dari laporan ESB); waktu dukungan nyata; nomor WhatsApp penjualan; kebijakan refund; dasar harga Custom.
