import React from 'react';

export const CHART_COLORS = {
  revenue: '#0F766E',
  expenseNormal: '#475569',
  expenseOver: '#D97706',
  profitPositive: '#059669',
  profitNegative: '#DC2626',
  grid: '#E2E8F0',
  zeroLine: '#94A3B8',
  axisText: '#475569',
  series: ['#0F766E', '#2563EB', '#D97706', '#475569', '#059669', '#DC2626']
};

// McCabe-safe pure formatters (V(G) <= 5)
export function formatAxisShortRp(val) {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}jt`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
  return `${sign}${Math.round(abs)}`;
}

export function formatBarLabelRp(val) {
  const num = Number(val) || 0;
  if (num === 0) return 'Rp 0';
  return `Rp ${formatAxisShortRp(num)}`;
}

export function formatFullRp(val) {
  const num = Number(val) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}Rp ${Math.abs(Math.round(num)).toLocaleString('id-ID')}`;
}

export function ModernChartTooltip({ active, payload, label, suffix = '' }) {
  if (!active || !Array.isArray(payload) || payload.length === 0) return null;
  const item = payload[0];
  const rawVal = Number(item?.value) || 0;
  const displayVal = suffix ? `${rawVal.toFixed(1)}${suffix}` : formatFullRp(rawVal);
  const dotColor = item?.payload?.fill || item?.color || CHART_COLORS.revenue;

  return (
    <div
      style={{
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '10px',
        padding: '10px 14px',
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
        minWidth: '170px'
      }}
    >
      <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748B', marginBottom: '4px' }}>
        {label || item?.name}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ width: '9px', height: '9px', borderRadius: '999px', background: dotColor, display: 'inline-block' }} />
        <span style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
          {displayVal}
        </span>
      </div>
      {item?.payload?.hint && (
        <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px' }}>
          {item.payload.hint}
        </div>
      )}
    </div>
  );
}
