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
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'Hotel',
  address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'America/New_York', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin','manager')), property_id INTEGER REFERENCES properties(id),
  active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0, last_login TEXT, created_at TEXT NOT NULL
);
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
export const BREAK_REASONS = ['Lunch', 'Short break', 'Emergency', 'Personal', 'Other'];
const DEFAULTS = {
  company_name: 'Horizon Hospitality Group',
  timezone: 'America/New_York',
  grace_minutes: 10,
  overtime_hours: 8,
  no_show_minutes: 30,
  missing_checkout_minutes: 30,
  break_limits: { Lunch: 30, 'Short break': 15, Emergency: 30, Personal: 20, Other: 15 },
};
export function getSettings() {
  const raw = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  const s = structuredClone(DEFAULTS);
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'break_limits') { try { Object.assign(s.break_limits, JSON.parse(v)); } catch { /* keep defaults */ } }
    else if (typeof DEFAULTS[k] === 'number') s[k] = Number(v);
    else if (k in DEFAULTS) s[k] = v;
  }
  return s;
}
export function saveSettings(values) {
  const up = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(values)) up.run(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
}

export function audit(userId, action, details = '', ip = '') {
  db.prepare('INSERT INTO audit (user_id, action, details, ip, at) VALUES (?,?,?,?,?)')
    .run(userId ?? null, action, String(details).slice(0, 500), ip, new Date().toISOString());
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

  const insProp = db.prepare('INSERT INTO properties (name,type,address,city,phone,timezone,created_at) VALUES (?,?,?,?,?,?,?)');
  const insUser = db.prepare('INSERT INTO users (name,email,password_hash,role,property_id,default_password,created_at) VALUES (?,?,?,?,?,1,?)');
  const insStaff = db.prepare(`INSERT INTO staff (property_id,user_id,name,position,phone,email,shift_start,shift_end,hourly_rate,hire_date,
    emergency_name,emergency_phone,address,work_days,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insEvent = db.prepare('INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by) VALUES (?,?,?,?,?,?,?,?,?)');

  insUser.run('Alex Morgan', 'admin@shiftdesk.local', hashPassword('Admin@123'), 'superadmin', null, nowIso);
  const managerHash = hashPassword('Manager@123');
  let phoneSeq = 100;
  const phone = (area) => `(${area}) 555-${String(phoneSeq++ % 100 + 100).padStart(4, '0')}`;

  PROPERTIES.forEach((p, pi) => {
    const pid = Number(insProp.run(p.name, p.type, p.address, p.city, `(${p.area}) 555-0100`, p.tz, nowIso).lastInsertRowid);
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
  audit(null, 'system.initialized', 'Initial properties, accounts and attendance history created');
}

export let FRESH_INSTALL = false;
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  tx(seed);
  FRESH_INSTALL = true;
}
