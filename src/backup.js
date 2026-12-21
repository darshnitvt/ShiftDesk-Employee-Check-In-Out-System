// Backups: every table exported to one compressed JSON file, and loaded back into an empty database.
// Where the files go: a private Supabase Storage bucket (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, bucket SUPABASE_BACKUP_BUCKET,
// default "backups"), or - on a developer's computer without those settings - the local data/backups folder.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { db, tx, DATA_DIR, IS_SERVERLESS, encryptBuffer, decryptBuffer } from './db.js';

/** Every table, parents before children. login_attempts, pending_2fa and error_log are short-lived and not backed up. */
export const TABLES = ['settings', 'plans', 'properties', 'users', 'departments', 'designations', 'staff', 'staff_assignments', 'events',
  'break_reviews', 'correction_requests', 'leave_requests', 'break_requests', 'staff_documents', 'staff_notifications', 'staff_tasks', 'pay_rates', 'pay_items', 'payroll_settings', 'tax_profiles', 'payroll_runs', 'payslips', 'payslip_disputes', 'payslip_dispute_files',
  'payee_accounts', 'payouts', 'payout_events', 'webhook_events', 'sessions', 'recovery_codes', 'audit', 'announcements',
  'subscriptions', 'invoices', 'owner_settings', 'owner_subscriptions', 'owner_invoices'];
export const FORMAT = 'shiftdesk-backup';

/** The columns of a table in the database, in order. */
export async function columnsOf(table) {
  return (await db.prepare(`SELECT column_name AS name, data_type AS type FROM information_schema.columns
    WHERE table_schema='public' AND table_name=? ORDER BY ordinal_position`).all(table));
}

// ------------------------------------------------------------------ export
/** All data as a plain object: { format, version, created_at, tables: { name: { columns, rows } } }. Binary values are base64. */
export async function exportData() {
  const out = { format: FORMAT, version: 1, created_at: new Date().toISOString(), tables: {} };
  // one consistent snapshot of every table
  await tx(async () => {
    await db.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const t of TABLES) {
      const cols = await columnsOf(t);
      // a backup is made before db:migrate, so a table that the new version adds may not be there yet
      if (!cols.length && t !== 'users') continue;
      if (!cols.length) throw new Error('The database is not set up yet. Run: npm run db:migrate');
      const order = cols.some((c) => c.name === 'id') ? 'id' : cols[0].name;
      const rows = await db.prepare(`SELECT * FROM ${t} ORDER BY ${order}`).all();
      out.tables[t] = { columns: cols.map((c) => c.name), rows: rows.map((r) => cols.map((c) => (Buffer.isBuffer(r[c.name]) ? { b64: r[c.name].toString('base64') } : r[c.name]))) };
    }
  });
  return out;
}
export const compress = (data) => zlib.gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 });
/** Backup files are encrypted with the app's secret key: the file alone reveals nothing, and without the key it cannot be opened. */
const SEALED = Buffer.from('SHIFTDESK-ENC1\n');
export const seal = (buf) => Buffer.concat([SEALED, encryptBuffer(buf)]);
function unseal(buf) {
  if (!buf.subarray(0, SEALED.length).equals(SEALED)) return buf; // an older backup, not encrypted
  try { return decryptBuffer(buf.subarray(SEALED.length)); }
  catch { throw new Error('This backup cannot be opened: it is damaged, or it was made with another secret key (SHIFTDESK_SECRET_KEY_HEX)'); }
}
export function decompress(file) {
  const buf = unseal(file);
  const text = (buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf).toString('utf8');
  const data = JSON.parse(text);
  if (data?.format !== FORMAT || typeof data.tables !== 'object') throw new Error('This file is not a ShiftDesk backup');
  return data;
}

// ------------------------------------------------------------------ import
/** Row counts of every table. */
export async function rowCounts() {
  const out = {};
  for (const t of TABLES) out[t] = (await db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get()).c;
  return out;
}
/**
 * Loads data (the exportData shape) in one transaction: all of it arrives, or nothing does.
 * Normally only into an EMPTY database; with replace, the current rows are removed first (inside the same transaction).
 * Ids are kept as they were, and each table's id counter is moved past the highest id. Returns the row count per table.
 */
export async function importData(data, { onTable, replace = false } = {}) {
  if (data?.format !== FORMAT) throw new Error('This is not a ShiftDesk backup');
  if (!replace) {
    const existing = Object.entries(await rowCounts()).filter(([, n]) => n > 0);
    if (existing.length) throw new Error(`The database is not empty (${existing.map(([t, n]) => `${t}: ${n}`).join(', ')}). Data is only loaded into an empty database, so nothing is overwritten.`);
  }
  const counts = {};
  await tx(async () => {
    if (replace) await db.exec(`SET LOCAL shiftdesk.audit_maintenance='on'; TRUNCATE ${[...TABLES, 'login_attempts', 'pending_2fa'].join(', ')} RESTART IDENTITY CASCADE`);
    await db.exec('SET CONSTRAINTS ALL DEFERRED'); // users and properties point at each other
    for (const t of TABLES) {
      const src = data.tables[t];
      counts[t] = 0;
      if (!src || !src.rows.length) continue;
      const have = new Map((await columnsOf(t)).map((c) => [c.name, c.type]));
      const keep = src.columns.map((c, i) => [c, i]).filter(([c]) => have.has(c));
      const cols = keep.map(([c]) => c);
      const per = Math.max(1, Math.floor(30000 / cols.length)); // stay far below Postgres' 65535 parameters per statement
      for (let i = 0; i < src.rows.length; i += per) {
        const chunk = src.rows.slice(i, i + per);
        const values = chunk.map((row) => keep.map(([c, idx]) => {
          const v = row[idx];
          if (v && typeof v === 'object' && 'b64' in v) return Buffer.from(v.b64, 'base64');
          if (have.get(c) === 'bytea' && v != null && !Buffer.isBuffer(v)) return Buffer.from(v);
          return v;
        }));
        const ph = `(${cols.map(() => '?').join(',')})`;
        // OVERRIDING SYSTEM VALUE keeps the original ids
        await db.prepare(`INSERT INTO ${t} (${cols.join(',')}) OVERRIDING SYSTEM VALUE VALUES ${chunk.map(() => ph).join(',')}`).run(...values.flat());
      }
      counts[t] = src.rows.length;
      onTable?.(t, counts[t]);
    }
    await resetIdCounters();
  });
  return counts;
}
/** Moves every id counter past the highest id in its table, so new rows get new ids. */
export async function resetIdCounters() {
  const withId = (await db.prepare(`SELECT table_name AS t FROM information_schema.columns
    WHERE table_schema='public' AND column_name='id' AND is_identity='YES'`).all()).map((r) => r.t);
  for (const t of withId) {
    const seq = (await db.prepare("SELECT pg_get_serial_sequence(?, 'id') AS s").get(t))?.s;
    if (seq) await db.prepare(`SELECT setval(?, COALESCE((SELECT MAX(id) FROM ${t}), 0) + 1, false)`).get(seq);
  }
}

// ------------------------------------------------------------------ storage
const SUPA_URL = () => process.env.SUPABASE_URL?.replace(/\/+$/, '');
const SUPA_KEY = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = () => process.env.SUPABASE_BACKUP_BUCKET || 'backups';
const LOCAL_DIR = path.join(DATA_DIR, 'backups');
export const NAME_RE = /^shiftdesk-[a-z0-9-]+\.json\.gz(\.enc)?$/;
export const useSupabase = () => !!(SUPA_URL() && SUPA_KEY());
export const storageLabel = () => (useSupabase() ? `Supabase Storage, bucket "${BUCKET()}"` : `Local folder ${LOCAL_DIR}`);
const kindOf = (name) => (name.includes('-auto-') ? 'Automatic' : name.includes('-before-') ? 'Before restore' : 'Manual');

export const storageBucket = () => BUCKET();
export async function supa(method, p, body, headers = {}) {
  const res = await fetch(`${SUPA_URL()}/storage/v1/${p}`, {
    method, body,
    headers: { apikey: SUPA_KEY(), Authorization: `Bearer ${SUPA_KEY()}`, ...headers },
  });
  if (!res.ok) throw new Error(`Supabase Storage ${method} ${p.split('/')[0]}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}
function ensureStorage() {
  if (!useSupabase() && IS_SERVERLESS) throw new Error('Backups need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to be set in Vercel');
}

/** Saves a backup file. Returns its name. */
export async function saveBackup(kind, buf) {
  ensureStorage();
  const name = `shiftdesk-${kind}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19).toLowerCase()}.json.gz.enc`;
  if (useSupabase()) await supa('POST', `object/${BUCKET()}/${name}`, buf, { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' });
  else { fs.mkdirSync(LOCAL_DIR, { recursive: true }); fs.writeFileSync(path.join(LOCAL_DIR, name), buf); }
  return name;
}
/** Newest first: { name, size, created_at, kind }. */
export async function listBackups() {
  if (useSupabase()) {
    const res = await supa('POST', `object/list/${BUCKET()}`, JSON.stringify({ prefix: '', limit: 1000, sortBy: { column: 'created_at', order: 'desc' } }), { 'Content-Type': 'application/json' });
    return (await res.json()).filter((f) => NAME_RE.test(f.name))
      .map((f) => ({ name: f.name, size: f.metadata?.size ?? 0, created_at: f.created_at, kind: kindOf(f.name) }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  if (!fs.existsSync(LOCAL_DIR)) return [];
  return fs.readdirSync(LOCAL_DIR).filter((f) => NAME_RE.test(f)).map((f) => {
    const st = fs.statSync(path.join(LOCAL_DIR, f));
    return { name: f, size: st.size, created_at: st.mtime.toISOString(), kind: kindOf(f) };
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
export async function readBackup(name) {
  if (!NAME_RE.test(name)) throw new Error('Invalid backup name');
  if (useSupabase()) return Buffer.from(await (await supa('GET', `object/${BUCKET()}/${name}`)).arrayBuffer());
  return fs.readFileSync(path.join(LOCAL_DIR, name));
}
export async function deleteBackups(names) {
  if (!names.length) return;
  if (useSupabase()) await supa('DELETE', `object/${BUCKET()}`, JSON.stringify({ prefixes: names }), { 'Content-Type': 'application/json' });
  else for (const n of names) fs.rmSync(path.join(LOCAL_DIR, n), { force: true });
}

/** Makes a backup now and stores it. Returns { name, size }. */
export async function makeBackup(kind) {
  const buf = seal(compress(await exportData()));
  return { name: await saveBackup(kind, buf), size: buf.length, buf };
}
/**
 * Which automatic backups to delete: every one from the last 48 hours is kept, then the newest of each day for 30 days.
 * Manual backups are never deleted automatically.
 */
export function backupsToPrune(list, now = Date.now()) {
  const days = new Set(); const drop = [];
  for (const b of list.filter((x) => x.kind === 'Automatic').sort((a, c) => c.created_at.localeCompare(a.created_at))) {
    const age = now - Date.parse(b.created_at);
    const day = b.created_at.slice(0, 10);
    if (age < 48 * 3600000) { days.add(day); continue; }
    if (age < 30 * 864e5 && !days.has(day)) { days.add(day); continue; }
    drop.push(b.name);
  }
  return drop;
}
