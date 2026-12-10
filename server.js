// ShiftDesk - multi-property staff attendance server (zero npm dependencies)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, DATA_DIR, BACKUP_DIR, hashPassword, verifyPassword, DUMMY_HASH, getSettings, saveSettings, audit, tx, BREAK_REASONS, LEAVE_TYPES, PERMISSIONS,
  FRESH_INSTALL, syncUsername, createDefaultDepartments, createSubscription } from './src/db.js';
import { generateSecret, verifyTotp, otpauthUri } from './src/totp.js';
import { localParts, zonedToUtc, addDays, toMin, isValidTz, todayIn, lateMinutes, buildShifts, worksOn, shiftInstance, weekdayOf } from './src/time.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const sessionTtlMs = () => Math.min(24, Math.max(1, getSettings().session_hours || 8)) * 3600 * 1000;
const STARTED_AT = new Date();
const stats = { requests: 0, errors: [] }; // recent server errors, shown under System health
function recordError(where, err) {
  stats.errors.unshift({ at: new Date().toISOString(), where, message: String(err?.message || err).slice(0, 300) });
  stats.errors.length = Math.min(stats.errors.length, 50);
}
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
/** Permission check for managers and employees; the owner can always do everything. */
const can = (u, perm) => isAdminUser(u) || !!getSettings().permissions?.[u.role]?.[perm];
const needPerm = (u, perm, what) => { if (!can(u, perm)) fail(403, `The owner has turned off ${what} for your role`); };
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
const PHONE = /^\+?[\d\s().-]{7,25}$/;
const phoneOk = (p) => PHONE.test(p) && (p.match(/\d/g) || []).length >= 7;

/**
 * The scheduled shift (named by the local date it starts on) that a moment belongs to:
 * today's or yesterday's, whichever start is nearer. Overnight shifts therefore count
 * as the day they began, so a night auditor's 07:00 check-out belongs to the previous day.
 */
function shiftDateOf(s, ms, tz) {
  const d = localParts(new Date(ms), tz).date;
  return [addDays(d, -1), d].map((x) => shiftInstance(s, x, tz))
    .reduce((a, b) => (Math.abs(a.start - ms) <= Math.abs(b.start - ms) ? a : b)).date;
}
/** True when this person has already checked in and out for their current shift. */
const shiftDone = (s, lastInAt, status, tz) => status === 'off' && !!lastInAt && shiftDateOf(s, Date.parse(lastInAt), tz) === shiftDateOf(s, Date.now(), tz);

function publicUser(u) {
  const p = u.property_id ? db.prepare('SELECT name, timezone, city, type FROM properties WHERE id=?').get(u.property_id) : null;
  const s = db.prepare('SELECT s.id, s.position, s.phone, d.name AS department FROM staff s LEFT JOIN departments d ON d.id=s.department_id WHERE s.user_id=?').get(u.id);
  const fresh = db.prepare('SELECT username FROM users WHERE id=?').get(u.id);
  return { id: u.id, name: u.name, username: fresh?.username ?? u.username, email: u.email, role: u.role, property_id: u.property_id,
    property_name: p?.name ?? null, property_city: p?.city ?? null, property_type: p?.type ?? null, timezone: p?.timezone ?? getSettings().timezone,
    staff_id: s?.id ?? null, position: s?.position ?? null, department: s?.department ?? null, phone: s?.phone ?? '',
    permissions: isAdminUser(u) ? null : getSettings().permissions?.[u.role] ?? {},
    must_change_password: !!u.must_change_password, default_password: !!u.default_password,
    two_factor: !!u.totp_enabled, two_factor_since: u.totp_enabled ? u.totp_enabled_at : null, must_setup_2fa: mustSetup2fa(u) };
}
/** The owner can require 2-step verification for every manager, and for every super admin. */
function mustSetup2fa(u) {
  if (u.totp_enabled) return false;
  const st = getSettings();
  return (u.role === 'manager' && st.require_2fa_managers) || (u.role === 'superadmin' && st.require_2fa_admins);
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
  const ttl = sessionTtlMs();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?,?,?,?)')
    .run(sha256(token), userId, Date.now() + ttl, new Date().toISOString());
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttl / 1000}${SECURE_COOKIE ? '; Secure' : ''}`);
}
function readSession(req) {
  const m = /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,})/.exec(req.headers.cookie || '');
  if (!m) return null;
  // accounts at a deactivated property are signed out as well
  return db.prepare(`SELECT u.*, s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN properties p ON p.id=u.property_id
    WHERE s.token_hash=? AND s.expires_at > ? AND u.active=1 AND (u.property_id IS NULL OR p.active=1)`).get(sha256(m[1]), Date.now()) || null;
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
const MGMT = ['superadmin', 'manager'];   // daily operations: owner and property managers
const EMPLOYEE = ['employee'];

// ================================================================== AUTH
route('POST', '/api/auth/login', null, ({ body, ip, res }) => {
  const username = str(body.username, 120).toLowerCase();
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  if (!username || !password) fail(400, 'Username and password are required');
  const key = `${ip}|${username}`;
  checkLock(key);
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  const ok = verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok || !user.active) {
    registerFail(key);
    audit(user?.id, 'auth.login_failed', username, ip);
    fail(401, 'Invalid username or password');
  }
  if (user.property_id && !db.prepare('SELECT active FROM properties WHERE id=?').get(user.property_id)?.active) {
    audit(user.id, 'auth.login_blocked', 'property deactivated', ip);
    fail(403, 'This property has been deactivated. Contact the owner.');
  }
  if (user.totp_enabled) {
    // Password is right; a session is only created once the authenticator code checks out.
    const ticket = crypto.randomBytes(32).toString('base64url');
    for (const [k, t] of pending2fa) if (t.exp < Date.now()) pending2fa.delete(k);
    pending2fa.set(sha256(ticket), { userId: user.id, key, exp: Date.now() + 5 * 60 * 1000, tries: 0 });
    audit(user.id, 'auth.password_ok_2fa_pending', '', ip);
    return { two_factor: true, ticket };
  }
  attempts.delete(key);
  return finishLogin(res, user, ip, '');
});

function finishLogin(res, user, ip, how) {
  createSession(res, user.id);
  db.prepare('UPDATE users SET last_login=? WHERE id=?').run(new Date().toISOString(), user.id);
  audit(user.id, 'auth.login', how, ip);
  return { user: publicUser(user), settings: getSettings() };
}

// ------------------------------------------------- 2-step verification (TOTP)
const pending2fa = new Map(); // sha256(ticket) -> { userId, key, exp, tries }
/** All a manager can reach while the owner requires 2-step verification and it is not set up yet. */
const SETUP_2FA_ALLOWED = new Set(['GET /api/me', 'GET /api/meta', 'POST /api/me/2fa/setup', 'POST /api/me/2fa/enable', 'POST /api/me/password', 'POST /api/auth/logout', 'GET /api/notifications']);
const MAX_CODE_TRIES = 5;

route('POST', '/api/auth/2fa', null, ({ body, ip, res }) => {
  const h = sha256(String(body.ticket ?? ''));
  const t = pending2fa.get(h);
  if (!t || t.exp < Date.now()) { pending2fa.delete(h); fail(401, 'Your sign-in timed out. Enter your username and password again.'); }
  checkLock(t.key);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(t.userId);
  if (!user?.active || !user.totp_enabled) { pending2fa.delete(h); fail(401, 'Please sign in again.'); }
  const step = verifyTotp(user.totp_secret, body.code, user.totp_last_step);
  if (step == null) {
    t.tries++;
    registerFail(t.key);
    audit(user.id, 'auth.2fa_failed', `attempt ${t.tries}`, ip);
    if (t.tries >= MAX_CODE_TRIES) { pending2fa.delete(h); fail(401, 'Too many wrong codes. Enter your username and password again.'); }
    fail(401, 'That code is not right. Enter the current 6-digit code from your authenticator app.');
  }
  pending2fa.delete(h);
  attempts.delete(t.key);
  db.prepare('UPDATE users SET totp_last_step=? WHERE id=?').run(step, user.id);
  return finishLogin(res, user, ip, '2-step verified');
});

route('POST', '/api/me/2fa/setup', ANY, ({ user }) => {
  if (user.totp_enabled) fail(400, '2-step verification is already on');
  const secret = generateSecret();
  db.prepare('UPDATE users SET totp_pending=? WHERE id=?').run(secret, user.id);
  const issuer = 'ShiftDesk';
  const account = db.prepare('SELECT username FROM users WHERE id=?').get(user.id).username;
  return { secret, account, issuer, uri: otpauthUri(secret, account, issuer) };
});

route('POST', '/api/me/2fa/enable', ANY, ({ user, body, ip }) => {
  if (user.totp_enabled) fail(400, '2-step verification is already on');
  if (!user.totp_pending) fail(400, 'Start the setup again');
  const step = verifyTotp(user.totp_pending, body.code, 0);
  if (step == null) fail(400, "That code didn't match. Enter the newest 6-digit code shown in the app for ShiftDesk. If it still fails, check your phone's clock is set automatically.");
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET totp_secret=totp_pending, totp_pending=NULL, totp_enabled=1, totp_last_step=?, totp_enabled_at=? WHERE id=?').run(step, now, user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, user.token_hash); // sign out other devices
  audit(user.id, 'user.2fa_enabled', '', ip);
  return { user: publicUser({ ...user, totp_enabled: 1, totp_enabled_at: now }) };
});

route('POST', '/api/me/2fa/disable', ANY, ({ user, body, ip }) => {
  if (!user.totp_enabled) fail(400, '2-step verification is already off');
  if (mustSetup2fa({ ...user, totp_enabled: 0 })) fail(403, `2-step verification is required for every ${user.role === 'manager' ? 'manager' : 'super admin'}, so it cannot be turned off.`);
  if (!verifyPassword(String(body.password ?? ''), user.password_hash)) fail(400, 'Your password is incorrect');
  const step = verifyTotp(user.totp_secret, body.code, user.totp_last_step);
  if (step == null) fail(400, 'That code is not right. Enter the current 6-digit code from your authenticator app.');
  db.prepare('UPDATE users SET totp_secret=NULL, totp_pending=NULL, totp_enabled=0, totp_last_step=0, totp_enabled_at=NULL WHERE id=?').run(user.id);
  audit(user.id, 'user.2fa_disabled', 'self', ip);
  return { user: publicUser({ ...user, totp_enabled: 0 }) };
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
  const email = str(body.email, 120).toLowerCase();
  if (email && !EMAIL.test(email)) fail(400, 'Enter a valid email address');
  const phone = str(body.phone, 40);
  if (user.role === 'manager' && !phone) fail(400, 'Enter your contact number');
  if (phone && !phoneOk(phone)) fail(400, 'Enter a valid contact number, e.g. (305) 555-0123');
  const username = tx(() => {
    db.prepare('UPDATE users SET name=?, email=? WHERE id=?').run(name, email, user.id);
    db.prepare('UPDATE staff SET name=?, email=?, phone=? WHERE user_id=?').run(name, email, phone, user.id);
    return syncUsername(user.id);
  });
  audit(user.id, 'user.profile_updated', `${name} <${email}>${username !== user.username ? ` username -> ${username}` : ''}`, ip);
  return { user: publicUser({ ...user, name, email, username }), username_changed: username !== user.username };
});

/** Your own recent sign-ins and security events, newest first. */
route('GET', '/api/me/activity', ANY, ({ user }) => db.prepare(`SELECT action, details, ip, at FROM audit
  WHERE user_id=? AND (action LIKE 'auth.%' OR action LIKE 'user.2fa%' OR action='user.password_changed') ORDER BY id DESC LIMIT 15`).all(user.id));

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
    platform_name: need(str(body.platform_name, 40), 'Platform name'),
    company_name: need(str(body.company_name, 80), 'Company name'),
    timezone: isValidTz(str(body.timezone, 60)) ? str(body.timezone, 60) : fail(400, 'Invalid time zone'),
    grace_minutes: int(body.grace_minutes, 'Grace period', 0, 120),
    overtime_hours: int(body.overtime_hours, 'Overtime threshold', 4, 16),
    no_show_minutes: int(body.no_show_minutes, 'No-show alert', 5, 240),
    missing_checkout_minutes: int(body.missing_checkout_minutes, 'Missing check-out alert', 5, 480),
    break_limits: Object.fromEntries(BREAK_REASONS.map((r) => [r, int(body.break_limits?.[r], `${r} limit`, 5, 120)])),
    require_2fa_managers: body.require_2fa_managers === true,
    require_2fa_admins: body.require_2fa_admins === true,
    session_hours: int(body.session_hours, 'Session length', 1, 24),
  };
  if (v.require_2fa_admins && !user.totp_enabled) fail(400, 'Turn on 2-step verification for your own account (My Profile) before requiring it for every super admin');
  saveSettings(v);
  audit(user.id, 'settings.updated', JSON.stringify(v).slice(0, 400), ip);
  return getSettings();
});

// ============================================================ PROPERTIES
route('GET', '/api/properties', ANY, ({ user }) => {
  const ids = scopeIds(user);
  return db.prepare(`SELECT p.*,
      (SELECT COUNT(*) FROM staff s WHERE s.property_id=p.id AND s.active=1) AS staff_count,
      (SELECT COUNT(*) FROM users u WHERE u.property_id=p.id AND u.role='employee' AND u.active=1) AS employee_accounts,
      (SELECT group_concat(u.name, ', ') FROM users u WHERE u.property_id=p.id AND u.role='manager' AND u.active=1) AS managers,
      pl.name AS plan_name, sub.status AS subscription_status
    FROM properties p LEFT JOIN subscriptions sub ON sub.property_id=p.id LEFT JOIN plans pl ON pl.id=sub.plan_id
    WHERE p.id IN ${inList(ids)} ORDER BY p.name`).all(...ids);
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
  const id = tx(() => {
    const pid = Number(db.prepare('INSERT INTO properties (name,type,address,city,phone,timezone,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(v.name, v.type, v.address, v.city, v.phone, v.timezone, new Date().toISOString()).lastInsertRowid);
    createDefaultDepartments(pid);
    createSubscription(pid, 'trial');
    return pid;
  });
  audit(user.id, 'property.created', `#${id} ${v.name}`, ip);
  return { id };
});
route('PUT', '/api/properties/:id', ADMIN, ({ user, body, params, ip }) => {
  assertProperty(user, params.id);
  const v = propertyInput(body);
  const before = db.prepare('SELECT name, active FROM properties WHERE id=?').get(params.id);
  const active = body.active === undefined ? before.active : asBool(body.active);
  tx(() => {
    db.prepare('UPDATE properties SET name=?,type=?,address=?,city=?,phone=?,timezone=?,active=? WHERE id=?')
      .run(v.name, v.type, v.address, v.city, v.phone, v.timezone, active, params.id);
    // usernames contain the property name
    if (before.name !== v.name) for (const u of db.prepare('SELECT id FROM users WHERE property_id=?').all(params.id)) syncUsername(u.id);
  });
  audit(user.id, 'property.updated', `#${params.id} ${v.name}${before.active !== active ? (active ? ' (activated)' : ' (deactivated)') : ''}`, ip);
  return { ok: true };
});
/** Activate / deactivate a property. Deactivating signs out its managers and employees and blocks their sign-in. */
route('POST', '/api/properties/:id/active', ADMIN, ({ user, body, params, ip }) => {
  assertProperty(user, params.id);
  const p = db.prepare('SELECT name FROM properties WHERE id=?').get(params.id);
  const active = asBool(body.active);
  tx(() => {
    db.prepare('UPDATE properties SET active=? WHERE id=?').run(active, params.id);
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE property_id=?)').run(params.id);
  });
  audit(user.id, active ? 'property.activated' : 'property.deactivated', `#${params.id} ${p.name}`, ip);
  return { ok: true };
});

// ================================================================= USERS
/** Owner and manager accounts (employee accounts are managed from their staff profile). */
route('GET', '/api/users', ADMIN, () => db.prepare(`SELECT u.id,u.name,u.username,u.email,u.role,u.property_id,u.active,u.last_login,u.created_at,u.default_password,
    u.totp_enabled, u.totp_enabled_at,
    p.name AS property_name, p.city AS property_city, p.active AS property_active,
    (SELECT COUNT(*) FROM events e WHERE e.recorded_by=u.id AND e.at >= ?) AS punches_24h
    FROM users u LEFT JOIN properties p ON p.id=u.property_id WHERE u.role IN ('superadmin','manager')
    ORDER BY (u.role='superadmin') DESC, p.name, u.name`).all(new Date(Date.now() - 864e5).toISOString()));

function userInput(body) {
  const v = {
    name: need(str(body.name, 80), 'Name'),
    email: str(body.email, 120).toLowerCase(),
    role: ['superadmin', 'manager'].includes(body.role) ? body.role : fail(400, 'Invalid role'),
    property_id: body.property_id ? Number(body.property_id) : null,
  };
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (v.role === 'manager') {
    if (!v.property_id || !db.prepare('SELECT 1 FROM properties WHERE id=?').get(v.property_id)) fail(400, 'Managers must be assigned to a property');
  } else v.property_id = null;
  return v;
}
route('POST', '/api/users', ADMIN, ({ user, body, ip }) => {
  const v = userInput(body);
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  const shiftStart = HHMM.test(body.shift_start) ? body.shift_start : '09:00';
  const shiftEnd = HHMM.test(body.shift_end) ? body.shift_end : '17:00';
  const id = tx(() => {
    const now = new Date().toISOString();
    const uid = Number(db.prepare('INSERT INTO users (name,email,password_hash,role,property_id,must_change_password,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(v.name, v.email, hashPassword(body.password), v.role, v.property_id, asBool(body.must_change_password), now).lastInsertRowid);
    if (v.role === 'manager') {
      const dep = db.prepare("SELECT id FROM departments WHERE property_id=? AND name='Management'").get(v.property_id);
      db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,phone,shift_start,shift_end,work_days,hire_date,department_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(v.property_id, uid, v.name, 'Property Manager', v.email, str(body.phone, 40), shiftStart, shiftEnd, '1,2,3,4,5', now.slice(0, 10), dep?.id ?? null, now);
    }
    return uid;
  });
  const username = syncUsername(id);
  audit(user.id, 'user.created', `#${id} ${username} (${v.role})`, ip);
  return { id, username };
});
route('PUT', '/api/users/:id', ADMIN, ({ user, body, params, ip }) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(params.id) || fail(404, 'User not found');
  const v = userInput(body);
  const active = body.active === undefined ? target.active : asBool(body.active);
  if (target.id === user.id && (v.role !== 'superadmin' || !active)) fail(400, 'You cannot demote or deactivate your own account');
  if (target.role === 'employee') fail(400, "Employee accounts are managed from the employee's profile");
  const username = tx(() => {
    db.prepare('UPDATE users SET name=?,email=?,role=?,property_id=?,active=? WHERE id=?').run(v.name, v.email, v.role, v.property_id, active, target.id);
    const linked = db.prepare('SELECT id FROM staff WHERE user_id=?').get(target.id);
    if (v.role === 'manager') {
      if (linked) db.prepare('UPDATE staff SET name=?, email=?, property_id=?, active=? WHERE id=?').run(v.name, v.email, v.property_id, active, linked.id);
      else db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,work_days,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(v.property_id, target.id, v.name, 'Property Manager', v.email, '1,2,3,4,5', new Date().toISOString());
    } else if (linked) db.prepare('UPDATE staff SET active=0 WHERE id=?').run(linked.id);
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
    return syncUsername(target.id);
  });
  audit(user.id, 'user.updated', `#${target.id} ${username} role=${v.role} active=${active}`, ip);
  return { ok: true, username };
});
route('POST', '/api/users/:id/reset-password', ADMIN, ({ user, body, params, ip }) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(params.id) || fail(404, 'User not found');
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1, default_password=0 WHERE id=?').run(hashPassword(body.password), target.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  audit(user.id, 'user.password_reset', `#${target.id} ${target.username}`, ip);
  return { ok: true };
});
/** For a manager who lost or replaced their phone: turns 2-step off so they can set it up again. */
route('POST', '/api/users/:id/reset-2fa', ADMIN, ({ user, params, ip }) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(params.id) || fail(404, 'User not found');
  if (!target.totp_enabled) fail(400, '2-step verification is not on for this account');
  db.prepare('UPDATE users SET totp_secret=NULL, totp_pending=NULL, totp_enabled=0, totp_last_step=0, totp_enabled_at=NULL WHERE id=?').run(target.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  audit(user.id, 'user.2fa_reset', `#${target.id} ${target.username}`, ip);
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
      s.hourly_rate, s.hire_date, s.active, s.department_id, d.name AS department, p.name AS property_name, p.timezone,
      u.role AS account_role, u.username, u.active AS account_active, u.last_login AS account_last_login, u.totp_enabled AS account_2fa,
      le.type AS last_type, le.at AS last_at, le.reason_type AS last_reason, le.note AS last_note,
      li.at AS in_at, li.late_minutes AS in_late, li.local_date AS in_date
    FROM staff s JOIN properties p ON p.id=s.property_id
    LEFT JOIN departments d ON d.id=s.department_id
    LEFT JOIN users u ON u.id=s.user_id
    LEFT JOIN events le ON le.id=(SELECT id FROM events WHERE staff_id=s.id ORDER BY at DESC, id DESC LIMIT 1)
    LEFT JOIN events li ON li.id=(SELECT id FROM events WHERE staff_id=s.id AND type='in' ORDER BY at DESC, id DESC LIMIT 1)
    WHERE s.property_id IN ${inList(pids)} ${includeInactive ? '' : 'AND s.active=1'}
    ORDER BY p.name, (u.role='manager') DESC, s.name`).all(...pids);
  for (const r of rows) { r.status = statusOf(r.last_type); r.shift_done = shiftDone(r, r.in_at, r.status, r.timezone); }
  const shifts = currentShifts(rows);
  for (const r of rows) r.shift = shifts.get(r.id) || null;
  return rows;
}

route('GET', '/api/staff', MGMT, ({ user, query }) => staffBoard(propsFromQuery(user, query), query.get('include_inactive') === '1').map((r) => stripPay(user, r)));

/** Approved leave covering a date (YYYY-MM-DD) for one person, or null. */
const leaveOn = (staffId, date) => db.prepare(`SELECT id, type FROM leave_requests WHERE staff_id=? AND status='approved' AND start_date<=? AND end_date>=? LIMIT 1`).get(staffId, date, date) || null;
function leaveMap(staffIds, from, to) {
  const out = new Map();
  if (!staffIds.length) return out;
  for (const l of db.prepare(`SELECT staff_id, type, start_date, end_date, status FROM leave_requests WHERE staff_id IN ${inList(staffIds)}
      AND status IN ('approved','pending') AND start_date<=? AND end_date>=?`).all(...staffIds, to, from)) {
    for (let d = l.start_date < from ? from : l.start_date; d <= l.end_date && d <= to; d = addDays(d, 1)) {
      const k = `${l.staff_id}|${d}`;
      if (!out.has(k) || l.status === 'approved') out.set(k, { type: l.type, status: l.status });
    }
  }
  return out;
}

/** Full employee profile: details, statistics, daily hours and attendance history. */
function staffProfile(user, s, daysParam) {
  const days = [7, 14, 30, 90].includes(Number(daysParam)) ? Number(daysParam) : 30;
  const tz = s.timezone;
  const today = todayIn(tz);
  const from = addDays(today, -(days - 1));
  const live = staffBoard([s.property_id], true).find((r) => r.id === s.id);
  const evs = db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE staff_id=? AND local_date>=? AND local_date<=? ORDER BY at, id`).all(s.id, from, addDays(today, 1));
  const shifts = buildShifts(evs).filter((x) => x.date >= from && x.date <= today);
  const leave = leaveMap([s.id], from, today);

  const byDay = new Map();
  for (const sh of shifts) byDay.set(sh.date, (byDay.get(sh.date) || 0) + sh.workedMs);
  const startDate = [s.hire_date, s.created_at?.slice(0, 10)].filter(Boolean).sort()[0] || from;
  const chart = Array.from({ length: days }, (_, i) => {
    const d = addDays(from, i);
    const onLeave = leave.get(`${s.id}|${d}`)?.status === 'approved';
    return { date: d, hours: round1((byDay.get(d) || 0) / 3600000), scheduled: worksOn(s, d) && d >= startDate && !onLeave, leave: onLeave ? leave.get(`${s.id}|${d}`).type : null };
  });
  const workedMs = shifts.reduce((a, x) => a + x.workedMs, 0);
  const breakMs = shifts.reduce((a, x) => a + (x.liveBreakMs ?? x.breakMs), 0);
  const late = shifts.filter((x) => x.late > 0);
  const absentDates = chart.filter((c) => c.scheduled && c.date < today && !byDay.has(c.date)).map((c) => c.date);
  const leaveDates = chart.filter((c) => c.leave && !byDay.has(c.date) && c.date <= today);
  const stats = {
    hours: round1(workedMs / 3600000), daysWorked: new Set(shifts.map((x) => x.date)).size, shifts: shifts.length,
    avgShift: shifts.length ? round1(workedMs / shifts.length / 3600000) : 0,
    late: late.length, lateMinutes: late.reduce((a, x) => a + x.late, 0),
    onTimeRate: shifts.length ? Math.round(((shifts.length - late.length) / shifts.length) * 100) : null,
    breakHours: round1(breakMs / 3600000), breaks: shifts.reduce((a, x) => a + x.breaks, 0),
    absences: absentDates.length, leaveDays: leaveDates.length,
    scheduledDays: chart.filter((c) => c.scheduled && c.date <= today).length,
  };
  if (isAdminUser(user)) stats.earnings = money((workedMs / 3600000) * (s.hourly_rate || 0));

  const history = [
    ...shifts.map((x) => ({ date: x.date, start: new Date(x.start).toISOString(), end: x.end ? new Date(x.end).toISOString() : null,
      open: x.open, stale: !!x.stale, workedMs: x.workedMs, breakMs: x.liveBreakMs ?? x.breakMs, breaks: x.breaks, late: x.late,
      inNote: x.inNote, outNote: x.outNote, reasons: x.reasons })),
    ...absentDates.map((d) => ({ date: d, absent: true })),
    ...leaveDates.map((c) => ({ date: c.date, leave: c.leave })),
  ].sort((a, b) => (a.date === b.date ? (b.start || '').localeCompare(a.start || '') : b.date.localeCompare(a.date)));

  const todayEvents = db.prepare(`SELECT e.id, e.type, e.reason_type, e.note, e.at, e.late_minutes, u.name AS recorded_by_name
    FROM events e LEFT JOIN users u ON u.id=e.recorded_by WHERE e.staff_id=? AND e.local_date=? ORDER BY e.at, e.id`).all(s.id, today);
  const lifetime = db.prepare("SELECT MIN(local_date) AS first_shift, COUNT(*) AS shifts FROM events WHERE staff_id=? AND type='in'").get(s.id);
  const upcomingLeave = db.prepare(`SELECT id, type, start_date, end_date, status, reason FROM leave_requests WHERE staff_id=? AND end_date>=? AND status IN ('approved','pending') ORDER BY start_date`).all(s.id, today);

  const profile = { ...s, ...live, emergency_name: s.emergency_name, emergency_phone: s.emergency_phone, address: s.address, notes: s.notes, created_at: s.created_at };
  return { staff: stripPay(user, profile), days, from, to: today, stats, chart, history, today: todayEvents, lifetime, upcomingLeave };
}
route('GET', '/api/staff/:id', MGMT, ({ user, params, query }) => staffProfile(user, staffInScope(user, params.id), query.get('days')));

function staffInput(body, isAdmin, pid) {
  const v = {
    name: need(str(body.name, 80), 'Name'), position: str(body.position, 60), phone: str(body.phone, 40),
    email: str(body.email, 120).toLowerCase(),
    shift_start: HHMM.test(body.shift_start) ? body.shift_start : fail(400, 'Shift start must be HH:MM'),
    shift_end: HHMM.test(body.shift_end) ? body.shift_end : fail(400, 'Shift end must be HH:MM'),
    work_days: WORK_DAYS.test(String(body.work_days || '')) ? String(body.work_days) : fail(400, 'Choose at least one working day'),
    hire_date: body.hire_date ? (DATE.test(body.hire_date) ? body.hire_date : fail(400, 'Invalid hire date')) : null,
    emergency_name: str(body.emergency_name, 100), emergency_phone: str(body.emergency_phone, 40),
    address: str(body.address, 160), notes: str(body.notes, 1000),
    department_id: body.department_id ? Number(body.department_id) : null,
  };
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (v.department_id && !db.prepare('SELECT 1 FROM departments WHERE id=? AND property_id=?').get(v.department_id, pid)) fail(400, 'Choose a department at this property');
  if (isAdmin && body.hourly_rate !== undefined && body.hourly_rate !== '') {
    const r = Number(body.hourly_rate);
    if (!Number.isFinite(r) || r < 0 || r > 1000) fail(400, 'Hourly rate must be between 0 and 1000');
    v.hourly_rate = money(r);
  }
  return v;
}
route('POST', '/api/staff', MGMT, ({ user, body, ip }) => {
  needPerm(user, 'staff_manage', 'adding staff');
  const pid = isAdminUser(user) ? Number(body.property_id) : user.property_id;
  assertProperty(user, pid);
  const v = staffInput(body, isAdminUser(user), pid);
  const id = Number(db.prepare(`INSERT INTO staff (property_id,name,position,phone,email,shift_start,shift_end,work_days,hire_date,emergency_name,emergency_phone,address,notes,hourly_rate,department_id,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(pid, v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, v.work_days, v.hire_date,
    v.emergency_name, v.emergency_phone, v.address, v.notes, v.hourly_rate ?? 0, v.department_id, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'staff.created', `#${id} ${v.name}`, ip);
  return { id };
});
route('PUT', '/api/staff/:id', MGMT, ({ user, body, params, ip }) => {
  needPerm(user, 'staff_manage', 'editing staff');
  const s = staffInScope(user, params.id);
  let pid = s.property_id;
  if (isAdminUser(user) && body.property_id && Number(body.property_id) !== pid) {
    if (s.user_id) fail(400, 'This person has a sign-in account at their property. Turn their access off before moving them.');
    pid = Number(body.property_id); assertProperty(user, pid);
  }
  const v = staffInput(body, isAdminUser(user), pid);
  if (pid !== s.property_id) v.department_id = null;
  const account = s.user_id ? db.prepare('SELECT id, role FROM users WHERE id=?').get(s.user_id) : null;
  let active = body.active === undefined ? s.active : asBool(body.active);
  if (account?.role === 'manager') { active = s.active; v.name = s.name; v.email = s.email; }
  if (!active && statusOf(db.prepare('SELECT type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id)?.type) !== 'off') {
    fail(400, 'Check this person out before deactivating them');
  }
  tx(() => {
    db.prepare(`UPDATE staff SET property_id=?,name=?,position=?,phone=?,email=?,shift_start=?,shift_end=?,work_days=?,hire_date=?,
      emergency_name=?,emergency_phone=?,address=?,notes=?,hourly_rate=?,department_id=?,active=? WHERE id=?`)
      .run(pid, v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, v.work_days, v.hire_date, v.emergency_name, v.emergency_phone,
        v.address, v.notes, v.hourly_rate ?? s.hourly_rate, v.department_id, active, s.id);
    if (account?.role === 'employee') {
      db.prepare('UPDATE users SET name=?, email=?, active=CASE WHEN ? THEN active ELSE 0 END WHERE id=?').run(v.name, v.email, active, account.id);
      if (!active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(account.id);
      syncUsername(account.id);
    }
  });
  audit(user.id, 'staff.updated', `#${s.id} ${v.name} active=${active}`, ip);
  return { ok: true };
});
/** Shift times and working days only - used from the weekly roster. */
route('PUT', '/api/staff/:id/schedule', MGMT, ({ user, body, params, ip }) => {
  needPerm(user, 'shifts_manage', 'changing shifts');
  const s = staffInScope(user, params.id);
  if (!HHMM.test(body.shift_start) || !HHMM.test(body.shift_end)) fail(400, 'Shift times must be HH:MM');
  if (!WORK_DAYS.test(String(body.work_days || ''))) fail(400, 'Choose at least one working day');
  db.prepare('UPDATE staff SET shift_start=?, shift_end=?, work_days=? WHERE id=?').run(body.shift_start, body.shift_end, String(body.work_days), s.id);
  audit(user.id, 'shift.updated', `${s.name}: ${body.shift_start}-${body.shift_end} days ${body.work_days}`, ip);
  return { ok: true };
});

// ------------------------------------------------- employee sign-in accounts
route('POST', '/api/staff/:id/account', MGMT, ({ user, body, params, ip }) => {
  needPerm(user, 'employee_accounts', 'creating employee accounts');
  const s = staffInScope(user, params.id);
  if (s.user_id) fail(400, 'This person already has a sign-in account');
  if (!s.active) fail(400, 'Activate this person before giving them access');
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  const { id, username } = tx(() => {
    const uid = Number(db.prepare("INSERT INTO users (name,email,password_hash,role,property_id,must_change_password,created_at) VALUES (?,?,?,'employee',?,1,?)")
      .run(s.name, s.email || '', hashPassword(body.password), s.property_id, new Date().toISOString()).lastInsertRowid);
    db.prepare('UPDATE staff SET user_id=? WHERE id=?').run(uid, s.id);
    return { id: uid, username: syncUsername(uid) };
  });
  audit(user.id, 'user.created', `#${id} ${username} (employee)`, ip);
  return { id, username };
});
route('PUT', '/api/staff/:id/account', MGMT, ({ user, body, params, ip }) => {
  needPerm(user, 'employee_accounts', 'managing employee accounts');
  const s = staffInScope(user, params.id);
  const acc = s.user_id ? db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id) : null;
  if (!acc || acc.role !== 'employee') fail(400, 'This person has no employee account');
  if (body.password !== undefined) {
    if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
    db.prepare('UPDATE users SET password_hash=?, must_change_password=1, default_password=0 WHERE id=?').run(hashPassword(body.password), acc.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(acc.id);
    audit(user.id, 'user.password_reset', `#${acc.id} ${acc.username}`, ip);
  }
  if (body.active !== undefined) {
    const active = asBool(body.active);
    db.prepare('UPDATE users SET active=? WHERE id=?').run(active, acc.id);
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(acc.id);
    audit(user.id, active ? 'user.access_on' : 'user.access_off', `#${acc.id} ${acc.username}`, ip);
  }
  if (body.reset_2fa) {
    db.prepare('UPDATE users SET totp_secret=NULL, totp_pending=NULL, totp_enabled=0, totp_last_step=0, totp_enabled_at=NULL WHERE id=?').run(acc.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(acc.id);
    audit(user.id, 'user.2fa_reset', `#${acc.id} ${acc.username}`, ip);
  }
  return { ok: true };
});

// ------------------------------------------------------------- punching
/** Records one attendance action for a person, using the server clock. */
function recordPunch(s, type, { reason = null, note = '', by, ip, label = 'punch' }) {
  const last = db.prepare('SELECT type, at FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id);
  const status = statusOf(last?.type);
  if (!ALLOWED[status].includes(type)) fail(409, 'That action is not available right now - the board may be out of date. Refresh and try again.');
  // One check-in per shift: once someone has checked in and out, they wait for their next shift.
  if (type === 'in') {
    const lastIn = db.prepare("SELECT at FROM events WHERE staff_id=? AND type='in' ORDER BY at DESC, id DESC LIMIT 1").get(s.id);
    if (shiftDone(s, lastIn?.at, status, s.timezone)) fail(409, `${s.name} has already checked in and out today. The shift is complete; they can check in again at their next shift.`);
  }
  const now = new Date();
  const at = new Date(Math.max(now.getTime(), last ? Date.parse(last.at) + 1000 : 0)); // server clock only
  const { grace_minutes } = getSettings();
  const local = localParts(at, s.timezone).date;
  const late = type === 'in' ? lateMinutes(at, s.shift_start, s.timezone, grace_minutes) : 0;
  const ins = db.prepare('INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by) VALUES (?,?,?,?,?,?,?,?,?)');
  tx(() => {
    if (type === 'out' && status === 'on_break') ins.run(s.id, s.property_id, 'break_end', null, 'Auto-ended at check-out', at.toISOString(), local, 0, by);
    ins.run(s.id, s.property_id, type, reason, note, at.toISOString(), local, late, by);
    // a check-out or check-in closes any break request still waiting
    if (type === 'out' || type === 'in') db.prepare("UPDATE break_requests SET status='expired', decided_at=? WHERE staff_id=? AND status='pending'").run(at.toISOString(), s.id);
  });
  audit(by, `${label}.${type}`, `${s.name}${reason ? ` (${reason})` : ''}${note ? `: ${note}` : ''}`, ip);
  return { ok: true, at: at.toISOString(), late_minutes: late };
}

route('POST', '/api/staff/:id/punch', MGMT, ({ user, body, params, ip }) => {
  const s = staffInScope(user, params.id);
  if (!s.active) fail(400, 'This staff member is inactive');
  const type = body.type;
  let reason = null;
  const note = str(body.note, 300);
  if (type === 'break_start') {
    reason = BREAK_REASONS.includes(body.reason_type) ? body.reason_type : fail(400, 'Choose a reason for the break');
    if (NOTE_REQUIRED.includes(reason) && !note) fail(400, `Please describe the ${reason.toLowerCase()} reason`);
  }
  return recordPunch(s, type, { reason, note, by: user.id, ip });
});

// ======================================================= EMPLOYEE (self service)
const BREAK_REQUEST_EXPIRY_MIN = 60;
function ownStaff(user) {
  const s = db.prepare('SELECT s.*, p.timezone, p.name AS property_name FROM staff s JOIN properties p ON p.id=s.property_id WHERE s.user_id=?').get(user.id);
  if (!s) fail(404, 'Your account is not linked to a staff record. Ask your manager.');
  if (!s.active) fail(403, 'Your staff record is inactive. Ask your manager.');
  return s;
}
function expireBreakRequests() {
  db.prepare("UPDATE break_requests SET status='expired', decided_at=? WHERE status='pending' AND created_at < ?")
    .run(new Date().toISOString(), new Date(Date.now() - BREAK_REQUEST_EXPIRY_MIN * 60000).toISOString());
}

/** Everything the employee home screen needs. */
route('GET', '/api/me/today', EMPLOYEE, ({ user }) => {
  const s = ownStaff(user);
  expireBreakRequests();
  const tz = s.timezone; const today = todayIn(tz);
  const live = staffBoard([s.property_id], true).find((r) => r.id === s.id);
  const events = db.prepare('SELECT id, type, reason_type, note, at, late_minutes FROM events WHERE staff_id=? AND local_date=? ORDER BY at, id').all(s.id, today);
  const weekFrom = addDays(today, -((weekdayOf(today) + 6) % 7)); // Monday
  const weekMs = buildShifts(db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE staff_id=? AND local_date>=? AND local_date<=? ORDER BY at, id`).all(s.id, weekFrom, addDays(today, 1))).filter((x) => x.date >= weekFrom && x.date <= today)
    .reduce((a, x) => a + x.workedMs, 0);
  const breakRequest = db.prepare(`SELECT id, reason_type, note, status, created_at, decided_at, decision_note FROM break_requests
    WHERE staff_id=? AND created_at >= ? ORDER BY id DESC LIMIT 1`).get(s.id, new Date(Date.now() - 12 * 3600000).toISOString()) || null;
  const leave = db.prepare(`SELECT id, type, start_date, end_date, status FROM leave_requests WHERE staff_id=? AND end_date>=? AND status IN ('approved','pending') ORDER BY start_date LIMIT 5`).all(s.id, today);
  const next = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => addDays(today, i)).find((d) => worksOn(s, d) && !leaveOn(s.id, d) && (d !== today || !events.some((e) => e.type === 'out')));
  return { staff: stripPay(user, live), today, events, weekHours: round1(weekMs / 3600000), breakRequest, leave,
    onLeaveToday: leaveOn(s.id, today), worksToday: worksOn(s, today), nextShift: next ? { date: next, start: s.shift_start, end: s.shift_end } : null,
    announcements: announcementsFor({ role: 'manager', property_id: s.property_id }).slice(0, 3) };
});

route('POST', '/api/me/punch', EMPLOYEE, ({ user, body, ip }) => {
  // Employees never check themselves in or out: a manager records both. They may only end a break early.
  if (body.type === 'in' || body.type === 'out') fail(403, 'Your manager records your check-in and check-out.');
  if (body.type !== 'break_end') fail(400, 'Ask for a break with "Request break" - your manager approves it');
  needPerm(user, 'self_clock', 'ending your own break');
  const s = ownStaff(user);
  return recordPunch(s, body.type, { note: str(body.note, 300), by: user.id, ip, label: 'self' });
});

route('GET', '/api/me/history', EMPLOYEE, ({ user, query }) => {
  needPerm(user, 'history_view', 'attendance history');
  return staffProfile(user, ownStaff(user), query.get('days'));
});

route('GET', '/api/me/schedule', EMPLOYEE, ({ user, query }) => {
  const s = ownStaff(user);
  return rosterFor([s.property_id], query.get('week'), s.id);
});

// ------------------------------------------------------------ break requests
route('POST', '/api/me/break-request', EMPLOYEE, ({ user, body, ip }) => {
  needPerm(user, 'break_request', 'break requests');
  const s = ownStaff(user);
  expireBreakRequests();
  const status = statusOf(db.prepare('SELECT type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id)?.type);
  if (status !== 'on_duty') fail(400, status === 'on_break' ? 'You are already on a break' : 'Check in before asking for a break');
  if (db.prepare("SELECT 1 FROM break_requests WHERE staff_id=? AND status='pending'").get(s.id)) fail(409, 'You already have a break request waiting for your manager');
  const reason = BREAK_REASONS.includes(body.reason_type) ? body.reason_type : fail(400, 'Choose a reason for the break');
  const note = str(body.note, 300);
  if (NOTE_REQUIRED.includes(reason) && !note) fail(400, `Please describe the ${reason.toLowerCase()} reason`);
  const id = Number(db.prepare('INSERT INTO break_requests (staff_id, property_id, reason_type, note, created_at) VALUES (?,?,?,?,?)')
    .run(s.id, s.property_id, reason, note, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'break.requested', `${s.name} (${reason})${note ? `: ${note}` : ''}`, ip);
  return { id };
});
route('POST', '/api/me/break-request/cancel', EMPLOYEE, ({ user, ip }) => {
  const s = ownStaff(user);
  const r = db.prepare("UPDATE break_requests SET status='cancelled', decided_at=? WHERE staff_id=? AND status='pending'").run(new Date().toISOString(), s.id);
  if (!r.changes) fail(400, 'There is no break request waiting');
  audit(user.id, 'break.request_cancelled', s.name, ip);
  return { ok: true };
});

route('GET', '/api/break-requests', MGMT, ({ user, query }) => {
  expireBreakRequests();
  const pids = propsFromQuery(user, query);
  return db.prepare(`SELECT b.*, s.name AS staff_name, s.position, p.name AS property_name, p.timezone, u.name AS decided_by_name
    FROM break_requests b JOIN staff s ON s.id=b.staff_id JOIN properties p ON p.id=b.property_id LEFT JOIN users u ON u.id=b.decided_by
    WHERE b.property_id IN ${inList(pids)} AND (b.status='pending' OR b.created_at >= ?) ORDER BY (b.status='pending') DESC, b.id DESC LIMIT 100`)
    .all(...pids, new Date(Date.now() - 24 * 3600000).toISOString());
});
function breakRequestInScope(user, id) {
  const b = db.prepare('SELECT * FROM break_requests WHERE id=?').get(id) || fail(404, 'Break request not found');
  assertProperty(user, b.property_id);
  if (b.status !== 'pending') fail(409, `This request was already ${b.status}`);
  return b;
}
route('POST', '/api/break-requests/:id/approve', MGMT, ({ user, params, ip }) => {
  needPerm(user, 'breaks_approve', 'approving breaks');
  expireBreakRequests();
  const b = breakRequestInScope(user, params.id);
  const s = staffInScope(user, b.staff_id);
  const r = recordPunch(s, 'break_start', { reason: b.reason_type, note: b.note, by: user.id, ip });
  db.prepare("UPDATE break_requests SET status='approved', decided_by=?, decided_at=? WHERE id=?").run(user.id, new Date().toISOString(), b.id);
  audit(user.id, 'break.approved', `${s.name} (${b.reason_type})`, ip);
  return r;
});
route('POST', '/api/break-requests/:id/decline', MGMT, ({ user, params, body, ip }) => {
  needPerm(user, 'breaks_approve', 'approving breaks');
  const b = breakRequestInScope(user, params.id);
  const note = str(body.note, 200);
  db.prepare("UPDATE break_requests SET status='declined', decided_by=?, decided_at=?, decision_note=? WHERE id=?").run(user.id, new Date().toISOString(), note, b.id);
  audit(user.id, 'break.declined', `#${b.id}${note ? `: ${note}` : ''}`, ip);
  return { ok: true };
});

// ===================================================================== LEAVE
function leaveRows(where, args) {
  return db.prepare(`SELECT l.*, s.name AS staff_name, s.position, p.name AS property_name, d.name AS department,
      u.name AS decided_by_name, c.name AS created_by_name
    FROM leave_requests l JOIN staff s ON s.id=l.staff_id JOIN properties p ON p.id=l.property_id LEFT JOIN departments d ON d.id=s.department_id
    LEFT JOIN users u ON u.id=l.decided_by LEFT JOIN users c ON c.id=l.created_by
    WHERE ${where} ORDER BY (l.status='pending') DESC, l.start_date DESC, l.id DESC LIMIT 500`).all(...args);
}
route('GET', '/api/leave', ANY, ({ user, query }) => {
  if (user.role === 'employee') return leaveRows('l.staff_id=?', [ownStaff(user).id]);
  const pids = propsFromQuery(user, query);
  const status = query.get('status');
  const extra = ['pending', 'approved', 'rejected', 'cancelled'].includes(status) ? ' AND l.status=?' : '';
  return leaveRows(`l.property_id IN ${inList(pids)}${extra}`, [...pids, ...(extra ? [status] : [])]);
});
route('POST', '/api/leave', ANY, ({ user, body, ip }) => {
  let s; let status = 'pending';
  if (user.role === 'employee') { needPerm(user, 'leave_apply', 'leave applications'); s = ownStaff(user); }
  else { needPerm(user, 'leave_approve', 'recording leave'); s = staffInScope(user, Number(body.staff_id)); status = 'approved'; }
  const type = LEAVE_TYPES.includes(body.type) ? body.type : fail(400, 'Choose a type of leave');
  const start = DATE.test(body.start_date || '') ? body.start_date : fail(400, 'Choose the first day of leave');
  const end = DATE.test(body.end_date || '') ? body.end_date : fail(400, 'Choose the last day of leave');
  if (end < start) fail(400, 'The last day must be on or after the first day');
  if ((Date.parse(end) - Date.parse(start)) / 864e5 > 60) fail(400, 'Leave can be at most 60 days at a time');
  if (user.role === 'employee' && end < todayIn(s.timezone)) fail(400, 'Leave cannot be entirely in the past');
  const reason = str(body.reason, 500);
  if (db.prepare(`SELECT 1 FROM leave_requests WHERE staff_id=? AND status IN ('pending','approved') AND start_date<=? AND end_date>=?`).get(s.id, end, start)) {
    fail(409, 'These dates overlap leave that is already approved or waiting');
  }
  const now = new Date().toISOString();
  const id = Number(db.prepare(`INSERT INTO leave_requests (staff_id, property_id, type, start_date, end_date, reason, status, decided_by, decided_at, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(s.id, s.property_id, type, start, end, reason, status, status === 'approved' ? user.id : null, status === 'approved' ? now : null, user.id, now).lastInsertRowid);
  audit(user.id, status === 'approved' ? 'leave.recorded' : 'leave.applied', `${s.name}: ${type} ${start} to ${end}`, ip);
  return { id, status };
});
route('POST', '/api/leave/:id/decide', MGMT, ({ user, params, body, ip }) => {
  needPerm(user, 'leave_approve', 'approving leave');
  const l = db.prepare('SELECT l.*, s.name FROM leave_requests l JOIN staff s ON s.id=l.staff_id WHERE l.id=?').get(params.id) || fail(404, 'Leave request not found');
  assertProperty(user, l.property_id);
  if (l.status !== 'pending') fail(409, `This request was already ${l.status}`);
  const decision = body.decision === 'approved' ? 'approved' : body.decision === 'rejected' ? 'rejected' : fail(400, 'Approve or reject');
  const note = str(body.note, 300);
  if (decision === 'rejected' && !note) fail(400, 'Give a short reason so the employee knows why');
  db.prepare('UPDATE leave_requests SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?').run(decision, user.id, new Date().toISOString(), note, l.id);
  audit(user.id, `leave.${decision}`, `${l.name}: ${l.type} ${l.start_date} to ${l.end_date}${note ? ` (${note})` : ''}`, ip);
  return { ok: true };
});
route('POST', '/api/leave/:id/cancel', ANY, ({ user, params, ip }) => {
  const l = db.prepare('SELECT l.*, s.name, s.user_id FROM leave_requests l JOIN staff s ON s.id=l.staff_id WHERE l.id=?').get(params.id) || fail(404, 'Leave request not found');
  if (user.role === 'employee') {
    if (l.user_id !== user.id) fail(404, 'Leave request not found');
    if (l.status === 'approved' && l.start_date <= todayIn(db.prepare('SELECT timezone FROM properties WHERE id=?').get(l.property_id).timezone)) fail(400, 'Leave that has started can only be changed by your manager');
  } else { assertProperty(user, l.property_id); needPerm(user, 'leave_approve', 'changing leave'); }
  if (!['pending', 'approved'].includes(l.status)) fail(409, `This request is already ${l.status}`);
  db.prepare("UPDATE leave_requests SET status='cancelled', decided_by=?, decided_at=? WHERE id=?").run(user.id, new Date().toISOString(), l.id);
  audit(user.id, 'leave.cancelled', `${l.name}: ${l.type} ${l.start_date} to ${l.end_date}`, ip);
  return { ok: true };
});

// =============================================================== DEPARTMENTS
route('GET', '/api/departments', MGMT, ({ user, query }) => {
  const pids = propsFromQuery(user, query);
  return db.prepare(`SELECT d.id, d.property_id, d.name, d.created_at, p.name AS property_name,
      (SELECT COUNT(*) FROM staff s WHERE s.department_id=d.id AND s.active=1) AS staff_count,
      (SELECT COUNT(*) FROM staff s WHERE s.department_id=d.id AND s.active=1
        AND (SELECT type FROM events WHERE staff_id=s.id ORDER BY at DESC, id DESC LIMIT 1) IN ('in','break_end','break_start')) AS working_now
    FROM departments d JOIN properties p ON p.id=d.property_id WHERE d.property_id IN ${inList(pids)} ORDER BY p.name, d.name`).all(...pids);
});
route('POST', '/api/departments', MGMT, ({ user, body, ip }) => {
  needPerm(user, 'departments_manage', 'managing departments');
  const pid = isAdminUser(user) ? Number(body.property_id) : user.property_id;
  assertProperty(user, pid);
  const name = need(str(body.name, 60), 'Department name');
  if (db.prepare('SELECT 1 FROM departments WHERE property_id=? AND name=? COLLATE NOCASE').get(pid, name)) fail(409, 'This property already has a department with that name');
  const id = Number(db.prepare('INSERT INTO departments (property_id, name, created_at) VALUES (?,?,?)').run(pid, name, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'department.created', `${name} (property #${pid})`, ip);
  return { id };
});
function departmentInScope(user, id) {
  const d = db.prepare('SELECT * FROM departments WHERE id=?').get(id) || fail(404, 'Department not found');
  assertProperty(user, d.property_id);
  return d;
}
route('PUT', '/api/departments/:id', MGMT, ({ user, body, params, ip }) => {
  needPerm(user, 'departments_manage', 'managing departments');
  const d = departmentInScope(user, params.id);
  const name = need(str(body.name, 60), 'Department name');
  if (db.prepare('SELECT 1 FROM departments WHERE property_id=? AND name=? COLLATE NOCASE AND id<>?').get(d.property_id, name, d.id)) fail(409, 'This property already has a department with that name');
  db.prepare('UPDATE departments SET name=? WHERE id=?').run(name, d.id);
  audit(user.id, 'department.renamed', `${d.name} -> ${name}`, ip);
  return { ok: true };
});
route('DELETE', '/api/departments/:id', MGMT, ({ user, params, ip }) => {
  needPerm(user, 'departments_manage', 'managing departments');
  const d = departmentInScope(user, params.id);
  tx(() => {
    db.prepare('UPDATE staff SET department_id=NULL WHERE department_id=?').run(d.id);
    db.prepare('DELETE FROM departments WHERE id=?').run(d.id);
  });
  audit(user.id, 'department.deleted', d.name, ip);
  return { ok: true };
});

// ==================================================================== ROSTER
/** One week (Mon-Sun) of scheduled shifts, approved/pending leave and recorded hours. */
function rosterFor(pids, weekParam, onlyStaffId) {
  const tz = pids.length === 1 ? db.prepare('SELECT timezone FROM properties WHERE id=?').get(pids[0]).timezone : getSettings().timezone;
  const today = todayIn(tz);
  const base = DATE.test(weekParam || '') ? weekParam : today;
  const start = addDays(base, -((weekdayOf(base) + 6) % 7));
  const end = addDays(start, 6);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const staff = db.prepare(`SELECT s.id, s.name, s.position, s.shift_start, s.shift_end, s.work_days, s.hire_date, s.created_at, s.user_id, s.property_id,
      d.name AS department, d.id AS department_id, p.timezone FROM staff s JOIN properties p ON p.id=s.property_id LEFT JOIN departments d ON d.id=s.department_id
    WHERE s.property_id IN ${inList(pids)} AND s.active=1 ${onlyStaffId ? 'AND s.id=?' : ''} ORDER BY d.name IS NULL, d.name, s.name`).all(...pids, ...(onlyStaffId ? [onlyStaffId] : []));
  const ids = staff.map((s) => s.id);
  const leave = leaveMap(ids, start, end);
  const worked = new Map();
  if (ids.length) {
    for (const sh of buildShifts(db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
      WHERE staff_id IN ${inList(ids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...ids, start, addDays(end, 1))).filter((x) => x.date >= start && x.date <= end)) {
      const k = `${sh.staff_id}|${sh.date}`;
      const w = worked.get(k) || { ms: 0, late: 0 };
      w.ms += sh.workedMs; w.late = Math.max(w.late, sh.late);
      worked.set(k, w);
    }
  }
  const rows = staff.map((s) => ({
    id: s.id, name: s.name, position: s.position, department: s.department, department_id: s.department_id, is_manager: !!s.user_id && !!db.prepare("SELECT 1 FROM users WHERE id=? AND role='manager'").get(s.user_id),
    shift_start: s.shift_start, shift_end: s.shift_end, work_days: s.work_days,
    days: dates.map((d) => {
      const w = worked.get(`${s.id}|${d}`);
      return { date: d, scheduled: worksOn(s, d), leave: leave.get(`${s.id}|${d}`) || null, hours: w ? round1(w.ms / 3600000) : 0, late: w?.late || 0 };
    }),
  }));
  const totals = dates.map((d, i) => ({ date: d, scheduled: rows.filter((r) => r.days[i].scheduled && r.days[i].leave?.status !== 'approved').length,
    onLeave: rows.filter((r) => r.days[i].leave?.status === 'approved').length }));
  return { start, end, today, dates, rows, totals, timezone: tz };
}
route('GET', '/api/roster', MGMT, ({ user, query }) => {
  const pids = propsFromQuery(user, query);
  if (pids.length !== 1) fail(400, 'Choose a property');
  return rosterFor(pids, query.get('week'));
});

// ================================================================ EVENTS
route('GET', '/api/events', MGMT, ({ user, query }) => {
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

route('PATCH', '/api/events/:id', MGMT, ({ user, body, params, ip }) => {
  needPerm(user, 'attendance_correct', 'attendance corrections');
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
      if (!worksOn(s, d) || leaveOn(s.id, d)) continue;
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

/** Announcements go to every property, or to a chosen list of properties (`targets`). */
function announcementsFor(user, includeInactive = false) {
  const base = `SELECT a.*, u.name AS author FROM announcements a LEFT JOIN users u ON u.id=a.created_by`;
  const names = new Map(db.prepare('SELECT id, name FROM properties').all().map((p) => [p.id, p.name]));
  const withTargets = (rows) => rows.map((a) => {
    const ids = a.targets ? a.targets.split(',').map(Number) : a.property_id ? [a.property_id] : [];
    return { ...a, target_ids: ids, target_names: ids.map((i) => names.get(i)).filter(Boolean), property_name: ids.length ? ids.map((i) => names.get(i)).filter(Boolean).join(', ') : null };
  });
  if (isAdminUser(user)) return withTargets(db.prepare(`${base} ${includeInactive ? '' : 'WHERE a.active=1'} ORDER BY a.id DESC`).all());
  return withTargets(db.prepare(`${base} WHERE a.active=1 AND ((a.property_id IS NULL AND a.targets='') OR a.property_id=? OR (','||a.targets||',') LIKE ?) ORDER BY a.id DESC`)
    .all(user.property_id, `%,${Number(user.property_id)},%`));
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
        if (!worksOn(s, d) || leaveOn(s.id, d)) continue;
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
    const no2fa = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='manager' AND active=1 AND totp_enabled=0").get().c;
    if (no2fa) out.push({ id: `security:no_2fa:${no2fa}`, severity: 'info', type: 'security', at: new Date().toISOString(), link: '#/users',
      title: `${no2fa} manager${no2fa > 1 ? 's have' : ' has'} not turned on 2-step verification`,
      message: getSettings().require_2fa_managers ? 'They will be asked to set it up the next time they sign in' : 'Turn on "Require for all managers" in Settings, or ask them to enable it' });
    for (const p of db.prepare(`SELECT id, name FROM properties p WHERE active=1 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.property_id=p.id AND u.role='manager' AND u.active=1)`).all()) {
      out.push({ id: `no_manager:${p.id}`, severity: 'warning', type: 'no_manager', at: new Date().toISOString(), property_id: p.id, property_name: p.name, link: '#/users',
        title: `${p.name} has no manager`, message: 'Create a manager account so attendance can be recorded there' });
    }
    if (!user.totp_enabled) out.push({ id: 'security:my_2fa', severity: 'info', type: 'security', at: new Date().toISOString(), link: '#/profile',
      title: 'Your owner account has no 2-step verification', message: 'Turn on MFA in My Profile so a stolen password alone cannot open the whole platform' });
  } else {
    for (const a of announcementsFor(user)) out.push({ id: `ann:${a.id}`, severity: a.priority === 'high' ? 'warning' : 'info', type: 'announcement',
      at: a.created_at, title: a.title, message: a.body, author: a.author });
  }
  // requests waiting for a manager
  expireBreakRequests();
  for (const b of db.prepare(`SELECT b.id, b.reason_type, b.note, b.created_at, s.id AS sid, s.name, p.id AS pid, p.name AS pname, p.timezone FROM break_requests b
      JOIN staff s ON s.id=b.staff_id JOIN properties p ON p.id=b.property_id WHERE b.status='pending' AND b.property_id IN ${inList(pids)}`).all(...pids)) {
    out.push({ id: `break_req:${b.id}`, severity: 'warning', type: 'break_request', at: b.created_at, staff_id: b.sid, staff_name: b.name,
      property_id: b.pid, property_name: b.pname, timezone: b.timezone, link: '#/breaks',
      title: `${b.name} is asking for a break`, message: `${b.reason_type}${b.note ? ` - "${b.note}"` : ''} · approve or decline under Breaks` });
  }
  const pendingLeave = db.prepare(`SELECT l.property_id, p.name, COUNT(*) AS c, MAX(l.created_at) AS at FROM leave_requests l JOIN properties p ON p.id=l.property_id
    WHERE l.status='pending' AND l.property_id IN ${inList(pids)} GROUP BY l.property_id`).all(...pids);
  for (const l of pendingLeave) out.push({ id: `leave_req:${l.property_id}:${l.c}:${l.at}`, severity: 'info', type: 'leave_request', at: l.at, property_id: l.property_id, property_name: l.name,
    link: '#/leave', title: `${l.c} leave application${l.c > 1 ? 's' : ''} waiting`, message: isAdminUser(user) ? `At ${l.name}` : 'Approve or reject them under Leave' });
  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || String(b.at).localeCompare(String(a.at)));
}

/** An employee only hears about their own breaks, requests and leave. */
function employeeNotifications(user) {
  const s = db.prepare('SELECT s.*, p.timezone FROM staff s JOIN properties p ON p.id=s.property_id WHERE s.user_id=?').get(user.id);
  if (!s) return [];
  const st = getSettings(); const out = []; const now = Date.now();
  const last = db.prepare('SELECT type, at, reason_type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id);
  if (last?.type === 'break_start') {
    const limit = st.break_limits[last.reason_type] ?? 15;
    const left = limit - (now - Date.parse(last.at)) / 60000;
    if (left <= 0) out.push({ id: `my_break_over:${last.at}`, severity: 'critical', type: 'break_overdue', at: last.at, link: '#/dashboard',
      title: 'Your break is over', message: `${last.reason_type || 'Break'} ended ${fmtMin(-left)} ago - please end your break` });
    else if (left <= 5) out.push({ id: `my_break_end:${last.at}`, severity: 'warning', type: 'break_ending', at: last.at, link: '#/dashboard',
      title: 'Your break ends soon', message: `${fmtMin(Math.ceil(left))} left of ${limit} min` });
  }
  const since = new Date(now - 12 * 3600000).toISOString();
  for (const b of db.prepare("SELECT * FROM break_requests WHERE staff_id=? AND status IN ('approved','declined') AND decided_at>=?").all(s.id, since)) {
    out.push({ id: `my_break_req:${b.id}`, severity: b.status === 'declined' ? 'warning' : 'info', type: 'break_request', at: b.decided_at, link: '#/dashboard',
      title: b.status === 'approved' ? 'Your break was approved' : 'Your break request was declined', message: `${b.reason_type}${b.decision_note ? ` - "${b.decision_note}"` : ''}` });
  }
  for (const l of db.prepare("SELECT * FROM leave_requests WHERE staff_id=? AND status IN ('approved','rejected') AND decided_at>=? AND created_by=?")
    .all(s.id, new Date(now - 3 * 864e5).toISOString(), user.id)) {
    out.push({ id: `my_leave:${l.id}:${l.status}`, severity: l.status === 'rejected' ? 'warning' : 'info', type: 'leave_request', at: l.decided_at, link: '#/leave',
      title: `Your ${l.type.toLowerCase()} leave was ${l.status}`, message: `${l.start_date} to ${l.end_date}${l.decision_note ? ` - "${l.decision_note}"` : ''}` });
  }
  for (const a of announcementsFor({ role: 'manager', property_id: s.property_id }).slice(0, 5)) out.push({ id: `ann:${a.id}`, severity: a.priority === 'high' ? 'warning' : 'info', type: 'announcement',
    at: a.created_at, title: a.title, message: a.body, author: a.author });
  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || String(b.at).localeCompare(String(a.at)));
}
route('GET', '/api/notifications', ANY, ({ user, query }) => (user.role === 'employee' ? employeeNotifications(user) : computeNotifications(user, propsFromQuery(user, query))));

// ----------------------------------------------- property dashboard (manager view)
route('GET', '/api/dashboard', MGMT, ({ user, query }) => {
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
    pending: { breaks: db.prepare("SELECT COUNT(*) AS c FROM break_requests WHERE property_id=? AND status='pending'").get(p.id).c,
      leave: db.prepare("SELECT COUNT(*) AS c FROM leave_requests WHERE property_id=? AND status='pending'").get(p.id).c },
    onLeaveToday: db.prepare(`SELECT s.id, s.name, s.position, l.type, l.end_date FROM leave_requests l JOIN staff s ON s.id=l.staff_id
      WHERE l.property_id=? AND l.status='approved' AND l.start_date<=? AND l.end_date>=? ORDER BY s.name`).all(p.id, roster.today, roster.today),
  };
});

// ----------------------------------------------- owner overview (super admin)
route('GET', '/api/overview', ADMIN, ({ user }) => {
  const props = db.prepare('SELECT id, name, type, city, timezone, active FROM properties ORDER BY name').all();
  const ids = props.map((p) => p.id);
  const board = staffBoard(ids, false);
  const rates = new Map(db.prepare('SELECT id, hourly_rate FROM staff').all().map((r) => [r.id, r.hourly_rate || 0]));
  const notifications = computeNotifications(user, ids);
  const managers = db.prepare(`SELECT u.id, u.name, u.email, u.last_login, u.default_password, u.property_id, u.active, u.totp_enabled,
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
  const count = (sql, ...a) => db.prepare(sql).get(...a).c;
  const platform = {
    properties: props.length, activeProperties: props.filter((p) => p.active).length,
    managers: count("SELECT COUNT(*) AS c FROM users WHERE role='manager' AND active=1"),
    employees: count('SELECT COUNT(*) AS c FROM staff s LEFT JOIN users u ON u.id=s.user_id WHERE s.active=1 AND (u.role IS NULL OR u.role<>\'manager\')'),
    employeeAccounts: count("SELECT COUNT(*) AS c FROM users WHERE role='employee' AND active=1"),
    departments: count('SELECT COUNT(*) AS c FROM departments'),
    pendingLeave: count("SELECT COUNT(*) AS c FROM leave_requests WHERE status='pending'"),
    signIns24h: count("SELECT COUNT(*) AS c FROM audit WHERE action='auth.login' AND at>=?", new Date(Date.now() - 864e5).toISOString()),
    mrr: money(db.prepare("SELECT COALESCE(SUM(pl.price_monthly),0) AS v FROM subscriptions s JOIN plans pl ON pl.id=s.plan_id WHERE s.status IN ('active','past_due')").get().v),
  };
  const activity = db.prepare(`SELECT a.id, a.action, a.details, a.at, u.name AS user_name, u.role FROM audit a LEFT JOIN users u ON u.id=a.user_id
    WHERE a.action NOT LIKE 'punch.%' AND a.action NOT LIKE 'self.%' AND a.action NOT IN ('auth.logout','auth.password_ok_2fa_pending')
    ORDER BY a.id DESC LIMIT 12`).all();
  return {
    platform, activity,
    totals: { properties: props.length, hotels: props.filter((p) => p.type !== 'Motel').length, motels: props.filter((p) => p.type === 'Motel').length,
      staff: board.length, onDuty: sum('onDuty'), onBreak: sum('onBreak'), scheduled, present, notIn: sum('notIn'),
      attendance: scheduled ? Math.round((present / scheduled) * 100) : null, lateToday: sum('lateToday'),
      laborToday: money(sum('laborToday')), laborWeek: money(sum('laborWeek')), hoursWeek: round1(sum('hoursWeek')) },
    properties: perProp, chart: hoursChart(props), notifications,
    managers: managers.map((m) => ({ ...m, property_name: props.find((p) => p.id === m.property_id)?.name || '-' })),
  };
});

// ============================================================ REPORTS
route('GET', '/api/reports', MGMT, ({ user, query }) => {
  needPerm(user, 'reports_view', 'reports');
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
route('GET', '/api/announcements', MGMT, ({ user, query }) => announcementsFor(user, query.get('all') === '1'));
route('POST', '/api/announcements', ADMIN, ({ user, body, ip }) => {
  const title = need(str(body.title, 120), 'Title');
  const text = str(body.body, 1000);
  const ids = [...new Set((Array.isArray(body.property_ids) ? body.property_ids : []).map(Number).filter(Boolean))];
  ids.forEach((pid) => assertProperty(user, pid));
  if (body.audience === 'selected' && !ids.length) fail(400, 'Choose at least one property, or send it to all properties');
  const targets = body.audience === 'selected' ? ids.join(',') : '';
  const priority = body.priority === 'high' ? 'high' : 'normal';
  const id = Number(db.prepare('INSERT INTO announcements (title, body, property_id, targets, priority, created_by, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(title, text, null, targets, priority, user.id, new Date().toISOString()).lastInsertRowid);
  audit(user.id, 'announcement.posted', `#${id} ${title} -> ${targets ? `${ids.length} propert${ids.length > 1 ? 'ies' : 'y'}` : 'all properties'}`, ip);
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
const AUDIT_CATEGORIES = {
  security: ["a.action LIKE 'auth.%'", "a.action LIKE 'user.2fa%'", "a.action IN ('user.password_changed','user.password_reset','roles.updated')"],
  accounts: ["a.action LIKE 'user.%'"],
  properties: ["a.action LIKE 'property.%'", "a.action LIKE 'department.%'"],
  attendance: ["a.action LIKE 'punch.%'", "a.action LIKE 'self.%'", "a.action LIKE 'event.%'", "a.action LIKE 'break.%'", "a.action LIKE 'leave.%'", "a.action LIKE 'shift.%'", "a.action LIKE 'staff.%'"],
  billing: ["a.action LIKE 'billing.%'"],
  system: ["a.action LIKE 'system.%'", "a.action LIKE 'settings.%'", "a.action LIKE 'announcement.%'", "a.action LIKE 'roles.%'"],
};
route('GET', '/api/audit', ADMIN, ({ query }) => {
  const cat = AUDIT_CATEGORIES[query.get('category')];
  return db.prepare(`SELECT a.id, a.action, a.details, a.ip, a.at, u.name AS user_name, u.username, u.role
    FROM audit a LEFT JOIN users u ON u.id=a.user_id ${cat ? `WHERE (${cat.join(' OR ')})` : ''} ORDER BY a.id DESC LIMIT 1000`).all();
});


// ============================================================ ANALYTICS (owner)
route('GET', '/api/analytics', ADMIN, ({ query }) => {
  const days = [7, 30, 90].includes(Number(query.get('days'))) ? Number(query.get('days')) : 30;
  const props = db.prepare('SELECT id, name, type, city, timezone, active, created_at FROM properties ORDER BY name').all();
  const rates = new Map(db.prepare('SELECT id, hourly_rate FROM staff').all().map((r) => [r.id, r.hourly_rate || 0]));
  const perProperty = props.map((p) => {
    const to = todayIn(p.timezone); const from = addDays(to, -(days - 1));
    const sh = shiftsFor([p.id], from, to);
    const late = sh.filter((x) => x.late > 0).length;
    const staff = db.prepare('SELECT COUNT(*) AS c FROM staff WHERE property_id=? AND active=1').get(p.id).c;
    const hours = sh.reduce((a, x) => a + x.workedMs, 0) / 3600000;
    return { id: p.id, name: p.name, type: p.type, city: p.city, active: p.active, staff,
      shifts: sh.length, hours: round1(hours), avgPerStaff: staff ? round1(hours / staff) : 0,
      lateRate: sh.length ? Math.round((late / sh.length) * 100) : null, late,
      labor: money(sh.reduce((a, x) => a + (x.workedMs / 3600000) * (rates.get(x.staff_id) || 0), 0)),
      leaveDays: db.prepare(`SELECT COALESCE(SUM(julianday(MIN(end_date, ?)) - julianday(MAX(start_date, ?)) + 1), 0) AS d FROM leave_requests
        WHERE property_id=? AND status='approved' AND start_date<=? AND end_date>=?`).get(to, from, p.id, to, from).d };
  });
  // property registrations per month, last 12 months
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)); return d.toISOString().slice(0, 7); });
  const regs = new Map(db.prepare("SELECT substr(created_at,1,7) AS m, COUNT(*) AS c FROM properties GROUP BY m").all().map((r) => [r.m, r.c]));
  const registrations = months.map((m) => ({ month: m, count: regs.get(m) || 0 }));
  const byPosition = db.prepare(`SELECT COALESCE(NULLIF(position,''),'Unassigned') AS label, COUNT(*) AS c FROM staff WHERE active=1 GROUP BY label ORDER BY c DESC`).all();
  const byDepartment = db.prepare(`SELECT COALESCE(d.name,'No department') AS label, COUNT(*) AS c FROM staff s LEFT JOIN departments d ON d.id=s.department_id
    WHERE s.active=1 GROUP BY label ORDER BY c DESC`).all();
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const usage = {
    signIns: db.prepare("SELECT COUNT(*) AS c FROM audit WHERE action='auth.login' AND at>=?").get(since).c,
    failedSignIns: db.prepare("SELECT COUNT(*) AS c FROM audit WHERE action IN ('auth.login_failed','auth.2fa_failed') AND at>=?").get(since).c,
    punches: db.prepare('SELECT COUNT(*) AS c FROM events WHERE at>=?').get(since).c,
    selfPunches: db.prepare("SELECT COUNT(*) AS c FROM audit WHERE action LIKE 'self.%' AND at>=?").get(since).c,
    corrections: db.prepare("SELECT COUNT(*) AS c FROM audit WHERE action='event.corrected' AND at>=?").get(since).c,
    leaveApplications: db.prepare('SELECT COUNT(*) AS c FROM leave_requests WHERE created_at>=?').get(since).c,
    accounts: Object.fromEntries(db.prepare('SELECT role, COUNT(*) AS c FROM users WHERE active=1 GROUP BY role').all().map((r) => [r.role, r.c])),
    twoFactor: db.prepare("SELECT COUNT(*) AS c FROM users WHERE active=1 AND totp_enabled=1 AND role<>'employee'").get().c,
  };
  return { days, perProperty, registrations, byPosition, byDepartment, usage };
});

// ===================================================== ROLES & PERMISSIONS (owner)
const ROLE_INFO = [
  { key: 'superadmin', name: 'Super Admin', scope: 'Controls the platform and registered properties',
    does: ['Registers properties and turns them on or off', 'Creates manager accounts and assigns their property', 'Sets platform rules, security policies and permissions', 'Sees every property, pay rates, billing and system health'] },
  { key: 'manager', name: 'Hotel Manager', scope: 'Controls all daily operations within their assigned hotel',
    does: ['Attendance: check-ins, breaks and check-outs', 'Shifts and the weekly roster', 'Break requests and leave applications', 'Departments and staff records'] },
  { key: 'employee', name: 'Employee', scope: 'Uses the system for their own attendance',
    does: ['Sees their check-ins and check-outs (recorded by their manager)', 'Sees their shifts', 'Requests breaks', 'Applies for leave'] },
];
route('GET', '/api/roles', ADMIN, () => {
  const st = getSettings();
  const counts = Object.fromEntries(db.prepare('SELECT role, COUNT(*) AS c FROM users WHERE active=1 GROUP BY role').all().map((r) => [r.role, r.c]));
  return {
    roles: ROLE_INFO.map((r) => ({ ...r, accounts: counts[r.key] || 0 })),
    permissions: Object.fromEntries(Object.entries(PERMISSIONS).map(([role, list]) => [role, list.map(([key, label, description]) => ({ key, label, description, on: !!st.permissions[role][key] }))])),
  };
});
route('PUT', '/api/roles', ADMIN, ({ user, body, ip }) => {
  const cur = getSettings().permissions;
  const next = structuredClone(cur);
  for (const role of Object.keys(PERMISSIONS)) for (const [key] of PERMISSIONS[role]) if (typeof body.permissions?.[role]?.[key] === 'boolean') next[role][key] = body.permissions[role][key];
  saveSettings({ permissions: next });
  const changes = Object.keys(next).flatMap((role) => Object.keys(next[role]).filter((k) => next[role][k] !== cur[role][k]).map((k) => `${role}.${k}=${next[role][k] ? 'on' : 'off'}`));
  audit(user.id, 'roles.updated', changes.join(', ') || 'no changes', ip);
  return { ok: true, changes: changes.length };
});

// ================================================ SUBSCRIPTIONS & BILLING (owner)
// ShiftDesk keeps the billing records; it does not charge cards. Payments are recorded by the owner.
const SUB_STATUSES = ['trial', 'active', 'past_due', 'cancelled'];
route('GET', '/api/billing', ADMIN, () => {
  const today = new Date().toISOString().slice(0, 10);
  const plans = db.prepare(`SELECT pl.*, (SELECT COUNT(*) FROM subscriptions s WHERE s.plan_id=pl.id AND s.status<>'cancelled') AS properties FROM plans pl ORDER BY price_monthly`).all();
  const subscriptions = db.prepare(`SELECT p.id AS property_id, p.name AS property_name, p.city, p.active AS property_active, s.id, s.status, s.started_on, s.renews_on, s.notes,
      pl.id AS plan_id, pl.name AS plan_name, pl.price_monthly, pl.max_staff,
      (SELECT COUNT(*) FROM staff st WHERE st.property_id=p.id AND st.active=1) AS staff,
      (SELECT COALESCE(SUM(amount),0) FROM invoices i WHERE i.property_id=p.id AND i.status='due') AS outstanding
    FROM properties p LEFT JOIN subscriptions s ON s.property_id=p.id LEFT JOIN plans pl ON pl.id=s.plan_id ORDER BY p.name`).all();
  const invoices = db.prepare(`SELECT i.*, p.name AS property_name FROM invoices i JOIN properties p ON p.id=i.property_id ORDER BY i.issued_on DESC, i.id DESC LIMIT 500`).all()
    .map((i) => ({ ...i, overdue: i.status === 'due' && i.due_on < today }));
  const live = subscriptions.filter((x) => ['active', 'past_due'].includes(x.status));
  const month = today.slice(0, 7);
  return { today, plans, subscriptions, invoices,
    totals: { mrr: money(live.reduce((a, x) => a + (x.price_monthly || 0), 0)), active: subscriptions.filter((x) => x.status === 'active').length,
      trial: subscriptions.filter((x) => x.status === 'trial').length, pastDue: subscriptions.filter((x) => x.status === 'past_due').length,
      outstanding: money(invoices.filter((i) => i.status === 'due').reduce((a, i) => a + i.amount, 0)),
      overdue: money(invoices.filter((i) => i.overdue).reduce((a, i) => a + i.amount, 0)), overdueCount: invoices.filter((i) => i.overdue).length,
      paidThisMonth: money(invoices.filter((i) => i.status === 'paid' && (i.paid_on || '').startsWith(month)).reduce((a, i) => a + i.amount, 0)) } };
});
route('PUT', '/api/billing/plans/:id', ADMIN, ({ user, body, params, ip }) => {
  const pl = db.prepare('SELECT * FROM plans WHERE id=?').get(params.id) || fail(404, 'Plan not found');
  const price = Number(body.price_monthly);
  if (!Number.isFinite(price) || price < 0 || price > 100000) fail(400, 'Enter a monthly price');
  const max = body.max_staff === '' || body.max_staff == null ? null : Number(body.max_staff);
  if (max !== null && (!Number.isInteger(max) || max < 1 || max > 100000)) fail(400, 'Staff limit must be a whole number, or empty for unlimited');
  db.prepare('UPDATE plans SET price_monthly=?, max_staff=?, description=? WHERE id=?').run(money(price), max, str(body.description, 200), pl.id);
  audit(user.id, 'billing.plan_updated', `${pl.name}: $${money(price)}/mo, staff limit ${max ?? 'unlimited'}`, ip);
  return { ok: true };
});
route('PUT', '/api/billing/subscriptions/:id', ADMIN, ({ user, body, params, ip }) => {
  const pid = params.id; // property id
  assertProperty(user, pid);
  const plan = db.prepare('SELECT * FROM plans WHERE id=?').get(Number(body.plan_id)) || fail(400, 'Choose a plan');
  const status = SUB_STATUSES.includes(body.status) ? body.status : fail(400, 'Choose a status');
  const renews = body.renews_on ? (DATE.test(body.renews_on) ? body.renews_on : fail(400, 'Invalid renewal date')) : null;
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO subscriptions (property_id, plan_id, status, started_on, renews_on, notes, updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(property_id) DO UPDATE SET plan_id=excluded.plan_id, status=excluded.status, renews_on=excluded.renews_on, notes=excluded.notes, updated_at=excluded.updated_at`)
    .run(pid, plan.id, status, now.slice(0, 10), renews, str(body.notes, 300), now);
  const pname = db.prepare('SELECT name FROM properties WHERE id=?').get(pid).name;
  audit(user.id, 'billing.subscription_updated', `${pname}: ${plan.name}, ${status}${renews ? `, renews ${renews}` : ''}`, ip);
  return { ok: true };
});
/** Creates this month's invoice for every active or past-due subscription that doesn't have one yet. */
route('POST', '/api/billing/invoices/generate', ADMIN, ({ user, ip }) => {
  const today = new Date().toISOString().slice(0, 10);
  const [y, m] = today.split('-').map(Number);
  const start = `${today.slice(0, 7)}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const subs = db.prepare(`SELECT s.property_id, pl.name, pl.price_monthly FROM subscriptions s JOIN plans pl ON pl.id=s.plan_id
    WHERE s.status IN ('active','past_due') AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.property_id=s.property_id AND i.period_start=? AND i.status<>'void')`).all(start);
  let n = db.prepare("SELECT COUNT(*) AS c FROM invoices WHERE number LIKE ?").get(`INV-${y}-%`).c;
  const ins = db.prepare(`INSERT INTO invoices (number, property_id, plan_name, period_start, period_end, amount, status, issued_on, due_on, created_at)
    VALUES (?,?,?,?,?,?,'due',?,?,?)`);
  tx(() => { for (const x of subs) ins.run(`INV-${y}-${String(++n).padStart(4, '0')}`, x.property_id, x.name, start, end, x.price_monthly, today, addDays(today, 15), new Date().toISOString()); });
  audit(user.id, 'billing.invoices_generated', `${subs.length} invoice(s) for ${today.slice(0, 7)}`, ip);
  return { created: subs.length };
});
route('POST', '/api/billing/invoices/:id', ADMIN, ({ user, body, params, ip }) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id=?').get(params.id) || fail(404, 'Invoice not found');
  if (body.status === 'paid') {
    if (inv.status !== 'due') fail(409, `This invoice is ${inv.status}`);
    const paidOn = DATE.test(body.paid_on || '') ? body.paid_on : new Date().toISOString().slice(0, 10);
    db.prepare("UPDATE invoices SET status='paid', paid_on=?, method=?, reference=? WHERE id=?").run(paidOn, str(body.method, 40), str(body.reference, 80), inv.id);
    audit(user.id, 'billing.invoice_paid', `${inv.number} $${inv.amount} ${str(body.method, 40)}`, ip);
  } else if (body.status === 'void') {
    if (inv.status !== 'due') fail(409, 'Only unpaid invoices can be voided');
    db.prepare("UPDATE invoices SET status='void' WHERE id=?").run(inv.id);
    audit(user.id, 'billing.invoice_void', inv.number, ip);
  } else fail(400, 'Mark the invoice paid or void');
  return { ok: true };
});

// ================================================= SYSTEM HEALTH & BACKUPS (owner)
const BACKUP_NAME = /^shiftdesk-[A-Za-z0-9-]+\.db$/;
function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => BACKUP_NAME.test(f)).map((f) => {
    const st = fs.statSync(path.join(BACKUP_DIR, f));
    return { name: f, size: st.size, created_at: st.mtime.toISOString(), kind: f.includes('-auto-') ? 'Automatic' : f.includes('before-') ? 'Before upgrade/reset' : 'Manual' };
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
function makeBackup(kind) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const name = `shiftdesk-${kind}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`;
  db.exec(`VACUUM INTO '${path.join(BACKUP_DIR, name).replace(/'/g, "''")}'`);
  return name;
}
/** Daily automatic backup; the newest 14 automatic copies are kept. */
function autoBackup() {
  try {
    const last = listBackups().find((b) => b.kind === 'Automatic');
    if (last && Date.now() - Date.parse(last.created_at) < 23 * 3600000) return;
    const name = makeBackup('auto');
    audit(null, 'system.backup_auto', name);
    for (const old of listBackups().filter((b) => b.kind === 'Automatic').slice(14)) fs.rmSync(path.join(BACKUP_DIR, old.name), { force: true });
  } catch (e) { recordError('automatic backup', e); }
}
const fileSize = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
route('GET', '/api/admin/health', ADMIN, () => {
  const dbFile = path.join(DATA_DIR, 'shiftdesk.db');
  let disk = null;
  try { const st = fs.statfsSync(DATA_DIR); disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize }; } catch { /* not supported */ }
  const t0 = performance.now();
  const check = db.prepare('PRAGMA quick_check').get();
  const checkMs = Math.round((performance.now() - t0) * 10) / 10;
  const tables = ['properties', 'users', 'staff', 'departments', 'events', 'leave_requests', 'break_requests', 'announcements', 'invoices', 'audit', 'sessions']
    .map((t) => ({ name: t, rows: db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c }));
  const mem = process.memoryUsage();
  const backups = listBackups();
  const since = new Date(Date.now() - 864e5).toISOString();
  return {
    status: check.quick_check === 'ok' && !stats.errors.some((e) => Date.now() - Date.parse(e.at) < 3600000) ? 'healthy' : check.quick_check === 'ok' ? 'degraded' : 'error',
    app: { started_at: STARTED_AT.toISOString(), uptime_s: Math.round(process.uptime()), node: process.version, platform: `${process.platform} ${process.arch}`,
      memory_rss: mem.rss, heap_used: mem.heapUsed, requests: stats.requests, pid: process.pid },
    database: { integrity: check.quick_check, check_ms: checkMs, size: fileSize(dbFile), wal: fileSize(`${dbFile}-wal`), tables,
      sqlite: db.prepare('SELECT sqlite_version() AS v').get().v },
    storage: { data_dir: DATA_DIR, disk, backups_size: backups.reduce((a, b) => a + b.size, 0) },
    security: { active_sessions: db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE expires_at>?').get(Date.now()).c,
      failed_24h: db.prepare("SELECT COUNT(*) AS c FROM audit WHERE action IN ('auth.login_failed','auth.2fa_failed') AND at>=?").get(since).c,
      locked_now: [...attempts.values()].filter((a) => a.until > Date.now()).length },
    errors: stats.errors.slice(0, 20), backups,
  };
});
route('POST', '/api/admin/backups', ADMIN, ({ user, ip }) => {
  const name = makeBackup('manual');
  audit(user.id, 'system.backup', name, ip);
  return { name };
});
route('GET', '/api/admin/backups/file', ADMIN, ({ user, query, res, ip }) => {
  const name = String(query.get('name') || '');
  if (!BACKUP_NAME.test(name) || !fs.existsSync(path.join(BACKUP_DIR, name))) fail(404, 'Backup not found');
  audit(user.id, 'system.backup_downloaded', name, ip);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(BACKUP_DIR, name)).pipe(res);
});
route('GET', '/api/admin/backup', ADMIN, ({ user, res, ip }) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const name = `shiftdesk-backup-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`;
  const dest = path.join(BACKUP_DIR, name);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  audit(user.id, 'system.backup', name, ip);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  fs.createReadStream(dest).pipe(res);
});

route('GET', '/api/meta', ANY, () => ({ propertyTypes: PROPERTY_TYPES, breakReasons: BREAK_REASONS, noteRequired: NOTE_REQUIRED, leaveTypes: LEAVE_TYPES }));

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
  stats.requests++;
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
    if (Array.isArray(r.roles) && !r.roles.includes(user.role)) fail(403, 'Your role does not have access to that');
    if (user && mustSetup2fa(user) && !SETUP_2FA_ALLOWED.has(`${req.method} ${url.pathname}`)) fail(403, 'Set up 2-step verification to continue');
    const body = req.method === 'GET' ? {} : await readBody(req);
    const result = await r.handler({ req, res, url, query: url.searchParams, params, body, user, ip });
    if (!res.headersSent) send(res, 200, result);
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    if (String(err?.message).includes('UNIQUE')) return send(res, 409, { error: 'That record already exists' });
    console.error(err);
    recordError(`${req.method} ${url.pathname}`, err);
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
    console.log('    Owner (super admin): alex_admin@shiftdesk / Admin@123');
    console.log('    Property managers:   <firstname>_manager_<property>@shiftdesk / Manager@123  (e.g. olivia_manager_seasidegrandhotel@shiftdesk)');
    console.log('    Employees:           <firstname>_employee_<property>@shiftdesk / Employee@123  (e.g. daniel_employee_seasidegrandhotel@shiftdesk)');
    console.log('  Sign in and change these passwords straight away.\n');
  }
  autoBackup();
  setInterval(autoBackup, 3600000).unref();
});
