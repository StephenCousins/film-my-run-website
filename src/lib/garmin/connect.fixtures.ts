/**
 * An in-memory stand-in for the Prisma calls the Garmin code makes, for tests only:
 * `vi.mock('@/lib/db', async () => ({ prisma: (await import('./connect.fixtures')).fakePrisma() }))`.
 * Supports equality, `in`, `lt`, `gte` and `not` in where, `select`, `orderBy` and `take`.
 */
type Row = Record<string, any>;
type Where = Record<string, any>;

const OPS = ['in', 'lt', 'gte', 'not'];
const isOp = (c: unknown) => !!c && typeof c === 'object' && !(c instanceof Date) && !Array.isArray(c) && Object.keys(c).every((k) => OPS.includes(k));

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    const v = row[k];
    if (!isOp(cond)) return v === cond || (v instanceof Date && cond instanceof Date && v.getTime() === cond.getTime());
    if ('in' in cond && !cond.in.includes(v)) return false;
    if ('lt' in cond && !(v < cond.lt)) return false;
    if ('gte' in cond && !(v >= cond.gte)) return false;
    if ('not' in cond && v === cond.not) return false;
    return true;
  });
}

/** `{ summary_type_summary_id: { a, b } }` → `{ a, b }`. */
const flat = (where: Where) => {
  const [k, v] = Object.entries(where)[0] ?? [];
  return k && k.includes('_') && !isOp(v) && v && typeof v === 'object' && !(v instanceof Date) ? (v as Where) : where;
};

const pick = (row: Row, select?: Record<string, boolean>) =>
  select ? Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]])) : { ...row };

function sortRows(rows: Row[], orderBy?: Record<string, 'asc' | 'desc'> | Record<string, 'asc' | 'desc'>[]) {
  const keys = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []).flatMap((o) => Object.entries(o));
  return [...rows].sort((a, b) => {
    for (const [k, dir] of keys) {
      if (a[k] < b[k]) return dir === 'asc' ? -1 : 1;
      if (a[k] > b[k]) return dir === 'asc' ? 1 : -1;
    }
    return 0;
  });
}

function table(defaults: () => Row = () => ({}), opts: { autoId?: boolean; updatedAt?: boolean } = {}) {
  const rows: Row[] = [];
  let nextId = 1;
  const create = async ({ data }: { data: Row }) => {
    const row = { ...defaults(), ...(opts.autoId ? { id: nextId++ } : {}), ...data, ...(opts.updatedAt ? { updated_at: new Date() } : {}) };
    rows.push(row);
    return { ...row };
  };
  const apply = (row: Row, data: Row) => Object.assign(row, data, opts.updatedAt ? { updated_at: new Date() } : {});
  return {
    rows,
    create,
    findFirst: async ({ where }: { where?: Where } = {}) => rows.find((r) => matches(r, where)) ?? null,
    findMany: async ({ where, select, orderBy, take }: { where?: Where; select?: Record<string, boolean>; orderBy?: any; take?: number } = {}) =>
      sortRows(rows.filter((r) => matches(r, where)), orderBy).slice(0, take ?? Infinity).map((r) => pick(r, select)),
    upsert: async ({ where, create: c, update }: { where: Where; create: Row; update: Row }) => {
      const row = rows.find((r) => matches(r, flat(where)));
      return row ? { ...apply(row, update) } : create({ data: c });
    },
    update: async ({ where, data }: { where: Where; data: Row }) => {
      const row = rows.find((r) => matches(r, where));
      if (!row) throw new Error('P2025: record not found');
      return { ...apply(row, data) };
    },
    updateMany: async ({ where, data }: { where: Where; data: Row }) => {
      const hit = rows.filter((r) => matches(r, where));
      hit.forEach((r) => apply(r, data));
      return { count: hit.length };
    },
    delete: async ({ where }: { where: Where }) => {
      const i = rows.findIndex((r) => matches(r, where));
      if (i < 0) throw new Error('P2025: record not found');
      return rows.splice(i, 1)[0];
    },
    deleteMany: async ({ where }: { where?: Where } = {}) => {
      let count = 0;
      for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], where)) (rows.splice(i, 1), count++);
      return { count };
    },
  };
}

export function fakePrisma() {
  const db = {
    garmin_oauth_states: table(() => ({ created_at: new Date() })),
    garmin_connections: table(
      () => ({ access_token: null, refresh_token: null, access_token_expires_at: null, refresh_token_expires_at: null, scopes: null, permissions: [], status: 'connected', connected_at: new Date(), disconnected_at: null }),
      { autoId: true, updatedAt: true }
    ),
    garmin_push_events: table(() => ({ summary_id: null, calendar_date: null, start_time_in_seconds: null, received_at: new Date() }), { autoId: true }),
    accounts: table(() => ({ type: 'oauth', scope: null }), { autoId: true }),
    garmin_activities: table(() => ({ created_at: new Date() }), { autoId: true }),
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    reset() {
      for (const t of [db.garmin_oauth_states, db.garmin_connections, db.garmin_push_events, db.accounts, db.garmin_activities]) t.rows.length = 0;
    },
  };
  return db;
}

export type FakePrisma = ReturnType<typeof fakePrisma>;
