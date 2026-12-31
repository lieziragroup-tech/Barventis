import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// TP-2 / FR-P6, FR-P10: RPC Superadmin untuk paket, pembayaran manual, override Custom, dan saklar penegakan.
// Perilaku SQL diuji di supabase/tests/plans-rpc/run.sh (PostgreSQL lokal, 186 asersi termasuk PL-12 opsi D, 48 mutasi);
// tes ini menjaga isi migrasi dan rollback supaya tidak bergeser diam-diam.
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const stamp = '20261227000100';
const migration = read(`supabase/migrations/${stamp}_plans_superadmin_rpcs.sql`);
const rollback = read(`supabase/rollback/${stamp}_rollback_plans_superadmin_rpcs.sql`);

const RPCS = [
  { name: 'set_tenant_plan_v1', args: 'uuid, text, text, timestamptz, date, text', audit: 'SET_TENANT_PLAN' },
  { name: 'record_subscription_payment_v1', args: 'uuid, integer, date, integer, text, text', audit: 'RECORD_SUBSCRIPTION_PAYMENT' },
  { name: 'void_subscription_payment_v1', args: 'uuid, text', audit: 'VOID_SUBSCRIPTION_PAYMENT' },
  { name: 'set_limit_overrides_v1', args: 'uuid, jsonb', audit: 'SET_LIMIT_OVERRIDES' },
  { name: 'set_plan_setting_v1', args: 'text, jsonb', audit: null },
];

const body = (name) => {
  const start = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `fungsi ${name}`).toBeGreaterThan(-1);
  const open = migration.indexOf('AS $function$', start);
  const end = migration.indexOf('$function$;', open + 13);
  return migration.slice(open + 13, end);
};
const head = (name) => {
  const start = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  return migration.slice(start, migration.indexOf('AS $function$', start));
};

describe('TP-2: setiap RPC Superadmin', () => {
  it.each(RPCS)('$name: SECURITY DEFINER dengan search_path terkunci', ({ name }) => {
    expect(head(name)).toContain('SECURITY DEFINER');
    expect(head(name)).toContain("SET search_path TO 'public', 'pg_temp'");
  });

  it.each(RPCS)('$name: pemeriksaan is_super_admin() adalah pernyataan pertama dan menolak dengan 42501', ({ name }) => {
    const text = body(name).replace(/^\s*DECLARE[\s\S]*?\nBEGIN\n/, '\nBEGIN\n');
    const first = text.slice(text.indexOf('BEGIN') + 5).trimStart();
    expect(first.startsWith('IF NOT public.is_super_admin() THEN')).toBe(true);
    expect(first.slice(0, 260)).toContain("USING ERRCODE = '42501'");
  });

  it.each(RPCS.filter((r) => r.audit))('$name: menulis tepat satu baris audit bernama $audit', ({ name, audit }) => {
    const text = body(name);
    expect(text.match(/bv2_plan_write_audit\(/g)).toHaveLength(1);
    expect(text).toContain(`'${audit}'`);
  });

  it('set_plan_setting_v1 tidak menulis audit_logs (PL-12: audit_logs.tenant_id NOT NULL, saklar bersifat global)', () => {
    expect(body('set_plan_setting_v1')).not.toContain('audit');
    expect(migration).toContain('PL-12');
  });

  it('REVOKE dari PUBLIC, anon, authenticated lalu GRANT EXECUTE ke authenticated hanya untuk kelima RPC (bukan pembantu audit)', () => {
    const revoke = migration.match(/REVOKE ALL ON FUNCTION([\s\S]*?)FROM PUBLIC, anon, authenticated;/);
    const grant = migration.match(/GRANT EXECUTE ON FUNCTION([\s\S]*?)TO authenticated;/);
    expect(revoke).toBeTruthy();
    expect(grant).toBeTruthy();
    for (const { name, args } of RPCS) {
      expect(revoke[1]).toContain(`public.${name}(${args})`);
      expect(grant[1]).toContain(`public.${name}(${args})`);
    }
    expect(revoke[1]).toContain('public.bv2_plan_write_audit(uuid, text, text, text, text, jsonb)');
    expect(grant[1]).not.toContain('bv2_plan_write_audit');
    expect(migration).not.toMatch(/GRANT[^;]*\banon\b/);
  });

  it('tidak ada GRANT atau policy tulis baru pada tabel dan tidak ada trigger baru pada tabel yang sudah ada', () => {
    expect(migration).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|ALL)\s+ON\s+(TABLE\s+)?public\./i);
    expect(migration).not.toMatch(/CREATE\s+POLICY/i);
    expect(migration).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?TRIGGER/i);
    expect(migration).not.toMatch(/CREATE\s+TABLE/i);
  });
});

describe('TP-2: aturan bisnis yang dikunci', () => {
  it('uji coba tanpa tanggal berlangsung 14 hari (D-P4)', () => {
    expect(body('set_tenant_plan_v1')).toContain("COALESCE(p_trial_ends_at, now() + interval '14 days')");
  });

  it('plan_type tenant disinkronkan ke kode paket; kolom batas lama (pos_daily_limit, recipe_limit) tidak disentuh', () => {
    expect(body('set_tenant_plan_v1')).toContain('UPDATE public.tenants SET plan_type = p_plan, updated_at = now() WHERE id = p_tenant;');
    expect(migration).not.toMatch(/pos_daily_limit|recipe_limit/);
  });

  it('pindah dari CUSTOM mengosongkan override dan tabel menjaga invarian dengan CHECK', () => {
    expect(body('set_tenant_plan_v1')).toContain("CASE WHEN EXCLUDED.plan_code = 'CUSTOM' THEN public.tenant_subscriptions.limit_overrides ELSE '{}'::jsonb END");
    expect(migration).toContain("CHECK (plan_code = 'CUSTOM' OR limit_overrides = '{}'::jsonb)");
  });

  it('periode pembayaran mulai dari max(akhir periode aktif, hari ini WIB) dan panjangnya p_months bulan kalender', () => {
    const text = body('record_subscription_payment_v1');
    expect(text).toContain("v_start := GREATEST(COALESCE(CASE WHEN s.state = 'ACTIVE' THEN s.period_end END, v_today), v_today);");
    expect(text).toContain('v_end := (v_start + make_interval(months => p_months))::date;');
    expect(text).toContain("v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;");
  });

  it('pembayaran: validasi nominal, 1..36 bulan, metode, tanggal tidak di masa depan, dan penolakan klik ganda 2 menit', () => {
    const text = body('record_subscription_payment_v1');
    expect(text).toContain('p_amount IS NULL OR p_amount <= 0');
    expect(text).toContain('p_months < 1 OR p_months > 36');
    expect(text).toContain("p_method NOT IN ('TRANSFER', 'QRIS', 'CASH', 'OTHER')");
    expect(text).toContain('p_paid_at IS NULL OR p_paid_at > v_today');
    expect(text).toContain("created_at > now() - interval '2 minutes'");
    expect(text).toContain("USING ERRCODE = '23505'");
  });

  it('void: alasan wajib, sekali saja, dan akhir periode dihitung ulang hanya bila pembayaran itu penentunya', () => {
    const text = body('void_subscription_payment_v1');
    expect(text).toContain("v_reason = ''");
    expect(text).toContain('IF v_pay.voided_at IS NOT NULL THEN');
    expect(text).toContain('v_pay.period_end >= s.period_end');
    expect(text).toContain('v_new_end := COALESCE(v_new_end, v_pay.period_start);');
  });

  it('tiap RPC berbasis tenant mengunci baris tenants (FOR UPDATE) sebelum membaca langganan', () => {
    for (const name of ['set_tenant_plan_v1', 'record_subscription_payment_v1', 'void_subscription_payment_v1', 'set_limit_overrides_v1']) {
      expect(body(name), name).toMatch(/FROM public\.tenants WHERE id = [a-z_]+ FOR UPDATE;/);
    }
  });

  it('override: hanya CUSTOM, kunci dikenal, angka dinormalkan ke bilangan bulat, features harus lengkap dan boolean', () => {
    const text = body('set_limit_overrides_v1');
    expect(text).toContain("IF s.plan_code <> 'CUSTOM' THEN");
    expect(text).toContain("'max_branches', 'max_active_users', 'max_recipes', 'max_materials', 'max_pos_orders_per_day'");
    expect(text).toContain('jsonb_build_object(v_key, v_num::bigint)');
    expect(text).toContain("IS DISTINCT FROM ARRAY['central_ibt', 'po_flow']");
    expect(text).toContain("RAISE EXCEPTION 'Kunci override tidak dikenal: %'");
  });

  it('saklar: satu-satunya kunci enforcement_enabled dan nilainya harus boolean', () => {
    const text = body('set_plan_setting_v1');
    expect(text).toContain("p_key IS DISTINCT FROM 'enforcement_enabled'");
    expect(text).toContain("jsonb_typeof(p_value) <> 'boolean'");
  });
});

describe('TP-2: rollback dan manifes', () => {
  it('rollback menghapus kelima RPC, pembantu audit, dan CHECK, tanpa menyentuh data', () => {
    for (const { name, args } of RPCS) expect(rollback).toContain(`DROP FUNCTION IF EXISTS public.${name}(${args.replace('timestamptz', 'timestamptz')});`);
    expect(rollback).toContain('DROP FUNCTION IF EXISTS public.bv2_plan_write_audit(uuid, text, text, text, text, jsonb);');
    expect(rollback).toContain('DROP CONSTRAINT IF EXISTS tenant_subscriptions_overrides_plan_chk');
    expect(rollback).not.toMatch(/DROP TABLE|DELETE FROM|TRUNCATE|UPDATE public\./i);
  });

  it('migrasi dan rollback tidak memuat em-dash (gaya penulisan studio)', () => {
    for (const text of [migration, rollback]) expect(text).not.toContain('\u2014');
  });

  it('manifes rilis memuat migrasi ini tepat sekali dan terurut (diterapkan ke hosted 28 Des 2026, versi hosted 20261228081219)', () => {
    const manifest = JSON.parse(read('public/barventis-release.json'));
    const listed = manifest.required_application_migrations;
    expect(listed.filter((v) => v === stamp)).toHaveLength(1);
    expect([...listed].sort()).toEqual(listed);
  });
});
