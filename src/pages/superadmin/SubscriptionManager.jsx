import { useCallback, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../services/api';
import { confirmAction, promptAction } from '../../utils/confirmDialog';
import {
  PAYMENT_METHODS, SUBSCRIPTION_STATE_LABEL, effectiveSubscriptionState, formatRupiah, planPriceLabel, subscriptionDaysLeft, wibDateString,
} from '../../services/planState';
import { colors, glassCardStyle, inputStyle } from './panelTheme';

// Panel langganan satu tenant (TP-2, FR-P6). Paket dipilih dari katalog (select), batas hanya diubah lewat kolom angka pada paket
// CUSTOM; tidak ada kolom teks bebas untuk paket maupun batas. Semua penulisan lewat RPC Superadmin (api.setTenantPlan dan kawan-kawan).
const LIMIT_FIELDS = [
  { key: 'max_branches', label: 'Maks. cabang aktif' },
  { key: 'max_active_users', label: 'Maks. akun aktif' },
  { key: 'max_recipes', label: 'Maks. resep' },
  { key: 'max_materials', label: 'Maks. bahan unik' },
  { key: 'max_pos_orders_per_day', label: 'Maks. order kasir per hari' },
];

const labelStyle = { display: 'block', marginBottom: '4px', fontSize: '0.7rem', fontWeight: 700, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em' };
const sectionStyle = { ...glassCardStyle, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' };
const gridStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' };
const primaryBtn = (disabled) => ({
  background: disabled ? colors.textMuted : colors.primary, border: 'none', color: '#fff', padding: '7px 14px', borderRadius: '6px',
  fontSize: '0.75rem', fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', alignSelf: 'flex-start',
});

const STATE_TONE = {
  TRIAL: { bg: 'rgba(59,130,246,0.1)', fg: '#2563eb' },
  ACTIVE: { bg: colors.successGlow, fg: colors.success },
  GRACE: { bg: colors.warningGlow, fg: colors.warning },
  SUSPENDED: { bg: colors.dangerGlow, fg: colors.danger },
};

const toOverrideForm = (overrides = {}) => ({
  ...Object.fromEntries(LIMIT_FIELDS.map(({ key }) => [key, overrides[key] == null ? '' : String(overrides[key])])),
  pos_soft_buffer_pct: overrides.pos_soft_buffer_pct == null ? '' : String(overrides.pos_soft_buffer_pct),
  central_ibt: overrides.features ? overrides.features.central_ibt !== false : true,
  po_flow: overrides.features ? overrides.features.po_flow !== false : true,
});

export default function SubscriptionManager({ tenant, plans, subscription, onClose, onChanged, notify }) {
  const defaultPlan = subscription?.plan_code || plans.find((p) => p.code === 'RESTO')?.code || plans[0]?.code || '';
  const [planCode, setPlanCode] = useState(defaultPlan);
  const [state, setState] = useState(subscription?.state || 'TRIAL');
  const [trialDate, setTrialDate] = useState('');
  const [periodDate, setPeriodDate] = useState(subscription?.period_end || '');
  const [note, setNote] = useState('');
  const [pay, setPay] = useState({ amount: '', paidAt: wibDateString(), months: '1', method: 'TRANSFER', reference: '' });
  const [payments, setPayments] = useState([]);
  const [overrides, setOverrides] = useState(toOverrideForm(subscription?.limit_overrides));
  const [busy, setBusy] = useState(false);

  const planByCode = useMemo(() => Object.fromEntries(plans.map((p) => [p.code, p])), [plans]);
  const effective = effectiveSubscriptionState(subscription, tenant.status);
  const daysLeft = subscriptionDaysLeft(subscription);
  const isCustom = subscription?.plan_code === 'CUSTOM';

  const loadPayments = useCallback(async () => {
    try {
      setPayments(await api.getSubscriptionPayments(tenant.id));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [tenant.id, notify]);

  useEffect(() => { loadPayments(); }, [loadPayments]);

  useEffect(() => {
    if (!subscription) return;
    setPlanCode(subscription.plan_code);
    setState(subscription.state);
    setPeriodDate(subscription.period_end || '');
    setOverrides(toOverrideForm(subscription.limit_overrides));
  }, [subscription]);

  // Menjalankan satu aksi RPC: kunci tombol selama berjalan, lalu segarkan data induk dan riwayat pembayaran.
  const run = async (action) => {
    if (busy) return null;
    setBusy(true);
    try {
      const result = await action();
      await onChanged();
      await loadPayments();
      return result;
    } catch (err) {
      notify(err.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const savePlan = async (e) => {
    e.preventDefault();
    if (subscription && subscription.plan_code !== planCode) {
      const ok = await confirmAction({
        title: 'Ubah paket tenant',
        message: `Paket ${tenant.company_name} diubah dari ${planByCode[subscription.plan_code]?.name || subscription.plan_code} ke ${planByCode[planCode]?.name || planCode}. Turun paket tidak menghapus data. Lanjutkan?`,
        confirmLabel: 'Ubah paket',
      });
      if (!ok) return;
    }
    const trialEndsAt = state === 'TRIAL' && trialDate ? new Date(`${trialDate}T23:59:59+07:00`).toISOString() : null;
    const periodEnd = state === 'ACTIVE' && periodDate ? periodDate : null;
    const result = await run(() => api.setTenantPlan({
      tenantId: tenant.id, plan: planCode, state, trialEndsAt, periodEnd, note: note.trim() || null,
    }));
    if (result) {
      setNote('');
      notify(`Paket ${planByCode[planCode]?.name || planCode} disimpan (${SUBSCRIPTION_STATE_LABEL[result.effective_state] || result.effective_state}).`, 'success');
    }
  };

  const savePayment = async (e) => {
    e.preventDefault();
    const amount = Number(pay.amount);
    const months = Number(pay.months);
    if (!Number.isInteger(amount) || amount <= 0) { notify('Nominal harus bilangan bulat rupiah lebih dari 0.', 'error'); return; }
    if (!Number.isInteger(months) || months < 1 || months > 36) { notify('Jumlah bulan harus 1 sampai 36.', 'error'); return; }
    const result = await run(() => api.recordSubscriptionPayment({
      tenantId: tenant.id, amount, paidAt: pay.paidAt, months, method: pay.method, reference: pay.reference.trim() || null,
    }));
    if (result) {
      setPay({ ...pay, amount: '', reference: '' });
      notify(`Pembayaran ${formatRupiah(amount)} dicatat. Periode berakhir ${result.period_end}.`, 'success');
    }
  };

  const voidPayment = async (payment) => {
    const reason = await promptAction({
      title: 'Batalkan pembayaran',
      message: `Pembayaran ${formatRupiah(payment.amount_idr)} tanggal ${payment.paid_at} akan dibatalkan dan akhir periode dihitung ulang. Tulis alasan pembatalan:`,
      placeholder: 'Alasan (wajib)',
      required: true,
      confirmLabel: 'Batalkan pembayaran',
      tone: 'danger',
    });
    if (!reason) return;
    const result = await run(() => api.voidSubscriptionPayment(payment.id, reason));
    if (result) notify(`Pembayaran dibatalkan. Akhir periode sekarang ${result.period_end || 'tidak ada'}.`, 'success');
  };

  const saveOverrides = async (clear = false) => {
    const body = {};
    if (!clear) {
      for (const { key, label } of LIMIT_FIELDS) {
        const raw = overrides[key].trim();
        if (raw === '') continue;
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 0) { notify(`${label} harus bilangan bulat 0 atau lebih.`, 'error'); return; }
        body[key] = n;
      }
      if (overrides.pos_soft_buffer_pct.trim() !== '') {
        const n = Number(overrides.pos_soft_buffer_pct);
        if (!Number.isInteger(n) || n < 0 || n > 100) { notify('Buffer kasir harus bilangan bulat 0 sampai 100.', 'error'); return; }
        body.pos_soft_buffer_pct = n;
      }
      if (!overrides.central_ibt || !overrides.po_flow) body.features = { central_ibt: overrides.central_ibt, po_flow: overrides.po_flow };
    }
    const result = await run(() => api.setLimitOverrides(tenant.id, body));
    if (result) notify(clear ? 'Override dikosongkan.' : 'Override batas disimpan.', 'success');
  };

  const tone = STATE_TONE[effective];
  const fieldId = (name) => `sub-${name}`;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,25,23,0.35)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
      <div role="dialog" aria-modal="true" aria-label={`Langganan ${tenant.company_name}`} style={{ ...glassCardStyle, width: '100%', maxWidth: '760px', maxHeight: '90vh', overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <div>
            <h4 style={{ margin: 0, color: colors.primary, fontWeight: 800, fontSize: '1.05rem', letterSpacing: '-0.02em' }}>Langganan: {tenant.company_name}</h4>
            <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: colors.textSecondary }}>@{tenant.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup" style={{ background: 'none', border: 'none', cursor: 'pointer', color: colors.textMuted, padding: '4px' }}><X size={18} /></button>
        </div>

        <section aria-label="Ringkasan langganan" style={sectionStyle}>
          {subscription ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center', fontSize: '0.8rem' }}>
              <strong style={{ fontSize: '0.95rem' }}>{planByCode[subscription.plan_code]?.name || subscription.plan_code}</strong>
              <span data-testid="effective-state" style={{ padding: '2px 8px', borderRadius: '4px', fontWeight: 700, fontSize: '0.72rem', background: tone.bg, color: tone.fg }}>
                {SUBSCRIPTION_STATE_LABEL[effective]}
              </span>
              {subscription.state === 'TRIAL' && <span>Uji coba sampai {String(subscription.trial_ends_at).slice(0, 10)}</span>}
              {subscription.state === 'ACTIVE' && (subscription.period_end ? <span>Periode sampai {subscription.period_end}</span> : <span>Tanpa akhir periode</span>)}
              {daysLeft != null && <span>{daysLeft >= 0 ? `${daysLeft} hari lagi` : `lewat ${-daysLeft} hari`}</span>}
              <span>Masa tenggang {subscription.grace_days} hari</span>
              {subscription.note && <span style={{ color: colors.textMuted }}>Catatan: {subscription.note}</span>}
            </div>
          ) : (
            <div style={{ fontSize: '0.8rem', color: colors.warning }}>
              Belum ada langganan. Tenant ini berjalan tanpa batas (seperti sebelum fitur paket) sampai paketnya disetel di bawah.
            </div>
          )}
          {tenant.status !== 'active' && (
            <div style={{ fontSize: '0.75rem', color: colors.danger }}>Akun tenant berstatus nonaktif. Pembayaran tidak membukanya; gunakan tombol Aktifkan di daftar tenant.</div>
          )}
        </section>

        <form onSubmit={savePlan} aria-label="Setel paket" style={sectionStyle}>
          <strong style={{ fontSize: '0.8rem' }}>Setel paket</strong>
          <div style={gridStyle}>
            <div>
              <label htmlFor={fieldId('plan')} style={labelStyle}>Paket</label>
              <select id={fieldId('plan')} value={planCode} onChange={(e) => setPlanCode(e.target.value)} style={inputStyle}>
                {plans.map((p) => <option key={p.code} value={p.code}>{p.name} ({planPriceLabel(p)})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={fieldId('state')} style={labelStyle}>Status</label>
              <select id={fieldId('state')} value={state} onChange={(e) => setState(e.target.value)} style={inputStyle}>
                <option value="TRIAL">Uji coba</option>
                <option value="ACTIVE">Aktif</option>
              </select>
            </div>
            {state === 'TRIAL' ? (
              <div>
                <label htmlFor={fieldId('trial')} style={labelStyle}>Akhir uji coba</label>
                <input id={fieldId('trial')} type="date" value={trialDate} onChange={(e) => setTrialDate(e.target.value)} style={inputStyle} />
                <small style={{ color: colors.textMuted, fontSize: '0.65rem' }}>Kosong = 14 hari dari sekarang.</small>
              </div>
            ) : (
              <div>
                <label htmlFor={fieldId('period')} style={labelStyle}>Akhir periode</label>
                <input id={fieldId('period')} type="date" value={periodDate} onChange={(e) => setPeriodDate(e.target.value)} style={inputStyle} />
                <small style={{ color: colors.textMuted, fontSize: '0.65rem' }}>Kosong = tanpa akhir periode.</small>
              </div>
            )}
          </div>
          <div>
            <label htmlFor={fieldId('note')} style={labelStyle}>Catatan</label>
            <input id={fieldId('note')} type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} style={inputStyle} placeholder="Opsional, tersimpan di riwayat audit" />
          </div>
          <button type="submit" disabled={busy || !planCode} style={primaryBtn(busy || !planCode)}>Simpan paket</button>
        </form>

        <form onSubmit={savePayment} aria-label="Catat pembayaran" style={sectionStyle}>
          <strong style={{ fontSize: '0.8rem' }}>Catat pembayaran manual</strong>
          {!subscription && <small style={{ color: colors.warning }}>Setel paket terlebih dahulu sebelum mencatat pembayaran.</small>}
          <div style={gridStyle}>
            <div>
              <label htmlFor={fieldId('amount')} style={labelStyle}>Nominal (Rp)</label>
              <input id={fieldId('amount')} type="number" min="1" step="1" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} style={inputStyle} required />
            </div>
            <div>
              <label htmlFor={fieldId('paid')} style={labelStyle}>Tanggal bayar</label>
              <input id={fieldId('paid')} type="date" max={wibDateString()} value={pay.paidAt} onChange={(e) => setPay({ ...pay, paidAt: e.target.value })} style={inputStyle} required />
            </div>
            <div>
              <label htmlFor={fieldId('months')} style={labelStyle}>Jumlah bulan</label>
              <input id={fieldId('months')} type="number" min="1" max="36" step="1" value={pay.months} onChange={(e) => setPay({ ...pay, months: e.target.value })} style={inputStyle} required />
            </div>
            <div>
              <label htmlFor={fieldId('method')} style={labelStyle}>Metode</label>
              <select id={fieldId('method')} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} style={inputStyle}>
                {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={fieldId('reference')} style={labelStyle}>Referensi</label>
            <input id={fieldId('reference')} type="text" maxLength={120} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} style={inputStyle} placeholder="Nomor transfer atau catatan bukti (opsional)" />
          </div>
          <button type="submit" disabled={busy || !subscription} style={primaryBtn(busy || !subscription)}>Catat pembayaran</button>
        </form>

        <section aria-label="Riwayat pembayaran" style={sectionStyle}>
          <strong style={{ fontSize: '0.8rem' }}>Riwayat pembayaran</strong>
          {payments.length === 0 ? (
            <small style={{ color: colors.textMuted }}>Belum ada pembayaran tercatat.</small>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: colors.textSecondary }}>
                  <th style={{ padding: '4px 6px' }}>Tanggal</th><th style={{ padding: '4px 6px' }}>Nominal</th><th style={{ padding: '4px 6px' }}>Periode</th>
                  <th style={{ padding: '4px 6px' }}>Metode</th><th style={{ padding: '4px 6px' }}>Referensi</th><th style={{ padding: '4px 6px' }}>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} style={{ borderTop: `1px solid ${colors.borderLight}`, opacity: p.voided_at ? 0.55 : 1 }}>
                    <td style={{ padding: '4px 6px' }}>{p.paid_at}</td>
                    <td style={{ padding: '4px 6px' }}>{formatRupiah(p.amount_idr)}</td>
                    <td style={{ padding: '4px 6px' }}>{p.period_start} s/d {p.period_end}</td>
                    <td style={{ padding: '4px 6px' }}>{PAYMENT_METHODS.find((m) => m.value === p.method)?.label || p.method}</td>
                    <td style={{ padding: '4px 6px' }}>{p.reference_note || '-'}</td>
                    <td style={{ padding: '4px 6px' }}>{p.voided_at ? `Dibatalkan: ${p.void_reason}` : 'Berlaku'}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>
                      {!p.voided_at && (
                        <button type="button" disabled={busy} onClick={() => voidPayment(p)} style={{ background: colors.dangerGlow, color: colors.danger, border: 'none', borderRadius: '6px', padding: '3px 8px', fontSize: '0.7rem', fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer' }}>
                          Batalkan
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {isCustom && (
          <section aria-label="Override batas Custom" style={sectionStyle}>
            <strong style={{ fontSize: '0.8rem' }}>Override batas (khusus paket Custom)</strong>
            <small style={{ color: colors.textMuted }}>Kolom kosong = tanpa batas. Menyimpan mengganti seluruh override sebelumnya.</small>
            <div style={gridStyle}>
              {LIMIT_FIELDS.map(({ key, label }) => (
                <div key={key}>
                  <label htmlFor={fieldId(key)} style={labelStyle}>{label}</label>
                  <input id={fieldId(key)} type="number" min="0" step="1" value={overrides[key]} onChange={(e) => setOverrides({ ...overrides, [key]: e.target.value })} style={inputStyle} />
                </div>
              ))}
              <div>
                <label htmlFor={fieldId('buffer')} style={labelStyle}>Buffer kasir (%)</label>
                <input id={fieldId('buffer')} type="number" min="0" max="100" step="1" value={overrides.pos_soft_buffer_pct} onChange={(e) => setOverrides({ ...overrides, pos_soft_buffer_pct: e.target.value })} style={inputStyle} placeholder="10" />
              </div>
            </div>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.78rem' }}>
              <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input type="checkbox" checked={overrides.central_ibt} onChange={(e) => setOverrides({ ...overrides, central_ibt: e.target.checked })} /> Central dan transfer antar cabang
              </label>
              <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input type="checkbox" checked={overrides.po_flow} onChange={(e) => setOverrides({ ...overrides, po_flow: e.target.checked })} /> Alur PO
              </label>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" disabled={busy} onClick={() => saveOverrides(false)} style={primaryBtn(busy)}>Simpan override</button>
              <button type="button" disabled={busy} onClick={() => saveOverrides(true)} style={{ ...primaryBtn(busy), background: 'transparent', color: colors.textSecondary, border: `1px solid ${colors.border}` }}>Kosongkan override</button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
