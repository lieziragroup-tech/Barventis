export function mergeWasteRowsById(currentRows, fetchedRows) {
  const knownIds = new Set(currentRows.map(row => row.id));
  const additions = [];

  for (const row of fetchedRows) {
    if (!row.id || knownIds.has(row.id)) continue;
    knownIds.add(row.id);
    additions.push(row);
  }

  return additions.length ? [...currentRows, ...additions] : currentRows;
}
