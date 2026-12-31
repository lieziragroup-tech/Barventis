import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, effectiveSubscriptionState, subscriptionDaysLeft, wibDateString } from '../planState';

// Paritas tampilan dengan bv2_tenant_effective_state (SQL, TP-1): hanya untuk label di panel Superadmin;
// penegakan tetap memakai fungsi SQL. Hari dihitung WIB (UTC+7), batas akhir periode dan masa tenggang inklusif.
const at = (iso) => new Date(iso);
const sub = (over = {}) => ({ state: 'ACTIVE', trial_ends_at: null, period_start: '2026-12-01', period_end: '2026-12-15', grace_days: 7, ...over });

describe('wibDateString dan aritmetika tanggal', () => {
  it('memakai tanggal WIB: 17:00 UTC sudah hari berikutnya di Jakarta, 16:59 UTC belum', () => {
    expect(wibDateString(at('2026-12-15T16:59:59Z'))).toBe('2026-12-15');
    expect(wibDateString(at('2026-12-15T17:00:00Z'))).toBe('2026-12-16');
  });

  it('addDays melintasi akhir bulan dan tahun; daysBetween bertanda', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-12-28', '2027-01-04')).toBe(7);
    expect(daysBetween('2027-01-04', '2026-12-28')).toBe(-7);
  });
});

describe('effectiveSubscriptionState', () => {
  it('tenant nonaktif selalu SUSPENDED, apa pun langganannya (termasuk tanpa baris)', () => {
    expect(effectiveSubscriptionState(sub(), 'suspended', at('2026-12-10T00:00:00Z'))).toBe('SUSPENDED');
    expect(effectiveSubscriptionState(null, 'suspended')).toBe('SUSPENDED');
  });

  it('tanpa baris langganan: ACTIVE (perilaku sebelum fitur paket)', () => {
    expect(effectiveSubscriptionState(null, 'active')).toBe('ACTIVE');
  });

  it('TRIAL sampai trial_ends_at inklusif, sesudahnya SUSPENDED (tanpa masa tenggang)', () => {
    const s = sub({ state: 'TRIAL', trial_ends_at: '2026-12-20T10:00:00Z', period_start: null, period_end: null });
    expect(effectiveSubscriptionState(s, 'active', at('2026-12-20T10:00:00Z'))).toBe('TRIAL');
    expect(effectiveSubscriptionState(s, 'active', at('2026-12-20T10:00:01Z'))).toBe('SUSPENDED');
  });

  it('ACTIVE tanpa akhir periode tidak pernah lewat tempo', () => {
    expect(effectiveSubscriptionState(sub({ period_start: null, period_end: null }), 'active', at('2040-01-01T00:00:00Z'))).toBe('ACTIVE');
  });

  it('ACTIVE sampai hari terakhir periode (WIB), GRACE 7 hari sesudahnya, lalu SUSPENDED', () => {
    expect(effectiveSubscriptionState(sub(), 'active', at('2026-12-15T16:59:59Z'))).toBe('ACTIVE'); // 15 Des 23:59 WIB
    expect(effectiveSubscriptionState(sub(), 'active', at('2026-12-15T17:00:00Z'))).toBe('GRACE'); // 16 Des 00:00 WIB
    expect(effectiveSubscriptionState(sub(), 'active', at('2026-12-22T16:59:59Z'))).toBe('GRACE'); // 22 Des 23:59 WIB
    expect(effectiveSubscriptionState(sub(), 'active', at('2026-12-22T17:00:00Z'))).toBe('SUSPENDED'); // 23 Des 00:00 WIB
  });

  it('grace_days dihormati: 0 hari berarti langsung SUSPENDED sehari sesudah akhir periode', () => {
    const s = sub({ grace_days: 0 });
    expect(effectiveSubscriptionState(s, 'active', at('2026-12-15T16:59:59Z'))).toBe('ACTIVE');
    expect(effectiveSubscriptionState(s, 'active', at('2026-12-15T17:00:00Z'))).toBe('SUSPENDED');
  });
});

describe('subscriptionDaysLeft', () => {
  it('menghitung sisa hari ke akhir periode (WIB), negatif bila lewat, dan null tanpa batas waktu', () => {
    expect(subscriptionDaysLeft(sub(), at('2026-12-10T03:00:00Z'))).toBe(5);
    expect(subscriptionDaysLeft(sub(), at('2026-12-18T03:00:00Z'))).toBe(-3);
    expect(subscriptionDaysLeft(sub({ period_end: null }), at('2026-12-10T03:00:00Z'))).toBeNull();
    expect(subscriptionDaysLeft(null)).toBeNull();
  });

  it('TRIAL memakai hari WIB dari trial_ends_at', () => {
    const s = sub({ state: 'TRIAL', trial_ends_at: '2026-12-20T10:00:00Z', period_end: null });
    expect(subscriptionDaysLeft(s, at('2026-12-18T03:00:00Z'))).toBe(2);
  });
});
