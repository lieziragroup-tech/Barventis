// Tiruan PostgREST yang memotong setiap respons di 1.000 baris tanpa error, seperti server asli.
// Urutan baris diputar tiap query: pembacaan per halaman tanpa urutan unik akan kehilangan baris.
export const MAX_ROWS = 1000;

const compare = (a, b) => (a === b ? 0 : (a ?? '') < (b ?? '') ? -1 : 1);

export function createCappedSupabase({ tables = {}, rpcs = {} } = {}) {
  let executions = 0;
  const inserted = [];

  const builder = (source) => {
    const filters = [];
    const orders = [];
    let slice = null;
    let single = false;
    let head = false;
    let wantCount = false;

    const run = () => {
      executions += 1;
      const rows = source();
      const shift = rows.length ? (executions * 7) % rows.length : 0;
      let result = [...rows.slice(shift), ...rows.slice(0, shift)].filter(row => filters.every(test => test(row)));
      result.sort((a, b) => {
        for (const [column, direction] of orders) {
          const diff = compare(a[column], b[column]) * direction;
          if (diff) return diff;
        }
        return 0;
      });
      const count = wantCount ? result.length : null;
      if (slice) result = result.slice(slice[0], slice[1] + 1);
      result = result.slice(0, MAX_ROWS);
      // Seperti PostgREST: single/maybeSingle menolak lebih dari satu baris.
      if (single && result.length > 1) return { data: null, error: { code: 'PGRST116', message: 'multiple rows returned' }, count };
      if (single) return { data: result[0] ?? null, error: null, count };
      return { data: head ? null : result, error: null, count };
    };

    const where = (test) => { filters.push(test); return query; };
    const query = {
      select: (_columns, options) => { head = Boolean(options?.head); wantCount = Boolean(options?.count); return query; },
      eq: (c, v) => where(row => row[c] === v),
      neq: (c, v) => where(row => row[c] !== v),
      gt: (c, v) => where(row => row[c] > v),
      gte: (c, v) => where(row => row[c] >= v),
      lt: (c, v) => where(row => row[c] < v),
      lte: (c, v) => where(row => row[c] <= v),
      in: (c, values) => where(row => values.includes(row[c])),
      or: () => query,
      not: () => query,
      ilike: () => query,
      order: (column, options = {}) => { orders.push([column, options.ascending === false ? -1 : 1]); return query; },
      limit: (n) => { slice = [0, n - 1]; return query; },
      range: (from, to) => { slice = [from, to]; return query; },
      single: () => { single = true; return query; },
      maybeSingle: () => { single = true; return query; },
      then: (resolve, reject) => Promise.resolve().then(run).then(resolve, reject),
    };
    return query;
  };

  const from = (table) => ({
    ...builder(() => tables[table] || []),
    insert: (payload) => {
      const rows = (Array.isArray(payload) ? payload : [payload]).map((row, i) => ({ id: inserted.length + i + 1, ...row }));
      inserted.push(...rows.map(row => ({ table, row })));
      return builder(() => rows);
    },
  });

  const uploads = [];
  return {
    inserted,
    uploads,
    from,
    unscopedFrom: from,
    rpc: (name, args) => builder(() => (rpcs[name] ? rpcs[name](args) : [])),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }),
      getUser: async () => ({ data: { user: { id: 'user-1' } } }),
    },
    storage: {
      from: () => ({
        upload: async (path, blob) => { uploads.push({ path, blob }); return { data: { path }, error: null }; },
        remove: async () => ({ error: null }),
      }),
    },
  };
}
