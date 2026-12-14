const BUCKET = 'po-receipts';
const MIME_EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 6 * 1024 * 1024;

export async function uploadPoReceiptProof(storage, { tenantId, userId, invoiceId, kind, file }) {
  const extension = MIME_EXTENSION[file?.type];
  if (!extension || !file.size || file.size > MAX_BYTES) {
    throw new Error('Foto harus berupa JPEG, PNG, atau WebP dengan ukuran maksimal 6 MB.');
  }
  if (!tenantId || !userId || !/^\d+$/.test(String(invoiceId)) || !['goods', 'delivery_note'].includes(kind)) {
    throw new Error('Identitas PO atau pengunggah bukti belum valid.');
  }
  const name = `${tenantId}/${invoiceId}/${userId}/${kind}/${crypto.randomUUID()}.${extension}`;
  const { error } = await storage.from(BUCKET).upload(name, file, { contentType: file.type });
  if (error) throw new Error('Gagal mengunggah foto bukti PO: ' + error.message);
  return `${BUCKET}/${name}`;
}

export function isPrivatePoReceiptReference(reference) {
  return Boolean(reference?.startsWith(`${BUCKET}/`));
}

export async function resolvePoReceiptPhoto(storage, reference) {
  const prefix = `${BUCKET}/`;
  if (!isPrivatePoReceiptReference(reference)) return reference || '';
  const { data, error } = await storage.from(BUCKET).createSignedUrl(reference.slice(prefix.length), 600);
  if (error) throw new Error('Gagal membuka foto bukti PO: ' + error.message);
  return data.signedUrl;
}
