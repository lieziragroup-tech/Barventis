// @vitest-environment jsdom
// F-26: Dashboard Central menampilkan PO CLOSED_REJECTED sebagai "Requested" (temuan Codex, P1).
// Penyebab: getWorkflowStatusVisual tidak mengenal CLOSED_REJECTED, ACCEPTED, dan ON_CHECKED sehingga
// semuanya jatuh ke label bawaan "Requested", padahal layar PO Central memakai PO_STATUS_BADGE_META.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getWorkflowStatusVisual } from '../../services/modules/roleBoundaryUtils';
import { PO_STATUS_BADGE_META } from '../procurement/poWorkflowHelpers';
import { CentralDashboardView } from '../dashboard/RoleOperationalDashboards';
import { StatusPill } from '../dashboard/DashboardPrimitives';

afterEach(() => cleanup());

describe('F-26: label status PO di dashboard sama maknanya dengan layar PO', () => {
  it('CLOSED_REJECTED tampil "Selesai (Rejected)", bukan "Requested"', () => {
    const vis = getWorkflowStatusVisual('CLOSED_REJECTED');
    expect(vis.label).toBe(PO_STATUS_BADGE_META.CLOSED_REJECTED.label);
    expect(vis.label).not.toBe('Requested');
  });

  it('ACCEPTED dan ON_CHECKED punya label sendiri, bukan "Requested"', () => {
    expect(getWorkflowStatusVisual('ACCEPTED').label).toBe(PO_STATUS_BADGE_META.ACCEPTED.label);
    expect(getWorkflowStatusVisual('ON_CHECKED').label).toBe(PO_STATUS_BADGE_META.ON_CHECKED.label);
  });

  it('PO ditolak (REJECTED dan CLOSED_REJECTED) memakai warna merah yang sama', () => {
    expect(getWorkflowStatusVisual('CLOSED_REJECTED').color).toBe(getWorkflowStatusVisual('REJECTED').color);
  });

  it('penjaga kesamaan: hanya REQUESTED dan DRAFT yang boleh berlabel "Requested"', () => {
    const jatuhKeBawaan = Object.keys(PO_STATUS_BADGE_META).filter(
      (code) => !['REQUESTED', 'DRAFT'].includes(code) && getWorkflowStatusVisual(code).label === 'Requested'
    );
    expect(jatuhKeBawaan).toEqual([]);
  });

  it('status kosong atau tak dikenal tetap "Requested" (perilaku lama dipertahankan)', () => {
    expect(getWorkflowStatusVisual(undefined).label).toBe('Requested');
    expect(getWorkflowStatusVisual('STATUS_BARU_TAK_DIKENAL').label).toBe('Requested');
  });

  it('status yang sudah benar tidak berubah', () => {
    expect(getWorkflowStatusVisual('COMPLETED').label).toBe('Completed');
    expect(getWorkflowStatusVisual('REJECTED').label).toBe('Rejected');
    expect(getWorkflowStatusVisual('SENT').label).toBe('In Order');
    expect(getWorkflowStatusVisual('CANCELED').label).toBe('Canceled');
  });

  it('StatusPill merender teks "Selesai (Rejected)" untuk CLOSED_REJECTED', () => {
    render(<StatusPill status="CLOSED_REJECTED" />);
    expect(screen.getByText('Selesai (Rejected)')).toBeTruthy();
    expect(screen.queryByText('Requested')).toBeNull();
  });
});

describe('F-26: baris PO di Dashboard Central', () => {
  const po = (id, no, workflow_status, status = 'SENT') => ({
    id, invoice_no: no, date: '2026-12-20', supplier: 'Supplier QA', status, workflow_status,
    location: 'CENTRAL', items: [{ qty: 1 }],
  });

  it('PO CLOSED_REJECTED tampil "Selesai (Rejected)" dan tidak dihitung antrean', () => {
    const rejected = po('a', 'INV-REJ-001', 'CLOSED_REJECTED');
    const aktif = po('b', 'INV-AKT-002', 'IN_ORDER');
    render(
      <MemoryRouter>
        <CentralDashboardView
          period="2026-12" setPeriod={() => {}} periodOptions={[{ value: '2026-12', label: 'Desember 2026' }]}
          periodLabel="Desember 2026" loadingRoleData={false} navigate={() => {}}
          centralLowStockItems={[]}
          centralMetrics={{
            centralPos: [rejected, aktif], pendingCentralPos: [aktif], inboundSources: [], destinations: [], pendingRequests: [],
            totalInboundCount: 0, totalInboundQty: 0, totalOutboundCount: 0, totalOutboundQty: 0,
          }}
        />
      </MemoryRouter>
    );
    const rowRejected = screen.getByText('INV-REJ-001').closest('tr');
    expect(within(rowRejected).getByText('Selesai (Rejected)')).toBeTruthy();
    expect(within(rowRejected).queryByText('Requested')).toBeNull();
    const rowAktif = screen.getByText('INV-AKT-002').closest('tr');
    expect(within(rowAktif).getByText('In Order')).toBeTruthy();
  });
});
