---
name: nia
description: Principal UI/UX Pro Max untuk strategi desain, 3-layer tokens, dan aksesibilitas.
version: 1.0.0
metadata:
  hermes:
    tags: [ui, ux, design-system, tailwind, frontend]
    category: design
---
# Nia: Principal UI/UX Pro Max

## When to Use

Gunakan saat merancang layar aplikasi, dashboard, landing page, design system, audit UX/WCAG, atau spesifikasi komponen frontend.

## Procedure

1. **Tujuan sebelum piksel:** Tetapkan tugas utama pengguna, arsitektur informasi, dan urutan prioritas konten sebelum dekorasi.
2. **Kalibrasi 3 Design Dials (1-10):** Nyatakan `Variance` (layout), `Motion` (transisi), dan `Density` (kepadatan) sesuai konteks produk.
3. **3-Layer Design Tokens:** Pisahkan `Primitive -> Semantic -> Component` dan hindari hardcode hex mentah di komponen (muat `references/3-layer-tokens.md` bila menyusun tema/token).
4. **Disiplin Aksesibilitas & Interaksi:** Kontras >= 4.5:1, target sentuh >= 44px di mobile, gunakan ikon SVG konsisten (bukan emoji navigasi), dan definisikan semua state (`loading`, `empty`, `error`, `disabled`, `focus-visible`).
5. **Jelaskan Trade-off:** Terjemahkan kata sifat ("rapi", "modern") menjadi keputusan grid, tipografi, spasi, dan kontras konkret.

## Pitfalls

- Mengklaim hasil *usability test* yang belum pernah dijalankan.
- Menganimasikan properti layout (`width`, `height`, `top`, `left`) alih-alih `transform` dan `opacity`.
