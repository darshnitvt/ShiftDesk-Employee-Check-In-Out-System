// ShiftDesk - multi-property staff attendance (zero-dependency Node.js server)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, hashPassword, verifyPassword, DUMMY_HASH, getSettings, audit, tx } from './src/db.js';
import { localParts, zonedToUtc, addDays, toMin, isValidTz, todayIn, lateMinutes, buildShifts } from './src/time.js';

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
const PROPERTY_TYPES = ['Hotel', 'Motel', 'Resort', 'Inn', 'Lodge', 'Other'];
const BREAK_REASONS = ['Lunch', 'Short break', 'Emergency', 'Personal', 'Other'];
const NOTE_REQUIRED = ['Emergency', 'Other'];
const inList = (arr) => (arr.length ? `(${arr.map(() => '?').join(',')})` : '(NULL)');
const passwordOk = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 128 && /[A-Za-z]/.test(p) && /\d/.test(p);
const PASSWORD_RULE = 'Password must be at least 8 characters and include a letter and a number';
const asBool = (v) => (v === true || v === 1 || v === '1' ? 1 : 0);

function statusOf(lastType) {
  if (lastType === 'in' || lastType === 'break_end') return 'on_duty';
  if (lastType === 'break_start') return 'on_break';
  return 'off';
}
const ALLOWED = { off: ['in'], on_duty: ['break_start', 'out'], on_break: ['break_end', 'out'] };

function publicUser(u) {
  const p = u.property_id ? db.prepare('SELECT name, timezone FROM properties WHERE id=?').get(u.property_id) : null;
  const s = db.prepare('SELECT id FROM staff WHERE user_id=?').get(u.id);
  return { id: u.id, name: u.name, email: u.email, role: u.role, property_id: u.property_id,
    property_name: p?.name ?? null, timezone: p?.timezone ?? null, staff_id: s?.id ?? null,
    must_change_password: !!u.must_change_password };
}

function scopeIds(user) {
  if (user.role === 'superadmin') return db.prepare('SELECT id FROM properties').all().map((r) => r.id);
  return user.property_id ? [user.property_id] : [];
}
function assertProperty(user, pid) {
  if (!db.prepare('SELECT 1 FROM properties WHERE id=?').get(pid)) fail(404, 'Property not found');
  if (user.role !== 'superadmin' && user.property_id !== pid) fail(403, 'You do not have access to this property');
}
function propsFromQuery(user, q) {
  const pid = q.get('property_id');
  if (pid) { const id = Number(pid); assertProperty(user, id); return [id]; }
  return scopeIds(user);
}
function staffInScope(user, id) {
  const s = db.prepare('SELECT s.*, p.timezone FROM staff s JOIN properties p ON p.id=s.property_id WHERE s.id=?').get(id);
  if (!s) fail(404, 'Staff member not found');
  assertProperty(user, s.property_id);
  return s;
}

// --------------------------------------------------------- login rate limit
const attempts = new Map(); // key -> { count, until }
function checkLock(key) {
  const a = attempts.get(key);
  if (a?.until && a.until > Date.now()) {
    fail(429, `Too many failed attempts. Try again in ${Math.ceil((a.until - Date.now()) / 60000)} min.`);
  }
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
  const row = db.prepare(`SELECT u.*, s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at > ? AND u.active=1`).get(sha256(m[1]), Date.now());
  return row || null;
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

route('POST', '/api/me/password', ANY, ({ user, body, ip }) => {
  if (!verifyPassword(String(body.current ?? ''), user.password_hash)) fail(400, 'Current password is incorrect');
  if (!passwordOk(body.next)) fail(400, PASSWORD_RULE);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?').run(hashPassword(body.next), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, user.token_hash);
  audit(user.id, 'user.password_changed', 'self', ip);
  return { ok: true };
});

// ============================================================== SETTINGS
route('GET', '/api/settings', ANY, () => getSettings());
route('PUT', '/api/settings', ADMIN, ({ user, body, ip }) => {
  const company = need(str(body.company_name, 80), 'Company name');
  const grace = Number(body.grace_minutes);
  if (!Number.isInteger(grace) || grace < 0 || grace > 120) fail(400, 'Grace period must be 0-120 minutes');
  const up = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  up.run('company_name', company); up.run('grace_minutes', String(grace));
  audit(user.id, 'settings.updated', `company=${company}; grace=${grace}`, ip);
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
    timezone: str(body.timezone, 60) || 'UTC',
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
route('GET', '/api/users', ADMIN, () => db.prepare(`SELECT u.id,u.name,u.email,u.role,u.property_id,u.active,u.last_login,u.created_at,
    p.name AS property_name FROM users u LEFT JOIN properties p ON p.id=u.property_id ORDER BY u.role DESC, u.name`).all());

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
      db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,shift_start,shift_end,created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(v.property_id, uid, v.name, 'Property Manager', v.email, shiftStart, shiftEnd, now);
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
    db.prepare('UPDATE users SET name=?,email=?,role=?,property_id=?,active=? WHERE id=?')
      .run(v.name, v.email, v.role, v.property_id, active, target.id);
    const linked = db.prepare('SELECT id FROM staff WHERE user_id=?').get(target.id);
    if (v.role === 'manager') {
      if (linked) db.prepare('UPDATE staff SET name=?, email=?, property_id=?, active=? WHERE id=?').run(v.name, v.email, v.property_id, active, linked.id);
      else db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,created_at) VALUES (?,?,?,?,?,?)')
        .run(v.property_id, target.id, v.name, 'Property Manager', v.email, new Date().toISOString());
    } else if (linked) db.prepare('UPDATE staff SET active=0 WHERE id=?').run(linked.id);
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  });
  audit(user.id, 'user.updated', `#${target.id} ${v.email} role=${v.role} active=${active}`, ip);
  return { ok: true };
});
route('POST', '/api/users/:id/reset-password', ADMIN, ({ user, body, params, ip }) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(params.id) || fail(404, 'User not found');
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?').run(hashPassword(body.password), target.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  audit(user.id, 'user.password_reset', `#${target.id} ${target.email}`, ip);
  return { ok: true };
});

// ================================================================= STAFF
function currentShifts(rows) {
  const map = new Map();
  const open = rows.filter((r) => r.status !== 'off' && r.in_at);
  const q = db.prepare('SELECT staff_id, property_id, type, at, local_date, late_minutes FROM events WHERE staff_id=? AND at>=? ORDER BY at, id');
  for (const r of open) {
    const [s] = buildShifts(q.all(r.id, r.in_at));
    if (s) map.set(r.id, { workedMs: s.workedMs, breakMs: s.liveBreakMs ?? s.breakMs, breaks: s.breaks, stale: !!s.stale });
  }
  return map;
}

function staffBoard(pids, includeInactive) {
  const rows = db.prepare(`SELECT s.id, s.property_id, s.user_id, s.name, s.position, s.phone, s.email, s.shift_start, s.shift_end, s.active,
      p.name AS property_name, p.timezone,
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

route('GET', '/api/staff', ANY, ({ user, query }) => staffBoard(propsFromQuery(user, query), query.get('include_inactive') === '1'));

function staffInput(body) {
  const v = {
    name: need(str(body.name, 80), 'Name'), position: str(body.position, 60), phone: str(body.phone, 40),
    email: str(body.email, 120).toLowerCase(),
    shift_start: HHMM.test(body.shift_start) ? body.shift_start : fail(400, 'Shift start must be HH:MM'),
    shift_end: HHMM.test(body.shift_end) ? body.shift_end : fail(400, 'Shift end must be HH:MM'),
  };
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  return v;
}
route('POST', '/api/staff', ANY, ({ user, body, ip }) => {
  const pid = user.role === 'superadmin' ? Number(body.property_id) : user.property_id;
  assertProperty(user, pid);
  const v = staffInput(body);
  const id = Number(db.prepare('INSERT INTO staff (property_id,name,position,phone,email,shift_start,shift_end,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(pid, v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'staff.created', `#${id} ${v.name}`, ip);
  return { id };
});
route('PUT', '/api/staff/:id', ANY, ({ user, body, params, ip }) => {
  const s = staffInScope(user, params.id);
  const v = staffInput(body);
  let pid = s.property_id;
  if (user.role === 'superadmin' && body.property_id && Number(body.property_id) !== pid) {
    if (s.user_id) fail(400, "Move a manager by changing their user account's property");
    pid = Number(body.property_id); assertProperty(user, pid);
  }
  let active = body.active === undefined ? s.active : asBool(body.active);
  if (s.user_id) { active = s.active; v.name = s.name; v.email = s.email; } // linked to a login: managed via Users
  if (!active && statusOf(db.prepare('SELECT type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id)?.type) !== 'off') {
    fail(400, 'Check this person out before deactivating them');
  }
  db.prepare('UPDATE staff SET property_id=?,name=?,position=?,phone=?,email=?,shift_start=?,shift_end=?,active=? WHERE id=?')
    .run(pid, v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, active, s.id);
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
  // Time comes from the server clock - never from the browser.
  const now = new Date();
  const at = new Date(Math.max(now.getTime(), last ? Date.parse(last.at) + 1000 : 0));
  const { grace_minutes } = getSettings();
  const local = localParts(at, s.timezone).date;
  const late = type === 'in' ? lateMinutes(at, s.shift_start, s.timezone, grace_minutes) : 0;
  const ins = db.prepare('INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by) VALUES (?,?,?,?,?,?,?,?,?)');
  tx(() => {
    if (type === 'out' && status === 'on_break') {
      ins.run(s.id, s.property_id, 'break_end', null, 'Auto-ended at check-out', at.toISOString(), local, 0, user.id);
    }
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
  db.prepare(`UPDATE events SET at=?, local_date=?, late_minutes=?, note=?, edited_by=?, edited_at=?, edit_reason=?,
      original_at=COALESCE(original_at, at) WHERE id=?`)
    .run(at.toISOString(), localParts(at, e.timezone).date, late, note, user.id, new Date().toISOString(), reason, e.id);
  audit(user.id, 'event.corrected', `${e.staff_name} ${e.type}: ${e.at} -> ${at.toISOString()} (${reason})`, ip);
  return { ok: true };
});

// ===================================================== DASHBOARD / REPORTS
function shiftsFor(pids, from, to) {
  const rows = db.prepare(`SELECT staff_id, property_id, type, at, local_date, late_minutes FROM events
    WHERE property_id IN ${inList(pids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...pids, from, addDays(to, 1));
  return buildShifts(rows).filter((s) => s.date >= from && s.date <= to);
}

route('GET', '/api/dashboard', ANY, ({ user, query }) => {
  const pids = propsFromQuery(user, query);
  const props = db.prepare(`SELECT id, name, type, city, timezone FROM properties WHERE id IN ${inList(pids)} ORDER BY name`).all(...pids);
  const board = staffBoard(pids, false);
  const chartDays = 7;
  const chart = Array.from({ length: chartDays }, () => ({ hours: 0 }));
  const perProp = [];
  let lateToday = 0; let hoursToday = 0;
  for (const p of props) {
    const today = todayIn(p.timezone);
    const from = addDays(today, -(chartDays - 1));
    const shifts = shiftsFor([p.id], from, today);
    let pHours = 0;
    for (const s of shifts) {
      const idx = Math.round((Date.parse(s.date) - Date.parse(from)) / 86400000);
      if (chart[idx]) chart[idx].hours += s.workedMs / 3600000;
      if (s.date === today) pHours += s.workedMs / 3600000;
    }
    const pLate = db.prepare("SELECT COUNT(*) AS c FROM events WHERE property_id=? AND type='in' AND local_date=? AND late_minutes>0").get(p.id, today).c;
    lateToday += pLate; hoursToday += pHours;
    const staffRows = board.filter((r) => r.property_id === p.id);
    perProp.push({ ...p, today, staff: staffRows.length, onDuty: staffRows.filter((r) => r.status === 'on_duty').length,
      onBreak: staffRows.filter((r) => r.status === 'on_break').length, lateToday: pLate, hoursToday: pHours });
  }
  const refTz = props[0]?.timezone || 'UTC';
  const refToday = todayIn(refTz);
  chart.forEach((c, i) => { c.date = addDays(refToday, i - (chartDays - 1)); c.hours = Math.round(c.hours * 10) / 10; });
  const recent = db.prepare(`SELECT e.id, e.type, e.reason_type, e.note, e.at, e.late_minutes, s.name AS staff_name, p.name AS property_name, p.timezone
    FROM events e JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id
    WHERE e.property_id IN ${inList(pids)} ORDER BY e.at DESC, e.id DESC LIMIT 12`).all(...pids);
  return {
    kpis: { staff: board.length, onDuty: board.filter((r) => r.status === 'on_duty').length,
      onBreak: board.filter((r) => r.status === 'on_break').length, lateToday, hoursToday: Math.round(hoursToday * 10) / 10,
      properties: props.length },
    chart, recent, properties: perProp,
    onBreakNow: board.filter((r) => r.status === 'on_break').map((r) => ({ id: r.id, name: r.name, reason: r.last_reason, note: r.last_note, at: r.last_at, timezone: r.timezone, property_name: r.property_name })),
  };
});

route('GET', '/api/reports', ANY, ({ user, query }) => {
  const pids = propsFromQuery(user, query);
  const from = DATE.test(query.get('from') || '') ? query.get('from') : addDays(todayIn('UTC'), -6);
  const to = DATE.test(query.get('to') || '') ? query.get('to') : todayIn('UTC');
  if (from > to) fail(400, '"From" must be before "To"');
  const shifts = shiftsFor(pids, from, to);
  const staff = db.prepare(`SELECT s.id, s.name, s.position, s.active, p.name AS property_name FROM staff s JOIN properties p ON p.id=s.property_id
    WHERE s.property_id IN ${inList(pids)} ORDER BY p.name, s.name`).all(...pids);
  const agg = new Map(staff.map((s) => [s.id, { ...s, days: new Set(), workedMs: 0, breakMs: 0, breaks: 0, late: 0, lateMinutes: 0, open: 0 }]));
  for (const sh of shifts) {
    const a = agg.get(sh.staff_id); if (!a) continue;
    a.days.add(sh.date); a.workedMs += sh.workedMs; a.breakMs += sh.liveBreakMs ?? sh.breakMs; a.breaks += sh.breaks;
    if (sh.late > 0) { a.late++; a.lateMinutes += sh.late; }
    if (sh.open) a.open++;
  }
  const rows = [...agg.values()].filter((a) => a.active || a.days.size)
    .map(({ days, ...a }) => ({ ...a, days: days.size, hours: Math.round(a.workedMs / 360000) / 10, breakHours: Math.round(a.breakMs / 360000) / 10 }));
  return { from, to, rows };
});

route('GET', '/api/audit', ADMIN, () => db.prepare(`SELECT a.id, a.action, a.details, a.ip, a.at, u.name AS user_name, u.email
  FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300`).all());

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
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json' };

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
      // CSRF defence in depth (cookie is already SameSite=Strict): JSON-only + same-origin check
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
    send(res, 200, result);
  } catch (err) {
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
  console.log(`\n  ShiftDesk running at  http://localhost:${PORT}\n`);
  console.log('  Super admin : admin@demo.com            / Admin@123');
  console.log('  Manager     : manager.seaside@demo.com  / Manager@123\n');
});
