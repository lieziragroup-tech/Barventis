# Project State — Barventis

- Project: Barventis (Daily Inventory & Cost Control — F&B Bar & Kitchen, Multi-Branch ERP)
- Baseline version: 1.0.0 (Arsitektur v6.0.0 — Production Hardening & Anti-AI-Slop)
- Current stage: Release Ready
- Current objective: Rilis Barventis v6.0: Hardening integritas data, mitigasi kompleksitas kode McCabe, penyempurnaan UI flat-crisp, dan konsolidasi migrasi SQL
- Current branch / commit: main
- Worktree changes: Hardening across services, pages, migrations, tests, docs
- Last confirmed verification run: 2026-11-29 (Build `vite build && esbuild`: PASS; Unit Logic Tests: 119/119 PASS)
- Known blockers: Eksekusi migrasi `20261129_v6_0_integrity_hardening.sql` di Supabase live
- Risks / limitations: Mengikuti alur bisnis F&B Umatis Kasuna; soft-delete resep menu mempertahankan integritas historical transaksi POS
- Next smallest useful action: Push commit v6.0 ke GitHub origin/main dan terapkan patch SQL ke Supabase dashboard
- Last updated: 2026-11-29
- Updated by: Ayling / Kei / Nia / Izumi
