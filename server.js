// ShiftDesk - multi-property staff attendance server (zero npm dependencies)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, BACKUP_DIR, hashPassword, verifyPassword, DUMMY_HASH, getSettings, saveSettings, audit, tx, BREAK_REASONS, FRESH_INSTALL } from './src/db.js';
import { localParts, zonedToUtc, addDays, toMin, isValidTz, todayIn, lateMinutes, buildShifts, worksOn, shiftInstance } from './src/time.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 8 * 3600 * 1000;
const SECURE_COOKIE = process.env.NODE_ENV === 'production';

// ------------------------------------------------------------------ helpers
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

const str = (v, max = 200) => (typeof v === 'string' ? v.trim() : '').slice(0, max);
const need = (v, label) => (v === '' || v == null ? fail(400, `${label} is required`) : v);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const WORK_DAYS = /^[0-6](,[0-6]){0,6}$/;
const PROPERTY_TYPES = ['Hotel', 'Motel', 'Resort', 'Inn', 'Lodge', 'Suites', 'Other'];
const NOTE_REQUIRED = ['Emergency', 'Other'];
const inList = (arr) => (arr.length ? `(${arr.map(() => '?').join(',')})` : '(NULL)');
const passwordOk = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 128 && /[A-Za-z]/.test(p) && /\d/.test(p);
const PASSWORD_RULE = 'Password must be at least 8 characters and include a letter and a number';
const asBool = (v) => (v === true || v === 1 || v === '1' ? 1 : 0);
const isAdminUser = (u) => u.role === 'superadmin';
const round1 = (n) => Math.round(n * 10) / 10;
const money = (n) => Math.round(n * 100) / 100;
const fmtMin = (m) => { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const clockIn = (ms, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));

function statusOf(lastType) {
  if (lastType === 'in' || lastType === 'break_end') return 'on_duty';
  if (lastType === 'break_start') return 'on_break';
  return 'off';
}
const ALLOWED = { off: ['in'], on_duty: ['break_start', 'out'], on_break: ['break_end', 'out'] };

function publicUser(u) {
  const p = u.property_id ? db.prepare('SELECT name, timezone, city FROM properties WHERE id=?').get(u.property_id) : null;
  const s = db.prepare('SELECT id FROM staff WHERE user_id=?').get(u.id);
  return { id: u.id, name: u.name, email: u.email, role: u.role, property_id: u.property_id,
    property_name: p?.name ?? null, property_city: p?.city ?? null, timezone: p?.timezone ?? getSettings().timezone, staff_id: s?.id ?? null,
    must_change_password: !!u.must_change_password, default_password: !!u.default_password };
}

function scopeIds(user) {
  if (isAdminUser(user)) return db.prepare('SELECT id FROM properties').all().map((r) => r.id);
  return user.property_id ? [user.property_id] : [];
}
function assertProperty(user, pid) {
  if (!db.prepare('SELECT 1 FROM properties WHERE id=?').get(pid)) fail(404, 'Property not found');
  if (!isAdminUser(user) && user.property_id !== pid) fail(403, 'You do not have access to this property');
}
function propsFromQuery(user, q) {
  const pid = q.get('property_id');
  if (pid) { const id = Number(pid); assertProperty(user, id); return [id]; }
  return scopeIds(user);
}
function staffInScope(user, id) {
  const s = db.prepare('SELECT s.*, p.timezone, p.name AS property_name FROM staff s JOIN properties p ON p.id=s.property_id WHERE s.id=?').get(id);
  if (!s) fail(404, 'Staff member not found');
  assertProperty(user, s.property_id);
  return s;
}
/** Pay data is visible to the owner (super admin) only. */
function stripPay(user, row) { if (!isAdminUser(user)) delete row.hourly_rate; return row; }

// --------------------------------------------------------- login rate limit
const attempts = new Map();
function checkLock(key) {
  const a = attempts.get(key);
  if (a?.until && a.until > Date.now()) fail(429, `Too many failed attempts. Try again in ${Math.ceil((a.until - Date.now()) / 60000)} min.`);
}
function registerFail(key) {
  const a = attempts.get(key) || { count: 0, until: 0 };
  a.count++;
  if (a.count >= 5) { a.until = Date.now() + 15 * 60 * 1000; a.count = 0; }
  attempts.set(key, a);
}

// --------------------------------------------------------------- sessions
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?,?,?,?)')
    .run(sha256(token), userId, Date.now() + SESSION_TTL_MS, new Date().toISOString());
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${SECURE_COOKIE ? '; Secure' : ''}`);
}
function readSession(req) {
  const m = /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,})/.exec(req.headers.cookie || '');
  if (!m) return null;
  return db.prepare(`SELECT u.*, s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at > ? AND u.active=1`).get(sha256(m[1]), Date.now()) || null;
}

// ------------------------------------------------------------------ router
const routes = [];
function route(method, pattern, roles, handler) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '(\\d+)'; }) + '$');
  routes.push({ method, re, keys, roles, handler });
}
const ANY = 'any';
const ADMIN = ['superadmin'];

// ================================================================== AUTH
route('POST', '/api/auth/login', null, ({ body, ip, res }) => {
  const email = str(body.email, 120).toLowerCase();
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  if (!email || !password) fail(400, 'Email and password are required');
  const key = `${ip}|${email}`;
  checkLock(key);
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const ok = verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok || !user.active) {
    registerFail(key);
    audit(user?.id, 'auth.login_failed', email, ip);
    fail(401, 'Invalid email or password');
  }
  attempts.delete(key);
  createSession(res, user.id);
  db.prepare('UPDATE users SET last_login=? WHERE id=?').run(new Date().toISOString(), user.id);
  audit(user.id, 'auth.login', '', ip);
  return { user: publicUser(user), settings: getSettings() };
});

route('POST', '/api/auth/logout', ANY, ({ user, res, ip }) => {
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(user.token_hash);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  audit(user.id, 'auth.logout', '', ip);
  return { ok: true };
});

route('GET', '/api/me', ANY, ({ user }) => ({ user: publicUser(user), settings: getSettings() }));

route('PUT', '/api/me', ANY, ({ user, body, ip }) => {
  const name = need(str(body.name, 80), 'Name');
  const email = need(str(body.email, 120).toLowerCase(), 'Email');
  if (!EMAIL.test(email)) fail(400, 'Enter a valid email address');
  if (db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(email, user.id)) fail(409, 'Another account already uses this email');
  tx(() => {
    db.prepare('UPDATE users SET name=?, email=? WHERE id=?').run(name, email, user.id);
    db.prepare('UPDATE staff SET name=?, email=? WHERE user_id=?').run(name, email, user.id);
  });
  audit(user.id, 'user.profile_updated', `${name} <${email}>`, ip);
  return { user: publicUser({ ...user, name, email }) };
});

route('POST', '/api/me/password', ANY, ({ user, body, ip }) => {
  if (!verifyPassword(String(body.current ?? ''), user.password_hash)) fail(400, 'Current password is incorrect');
  if (!passwordOk(body.next)) fail(400, PASSWORD_RULE);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0, default_password=0 WHERE id=?').run(hashPassword(body.next), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, user.token_hash);
  audit(user.id, 'user.password_changed', 'self', ip);
  return { ok: true };
});

// ============================================================== SETTINGS
route('GET', '/api/settings', ANY, () => getSettings());
route('PUT', '/api/settings', ADMIN, ({ user, body, ip }) => {
  const int = (v, label, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be ${min}-${max}`); return n; };
  const v = {
    company_name: need(str(body.company_name, 80), 'Company name'),
    timezone: isValidTz(str(body.timezone, 60)) ? str(body.timezone, 60) : fail(400, 'Invalid time zone'),
    grace_minutes: int(body.grace_minutes, 'Grace period', 0, 120),
    overtime_hours: int(body.overtime_hours, 'Overtime threshold', 4, 16),
    no_show_minutes: int(body.no_show_minutes, 'No-show alert', 5, 240),
    missing_checkout_minutes: int(body.missing_checkout_minutes, 'Missing check-out alert', 5, 480),
    break_limits: Object.fromEntries(BREAK_REASONS.map((r) => [r, int(body.break_limits?.[r], `${r} limit`, 5, 120)])),
  };
  saveSettings(v);
  audit(user.id, 'settings.updated', JSON.stringify(v).slice(0, 400), ip);
  return getSettings();
});

// ============================================================ PROPERTIES
route('GET', '/api/properties', ANY, ({ user }) => {
  const ids = scopeIds(user);
  return db.prepare(`SELECT p.*,
      (SELECT COUNT(*) FROM staff s WHERE s.property_id=p.id AND s.active=1) AS staff_count,
      (SELECT group_concat(u.name, ', ') FROM users u WHERE u.property_id=p.id AND u.role='manager' AND u.active=1) AS managers
    FROM properties p WHERE p.id IN ${inList(ids)} ORDER BY p.name`).all(...ids);
});
function propertyInput(body) {
  const v = {
    name: need(str(body.name, 80), 'Property name'),
    type: PROPERTY_TYPES.includes(body.type) ? body.type : fail(400, 'Invalid property type'),
    address: str(body.address, 160), city: str(body.city, 80), phone: str(body.phone, 40),
    timezone: str(body.timezone, 60) || getSettings().timezone,
  };
  if (!isValidTz(v.timezone)) fail(400, 'Invalid time zone');
  return v;
}
route('POST', '/api/properties', ADMIN, ({ user, body, ip }) => {
  const v = propertyInput(body);
  const id = Number(db.prepare('INSERT INTO properties (name,type,address,city,phone,timezone,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(v.name, v.type, v.address, v.city, v.phone, v.timezone, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'property.created', `#${id} ${v.name}`, ip);
  return { id };
});
route('PUT', '/api/properties/:id', ADMIN, ({ user, body, params, ip }) => {
  assertProperty(user, params.id);
  const v = propertyInput(body);
  db.prepare('UPDATE properties SET name=?,type=?,address=?,city=?,phone=?,timezone=?,active=? WHERE id=?')
    .run(v.name, v.type, v.address, v.city, v.phone, v.timezone, body.active === undefined ? 1 : asBool(body.active), params.id);
  audit(user.id, 'property.updated', `#${params.id} ${v.name}`, ip);
  return { ok: true };
});

// ================================================================= USERS
route('GET', '/api/users', ADMIN, () => db.prepare(`SELECT u.id,u.name,u.email,u.role,u.property_id,u.active,u.last_login,u.created_at,u.default_password,
    p.name AS property_name, p.city AS property_city,
    (SELECT COUNT(*) FROM events e WHERE e.recorded_by=u.id AND e.at >= ?) AS punches_24h
    FROM users u LEFT JOIN properties p ON p.id=u.property_id ORDER BY u.role DESC, p.name, u.name`).all(new Date(Date.now() - 864e5).toISOString()));

function userInput(body) {
  const v = {
    name: need(str(body.name, 80), 'Name'),
    email: need(str(body.email, 120).toLowerCase(), 'Email'),
    role: ['superadmin', 'manager'].includes(body.role) ? body.role : fail(400, 'Invalid role'),
    property_id: body.property_id ? Number(body.property_id) : null,
  };
  if (!EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (v.role === 'manager') {
    if (!v.property_id || !db.prepare('SELECT 1 FROM properties WHERE id=?').get(v.property_id)) fail(400, 'Managers must be assigned to a property');
  } else v.property_id = null;
  return v;
}
route('POST', '/api/users', ADMIN, ({ user, body, ip }) => {
  const v = userInput(body);
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(v.email)) fail(409, 'A user with this email already exists');
  const shiftStart = HHMM.test(body.shift_start) ? body.shift_start : '09:00';
  const shiftEnd = HHMM.test(body.shift_end) ? body.shift_end : '17:00';
  const id = tx(() => {
    const now = new Date().toISOString();
    const uid = Number(db.prepare('INSERT INTO users (name,email,password_hash,role,property_id,must_change_password,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(v.name, v.email, hashPassword(body.password), v.role, v.property_id, asBool(body.must_change_password), now).lastInsertRowid);
    if (v.role === 'manager') {
      db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,phone,shift_start,shift_end,work_days,hire_date,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(v.property_id, uid, v.name, 'Property Manager', v.email, str(body.phone, 40), shiftStart, shiftEnd, '1,2,3,4,5', now.slice(0, 10), now);
    }
    return uid;
  });
  audit(user.id, 'user.created', `#${id} ${v.email} (${v.role})`, ip);
  return { id };
});
route('PUT', '/api/users/:id', ADMIN, ({ user, body, params, ip }) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(params.id) || fail(404, 'User not found');
  const v = userInput(body);
  const active = body.active === undefined ? target.active : asBool(body.active);
  if (target.id === user.id && (v.role !== 'superadmin' || !active)) fail(400, 'You cannot demote or deactivate your own account');
  if (db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(v.email, target.id)) fail(409, 'A user with this email already exists');
  tx(() => {
    db.prepare('UPDATE users SET name=?,email=?,role=?,property_id=?,active=? WHERE id=?').run(v.name, v.email, v.role, v.property_id, active, target.id);
    const linked = db.prepare('SELECT id FROM staff WHERE user_id=?').get(target.id);
    if (v.role === 'manager') {
      if (linked) db.prepare('UPDATE staff SET name=?, email=?, property_id=?, active=? WHERE id=?').run(v.name, v.email, v.property_id, active, linked.id);
      else db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,work_days,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(v.property_id, target.id, v.name, 'Property Manager', v.email, '1,2,3,4,5', new Date().toISOString());
    } else if (linked) db.prepare('UPDATE staff SET active=0 WHERE id=?').run(linked.id);
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  });
  audit(user.id, 'user.updated', `#${target.id} ${v.email} role=${v.role} active=${active}`, ip);
  return { ok: true };
});
route('POST', '/api/users/:id/reset-password', ADMIN, ({ user, body, params, ip }) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(params.id) || fail(404, 'User not found');
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1, default_password=0 WHERE id=?').run(hashPassword(body.password), target.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  audit(user.id, 'user.password_reset', `#${target.id} ${target.email}`, ip);
  return { ok: true };
});

// ================================================================= STAFF
function currentShifts(rows) {
  const map = new Map();
  const q = db.prepare('SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events WHERE staff_id=? AND at>=? ORDER BY at, id');
  for (const r of rows.filter((x) => x.status !== 'off' && x.in_at)) {
    const [s] = buildShifts(q.all(r.id, r.in_at));
    if (s) map.set(r.id, { workedMs: s.workedMs, breakMs: s.liveBreakMs ?? s.breakMs, breaks: s.breaks, stale: !!s.stale });
  }
  return map;
}

function staffBoard(pids, includeInactive) {
  const rows = db.prepare(`SELECT s.id, s.property_id, s.user_id, s.name, s.position, s.phone, s.email, s.shift_start, s.shift_end, s.work_days,
      s.hourly_rate, s.hire_date, s.active, p.name AS property_name, p.timezone,
      le.type AS last_type, le.at AS last_at, le.reason_type AS last_reason, le.note AS last_note,
      li.at AS in_at, li.late_minutes AS in_late, li.local_date AS in_date
    FROM staff s JOIN properties p ON p.id=s.property_id
    LEFT JOIN events le ON le.id=(SELECT id FROM events WHERE staff_id=s.id ORDER BY at DESC, id DESC LIMIT 1)
    LEFT JOIN events li ON li.id=(SELECT id FROM events WHERE staff_id=s.id AND type='in' ORDER BY at DESC, id DESC LIMIT 1)
    WHERE s.property_id IN ${inList(pids)} ${includeInactive ? '' : 'AND s.active=1'}
    ORDER BY p.name, (s.user_id IS NULL), s.name`).all(...pids);
  for (const r of rows) r.status = statusOf(r.last_type);
  const shifts = currentShifts(rows);
  for (const r of rows) r.shift = shifts.get(r.id) || null;
  return rows;
}

route('GET', '/api/staff', ANY, ({ user, query }) => staffBoard(propsFromQuery(user, query), query.get('include_inactive') === '1').map((r) => stripPay(user, r)));

/** Full employee profile: details, statistics, daily hours and attendance history. */
route('GET', '/api/staff/:id', ANY, ({ user, params, query }) => {
  const s = staffInScope(user, params.id);
  const days = [7, 14, 30, 90].includes(Number(query.get('days'))) ? Number(query.get('days')) : 30;
  const tz = s.timezone;
  const today = todayIn(tz);
  const from = addDays(today, -(days - 1));
  const live = staffBoard([s.property_id], true).find((r) => r.id === s.id);
  const evs = db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE staff_id=? AND local_date>=? AND local_date<=? ORDER BY at, id`).all(s.id, from, addDays(today, 1));
  const shifts = buildShifts(evs).filter((x) => x.date >= from && x.date <= today);

  const byDay = new Map();
  for (const sh of shifts) byDay.set(sh.date, (byDay.get(sh.date) || 0) + sh.workedMs);
  const startDate = [s.hire_date, s.created_at?.slice(0, 10)].filter(Boolean).sort()[0] || from;
  const chart = Array.from({ length: days }, (_, i) => {
    const d = addDays(from, i);
    return { date: d, hours: round1((byDay.get(d) || 0) / 3600000), scheduled: worksOn(s, d) && d >= startDate };
  });
  const workedMs = shifts.reduce((a, x) => a + x.workedMs, 0);
  const breakMs = shifts.reduce((a, x) => a + (x.liveBreakMs ?? x.breakMs), 0);
  const late = shifts.filter((x) => x.late > 0);
  const absentDates = chart.filter((c) => c.scheduled && c.date < today && !byDay.has(c.date)).map((c) => c.date);
  const stats = {
    hours: round1(workedMs / 3600000), daysWorked: new Set(shifts.map((x) => x.date)).size, shifts: shifts.length,
    avgShift: shifts.length ? round1(workedMs / shifts.length / 3600000) : 0,
    late: late.length, lateMinutes: late.reduce((a, x) => a + x.late, 0),
    onTimeRate: shifts.length ? Math.round(((shifts.length - late.length) / shifts.length) * 100) : null,
    breakHours: round1(breakMs / 3600000), breaks: shifts.reduce((a, x) => a + x.breaks, 0),
    absences: absentDates.length,
    scheduledDays: chart.filter((c) => c.scheduled && c.date <= today).length,
  };
  if (isAdminUser(user)) stats.earnings = money((workedMs / 3600000) * (s.hourly_rate || 0));

  const history = [
    ...shifts.map((x) => ({ date: x.date, start: new Date(x.start).toISOString(), end: x.end ? new Date(x.end).toISOString() : null,
      open: x.open, stale: !!x.stale, workedMs: x.workedMs, breakMs: x.liveBreakMs ?? x.breakMs, breaks: x.breaks, late: x.late,
      inNote: x.inNote, outNote: x.outNote, reasons: x.reasons })),
    ...absentDates.map((d) => ({ date: d, absent: true })),
  ].sort((a, b) => (a.date === b.date ? (b.start || '').localeCompare(a.start || '') : b.date.localeCompare(a.date)));

  const todayEvents = db.prepare(`SELECT e.id, e.type, e.reason_type, e.note, e.at, e.late_minutes, u.name AS recorded_by_name
    FROM events e LEFT JOIN users u ON u.id=e.recorded_by WHERE e.staff_id=? AND e.local_date=? ORDER BY e.at, e.id`).all(s.id, today);
  const lifetime = db.prepare("SELECT MIN(local_date) AS first_shift, COUNT(*) AS shifts FROM events WHERE staff_id=? AND type='in'").get(s.id);

  const profile = { ...s, ...live, emergency_name: s.emergency_name, emergency_phone: s.emergency_phone, address: s.address, notes: s.notes, created_at: s.created_at };
  return { staff: stripPay(user, profile), days, from, to: today, stats, chart, history, today: todayEvents, lifetime };
});

function staffInput(body, isAdmin) {
  const v = {
    name: need(str(body.name, 80), 'Name'), position: str(body.position, 60), phone: str(body.phone, 40),
    email: str(body.email, 120).toLowerCase(),
    shift_start: HHMM.test(body.shift_start) ? body.shift_start : fail(400, 'Shift start must be HH:MM'),
    shift_end: HHMM.test(body.shift_end) ? body.shift_end : fail(400, 'Shift end must be HH:MM'),
    work_days: WORK_DAYS.test(String(body.work_days || '')) ? String(body.work_days) : fail(400, 'Choose at least one working day'),
    hire_date: body.hire_date ? (DATE.test(body.hire_date) ? body.hire_date : fail(400, 'Invalid hire date')) : null,
    emergency_name: str(body.emergency_name, 100), emergency_phone: str(body.emergency_phone, 40),
    address: str(body.address, 160), notes: str(body.notes, 1000),
  };
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (isAdmin && body.hourly_rate !== undefined && body.hourly_rate !== '') {
    const r = Number(body.hourly_rate);
    if (!Number.isFinite(r) || r < 0 || r > 1000) fail(400, 'Hourly rate must be between 0 and 1000');
    v.hourly_rate = money(r);
  }
  return v;
}
route('POST', '/api/staff', ANY, ({ user, body, ip }) => {
  const pid = isAdminUser(user) ? Number(body.property_id) : user.property_id;
  assertProperty(user, pid);
  const v = staffInput(body, isAdminUser(user));
  const id = Number(db.prepare(`INSERT INTO staff (property_id,name,position,phone,email,shift_start,shift_end,work_days,hire_date,emergency_name,emergency_phone,address,notes,hourly_rate,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(pid, v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, v.work_days, v.hire_date,
    v.emergency_name, v.emergency_phone, v.address, v.notes, v.hourly_rate ?? 0, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'staff.created', `#${id} ${v.name}`, ip);
  return { id };
});
route('PUT', '/api/staff/:id', ANY, ({ user, body, params, ip }) => {
  const s = staffInScope(user, params.id);
  const v = staffInput(body, isAdminUser(user));
  let pid = s.property_id;
  if (isAdminUser(user) && body.property_id && Number(body.property_id) !== pid) {
    if (s.user_id) fail(400, "Move a manager by changing their account's property under Managers");
    pid = Number(body.property_id); assertProperty(user, pid);
  }
  let active = body.active === undefined ? s.active : asBool(body.active);
  if (s.user_id) { active = s.active; v.name = s.name; v.email = s.email; }
  if (!active && statusOf(db.prepare('SELECT type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id)?.type) !== 'off') {
    fail(400, 'Check this person out before deactivating them');
  }
  db.prepare(`UPDATE staff SET property_id=?,name=?,position=?,phone=?,email=?,shift_start=?,shift_end=?,work_days=?,hire_date=?,
    emergency_name=?,emergency_phone=?,address=?,notes=?,hourly_rate=?,active=? WHERE id=?`)
    .run(pid, v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, v.work_days, v.hire_date, v.emergency_name, v.emergency_phone,
      v.address, v.notes, v.hourly_rate ?? s.hourly_rate, active, s.id);
  audit(user.id, 'staff.updated', `#${s.id} ${v.name} active=${active}`, ip);
  return { ok: true };
});

// ------------------------------------------------------------- punching
route('POST', '/api/staff/:id/punch', ANY, ({ user, body, params, ip }) => {
  const s = staffInScope(user, params.id);
  if (!s.active) fail(400, 'This staff member is inactive');
  const type = body.type;
  const last = db.prepare('SELECT type, at FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id);
  const status = statusOf(last?.type);
  if (!ALLOWED[status].includes(type)) fail(409, 'That action is not available right now - the board may be out of date. Refresh and try again.');
  let reason = null;
  const note = str(body.note, 300);
  if (type === 'break_start') {
    reason = BREAK_REASONS.includes(body.reason_type) ? body.reason_type : fail(400, 'Choose a reason for the break');
    if (NOTE_REQUIRED.includes(reason) && !note) fail(400, `Please describe the ${reason.toLowerCase()} reason`);
  }
  const now = new Date();
  const at = new Date(Math.max(now.getTime(), last ? Date.parse(last.at) + 1000 : 0)); // server clock only
  const { grace_minutes } = getSettings();
  const local = localParts(at, s.timezone).date;
  const late = type === 'in' ? lateMinutes(at, s.shift_start, s.timezone, grace_minutes) : 0;
  const ins = db.prepare('INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by) VALUES (?,?,?,?,?,?,?,?,?)');
  tx(() => {
    if (type === 'out' && status === 'on_break') ins.run(s.id, s.property_id, 'break_end', null, 'Auto-ended at check-out', at.toISOString(), local, 0, user.id);
    ins.run(s.id, s.property_id, type, reason, note, at.toISOString(), local, late, user.id);
  });
  audit(user.id, `punch.${type}`, `${s.name}${reason ? ` (${reason})` : ''}${note ? `: ${note}` : ''}`, ip);
  return { ok: true, at: at.toISOString(), late_minutes: late };
});

// ================================================================ EVENTS
route('GET', '/api/events', ANY, ({ user, query }) => {
  const pids = propsFromQuery(user, query);
  const where = [`e.property_id IN ${inList(pids)}`];
  const args = [...pids];
  const sid = Number(query.get('staff_id'));
  if (sid) { where.push('e.staff_id=?'); args.push(sid); }
  const from = query.get('from'); const to = query.get('to');
  if (from && DATE.test(from)) { where.push('e.local_date>=?'); args.push(from); }
  if (to && DATE.test(to)) { where.push('e.local_date<=?'); args.push(to); }
  const type = query.get('type');
  if (['in', 'out', 'break_start', 'break_end'].includes(type)) { where.push('e.type=?'); args.push(type); }
  if (query.get('late') === '1') where.push('e.late_minutes>0');
  return db.prepare(`SELECT e.id, e.staff_id, e.property_id, e.type, e.reason_type, e.note, e.at, e.local_date, e.late_minutes,
      e.edited_at, e.edit_reason, e.original_at, s.name AS staff_name, s.position, p.name AS property_name, p.timezone,
      u.name AS recorded_by_name, ed.name AS edited_by_name
    FROM events e JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id
    LEFT JOIN users u ON u.id=e.recorded_by LEFT JOIN users ed ON ed.id=e.edited_by
    WHERE ${where.join(' AND ')} ORDER BY e.at DESC, e.id DESC LIMIT 1000`).all(...args);
});

route('PATCH', '/api/events/:id', ANY, ({ user, body, params, ip }) => {
  const e = db.prepare('SELECT e.*, s.shift_start, s.name AS staff_name, p.timezone FROM events e JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id WHERE e.id=?')
    .get(params.id) || fail(404, 'Entry not found');
  assertProperty(user, e.property_id);
  const reason = need(str(body.edit_reason, 200), 'A reason for the correction');
  if (!DATE.test(body.date || '') || !HHMM.test(body.time || '')) fail(400, 'Enter a valid date and time');
  const at = zonedToUtc(body.date, toMin(body.time), e.timezone);
  if (at.getTime() > Date.now()) fail(400, 'A corrected time cannot be in the future');
  const prev = db.prepare('SELECT at FROM events WHERE staff_id=? AND (at<? OR (at=? AND id<?)) ORDER BY at DESC, id DESC LIMIT 1').get(e.staff_id, e.at, e.at, e.id);
  const next = db.prepare('SELECT at FROM events WHERE staff_id=? AND (at>? OR (at=? AND id>?)) ORDER BY at, id LIMIT 1').get(e.staff_id, e.at, e.at, e.id);
  if ((prev && at.getTime() <= Date.parse(prev.at)) || (next && at.getTime() >= Date.parse(next.at))) {
    fail(400, 'The corrected time must stay between the previous and next entries for this person');
  }
  const note = body.note === undefined ? e.note : str(body.note, 300);
  const late = e.type === 'in' ? lateMinutes(at, e.shift_start, e.timezone, getSettings().grace_minutes) : 0;
  db.prepare(`UPDATE events SET at=?, local_date=?, late_minutes=?, note=?, edited_by=?, edited_at=?, edit_reason=?, original_at=COALESCE(original_at, at) WHERE id=?`)
    .run(at.toISOString(), localParts(at, e.timezone).date, late, note, user.id, new Date().toISOString(), reason, e.id);
  audit(user.id, 'event.corrected', `${e.staff_name} ${e.type}: ${e.at} -> ${at.toISOString()} (${reason})`, ip);
  return { ok: true };
});

// ====================================================== TODAY / ANALYTICS
function shiftsFor(pids, from, to) {
  const rows = db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE property_id IN ${inList(pids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...pids, from, addDays(to, 1));
  return buildShifts(rows).filter((s) => s.date >= from && s.date <= to);
}

/** Who is scheduled today (shift already started), who showed up, who hasn't. */
function todayRoster(p, rows) {
  const now = Date.now(); const today = todayIn(p.timezone);
  let scheduled = 0; let present = 0; const missing = [];
  const yesterday = addDays(today, -1);
  for (const s of rows) {
    // today's shift once it has started, plus an overnight shift from yesterday that is still running
    for (const d of [yesterday, today]) {
      if (!worksOn(s, d)) continue;
      const inst = shiftInstance(s, d, p.timezone);
      if (now < inst.start || (d === yesterday && now >= inst.end)) continue;
      scheduled++;
      const came = s.in_at && Date.parse(s.in_at) >= inst.start - 3 * 3600000;
      if (came) present++;
      else if (now < inst.end) missing.push({ id: s.id, name: s.name, position: s.position, start: new Date(inst.start).toISOString() });
    }
  }
  return { today, scheduled, present, missing };
}

function hoursChart(props, days = 7) {
  const chart = Array.from({ length: days }, () => ({ hours: 0 }));
  for (const p of props) {
    const today = todayIn(p.timezone); const from = addDays(today, -(days - 1));
    for (const s of shiftsFor([p.id], from, today)) {
      const idx = Math.round((Date.parse(s.date) - Date.parse(from)) / 86400000);
      if (chart[idx]) chart[idx].hours += s.workedMs / 3600000;
    }
  }
  const refToday = todayIn(props.length === 1 ? props[0].timezone : getSettings().timezone);
  chart.forEach((c, i) => { c.date = addDays(refToday, i - (days - 1)); c.hours = round1(c.hours); });
  return chart;
}

function recentEvents(pids, limit = 12) {
  return db.prepare(`SELECT e.id, e.type, e.reason_type, e.note, e.at, e.late_minutes, e.staff_id, s.name AS staff_name, p.name AS property_name, p.timezone
    FROM events e JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id
    WHERE e.property_id IN ${inList(pids)} ORDER BY e.at DESC, e.id DESC LIMIT ?`).all(...pids, limit);
}

function announcementsFor(user, includeInactive = false) {
  const base = `SELECT a.*, p.name AS property_name, u.name AS author FROM announcements a
    LEFT JOIN properties p ON p.id=a.property_id LEFT JOIN users u ON u.id=a.created_by`;
  if (isAdminUser(user)) return db.prepare(`${base} ${includeInactive ? '' : 'WHERE a.active=1'} ORDER BY a.id DESC`).all();
  return db.prepare(`${base} WHERE a.active=1 AND (a.property_id IS NULL OR a.property_id=?) ORDER BY a.id DESC`).all(user.property_id);
}

// ---------------------------------------------------------- notifications
const SEVERITY = { critical: 0, warning: 1, info: 2 };
function computeNotifications(user, pids) {
  const st = getSettings(); const now = Date.now(); const out = [];
  const props = new Map(db.prepare(`SELECT id, name, timezone FROM properties WHERE id IN ${inList(pids)}`).all(...pids).map((p) => [p.id, p]));
  const board = staffBoard(pids, false);
  for (const s of board) {
    const p = props.get(s.property_id); const tz = p.timezone;
    const base = { staff_id: s.id, staff_name: s.name, property_id: p.id, property_name: p.name, timezone: tz };
    if (s.status === 'on_break') {
      const limit = st.break_limits[s.last_reason] ?? 15;
      const left = limit - (now - Date.parse(s.last_at)) / 60000;
      if (left <= 0) out.push({ ...base, id: `break_over:${s.id}:${s.last_at}`, severity: 'critical', type: 'break_overdue', at: s.last_at,
        title: `${s.name}'s break is overdue`, message: `${s.last_reason || 'Break'} should have ended ${fmtMin(-left)} ago (${limit} min allowed)` });
      else if (left <= 5) out.push({ ...base, id: `break_end:${s.id}:${s.last_at}`, severity: 'warning', type: 'break_ending', at: s.last_at,
        title: `${s.name}'s break ends soon`, message: `${s.last_reason || 'Break'} - ${fmtMin(Math.ceil(left))} left of ${limit} min` });
    }
    if (s.status !== 'off' && s.in_at) {
      const inT = Date.parse(s.in_at);
      const inst = [s.in_date, addDays(s.in_date, -1)].map((d) => shiftInstance(s, d, tz))
        .reduce((a, b) => (Math.abs(a.start - inT) <= Math.abs(b.start - inT) ? a : b));
      const over = (now - inst.end) / 60000;
      if (over > st.missing_checkout_minutes) {
        out.push({ ...base, id: `no_out:${s.id}:${s.in_at}`, severity: 'critical', type: 'missing_checkout', at: new Date(inst.end).toISOString(),
          title: `${s.name} hasn't checked out`, message: `Shift ended ${fmtMin(over)} ago (at ${clockIn(inst.end, tz)}) - still marked as working` });
      } else {
        const worked = (s.shift?.workedMs || 0) / 60000; const limit = st.overtime_hours * 60;
        if (worked >= limit) out.push({ ...base, id: `ot:${s.id}:${s.in_at}`, severity: 'warning', type: 'overtime', at: s.in_at,
          title: `${s.name} is in overtime`, message: `Worked ${fmtMin(worked)} this shift (limit ${st.overtime_hours}h)` });
        else if (worked >= limit - 30) out.push({ ...base, id: `ot_soon:${s.id}:${s.in_at}`, severity: 'info', type: 'overtime_soon', at: s.in_at,
          title: `${s.name} is close to overtime`, message: `${fmtMin(limit - worked)} until ${st.overtime_hours}h` });
      }
    }
    if (s.status === 'off') {
      const today = todayIn(tz);
      for (const d of [addDays(today, -1), today]) {
        if (!worksOn(s, d)) continue;
        const inst = shiftInstance(s, d, tz);
        if (now < inst.start + st.no_show_minutes * 60000 || now > inst.end) continue;
        if (s.in_at && Date.parse(s.in_at) >= inst.start - 3 * 3600000) continue;
        out.push({ ...base, id: `no_show:${s.id}:${d}`, severity: 'warning', type: 'not_checked_in', at: new Date(inst.start).toISOString(),
          title: `${s.name} hasn't checked in`, message: `Shift started at ${clockIn(inst.start, tz)} - ${fmtMin((now - inst.start) / 60000)} ago` });
      }
    }
  }
  for (const p of props.values()) {
    const rows = db.prepare(`SELECT e.id, e.at, e.late_minutes, e.note, s.id AS sid, s.name FROM events e JOIN staff s ON s.id=e.staff_id
      WHERE e.property_id=? AND e.type='in' AND e.local_date=? AND e.late_minutes>0`).all(p.id, todayIn(p.timezone));
    for (const e of rows) out.push({ id: `late:${e.id}`, severity: 'info', type: 'late', at: e.at, staff_id: e.sid, staff_name: e.name,
      property_id: p.id, property_name: p.name, timezone: p.timezone,
      title: `${e.name} checked in late`, message: `${e.late_minutes} min after shift start${e.note ? ` - "${e.note}"` : ''}` });
  }
  if (isAdminUser(user)) {
    const defaults = db.prepare('SELECT COUNT(*) AS c FROM users WHERE default_password=1 AND active=1').get().c;
    if (defaults) out.push({ id: `security:default_pw:${defaults}`, severity: 'warning', type: 'security', at: new Date().toISOString(), link: '#/users',
      title: `${defaults} account${defaults > 1 ? 's are' : ' is'} using the initial password`, message: 'Reset these passwords from Managers so only the right people can sign in' });
    for (const p of db.prepare(`SELECT id, name FROM properties p WHERE active=1 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.property_id=p.id AND u.role='manager' AND u.active=1)`).all()) {
      out.push({ id: `no_manager:${p.id}`, severity: 'warning', type: 'no_manager', at: new Date().toISOString(), property_id: p.id, property_name: p.name, link: '#/users',
        title: `${p.name} has no manager`, message: 'Create a manager account so attendance can be recorded there' });
    }
  } else {
    for (const a of announcementsFor(user)) out.push({ id: `ann:${a.id}`, severity: a.priority === 'high' ? 'warning' : 'info', type: 'announcement',
      at: a.created_at, title: a.title, message: a.body, author: a.author });
  }
  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || String(b.at).localeCompare(String(a.at)));
}

route('GET', '/api/notifications', ANY, ({ user, query }) => computeNotifications(user, propsFromQuery(user, query)));

// ----------------------------------------------- property dashboard (manager view)
route('GET', '/api/dashboard', ANY, ({ user, query }) => {
  const pids = propsFromQuery(user, query);
  if (pids.length !== 1) fail(400, 'Choose a property');
  const p = db.prepare('SELECT id, name, type, city, address, phone, timezone FROM properties WHERE id=?').get(pids[0]);
  const board = staffBoard(pids, false);
  const roster = todayRoster(p, board);
  const shiftsToday = shiftsFor(pids, roster.today, roster.today);
  const lateToday = db.prepare("SELECT COUNT(*) AS c FROM events WHERE property_id=? AND type='in' AND local_date=? AND late_minutes>0").get(p.id, roster.today).c;
  return {
    property: p,
    kpis: { staff: board.length, onDuty: board.filter((r) => r.status === 'on_duty').length, onBreak: board.filter((r) => r.status === 'on_break').length,
      scheduled: roster.scheduled, present: roster.present, notIn: roster.missing.length, lateToday,
      hoursToday: round1(shiftsToday.reduce((a, s) => a + s.workedMs, 0) / 3600000) },
    working: board.filter((r) => r.status !== 'off').map((r) => stripPay(user, r)),
    missing: roster.missing,
    chart: hoursChart([p]),
    recent: recentEvents(pids, 10),
    announcements: isAdminUser(user) ? [] : announcementsFor(user),
  };
});

// ----------------------------------------------- owner overview (super admin)
route('GET', '/api/overview', ADMIN, ({ user }) => {
  const props = db.prepare('SELECT id, name, type, city, timezone, active FROM properties ORDER BY name').all();
  const ids = props.map((p) => p.id);
  const board = staffBoard(ids, false);
  const rates = new Map(db.prepare('SELECT id, hourly_rate FROM staff').all().map((r) => [r.id, r.hourly_rate || 0]));
  const notifications = computeNotifications(user, ids);
  const managers = db.prepare(`SELECT u.id, u.name, u.email, u.last_login, u.default_password, u.property_id, u.active,
      (SELECT COUNT(*) FROM events e WHERE e.recorded_by=u.id AND e.at >= ?) AS punches_24h
    FROM users u WHERE u.role='manager' ORDER BY u.name`).all(new Date(Date.now() - 864e5).toISOString());
  const cost = (shifts) => money(shifts.reduce((a, s) => a + (s.workedMs / 3600000) * (rates.get(s.staff_id) || 0), 0));
  const perProp = props.map((p) => {
    const rows = board.filter((r) => r.property_id === p.id);
    const roster = todayRoster(p, rows);
    const weekShifts = shiftsFor([p.id], addDays(roster.today, -6), roster.today);
    const todayShifts = weekShifts.filter((s) => s.date === roster.today);
    const alerts = notifications.filter((n) => n.property_id === p.id && n.severity !== 'info');
    return { ...p, today: roster.today, staff: rows.length,
      onDuty: rows.filter((r) => r.status === 'on_duty').length, onBreak: rows.filter((r) => r.status === 'on_break').length,
      scheduled: roster.scheduled, present: roster.present, notIn: roster.missing.length,
      attendance: roster.scheduled ? Math.round((roster.present / roster.scheduled) * 100) : null,
      lateToday: db.prepare("SELECT COUNT(*) AS c FROM events WHERE property_id=? AND type='in' AND local_date=? AND late_minutes>0").get(p.id, roster.today).c,
      hoursToday: round1(todayShifts.reduce((a, s) => a + s.workedMs, 0) / 3600000), laborToday: cost(todayShifts), laborWeek: cost(weekShifts),
      hoursWeek: round1(weekShifts.reduce((a, s) => a + s.workedMs, 0) / 3600000),
      alerts: alerts.length, critical: alerts.filter((n) => n.severity === 'critical').length,
      managers: managers.filter((m) => m.property_id === p.id && m.active).map((m) => ({ id: m.id, name: m.name, last_login: m.last_login })) };
  });
  const sum = (k) => perProp.reduce((a, p) => a + p[k], 0);
  const scheduled = sum('scheduled'); const present = sum('present');
  return {
    totals: { properties: props.length, hotels: props.filter((p) => p.type !== 'Motel').length, motels: props.filter((p) => p.type === 'Motel').length,
      staff: board.length, onDuty: sum('onDuty'), onBreak: sum('onBreak'), scheduled, present, notIn: sum('notIn'),
      attendance: scheduled ? Math.round((present / scheduled) * 100) : null, lateToday: sum('lateToday'),
      laborToday: money(sum('laborToday')), laborWeek: money(sum('laborWeek')), hoursWeek: round1(sum('hoursWeek')) },
    properties: perProp, chart: hoursChart(props), notifications,
    managers: managers.map((m) => ({ ...m, property_name: props.find((p) => p.id === m.property_id)?.name || '-' })),
  };
});

// ============================================================ REPORTS
route('GET', '/api/reports', ANY, ({ user, query }) => {
  const pids = propsFromQuery(user, query);
  const fallback = todayIn(getSettings().timezone);
  const from = DATE.test(query.get('from') || '') ? query.get('from') : addDays(fallback, -6);
  const to = DATE.test(query.get('to') || '') ? query.get('to') : fallback;
  if (from > to) fail(400, '"From" must be before "To"');
  const shifts = shiftsFor(pids, from, to);
  const staff = db.prepare(`SELECT s.id, s.name, s.position, s.active, s.hourly_rate, p.name AS property_name FROM staff s JOIN properties p ON p.id=s.property_id
    WHERE s.property_id IN ${inList(pids)} ORDER BY p.name, s.name`).all(...pids);
  const agg = new Map(staff.map((s) => [s.id, { ...s, days: new Set(), workedMs: 0, breakMs: 0, breaks: 0, late: 0, lateMinutes: 0, open: 0 }]));
  for (const sh of shifts) {
    const a = agg.get(sh.staff_id); if (!a) continue;
    a.days.add(sh.date); a.workedMs += sh.workedMs; a.breakMs += sh.liveBreakMs ?? sh.breakMs; a.breaks += sh.breaks;
    if (sh.late > 0) { a.late++; a.lateMinutes += sh.late; }
    if (sh.open) a.open++;
  }
  const rows = [...agg.values()].filter((a) => a.active || a.days.size).map(({ days, ...a }) => {
    const r = { ...a, days: days.size, hours: round1(a.workedMs / 3600000), breakHours: round1(a.breakMs / 3600000) };
    if (isAdminUser(user)) r.cost = money((a.workedMs / 3600000) * (a.hourly_rate || 0));
    return stripPay(user, r);
  });
  return { from, to, rows };
});

// ======================================================= ANNOUNCEMENTS
route('GET', '/api/announcements', ANY, ({ user, query }) => announcementsFor(user, query.get('all') === '1'));
route('POST', '/api/announcements', ADMIN, ({ user, body, ip }) => {
  const title = need(str(body.title, 120), 'Title');
  const text = str(body.body, 1000);
  const pid = body.property_id ? Number(body.property_id) : null;
  if (pid) assertProperty(user, pid);
  const priority = body.priority === 'high' ? 'high' : 'normal';
  const id = Number(db.prepare('INSERT INTO announcements (title, body, property_id, priority, created_by, created_at) VALUES (?,?,?,?,?,?)')
    .run(title, text, pid, priority, user.id, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'announcement.posted', `#${id} ${title}`, ip);
  return { id };
});
route('PUT', '/api/announcements/:id', ADMIN, ({ user, body, params, ip }) => {
  const a = db.prepare('SELECT * FROM announcements WHERE id=?').get(params.id) || fail(404, 'Announcement not found');
  db.prepare('UPDATE announcements SET active=? WHERE id=?').run(asBool(body.active), a.id);
  audit(user.id, body.active ? 'announcement.restored' : 'announcement.archived', `#${a.id} ${a.title}`, ip);
  return { ok: true };
});
route('DELETE', '/api/announcements/:id', ADMIN, ({ user, params, ip }) => {
  const a = db.prepare('SELECT * FROM announcements WHERE id=?').get(params.id) || fail(404, 'Announcement not found');
  db.prepare('DELETE FROM announcements WHERE id=?').run(a.id);
  audit(user.id, 'announcement.deleted', `#${a.id} ${a.title}`, ip);
  return { ok: true };
});

// ================================================================ ADMIN
route('GET', '/api/audit', ADMIN, () => db.prepare(`SELECT a.id, a.action, a.details, a.ip, a.at, u.name AS user_name, u.email
  FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 500`).all());

route('GET', '/api/admin/backup', ADMIN, ({ user, res, ip }) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const name = `shiftdesk-backup-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`;
  const dest = path.join(BACKUP_DIR, name);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  audit(user.id, 'system.backup', name, ip);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  fs.createReadStream(dest).pipe(res);
});

route('GET', '/api/meta', ANY, () => ({ propertyTypes: PROPERTY_TYPES, breakReasons: BREAK_REASONS, noteRequired: NOTE_REQUIRED }));

// ================================================================ SERVER
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json' };

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 100_000) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
      catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  const ip = req.socket.remoteAddress || '';
  try {
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) fail(404, 'Not found');
    if (req.method !== 'GET') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) fail(415, 'Expected application/json');
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) fail(403, 'Cross-origin request blocked');
    }
    const m = r.re.exec(url.pathname);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, Number(m[i + 1])]));
    const user = r.roles ? readSession(req) : null;
    if (r.roles && !user) fail(401, 'Please sign in');
    if (Array.isArray(r.roles) && !r.roles.includes(user.role)) fail(403, 'You do not have permission to do that');
    const body = req.method === 'GET' ? {} : await readBody(req);
    const result = await r.handler({ req, res, url, query: url.searchParams, params, body, user, ip });
    if (!res.headersSent) send(res, 200, result);
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    if (String(err?.message).includes('UNIQUE')) return send(res, 409, { error: 'That record already exists' });
    console.error(err);
    send(res, 500, { error: 'Something went wrong on the server' });
  }
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  let file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html'); // SPA fallback
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  serveStatic(req, res, url);
}).listen(PORT, () => {
  console.log(`\n  ShiftDesk is running at http://localhost:${PORT}\n`);
  if (FRESH_INSTALL) {
    console.log('  First start - initial accounts were created:');
    console.log('    Owner (super admin): admin@shiftdesk.local / Admin@123');
    console.log('    Property managers:   <firstname>@shiftdesk.local / Manager@123  (e.g. olivia@shiftdesk.local)');
    console.log('  Sign in and change these passwords straight away.\n');
  }
});
