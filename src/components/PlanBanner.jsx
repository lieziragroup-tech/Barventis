// Banner paket untuk Owner (TP-4): masa tenggang, uji coba hampir habis, kuota transaksi kasir 80% dan 100%.
// Teks dan ambang ada di planView.deriveBanners (diuji); komponen ini hanya menampilkan dan mengingat yang ditutup.
import { useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { AlertTriangle, Info, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useEntitlements } from '../hooks/useEntitlements';
import { deriveBanners } from '../services/planView';

const TONE = {
  info: { bg: 'var(--info-glow)', fg: 'var(--info-text)', Icon: Info },
  warn: { bg: 'var(--warning-glow)', fg: 'var(--warning-text)', Icon: AlertTriangle },
  danger: { bg: 'var(--danger-glow)', fg: 'var(--danger-text)', Icon: AlertTriangle },
};

const storageKey = (userId) => `bv_plan_banner_dismissed_${userId}`;
const readDismissed = (userId) => {
  try { return JSON.parse(sessionStorage.getItem(storageKey(userId)) || '[]'); } catch { return []; }
};

export default function PlanBanner({ basePath = '/dashboard', enabled = true }) {
  const auth = useAuth();
  const { entitlements } = useEntitlements({ enabled });
  const userId = auth?.activeUser?.id || '';
  const [dismissed, setDismissed] = useState(() => readDismissed(userId));
  const banners = useMemo(
    () => deriveBanners(entitlements).filter((b) => !(b.dismissible && dismissed.includes(b.id))),
    [entitlements, dismissed],
  );
  if (!banners.length) return null;

  const dismiss = (id) => {
    const next = [...dismissed, id];
    setDismissed(next);
    try { sessionStorage.setItem(storageKey(userId), JSON.stringify(next)); } catch { /* penyimpanan penuh: abaikan */ }
  };

  return (
    <div data-testid="plan-banners" className="flex flex-col gap-1.5 px-3.5 pt-2 sm:px-6 md:px-7 shrink-0">
      {banners.map((banner) => {
        const tone = TONE[banner.tone] || TONE.info;
        const Icon = tone.Icon;
        return (
          <div
            key={banner.id}
            role={banner.tone === 'danger' ? 'alert' : 'status'}
            className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] px-3 py-2 text-[12.5px] leading-snug min-w-0"
            style={{ background: tone.bg, color: tone.fg }}
          >
            <Icon size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1 break-words">
              <strong className="font-semibold">{banner.title}.</strong>{' '}
              <span>{banner.text}</span>{' '}
              <NavLink to={`${basePath}/langganan`} className="font-semibold underline whitespace-nowrap" style={{ color: 'inherit' }}>
                Lihat paket
              </NavLink>
            </div>
            {banner.dismissible && (
              <button
                type="button"
                onClick={() => dismiss(banner.id)}
                aria-label="Tutup pemberitahuan"
                className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
                style={{ color: 'inherit', background: 'transparent', border: 0, cursor: 'pointer' }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
