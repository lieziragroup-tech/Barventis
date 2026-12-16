import { useEffect, useState } from 'react';
import { CHART_COLORS } from '../shared/ChartDesignSystem';
import { beritaAcaraService, costControlAdjustmentService } from '../../services/modules/stakeholderV4Service';
import { DashboardAction, DashboardMessage, DashboardMetricStrip, DashboardPanel, DashboardWorkspace } from './DashboardWorkspace';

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

export function buildProfitComparisonSeries(summary, allBranches = false) {
  const isOverSpend = summary.exp > summary.rev && summary.rev > 0;
  const isLoss = summary.netProfit < 0;
  return [
    {
      label: allBranches ? 'Omzet POS' : 'Omzet (ESB)',
      nilai: Math.round(summary.rev),
      fill: CHART_COLORS.revenue,
      hint: allBranches ? 'Total penjualan tercatat' : 'Total penjualan dari file ESB Head Bar'
    },
    {
      label: 'Pengeluaran Aktual',
      nilai: Math.round(summary.exp),
      fill: isOverSpend ? CHART_COLORS.expenseOver : CHART_COLORS.expenseNormal,
      hint: `Rasio biaya ${summary.costRatioPct.toFixed(1)}% dari omzet`
    },
    {
      label: isLoss ? 'Estimasi Rugi' : 'Estimasi Laba',
      nilai: Math.round(summary.netProfit),
      fill: isLoss ? CHART_COLORS.profitNegative : CHART_COLORS.profitPositive,
      hint: `Margin bersih ${summary.profitMarginPct.toFixed(1)}%`
    }
  ];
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

function OwnerKpiStrip({ summary, loading, unavailable, allBranches }) {
  const ready = !loading && !unavailable;
  const ratioAvailable = ready && summary.rev > 0;
  const display = (value) => {
    if (loading) return 'Memuat…';
    if (unavailable || value == null) return 'Tidak tersedia';
    return formatRpCompact(value);
  };
  const metrics = [
    { label: allBranches ? 'Omzet POS' : 'Omzet ESB', value: display(summary.rev), detail: allBranches ? 'Penjualan tercatat' : 'Penjualan dari impor ESB' },
    { label: 'Pengeluaran aktual', value: display(summary.exp), detail: ratioAvailable ? `${summary.costRatioPct.toFixed(1)}% dari omzet` : undefined },
    { label: summary.netProfit < 0 && ready ? 'Estimasi rugi' : 'Estimasi laba', value: display(summary.netProfit), tone: ready && summary.netProfit < 0 ? 'negative' : 'neutral', detail: ratioAvailable ? `Margin ${summary.profitMarginPct.toFixed(1)}%` : undefined },
    {
      label: allBranches ? 'Selisih aktual vs HPP teoretis' : 'Selisih aktual vs COGS ESB',
      value: display(summary.varianceAmount),
      tone: ready && summary.varianceAmount > 0 ? 'warning' : 'neutral',
      detail: allBranches
        ? ready && summary.theo == null ? 'Cakupan HPP teoretis belum tersedia untuk periode ini.' : undefined
        : 'Pengeluaran aktual dikurangi COGS ESB',
    },
  ];

  return <DashboardMetricStrip label="Ringkasan keuangan Owner" metrics={metrics} />;
}

function OwnerComparison({ summary, allBranches }) {
  const series = buildProfitComparisonSeries(summary, allBranches);
  const values = series.map((entry) => entry.nilai);
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const span = Math.max(maximum - minimum, 1);
  const zero = -minimum / span * 100;

  return (
    <ul className="dashboard-comparison" aria-label="Perbandingan nominal dalam rupiah">
      {series.map((entry) => (
        <li key={entry.label}>
          <div className="dashboard-comparison__amount">
            <span>{entry.label}</span>
            <strong>{formatRpCompact(entry.nilai)}</strong>
          </div>
          <div className="dashboard-comparison__track" aria-hidden="true" style={{ '--chart-zero': `${zero}%` }}>
            <div
              className="dashboard-comparison__bar"
              style={{
                width: `${Math.abs(entry.nilai) / span * 100}%`,
                left: `${(Math.min(0, entry.nilai) - minimum) / span * 100}%`,
                backgroundColor: entry.fill,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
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
    <label>
      Cabang
      <select value={selected} onChange={(event) => handleSelectBranch(event.target.value)}>
        <option value="ALL">Semua Cabang ({branches.length})</option>
        {branches.map((branch) => <option key={branch.id} value={String(branch.id)}>{branch.name}</option>)}
      </select>
    </label>
  );
}

function HeadBarNotes({ snapshot }) {
  if (!snapshot) return <DashboardMessage loading>Memuat catatan Head Bar…</DashboardMessage>;
  if (snapshot.error) return <DashboardMessage error>Catatan Head Bar gagal dimuat.</DashboardMessage>;
  if (snapshot.varianceNotes.length === 0) {
    return <DashboardMessage>Belum ada catatan selisih untuk periode ini.</DashboardMessage>;
  }

  return (
    <ul className="dashboard-notes">
      {snapshot.varianceNotes.map((item) => (
        <li key={item.id}>
          <div><strong>{item.title}</strong><span>{item.date}</span></div>
          {item.notes && <p>{item.notes}</p>}
        </li>
      ))}
    </ul>
  );
}

function OwnerDocumentStatus({ snapshot }) {
  if (!snapshot) return <DashboardMessage loading>Memuat status Berita Acara…</DashboardMessage>;
  if (snapshot.error) return <DashboardMessage error>Status Berita Acara gagal dimuat.</DashboardMessage>;

  const message = snapshot.pendingBaCount > 0
    ? `${snapshot.pendingBaCount} dokumen menunggu persetujuan.`
    : 'Tidak ada dokumen yang menunggu persetujuan pada periode ini.';

  return <DashboardMessage>{message}</DashboardMessage>;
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
  const allBranches = branchScope === 'ALL';
  const scopeLabel = allBranches ? 'Semua Cabang' : activeBranch?.name;

  useEffect(() => {
    let active = true;
    fetchExecutiveSnapshot(period, targetBranchId)
      .then((data) => { if (active) setSnapshot({ ...data, key: snapshotKey }); })
      .catch(() => { if (active) setSnapshot({ error: true, key: snapshotKey }); });
    return () => { active = false; };
  }, [period, targetBranchId, snapshotKey]);

  return (
    <DashboardWorkspace
      title="Laporan Owner"
      context={scopeLabel}
      controls={
        <>
          <label>
            Periode
            <select value={period} onChange={(event) => setPeriod(event.target.value)}>
              {periodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <BranchScopeSwitcher
            canSwitchBranch={canSwitchBranch} branches={branches} activeBranch={activeBranch}
            branchScope={branchScope} setBranchScope={setBranchScope} onSwitchBranch={onSwitchBranch}
          />
        </>
      }
      actions={<DashboardAction onClick={() => onNavigate('/dashboard/kelola-akun')}>Kelola Akun</DashboardAction>}
    >
      <OwnerKpiStrip summary={summary} loading={loadingMetrics} unavailable={metricsUnavailable} allBranches={allBranches} />
      <div className="dashboard-split dashboard-split--owner">
        <DashboardPanel
          title="Omzet, biaya, dan hasil"
          action={<DashboardAction onClick={() => onNavigate('/dashboard/cost-report')}>Buka Cost Control</DashboardAction>}
        >
          {loadingMetrics && <DashboardMessage loading>Memuat ringkasan keuangan…</DashboardMessage>}
          {metricsUnavailable && <DashboardMessage error>Ringkasan keuangan Semua Cabang gagal dimuat.</DashboardMessage>}
          {!loadingMetrics && !metricsUnavailable && <OwnerComparison summary={summary} allBranches={allBranches} />}
        </DashboardPanel>
        <div className="dashboard-report-rail">
          <DashboardPanel title="Berita Acara Waste dan Breakage">
            <OwnerDocumentStatus snapshot={scopedSnapshot} />
            <DashboardAction onClick={() => onNavigate('/dashboard/excel-berita-acara')}>Tinjau Berita Acara</DashboardAction>
          </DashboardPanel>
          <DashboardPanel title="Catatan Selisih Head Bar">
            <HeadBarNotes snapshot={scopedSnapshot} />
          </DashboardPanel>
        </div>
      </div>
    </DashboardWorkspace>
  );
}
