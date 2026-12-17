// LOCAL MODE data layer: a dependency-free, file-backed stand-in for the slice of the Supabase
// client this app uses (query builder, private file storage, auth.getUser). It lets the whole app
// run on one computer with NO Supabase account. Intended for demos and development only: data is a
// single JSON file with no concurrency control, so use real Supabase (schema.sql) for production.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

const TABLES = ['users', 'transactions', 'payment_evidence', 'risk_assessments', 'investigations', 'investigation_actions', 'alerts', 'webhook_events', 'audit_logs'];
// Mirrors the UNIQUE constraints in supabase/schema.sql.
const UNIQUE = {
  users: [['email']],
  transactions: [['paypal_order_id'], ['paypal_capture_id']],
  investigations: [['evidence_id']],
  webhook_events: [['paypal_event_id']],
  alerts: [['investigation_id', 'type']],
};
// parent.child -> foreign-key column on the parent (many-to-one embeds).
const RELATIONS = { 'investigations.payment_evidence': 'evidence_id' };
const HAS_UPDATED_AT = new Set(['transactions', 'investigations', 'alerts']);
const DEFAULTS = {
  users: () => ({ role: 'merchant' }),
  transactions: () => ({ status: 'CREATED', currency: 'USD' }),
  payment_evidence: () => ({ source: 'screenshot', corrected_by_merchant: false }),
  investigations: () => ({ status: 'OPEN', truth_checks: [] }),
  investigation_actions: () => ({ status: 'PROPOSED', payload: {} }),
  alerts: () => ({ status: 'NEW' }),
  webhook_events: () => ({ status: 'RECEIVED', attempts: 0 }),
  audit_logs: () => ({ metadata: {} }),
};
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

const NUM = /^-?\d+(\.\d+)?$/;
function compare(a, b) {
  const numeric = (typeof a === 'number' || NUM.test(String(a))) && (typeof b === 'number' || NUM.test(String(b)));
  if (numeric) return Number(a) - Number(b);
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Splits "a,b,alias:t!inner(x,y),c" at top-level commas. */
function splitColumns(spec) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of spec) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseSelect(spec) {
  const columns = [];
  const embeds = [];
  for (const part of splitColumns(spec || '*')) {
    const m = part.match(/^(?:(\w+):)?(\w+)(!inner)?\((.*)\)$/s);
    if (m) embeds.push({ alias: m[1] || m[2], table: m[2], inner: Boolean(m[3]), columns: splitColumns(m[4]) });
    else columns.push(part);
  }
  return { columns, embeds };
}

const project = (row, cols) => {
  if (!row) return null;
  if (cols.length === 0 || cols.includes('*')) return { ...row };
  const out = {};
  for (const c of cols) out[c] = row[c] ?? null;
  return out;
};

function pgError(code, message) {
  return { code, message, details: null, hint: null };
}

export function createLocalStore({ dir, publicUrl }) {
  fs.mkdirSync(dir, { recursive: true });
  const dbFile = path.join(dir, 'db.json');
  const filesDir = path.join(dir, 'files');

  let state;
  try {
    state = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  } catch {
    state = {};
  }
  for (const t of TABLES) state[t] ||= [];
  state._auth ||= {};
  state._sessions ||= {};
  state._secret ||= randomBytes(32).toString('hex');

  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    const tmp = `${dbFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, dbFile); // atomic replace so a crash can't leave a half-written file
  };
  const save = () => { timer ||= setTimeout(flush, 40); };
  for (const sig of ['exit', 'SIGINT', 'SIGTERM']) process.on(sig, () => { if (timer) flush(); if (sig !== 'exit') process.exit(0); });
  save();

  // ---------- query builder ----------
  class Query {
    constructor(table) {
      if (!TABLES.includes(table)) throw new Error(`Unknown table: ${table}`);
      this.table = table;
      this.op = 'select';
      this.spec = '*';
      this.opts = {};
      this.filters = [];
      this.sorts = [];
      this.max = null;
      this.window = null;
      this.rows = null;
      this.returning = false;
      this.shape = 'many';
      this.conflict = null;
      this.ignoreDup = false;
    }

    select(spec = '*', opts = {}) {
      this.spec = spec;
      if (this.op === 'select') this.opts = opts; else this.returning = true;
      return this;
    }
    insert(values) { this.op = 'insert'; this.rows = [].concat(values); return this; }
    update(values) { this.op = 'update'; this.values = values; return this; }
    upsert(values, { onConflict, ignoreDuplicates = false } = {}) {
      this.op = 'upsert'; this.rows = [].concat(values); this.conflict = onConflict?.split(',').map((s) => s.trim()); this.ignoreDup = ignoreDuplicates; return this;
    }
    delete() { this.op = 'delete'; return this; }

    eq(col, v) { this.filters.push({ col, test: (x) => x != null && compare(x, v) === 0 }); return this; }
    neq(col, v) { this.filters.push({ col, test: (x) => x != null && compare(x, v) !== 0 }); return this; }
    gte(col, v) { this.filters.push({ col, test: (x) => x != null && compare(x, v) >= 0 }); return this; }
    lte(col, v) { this.filters.push({ col, test: (x) => x != null && compare(x, v) <= 0 }); return this; }
    in(col, list) { this.filters.push({ col, test: (x) => x != null && list.some((v) => compare(x, v) === 0) }); return this; }
    or(expr) {
      const terms = expr.split(',').map((t) => {
        const [col, op, ...rest] = t.split('.');
        return { col, op, val: rest.join('.') };
      });
      this.filters.push({ any: terms });
      return this;
    }
    order(col, { ascending = true } = {}) { this.sorts.push({ col, dir: ascending ? 1 : -1 }); return this; }
    limit(n) { this.max = n; return this; }
    range(from, to) { this.window = [from, to]; return this; }
    single() { this.shape = 'single'; return this; }
    maybeSingle() { this.shape = 'maybe'; return this; }

    then(resolve, reject) {
      let result;
      try { result = this.run(); } catch (err) { return Promise.reject(err).then(resolve, reject); }
      return Promise.resolve(result).then(resolve, reject);
    }

    matches(row, embedded) {
      return this.filters.every((f) => {
        const value = (col) => (col.includes('.') ? embedded?.[col.split('.')[0]]?.[col.split('.')[1]] : row[col]);
        if (f.any) {
          return f.any.some((t) => {
            const v = value(t.col);
            return v != null && (t.op === 'eq' ? compare(v, t.val) === 0 : t.op === 'neq' ? compare(v, t.val) !== 0 : false);
          });
        }
        return f.test(value(f.col));
      });
    }

    finish(rows) {
      if (this.shape === 'many') return { data: rows, error: null };
      if (rows.length === 1) return { data: rows[0], error: null };
      if (rows.length === 0 && this.shape === 'maybe') return { data: null, error: null };
      return { data: null, error: pgError('PGRST116', 'JSON object requested, multiple (or no) rows returned') };
    }

    run() {
      const table = state[this.table];
      const { columns, embeds } = parseSelect(this.spec);
      const out = (rows) => rows.map((r) => structuredClone(project(r, columns)));

      if (this.op === 'select') {
        let list = table
          .map((row) => {
            const embedded = {};
            for (const e of embeds) {
              const fk = RELATIONS[`${this.table}.${e.table}`];
              embedded[e.alias] = fk ? state[e.table].find((r) => r.id === row[fk]) ?? null : null;
            }
            return { row, embedded };
          })
          .filter(({ row, embedded }) => this.matches(row, embedded) && embeds.every((e) => !e.inner || embedded[e.alias]));
        for (const s of [...this.sorts].reverse()) {
          list.sort((a, b) => {
            const x = a.row[s.col];
            const y = b.row[s.col];
            if (x == null && y == null) return 0;
            if (x == null) return 1; // nulls last
            if (y == null) return -1;
            return compare(x, y) * s.dir;
          });
        }
        const count = list.length;
        if (this.window) list = list.slice(this.window[0], this.window[1] + 1);
        if (this.max != null) list = list.slice(0, this.max);
        if (this.opts.head) return { data: null, count, error: null };
        const rows = list.map(({ row, embedded }) => {
          const base = project(row, columns);
          for (const e of embeds) base[e.alias] = embedded[e.alias] ? project(embedded[e.alias], e.columns) : null;
          return structuredClone(base);
        });
        const res = this.finish(rows);
        return this.opts.count ? { ...res, count } : res;
      }

      const now = new Date().toISOString();
      const violates = (candidate, ignoreId) =>
        (UNIQUE[this.table] || []).find((cols) =>
          cols.every((c) => candidate[c] != null) &&
          table.some((r) => r.id !== ignoreId && cols.every((c) => compare(r[c], candidate[c]) === 0))
        );

      if (this.op === 'insert' || this.op === 'upsert') {
        const created = [];
        const pending = [];
        for (const input of this.rows) {
          if (this.op === 'upsert' && this.conflict) {
            const existing = table.find((r) => this.conflict.every((c) => r[c] != null && compare(r[c], input[c]) === 0));
            if (existing) {
              if (!this.ignoreDup) { Object.assign(existing, input); if (HAS_UPDATED_AT.has(this.table)) existing.updated_at = now; created.push(existing); }
              continue;
            }
          }
          const row = { ...DEFAULTS[this.table]?.(), ...input };
          row.id ||= randomUUID();
          if (this.table === 'webhook_events') row.received_at ||= now; else row.created_at ||= now;
          if (HAS_UPDATED_AT.has(this.table)) row.updated_at ||= now;
          const clash = violates(row) || pending.some((p) => (UNIQUE[this.table] || []).some((cols) => cols.every((c) => p[c] != null && compare(p[c], row[c]) === 0)));
          if (clash) return { data: null, error: pgError('23505', `duplicate key value violates unique constraint (${clash.join(',')})`) };
          pending.push(row);
          created.push(row);
        }
        table.push(...pending);
        save();
        return this.returning ? this.finish(out(created)) : { data: null, error: null };
      }

      const targets = table.filter((row) => this.matches(row, {}));
      if (this.op === 'update') {
        for (const row of targets) {
          const next = { ...row, ...this.values };
          const clash = violates(next, row.id);
          if (clash) return { data: null, error: pgError('23505', `duplicate key value violates unique constraint (${clash.join(',')})`) };
        }
        for (const row of targets) {
          Object.assign(row, this.values);
          if (HAS_UPDATED_AT.has(this.table)) row.updated_at = now;
        }
        save();
        return this.returning ? this.finish(out(targets)) : { data: null, error: null };
      }

      if (this.op === 'delete') {
        state[this.table] = table.filter((r) => !targets.includes(r));
        save();
        return { data: null, error: null };
      }
      return { data: null, error: pgError('XX000', 'Unsupported operation') };
    }
  }

  // ---------- private file storage with short-lived signed URLs ----------
  const sign = (payload) => createHmac('sha256', state._secret).update(payload).digest('base64url');
  const safePath = (bucket, p) => {
    const full = path.resolve(filesDir, bucket, p);
    if (!full.startsWith(path.resolve(filesDir, bucket) + path.sep)) throw new Error('Invalid storage path');
    return full;
  };

  const storage = {
    from(bucket) {
      return {
        async upload(p, buffer) {
          try {
            const full = safePath(bucket, p);
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, buffer, { flag: 'wx' });
            return { data: { path: p }, error: null };
          } catch (err) {
            return { data: null, error: { message: err.message } };
          }
        },
        async createSignedUrl(p, seconds) {
          const payload = Buffer.from(JSON.stringify({ b: bucket, p, e: Date.now() + seconds * 1000 })).toString('base64url');
          return { data: { signedUrl: `${publicUrl}/local-files/${payload}.${sign(payload)}` }, error: null };
        },
      };
    },
    /** Resolves a signed token to a file on disk, or null if invalid/expired. */
    resolveToken(token) {
      const [payload, sig] = String(token).split('.');
      if (!payload || !sig) return null;
      const expected = Buffer.from(sign(payload));
      const given = Buffer.from(sig);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      try {
        const { b, p, e } = JSON.parse(Buffer.from(payload, 'base64url').toString());
        if (Date.now() > e) return null;
        const full = safePath(b, p);
        if (!fs.existsSync(full)) return null;
        return { file: full, mime: MIME[path.extname(full).slice(1).toLowerCase()] || 'application/octet-stream' };
      } catch {
        return null;
      }
    },
  };

  // ---------- local accounts (replaces Supabase Auth in local mode) ----------
  const hashToken = (t) => createHash('sha256').update(t).digest('hex');
  const SESSION_MS = 7 * 24 * 3600 * 1000;
  const newSession = (user) => {
    const token = randomBytes(32).toString('hex');
    state._sessions[hashToken(token)] = { userId: user.id, expires: Date.now() + SESSION_MS };
    save();
    return { access_token: token, user: { id: user.id, email: user.email } };
  };

  const local = {
    register({ email, password, businessName }) {
      const mail = String(email).trim().toLowerCase();
      const inserted = new Query('users').insert({ email: mail, business_name: businessName || null }).select().single().run();
      if (inserted.error) return { error: inserted.error.code === '23505' ? 'An account with this email already exists' : 'Could not create account' };
      const salt = randomBytes(16).toString('hex');
      state._auth[inserted.data.id] = { salt, hash: scryptSync(password, salt, 64).toString('hex') };
      return { session: newSession(inserted.data) };
    },
    login({ email, password }) {
      const user = state.users.find((u) => u.email === String(email).trim().toLowerCase());
      const cred = user && state._auth[user.id];
      // Same error + comparable work for unknown users, so accounts can't be enumerated.
      const salt = cred?.salt || '00';
      const given = scryptSync(String(password), salt, 64);
      const ok = cred && timingSafeEqual(given, Buffer.from(cred.hash, 'hex'));
      return ok ? { session: newSession(user) } : { error: 'Invalid email or password' };
    },
    /** Sign in (or create) an account from a VERIFIED Google identity. Never links onto a password account. */
    loginWithGoogle({ sub, email, name }) {
      const mail = String(email).trim().toLowerCase();
      let user = state.users.find((u) => u.google_sub === sub);
      if (!user) {
        if (state.users.some((u) => u.email === mail)) {
          return { error: 'This email already has a password account. Please log in with your password.' };
        }
        const inserted = new Query('users').insert({ email: mail, business_name: name || null, google_sub: sub }).select().single().run();
        if (inserted.error) return { error: 'Could not create account' };
        user = inserted.data;
      }
      return { session: newSession(user) };
    },
    logout(token) {
      delete state._sessions[hashToken(token)];
      save();
    },
  };

  const auth = {
    async getUser(token) {
      const s = state._sessions[hashToken(String(token))];
      if (!s || s.expires < Date.now()) return { data: { user: null }, error: { message: 'Invalid or expired session' } };
      const user = state.users.find((u) => u.id === s.userId);
      return user ? { data: { user: { id: user.id, email: user.email } }, error: null } : { data: { user: null }, error: { message: 'User not found' } };
    },
  };

  return { from: (t) => new Query(t), storage, auth, local, flush };
}
