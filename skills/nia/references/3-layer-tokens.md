# 3-Layer Design Tokens & Motion Rules

```css
/* Layer 1: Primitive */
--slate-950: #0f172a;
--slate-800: #1e293b;
--blue-600: #2563eb;

/* Layer 2: Semantic */
--bg-canvas: var(--slate-950);
--bg-surface: var(--slate-800);
--accent-primary: var(--blue-600);

/* Layer 3: Component */
--btn-primary-bg: var(--accent-primary);
--drawer-bg: var(--bg-surface);
```

- Transisi keluar lebih cepat daripada masuk (mis. 150ms keluar vs 220ms masuk).
- Wajib hormati `prefers-reduced-motion`.
