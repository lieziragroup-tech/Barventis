# Evidence Ledger

Record consequential factual claims, external documentation checks, test runs, repository observations, and release evidence. Do not log secrets or sensitive raw payloads.

| ID | Date checked | Claim / check | Classification | Source type | Exact URL/path/command | Version/date observed | Result | Confidence / limitation | Review by |
|---|---|---|---|---|---|---|---|---|---|
| EV-0001 | YYYY-MM-DD | Example only—replace with actual evidence | NOT RUN | none | none | UNKNOWN | NOT RUN | Template example, not real project evidence | YYYY-MM-DD |
| EV-0002 | 2026-10-27 | Fix infinite loading & full_pack cost in UsageRecap | OBSERVED | Code inspection & build | `npm run build` && `npm test` | 2026-10-27 | PASS | Build clean, 276/276 tests pass | Ayling & Izumi |
| EV-0003 | 2026-10-27 | Align Onboarding & Guidebook with F&B Daily Inventory workflow | OBSERVED | Code inspection & build | `npm run build` && `npm test` | 2026-10-27 | PASS | Build clean, 276/276 tests pass | Ayling & Izumi |
| EV-0004 | 2026-10-27 | Fix .form-control cascade layer and SimplePrep inputs & default full_pack | OBSERVED | Code inspection & build | `npm run build` && `npm test` | 2026-10-27 | PASS | Build clean, 276/276 tests pass | Ayling & Izumi |
| EV-0005 | 2026-10-27 | Add debounced search, sorting, category/quadrant filters, and pagination to MenuEngineering | OBSERVED | Code inspection & build | `npm run build` && `npm test` | 2026-10-27 | PASS | Build clean, 276/276 tests pass | Ayling & Izumi |
| EV-0006 | 2026-10-27 | Add trimming stage selector in SimplePrep & auto-update processed material HPP in api.js | OBSERVED | Code inspection & build | `npm run build` && `npm test` | 2026-10-27 | PASS | Build clean, 276/276 tests pass | Ayling & Izumi |
| EV-0007 | 2026-10-27 | Fix HTTP 400 errors: normalize material payload and guard transfer request enum | OBSERVED | Code inspection & build | `npm run build` && `npm test` | 2026-10-27 | PASS | Build clean, 276/276 tests pass | Ayling & Izumi |
| EV-0008 | 2026-11-13 | Migrasi v7–v10 (BROKEN counts, 2-tier conversion, POS compare, terpakai_qty trigger) | OBSERVED | Code & SQL migration inspection | `supabase/migrations/20261024*` .. `20261113*` | 2026-11-13 | PASS | Skema SQL & utilitas konversi terpasang di repo; eksekusi DB live tetap prasyarat staging | Ayling & Izumi |
| EV-0009 | 2026-11-13 | Perapian UI copywriting & sub-deskripsi 4–6 kata di modul utama | OBSERVED | Code inspection & build | `npm run build` && `npm run lint` | 2026-11-13 | PASS | Build sukses, 0 lint errors | Ayling & Izumi |
| EV-0010 | 2026-11-13 | Implementasi multi-cabang v11 (isolasi katalog, clone menu, mutasi antar cabang, dashboard Owner) | OBSERVED | Code & SQL migration inspection | `supabase/migrations/20261114000000_multi_branch_full_support_v11.sql` | 2026-11-13 | PASS | Terintegrasi dengan UI & API; eksekusi SQL di staging diperlukan sebelum produksi | Ayling & Izumi |
| EV-0011 | 2026-11-13 | Penegakan strict branch isolation v12 (NOT NULL, RLS 37 tabel, trigger integritas, fail-closed API & interceptor) | OBSERVED | Unit & integration test suite | `npx vitest run` | 2026-11-13 | PASS | 18 file uji, 322/322 test lulus (termasuk `multiBranch.test.js` 10/10 & `upgradeModulesApi.test.js` 8/8) | Ayling & Izumi |
| EV-0012 | 2026-11-13 | Verifikasi kompilasi produksi & pemeriksaan lint pasca-v12 | OBSERVED | Build & ESLint check | `npm run build` && `npm run lint` | 2026-11-13 | PASS | Vite + esbuild bundle sukses; ESLint 0 errors (186 warnings eksisting) | Ayling & Izumi |
| EV-0013 | 2026-11-13 | Pembaruan dokumentasi penuh repository (.md) | OBSERVED | File review | `README.md`, `_index.md`, `docs/CHANGELOG_AND_ARCHITECTURE.md`, `docs/ayling/*` | 2026-11-13 | PASS | Seluruh dokumen utama sinkron dengan status v12 | Ayling & Izumi |

Allowed classifications: `OBSERVED`, `SOURCE-BACKED`, `INFERRED`, `ASSUMPTION`, `UNKNOWN`, `NOT RUN`. For tests use `PASS`, `FAIL`, `NOT RUN`, `BLOCKED` in Result.

## 11 Desember 2026 — Retest tiga regresi kandidat enam role

- PASS lokal untuk 344 tes Vitest di 22 file, build produksi, dan lint pada tiga file yang diedit.
- PASS Chromium untuk Escape, klik backdrop, Batal, Lanjutkan, fokus modal, serta penyelesaian permintaan saat dialog tergantikan atau dilepas.

## 11 Desember 2026 — Mutasi Gudang

- PASS lokal untuk 344 Vitest, build produksi, 12 pemeriksaan Mutasi Gudang di Chromium, dan 62 pemeriksaan regresi route.
- Fixture PostgreSQL mencatat 14 PASS dan 8 PARTIAL. Retest transaksi staging belum dilakukan.

## 11 Desember 2026 — Retest toast dan riwayat penerimaan

- Build berhasil, Vitest 344 PASS, Chromium 22 PASS untuk penerimaan dan ledger dan 62 PASS untuk regresi route.
- Fixture PostgreSQL lokal 14 PASS dan 8 PARTIAL. Staging sudah membuktikan retry berurutan pada kandidat sebelumnya. Dua koneksi simultan dan UI kandidat baru menunggu retest staging.

## 11 Desember 2026 — Retest tujuan PO dan inventaris

- PASS build, 344 Vitest, 88 pemeriksaan Chromium, serta fixture TC-INV-029. Uji beban lokal memverifikasi 10–500 bahan.
- Enam tes E2E lama berhenti di langkah login. Bukti staging menunjukkan ketidaksesuaian form PO lama. Kandidat perbaikan belum dideploy.

## 13 Desember 2026 · Kandidat PO v17

- OBSERVED. Suite integrasi lokal memverifikasi penomoran lintas cabang, dua tenant, rollback item, bukti privat, isolasi, satu posting dan penutupan ulang. Bukti per skenario ada pada `BARVENTIS_LAPORAN_DAN_RUNBOOK_PO_V17.md`.
- OBSERVED. McCabe classic mengukur 102 fungsi/callback di atas 20 dari 5.040, dibandingkan 105 dari 5.022 pada baseline `11ca8b9`.
- NOT RUN. Blackbox langsung atas deployment v17, integrasi HTTP Supabase Storage staging, serta penerbitan nomor dari dua transaksi PostgreSQL independen.


## Verifikasi rilis · 14 Desember 2026 WIB

- OBSERVED staging. Head Bar BSD diarahkan ke `/unauthorized` dari menu Olah Bahan. `/api/health` memberikan HTML. Backup Owner gagal dengan `Bucket not found`.
- OBSERVED staging. Fixture `MAT-5793` muncul dua baris di BSD Desember dan nol baris di BSD November atau Kasuna Desember setelah ditarik ulang.
- OBSERVED lokal. PostgreSQL fixture membuktikan rollback penghapusan cabang, batas tenant, retry reset dan audit tunggal. Storage backup mengizinkan Owner tenant sendiri dan menolak Bar serta tenant lain.

## Retest deployment 15171db

- OBSERVED staging. Vercel deploy sukses pada GitHub. Health memberi HTTP 500 dan FUNCTION_INVOCATION_FAILED. Invalid dan valid POST analisis memberi HTTP 500.
- OBSERVED staging. Backup JSON Owner menampilkan Bucket not found. Tidak ada arsip baru pada riwayat. Shortcut demo tidak muncul pada frontend terbaru.
- OBSERVED artefak staging. Jumlah keenam koleksi arsip COGS dan material cocok, dan hubungan bahan resep lengkap untuk arsip tersebut.
