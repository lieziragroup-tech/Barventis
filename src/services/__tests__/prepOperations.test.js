import { describe, expect, it } from 'vitest';
import { buildPrepPayload, prepBatchHistory, prepOutputMeasurement, prepYield } from '../modules/prepOperations';

const raw = { id: 1, name: 'Kelapa', unit: 'pck', full_pack: 'pck = 1000 gr' };
const flesh = { id: 2, name: 'Daging', unit: 'kg' };
const juice = { id: 3, name: 'Air kelapa', unit: 'L' };
const form = {
  date: '2026-10-21', source: { material: raw, qty: 1, unit: 'pck' },
  residueQty: 0, residueUnit: 'gr', kind: 'TRIMMING',
};

describe('preparation measurements and server request', () => {
  it('preserves kg versus mL independently and has no mixed-axis yield', () => {
    const outputs = [prepOutputMeasurement(juice, 400, 'ml')];
    expect(prepYield(form.source, outputs)).toBeNull();
    expect(buildPrepPayload({ ...form, outputs, residueQty: 60 })).toMatchObject({
      source_material_id: 1, source_qty: 1, source_unit: 'pck',
      outputs: [{ material_id: 3, qty: 400, unit: 'ml', expiry_date: null }],
      residue_qty: 60, residue_unit: 'gr',
    });
  });

  it('compares kg and gram through a compatible source pack and validates split dimensions', () => {
    const outputs = [
      prepOutputMeasurement(flesh, 0.4, 'kg'),
      prepOutputMeasurement(null, 350, 'gr', null, 'Serabut kelapa'),
    ];
    expect(prepYield(form.source, outputs)).toEqual({ percent: 75, remaining: 250, unit: 'gr' });
    expect(buildPrepPayload({ ...form, kind: 'SPLIT', outputs }).outputs[1]).toMatchObject({
      material_id: null, new_material_name: 'Serabut kelapa', qty: 350, unit: 'gr',
    });
    const mixed = [outputs[0], prepOutputMeasurement(juice, 600, 'ml')];
    expect(() => buildPrepPayload({ ...form, kind: 'SPLIT', outputs: mixed })).toThrow(/satu satuan ukur/);
  });

  it('rejects missing material, duplicate material, and required expiry', () => {
    expect(() => buildPrepPayload({ ...form, outputs: [prepOutputMeasurement(null, 1, 'kg')] })).toThrow(/terdaftar/);
    expect(() => buildPrepPayload({ ...form, outputs: Array(2).fill(prepOutputMeasurement(flesh, 0.2, 'kg')) }))
      .toThrow(/harus berbeda/);
    const tracked = { ...flesh, expiry_tracking_enabled: true };
    expect(() => buildPrepPayload({ ...form, outputs: [prepOutputMeasurement(tracked, 0.2, 'kg')] })).toThrow(/kedaluwarsa/);
  });

  it('reads the original measurement and exact stock posting from durable history separately', () => {
    const row = { id: 55, batch_number: 'QA-BATCH', prep_data: {
      kind: 'TRIMMING', date: form.date, material_name: 'Kelapa', actor_name: 'QA',
      request_payload: { source_qty: 1000, source_unit: 'gr', outputs: [{ material_id: 3, qty: 400, unit: 'ml' }] },
      result: { yield_pct: null, outputs: [{ material_id: 3, material_name: 'Air kelapa', stock_qty: '0.4', stock_unit: 'L' }] },
    } };
    expect(prepBatchHistory(row)).toMatchObject({
      sourceName: 'Kelapa', sourceQty: 1000, sourceUnit: 'gr', yieldPercent: null,
      outputs: [{ name: 'Air kelapa', qty: 400, unit: 'ml', stockQty: '0.4', stockUnit: 'L' }],
    });
  });
});
