import React, { useEffect, useState, useCallback } from 'react';
import { BarChart, Bar, Cell, LabelList, ReferenceLine, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { CHART_COLORS, formatAxisShortRp, formatBarLabelRp, ModernChartTooltip } from '../shared/ChartDesignSystem';
import { Calendar, Building2, FileCheck2, AlertTriangle, ArrowUpRight } from 'lucide-react';
import { beritaAcaraService, costControlAdjustmentService } from '../../services/modules/stakeholderV4Service';

// Pure McCabe-safe helpers (V(G) <= 6)
export function computeOwnerProfitSummary(revenue, actualExpense, theoreticalCogs) {
  const rev = Math.max(0, Number(revenue) || 0);
  const exp = Math.max(0, Number(actualExpense) || 0);
  const theo = Math.max(0, Number(theoreticalCogs) || 0);
  const netProfit = rev - exp;
  const profitMarginPct = rev > 0 ? (netProfit / rev) * 100 : 0;
  const costRatioPct = rev > 0 ? (exp / rev) * 100 : 0;
  const varianceAmount = exp - theo;
  return { rev, exp, theo, netProfit, profitMarginPct, costRatioPct, varianceAmount };
}

export function buildProfitComparisonSeries(summary) {
  const isOverSpend = summary.exp > summary.rev && summary.rev > 0;
  const isLoss = summary.netProfit < 0;
  return [
    {
      label: 'Omzet (ESB)',
      nilai: Math.round(summary.rev),
      fill: CHART_COLORS.revenue,
      hint: 'Total penjualan dari file ESB Head Bar'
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

function OwnerKpiStrip({ summary }) {
  const profitColor = summary.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700';
  const varColor = summary.varianceAmount <= 0 ? 'text-emerald-700' : 'text-amber-700';
  const varLabel = summary.varianceAmount > 0 ? 'Pemakaian di atas teoritis' : 'Dalam batas wajar';
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div className="glass-card p-5">
        <div className="text-sm font-semibold text-[var(--text-muted)]">Omzet (ESB)</div>
        <div className="text-2xl sm:text-[26px] font-extrabold text-[var(--text-primary)] mt-1.5 tabular-nums">{formatRpCompact(summary.rev)}</div>
        <div className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1.5">Sumber: Upload Head Bar</div>
      </div>
      <div className="glass-card p-5">
        <div className="text-sm font-semibold text-[var(--text-muted)]">Pengeluaran Aktual</div>
        <div className="text-2xl sm:text-[26px] font-extrabold text-[var(--text-primary)] mt-1.5 tabular-nums">{formatRpCompact(summary.exp)}</div>
        <div className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1.5">Rasio biaya: <strong>{summary.costRatioPct.toFixed(1)}%</strong></div>
      </div>
      <div className="glass-card p-5">
        <div className="text-sm font-semibold text-[var(--text-muted)]">Estimasi Keuntungan</div>
        <div className={`text-2xl sm:text-[26px] font-extrabold mt-1.5 tabular-nums ${profitColor}`}>{formatRpCompact(summary.netProfit)}</div>
        <div className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1.5">Margin: <strong>{summary.profitMarginPct.toFixed(1)}%</strong></div>
      </div>
      <div className="glass-card p-5">
        <div className="text-sm font-semibold text-[var(--text-muted)]">Selisih Aktual vs COGS ESB</div>
        <div className={`text-2xl sm:text-[26px] font-extrabold mt-1.5 tabular-nums ${varColor}`}>{formatRpCompact(summary.varianceAmount)}</div>
        <div className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1.5">{varLabel}</div>
      </div>
    </div>
  );
}

function HeadBarNotesCard({ varianceNotes }) {
  return (
    <div className="glass-card p-6 lg:col-span-5 flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)] m-0 inline-flex items-center gap-2">
          <AlertTriangle size={18} className="text-amber-600" /> Catatan Selisih Head Bar
        </h3>
        <span className="text-sm font-semibold text-[var(--text-muted)]">{varianceNotes.length}</span>
      </div>
      {varianceNotes.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)] m-0 py-8 text-center">Belum ada catatan selisih untuk periode ini.</p>
      ) : (
        <div className="flex flex-col gap-3 max-h-[250px] overflow-y-auto">
          {varianceNotes.map((item) => (
            <div key={item.id} className="p-3.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[var(--text-primary)]">{item.title}</span>
                <span className="text-xs text-[var(--text-muted)]">{item.date}</span>
              </div>
              {item.notes && <p className="text-sm text-[var(--text-secondary)] mt-1.5 mb-0">{item.notes}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BranchScopeSwitcher({ canSwitchBranch, branches, activeBranch, branchScope, setBranchScope, onSwitchBranch }) {
  if (!canSwitchBranch || branches.length <= 1) return null;
  const selectedVal = branchScope === 'ALL' ? 'ALL' : String(activeBranch?.id || '');

  const handleSelectBranch = (val) => {
    if (val === 'ALL') {
      setBranchScope('ALL');
      return;
    }
    setBranchScope('ACTIVE');
    if (typeof onSwitchBranch === 'function' && val && val !== String(activeBranch?.id || '')) {
      onSwitchBranch(val);
    }
  };

  return (
    <div className="flex items-center gap-2.5 w-full sm:w-auto">
      <Building2 size={18} className="text-[var(--accent)] shrink-0" />
      <select
        aria-label="Pilih Cabang"
        className="form-control w-full sm:w-[220px] text-sm font-semibold"
        style={{ minHeight: '42px', padding: '8px 12px' }}
        value={selectedVal}
        onChange={(e) => handleSelectBranch(e.target.value)}
      >
        <option value="ALL">Semua Cabang ({branches.length})</option>
        {branches.map((b) => (
          <option key={b.id} value={String(b.id)}>Cabang {b.name}</option>
        ))}
      </select>
    </div>
  );
}

export default function OwnerExecutiveDashboard({
  period,
  setPeriod,
  periodOptions = [],
  branches = [],
  activeBranch,
  branchScope,
  setBranchScope,
  canSwitchBranch,
  onSwitchBranch,
  revenueEsb = 0,
  actualExpense = 0,
  theoreticalCogs = 0,
  wasteLoss = 0,
  onNavigate
}) {
  const [pendingBaCount, setPendingBaCount] = useState(0);
  const [varianceNotes, setVarianceNotes] = useState([]);

  const targetBranchId = branchScope === 'ALL' ? null : (activeBranch?.id || null);
  const summary = computeOwnerProfitSummary(revenueEsb, actualExpense + wasteLoss, theoreticalCogs);
  const chartData = buildProfitComparisonSeries(summary);

  const loadExecutiveData = useCallback(async () => {
    try {
      const snap = await fetchExecutiveSnapshot(period, targetBranchId);
      setPendingBaCount(snap.pendingBaCount);
      setVarianceNotes(snap.varianceNotes);
    } catch {
      setPendingBaCount(0);
      setVarianceNotes([]);
    }
  }, [period, targetBranchId]);

  useEffect(() => { loadExecutiveData(); }, [loadExecutiveData]);

  const baNotice = pendingBaCount > 0
    ? `${pendingBaCount} dokumen dari Head Bar menunggu persetujuan Anda (Setujui, Edit, atau Tolak).`
    : 'Tidak ada Berita Acara yang menunggu persetujuan pada periode ini.';

  return (
    <div className="fade-in flex flex-col gap-6">
      <div className="glass-card p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3">
          <Calendar size={18} className="text-[var(--accent)] shrink-0" />
          <select className="form-control sm:w-[210px] text-sm font-semibold" style={{ minHeight: '42px', padding: '8px 12px' }} value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periodOptions.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
        </div>
        <BranchScopeSwitcher canSwitchBranch={canSwitchBranch} branches={branches} activeBranch={activeBranch} branchScope={branchScope} setBranchScope={setBranchScope} onSwitchBranch={onSwitchBranch} />
      </div>

      <OwnerKpiStrip summary={summary} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="glass-card p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 mb-5">
            <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)] m-0">Keuntungan vs Pengeluaran</h3>
            <button type="button" onClick={() => onNavigate('/dashboard/cost-report')} className="text-sm font-semibold text-[var(--accent)] inline-flex items-center gap-1 cursor-pointer bg-transparent border-0">
              Buka Cost Control <ArrowUpRight size={16} />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 mb-4 text-xs font-semibold text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: CHART_COLORS.revenue }} /> Omzet</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: summary.exp > summary.rev ? CHART_COLORS.expenseOver : CHART_COLORS.expenseNormal }} /> Pengeluaran</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: summary.netProfit < 0 ? CHART_COLORS.profitNegative : CHART_COLORS.profitPositive }} /> {summary.netProfit < 0 ? 'Rugi' : 'Laba'}</span>
          </div>
          <div style={{ width: '100%', height: 285 }}>
            <ResponsiveContainer>
              <BarChart data={chartData} margin={{ top: 26, right: 16, left: 4, bottom: 8 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 13, fill: '#1E293B', fontWeight: 600 }} dy={6} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748B' }} tickFormatter={formatAxisShortRp} width={54} />
                <ReferenceLine y={0} stroke={CHART_COLORS.zeroLine} strokeWidth={1.5} />
                <Tooltip cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }} content={<ModernChartTooltip />} />
                <Bar dataKey="nilai" radius={[8, 8, 8, 8]} maxBarSize={68}>
                  {chartData.map((entry) => (
                    <Cell key={entry.label} fill={entry.fill} />
                  ))}
                  <LabelList dataKey="nilai" position="top" formatter={formatBarLabelRp} style={{ fontSize: 12, fontWeight: 700, fill: '#0F172A' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <HeadBarNotesCard varianceNotes={varianceNotes} />
      </div>

      <div className="glass-card p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <FileCheck2 size={22} className="text-[var(--accent)] shrink-0 mt-0.5" />
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)] m-0">Berita Acara Waste &amp; Breakage</h3>
            <p className="text-sm text-[var(--text-secondary)] mt-1 mb-0">{baNotice}</p>
          </div>
        </div>
        <button type="button" onClick={() => onNavigate('/dashboard/excel-berita-acara')} className="btn btn-primary text-sm px-5 min-h-[44px] inline-flex items-center justify-center gap-1.5 shrink-0">
          Tinjau Berita Acara <ArrowUpRight size={16} />
        </button>
      </div>
    </div>
  );
}
