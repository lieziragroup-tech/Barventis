import { useEffect, useState } from 'react';
import { ArrowRight, FileCheck2 } from 'lucide-react';
import { beritaAcaraService, costControlAdjustmentService } from '../../services/modules/stakeholderV4Service';
import { CalmKpiCard, FocalActionBanner, SectionHeader } from './DashboardPrimitives';

// Pure McCabe-safe helpers (V(G) <= 6)
export function computeOwnerProfitSummary(revenue, actualExpense, theoreticalCogs) {
  const rev = Math.max(0, Number(revenue) || 0);
  const exp = Math.max(0, Number(actualExpense) || 0);
  const theo = theoreticalCogs == null ? null : Math.max(0, Number(theoreticalCogs) || 0);
  const netProfit = rev - exp;
  const profitMarginPct = rev > 0 ? (netProfit / rev) * 100 : 0;
  const costRatioPct = rev > 0 ? (exp / rev) * 100 : 0;
  const varianceAmount = theo == null ? null : exp - theo;
  return { rev, exp, theo, netProfit, profitMarginPct, costRatioPct, varianceAmount };
}

export function formatRpCompact(val) {
  const num = Number(val) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}Rp ${Math.abs(Math.round(num)).toLocaleString('id-ID')}`;
}

async function fetchExecutiveSnapshot(period, branchId) {
  const [docs, adjs] = await Promise.all([
    beritaAcaraService.listByPeriod(period, branchId),
    costControlAdjustmentService.listByPeriod(period, branchId)
  ]);
  const pendingBaCount = (Array.isArray(docs) ? docs : []).filter(
    d => !['APPROVED', 'REJECTED'].includes(String(d.status || '').toUpperCase())
  ).length;
  const varianceNotes = (adjs || []).filter(a => String(a.type || '').toUpperCase() === 'VARIANCE_NOTE');
  return { pendingBaCount, varianceNotes };
}

// Satu kalimat jawaban di atas layar. Tanpa data penjualan, hasilnya belum bisa disebut rugi.
function describeResult(summary, { loading, unavailable }) {
  if (loading) return { tone: 'neutral', title: 'Menghitung hasil periode ini…' };
  if (unavailable) {
    return {
      tone: 'warning',
      title: 'Angka belum bisa dimuat',
      description: <span role="alert">Ringkasan keuangan Semua Cabang gagal dimuat.</span>,
    };
  }
  if (summary.rev <= 0) {
    if (summary.exp <= 0) return { tone: 'neutral', title: 'Belum ada data periode ini' };
    return {
      tone: 'warning',
      title: 'Belum ada data penjualan',
      description: `Pengeluaran sudah ${formatRpCompact(summary.exp)}. Untung atau rugi terlihat setelah data penjualan masuk.`,
    };
  }
  const loss = summary.netProfit < 0;
  return {
    tone: loss ? 'danger' : 'success',
    title: `Perkiraan ${loss ? 'rugi' : 'untung'} ${formatRpCompact(Math.abs(summary.netProfit))}`,
    description: `Penjualan dikurangi pengeluaran. Margin ${summary.profitMarginPct.toFixed(1)}%.`,
  };
}

function describeVariance(summary) {
  if (summary.rev <= 0) return { value: 'Belum ada', detail: 'Menunggu data penjualan', tone: 'neutral' };
  if (summary.theo == null) return { value: 'Tidak tersedia', detail: 'Belum ada hitungan resep', tone: 'neutral' };
  const over = summary.varianceAmount > 0;
  return {
    value: formatRpCompact(summary.varianceAmount),
    detail: over ? 'Lebih boros dari hitungan resep' : 'Tidak lebih boros dari resep',
    tone: over ? 'warning' : 'neutral',
  };
}

function OwnerSummary({ summary, loading, unavailable, allBranches, pendingDocs, onNavigate }) {
  const ready = !loading && !unavailable;
  const placeholder = loading ? { value: 'Memuat…' } : { value: 'Tidak tersedia' };
  const variance = ready ? describeVariance(summary) : placeholder;
  const costAction = {
    label: 'Lihat rincian biaya',
    icon: <ArrowRight size={15} aria-hidden="true" />,
    onClick: () => onNavigate('/dashboard/cost-report'),
  };
  const documentAction = {
    label: `Periksa Berita Acara (${pendingDocs})`,
    icon: <FileCheck2 size={15} aria-hidden="true" />,
    onClick: () => onNavigate('/dashboard/excel-berita-acara'),
  };

  return (
    <section aria-label="Ringkasan keuangan Owner">
      <div data-tour="dash-focal-banner">
        <FocalActionBanner
          {...describeResult(summary, { loading, unavailable })}
          primaryAction={pendingDocs > 0 ? documentAction : costAction}
          secondaryActions={pendingDocs > 0 ? [costAction] : []}
        />
      </div>
      <div className="kpi-grid" data-tour="dash-kpi-grid">
        <CalmKpiCard
          label="Penjualan"
          value={ready ? formatRpCompact(summary.rev) : placeholder.value}
          subtext={allBranches ? 'Tercatat di semua cabang' : 'Dari file penjualan ESB'}
        />
        <CalmKpiCard
          label="Pengeluaran"
          value={ready ? formatRpCompact(summary.exp) : placeholder.value}
          subtext={ready && summary.rev > 0 ? `${summary.costRatioPct.toFixed(1)}% dari penjualan` : 'Biaya bahan periode ini'}
        />
        <CalmKpiCard label="Selisih dari resep" value={variance.value} subtext={variance.detail} tone={variance.tone} />
      </div>
    </section>
  );
}

function BranchScopeSwitcher({ canSwitchBranch, branches, activeBranch, branchScope, setBranchScope, onSwitchBranch }) {
  if (!canSwitchBranch || branches.length <= 1) return null;
  const selected = branchScope === 'ALL' ? 'ALL' : String(activeBranch?.id || '');

  function handleSelectBranch(value) {
    if (value === 'ALL') {
      setBranchScope('ALL');
      return;
    }
    setBranchScope('ACTIVE');
    if (value && value !== String(activeBranch?.id || '')) onSwitchBranch?.(value);
  }

  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)]">
      Cabang
      <select className="form-control w-[200px] text-sm font-semibold" value={selected} onChange={(event) => handleSelectBranch(event.target.value)}>
        <option value="ALL">Semua Cabang ({branches.length})</option>
        {branches.map((branch) => <option key={branch.id} value={String(branch.id)}>{branch.name}</option>)}
      </select>
    </label>
  );
}

// Kotak ini hanya muncul bila ada isinya atau ada yang gagal dimuat.
function HeadBarNotes({ snapshot }) {
  if (snapshot?.error) {
    return (
      <div className="glass-card p-5">
        <p role="alert" className="m-0 text-sm text-[var(--danger-text)]">Berita Acara dan catatan gagal dimuat.</p>
      </div>
    );
  }
  if (!snapshot?.varianceNotes.length) return null;

  return (
    <div className="glass-card p-5">
      <SectionHeader title="Catatan dari Head Bar" />
      <ul className="m-0 list-none divide-y divide-[var(--border)] p-0">
        {snapshot.varianceNotes.map((item) => (
          <li key={item.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-[var(--text-primary)]">{item.title}</span>
              <span className="text-xs text-[var(--text-secondary)]">{item.date}</span>
            </div>
            {item.notes && <p className="mb-0 mt-1 whitespace-pre-line text-sm text-[var(--text-secondary)]">{item.notes}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function OwnerExecutiveDashboard({
  period, setPeriod, periodOptions = [], branches = [], activeBranch, branchScope, setBranchScope,
  canSwitchBranch, onSwitchBranch, revenueEsb = 0, actualExpense = 0, theoreticalCogs = 0,
  wasteLoss = 0, loadingMetrics = false, metricsUnavailable = false, onNavigate,
}) {
  const [snapshot, setSnapshot] = useState(null);
  const targetBranchId = branchScope === 'ALL' ? null : (activeBranch?.id || null);
  const snapshotKey = `${period}:${targetBranchId || ''}`;
  const scopedSnapshot = snapshot?.key === snapshotKey ? snapshot : null;
  const summary = computeOwnerProfitSummary(revenueEsb, actualExpense + wasteLoss, theoreticalCogs);

  useEffect(() => {
    let active = true;
    fetchExecutiveSnapshot(period, targetBranchId)
      .then((data) => { if (active) setSnapshot({ ...data, key: snapshotKey }); })
      .catch(() => { if (active) setSnapshot({ error: true, key: snapshotKey }); });
    return () => { active = false; };
  }, [period, targetBranchId, snapshotKey]);

  return (
    <div className="fade-in space-y-5">
      <div data-tour="dash-period-branch" className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)]">
          Periode
          <select className="form-control w-[200px] text-sm font-semibold" value={period} onChange={(event) => setPeriod(event.target.value)}>
            {periodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <BranchScopeSwitcher
          canSwitchBranch={canSwitchBranch} branches={branches} activeBranch={activeBranch}
          branchScope={branchScope} setBranchScope={setBranchScope} onSwitchBranch={onSwitchBranch}
        />
      </div>
      <OwnerSummary
        summary={summary}
        loading={loadingMetrics}
        unavailable={metricsUnavailable}
        allBranches={branchScope === 'ALL'}
        pendingDocs={scopedSnapshot?.pendingBaCount || 0}
        onNavigate={onNavigate}
      />
      <HeadBarNotes snapshot={scopedSnapshot} />
    </div>
  );
}
