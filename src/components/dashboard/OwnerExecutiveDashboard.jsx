import React, { useEffect, useState, useCallback } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Calendar, Check, X, FileCheck2, AlertTriangle, ArrowUpRight } from 'lucide-react';
import { beritaAcaraService, costControlAdjustmentService } from '../../services/modules/stakeholderV4Service';

// Pure McCabe-safe helpers (V(G) <= 5)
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
  return [
    { label: 'Omzet (ESB)', nilai: Math.round(summary.rev) },
    { label: 'Pengeluaran Aktual', nilai: Math.round(summary.exp) },
    { label: 'Estimasi Laba', nilai: Math.round(summary.netProfit) }
  ];
}

export function formatRpCompact(val) {
  const num = Number(val) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}Rp ${Math.abs(Math.round(num)).toLocaleString('id-ID')}`;
}

function getBaStatusLabel(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'APPROVED') return 'Disetujui';
  if (s === 'REJECTED') return 'Ditolak';
  return 'Menunggu Konfirmasi';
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
  revenueEsb = 0,
  actualExpense = 0,
  theoreticalCogs = 0,
  wasteLoss = 0,
  onNavigate
}) {
  const [baDocs, setBaDocs] = useState([]);
  const [varianceNotes, setVarianceNotes] = useState([]);
  const [noteByBaId, setNoteByBaId] = useState({});
  const [busyBaId, setBusyBaId] = useState(null);
  const [feedback, setFeedback] = useState('');

  const targetBranchId = branchScope === 'ALL' ? null : (activeBranch?.id || null);
  const summary = computeOwnerProfitSummary(revenueEsb, actualExpense + wasteLoss, theoreticalCogs);
  const chartData = buildProfitComparisonSeries(summary);

  const loadExecutiveData = useCallback(async () => {
    try {
      const [docs, adjs] = await Promise.all([
        beritaAcaraService.listByPeriod(period, targetBranchId),
        costControlAdjustmentService.listByPeriod(period, targetBranchId)
      ]);
      setBaDocs(Array.isArray(docs) ? docs : []);
      const notesOnly = (adjs || []).filter(a => String(a.type || '').toUpperCase() === 'VARIANCE_NOTE');
      setVarianceNotes(notesOnly);
    } catch {
      setBaDocs([]);
      setVarianceNotes([]);
    }
  }, [period, targetBranchId]);

  useEffect(() => {
    loadExecutiveData();
  }, [loadExecutiveData]);

  const handleConfirmBa = async (docId, decision) => {
    setBusyBaId(docId);
    setFeedback('');
    try {
      await beritaAcaraService.confirmByOwner(docId, decision, noteByBaId[docId] || '');
      setFeedback(decision === 'APPROVED' ? 'Berita Acara disetujui.' : 'Berita Acara ditolak.');
      await loadExecutiveData();
    } catch (err) {
      setFeedback(`Gagal menyimpan konfirmasi: ${err.message}`);
    } finally {
      setBusyBaId(null);
    }
  };

  const pendingBaList = baDocs.filter(d => !['APPROVED', 'REJECTED'].includes(String(d.status || '').toUpperCase()));

  return (
    <div className="fade-in flex flex-col gap-5">
      {/* Header Filter Bar (Minimalist) */}
      <div className="glass-card p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Calendar size={16} className="text-[var(--accent)] shrink-0" />
          <select
            className="form-control sm:w-[180px]"
            style={{ padding: '7px 12px', fontSize: '0.85rem', fontWeight: 600 }}
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {periodOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        {canSwitchBranch && branches.length > 1 && (
          <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setBranchScope('ACTIVE')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                branchScope === 'ACTIVE' ? 'bg-white text-[var(--accent)] shadow-xs' : 'text-[var(--text-secondary)]'
              }`}
            >
              {activeBranch?.name || 'Cabang Aktif'}
            </button>
            <button
              type="button"
              onClick={() => setBranchScope('ALL')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                branchScope === 'ALL' ? 'bg-white text-[var(--accent)] shadow-xs' : 'text-[var(--text-secondary)]'
              }`}
            >
              Semua Cabang ({branches.length})
            </button>
          </div>
        )}
      </div>

      {/* 4 KPI Inti: Keuntungan vs Pengeluaran */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-card p-4">
          <div className="text-xs font-semibold text-[var(--text-muted)]">Omzet (ESB)</div>
          <div className="text-xl font-extrabold text-[var(--text-primary)] mt-1">{formatRpCompact(summary.rev)}</div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">Sumber: Upload Head Bar</div>
        </div>
        <div className="glass-card p-4">
          <div className="text-xs font-semibold text-[var(--text-muted)]">Pengeluaran Aktual</div>
          <div className="text-xl font-extrabold text-[var(--text-primary)] mt-1">{formatRpCompact(summary.exp)}</div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">Rasio biaya: {summary.costRatioPct.toFixed(1)}%</div>
        </div>
        <div className="glass-card p-4">
          <div className="text-xs font-semibold text-[var(--text-muted)]">Estimasi Keuntungan</div>
          <div className={`text-xl font-extrabold mt-1 ${summary.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatRpCompact(summary.netProfit)}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">Margin: {summary.profitMarginPct.toFixed(1)}%</div>
        </div>
        <div className="glass-card p-4">
          <div className="text-xs font-semibold text-[var(--text-muted)]">Selisih Aktual vs COGS ESB</div>
          <div className={`text-xl font-extrabold mt-1 ${summary.varianceAmount <= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
            {formatRpCompact(summary.varianceAmount)}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">
            {summary.varianceAmount > 0 ? 'Pemakaian di atas teoritis' : 'Dalam batas wajar'}
          </div>
        </div>
      </div>

      {/* Grafik Keuntungan vs Pengeluaran + Catatan Selisih Head Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="glass-card p-5 lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)] m-0">Perbandingan Keuntungan vs Pengeluaran</h3>
            <button
              type="button"
              onClick={() => onNavigate('/dashboard/cost-report')}
              className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 cursor-pointer bg-transparent border-0"
            >
              Analisis Biaya <ArrowUpRight size={14} />
            </button>
          </div>
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickFormatter={(v) => `${Math.round(v / 1000000)}jt`} />
                <Tooltip formatter={(val) => formatRpCompact(val)} />
                <Bar dataKey="nilai" fill="#0F766E" radius={[6, 6, 0, 0]} maxBarSize={64} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Catatan Selisih dari Head Bar */}
        <div className="glass-card p-5 lg:col-span-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--text-primary)] m-0 inline-flex items-center gap-1.5">
              <AlertTriangle size={15} className="text-amber-600" /> Catatan Selisih Head Bar
            </h3>
            <span className="text-xs text-[var(--text-muted)]">{varianceNotes.length} catatan</span>
          </div>
          {varianceNotes.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] m-0 py-6 text-center">
              Belum ada catatan selisih untuk periode ini.
            </p>
          ) : (
            <div className="flex flex-col gap-2.5 max-h-[220px] overflow-y-auto">
              {varianceNotes.map((item) => (
                <div key={item.id} className="p-3 rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">{item.title}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">{item.date}</span>
                  </div>
                  {item.notes && <p className="text-xs text-[var(--text-secondary)] mt-1 mb-0">{item.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Kotak Konfirmasi Singkat: HANYA Berita Acara Waste & Breakage */}
      <div className="glass-card p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)] m-0 inline-flex items-center gap-1.5">
            <FileCheck2 size={16} className="text-[var(--accent)]" /> Konfirmasi Berita Acara Waste &amp; Breakage
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard/excel-berita-acara')}
            className="text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 cursor-pointer bg-transparent border-0"
          >
            Lihat Arsip BA <ArrowUpRight size={14} />
          </button>
        </div>

        {feedback && <div className="text-xs font-semibold text-emerald-700 mb-3">{feedback}</div>}

        {pendingBaList.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] m-0 py-3">
            Tidak ada Berita Acara yang menunggu konfirmasi pada periode ini.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {pendingBaList.map((doc) => {
              const totalLoss = Number(doc.total_waste_amount || 0) + Number(doc.total_breakage_amount || 0);
              return (
                <div key={doc.id} className="p-3.5 rounded-xl border border-[var(--border)] flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <div className="text-xs font-bold text-[var(--text-primary)]">
                      {doc.location_division || 'Bar / Resto'} · Periode {doc.period_month}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Total Kerugian: <strong>{formatRpCompact(totalLoss)}</strong> · Pengaju: {doc.submitter_name || '-'} · Status: {getBaStatusLabel(doc.status)}
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      className="form-control text-xs"
                      style={{ padding: '6px 10px', minWidth: '180px' }}
                      placeholder="Catatan singkat (opsional)"
                      value={noteByBaId[doc.id] || ''}
                      onChange={(e) => setNoteByBaId(prev => ({ ...prev, [doc.id]: e.target.value }))}
                    />
                    <button
                      type="button"
                      disabled={busyBaId === doc.id}
                      onClick={() => handleConfirmBa(doc.id, 'APPROVED')}
                      className="btn btn-primary text-xs px-3 py-1.5 inline-flex items-center justify-center gap-1"
                    >
                      <Check size={14} /> Setuju
                    </button>
                    <button
                      type="button"
                      disabled={busyBaId === doc.id}
                      onClick={() => handleConfirmBa(doc.id, 'REJECTED')}
                      className="btn btn-secondary text-xs px-3 py-1.5 inline-flex items-center justify-center gap-1"
                    >
                      <X size={14} /> Tolak
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
