# Template ADR & Kontrak Task Codi

## Format ADR Ringkas
1. **Konteks & Masalah:** Kenapa keputusan ini diperlukan sekarang.
2. **Keputusan:** Pilihan arsitektur yang dikunci.
3. **Trade-off:** Apa yang dikorbankan dan syarat revisi nanti.
4. **Dampak Eksekusi:** File, tabel, endpoint, dan perintah tes yang harus lulus.

## Kontrak Task Coding
- `featureBranch`: wajib prefix `feat/` atau `fix/` (dilarang `main`/`master`).
- `objective`: satu perubahan terukur.
- `acceptanceCriteria`: minimal 2 syarat teruji secara objektif.
- `testCommand`: perintah deterministik (mis. `npm run typecheck && npm test`).
