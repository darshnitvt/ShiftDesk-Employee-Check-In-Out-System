import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { addDays, todayIn, toMin, zonedToUtc, localParts, lateMinutes } from './time.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'shiftdesk.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
if (process.argv.includes('--reset')) {
  for (const f of [DB_FILE, DB_FILE + '-wal', DB_FILE + '-shm']) fs.rmSync(f, { force: true });
  console.log('Database reset - fresh demo data will be generated.');
}

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Hotel',
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin','manager')),
  property_id INTEGER REFERENCES properties(id),
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  last_login TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  user_id INTEGER UNIQUE REFERENCES users(id),
  name TEXT NOT NULL,
  position TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  shift_start TEXT NOT NULL DEFAULT '09:00',
  shift_end TEXT NOT NULL DEFAULT '17:00',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  property_id INTEGER NOT NULL REFERENCES properties(id),
  type TEXT NOT NULL CHECK (type IN ('in','break_start','break_end','out')),
  reason_type TEXT,
  note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  local_date TEXT NOT NULL,
  late_minutes INTEGER NOT NULL DEFAULT 0,
  recorded_by INTEGER REFERENCES users(id),
  edited_by INTEGER REFERENCES users(id),
  edited_at TEXT,
  edit_reason TEXT,
  original_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_staff_at ON events(staff_id, at);
CREATE INDEX IF NOT EXISTS idx_events_prop_date ON events(property_id, local_date);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
`);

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
export const DUMMY_HASH = hashPassword('dummy-password-for-timing');

export function getSettings() {
  const s = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  return { company_name: s.company_name || 'ShiftDesk', grace_minutes: Number(s.grace_minutes ?? 10) };
}

export function audit(userId, action, details = '', ip = '') {
  db.prepare('INSERT INTO audit (user_id, action, details, ip, at) VALUES (?,?,?,?,?)')
    .run(userId ?? null, action, String(details).slice(0, 500), ip, new Date().toISOString());
}

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- demo seed ----------
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seed() {
  const rnd = mulberry32(20261210);
  const between = (a, b) => Math.round(a + rnd() * (b - a));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const now = new Date();
  const nowIso = now.toISOString();
  const grace = 10;

  const insSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?,?)');
  insSetting.run('company_name', 'Horizon Hospitality Group');
  insSetting.run('grace_minutes', String(grace));

  const insProp = db.prepare('INSERT INTO properties (name,type,address,city,phone,timezone,created_at) VALUES (?,?,?,?,?,?,?)');
  const insUser = db.prepare('INSERT INTO users (name,email,password_hash,role,property_id,created_at) VALUES (?,?,?,?,?,?)');
  const insStaff = db.prepare('INSERT INTO staff (property_id,user_id,name,position,phone,email,shift_start,shift_end,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const insEvent = db.prepare('INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by) VALUES (?,?,?,?,?,?,?,?,?)');

  insUser.run('Alex Morgan', 'admin@demo.com', hashPassword('Admin@123'), 'superadmin', null, nowIso);
  const managerHash = hashPassword('Manager@123');

  const properties = [
    { name: 'Seaside Grand Hotel', type: 'Hotel', address: '1200 Ocean Drive', city: 'Miami, FL', phone: '+1 305 555 0142', tz: 'America/New_York',
      manager: ['Olivia Bennett', 'manager.seaside@demo.com', '08:00', '16:00'],
      staff: [['Daniel Brooks', 'Front Desk Agent', '07:00', '15:00'], ['Sofia Ramirez', 'Housekeeping', '08:00', '16:00'],
        ['Ethan Clarke', 'Concierge', '09:00', '17:00'], ['Grace Kim', 'Housekeeping', '08:00', '16:00'],
        ['Noah Patel', 'Maintenance', '10:00', '18:00'], ['Chloe Foster', 'Front Desk Agent', '15:00', '23:00'],
        ['Samuel Ortiz', 'Night Auditor', '23:00', '07:00']] },
    { name: 'Pinewood Motor Inn', type: 'Motel', address: '88 Highway 290 W', city: 'Austin, TX', phone: '+1 512 555 0178', tz: 'America/Chicago',
      manager: ['Marcus Reed', 'manager.pinewood@demo.com', '09:00', '17:00'],
      staff: [['Lily Turner', 'Front Desk Agent', '07:00', '15:00'], ['Jacob Hayes', 'Housekeeping', '09:00', '17:00'],
        ['Mia Collins', 'Housekeeping', '09:00', '17:00'], ['Ryan Walsh', 'Maintenance', '08:00', '16:00'],
        ['Ava Murphy', 'Night Auditor', '23:00', '07:00']] },
    { name: 'Royal Palm Residency', type: 'Hotel', address: 'SG Highway, Bodakdev', city: 'Ahmedabad, GJ', phone: '+91 79 5555 0123', tz: 'Asia/Kolkata',
      manager: ['Priya Sharma', 'manager.royalpalm@demo.com', '09:00', '18:00'],
      staff: [['Arjun Mehta', 'Front Office Executive', '08:00', '16:00'], ['Kavya Iyer', 'Guest Relations', '10:00', '18:00'],
        ['Rohan Desai', 'Housekeeping', '08:00', '16:00'], ['Neha Joshi', 'Housekeeping', '08:00', '16:00'],
        ['Vikram Singh', 'Security', '20:00', '04:00'], ['Ananya Rao', 'F&B Associate', '11:00', '19:00']] },
  ];

  const lateNotes = ['Traffic on the highway', 'Bus was delayed', 'Dropped kids at school', 'Car trouble', ''];
  const emergencyNotes = ['Family emergency call', 'Child unwell - school called', 'Medical appointment', 'Urgent bank visit'];

  for (const p of properties) {
    const pid = Number(insProp.run(p.name, p.type, p.address, p.city, p.phone, p.tz, nowIso).lastInsertRowid);
    const [mName, mEmail, ms, me] = p.manager;
    const uid = Number(insUser.run(mName, mEmail, managerHash, 'manager', pid, nowIso).lastInsertRowid);
    const people = [{ name: mName, position: 'Property Manager', start: ms, end: me, user: uid, email: mEmail }]
      .concat(p.staff.map(([name, position, start, end]) => ({ name, position, start, end, user: null, email: '' })));

    const today = todayIn(p.tz);
    for (const person of people) {
      const phone = `${p.phone.slice(0, -4)}${between(1000, 9999)}`;
      const email = person.email || `${person.name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;
      const sid = Number(insStaff.run(pid, person.user, person.name, person.position, phone, email, person.start, person.end, nowIso).lastInsertRowid);

      const startMin = toMin(person.start);
      const dur = ((toMin(person.end) - startMin + 1440) % 1440) || 480;
      const dayOff = sid % 7;

      for (let k = 13; k >= 0; k--) {
        const date = addDays(today, -k);
        if ((k + dayOff) % 7 === 0) continue; // one day off a week
        const isLate = rnd() < 0.15;
        const inMin = startMin + (isLate ? between(12, 35) : between(-12, 6));
        const evs = [];
        evs.push({ type: 'in', min: inMin, note: isLate ? pick(lateNotes) : '' });
        if (rnd() < 0.12) {
          const b = startMin + Math.round(dur * 0.3);
          evs.push({ type: 'break_start', min: b, reason: 'Emergency', note: pick(emergencyNotes) });
          evs.push({ type: 'break_end', min: b + between(12, 25) });
        }
        if (dur >= 420 && rnd() < 0.9) {
          const b = startMin + Math.round(dur / 2) + between(-30, 30);
          evs.push({ type: 'break_start', min: b, reason: 'Lunch', note: '' });
          evs.push({ type: 'break_end', min: b + between(28, 45) });
        }
        evs.push({ type: 'out', min: startMin + dur + between(-5, 20), note: '' });

        for (const e of evs) {
          const at = zonedToUtc(date, e.min, p.tz);
          if (at > now) break;
          const late = e.type === 'in' ? lateMinutes(at, person.start, p.tz, grace) : 0;
          insEvent.run(sid, pid, e.type, e.reason ?? null, e.note ?? '', at.toISOString(), localParts(at, p.tz).date, late, uid);
        }
      }
    }
  }
  audit(null, 'system.seed', 'Demo data generated');
}

if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  tx(seed);
  console.log('Demo data created.');
}
