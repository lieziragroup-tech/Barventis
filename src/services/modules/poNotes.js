const PO_META_PREFIX = '[PO_META:{';

function readTrailingMetadata(notes) {
  if (!notes.endsWith('}]')) return null;

  let start = notes.lastIndexOf(PO_META_PREFIX);
  while (start !== -1) {
    const json = notes.slice(start + PO_META_PREFIX.length - 1, -1);
    try {
      return { start, meta: JSON.parse(json) };
    } catch {
      // A checklist value can contain the same text as the opening marker.
      start = start === 0 ? -1 : notes.lastIndexOf(PO_META_PREFIX, start - 1);
    }
  }

  return null;
}

export function unpackPoNotes(rawNotes) {
  const notes = String(rawNotes ?? '');
  let cleanNotes = notes.trimEnd();
  let metadata = readTrailingMetadata(cleanNotes);
  if (!metadata) return { cleanNotes: notes, meta: {} };

  const meta = metadata.meta;
  do {
    cleanNotes = cleanNotes.slice(0, metadata.start).trimEnd();
    metadata = readTrailingMetadata(cleanNotes);
  } while (metadata);

  return { cleanNotes: cleanNotes.trim(), meta };
}

export function packPoNotes(notes, metadata) {
  const { cleanNotes } = unpackPoNotes(notes);
  const compactMeta = Object.fromEntries(Object.entries(metadata || {}).filter(([, value]) => (
    value !== undefined && value !== null && value !== ''
  )));
  return `${cleanNotes.trim()} [PO_META:${JSON.stringify(compactMeta)}]`.trim();
}
