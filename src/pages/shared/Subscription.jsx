// Halaman "Langganan" untuk Owner (TP-4): paket, masa berlaku, pemakaian terhadap batas, dan fitur paket.
// Semua angka berasal dari get_my_entitlements_v1 lewat useEntitlements; halaman ini tidak menghitung ulang batas.
import { useEffect } from 'react';
import { AlertTriangle, Check, Minus, RefreshCw } from 'lucide-react';
import { useEntitlements } from '../../hooks/useEntitlements';
import { buildMeters, describeValidity, FEATURE_DEFS } from '../../services/planView';
import { SUBSCRIPTION_STATE_LABEL } from '../../services/planState';
import './subscription.css';

const STATE_TONE = { TRIAL: 'info', ACTIVE: 'ok', GRACE: 'warn', SUSPENDED: 'danger' };
const RESOURCE_NAME = {
  branches: 'cabang aktif',
  users: 'akun aktif',
  recipes: 'resep',
  materials: 'bahan baku',
  pos_orders: 'transaksi kasir hari ini',
};

function Meter({ meter }) {
  const valueText = meter.used === null ? '-' : String(meter.used);
  const limitText = meter.hasLimit ? String(meter.limit) : 'Tanpa batas';
  const summary = meter.hasLimit ? `${valueText} dari ${limitText}` : `${valueText} (${limitText.toLowerCase()})`;
  return (
    <li className="subscription__meter" data-tone={meter.tone} data-testid={`meter-${meter.key}`}>
      <div className="subscription__meter-head">
        <span className="subscription__meter-label">{meter.label}</span>
        {meter.status && <span className="subscription__chip" data-tone={meter.tone}>{meter.status}</span>}
      </div>
      <p className="subscription__meter-value">
        <strong>{valueText}</strong>
        <span>{meter.hasLimit ? ` dari ${limitText}` : ` (${limitText.toLowerCase()})`}</span>
      </p>
      {meter.hasLimit && meter.pct !== null && (
        <div
          className="subscription__bar"
          role="progressbar"
          aria-label={meter.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={meter.pct}
          aria-valuetext={summary}
        >
          <span style={{ width: `${meter.pct}%` }} />
        </div>
      )}
      {meter.hardCap !== null && meter.hardCap > meter.limit && (
        <p className="subscription__hint">Kelonggaran sampai {meter.hardCap} transaksi per hari, lalu transaksi baru ditolak sampai pukul 00.00 WIB.</p>
      )}
    </li>
  );
}

export default function Subscription() {
  const { entitlements: ent, loading, refreshing, error, refresh } = useEntitlements();

  // Angka dimuat ulang tiap halaman dibuka, supaya pemakaian tidak basi dari sesi yang lama terbuka.
  useEffect(() => { void refresh(); }, [refresh]);

  if (loading) return <div className="subscription glass-card subscription__panel" role="status">Memuat paket langganan...</div>;

  if (!ent) {
    return (
      <div className="subscription">
        <section className="glass-card subscription__panel" role="alert">
          <h2>Paket Anda</h2>
          <p>Data paket belum dapat dimuat{error?.message ? `: ${error.message}` : ''}. Menu dan fitur Anda tidak berubah.</p>
          <button type="button" className="btn btn-secondary" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw size={16} aria-hidden="true" /> Coba lagi
          </button>
        </section>
      </div>
    );
  }

  if (!ent.has_subscription) {
    return (
      <div className="subscription">
        <section className="glass-card subscription__panel">
          <h2>Paket Anda</h2>
          <p>Akun restoran ini belum terhubung ke paket langganan. Hubungi admin Barventis untuk mengaturnya.</p>
        </section>
      </div>
    );
  }

  const meters = buildMeters(ent);
  const over = Array.isArray(ent.over_limit) ? ent.over_limit : [];
  const stateLabel = SUBSCRIPTION_STATE_LABEL[ent.state] || ent.state;

  return (
    <div className="subscription">
      <section className="glass-card subscription__panel subscription__summary" aria-label="Ringkasan paket">
        <div className="subscription__summary-main">
          <h2>Paket Anda</h2>
          <p className="subscription__plan">
            Paket <strong>{ent.plan_name || ent.plan_code}</strong>
            <span className="subscription__chip" data-tone={STATE_TONE[ent.state] || 'info'} data-testid="state-chip">{stateLabel}</span>
          </p>
          <p className="subscription__validity" data-testid="validity">{describeValidity(ent)}</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void refresh()} disabled={refreshing}>
          <RefreshCw size={16} aria-hidden="true" /> {refreshing ? 'Memuat...' : 'Muat ulang'}
        </button>
      </section>

      {ent.state === 'SUSPENDED' && (
        <p className="subscription__notice" data-tone="danger" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>Langganan ditangguhkan, jadi data baru belum dapat ditambahkan. Data yang ada tetap aman. Hubungi admin Barventis untuk mengaktifkan kembali.</span>
        </p>
      )}

      {over.length > 0 && (
        <p className="subscription__notice" data-tone="warn" role="status" data-testid="over-limit">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            Pemakaian melebihi batas paket pada {over.map((o) => `${RESOURCE_NAME[o.resource] || o.resource} (${o.current} dari ${o.limit})`).join(', ')}.
            Data yang ada tetap aman, tetapi data baru di sumber tersebut ditolak sampai pemakaian turun atau paket dinaikkan.
          </span>
        </p>
      )}

      {ent.enforcement_enabled !== true && (
        <p className="subscription__notice" data-tone="info" role="note" data-testid="enforcement-off">
          <span>Batas paket belum diberlakukan oleh sistem. Angka di bawah hanya untuk pemantauan.</span>
        </p>
      )}

      <section className="glass-card subscription__panel" aria-label="Pemakaian paket">
        <h3>Pemakaian</h3>
        <ul className="subscription__meters">
          {meters.map((meter) => <Meter key={meter.key} meter={meter} />)}
        </ul>
      </section>

      <section className="glass-card subscription__panel" aria-label="Fitur paket">
        <h3>Fitur</h3>
        <ul className="subscription__features">
          {FEATURE_DEFS.map((feature) => {
            const included = ent.features?.[feature.key] === true;
            return (
              <li key={feature.key} data-included={included} data-testid={`feature-${feature.key}`}>
                {included ? <Check size={16} aria-hidden="true" /> : <Minus size={16} aria-hidden="true" />}
                <span>{feature.label}</span>
                <span className="subscription__feature-state">{included ? 'Termasuk' : 'Tidak termasuk'}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="subscription__contact">Untuk memperpanjang, menaikkan paket, atau menanyakan tagihan, hubungi admin Barventis.</p>
    </div>
  );
}
