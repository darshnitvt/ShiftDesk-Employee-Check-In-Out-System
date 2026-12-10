import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { addDays, todayIn, toMin, zonedToUtc, localParts, lateMinutes, weekdayOf } from './time.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Where the database and backups live. Override with SHIFTDESK_DATA_DIR (e.g. a mounted volume in production).
export const DATA_DIR = process.env.SHIFTDESK_DATA_DIR ? path.resolve(process.env.SHIFTDESK_DATA_DIR) : path.join(ROOT, 'data');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DB_FILE = path.join(DATA_DIR, 'shiftdesk.db');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

fs.mkdirSync(DATA_DIR, { recursive: true });

// `npm run restore-database -- <backup file>`: puts a backup back in place. The current database is saved first.
const restoreAt = process.argv.indexOf('--restore');
if (restoreAt !== -1) {
  const src = process.argv[restoreAt + 1] && path.resolve(process.argv[restoreAt + 1]);
  if (!src || !fs.existsSync(src)) { console.error('Usage: npm run restore-database -- <path to a backup .db file>'); process.exit(1); }
  let ok = false;
  try {
    const check = new DatabaseSync(src, { readOnly: true });
    try { ok = !!check.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get() && check.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok'; } finally { check.close(); }
  } catch { ok = false; }
  if (!ok) { console.error(`${src} is not a ShiftDesk backup (or it is damaged). Nothing was changed.`); process.exit(1); }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    const keep = path.join(BACKUP_DIR, `shiftdesk-before-restore-${stamp()}.db`);
    const cur = new DatabaseSync(DB_FILE);
    cur.exec(`VACUUM INTO '${keep.replace(/'/g, "''")}'`);
    cur.close();
    console.log(`Current database saved to ${keep}`);
  }
  for (const f of [DB_FILE + '-wal', DB_FILE + '-shm']) fs.rmSync(f, { force: true });
  fs.copyFileSync(src, DB_FILE);
  console.log(`Restored ${src}. Starting ShiftDesk with the restored data.`);
}

// `npm run reset-database`: always keeps a backup of the old database first.
if (process.argv.includes('--reset')) {
  if (fs.existsSync(DB_FILE)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const dest = path.join(BACKUP_DIR, `shiftdesk-before-reset-${stamp()}.db`);
    const old = new DatabaseSync(DB_FILE);
    old.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
    old.close();
    console.log(`Previous database backed up to ${dest}`);
  }
  for (const f of [DB_FILE, DB_FILE + '-wal', DB_FILE + '-shm']) fs.rmSync(f, { force: true });
  console.log('Database reset - initial data will be created.');
}

export const db = new DatabaseSync(DB_FILE);

// Sign-in accounts. `username` is what people sign in with; `email` is contact only.
// Roles: superadmin (runs the platform) > owner (owns one or more properties) > manager (one property) > employee.
// company / phone / address / notes are the business details kept for owners.
const USERS_COLUMNS = `(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE, email TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin','owner','manager','employee')), property_id INTEGER REFERENCES properties(id),
  active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0, last_login TEXT, created_at TEXT NOT NULL,
  default_password INTEGER NOT NULL DEFAULT 0, totp_secret TEXT, totp_pending TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_last_step INTEGER NOT NULL DEFAULT 0, totp_enabled_at TEXT,
  company TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT ''
)`;
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'Hotel',
  address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'America/New_York', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users ${USERS_COLUMNS};
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id), user_id INTEGER UNIQUE REFERENCES users(id),
  name TEXT NOT NULL, position TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  shift_start TEXT NOT NULL DEFAULT '09:00', shift_end TEXT NOT NULL DEFAULT '17:00', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id), property_id INTEGER NOT NULL REFERENCES properties(id),
  type TEXT NOT NULL CHECK (type IN ('in','break_start','break_end','out')), reason_type TEXT, note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL, local_date TEXT NOT NULL, late_minutes INTEGER NOT NULL DEFAULT 0,
  recorded_by INTEGER REFERENCES users(id), edited_by INTEGER REFERENCES users(id), edited_at TEXT, edit_reason TEXT, original_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_staff_at ON events(staff_id, at);
CREATE INDEX IF NOT EXISTS idx_events_prop_date ON events(property_id, local_date);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', property_id INTEGER REFERENCES properties(id),
  priority TEXT NOT NULL DEFAULT 'normal', active INTEGER NOT NULL DEFAULT 1, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id), name TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (property_id, name)
);
CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id), property_id INTEGER NOT NULL REFERENCES properties(id),
  type TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by INTEGER REFERENCES users(id), decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leave_staff ON leave_requests(staff_id, start_date);
CREATE TABLE IF NOT EXISTS break_requests (
  id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id), property_id INTEGER NOT NULL REFERENCES properties(id),
  reason_type TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','cancelled','expired')),
  decided_by INTEGER REFERENCES users(id), decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, price_monthly REAL NOT NULL, max_staff INTEGER, description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL UNIQUE REFERENCES properties(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('trial','active','past_due','cancelled')),
  started_on TEXT NOT NULL, renews_on TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, property_id INTEGER NOT NULL REFERENCES properties(id), plan_name TEXT NOT NULL,
  period_start TEXT NOT NULL, period_end TEXT NOT NULL, amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','void')),
  issued_on TEXT NOT NULL, due_on TEXT NOT NULL, paid_on TEXT, method TEXT NOT NULL DEFAULT '', reference TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
`);

// ---------- migrations: add columns to databases created by older versions ----------
function addColumn(table, col, ddl) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}
addColumn('staff', 'hourly_rate', 'REAL NOT NULL DEFAULT 0');
addColumn('staff', 'hire_date', 'TEXT');
addColumn('staff', 'emergency_name', "TEXT NOT NULL DEFAULT ''");
addColumn('staff', 'emergency_phone', "TEXT NOT NULL DEFAULT ''");
addColumn('staff', 'address', "TEXT NOT NULL DEFAULT ''");
addColumn('staff', 'notes', "TEXT NOT NULL DEFAULT ''");
addColumn('staff', 'work_days', "TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6'");
addColumn('users', 'default_password', 'INTEGER NOT NULL DEFAULT 0');
// 2-step verification (authenticator app, RFC 6238)
addColumn('users', 'totp_secret', 'TEXT');
addColumn('users', 'totp_pending', 'TEXT');
addColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'totp_last_step', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'totp_enabled_at', 'TEXT');
addColumn('staff', 'department_id', 'INTEGER REFERENCES departments(id)');
addColumn('announcements', 'targets', "TEXT NOT NULL DEFAULT ''"); // comma-separated property ids; '' with property_id NULL = everyone

// v3: usernames + the employee role; v4: the owner role and owner details. SQLite cannot change a CHECK
// constraint, so the users table is rebuilt once (the documented 12-step procedure). Every existing column and row is copied across.
if (!/'owner'/.test(db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get().sql)) {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const dest = path.join(BACKUP_DIR, `shiftdesk-before-upgrade-${stamp()}.db`);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  console.log(`Upgrading the database (owner accounts). Backup saved first: ${dest}`);
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE users_new ${USERS_COLUMNS}`);
    db.exec(`INSERT INTO users_new (${cols.join(',')}) SELECT ${cols.join(',')} FROM users`);
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_new RENAME TO users');
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Foreign key check failed while upgrading the users table');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
}
// Which owner a property belongs to (NULL = not assigned to an owner yet).
addColumn('properties', 'owner_id', 'INTEGER REFERENCES users(id)');
// Who an announcement is for: 'owners' (sent by a super admin) or 'managers' (sent by an owner to their hotels).
addColumn('announcements', 'audience', "TEXT NOT NULL DEFAULT ''");
db.exec(`
-- Each owner's own attendance rules and permissions for their managers and employees (overrides the platform defaults).
CREATE TABLE IF NOT EXISTS owner_settings (owner_id INTEGER NOT NULL REFERENCES users(id), key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner_id, key));
-- The super admin bills owners: one subscription per owner, priced per hotel per month.
CREATE TABLE IF NOT EXISTS owner_subscriptions (
  owner_id INTEGER PRIMARY KEY REFERENCES users(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial','active','past_due','cancelled')),
  started_on TEXT NOT NULL, renews_on TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS owner_invoices (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, owner_id INTEGER NOT NULL REFERENCES users(id), plan_name TEXT NOT NULL,
  hotels INTEGER NOT NULL, price_per_hotel REAL NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL, amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','void')),
  issued_on TEXT NOT NULL, due_on TEXT NOT NULL, paid_on TEXT, method TEXT NOT NULL DEFAULT '', reference TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_owner_invoices_owner ON owner_invoices(owner_id, period_start);
-- Job titles (designations) inside each department of a hotel.
CREATE TABLE IF NOT EXISTS designations (
  id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id), department_id INTEGER REFERENCES departments(id) ON DELETE CASCADE,
  name TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (property_id, department_id, name)
);
-- Emergency and medical breaks are reviewed by the manager afterwards.
CREATE TABLE IF NOT EXISTS break_reviews (
  event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE, reviewed_by INTEGER REFERENCES users(id), reviewed_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT ''
);
-- A manager cannot correct their own attendance: they ask their owner, who approves or rejects it.
CREATE TABLE IF NOT EXISTS correction_requests (
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, staff_id INTEGER NOT NULL REFERENCES staff(id),
  property_id INTEGER NOT NULL REFERENCES properties(id), requested_by INTEGER NOT NULL REFERENCES users(id),
  current_at TEXT NOT NULL, requested_at TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by INTEGER REFERENCES users(id), decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
-- One-time backup codes for 2-step verification (stored hashed).
CREATE TABLE IF NOT EXISTS recovery_codes (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), code_hash TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL
);
-- Staff who also work at another hotel of the same owner.
CREATE TABLE IF NOT EXISTS staff_assignments (
  id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id), property_id INTEGER NOT NULL REFERENCES properties(id),
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL, position TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, UNIQUE (staff_id, property_id)
);
`);
// SRS 3.1 employee details, split shifts, session details and the hotel an audit entry belongs to.
addColumn('staff', 'photo', 'BLOB');
addColumn('staff', 'photo_at', 'TEXT');
addColumn('staff', 'employment_status', "TEXT NOT NULL DEFAULT 'Active'");
addColumn('staff', 'split_start', 'TEXT');
addColumn('staff', 'split_end', 'TEXT');
addColumn('sessions', 'ip', "TEXT NOT NULL DEFAULT ''");
addColumn('sessions', 'user_agent', "TEXT NOT NULL DEFAULT ''");
addColumn('sessions', 'last_seen', 'TEXT');
addColumn('audit', 'property_id', 'INTEGER');
db.exec('CREATE INDEX IF NOT EXISTS idx_audit_property ON audit(property_id, at)');

// ---------- 2-step secrets are stored encrypted (AES-256-GCM) ----------
// The key comes from SHIFTDESK_SECRET_KEY, or a key file created next to the database. Back that file up with the database.
const KEY_FILE = path.join(DATA_DIR, 'secret.key');
function secretKey() {
  if (process.env.SHIFTDESK_SECRET_KEY) return crypto.createHash('sha256').update(process.env.SHIFTDESK_SECRET_KEY).digest();
  if (!fs.existsSync(KEY_FILE)) fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
}
const SECRET_KEY = secretKey();
export function encryptSecret(plain) {
  if (plain == null || plain === '') return plain;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', SECRET_KEY, iv);
  const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `enc1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${data.toString('base64')}`;
}
export function decryptSecret(stored) {
  if (!stored || !String(stored).startsWith('enc1:')) return stored; // older plain-text value
  try {
    const [, iv, tag, data] = String(stored).split(':');
    const d = crypto.createDecipheriv('aes-256-gcm', SECRET_KEY, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch { return null; }
}

// ---------- passwords (scrypt, per-user salt, constant-time compare) ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [, saltHex, hashHex] = String(stored).split('$');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}
export const DUMMY_HASH = hashPassword('placeholder-password-for-timing');

// ---------- settings ----------
// Break and leave categories from the SRS (sections 4.2 and 4.3).
export const BREAK_REASONS = ['Lunch', 'Tea/Coffee', 'Emergency', 'Medical', 'Personal', 'Other'];
export const LEAVE_TYPES = ['Annual', 'Sick', 'Casual', 'Emergency', 'Unpaid', 'Other'];
/** Breaks the manager reviews afterwards. They can be started straight away. */
export const REVIEW_BREAKS = ['Emergency', 'Medical'];
/** Employment status (SRS 3.1). Suspended and Inactive people cannot be checked in. */
export const EMPLOYMENT_STATUSES = ['Active', 'Probation', 'Seasonal', 'Suspended', 'Inactive'];
export const WORKING_STATUSES = ['Active', 'Probation', 'Seasonal'];

/** What each owner lets their managers do. Employees do not sign in: their manager records everything for them. */
export const PERMISSIONS = {
  manager: [
    ['staff_manage', 'Add and edit staff', 'Create staff records and edit their details, contacts and positions'],
    ['shifts_manage', 'Manage shifts', 'Change shift times, split shifts and working days on the weekly roster'],
    ['attendance_correct', 'Correct attendance entries', 'Fix wrong check-in, break and check-out times (always written to the audit log)'],
    ['leave_approve', 'Approve leave', 'Record leave for staff and approve or reject leave waiting for a decision'],
    ['breaks_review', 'Review emergency and medical breaks', 'Mark emergency and medical breaks as reviewed after they happen'],
    ['departments_manage', 'Manage departments', 'Create, rename and remove departments and their job titles'],
    ['reports_view', 'View reports', 'See hours, overtime, breaks and leave reports and export them'],
    ['property_edit', 'Edit hotel details', 'Change the hotel\'s front-desk phone number and address'],
  ],
};
const OFF_BY_DEFAULT = ['property_edit'];
const defaultPermissions = () => Object.fromEntries(Object.entries(PERMISSIONS).map(([role, list]) => [role, Object.fromEntries(list.map(([k]) => [k, !OFF_BY_DEFAULT.includes(k)]))]));

const DEFAULTS = {
  platform_name: 'ShiftDesk',
  company_name: 'Horizon Hospitality Group',
  timezone: 'America/New_York',
  grace_minutes: 10,
  overtime_hours: 8,
  no_show_minutes: 30,
  missing_checkout_minutes: 30,
  break_limits: { Lunch: 30, 'Tea/Coffee': 15, Emergency: 30, Medical: 30, Personal: 20, Other: 15 },
  // breaks that count as paid working time; every other break is deducted from paid hours
  paid_breaks: ['Tea/Coffee'],
  require_2fa_managers: false,
  require_2fa_owners: false,
  require_2fa_admins: false,
  session_hours: 8,
  permissions: defaultPermissions(),
};
/** The rules each owner sets for their own hotels. Anything an owner hasn't set falls back to the platform default. */
export const RULE_KEYS = ['grace_minutes', 'overtime_hours', 'no_show_minutes', 'missing_checkout_minutes', 'break_limits', 'paid_breaks', 'permissions'];
export function getSettings() {
  const raw = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  return applyRaw(structuredClone(DEFAULTS), raw);
}
/** Platform settings with one owner's own rules applied on top. */
export function getRules(ownerId) {
  const s = getSettings();
  if (!ownerId) return s;
  const raw = Object.fromEntries(db.prepare('SELECT key, value FROM owner_settings WHERE owner_id=?').all(ownerId).filter((r) => RULE_KEYS.includes(r.key)).map((r) => [r.key, r.value]));
  return applyRaw(s, raw);
}
export function saveRules(ownerId, values) {
  const up = db.prepare('INSERT INTO owner_settings (owner_id,key,value) VALUES (?,?,?) ON CONFLICT(owner_id,key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(values)) if (RULE_KEYS.includes(k)) up.run(ownerId, k, typeof v === 'object' ? JSON.stringify(v) : String(v));
}
function applyRaw(s, raw) {
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'break_limits') {
      try { for (const [r, m] of Object.entries(JSON.parse(v))) if (BREAK_REASONS.includes(r)) s.break_limits[r] = m; } catch { /* keep defaults */ }
    }
    else if (k === 'paid_breaks') { try { const a = JSON.parse(v); if (Array.isArray(a)) s.paid_breaks = a.filter((r) => BREAK_REASONS.includes(r)); } catch { /* keep defaults */ } }
    else if (k === 'permissions') {
      try { const p = JSON.parse(v); for (const role of Object.keys(s.permissions)) for (const key of Object.keys(s.permissions[role])) if (typeof p?.[role]?.[key] === 'boolean') s.permissions[role][key] = p[role][key]; } catch { /* keep defaults */ }
    }
    else if (typeof DEFAULTS[k] === 'number') s[k] = Number(v);
    else if (typeof DEFAULTS[k] === 'boolean') s[k] = v === 'true' || v === '1';
    else if (k in DEFAULTS) s[k] = v;
  }
  return s;
}
/** New owners start on a 30-day trial of the Professional plan. */
export function createOwnerSubscription(ownerId, status = 'trial') {
  const plan = db.prepare("SELECT id FROM plans WHERE name='Professional'").get() || db.prepare('SELECT id FROM plans ORDER BY price_monthly LIMIT 1').get();
  if (!plan) return;
  const today = new Date().toISOString().slice(0, 10);
  db.prepare('INSERT OR IGNORE INTO owner_subscriptions (owner_id, plan_id, status, started_on, renews_on, updated_at) VALUES (?,?,?,?,?,?)')
    .run(ownerId, plan.id, status, today, addDays(today, 30), new Date().toISOString());
}
export function saveSettings(values) {
  const up = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(values)) up.run(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
}

// ---------- usernames ----------
// Super admin: <firstname>_admin@shiftdesk
// Owner:       <firstname>_owner@shiftdesk
// Manager:     <firstname>_manager_<propertyname>@shiftdesk
// Employee: <firstname>_employee_<propertyname>@shiftdesk
// A number is added after the first name when two people would get the same username.
const slug = (v, max) => String(v ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, max);
export function makeUsername(name, role, propertyName, excludeId = 0) {
  const first = slug(String(name).trim().split(/\s+/)[0], 20) || 'user';
  const prop = slug(propertyName, 32) || 'property';
  const build = (n) => (role === 'superadmin' ? `${first}${n}_admin@shiftdesk` : role === 'owner' ? `${first}${n}_owner@shiftdesk`
    : `${first}${n}_${role === 'manager' ? 'manager' : 'employee'}_${prop}@shiftdesk`);
  const taken = db.prepare('SELECT 1 FROM users WHERE username=? AND id<>?');
  for (let i = 1; ; i++) { const u = build(i === 1 ? '' : i); if (!taken.get(u, excludeId)) return u; }
}
/** Re-derives a user's username from their current name, role and property. Returns it. */
export function syncUsername(userId) {
  const u = db.prepare('SELECT u.id, u.name, u.role, u.username, p.name AS property_name FROM users u LEFT JOIN properties p ON p.id=u.property_id WHERE u.id=?').get(userId);
  if (!u) return null;
  const want = makeUsername(u.name, u.role, u.property_name, u.id);
  // keep the current one when it already fits the pattern (e.g. "olivia2_...")
  const base = want.replace(/^([a-z0-9]+?)\d*_/, '$1_');
  if (u.username && u.username.replace(/^([a-z0-9]+?)\d*_/, '$1_') === base) return u.username;
  db.prepare('UPDATE users SET username=? WHERE id=?').run(want, u.id);
  return want;
}

/** Writes one audit entry. The hotel it belongs to is the one given, or else the hotel of the person who did it. */
export function audit(userId, action, details = '', ip = '', propertyId) {
  const pid = propertyId !== undefined ? propertyId : userId ? db.prepare('SELECT property_id FROM users WHERE id=?').get(userId)?.property_id ?? null : null;
  db.prepare('INSERT INTO audit (user_id, action, details, ip, at, property_id) VALUES (?,?,?,?,?,?)')
    .run(userId ?? null, action, String(details).slice(0, 500), ip, new Date().toISOString(), pid ?? null);
}

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- initial data (first run only) ----------
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RATES = { 'Property Manager': 34, 'Front Desk Agent': 18, 'Night Auditor': 19, Housekeeper: 15.5, 'Housekeeping Supervisor': 19.5,
  'Maintenance Technician': 22, Concierge: 19, Bellhop: 15, 'Security Officer': 18.5, 'Laundry Attendant': 15, 'Breakfast Attendant': 15.5, 'Guest Services Agent': 17.5 };

const PROPERTIES = [
  { name: 'Seaside Grand Hotel', type: 'Hotel', address: '1200 Ocean Drive', city: 'Miami, FL', area: '305', tz: 'America/New_York',
    manager: ['Olivia Bennett', 'olivia'],
    staff: [['Daniel Brooks', 'Front Desk Agent', '07:00', '15:00'], ['Chloe Foster', 'Front Desk Agent', '15:00', '23:00'], ['Samuel Ortiz', 'Night Auditor', '23:00', '07:00'],
      ['Sofia Ramirez', 'Housekeeper', '08:00', '16:00'], ['Grace Kim', 'Housekeeping Supervisor', '07:00', '15:00'], ['Noah Patel', 'Maintenance Technician', '08:00', '16:00'], ['Ethan Clarke', 'Concierge', '10:00', '18:00']] },
  { name: 'Liberty Square Hotel', type: 'Hotel', address: '455 W 34th Street', city: 'New York, NY', area: '212', tz: 'America/New_York',
    manager: ['James Wilson', 'james'],
    staff: [['Ava Thompson', 'Front Desk Agent', '07:00', '15:00'], ['Lucas Martin', 'Front Desk Agent', '15:00', '23:00'], ['Isabella Moore', 'Housekeeper', '08:00', '16:00'],
      ['Mason Clark', 'Bellhop', '12:00', '20:00'], ['Harper Lewis', 'Night Auditor', '23:00', '07:00'], ['Benjamin Hall', 'Security Officer', '22:00', '06:00']] },
  { name: 'Pinewood Motor Inn', type: 'Motel', address: '8800 US-290 W', city: 'Austin, TX', area: '512', tz: 'America/Chicago',
    manager: ['Marcus Reed', 'marcus'],
    staff: [['Lily Turner', 'Front Desk Agent', '07:00', '15:00'], ['Jacob Hayes', 'Housekeeper', '09:00', '17:00'], ['Mia Collins', 'Housekeeper', '09:00', '17:00'],
      ['Ryan Walsh', 'Maintenance Technician', '08:00', '16:00'], ['Ava Murphy', 'Night Auditor', '23:00', '07:00']] },
  { name: 'Lakeshore Lodge', type: 'Lodge', address: '2100 N Lake Shore Drive', city: 'Chicago, IL', area: '312', tz: 'America/Chicago',
    manager: ['David Thompson', 'david'],
    staff: [['Ella Robinson', 'Front Desk Agent', '07:00', '15:00'], ['Henry Walker', 'Front Desk Agent', '15:00', '23:00'], ['Zoe Young', 'Housekeeper', '08:00', '16:00'],
      ['Owen King', 'Maintenance Technician', '08:00', '16:00'], ['Nora Scott', 'Breakfast Attendant', '06:00', '11:00'], ['Leo Green', 'Night Auditor', '23:00', '07:00']] },
  { name: 'Rocky Ridge Inn', type: 'Inn', address: '1550 Larimer Street', city: 'Denver, CO', area: '303', tz: 'America/Denver',
    manager: ['Emily Carter', 'emily'],
    staff: [['Aiden Baker', 'Front Desk Agent', '07:00', '15:00'], ['Scarlett Adams', 'Housekeeper', '08:00', '16:00'], ['Wyatt Nelson', 'Maintenance Technician', '08:00', '16:00'],
      ['Layla Hill', 'Guest Services Agent', '15:00', '23:00'], ['Jack Campbell', 'Night Auditor', '23:00', '07:00']] },
  { name: 'Desert Bloom Motel', type: 'Motel', address: '4300 E Van Buren Street', city: 'Phoenix, AZ', area: '602', tz: 'America/Phoenix',
    manager: ['Carlos Rivera', 'carlos'],
    staff: [['Maria Lopez', 'Front Desk Agent', '07:00', '15:00'], ['Diego Torres', 'Housekeeper', '08:00', '16:00'], ['Elena Cruz', 'Housekeeper', '08:00', '16:00'],
      ['Luis Morales', 'Maintenance Technician', '07:00', '15:00'], ['Rosa Diaz', 'Night Auditor', '23:00', '07:00']] },
  { name: 'Golden Gate Suites', type: 'Hotel', address: '600 Van Ness Avenue', city: 'San Francisco, CA', area: '415', tz: 'America/Los_Angeles',
    manager: ['Hannah Lee', 'hannah'],
    staff: [['Kevin Chen', 'Front Desk Agent', '07:00', '15:00'], ['Priya Nair', 'Front Desk Agent', '15:00', '23:00'], ['Marcus Johnson', 'Concierge', '10:00', '18:00'],
      ['Aaliyah Brown', 'Housekeeper', '08:00', '16:00'], ['Tommy Nguyen', 'Maintenance Technician', '08:00', '16:00'], ['Grace Park', 'Night Auditor', '23:00', '07:00']] },
  { name: 'Palm Coast Motel', type: 'Motel', address: '2700 Pacific Highway', city: 'San Diego, CA', area: '619', tz: 'America/Los_Angeles',
    manager: ['Sophia Martinez', 'sophia'],
    staff: [['Jordan Ellis', 'Front Desk Agent', '07:00', '15:00'], ['Camila Reyes', 'Housekeeper', '09:00', '17:00'], ['Tyler Brooks', 'Maintenance Technician', '08:00', '16:00'],
      ['Naomi Price', 'Night Auditor', '23:00', '07:00'], ['Elijah Ward', 'Laundry Attendant', '07:00', '15:00']] },
];

// Demo owners and the properties each one owns.
const OWNERS = [
  { name: 'Richard Hayes', company: 'Horizon Hospitality Group', email: 'richard@horizonhospitality.example', phone: '(212) 555-0190',
    address: '350 Fifth Avenue, New York, NY', properties: ['Seaside Grand Hotel', 'Liberty Square Hotel', 'Golden Gate Suites'] },
  { name: 'Priya Shah', company: 'Sunbelt Motels LLC', email: 'priya@sunbeltmotels.example', phone: '(512) 555-0142',
    address: '900 Congress Avenue, Austin, TX', properties: ['Pinewood Motor Inn', 'Desert Bloom Motel', 'Palm Coast Motel'] },
  { name: 'Michael Grant', company: 'Mountain & Lake Lodging', email: 'michael@mountainlake.example', phone: '(303) 555-0177',
    address: '1700 Lincoln Street, Denver, CO', properties: ['Lakeshore Lodge', 'Rocky Ridge Inn'] },
];

const STREETS = ['Maple Ave', 'Oak Street', 'Cedar Lane', 'Elm Street', 'Park Avenue', 'Sunset Blvd', 'Lake Drive', 'Hillcrest Road', 'River Road', 'Pine Street'];
const RELATIONS = ['Spouse', 'Mother', 'Father', 'Sister', 'Brother', 'Partner'];
const EMERGENCY_FIRST = ['Maria', 'John', 'Linda', 'Robert', 'Patricia', 'Michael', 'Jennifer', 'William', 'Susan', 'Carlos'];
const LATE_NOTES = ['Traffic on the highway', 'Bus was delayed', 'School drop-off ran late', 'Car trouble', ''];
const EMERGENCY_NOTES = ['Family emergency call', 'Child unwell - school called', 'Urgent medical appointment', 'Home emergency - plumber'];

function seed() {
  const rnd = mulberry32(20261210);
  const between = (a, b) => Math.round(a + rnd() * (b - a));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const now = new Date();
  const nowIso = now.toISOString();
  const DAYS = 30;
  const settings = getSettings();

  const insProp = db.prepare('INSERT INTO properties (name,type,address,city,phone,timezone,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?)');
  const insUser = db.prepare('INSERT INTO users (name,email,password_hash,role,property_id,default_password,created_at) VALUES (?,?,?,?,?,1,?)');
  const insStaff = db.prepare(`INSERT INTO staff (property_id,user_id,name,position,phone,email,shift_start,shift_end,hourly_rate,hire_date,
    emergency_name,emergency_phone,address,work_days,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insEvent = db.prepare('INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by) VALUES (?,?,?,?,?,?,?,?,?)');

  insUser.run('Alex Morgan', 'admin@shiftdesk.local', hashPassword('Admin@123'), 'superadmin', null, nowIso);
  const ownerHash = hashPassword('Owner@123');
  const ownerIds = new Map();
  for (const o of OWNERS) {
    const oid = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,company,phone,address,default_password,created_at)
      VALUES (?,?,?,'owner',?,?,?,1,?)`).run(o.name, o.email, ownerHash, o.company, o.phone, o.address, nowIso).lastInsertRowid);
    for (const pn of o.properties) ownerIds.set(pn, oid);
  }
  const managerHash = hashPassword('Manager@123');
  let phoneSeq = 100;
  const phone = (area) => `(${area}) 555-${String(phoneSeq++ % 100 + 100).padStart(4, '0')}`;

  PROPERTIES.forEach((p, pi) => {
    const pid = Number(insProp.run(p.name, p.type, p.address, p.city, `(${p.area}) 555-0100`, p.tz, ownerIds.get(p.name) ?? null, nowIso).lastInsertRowid);
    const [mName, mLogin] = p.manager;
    const mEmail = `${mLogin}@shiftdesk.local`;
    const uid = Number(insUser.run(mName, mEmail, managerHash, 'manager', pid, nowIso).lastInsertRowid);
    const people = [{ name: mName, position: 'Property Manager', start: '08:00', end: '17:00', user: uid, email: mEmail, days: '1,2,3,4,5' }]
      .concat(p.staff.map(([name, position, start, end], i) => {
        const off = (i * 3 + pi) % 7;
        return { name, position, start, end, user: null, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`,
          days: [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== off).join(',') };
      }));
    const today = todayIn(p.tz);

    people.forEach((person, idx) => {
      const rate = Math.round(((RATES[person.position] ?? 16) + between(-2, 6) / 4) * 4) / 4;
      const hired = addDays(today, -between(75, 2400));
      const last = person.name.split(' ').pop();
      const sid = Number(insStaff.run(pid, person.user, person.name, person.position, phone(p.area), person.email, person.start, person.end, rate, hired,
        `${pick(EMERGENCY_FIRST)} ${last} (${pick(RELATIONS)})`, phone(p.area), `${between(100, 9800)} ${pick(STREETS)}, ${p.city}`, person.days, nowIso).lastInsertRowid);

      const startMin = toMin(person.start);
      const dur = ((toMin(person.end) - startMin + 1440) % 1440) || 480;
      const workDays = person.days.split(',').map(Number);
      // one person at a couple of properties forgot to check out yesterday
      const forgot = (pi === 0 || pi === 3) && idx === 2;

      for (let k = DAYS - 1; k >= 0; k--) {
        const date = addDays(today, -k);
        if (date < hired || !workDays.includes(weekdayOf(date))) continue;
        if (forgot && k === 0) continue;
        if (k > 0 && rnd() < 0.03) continue; // occasional absence
        const isLate = rnd() < 0.12;
        const evs = [{ type: 'in', min: startMin + (isLate ? between(12, 35) : between(-12, 6)), note: isLate ? pick(LATE_NOTES) : '' }];
        if (rnd() < 0.08) {
          const b = startMin + Math.round(dur * 0.3);
          evs.push({ type: 'break_start', min: b, reason: 'Emergency', note: pick(EMERGENCY_NOTES) });
          evs.push({ type: 'break_end', min: b + between(12, 34) });
        }
        if (dur >= 420 && rnd() < 0.92) {
          const b = startMin + Math.round(dur / 2) + between(-30, 30);
          evs.push({ type: 'break_start', min: b, reason: 'Lunch', note: '' });
          evs.push({ type: 'break_end', min: b + between(25, 38) });
        }
        if (!(forgot && k === 1)) evs.push({ type: 'out', min: startMin + dur + between(-5, 20), note: '' });

        for (const e of evs) {
          const at = zonedToUtc(date, e.min, p.tz);
          if (at > now) break;
          const late = e.type === 'in' ? lateMinutes(at, person.start, p.tz, settings.grace_minutes) : 0;
          insEvent.run(sid, pid, e.type, e.reason ?? null, e.note ?? '', at.toISOString(), localParts(at, p.tz).date, late, uid);
        }
      }
    });
  });

  db.prepare('INSERT INTO announcements (title, body, property_id, priority, created_by, created_at) VALUES (?,?,?,?,?,?)')
    .run('Holiday rota due Friday', 'Please submit your property\'s holiday-season staffing plan by Friday. Overtime over the holidays must be pre-approved.', null, 'normal', 1, nowIso);
  // Employees do not get sign-ins: their manager records their attendance.
  audit(null, 'system.initialized', 'Initial properties, accounts and attendance history created');
}

// ---------- one-time upgrades for existing databases (also run after a fresh install) ----------
const DEFAULT_DEPARTMENTS = ['Front Office', 'Housekeeping', 'Maintenance', 'Food & Beverage', 'Security', 'Management'];
const DEPARTMENT_OF = { 'Front Desk Agent': 'Front Office', 'Night Auditor': 'Front Office', Concierge: 'Front Office', Bellhop: 'Front Office',
  'Guest Services Agent': 'Front Office', Valet: 'Front Office', Housekeeper: 'Housekeeping', 'Housekeeping Supervisor': 'Housekeeping',
  'Laundry Attendant': 'Housekeeping', 'Maintenance Technician': 'Maintenance', 'Breakfast Attendant': 'Food & Beverage',
  'Security Officer': 'Security', 'Property Manager': 'Management' };
export function createDefaultDepartments(propertyId) {
  const now = new Date().toISOString();
  const ins = db.prepare('INSERT OR IGNORE INTO departments (property_id, name, created_at) VALUES (?,?,?)');
  for (const d of DEFAULT_DEPARTMENTS) ins.run(propertyId, d, now);
  const ids = new Map(db.prepare('SELECT id, name FROM departments WHERE property_id=?').all(propertyId).map((d) => [d.name, d.id]));
  for (const st of db.prepare('SELECT id, position FROM staff WHERE property_id=? AND department_id IS NULL').all(propertyId)) {
    const dep = ids.get(DEPARTMENT_OF[st.position]);
    if (dep) db.prepare('UPDATE staff SET department_id=? WHERE id=?').run(dep, st.id);
  }
  createDefaultDesignations(propertyId);
}
/** Job titles for each department: the usual hotel ones, plus every title already used by staff in that department. */
export function createDefaultDesignations(propertyId) {
  const now = new Date().toISOString();
  const ins = db.prepare('INSERT OR IGNORE INTO designations (property_id, department_id, name, created_at) VALUES (?,?,?,?)');
  const ids = new Map(db.prepare('SELECT id, name FROM departments WHERE property_id=?').all(propertyId).map((d) => [d.name, d.id]));
  for (const [title, dep] of Object.entries(DEPARTMENT_OF)) if (ids.get(dep)) ins.run(propertyId, ids.get(dep), title, now);
  for (const st of db.prepare("SELECT DISTINCT department_id, position FROM staff WHERE property_id=? AND department_id IS NOT NULL AND position<>''").all(propertyId)) {
    ins.run(propertyId, st.department_id, st.position, now);
  }
}

const PLANS = [['Starter', 49, 15, 'Up to 15 staff, attendance and alerts'], ['Professional', 99, 50, 'Up to 50 staff, leave, shifts and reports'],
  ['Enterprise', 199, null, 'Unlimited staff, priority support']];
const firstOfNextMonth = (ymd) => { const [y, m] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); };
/** New properties start on a 30-day trial of the Professional plan. */
export function createSubscription(propertyId, status = 'trial') {
  const plan = db.prepare("SELECT id FROM plans WHERE name='Professional'").get() || db.prepare('SELECT id FROM plans ORDER BY price_monthly LIMIT 1').get();
  if (!plan) return;
  const today = new Date().toISOString().slice(0, 10);
  db.prepare('INSERT OR IGNORE INTO subscriptions (property_id, plan_id, status, started_on, renews_on, updated_at) VALUES (?,?,?,?,?,?)')
    .run(propertyId, plan.id, status, today, status === 'trial' ? addDays(today, 30) : firstOfNextMonth(today), new Date().toISOString());
}

function upgrade(flag, fn) {
  if (db.prepare('SELECT 1 FROM settings WHERE key=?').get(flag)) return;
  tx(() => { fn(); db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(flag, new Date().toISOString()); });
}
function runUpgrades() {
  upgrade('upgrade_usernames', () => {
    for (const u of db.prepare('SELECT id FROM users WHERE username IS NULL ORDER BY id').all()) syncUsername(u.id);
  });
  upgrade('upgrade_departments', () => { for (const p of db.prepare('SELECT id FROM properties').all()) createDefaultDepartments(p.id); });
  upgrade('upgrade_billing', () => {
    const ins = db.prepare('INSERT OR IGNORE INTO plans (name, price_monthly, max_staff, description) VALUES (?,?,?,?)');
    for (const pl of PLANS) ins.run(...pl);
    const plan = new Map(db.prepare('SELECT id, name FROM plans').all().map((x) => [x.name, x.id]));
    for (const p of db.prepare('SELECT p.id, p.created_at, (SELECT COUNT(*) FROM staff s WHERE s.property_id=p.id AND s.active=1) AS n FROM properties p').all()) {
      const name = p.n > 50 ? 'Enterprise' : p.n > 15 ? 'Professional' : 'Starter';
      const today = new Date().toISOString().slice(0, 10);
      db.prepare('INSERT OR IGNORE INTO subscriptions (property_id, plan_id, status, started_on, renews_on, updated_at) VALUES (?,?,?,?,?,?)')
        .run(p.id, plan.get(name), 'active', String(p.created_at).slice(0, 10), firstOfNextMonth(today), new Date().toISOString());
    }
  });
  // A database from before owners existed: give the demo hotels their demo owners, so the Owners page isn't empty.
  upgrade('upgrade_demo_owners', () => {
    if (db.prepare("SELECT 1 FROM users WHERE role='owner'").get()) return;
    const hash = hashPassword('Owner@123'); const now = new Date().toISOString();
    for (const o of OWNERS) {
      const ids = o.properties.map((n) => db.prepare('SELECT id FROM properties WHERE name=? AND owner_id IS NULL').get(n)?.id).filter(Boolean);
      if (!ids.length) continue;
      const oid = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,company,phone,address,default_password,created_at)
        VALUES (?,?,?,'owner',?,?,?,1,?)`).run(o.name, o.email, hash, o.company, o.phone, o.address, now).lastInsertRowid);
      for (const id of ids) db.prepare('UPDATE properties SET owner_id=? WHERE id=?').run(oid, id);
      syncUsername(oid);
    }
  });
  // usernames for any account created without one
  for (const u of db.prepare('SELECT id FROM users WHERE username IS NULL').all()) syncUsername(u.id);
  upgrade('upgrade_announcement_audience', () => {
    // older announcements: a super admin's went to everyone (now: to owners); an owner's went to their hotels (now: to their managers)
    db.prepare("UPDATE announcements SET audience='owners', targets='', property_id=NULL WHERE audience='' AND created_by IN (SELECT id FROM users WHERE role='superadmin')").run();
    db.prepare("UPDATE announcements SET audience='managers' WHERE audience='' AND created_by IN (SELECT id FROM users WHERE role='owner')").run();
    db.prepare("UPDATE announcements SET audience='owners' WHERE audience=''").run();
  });
  upgrade('upgrade_owner_billing', () => {
    for (const o of db.prepare("SELECT id FROM users WHERE role='owner' AND id NOT IN (SELECT owner_id FROM owner_subscriptions)").all()) createOwnerSubscription(o.id);
  });
  upgrade('upgrade_demo_data_v2', seedDemoActivity);
  // Employees no longer sign in (decided 2026-12-10): turn off their accounts and sign them out. Their staff records stay.
  upgrade('upgrade_remove_employee_logins', () => {
    const ids = db.prepare("SELECT id FROM users WHERE role='employee'").all().map((u) => u.id);
    for (const id of ids) {
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      db.prepare('UPDATE staff SET user_id=NULL WHERE user_id=?').run(id);
      db.prepare('UPDATE users SET active=0 WHERE id=?').run(id);
    }
    db.prepare("UPDATE break_requests SET status='expired' WHERE status='pending'").run();
  });
  // SRS categories for breaks and leave.
  upgrade('upgrade_srs_categories', () => {
    const breakMap = { 'Short break': 'Tea/Coffee' };
    const leaveMap = { Vacation: 'Annual', Personal: 'Casual', Bereavement: 'Emergency' };
    for (const [a, b] of Object.entries(breakMap)) {
      db.prepare('UPDATE events SET reason_type=? WHERE reason_type=?').run(b, a);
      db.prepare('UPDATE break_requests SET reason_type=? WHERE reason_type=?').run(b, a);
    }
    for (const [a, b] of Object.entries(leaveMap)) db.prepare('UPDATE leave_requests SET type=? WHERE type=?').run(b, a);
    const fix = (v) => { try { const o = JSON.parse(v); for (const [a, b] of Object.entries(breakMap)) if (a in o) { o[b] ??= o[a]; delete o[a]; } return JSON.stringify(o); } catch { return v; } };
    for (const r of db.prepare("SELECT owner_id, value FROM owner_settings WHERE key='break_limits'").all()) db.prepare("UPDATE owner_settings SET value=? WHERE owner_id=? AND key='break_limits'").run(fix(r.value), r.owner_id);
    for (const r of db.prepare("SELECT value FROM settings WHERE key='break_limits'").all()) db.prepare("UPDATE settings SET value=? WHERE key='break_limits'").run(fix(r.value));
    // old permission names
    const perm = (v) => { try { const o = JSON.parse(v); if (o.manager && 'breaks_approve' in o.manager) { o.manager.breaks_review = o.manager.breaks_approve; delete o.manager.breaks_approve; } delete o.employee; return JSON.stringify(o); } catch { return v; } };
    for (const r of db.prepare("SELECT owner_id, value FROM owner_settings WHERE key='permissions'").all()) db.prepare("UPDATE owner_settings SET value=? WHERE owner_id=? AND key='permissions'").run(perm(r.value), r.owner_id);
    for (const r of db.prepare("SELECT value FROM settings WHERE key='permissions'").all()) db.prepare("UPDATE settings SET value=? WHERE key='permissions'").run(perm(r.value));
  });
  upgrade('upgrade_designations', () => { for (const p of db.prepare('SELECT id FROM properties').all()) createDefaultDesignations(p.id); });
  upgrade('upgrade_audit_property', () => {
    db.exec('UPDATE audit SET property_id=(SELECT property_id FROM users u WHERE u.id=audit.user_id) WHERE property_id IS NULL');
  });
  upgrade('upgrade_encrypt_2fa', () => {
    for (const u of db.prepare('SELECT id, totp_secret, totp_pending FROM users WHERE totp_secret IS NOT NULL OR totp_pending IS NOT NULL').all()) {
      const enc = (v) => (v && !String(v).startsWith('enc1:') ? encryptSecret(v) : v);
      db.prepare('UPDATE users SET totp_secret=?, totp_pending=? WHERE id=?').run(enc(u.totp_secret), enc(u.totp_pending), u.id);
    }
  });
  upgrade('upgrade_demo_data_v3', seedDemoActivityV3);
}

// ---------- demo data for the SRS additions: employment status, a shared employee, break reviews, a correction request ----------
function seedDemoActivityV3() {
  const owner = (u) => db.prepare("SELECT id FROM users WHERE role='owner' AND username=?").get(u)?.id;
  const R = owner('richard_owner@shiftdesk');
  const nowMs = Date.now(); const iso = (ms) => new Date(ms).toISOString();
  // Emergency and medical breaks older than two days count as already reviewed by the hotel's manager.
  db.prepare(`INSERT OR IGNORE INTO break_reviews (event_id, reviewed_by, reviewed_at, note)
    SELECT e.id, (SELECT u.id FROM users u WHERE u.role='manager' AND u.property_id=e.property_id ORDER BY u.id LIMIT 1), e.at, ''
    FROM events e WHERE e.type='break_start' AND e.reason_type IN ('Emergency','Medical') AND e.at < ?`).run(iso(nowMs - 2 * 864e5));
  if (!R) return;
  const hotel = (name) => db.prepare('SELECT id, timezone FROM properties WHERE name=? AND owner_id=?').get(name, R);
  const seaside = hotel('Seaside Grand Hotel'); const liberty = hotel('Liberty Square Hotel');
  if (!seaside || !liberty) return;
  const person = (pid, name) => db.prepare('SELECT id, user_id FROM staff WHERE property_id=? AND name=?').get(pid, name);
  // a few employment statuses
  const setStatus = (pid, name, st) => { const s = person(pid, name); if (s) db.prepare('UPDATE staff SET employment_status=? WHERE id=?').run(st, s.id); };
  setStatus(seaside.id, 'Ethan Clarke', 'Probation');
  setStatus(seaside.id, 'Sofia Ramirez', 'Seasonal');
  setStatus(liberty.id, 'Mason Clark', 'Seasonal');
  // Ava from Liberty Square also covers the front desk at Seaside Grand
  const ava = person(liberty.id, 'Ava Thompson');
  const front = db.prepare("SELECT id FROM departments WHERE property_id=? AND name='Front Office'").get(seaside.id)?.id ?? null;
  if (ava) {
    db.prepare('INSERT OR IGNORE INTO staff_assignments (staff_id, property_id, department_id, position, created_by, created_at) VALUES (?,?,?,?,?,?)')
      .run(ava.id, seaside.id, front, 'Front Desk Agent', R, iso(nowMs - 6 * 864e5));
    // two of her recent shifts were worked at Seaside Grand (both hotels are on New York time)
    const days = db.prepare("SELECT DISTINCT local_date FROM events WHERE staff_id=? AND type='out' AND at < ? ORDER BY local_date DESC LIMIT 2")
      .all(ava.id, iso(nowMs - 2 * 864e5)).map((r) => r.local_date);
    for (const d of days) db.prepare('UPDATE events SET property_id=? WHERE staff_id=? AND local_date=?').run(seaside.id, ava.id, d);
  }
  // Olivia (manager) asks Richard to fix her own check-in from two days ago
  const olivia = db.prepare("SELECT s.id, s.user_id FROM staff s JOIN users u ON u.id=s.user_id WHERE u.role='manager' AND s.property_id=? ORDER BY s.id LIMIT 1").get(seaside.id);
  if (olivia && !db.prepare('SELECT 1 FROM correction_requests WHERE staff_id=?').get(olivia.id)) {
    const ev = db.prepare("SELECT id, at FROM events WHERE staff_id=? AND type='in' AND at < ? ORDER BY at DESC LIMIT 1").get(olivia.id, iso(nowMs - 864e5));
    if (ev) db.prepare(`INSERT INTO correction_requests (event_id, staff_id, property_id, requested_by, current_at, requested_at, reason, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(ev.id, olivia.id, seaside.id, olivia.user_id, ev.at, iso(Date.parse(ev.at) - 20 * 60000), 'I arrived at 7:40 but the front desk tablet was offline, so I recorded my check-in late.', iso(nowMs - 5 * 3600000));
  }
  // one medical break today at Seaside Grand that is still waiting for review
  const sam = db.prepare("SELECT e.staff_id, e.at FROM events e WHERE e.property_id=? AND e.type='in' AND e.at > ? AND e.staff_id NOT IN (SELECT staff_id FROM events WHERE property_id=? AND at > ? AND type IN ('out','break_start')) ORDER BY e.at LIMIT 1")
    .get(seaside.id, iso(nowMs - 10 * 3600000), seaside.id, iso(nowMs - 10 * 3600000));
  if (sam && Date.parse(sam.at) + 2 * 3600000 < nowMs) {
    const mgr = olivia?.user_id ?? null;
    const at1 = new Date(Date.parse(sam.at) + 90 * 60000); const at2 = new Date(at1.getTime() + 22 * 60000);
    const d = localParts(at1, seaside.timezone).date;
    db.prepare('INSERT INTO events (staff_id, property_id, type, reason_type, note, at, local_date, recorded_by) VALUES (?,?,?,?,?,?,?,?)')
      .run(sam.staff_id, seaside.id, 'break_start', 'Medical', 'Felt dizzy - sat down with water and a snack', at1.toISOString(), d, mgr);
    db.prepare('INSERT INTO events (staff_id, property_id, type, reason_type, note, at, local_date, recorded_by) VALUES (?,?,?,?,?,?,?,?)')
      .run(sam.staff_id, seaside.id, 'break_end', null, '', at2.toISOString(), d, mgr);
  }
}

// ---------- demo activity: billing history, announcements, audit trail, leave and break requests ----------
// Runs once, only on the demo data (the three demo owners), so every page has something real-looking to show.
function seedDemoActivity() {
  const owners = new Map(db.prepare("SELECT username, id FROM users WHERE role='owner'").all().map((o) => [o.username, o.id]));
  const R = owners.get('richard_owner@shiftdesk'); const P = owners.get('priya_owner@shiftdesk'); const M = owners.get('michael_owner@shiftdesk');
  if (!R || !P || !M) return;
  const rnd = mulberry32(42);
  const nowMs = Date.now(); const iso = (ms) => new Date(ms).toISOString();
  const today = iso(nowMs).slice(0, 10);
  const hotelsOf = (oid) => db.prepare('SELECT id, name, timezone FROM properties WHERE owner_id=? ORDER BY name').all(oid);
  const admin = db.prepare("SELECT id FROM users WHERE role='superadmin' ORDER BY id LIMIT 1").get()?.id ?? null;

  // owner rules: each owner runs their hotels a little differently
  saveRules(P, { grace_minutes: 5, break_limits: { Lunch: 30, 'Tea/Coffee': 10, Emergency: 30, Medical: 30, Personal: 15, Other: 15 } });
  saveRules(M, { grace_minutes: 15, overtime_hours: 9 });

  // billing: Richard pays every month, Priya is behind, Michael is on a trial
  const plan = new Map(db.prepare('SELECT name, id, price_monthly FROM plans').all().map((x) => [x.name, x]));
  const monthStart = (k) => { const d = new Date(nowMs); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1)).toISOString().slice(0, 10); };
  const monthEnd = (k) => addDays(monthStart(k + 1), -1);
  const setSub = (oid, planName, status, started, renews) => db.prepare(`INSERT INTO owner_subscriptions (owner_id, plan_id, status, started_on, renews_on, notes, updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(owner_id) DO UPDATE SET plan_id=excluded.plan_id, status=excluded.status, started_on=excluded.started_on, renews_on=excluded.renews_on, notes=excluded.notes`)
    .run(oid, plan.get(planName).id, status, started, renews, status === 'past_due' ? 'Reminder sent - pays by check' : '', iso(nowMs));
  setSub(R, 'Professional', 'active', monthStart(-8), monthStart(1));
  setSub(P, 'Starter', 'past_due', monthStart(-6), monthStart(1));
  setSub(M, 'Professional', 'trial', addDays(today, -18), addDays(today, 12));
  if (!db.prepare('SELECT 1 FROM owner_invoices LIMIT 1').get()) {
    const ins = db.prepare(`INSERT INTO owner_invoices (number, owner_id, plan_name, hotels, price_per_hotel, period_start, period_end, amount, status, issued_on, due_on, paid_on, method, reference, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const seq = new Map();
    const number = (start) => { const y = start.slice(0, 4); const n = (seq.get(y) || 0) + 1; seq.set(y, n); return `INV-${y}-${String(n).padStart(4, '0')}`; };
    for (let k = -5; k <= 0; k++) {
      for (const [oid, planName, method] of [[R, 'Professional', 'Bank transfer'], [P, 'Starter', 'Check']]) {
        const pl = plan.get(planName); const hotels = hotelsOf(oid).length; const start = monthStart(k);
        const late = oid === P && k >= -1; // Priya hasn't paid last month or this month
        const today = iso(nowMs).slice(0, 10);
        const paid = (k < 0 && !late) || (k === 0 && oid === R); // Richard already paid this month
        const paidOn = !paid ? null : k === 0 ? [addDays(start, 2), today].sort()[0] : addDays(start, 3 + Math.floor(rnd() * 9));
        ins.run(number(start), oid, planName, hotels, pl.price_monthly, start, monthEnd(k), Math.round(hotels * pl.price_monthly * 100) / 100,
          paid ? 'paid' : 'due', start, addDays(start, 15), paidOn, paid ? method : '', paid ? `${method === 'Check' ? 'CHK' : 'TRX'}-${100000 + Math.floor(rnd() * 899999)}` : '', iso(nowMs));
      }
    }
  }

  // announcements: super admin -> owners, owner -> their managers
  const ann = db.prepare('INSERT INTO announcements (title, body, property_id, targets, audience, priority, created_by, created_at) VALUES (?,?,NULL,?,?,?,?,?)');
  const hrs = (h) => iso(nowMs - h * 3600000);
  if (!db.prepare("SELECT 1 FROM announcements WHERE audience='managers'").get()) {
    ann.run('Welcome to the owner portal', 'You can now see every hotel you own in one place: your managers, their attendance and your reports. Reply to support if anything looks wrong.', '', 'owners', 'normal', admin, hrs(80));
    ann.run('Scheduled maintenance: Sunday 2:00-3:00 AM ET', 'ShiftDesk will be unavailable for about an hour while we upgrade the servers. Ask your managers to record any check-ins on paper during that time.', '', 'owners', 'high', admin, hrs(26));
    ann.run('Reminder: your invoice is overdue', 'Last month\'s invoice is past its due date. Please arrange payment this week so your hotels stay on the Starter plan.', String(P), 'owners', 'high', admin, hrs(6));
    const ids = (oid) => hotelsOf(oid).map((h) => h.id);
    const one = (oid, name) => String(hotelsOf(oid).find((h) => h.name === name)?.id ?? '');
    ann.run('Holiday season staffing plan due Friday', 'Send me your December rota by Friday. Overtime over the holidays must be approved by me in advance.', ids(R).join(','), 'managers', 'normal', R, hrs(50));
    ann.run('Fire safety inspection on Thursday', 'The city inspector visits Thursday at 10 AM. Please check every fire door and extinguisher log before then.', one(R, 'Seaside Grand Hotel'), 'managers', 'high', R, hrs(5));
    ann.run('New pool cleaning schedule', 'From Monday the pool is cleaned at 6 AM and 3 PM. Put it on the housekeeping roster.', ids(P).join(','), 'managers', 'normal', P, hrs(30));
    ann.run('Winter heating checks this week', 'Ask maintenance to test the heating in every room before the cold weather arrives, and report any faults to me.', ids(M).join(','), 'managers', 'normal', M, hrs(44));
    ann.run('Lobby renovation starts Monday', 'The lobby will be partly closed for two weeks. Move the front desk to the side entrance and let guests know at check-in.', one(M, 'Lakeshore Lodge'), 'managers', 'high', M, hrs(20));
  }

  // leave and break requests at every hotel, so the Leave and Breaks pages have real entries
  const mgrOf = (pid) => db.prepare("SELECT id FROM users WHERE property_id=? AND role='manager' AND active=1 LIMIT 1").get(pid)?.id ?? null;
  const insLeave = db.prepare(`INSERT INTO leave_requests (staff_id, property_id, type, start_date, end_date, reason, status, decided_by, decided_at, decision_note, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const audits = [];
  const log = (userId, action, details, ms, ip) => audits.push([userId, action, details, ip, iso(ms)]);
  for (const p of db.prepare('SELECT id, name, timezone FROM properties WHERE owner_id IS NOT NULL').all()) {
    const mgr = mgrOf(p.id);
    const local = todayIn(p.timezone);
    const staff = db.prepare(`SELECT s.id, s.name, s.user_id FROM staff s LEFT JOIN users u ON u.id=s.user_id
      WHERE s.property_id=? AND s.active=1 AND (u.role IS NULL OR u.role='employee') ORDER BY (s.user_id IS NULL), s.id`).all(p.id);
    if (staff.length < 4 || db.prepare('SELECT 1 FROM leave_requests WHERE property_id=?').get(p.id)) continue;
    const [a, b, c, d] = staff;
    insLeave.run(a.id, p.id, 'Vacation', addDays(local, 6), addDays(local, 8), 'Family wedding out of state', 'pending', null, null, '', a.user_id ?? mgr, hrs(20));
    insLeave.run(b.id, p.id, 'Sick', addDays(local, -9), addDays(local, -8), 'Flu', 'approved', mgr, hrs(9 * 24), 'Get well soon', mgr, hrs(9 * 24));
    insLeave.run(c.id, p.id, 'Vacation', addDays(local, 14), addDays(local, 18), 'Annual trip', 'approved', mgr, hrs(3 * 24), '', c.user_id ?? mgr, hrs(5 * 24));
    insLeave.run(d.id, p.id, 'Personal', addDays(local, 2), addDays(local, 2), 'Moving apartment', 'rejected', mgr, hrs(30), 'We are short-staffed that day - please pick another date', d.user_id ?? mgr, hrs(40));
    const ip = `10.20.${p.id}.${10 + Math.floor(rnd() * 80)}`;
    log(a.user_id ?? mgr, 'leave.applied', `${a.name}: Vacation ${addDays(local, 6)} to ${addDays(local, 8)}`, nowMs - 20 * 3600000, ip);
    log(mgr, 'leave.approved', `${b.name}: Sick ${addDays(local, -9)} to ${addDays(local, -8)} (Get well soon)`, nowMs - 9 * 864e5, ip);
    log(mgr, 'leave.approved', `${c.name}: Vacation ${addDays(local, 14)} to ${addDays(local, 18)}`, nowMs - 3 * 864e5, ip);
    log(mgr, 'leave.rejected', `${d.name}: Personal ${addDays(local, 2)} to ${addDays(local, 2)} (We are short-staffed that day)`, nowMs - 30 * 3600000, ip);
    log(mgr, 'shift.updated', `${c.name}: 08:00-16:00 days 1,2,3,4,5`, nowMs - 4 * 864e5, ip);
    // the manager's daily sign-ins and the check-ins they recorded over the last three days
    for (let k = 6; k >= 0; k--) log(mgr, 'auth.login', '', nowMs - k * 864e5 - (8 + rnd()) * 3600000 + 6 * 3600000, ip);
    for (const e of db.prepare(`SELECT e.type, e.at, e.reason_type, s.name FROM events e JOIN staff s ON s.id=e.staff_id
        WHERE e.property_id=? AND e.at>=? ORDER BY e.at`).all(p.id, iso(nowMs - 3 * 864e5))) {
      log(mgr, `punch.${e.type}`, `${e.name}${e.reason_type ? ` (${e.reason_type})` : ''}`, Date.parse(e.at), ip);
    }
    for (const emp of staff.filter((x) => x.user_id)) for (let k = 4; k >= 0; k -= 2) log(emp.user_id, 'auth.login', '', nowMs - k * 864e5 - 2 * 3600000, `172.16.${p.id}.${20 + Math.floor(rnd() * 200)}`);
  }
  // what each owner did: sign-ins, hotel updates, manager accounts and announcements
  for (const [oid, ownerName] of [[R, 'Richard'], [P, 'Priya'], [M, 'Michael']]) {
    const ip = `203.0.113.${oid * 7 % 250}`;
    for (let k = 13; k >= 0; k -= 2) log(oid, 'auth.login', '', nowMs - k * 864e5 - 5 * 3600000, ip);
    const hs = hotelsOf(oid);
    log(oid, 'property.updated', `#${hs[0].id} ${hs[0].name}`, nowMs - 6 * 864e5, ip);
    const mg = db.prepare("SELECT id, username FROM users WHERE role='manager' AND property_id=?").get(hs[hs.length - 1].id);
    if (mg) log(oid, 'user.password_reset', `#${mg.id} ${mg.username}`, nowMs - 4 * 864e5, ip);
    for (const a of db.prepare("SELECT id, title, created_at FROM announcements WHERE created_by=?").all(oid)) log(oid, 'announcement.posted', `#${a.id} ${a.title} -> managers`, Date.parse(a.created_at), ip);
    if (ownerName === 'Priya') log(oid, 'auth.login_failed', 'priya_owner@shiftdesk', nowMs - 2 * 864e5, '198.51.100.23');
  }
  audits.sort((x, y) => x[4].localeCompare(y[4]));
  const insAudit = db.prepare('INSERT INTO audit (user_id, action, details, ip, at) VALUES (?,?,?,?,?)');
  for (const a of audits) if (Date.parse(a[4]) <= nowMs) insAudit.run(...a);
  // "last sign-in" follows the demo sign-ins above
  db.exec(`UPDATE users SET last_login=(SELECT MAX(at) FROM audit a WHERE a.user_id=users.id AND a.action='auth.login')
    WHERE last_login IS NULL AND EXISTS (SELECT 1 FROM audit a WHERE a.user_id=users.id AND a.action='auth.login')`);
}

export let FRESH_INSTALL = false;
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  tx(seed);
  FRESH_INSTALL = true;
}
runUpgrades();

