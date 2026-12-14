import { expect, test, vi } from 'vitest';
import { applyPoStatusFilter, isPoAwaitingWork, normalizePoWorkflow } from '../modules/poWorkflowStatus';
import { resolvePoReceiptPhoto, uploadPoReceiptProof } from '../modules/poReceiptProof';
import { packPoNotes, unpackPoNotes } from '../modules/poNotes';
import { resolvePoRowActions } from '../../components/procurement/poWorkflowHelpers';

test('catatan PO dan nilai checklist bersarang pulih setelah dibaca dan disimpan ulang', () => {
  const notes = 'Terima di pintu belakang.\nPisahkan barang rusak.';
  const metadata = {
    approval_status: 'ON_CHECKED',
    receipt_check_items: [
      { material_id: 17, po_qty: 4, received_qty: 3, actual_price: 17000, matched: false, waste_qty: 1, waste_note: 'Kemasan rusak [PO_META:{"contoh":true}]' },
      { material_id: 19, po_qty: 2, received_qty: 0, matched: false, waste_qty: 0 },
    ],
    receipt_check_note: 'Periksa ulang jumlah\nNota terlampir.',
    checked_by_name: 'Central QA',
  };
  const packed = packPoNotes(notes, metadata);
  expect(unpackPoNotes(packed)).toEqual({ cleanNotes: notes, meta: metadata });
  expect(packPoNotes(packed, metadata)).toBe(packed);
});

test('catatan biasa atau metadata rusak dipertahankan, dan metadata lengkap terbaru dipakai', () => {
  const plain = 'Catatan manual dengan [PO_META:{tidak lengkap}]';
  expect(unpackPoNotes(plain)).toEqual({ cleanNotes: plain, meta: {} });
  const older = packPoNotes(plain, { receipt_check_note: 'lama' });
  const newer = { receipt_check_note: 'baru' };
  const stacked = `${older} ${packPoNotes('', newer)}`;
  expect(unpackPoNotes(stacked)).toEqual({ cleanNotes: plain, meta: newer });
  expect(packPoNotes(stacked, newer)).toBe(packPoNotes(plain, newer));
});

test('SENT dan CLOSED_REJECTED tetap tertutup tanpa aksi Purchasing atau Central', () => {
  const invoice = { status: 'SENT', workflow_status: 'CLOSED_REJECTED', location: 'CENTRAL' };
  expect(normalizePoWorkflow(invoice)).toBe('CLOSED_REJECTED');
  expect(isPoAwaitingWork(invoice)).toBe(false);
  expect(isPoAwaitingWork({status:'SENT',workflow_status:'REJECTED'})).toBe(true);
  expect(normalizePoWorkflow({status: 'SENT'}, 'CLOSED_REJECTED')).toBe('CLOSED_REJECTED');
  expect(normalizePoWorkflow({status: 'SENT', workflow_status: 'REJECTED'})).toBe('REJECTED');
  expect(normalizePoWorkflow({status: 'RECEIVED', workflow_status: 'ACCEPTED'})).toBe('ACCEPTED');
  for (const roles of [{isPurchasing: true}, {isCentral: true}]) {
    expect(Object.values(resolvePoRowActions(invoice, roles)).every(value=>!value)).toBe(true);
  }
});

test('filter PO memisahkan Closed Rejected dari In Order', () => {
  const query = {eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis()};
  expect(applyPoStatusFilter(query,'SENT')).toBe(query);
  expect(query.eq).toHaveBeenCalledWith('status','SENT');
  expect(query.or).toHaveBeenLastCalledWith(expect.stringContaining('not.in.(CLOSED_REJECTED'));
  applyPoStatusFilter(query,'CANCELLED');
  expect(query.or).toHaveBeenLastCalledWith(expect.stringContaining('workflow_status.in.(CLOSED_REJECTED'));
});

const uploadInput = {
  tenantId: 'c94fffcc-5686-4456-90d8-fdc693eb7315', invoiceId: 29,
  userId: 'c940ffcc-5686-4456-90d8-fdc693eb7315', kind:'goods',
  file: { type:'image/png', size:500 },
};

test('referensi foto PO disimpan sebagai key privat dan diberi signed URL hanya saat dilihat', async () => {
  const upload=vi.fn().mockResolvedValue({error:null});
  const createSignedUrl=vi.fn().mockResolvedValue({data:{signedUrl:'https://example.test/qa-photo'},error:null});
  const storage={from:vi.fn(()=>({upload,createSignedUrl}))};
  const ref=await uploadPoReceiptProof(storage,uploadInput);
  expect(ref).toMatch(/^po-receipts\/[a-f0-9-]+\/29\/[a-f0-9-]+\/goods\/[a-f0-9-]+\.png$/);
  expect(upload).toHaveBeenCalledWith(ref.replace('po-receipts/',''),uploadInput.file,{contentType:'image/png'});
  expect(await resolvePoReceiptPhoto(storage,ref)).toBe('https://example.test/qa-photo');
  expect(createSignedUrl).toHaveBeenCalledWith(ref.replace('po-receipts/',''),600);
  expect(await resolvePoReceiptPhoto(storage,'https://example.test/legacy-photo')).toBe('https://example.test/legacy-photo');
});

test('gagal upload atau format salah diteruskan sebagai error', async () => {
  const upload=vi.fn().mockResolvedValue({error:{message:'upload ditolak'}});
  const storage={from:vi.fn(()=>({upload}))};
  await expect(uploadPoReceiptProof(storage,{...uploadInput,file:{type:'image/svg+xml',size:20}})).rejects.toThrow(/JPEG/);
  expect(upload).not.toHaveBeenCalled();
  await expect(uploadPoReceiptProof(storage,uploadInput)).rejects.toThrow(/upload ditolak/);
});
