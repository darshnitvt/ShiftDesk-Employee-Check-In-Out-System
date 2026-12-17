// ShiftDesk - multi-property staff attendance server. Data lives in PostgreSQL (Supabase in production).
// Runs as a normal Node server on a computer (`npm start`) and as one Vercel Function (api/index.js imports `handler`).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { db, IS_PRODUCTION, IS_SERVERLESS, schemaReady, hashPassword, verifyPassword, DUMMY_HASH, getSettings, saveSettings, audit, tx, par, readOnce, BREAK_REASONS, LEAVE_TYPES, PERMISSIONS,
  syncUsername, createDefaultDepartments, getRules, saveRules, createOwnerSubscription, encryptSecret, decryptSecret,
  REVIEW_BREAKS, EMPLOYMENT_STATUSES, WORKING_STATUSES } from './src/db.js';
import { makeBackup, listBackups, readBackup, deleteBackups, backupsToPrune, storageLabel, NAME_RE as BACKUP_NAME } from './src/backup.js';
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, MAX_DOCUMENTS, sniffType, saveDocument, readDocument, deleteDocument } from './src/documents.js';
import { distanceMeters, readPosition, accuracyLimit, distanceText, RADIUS_MIN, RADIUS_MAX } from './src/geo.js';
import { generateSecret, verifyTotp as verifyTotpPlain, otpauthUri } from './src/totp.js';
import { localParts, zonedToUtc, addDays, toMin, isValidTz, todayIn, lateMinutes, buildShifts, worksOn, shiftInstance, weekdayOf,
  shiftInstances, lateForShift, scheduledMinutes, segmentsOf } from './src/time.js';
/** 2-step secrets are stored encrypted; they are decrypted only to check a code. */
const verifyTotp = (stored, code, lastStep) => { const s = decryptSecret(stored); return s ? verifyTotpPlain(s, code, lastStep) : null; };

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const sessionTtlMs = async () => Math.min(24, Math.max(1, (await getSettings()).session_hours || 8)) * 3600 * 1000;
const STARTED_AT = new Date();
const stats = { requests: 0 }; // requests handled by this server instance
/** Server errors are kept in the error_log table (shown under System health), so every instance's errors are seen. */
function recordError(where, err) {
  db.prepare('INSERT INTO error_log (at, location, message) VALUES (?,?,?)')
    .run(new Date().toISOString(), String(where).slice(0, 200), String(err?.message || err).slice(0, 300))
    .catch((e) => console.error('Could not record the error:', e.message));
}
const SECURE_COOKIE = IS_PRODUCTION;
// Behind nginx/Caddy every request comes from the proxy's address. With TRUST_PROXY=1 the visitor's real address is taken
// from the last X-Forwarded-For entry (the one the proxy itself added, so a visitor cannot fake it). Off by default:
// without a proxy that header could be typed by anyone.
const TRUST_PROXY = ['1', 'true', 'yes'].includes(String(process.env.TRUST_PROXY || '').toLowerCase());
const IP_RE = /^[0-9a-fA-F:.]{2,45}$/;
function clientIp(req) {
  // On Vercel the platform sets x-real-ip / x-forwarded-for itself (a visitor cannot fake them there)
  if (IS_SERVERLESS) {
    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return IP_RE.test(ip) ? ip : '';
  }
  const direct = req?.socket?.remoteAddress || '';
  if (!TRUST_PROXY) return direct;
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  const ip = fwd[fwd.length - 1] || String(req.headers['x-real-ip'] || '').trim();
  return IP_RE.test(ip) ? ip : direct;
}

// ------------------------------------------------------------------ helpers
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

const str = (v, max = 200) => (typeof v === 'string' ? v.trim() : '').slice(0, max);
const need = (v, label) => (v === '' || v == null ? fail(400, `${label} is required`) : v);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar date in YYYY-MM-DD form: 2026-02-28 passes, 2026-02-31 and 2026-13-01 do not. */
const isDate = (v) => {
  if (typeof v !== 'string' || !DATE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
};
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const WORK_DAYS = /^[0-6](,[0-6]){0,6}$/;
const PROPERTY_TYPES = ['Hotel', 'Motel', 'Resort', 'Inn', 'Lodge', 'Suites', 'Other'];
// Only "Other" needs a written reason up front; emergency and medical breaks start straight away and the manager reviews them afterwards.
const NOTE_REQUIRED = ['Other'];
const inList = (arr) => (arr.length ? `(${arr.map(() => '?').join(',')})` : '(NULL)');
const passwordOk = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 128 && /[A-Za-z]/.test(p) && /\d/.test(p);
const PASSWORD_RULE = 'Password must be at least 8 characters and include a letter and a number';
const asBool = (v) => (v === true || v === 1 || v === '1' ? 1 : 0);
const isAdminUser = (u) => u.role === 'superadmin';
const isOwnerUser = (u) => u.role === 'owner';
/** Super admins and owners look after several properties at once; managers and employees have one. */
const multiProp = (u) => isAdminUser(u) || isOwnerUser(u);
/** Pay (hourly rates, labor cost, earnings) is switched off for everyone: no payroll for now (decided 2026-12-10).
 *  Saved rates stay in the database untouched. To bring pay back for super admins and owners: `const seesPay = multiProp;` */
const seesPay = () => false;
/** Each owner sets the attendance rules and permissions for their own hotels; the platform settings are the defaults. */
const ownerOfProperty = async (pid) => (await db.prepare('SELECT owner_id FROM properties WHERE id=?').get(pid))?.owner_id ?? null;
const rulesForProperty = async (pid) => await getRules(await ownerOfProperty(pid));
const rulesForUser = async (u) => (isAdminUser(u) ? await getSettings() : isOwnerUser(u) ? await getRules(u.id) : u.hotel_owner_id !== undefined ? await getRules(u.hotel_owner_id) : await rulesForProperty(u.property_id));
/** Permission check for managers and employees (set by their owner); super admins and owners can always do everything. */
const can = async (u, perm) => multiProp(u) || !!(await rulesForUser(u)).permissions?.[u.role]?.[perm];
const needPerm = async (u, perm, what) => { if (!await can(u, perm)) fail(403, `The owner has turned off ${what} for your role`); };
const round1 = (n) => Math.round(n * 10) / 10;
const money = (n) => Math.round(n * 100) / 100;
const fmtMin = (m) => { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
/** "Mon, Dec 28" style text for a stored YYYY-MM-DD, and "9:00 AM" for a stored HH:MM. */
const dayText = (ymd) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${ymd}T12:00:00Z`));
const rangeText = (a, b) => (a === b ? dayText(a) : `${dayText(a)} to ${dayText(b)}`);
const timeText = (hm) => clockIn(Date.parse(`2000-01-01T${hm}:00Z`), 'UTC');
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
  // a split shift has two parts a day; each part is checked in and out on its own
  return instanceKey(nearestInstance(s, ms, tz));
}
const instanceKey = (inst) => `${inst.date}#${inst.part}`;
/** The scheduled shift part a moment falls in, or else the one whose start is nearest. Tomorrow's shift counts when it starts within two hours (check-in just before midnight). */
function nearestInstance(s, ms, tz) {
  const d = localParts(new Date(ms), tz).date;
  const list = [addDays(d, -1), d, addDays(d, 1)].flatMap((x) => shiftInstances(s, x, tz)).filter((x) => x.date <= d || x.start - ms <= 2 * 3600000);
  return list.findLast((x) => ms >= x.start && ms < x.end) ?? list.reduce((a, b) => (Math.abs(a.start - ms) <= Math.abs(b.start - ms) ? a : b));
}
/** True when this person has already checked in and out for their current shift. */
const shiftDone = (s, lastInAt, status, tz) => status === 'off' && !!lastInAt && shiftDateOf(s, Date.parse(lastInAt), tz) === shiftDateOf(s, Date.now(), tz);

/**
 * When this person may check in: from a few minutes before an allotted shift starts until it ends. Days off and approved leave don't count,
 * nor does the shift they already worked (lastInAt = their last check-in). leave is a leaveMap() from two days ago to two weeks ahead.
 * Returns the shift that is open now (or null), and otherwise the next one.
 */
function shiftWindow(s, tz, { early, leave, now = Date.now(), lastInAt = null }) {
  const today = todayIn(tz); const worked = lastInAt ? shiftDateOf(s, Date.parse(lastInAt), tz) : null;
  for (let i = -1; i <= 14; i++) {
    const d = addDays(today, i);
    if (!worksOn(s, d) || leave.get(`${s.id}|${d}`)?.status === 'approved') continue;
    for (const inst of shiftInstances(s, d, tz)) {
      if (now >= inst.end || instanceKey(inst) === worked) continue;
      return now >= inst.start - early * 60000 ? { open: inst, next: null } : { open: null, next: inst };
    }
  }
  return { open: null, next: null };
}
const leaveAround = async (ids) => { const utc = new Date().toISOString().slice(0, 10); return await leaveMap(ids, addDays(utc, -2), addDays(utc, 16)); };
/** "Fri, Dec 18, 9:00 AM to 5:00 PM" */
const instanceText = (x, tz) => `${dayText(x.date)}, ${clockIn(x.start, tz)} to ${clockIn(x.end, tz)}`;
/** Adds .clock to staffBoard rows: what the screens need to show whether check-in is open. The same rules as recordPunch. */
async function addClock(rows) {
  const places = new Map();
  const pids = [...new Set(rows.map((r) => r.property_id))];
  const [leave] = await par([() => leaveAround(rows.map((r) => r.id)), async () => {
    for (const p of await db.prepare(`SELECT id, owner_id, latitude, geo_radius FROM properties WHERE id IN ${inList(pids)}`).all(...pids)) {
      const st = await getRules(p.owner_id);
      places.set(p.id, { early: st.early_checkin_minutes, need_location: st.require_location, location_set: p.latitude != null, radius: p.geo_radius });
    }
  }]);
  for (const r of rows) {
    const { early, ...place } = places.get(r.property_id);
    const w = shiftWindow(r, r.timezone, { early, leave, lastInAt: r.in_at });
    const today = leave.get(`${r.id}|${todayIn(r.timezone)}`);
    const show = (x) => (x ? { text: instanceText(x, r.timezone), opens: new Date(x.start - early * 60000).toISOString() } : null);
    r.clock = { ...place, open: show(w.open), next: show(w.next), on_leave: today?.status === 'approved' ? today.type : null };
  }
  return rows;
}

async function publicUser(u) {
  const [p, s, fresh, settings, rules, codes, must_setup_2fa] = await par([
    () => (u.property_id ? db.prepare('SELECT p.name, p.timezone, p.city, p.type, o.name AS owner_name FROM properties p LEFT JOIN users o ON o.id=p.owner_id WHERE p.id=?').get(u.property_id) : null),
    () => db.prepare('SELECT s.id, s.position, s.phone, (s.photo IS NOT NULL) AS has_photo, s.photo_at, d.name AS department FROM staff s LEFT JOIN departments d ON d.id=s.department_id WHERE s.user_id=?').get(u.id),
    () => db.prepare('SELECT username FROM users WHERE id=?').get(u.id),
    () => getSettings(),
    () => (multiProp(u) ? null : rulesForUser(u)),
    () => (u.totp_enabled ? db.prepare('SELECT COUNT(*) AS c FROM recovery_codes WHERE user_id=? AND used_at IS NULL').get(u.id) : null),
    () => mustSetup2fa(u),
  ]);
  return { id: u.id, name: u.name, username: fresh?.username ?? u.username, email: u.email, role: u.role, property_id: u.property_id,
    property_name: p?.name ?? null, property_city: p?.city ?? null, property_type: p?.type ?? null, timezone: p?.timezone ?? settings.timezone,
    staff_id: s?.id ?? null, position: s?.position ?? null, department: s?.department ?? null, phone: s ? s.phone : (u.phone || ''),
    has_photo: !!s?.has_photo, photo_at: s?.photo_at ?? null,
    company: u.company || '', address: u.address || '',
    permissions: rules ? rules.permissions?.[u.role] ?? {} : null,
    owner_name: p?.owner_name ?? null,
    must_change_password: !!u.must_change_password, default_password: !!u.default_password,
    two_factor: !!u.totp_enabled, two_factor_since: u.totp_enabled ? u.totp_enabled_at : null, must_setup_2fa,
    recovery_codes_left: codes?.c ?? 0 };
}
/** The super admin can require 2-step verification for each kind of account. */
async function mustSetup2fa(u) {
  if (u.totp_enabled) return false;
  const st = await getSettings();
  return (u.role === 'manager' && st.require_2fa_managers) || (u.role === 'employee' && st.require_2fa_employees) || (u.role === 'owner' && st.require_2fa_owners) || (u.role === 'superadmin' && st.require_2fa_admins);
}

/** The properties a person can see: all (super admin), the ones they own (owner), or their own (manager, employee). */
async function scopeIds(user) {
  if (isAdminUser(user)) return (await db.prepare('SELECT id FROM properties').all()).map((r) => r.id);
  if (isOwnerUser(user)) return (await db.prepare('SELECT id FROM properties WHERE owner_id=? ORDER BY name').all(user.id)).map((r) => r.id);
  return user.property_id ? [user.property_id] : [];
}
async function assertProperty(user, pid) {
  if (!multiProp(user) && user.property_id === pid) return; // their own hotel: nothing to look up
  const p = await db.prepare('SELECT owner_id FROM properties WHERE id=?').get(pid);
  if (!p) fail(404, 'Property not found');
  if (isAdminUser(user)) return;
  if (isOwnerUser(user) ? p.owner_id !== user.id : user.property_id !== pid) fail(403, 'You do not have access to this property');
}
/** SQL (and its arguments) that limits audit entries to the level below a user:
 *  super admin -> what owners did; owner -> what the managers at their hotels did; manager -> their own actions. */
function auditScope(user, col = 'a.user_id') {
  if (isAdminUser(user)) return { sql: `${col} IN (SELECT id FROM users WHERE role='owner')`, args: [] };
  if (isOwnerUser(user)) return { sql: `${col} IN (SELECT id FROM users WHERE role<>'employee' AND property_id IN (SELECT id FROM properties WHERE owner_id=?))`, args: [user.id] };
  return { sql: `${col}=?`, args: [user.id] };
}
async function propsFromQuery(user, q) {
  const pid = q.get('property_id');
  if (pid) { const id = Number(pid); await assertProperty(user, id); return [id]; }
  return await scopeIds(user);
}
/**
 * A staff member the user may see. Someone shared from another of the owner's hotels (staff_assignments) is visible to the
 * manager of the hotel they are assigned to: that manager can record their attendance (opts.work) but not edit their record.
 * With opts.work the row's property_id / timezone / department / position are those of the hotel where they work today.
 */
async function staffInScope(user, id, opts = {}) {
  const s = await db.prepare('SELECT s.*, p.timezone, p.name AS property_name FROM staff s JOIN properties p ON p.id=s.property_id WHERE s.id=?').get(id);
  if (!s) fail(404, 'Staff member not found');
  if (user.role === 'manager' && s.property_id !== user.property_id) {
    const a = await db.prepare('SELECT a.*, p.timezone, p.name AS property_name FROM staff_assignments a JOIN properties p ON p.id=a.property_id WHERE a.staff_id=? AND a.property_id=? AND a.active=1')
      .get(s.id, user.property_id);
    if (!a || !(opts.work || opts.read)) fail(403, a ? `${s.name} belongs to ${s.property_name}. Only their own hotel's manager can change their record.` : 'You do not have access to this property');
    return { ...s, home_property_id: s.property_id, home_property_name: s.property_name, assigned: true,
      property_id: a.property_id, timezone: a.timezone, property_name: a.property_name, department_id: a.department_id, position: a.position || s.position };
  }
  await assertProperty(user, s.property_id);
  return s;
}
/** Pay data is visible to super admins and owners only. */
function stripPay(user, row) { if (!seesPay(user)) delete row.hourly_rate; return row; }

// --------------------------------------------------------- login rate limit
// 5 failures within 15 minutes lock that key for 15 minutes. Kept in the database (login_attempts) so every server
// instance sees the same count; rows whose lock has ended and whose failures are too old are removed by the daily job.
const LOCK_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
async function checkLock(key) {
  const a = await db.prepare('SELECT locked_until FROM login_attempts WHERE key=?').get(key);
  if (a && a.locked_until > Date.now()) fail(429, `Too many failed attempts. Try again in ${Math.ceil((a.locked_until - Date.now()) / 60000)} min.`);
}
async function registerFail(key) {
  const now = Date.now();
  // one statement, so two failures at the same moment are both counted; failures older than 15 minutes no longer count
  await db.prepare(`INSERT INTO login_attempts (key, count, first_at, locked_until) VALUES (?, 1, ?, 0)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN login_attempts.locked_until <= excluded.first_at AND excluded.first_at - login_attempts.first_at > ? THEN 1 ELSE login_attempts.count + 1 END,
      first_at = CASE WHEN login_attempts.locked_until <= excluded.first_at AND excluded.first_at - login_attempts.first_at > ? THEN excluded.first_at ELSE login_attempts.first_at END`)
    .run(key, now, LOCK_MS, LOCK_MS);
  await db.prepare('UPDATE login_attempts SET locked_until=?, count=0, first_at=? WHERE key=? AND count>=?').run(now + LOCK_MS, now, key, MAX_FAILS);
}
const clearFails = (key) => db.prepare('DELETE FROM login_attempts WHERE key=?').run(key);
/** Drops entries whose lock has ended and whose failures are too old to count. */
const pruneAttempts = (now = Date.now()) => db.prepare('DELETE FROM login_attempts WHERE locked_until <= ? AND first_at < ?').run(now, now - LOCK_MS);

// --------------------------------------------------------------- sessions
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
async function createSession(res, userId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const [ttl] = await par([sessionTtlMs, () => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())]);
  const now = new Date().toISOString();
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at, ip, user_agent, last_seen) VALUES (?,?,?,?,?,?,?)')
    .run(sha256(token), userId, Date.now() + ttl, now, req ? clientIp(req) : '', String(req?.headers?.['user-agent'] || '').slice(0, 300), now);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttl / 1000}${SECURE_COOKIE ? '; Secure' : ''}`);
}
async function readSession(req) {
  const m = /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,})/.exec(req.headers.cookie || '');
  if (!m) return null;
  // accounts at a deactivated property, or at a property whose owner is disabled, are signed out as well.
  // An employee can only use the app while their staff record is active.
  const u = await db.prepare(`SELECT u.*, s.token_hash, s.last_seen AS session_seen, p.owner_id AS hotel_owner_id FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN properties p ON p.id=u.property_id
    LEFT JOIN users o ON o.id=p.owner_id
    WHERE s.token_hash=? AND s.expires_at > ? AND u.active=1 AND (u.role<>'employee' OR EXISTS (SELECT 1 FROM staff st WHERE st.user_id=u.id AND st.active=1)) AND (u.property_id IS NULL OR (p.active=1 AND (p.owner_id IS NULL OR o.active=1)))`).get(sha256(m[1]), Date.now()) || null;
  return u;
}

/** "Last active" for the session list, written at most once a minute. */
async function touchSession(u) {
  if (u.session_seen && Date.now() - Date.parse(u.session_seen) <= 60000) return;
  await db.prepare('UPDATE sessions SET last_seen=? WHERE token_hash=?').run(new Date().toISOString(), u.token_hash);
}

// ------------------------------------------------------------------ router
const routes = [];
function route(method, pattern, roles, handler, { bodyLimit } = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '(\\d+)'; }) + '$');
  routes.push({ method, re, keys, roles, handler, bodyLimit });
}
const ANY = 'any';
// The super admin runs the platform and its owners. Everything inside a hotel (managers, employees, attendance,
// shifts, breaks, leave) belongs to that hotel's owner and manager, so those routes never include the super admin.
const ADMIN = ['superadmin'];
const OWNER = ['owner'];
const MULTI = ['superadmin', 'owner'];            // properties, accounts, announcements, audit, analytics
const MGMT = ['owner', 'manager'];                // read access inside hotels: owners (their hotels) and managers (their hotel)
const MANAGER = ['manager'];                      // day-to-day hotel operations are run by the hotel's manager
const EMPLOYEE = ['employee'];                    // only ever their own record
const NOT_EMPLOYEE = ['superadmin', 'owner', 'manager'];

// ================================================================== AUTH
route('POST', '/api/auth/login', null, async ({ body, ip, res, req }) => {
  const username = str(body.username, 120).toLowerCase();
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  if (!username || !password) fail(400, 'Username and password are required');
  const key = `${ip}|${username}`;
  const [, user] = await par([() => checkLock(key), () => db.prepare('SELECT * FROM users WHERE username=?').get(username)]);
  const ok = verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok || !user.active) {
    await registerFail(key);
    await audit(user?.id, 'auth.login_failed', username, ip);
    fail(401, 'Invalid username or password');
  }
  if (user.property_id && !(await db.prepare('SELECT active FROM properties WHERE id=?').get(user.property_id))?.active) {
    await audit(user.id, 'auth.login_blocked', 'property deactivated', ip);
    fail(403, 'This property has been deactivated. Contact the owner.');
  }
  if (user.property_id && await db.prepare('SELECT 1 FROM properties p JOIN users o ON o.id=p.owner_id WHERE p.id=? AND o.active=0').get(user.property_id)) {
    await audit(user.id, 'auth.login_blocked', 'owner account disabled', ip);
    fail(403, "This property's owner account is disabled. Contact ShiftDesk support.");
  }
  if (user.role === 'employee' && !await db.prepare('SELECT 1 FROM staff WHERE user_id=? AND active=1').get(user.id)) {
    await audit(user.id, 'auth.login_blocked', 'staff record not active', ip);
    fail(403, 'Your staff record is not active. Ask your manager.');
  }
  if (user.totp_enabled) {
    // Password is right; a session is only created once the authenticator code checks out.
    const ticket = crypto.randomBytes(32).toString('base64url');
    await db.prepare('DELETE FROM pending_2fa WHERE expires_at < ?').run(Date.now());
    await db.prepare('INSERT INTO pending_2fa (ticket_hash, user_id, lock_key, expires_at) VALUES (?,?,?,?)').run(sha256(ticket), user.id, key, Date.now() + 5 * 60 * 1000);
    await audit(user.id, 'auth.password_ok_2fa_pending', '', ip);
    return { two_factor: true, ticket };
  }
  await clearFails(key);
  return await finishLogin(res, user, ip, '', req);
});

/** Everything the page needs to start, in one answer: the person, the rules, their hotels and the fixed lists. */
async function startData(user) {
  const [u, settings, props] = await par([() => publicUser(user), () => rulesForUser(user), () => propertiesFor(user)]);
  // nothing from the hotels until they have chosen their own password and set up the 2-step verification they need
  return { user: u, settings, meta: META, props: u.must_change_password || u.must_setup_2fa ? [] : props };
}
async function finishLogin(res, user, ip, how, req) {
  const [data] = await par([() => startData(user), () => createSession(res, user.id, req),
    () => db.prepare('UPDATE users SET last_login=? WHERE id=?').run(new Date().toISOString(), user.id), () => audit(user.id, 'auth.login', how, ip)]);
  return data;
}

// ------------------------------------------------- 2-step verification (TOTP)
// Step 2 of a 2-step sign-in waits in the pending_2fa table (ticket stored hashed, 5 minutes, 5 tries).
const dropTicket = (h) => db.prepare('DELETE FROM pending_2fa WHERE ticket_hash=?').run(h);
/** All a manager can reach while the owner requires 2-step verification and it is not set up yet. */
const SETUP_2FA_ALLOWED = new Set(['GET /api/me', 'GET /api/meta', 'POST /api/me/2fa/setup', 'POST /api/me/2fa/enable', 'POST /api/me/password', 'POST /api/auth/logout', 'GET /api/notifications']);
const PASSWORD_CHANGE_ALLOWED = new Set(['GET /api/me', 'GET /api/meta', 'POST /api/me/password', 'POST /api/auth/logout', 'POST /api/me/2fa/setup', 'POST /api/me/2fa/enable']);
const MAX_CODE_TRIES = 5;

route('POST', '/api/auth/2fa', null, async ({ body, ip, res, req }) => {
  const h = sha256(String(body.ticket ?? ''));
  const t = await db.prepare('SELECT user_id, lock_key, expires_at, tries FROM pending_2fa WHERE ticket_hash=?').get(h);
  if (!t || t.expires_at < Date.now()) { await dropTicket(h); fail(401, 'Your sign-in timed out. Enter your username and password again.'); }
  await checkLock(t.lock_key);
  const user = await db.prepare('SELECT * FROM users WHERE id=?').get(t.user_id);
  if (!user?.active || !user.totp_enabled) { await dropTicket(h); fail(401, 'Please sign in again.'); }
  // a 6-digit code from the app, or one of the one-time recovery codes (e.g. a lost phone)
  const recovery = await useRecoveryCode(user.id, body.code);
  const step = recovery ? user.totp_last_step : verifyTotp(user.totp_secret, body.code, user.totp_last_step);
  if (step == null) {
    const tries = (await db.prepare('UPDATE pending_2fa SET tries=tries+1 WHERE ticket_hash=? RETURNING tries').get(h))?.tries ?? MAX_CODE_TRIES;
    await registerFail(t.lock_key);
    await audit(user.id, 'auth.2fa_failed', `attempt ${tries}`, ip);
    if (tries >= MAX_CODE_TRIES) { await dropTicket(h); fail(401, 'Too many wrong codes. Enter your username and password again.'); }
    fail(401, 'That code is not right. Enter the current 6-digit code from your authenticator app, or an unused recovery code.');
  }
  // the ticket can be used once: a second request with the same ticket finds nothing to delete
  if (!(await dropTicket(h)).changes) fail(401, 'Your sign-in timed out. Enter your username and password again.');
  await clearFails(t.lock_key);
  // a code can be used once, even by two requests arriving at the same moment
  if (!recovery && !(await db.prepare('UPDATE users SET totp_last_step=? WHERE id=? AND totp_last_step<?').run(step, user.id, step)).changes) {
    fail(401, 'That code has just been used. Wait for the next code in your authenticator app.');
  }
  if (recovery) await audit(user.id, 'user.recovery_code_used', `${recovery} left`, ip);
  return await finishLogin(res, user, ip, recovery ? 'recovery code' : '2-step verified', req);
});

// ---------- recovery codes: 10 one-time codes shown once when 2-step verification is turned on
const RECOVERY_RE = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/;
const normCode = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
async function newRecoveryCodes(userId) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = Array.from({ length: 10 }, () => { const b = crypto.randomBytes(8); const s = [...b].map((x) => abc[x % abc.length]).join(''); return `${s.slice(0, 4)}-${s.slice(4)}`; });
  await db.prepare('DELETE FROM recovery_codes WHERE user_id=?').run(userId);
  const ins = db.prepare('INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES (?,?,?)');
  for (const c of codes) await ins.run(userId, sha256(`${userId}:${normCode(c)}`), new Date().toISOString());
  return codes;
}
/** Uses up a recovery code. Returns how many are left (as a string), or null when the code is not a valid unused one. */
async function useRecoveryCode(userId, code) {
  if (!RECOVERY_RE.test(String(code ?? '').trim().toUpperCase())) return null;
  const r = await db.prepare('UPDATE recovery_codes SET used_at=? WHERE user_id=? AND code_hash=? AND used_at IS NULL').run(new Date().toISOString(), userId, sha256(`${userId}:${normCode(code)}`));
  if (!r.changes) return null;
  return String((await db.prepare('SELECT COUNT(*) AS c FROM recovery_codes WHERE user_id=? AND used_at IS NULL').get(userId)).c);
}
const clearTwoFactor = async (id) => {
  await db.prepare('UPDATE users SET totp_secret=NULL, totp_pending=NULL, totp_enabled=0, totp_last_step=0, totp_enabled_at=NULL WHERE id=?').run(id);
  await db.prepare('DELETE FROM recovery_codes WHERE user_id=?').run(id);
};

route('POST', '/api/me/2fa/recovery-codes', ANY, async ({ user, body, ip }) => {
  if (!user.totp_enabled) fail(400, 'Turn on 2-step verification first');
  if (!verifyPassword(String(body.password ?? ''), user.password_hash)) fail(400, 'Your password is incorrect');
  const step = verifyTotp(user.totp_secret, body.code, user.totp_last_step);
  if (step == null) fail(400, 'That code is not right. Enter the current 6-digit code from your authenticator app.');
  await db.prepare('UPDATE users SET totp_last_step=? WHERE id=?').run(step, user.id);
  const codes = await newRecoveryCodes(user.id);
  await audit(user.id, 'user.recovery_codes_created', '10 new codes; the old ones no longer work', ip);
  return { codes };
});

// ---------- where you are signed in
route('GET', '/api/me/sessions', ANY, async ({ user }) => (await db.prepare('SELECT id, token_hash, ip, user_agent, created_at, last_seen FROM sessions WHERE user_id=? AND expires_at > ? ORDER BY COALESCE(last_seen, created_at) DESC')
  .all(user.id, Date.now())).map(({ token_hash, ...r }) => ({ ...r, current: token_hash === user.token_hash })));
route('POST', '/api/me/sessions/:id/revoke', ANY, async ({ user, params, ip }) => {
  const s = await db.prepare('SELECT id, token_hash FROM sessions WHERE id=? AND user_id=?').get(params.id, user.id) || fail(404, 'That session has already ended');
  if (s.token_hash === user.token_hash) fail(400, 'This is the device you are using now. Use Sign out instead.');
  await db.prepare('DELETE FROM sessions WHERE id=?').run(s.id);
  await audit(user.id, 'auth.session_revoked', `session #${s.id}`, ip);
  return { ok: true };
});
route('POST', '/api/me/sessions/revoke-others', ANY, async ({ user, ip }) => {
  const r = await db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, user.token_hash);
  await audit(user.id, 'auth.sessions_revoked', `${r.changes} other device(s) signed out`, ip);
  return { ok: true, signed_out: r.changes };
});

route('POST', '/api/me/2fa/setup', ANY, async ({ user }) => {
  if (user.totp_enabled) fail(400, '2-step verification is already on');
  const secret = generateSecret();
  await db.prepare('UPDATE users SET totp_pending=? WHERE id=?').run(encryptSecret(secret), user.id);
  const issuer = 'ShiftDesk';
  const account = (await db.prepare('SELECT username FROM users WHERE id=?').get(user.id)).username;
  return { secret, account, issuer, uri: otpauthUri(secret, account, issuer) };
});

route('POST', '/api/me/2fa/enable', ANY, async ({ user, body, ip }) => {
  if (user.totp_enabled) fail(400, '2-step verification is already on');
  if (!user.totp_pending) fail(400, 'Start the setup again');
  const step = verifyTotp(user.totp_pending, body.code, 0);
  if (step == null) fail(400, "That code didn't match. Enter the newest 6-digit code shown in the app for ShiftDesk. If it still fails, check your phone's clock is set automatically.");
  const now = new Date().toISOString();
  await db.prepare('UPDATE users SET totp_secret=totp_pending, totp_pending=NULL, totp_enabled=1, totp_last_step=?, totp_enabled_at=? WHERE id=?').run(step, now, user.id);
  await db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, user.token_hash); // sign out other devices
  const codes = await newRecoveryCodes(user.id);
  await audit(user.id, 'user.2fa_enabled', '', ip);
  return { user: await publicUser({ ...user, totp_enabled: 1, totp_enabled_at: now }), recovery_codes: codes };
});

route('POST', '/api/me/2fa/disable', ANY, async ({ user, body, ip }) => {
  if (!user.totp_enabled) fail(400, '2-step verification is already off');
  if (await mustSetup2fa({ ...user, totp_enabled: 0 })) fail(403, `2-step verification is required for every ${user.role === 'superadmin' ? 'super admin' : user.role}, so it cannot be turned off.`);
  const key = `reauth|${user.id}`;
  await checkLock(key);
  if (!verifyPassword(String(body.password ?? ''), user.password_hash)) { await registerFail(key); fail(400, 'Your password is incorrect'); }
  const step = verifyTotp(user.totp_secret, body.code, user.totp_last_step);
  if (step == null) { await registerFail(key); fail(400, 'That code is not right. Enter the current 6-digit code from your authenticator app.'); }
  await clearFails(key);
  await clearTwoFactor(user.id);
  await audit(user.id, 'user.2fa_disabled', 'self', ip);
  return { user: await publicUser({ ...user, totp_enabled: 0 }) };
});

route('POST', '/api/auth/logout', ANY, async ({ user, res, ip }) => {
  await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(user.token_hash);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  await audit(user.id, 'auth.logout', '', ip);
  return { ok: true };
});

route('GET', '/api/me', ANY, async ({ user }) => await startData(user));

// an employee's name is kept by their manager; their contact details are saved with PUT /api/me/details
route('PUT', '/api/me', NOT_EMPLOYEE, async ({ user, body, ip }) => {
  const name = need(str(body.name, 80), 'Name');
  const email = str(body.email, 120).toLowerCase();
  if (email && !EMAIL.test(email)) fail(400, 'Enter a valid email address');
  const phone = str(body.phone, 40);
  if (user.role === 'manager' && !phone) fail(400, 'Enter your contact number');
  if (phone && !phoneOk(phone)) fail(400, 'Enter a valid contact number, e.g. (305) 555-0123');
  const username = await tx(async () => {
    await db.prepare('UPDATE users SET name=?, email=?, phone=? WHERE id=?').run(name, email, phone, user.id);
    await db.prepare('UPDATE staff SET name=?, email=?, phone=? WHERE user_id=?').run(name, email, phone, user.id);
    return await syncUsername(user.id);
  });
  await audit(user.id, 'user.profile_updated', `${name} <${email}>${username !== user.username ? ` username -> ${username}` : ''}`, ip);
  return { user: await publicUser({ ...user, name, email, phone, username }), username_changed: username !== user.username };
});

/** Your own recent sign-ins and security events, newest first. */
route('GET', '/api/me/activity', ANY, async ({ user }) => await db.prepare(`SELECT action, details, ip, at FROM audit
  WHERE user_id=? AND (action LIKE 'auth.%' OR action LIKE 'user.2fa%' OR action='user.password_changed') ORDER BY id DESC LIMIT 15`).all(user.id));

route('POST', '/api/me/password', ANY, async ({ user, body, ip }) => {
  // Someone who got hold of a signed-in session cannot guess the password here without limit.
  const key = `reauth|${user.id}`;
  await checkLock(key);
  if (!verifyPassword(String(body.current ?? ''), user.password_hash)) {
    await registerFail(key);
    await audit(user.id, 'auth.reauth_failed', 'change password', ip);
    fail(400, 'Current password is incorrect');
  }
  await clearFails(key);
  if (!passwordOk(body.next)) fail(400, PASSWORD_RULE);
  await db.prepare('UPDATE users SET password_hash=?, must_change_password=0, default_password=0 WHERE id=?').run(hashPassword(body.next), user.id);
  await db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, user.token_hash);
  await audit(user.id, 'user.password_changed', 'self', ip);
  return { ok: true };
});

// ============================================================== SETTINGS
route('GET', '/api/settings', ANY, async ({ user }) => await rulesForUser(user));
/** Platform settings (super admin): branding, regional default and security policies. Attendance rules belong to each owner. */
route('PUT', '/api/settings', ADMIN, async ({ user, body, ip }) => {
  const int = (v, label, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be ${min}-${max}`); return n; };
  const v = {
    platform_name: need(str(body.platform_name, 40), 'Platform name'),
    company_name: need(str(body.company_name, 80), 'Company name'),
    timezone: isValidTz(str(body.timezone, 60)) ? str(body.timezone, 60) : fail(400, 'Invalid time zone'),
    require_2fa_owners: body.require_2fa_owners === true,
    require_2fa_managers: body.require_2fa_managers === true,
    require_2fa_employees: body.require_2fa_employees === true,
    require_2fa_admins: body.require_2fa_admins === true,
    session_hours: int(body.session_hours, 'Session length', 1, 24),
  };
  if (v.require_2fa_admins && !user.totp_enabled) fail(400, 'Turn on 2-step verification for your own account (My Profile) before requiring it for every super admin');
  await saveSettings(v);
  await audit(user.id, 'settings.updated', JSON.stringify(v).slice(0, 400), ip);
  return await getSettings();
});
/** An owner's own settings: attendance rules, break allowances and what their managers and employees may do. */
route('GET', '/api/owner/settings', OWNER, async ({ user }) => {
  const r = await getRules(user.id);
  return { rules: r, permissions: Object.fromEntries(Object.entries(PERMISSIONS).map(([role, list]) => [role, list.map(([key, label, description]) => ({ key, label, description, on: !!r.permissions[role][key] }))])) };
});
route('PUT', '/api/owner/settings', OWNER, async ({ user, body, ip }) => {
  const int = (v, label, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be ${min}-${max}`); return n; };
  const cur = await getRules(user.id);
  const permissions = structuredClone(cur.permissions);
  for (const role of Object.keys(PERMISSIONS)) for (const [key] of PERMISSIONS[role]) if (typeof body.permissions?.[role]?.[key] === 'boolean') permissions[role][key] = body.permissions[role][key];
  const v = {
    grace_minutes: int(body.grace_minutes, 'Grace period', 0, 120),
    overtime_hours: int(body.overtime_hours, 'Overtime threshold', 4, 16),
    no_show_minutes: int(body.no_show_minutes, 'No-show alert', 5, 240),
    missing_checkout_minutes: int(body.missing_checkout_minutes, 'Missing check-out alert', 5, 480),
    early_checkin_minutes: body.early_checkin_minutes === undefined ? cur.early_checkin_minutes : int(body.early_checkin_minutes, 'Early check-in', 0, 120),
    require_location: typeof body.require_location === 'boolean' ? body.require_location : cur.require_location,
    break_limits: Object.fromEntries(BREAK_REASONS.map((r) => [r, int(body.break_limits?.[r], `${r} limit`, 5, 120)])),
    paid_breaks: Array.isArray(body.paid_breaks) ? BREAK_REASONS.filter((r) => body.paid_breaks.includes(r)) : cur.paid_breaks,
    permissions,
  };
  await saveRules(user.id, v);
  await audit(user.id, 'settings.owner_updated', `grace ${v.grace_minutes} min, overtime ${v.overtime_hours} h, check-in opens ${v.early_checkin_minutes} min early, location check ${v.require_location ? 'on' : 'OFF'}`, ip);
  return { settings: await getRules(user.id) };
});

// ============================================================ PROPERTIES
async function propertiesFor(user) {
  const ids = await scopeIds(user);
  const rows = await db.prepare(`SELECT p.*,
      (SELECT COUNT(*) FROM staff s WHERE s.property_id=p.id AND s.active=1) AS staff_count,
      (SELECT string_agg(u.name, ', ' ORDER BY u.id) FROM users u WHERE u.property_id=p.id AND u.role='manager' AND u.active=1) AS managers,
      o.name AS owner_name, o.company AS owner_company, o.active AS owner_active
    FROM properties p LEFT JOIN users o ON o.id=p.owner_id
    WHERE p.id IN ${inList(ids)} ORDER BY p.name`).all(...ids);
  // the super admin sees the hotel itself, not the people who work there
  if (isAdminUser(user)) for (const r of rows) { delete r.managers; delete r.staff_count; }
  // an employee sees their hotel's name, address, front desk number and manager
  if (user.role === 'employee') return rows.map(({ id, name, type, address, city, phone, timezone, active, managers }) => ({ id, name, type, address, city, phone, timezone, active, managers }));
  return rows;
}
route('GET', '/api/properties', ANY, async ({ user }) => await propertiesFor(user));
/** A manager whose owner allows it (property_edit) keeps the hotel's front-desk phone and address up to date. */
route('PUT', '/api/properties/:id/details', MANAGER, async ({ user, body, params, ip }) => {
  if (params.id !== user.property_id) fail(403, 'You can only edit your own hotel');
  await needPerm(user, 'property_edit', 'editing hotel details');
  const phone = str(body.phone, 40); const address = str(body.address, 160); const city = str(body.city, 80);
  if (phone && !phoneOk(phone)) fail(400, 'Enter a valid phone number, e.g. (305) 555-0100');
  if (!address) fail(400, 'Address is required');
  await db.prepare('UPDATE properties SET phone=?, address=?, city=? WHERE id=?').run(phone, address, city || (await db.prepare('SELECT city FROM properties WHERE id=?').get(params.id)).city, params.id);
  await audit(user.id, 'property.details_updated', `#${params.id} phone ${phone || '-'}, ${address}`, ip, params.id);
  return { ok: true };
});
async function saveLocation(id, v) {
  if (v.latitude !== undefined) await db.prepare('UPDATE properties SET latitude=?, longitude=? WHERE id=?').run(v.latitude, v.longitude, id);
  if (v.geo_radius !== undefined) await db.prepare('UPDATE properties SET geo_radius=? WHERE id=?').run(v.geo_radius, id);
}
async function propertyInput(body) {
  const v = {
    name: need(str(body.name, 80), 'Property name'),
    type: PROPERTY_TYPES.includes(body.type) ? body.type : fail(400, 'Invalid property type'),
    address: str(body.address, 160), city: str(body.city, 80), phone: str(body.phone, 40),
    timezone: str(body.timezone, 60) || (await getSettings()).timezone,
  };
  if (!isValidTz(v.timezone)) fail(400, 'Invalid time zone');
  // the hotel's position and permitted radius for check-in; left out = unchanged
  if (body.latitude !== undefined || body.longitude !== undefined) {
    const blank = (x) => x === null || x === undefined || x === '';
    if (blank(body.latitude) !== blank(body.longitude)) fail(400, 'Enter both latitude and longitude');
    const num = (x, max, label) => { if (blank(x)) return null; const n = Number(x); if (!Number.isFinite(n) || Math.abs(n) > max) fail(400, `${label} must be between -${max} and ${max}`); return n; };
    v.latitude = num(body.latitude, 90, 'Latitude'); v.longitude = num(body.longitude, 180, 'Longitude');
  }
  if (body.geo_radius !== undefined) {
    v.geo_radius = Number(body.geo_radius);
    if (!Number.isInteger(v.geo_radius) || v.geo_radius < RADIUS_MIN || v.geo_radius > RADIUS_MAX) fail(400, `The permitted distance must be ${RADIUS_MIN}-${RADIUS_MAX} metres`);
  }
  return v;
}
/** Owner of a new or edited property: an owner always registers properties for themselves; the super admin chooses (or leaves it empty). */
async function ownerFor(user, body, current = null) {
  if (isOwnerUser(user)) return user.id;
  if (body.owner_id === undefined) return current;
  if (body.owner_id === '' || body.owner_id === null) return null;
  const o = await db.prepare("SELECT id FROM users WHERE id=? AND role='owner'").get(Number(body.owner_id));
  return o ? o.id : fail(400, 'Choose an owner from the list');
}
route('POST', '/api/properties', MULTI, async ({ user, body, ip }) => {
  const v = await propertyInput(body);
  const ownerId = await ownerFor(user, body);
  const id = await tx(async () => {
    const pid = Number((await db.prepare('INSERT INTO properties (name,type,address,city,phone,timezone,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(v.name, v.type, v.address, v.city, v.phone, v.timezone, ownerId, new Date().toISOString())).lastInsertRowid);
    await saveLocation(pid, v);
    await createDefaultDepartments(pid);
    return pid;
  });
  await audit(user.id, 'property.created', `#${id} ${v.name}`, ip, id);
  return { id };
});
route('PUT', '/api/properties/:id', MULTI, async ({ user, body, params, ip }) => {
  await assertProperty(user, params.id);
  const v = await propertyInput(body);
  const before = await db.prepare('SELECT name, active, owner_id, latitude, longitude, geo_radius FROM properties WHERE id=?').get(params.id);
  const active = body.active === undefined ? before.active : asBool(body.active);
  const ownerId = await ownerFor(user, body, before.owner_id);
  await tx(async () => {
    await db.prepare('UPDATE properties SET name=?,type=?,address=?,city=?,phone=?,timezone=?,active=?,owner_id=? WHERE id=?')
      .run(v.name, v.type, v.address, v.city, v.phone, v.timezone, active, ownerId, params.id);
    await saveLocation(params.id, v);
    if (!active) await db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE property_id=?)').run(params.id);
    // usernames contain the property name
    if (before.name !== v.name) for (const u of await db.prepare('SELECT id FROM users WHERE property_id=?').all(params.id)) await syncUsername(u.id);
  });
  const place = { latitude: before.latitude, longitude: before.longitude, geo_radius: before.geo_radius, ...Object.fromEntries(['latitude', 'longitude', 'geo_radius'].filter((k) => v[k] !== undefined).map((k) => [k, v[k]])) };
  if (['latitude', 'longitude', 'geo_radius'].some((k) => place[k] !== before[k])) await audit(user.id, 'property.location_updated', `${v.name}: ${place.latitude == null ? 'no location' : `${place.latitude}, ${place.longitude}`}, within ${place.geo_radius} m`, ip, params.id);
  await audit(user.id, 'property.updated', `#${params.id} ${v.name}${before.active !== active ? (active ? ' (activated)' : ' (deactivated)') : ''}${before.owner_id !== ownerId ? ` owner -> ${ownerId ? `#${ownerId}` : 'none'}` : ''}`, ip, params.id);
  return { ok: true };
});
/** Activate / deactivate a property. Deactivating signs out its managers and employees and blocks their sign-in. */
route('POST', '/api/properties/:id/active', MULTI, async ({ user, body, params, ip }) => {
  await assertProperty(user, params.id);
  const p = await db.prepare('SELECT name FROM properties WHERE id=?').get(params.id);
  const active = asBool(body.active);
  await tx(async () => {
    await db.prepare('UPDATE properties SET active=? WHERE id=?').run(active, params.id);
    if (!active) await db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE property_id=?)').run(params.id);
  });
  await audit(user.id, active ? 'property.activated' : 'property.deactivated', `#${params.id} ${p.name}`, ip, params.id);
  return { ok: true };
});

// ================================================================= USERS
/** The super admin sees other super admin accounts (owners have their own page); an owner sees the managers of their own properties.
 *  Employee accounts are managed from their staff profile. */
route('GET', '/api/users', MULTI, async ({ user }) => {
  const ids = await scopeIds(user);
  return await db.prepare(`SELECT u.id,u.name,u.username,u.email,u.role,u.property_id,u.active,u.last_login,u.created_at,u.default_password,
    u.totp_enabled, u.totp_enabled_at,
    p.name AS property_name, p.city AS property_city, p.active AS property_active, o.name AS owner_name, o.company AS owner_company,
    (SELECT COUNT(*) FROM events e WHERE e.recorded_by=u.id AND e.at >= ?) AS punches_24h
    FROM users u LEFT JOIN properties p ON p.id=u.property_id LEFT JOIN users o ON o.id=p.owner_id
    WHERE ${isAdminUser(user) ? "u.role='superadmin'" : `u.role='manager' AND u.property_id IN ${inList(ids)}`}
    ORDER BY (u.role='superadmin') DESC, p.name NULLS FIRST, u.name`).all(new Date(Date.now() - 864e5).toISOString(), ...(isAdminUser(user) ? [] : ids));
});

/** A super admin manages super admin and owner accounts; an owner only the managers at their own properties. */
async function accountInScope(user, id) {
  const target = await db.prepare('SELECT * FROM users WHERE id=?').get(id) || fail(404, 'User not found');
  if (isAdminUser(user)) { if (!['superadmin', 'owner'].includes(target.role)) fail(404, 'User not found'); return target; }
  if (target.role !== 'manager' || !(await scopeIds(user)).includes(target.property_id)) fail(404, 'User not found');
  return target;
}
async function userInput(body, user) {
  const v = {
    name: need(str(body.name, 80), 'Name'),
    email: str(body.email, 120).toLowerCase(),
    role: (isAdminUser(user) ? ['superadmin'] : ['manager']).includes(body.role) ? body.role : fail(400, 'Invalid role'),
    property_id: body.property_id ? Number(body.property_id) : null,
  };
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (v.role === 'manager') {
    if (!v.property_id || !await db.prepare('SELECT 1 FROM properties WHERE id=?').get(v.property_id)) fail(400, 'Managers must be assigned to a property');
    await assertProperty(user, v.property_id);
  } else v.property_id = null;
  return v;
}
const managementDept = async (pid) => (await db.prepare("SELECT id FROM departments WHERE property_id=? AND name='Management'").get(pid))?.id ?? null;
route('POST', '/api/users', MULTI, async ({ user, body, ip }) => {
  const v = await userInput(body, user);
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  const shiftStart = HHMM.test(body.shift_start) ? body.shift_start : '09:00';
  const shiftEnd = HHMM.test(body.shift_end) ? body.shift_end : '17:00';
  const id = await tx(async () => {
    const now = new Date().toISOString();
    const uid = Number((await db.prepare('INSERT INTO users (name,email,password_hash,role,property_id,must_change_password,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(v.name, v.email, hashPassword(body.password), v.role, v.property_id, asBool(body.must_change_password), now)).lastInsertRowid);
    if (v.role === 'manager') {
      await db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,phone,shift_start,shift_end,work_days,hire_date,department_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(v.property_id, uid, v.name, 'Property Manager', v.email, str(body.phone, 40), shiftStart, shiftEnd, '1,2,3,4,5', now.slice(0, 10), await managementDept(v.property_id), now);
    }
    return uid;
  });
  const username = await syncUsername(id);
  await audit(user.id, 'user.created', `#${id} ${username} (${v.role})`, ip, v.property_id);
  if (v.role === 'manager') await notifyShift(await db.prepare('SELECT s.*, p.timezone FROM staff s JOIN properties p ON p.id=s.property_id WHERE s.user_id=?').get(id), { title: `Your shift, from ${user.name}` });
  return { id, username };
});
route('PUT', '/api/users/:id', MULTI, async ({ user, body, params, ip }) => {
  const target = await accountInScope(user, params.id);
  if (target.role === 'owner') fail(400, 'Owner accounts are managed from the Owners page');
  const v = await userInput(body, user);
  const active = body.active === undefined ? target.active : asBool(body.active);
  if (target.id === user.id && (v.role !== 'superadmin' || !active)) fail(400, 'You cannot demote or deactivate your own account');
  const username = await tx(async () => {
    await db.prepare('UPDATE users SET name=?,email=?,role=?,property_id=?,active=? WHERE id=?').run(v.name, v.email, v.role, v.property_id, active, target.id);
    const linked = await db.prepare('SELECT id, property_id FROM staff WHERE user_id=?').get(target.id);
    if (v.role === 'manager') {
      // a manager who moves to another property joins that property's Management department
      if (linked) await db.prepare('UPDATE staff SET name=?, email=?, property_id=?, active=?, department_id=CASE WHEN property_id=? THEN department_id ELSE ? END WHERE id=?')
        .run(v.name, v.email, v.property_id, active, v.property_id, await managementDept(v.property_id), linked.id);
      else await db.prepare('INSERT INTO staff (property_id,user_id,name,position,email,work_days,department_id,created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(v.property_id, target.id, v.name, 'Property Manager', v.email, '1,2,3,4,5', await managementDept(v.property_id), new Date().toISOString());
    } else if (linked) await db.prepare('UPDATE staff SET active=0 WHERE id=?').run(linked.id);
    if (!active) await db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
    return await syncUsername(target.id);
  });
  await audit(user.id, 'user.updated', `#${target.id} ${username} role=${v.role} active=${active}`, ip);
  return { ok: true, username };
});
route('POST', '/api/users/:id/reset-password', MULTI, async ({ user, body, params, ip }) => {
  const target = await accountInScope(user, params.id);
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  await db.prepare('UPDATE users SET password_hash=?, must_change_password=1, default_password=0 WHERE id=?').run(hashPassword(body.password), target.id);
  await db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  await audit(user.id, 'user.password_reset', `#${target.id} ${target.username}`, ip);
  return { ok: true };
});
/** For someone who lost or replaced their phone: turns 2-step off so they can set it up again. */
route('POST', '/api/users/:id/reset-2fa', MULTI, async ({ user, params, ip }) => {
  const target = await accountInScope(user, params.id);
  if (!target.totp_enabled) fail(400, '2-step verification is not on for this account');
  await clearTwoFactor(target.id);
  await db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  await audit(user.id, 'user.2fa_reset', `#${target.id} ${target.username}`, ip);
  return { ok: true };
});

// ================================================================ OWNERS (super admin)
// The super admin sees each owner and the hotels they own - never the managers or employees inside those hotels.
const OWNER_COLS = `u.id, u.name, u.username, u.email, u.company, u.phone, u.address, u.notes, u.active, u.last_login, u.created_at,
  u.default_password, u.must_change_password, u.totp_enabled, u.totp_enabled_at`;
const ownerHotels = async (ownerId) => await db.prepare(`SELECT p.id, p.name, p.type, p.address, p.city, p.phone, p.timezone, p.active, p.created_at, p.owner_id
  FROM properties p WHERE ${ownerId == null ? 'p.owner_id IS NOT NULL' : 'p.owner_id=?'} ORDER BY p.name`).all(...(ownerId == null ? [] : [ownerId]));
/** An owner's subscription: plan price is per hotel per month, so the monthly amount is price x active hotels. */
async function ownerSubscription(ownerId) {
  // every owner's at once: pages that list all owners ask for each of them, and readOnce sends these two only once
  const [subs, counts] = await par([
    () => db.prepare('SELECT s.*, pl.name AS plan_name, pl.price_monthly AS price_per_hotel, pl.max_staff FROM owner_subscriptions s JOIN plans pl ON pl.id=s.plan_id').all(),
    () => db.prepare('SELECT owner_id, COUNT(*) AS c FROM properties WHERE owner_id IS NOT NULL AND active=1 GROUP BY owner_id').all()]);
  const sub = subs.find((x) => x.owner_id === ownerId);
  const hotels = counts.find((x) => x.owner_id === ownerId)?.c ?? 0;
  if (!sub) return { status: null, hotels, monthly: 0 };
  return { ...sub, hotels, monthly: money(sub.price_per_hotel * hotels), billed: ['active', 'past_due'].includes(sub.status) };
}
const invoiceRows = async (where, args) => (await db.prepare(`SELECT i.*, u.name AS owner_name, u.company FROM owner_invoices i JOIN users u ON u.id=i.owner_id
  WHERE ${where} ORDER BY i.issued_on DESC, i.id DESC LIMIT 500`).all(...args))
  .map((i) => ({ ...i, overdue: i.status === 'due' && i.due_on < new Date().toISOString().slice(0, 10) }));
route('GET', '/api/owners', ADMIN, async () => {
  const [owners, hotels] = await par([() => db.prepare(`SELECT ${OWNER_COLS} FROM users u WHERE u.role='owner' ORDER BY u.company, u.name`).all(), () => ownerHotels(null)]);
  return await Promise.all(owners.map(async (o) => {
    const mine = hotels.filter((p) => p.owner_id === o.id);
    const sub = await ownerSubscription(o.id);
    return { ...o, properties: mine.map(({ id, name, city, type, active }) => ({ id, name, city, type, active })),
      active_properties: mine.filter((p) => p.active).length, plan_name: sub.plan_name ?? null, subscription_status: sub.status, monthly: sub.billed ? sub.monthly : 0 };
  }));
});
/** One owner: their details, their hotels, their subscription and invoices, and what they did recently. */
route('GET', '/api/owners/:id', ADMIN, async ({ params }) => {
  const o = await db.prepare(`SELECT ${OWNER_COLS} FROM users u WHERE u.id=? AND u.role='owner'`).get(params.id) || fail(404, 'Owner not found');
  const [hotels, subscription, invoices, activity] = await par([() => ownerHotels(o.id), () => ownerSubscription(o.id), () => invoiceRows('i.owner_id=?', [o.id]),
    () => db.prepare(`SELECT action, details, at FROM audit WHERE user_id=? AND action NOT IN ('auth.logout','auth.password_ok_2fa_pending') ORDER BY id DESC LIMIT 10`).all(o.id)]);
  return { owner: o, hotels, subscription, invoices: invoices.slice(0, 12), activity };
});
async function ownerInput(body) {
  const v = {
    name: need(str(body.name, 80), 'Owner name'), company: need(str(body.company, 120), 'Company / business name'),
    email: str(body.email, 120).toLowerCase(), phone: str(body.phone, 40), address: str(body.address, 200), notes: str(body.notes, 1000),
    property_ids: [...new Set((Array.isArray(body.property_ids) ? body.property_ids : []).map(Number).filter(Boolean))],
  };
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (v.phone && !phoneOk(v.phone)) fail(400, 'Enter a valid contact number, e.g. (305) 555-0123');
  for (const pid of v.property_ids) if (!await db.prepare('SELECT 1 FROM properties WHERE id=?').get(pid)) fail(400, 'One of the chosen properties no longer exists');
  return v;
}
/** Gives an owner exactly the chosen properties (properties they no longer own become unassigned). */
async function setOwnerProperties(ownerId, ids) {
  if (ids.length) await db.prepare(`UPDATE properties SET owner_id=NULL WHERE owner_id=? AND id NOT IN ${inList(ids)}`).run(ownerId, ...ids);
  else await db.prepare('UPDATE properties SET owner_id=NULL WHERE owner_id=?').run(ownerId);
  if (ids.length) await db.prepare(`UPDATE properties SET owner_id=? WHERE id IN ${inList(ids)}`).run(ownerId, ...ids);
}
route('POST', '/api/owners', ADMIN, async ({ user, body, ip }) => {
  const v = await ownerInput(body);
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  const id = await tx(async () => {
    const uid = Number((await db.prepare(`INSERT INTO users (name,email,password_hash,role,company,phone,address,notes,must_change_password,created_at)
      VALUES (?,?,?,'owner',?,?,?,?,1,?)`).run(v.name, v.email, hashPassword(body.password), v.company, v.phone, v.address, v.notes, new Date().toISOString())).lastInsertRowid);
    await setOwnerProperties(uid, v.property_ids);
    await createOwnerSubscription(uid);
    return uid;
  });
  const username = await syncUsername(id);
  await audit(user.id, 'owner.created', `#${id} ${username} (${v.company}) with ${v.property_ids.length} propert${v.property_ids.length === 1 ? 'y' : 'ies'}`, ip);
  return { id, username };
});
route('PUT', '/api/owners/:id', ADMIN, async ({ user, body, params, ip }) => {
  const o = await db.prepare("SELECT * FROM users WHERE id=? AND role='owner'").get(params.id) || fail(404, 'Owner not found');
  const v = await ownerInput(body);
  const active = body.active === undefined ? o.active : asBool(body.active);
  const username = await tx(async () => {
    await db.prepare('UPDATE users SET name=?, email=?, company=?, phone=?, address=?, notes=?, active=? WHERE id=?')
      .run(v.name, v.email, v.company, v.phone, v.address, v.notes, active, o.id);
    if (body.property_ids !== undefined) await setOwnerProperties(o.id, v.property_ids);
    // disabling an owner signs out the owner and everyone at their properties
    if (!active) await db.prepare('DELETE FROM sessions WHERE user_id=? OR user_id IN (SELECT id FROM users WHERE property_id IN (SELECT id FROM properties WHERE owner_id=?))').run(o.id, o.id);
    return await syncUsername(o.id);
  });
  await audit(user.id, o.active !== active ? (active ? 'owner.enabled' : 'owner.disabled') : 'owner.updated', `#${o.id} ${username} (${v.company})`, ip);
  return { ok: true, username };
});

// ================================================================= STAFF
/** The running shift of everyone checked in right now (one query for all of them). */
async function currentShifts(rows) {
  const map = new Map();
  const open = rows.filter((x) => x.status !== 'off' && x.in_at);
  if (!open.length) return map;
  const ids = [...new Set(open.map((r) => r.id))];
  const since = open.reduce((a, r) => (r.in_at < a ? r.in_at : a), open[0].in_at);
  const byStaff = new Map();
  for (const e of await db.prepare(`SELECT id, staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
      WHERE staff_id IN ${inList(ids)} AND at>=? ORDER BY at, id`).all(...ids, since)) {
    if (!byStaff.has(e.staff_id)) byStaff.set(e.staff_id, []);
    byStaff.get(e.staff_id).push(e);
  }
  for (const r of open) {
    const [s] = buildShifts((byStaff.get(r.id) || []).filter((e) => e.at >= r.in_at));
    if (s) map.set(r.id, { workedMs: s.workedMs, breakMs: s.liveBreakMs ?? s.breakMs, breaks: s.breaks, stale: !!s.stale });
  }
  return map;
}

const BOARD_COLS = `s.id, s.property_id, s.user_id, s.name, s.position, s.phone, s.email, s.shift_start, s.shift_end, s.split_start, s.split_end, s.work_days,
      s.hourly_rate, s.hire_date, s.active, s.employment_status, s.department_id, (s.photo IS NOT NULL) AS has_photo, s.photo_at,
      d.name AS department, p.name AS property_name, p.timezone,
      u.role AS account_role, u.username, u.active AS account_active, u.last_login AS account_last_login, u.totp_enabled AS account_2fa,
      le.type AS last_type, le.at AS last_at, le.reason_type AS last_reason, le.note AS last_note,
      li.at AS in_at, li.late_minutes AS in_late, li.local_date AS in_date, li.property_id AS in_property_id, ip.name AS in_property_name`;
const BOARD_JOINS = `LEFT JOIN users u ON u.id=s.user_id
    LEFT JOIN events le ON le.id=(SELECT id FROM events WHERE staff_id=s.id ORDER BY at DESC, id DESC LIMIT 1)
    LEFT JOIN events li ON li.id=(SELECT id FROM events WHERE staff_id=s.id AND type='in' ORDER BY at DESC, id DESC LIMIT 1)
    LEFT JOIN properties ip ON ip.id=li.property_id`;
/**
 * Everyone working at these hotels with their live status. With withAssigned, people shared from another hotel of the
 * same owner are added too (assigned_from = their home hotel). Someone checked in at another hotel shows busy_elsewhere.
 */
async function staffBoard(pids, includeInactive, withAssigned = false) {
  const [rows, extra] = await par([() => db.prepare(`SELECT ${BOARD_COLS}
    FROM staff s JOIN properties p ON p.id=s.property_id
    LEFT JOIN departments d ON d.id=s.department_id
    ${BOARD_JOINS}
    WHERE s.property_id IN ${inList(pids)} ${includeInactive ? '' : 'AND s.active=1'}
    ORDER BY p.name, (u.role='manager') DESC NULLS LAST, s.name`).all(...pids),
  () => (withAssigned ? db.prepare(`SELECT ${BOARD_COLS.replace('s.property_id,', 'a.property_id, s.property_id AS home_property_id,').replace('s.position,', "COALESCE(NULLIF(a.position,''), s.position) AS position,")
        .replace('s.department_id,', 'a.department_id,').replace('p.name AS property_name, p.timezone', 'p.name AS property_name, p.timezone, hp.name AS assigned_from, a.id AS assignment_id')}
      FROM staff_assignments a JOIN staff s ON s.id=a.staff_id JOIN properties p ON p.id=a.property_id JOIN properties hp ON hp.id=s.property_id
      LEFT JOIN departments d ON d.id=a.department_id
      ${BOARD_JOINS}
      WHERE a.property_id IN ${inList(pids)} AND a.active=1 AND s.active=1 AND s.property_id NOT IN ${inList(pids)}
      ORDER BY s.name`).all(...pids, ...pids) : [])]);
  rows.push(...extra);
  for (const r of rows) {
    r.status = statusOf(r.last_type); r.shift_done = shiftDone(r, r.in_at, r.status, r.timezone);
    r.has_photo = !!r.has_photo;
    // working right now at a different hotel: this hotel cannot record their breaks or check-out
    if (r.status !== 'off' && r.in_property_id && r.in_property_id !== r.property_id) { r.busy_elsewhere = r.in_property_name; }
  }
  const shifts = await currentShifts(rows);
  for (const r of rows) r.shift = shifts.get(r.id) || null;
  return rows;
}

route('GET', '/api/staff', MGMT, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  // an owner sees who works at their hotels (name, role, department, hotel) - not each employee's details
  if (isOwnerUser(user)) {
    const [board, assigned] = await par([() => staffBoard(pids, query.get('include_inactive') === '1'), () => db.prepare(`SELECT a.id, a.staff_id, a.property_id, a.position, p.name AS property_name, d.name AS department FROM staff_assignments a
      JOIN properties p ON p.id=a.property_id LEFT JOIN departments d ON d.id=a.department_id WHERE a.active=1 AND a.property_id IN ${inList(pids)}`).all(...pids)]);
    return board.filter((r) => r.account_role !== 'manager').map((r) => ({ id: r.id, name: r.name, position: r.position, department: r.department,
      property_id: r.property_id, property_name: r.property_name, active: r.active, employment_status: r.employment_status, status: r.status,
      busy_elsewhere: r.busy_elsewhere || null, assignments: assigned.filter((a) => a.staff_id === r.id) }));
  }
  const rows = await addClock(await staffBoard(pids, query.get('include_inactive') === '1', true));
  return rows.map((r) => stripPay(user, r));
});

/** Approved leave covering a date (YYYY-MM-DD) for one person, or null. */
async function leaveMap(staffIds, from, to) {
  const out = new Map();
  if (!staffIds.length) return out;
  for (const l of await db.prepare(`SELECT staff_id, type, start_date, end_date, status FROM leave_requests WHERE staff_id IN ${inList(staffIds)}
      AND status IN ('approved','pending') AND start_date<=? AND end_date>=?`).all(...staffIds, to, from)) {
    for (let d = l.start_date < from ? from : l.start_date; d <= l.end_date && d <= to; d = addDays(d, 1)) {
      const k = `${l.staff_id}|${d}`;
      if (!out.has(k) || l.status === 'approved') out.set(k, { type: l.type, status: l.status });
    }
  }
  return out;
}

/** Full employee profile: details, statistics, daily hours and attendance history. */
async function staffProfile(user, s, daysParam) {
  const days = [7, 14, 30, 90].includes(Number(daysParam)) ? Number(daysParam) : 30;
  const tz = s.timezone;
  const today = todayIn(tz);
  const from = addDays(today, -(days - 1));
  const [[live], evs, leave, allProps, todayEvents, lifetime, upcomingLeave, assignments] = await par([
    async () => await addClock((await staffBoard([s.property_id], true, true)).filter((r) => r.id === s.id)),
    () => db.prepare(`SELECT id, staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE staff_id=? AND local_date>=? AND local_date<=? ORDER BY at, id`).all(s.id, from, addDays(today, 1)),
    () => leaveMap([s.id], from, today),
    () => db.prepare('SELECT id, name FROM properties').all(),
    () => db.prepare(`SELECT e.id, e.type, e.reason_type, e.note, e.at, e.late_minutes, u.name AS recorded_by_name,
      (SELECT status FROM correction_requests c WHERE c.event_id=e.id ORDER BY c.id DESC LIMIT 1) AS correction_status
    FROM events e LEFT JOIN users u ON u.id=e.recorded_by WHERE e.staff_id=? AND e.local_date=? ORDER BY e.at, e.id`).all(s.id, today),
    () => db.prepare("SELECT MIN(local_date) AS first_shift, COUNT(*) AS shifts FROM events WHERE staff_id=? AND type='in'").get(s.id),
    () => db.prepare(`SELECT id, type, start_date, end_date, status, reason FROM leave_requests WHERE staff_id=? AND end_date>=? AND status IN ('approved','pending') ORDER BY start_date`).all(s.id, today),
    () => db.prepare(`SELECT a.id, a.property_id, a.position, p.name AS property_name, d.name AS department FROM staff_assignments a
    JOIN properties p ON p.id=a.property_id LEFT JOIN departments d ON d.id=a.department_id WHERE a.staff_id=? AND a.active=1 ORDER BY p.name`).all(s.id),
  ]);
  const shifts = buildShifts(evs).filter((x) => x.date >= from && x.date <= today);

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

  const propName = new Map(allProps.map((p) => [p.id, p.name]));
  const history = [
    ...shifts.map((x) => ({ date: x.date, start: new Date(x.start).toISOString(), end: x.end ? new Date(x.end).toISOString() : null,
      open: x.open, stale: !!x.stale, workedMs: x.workedMs, breakMs: x.liveBreakMs ?? x.breakMs, breaks: x.breaks, late: x.late,
      inNote: x.inNote, outNote: x.outNote, reasons: x.reasons, property_name: x.property_id !== s.property_id ? propName.get(x.property_id) : null })),
    ...absentDates.map((d) => ({ date: d, absent: true })),
    ...leaveDates.map((c) => ({ date: c.date, leave: c.leave })),
  ].sort((a, b) => (a.date === b.date ? (b.start || '').localeCompare(a.start || '') : b.date.localeCompare(a.date)));

  const { photo, ...plain } = s;
  const profile = { ...plain, ...live, emergency_name: s.emergency_name, emergency_phone: s.emergency_phone, address: s.address, notes: s.notes, created_at: s.created_at,
    assigned: !!s.assigned, home_property_name: s.home_property_name || null };
  return { staff: stripPay(user, profile), days, from, to: today, stats, chart, history, today: todayEvents, lifetime, upcomingLeave, assignments };
}
route('GET', '/api/staff/:id', MGMT, async ({ user, params, query }) => {
  const s = await staffInScope(user, params.id, { read: true });
  if (isOwnerUser(user) && !await db.prepare("SELECT 1 FROM users WHERE id=? AND role='manager'").get(s.user_id)) fail(403, "Employees' details are kept by their manager");
  return await staffProfile(user, s, query.get('days'));
});

/** Staff photo (SRS 3.1), small JPEG or PNG kept in the database. */
route('GET', '/api/staff/:id/photo', [...MGMT, 'employee'], async ({ user, params, res }) => {
  const s = user.role === 'employee' ? await ownStaff(user) : await staffInScope(user, params.id, { read: true });
  if (s.id !== params.id) fail(403, 'You can only see your own photo');
  const row = await db.prepare('SELECT photo FROM staff WHERE id=?').get(s.id);
  if (!row?.photo) fail(404, 'No photo');
  const buf = Buffer.from(row.photo);
  res.writeHead(200, { 'Content-Type': buf[0] === 0x89 ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'Content-Length': buf.length });
  res.end(buf);
});
route('PUT', '/api/staff/:id/photo', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'staff_manage', 'editing staff');
  return await savePhoto(user, await staffInScope(user, params.id), body, ip);
});
async function savePhoto(user, s, body, ip) {
  if (body.data === null) {
    await db.prepare('UPDATE staff SET photo=NULL, photo_at=NULL WHERE id=?').run(s.id);
    await audit(user.id, 'staff.photo_removed', `#${s.id} ${s.name}`, ip);
    return { ok: true };
  }
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
  if (!m) fail(400, 'Choose a JPEG or PNG picture');
  const buf = Buffer.from(m[2], 'base64');
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8; const isPng = buf[0] === 0x89 && buf[1] === 0x50;
  if (!isJpeg && !isPng) fail(400, 'That file is not a JPEG or PNG picture');
  if (buf.length > 250_000) fail(400, 'The picture is too large (max 250 KB)');
  const at = new Date().toISOString();
  await db.prepare('UPDATE staff SET photo=?, photo_at=? WHERE id=?').run(buf, at, s.id);
  await audit(user.id, 'staff.photo_updated', `#${s.id} ${s.name}`, ip);
  return { ok: true, photo_at: at };
}

/** Main shift times plus the optional second part of a split shift. */
function shiftTimes(body) {
  const v = {
    shift_start: HHMM.test(body.shift_start) ? body.shift_start : fail(400, 'Shift start must be HH:MM'),
    shift_end: HHMM.test(body.shift_end) ? body.shift_end : fail(400, 'Shift end must be HH:MM'),
    split_start: null, split_end: null,
  };
  if (body.split_start || body.split_end) {
    if (!HHMM.test(body.split_start || '') || !HHMM.test(body.split_end || '')) fail(400, 'Enter both times for the second part of the split shift');
    const [a, b, c, d] = [v.shift_start, v.shift_end, body.split_start, body.split_end].map(toMin);
    if (b <= a) fail(400, 'A split shift cannot start with an overnight part. Use one overnight shift instead.');
    if (c < b) fail(400, 'The second part of a split shift must start after the first part ends');
    if (d <= c) fail(400, 'The second part of a split shift must end after it starts');
    v.split_start = body.split_start; v.split_end = body.split_end;
  }
  return v;
}
async function staffInput(body, isAdmin, pid) {
  const v = {
    name: need(str(body.name, 80), 'Name'), position: str(body.position, 60), phone: str(body.phone, 40),
    email: str(body.email, 120).toLowerCase(),
    ...shiftTimes(body),
    work_days: WORK_DAYS.test(String(body.work_days || '')) ? String(body.work_days) : fail(400, 'Choose at least one working day'),
    hire_date: body.hire_date ? (isDate(body.hire_date) ? body.hire_date : fail(400, 'Invalid hire date')) : null,
    emergency_name: str(body.emergency_name, 100), emergency_phone: str(body.emergency_phone, 40),
    address: str(body.address, 160), notes: str(body.notes, 1000),
    department_id: body.department_id ? Number(body.department_id) : null,
    employment_status: body.employment_status === undefined ? undefined
      : EMPLOYMENT_STATUSES.includes(body.employment_status) ? body.employment_status : fail(400, 'Choose an employment status'),
  };
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (v.department_id && !await db.prepare('SELECT 1 FROM departments WHERE id=? AND property_id=?').get(v.department_id, pid)) fail(400, 'Choose a department at this property');
  if (isAdmin && body.hourly_rate !== undefined && body.hourly_rate !== '') {
    const r = Number(body.hourly_rate);
    if (!Number.isFinite(r) || r < 0 || r > 1000) fail(400, 'Hourly rate must be between 0 and 1000');
    v.hourly_rate = money(r);
  }
  return v;
}
route('POST', '/api/staff', MANAGER, async ({ user, body, ip }) => {
  await needPerm(user, 'staff_manage', 'adding staff');
  const pid = multiProp(user) ? Number(body.property_id) : user.property_id;
  await assertProperty(user, pid);
  const v = await staffInput(body, seesPay(user), pid);
  const status = v.employment_status || 'Active';
  const id = Number((await db.prepare(`INSERT INTO staff (property_id,name,position,phone,email,shift_start,shift_end,split_start,split_end,work_days,hire_date,emergency_name,emergency_phone,address,notes,hourly_rate,department_id,employment_status,active,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(pid, v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, v.split_start, v.split_end, v.work_days, v.hire_date,
    v.emergency_name, v.emergency_phone, v.address, v.notes, v.hourly_rate ?? 0, v.department_id, status, WORKING_STATUSES.includes(status) ? 1 : 0, new Date().toISOString())).lastInsertRowid);
  await audit(user.id, 'staff.created', `#${id} ${v.name} (${status})`, ip);
  return { id };
});
route('PUT', '/api/staff/:id', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'staff_manage', 'editing staff');
  const s = await staffInScope(user, params.id);
  const pid = s.property_id;
  const v = await staffInput(body, seesPay(user), pid);
  const account = s.user_id ? await db.prepare('SELECT id, role, username FROM users WHERE id=?').get(s.user_id) : null;
  if (account?.role === 'manager' && shiftText(v) !== shiftText(s)) fail(403, OWNER_SETS_SHIFT);
  // employment status decides whether the person can be checked in (older clients may still send "active")
  let status = v.employment_status ?? (body.active === undefined ? s.employment_status : asBool(body.active) ? (WORKING_STATUSES.includes(s.employment_status) ? s.employment_status : 'Active') : 'Inactive');
  if (account?.role === 'manager') { status = s.employment_status; v.name = s.name; v.email = s.email; }
  const active = account?.role === 'manager' ? s.active : WORKING_STATUSES.includes(status) ? 1 : 0;
  if (!active && statusOf((await db.prepare('SELECT type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id))?.type) !== 'off') {
    fail(400, `Check this person out before marking them ${status.toLowerCase()}`);
  }
  await db.prepare(`UPDATE staff SET name=?,position=?,phone=?,email=?,shift_start=?,shift_end=?,split_start=?,split_end=?,work_days=?,hire_date=?,
    emergency_name=?,emergency_phone=?,address=?,notes=?,hourly_rate=?,department_id=?,employment_status=?,active=? WHERE id=?`)
    .run(v.name, v.position, v.phone, v.email, v.shift_start, v.shift_end, v.split_start, v.split_end, v.work_days, v.hire_date, v.emergency_name, v.emergency_phone,
      v.address, v.notes, v.hourly_rate ?? s.hourly_rate, v.department_id, status, active, s.id);
  let username = null;
  if (account?.role === 'employee') {
    // the sign-in follows the staff record; someone who is suspended or has left is signed out
    await db.prepare('UPDATE users SET name=?, email=? WHERE id=?').run(v.name, v.email, account.id);
    const current = await syncUsername(account.id);
    if (current !== account.username) username = current;
    if (!active) await db.prepare('DELETE FROM sessions WHERE user_id=?').run(account.id);
    if (shiftText(v) !== shiftText(s)) await notifyShift({ ...s, ...v }, { type: 'shift_changed', title: `${user.name} changed your shift` });
  }
  await audit(user.id, 'staff.updated', `#${s.id} ${v.name} ${status}`, ip);
  return { ok: true, username };
});
/** Shift times and working days only - used from the weekly roster. */
route('PUT', '/api/staff/:id/schedule', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'shifts_manage', 'changing shifts');
  const s = await staffInScope(user, params.id);
  if (await isManagerStaff(s)) fail(403, OWNER_SETS_SHIFT);
  if (body.department_id !== undefined) {
    const dep = body.department_id ? Number(body.department_id) : null;
    const d = dep && await db.prepare('SELECT name FROM departments WHERE id=? AND property_id=?').get(dep, s.property_id);
    if (dep && !d) fail(400, 'Choose a department at this property');
    if (dep !== s.department_id) {
      await db.prepare('UPDATE staff SET department_id=? WHERE id=?').run(dep, s.id);
      await audit(user.id, 'staff.department_changed', `${s.name}: ${d?.name ?? 'no department'}`, ip);
      if (d) await notifyStaff(s.id, { type: 'department', title: `You now work in ${d.name}`, message: `Set by ${user.name}`, link: '#/shifts' });
    }
  }
  await saveSchedule(user, s, body, ip);
  return { ok: true };
});
/** A manager's shift is set by the owner. Like everyone, managers can only check in during it. */
route('PUT', '/api/owner/managers/:id/schedule', OWNER, async ({ user, body, params, ip }) => {
  const s = await staffInScope(user, params.id);
  if (!await isManagerStaff(s)) fail(404, 'Manager not found');
  await saveSchedule(user, s, body, ip);
  return { ok: true };
});
const OWNER_SETS_SHIFT = "A manager's shift is set by the hotel's owner";
const isManagerStaff = async (s) => !!s.user_id && !!await db.prepare("SELECT 1 FROM users WHERE id=? AND role='manager'").get(s.user_id);
async function saveSchedule(user, s, body, ip) {
  const t = shiftTimes(body);
  if (!WORK_DAYS.test(String(body.work_days || ''))) fail(400, 'Choose at least one working day');
  await db.prepare('UPDATE staff SET shift_start=?, shift_end=?, split_start=?, split_end=?, work_days=? WHERE id=?').run(t.shift_start, t.shift_end, t.split_start, t.split_end, String(body.work_days), s.id);
  await audit(user.id, 'shift.updated', `${s.name}: ${t.shift_start}-${t.shift_end}${t.split_start ? ` + ${t.split_start}-${t.split_end}` : ''} days ${body.work_days}`, ip, s.property_id);
  const after = { ...s, ...t, work_days: String(body.work_days) };
  if (shiftText(after) !== shiftText(s)) await notifyShift(after, { type: 'shift_changed', title: `${user.name} changed your shift` });
}

// ---------- telling people about their shift: the manager tells the employees, the owner tells the managers
/** Puts the shift, the next working day and an optional note in someone's notifications. False when they have no sign-in to read it with. */
async function notifyShift(s, { title, note = '', type = 'shift_notice' }) {
  const { early_checkin_minutes: early } = await rulesForProperty(s.property_id);
  const w = shiftWindow(s, s.timezone, { early, leave: await leaveAround([s.id]) });
  const next = w.open ?? w.next;
  return await notifyStaff(s.id, { type, title, roles: ['employee', 'manager'], link: await isManagerStaff(s) ? '#/mytime' : '#/shifts',
    message: `${shiftText(s)}.${next ? ` ${w.open ? 'Now' : 'Next'}: ${instanceText(next, s.timezone)}.` : ''} Check-in opens ${early} min before the start.${note ? ` "${note}"` : ''}` });
}
/** The manager tells their own team: the chosen people, or everyone. */
route('POST', '/api/shifts/notify', MANAGER, async ({ user, body, ip }) => {
  await needPerm(user, 'shifts_manage', 'telling staff about their shifts');
  const note = str(body.note, 200);
  const ids = Array.isArray(body.staff_ids) ? body.staff_ids.slice(0, 500).map(Number) : null;
  const team = (await db.prepare(`SELECT s.*, p.timezone FROM staff s JOIN properties p ON p.id=s.property_id LEFT JOIN users u ON u.id=s.user_id
    WHERE s.property_id=? AND s.active=1 AND (u.role IS NULL OR u.role='employee') ORDER BY s.name`).all(user.property_id)).filter((s) => !ids || ids.includes(s.id));
  if (!team.length) fail(400, 'Choose at least one person on your team');
  const skipped = []; let sent = 0;
  for (const s of team) { if (await notifyShift(s, { title: `Your shift, from ${user.name}`, note })) sent++; else skipped.push(s.name); }
  await audit(user.id, 'shift.notified', `${sent} ${sent === 1 ? 'person' : 'people'}${team.length === 1 ? ` (${team[0].name})` : ''}${note ? `: ${note}` : ''}`, ip);
  return { sent, skipped };
});
route('POST', '/api/owner/managers/:id/notify-shift', OWNER, async ({ user, body, params, ip }) => {
  const s = await staffInScope(user, params.id);
  if (!await isManagerStaff(s)) fail(404, 'Manager not found');
  const sent = await notifyShift(s, { title: `Your shift, from ${user.name}`, note: str(body.note, 200) });
  if (!sent) fail(400, 'This manager\'s account is switched off');
  await audit(user.id, 'shift.notified', s.name, ip, s.property_id);
  return { sent: 1, skipped: [] };
});

// ------------------------------------------------- employee sign-ins (managed by the hotel's manager)
route('POST', '/api/staff/:id/account', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'employee_accounts', 'creating employee sign-ins');
  const s = await staffInScope(user, params.id);
  if (s.user_id) fail(400, 'This person already has a sign-in');
  if (!s.active) fail(400, 'Make this person active before giving them a sign-in');
  if (!passwordOk(body.password)) fail(400, PASSWORD_RULE);
  const { id, username } = await tx(async () => {
    const uid = Number((await db.prepare("INSERT INTO users (name,email,password_hash,role,property_id,must_change_password,created_at) VALUES (?,?,?,'employee',?,1,?)")
      .run(s.name, s.email || '', hashPassword(body.password), s.property_id, new Date().toISOString())).lastInsertRowid);
    // pressed twice at the same moment: only one account is linked, the other is undone
    if (!(await db.prepare('UPDATE staff SET user_id=? WHERE id=? AND user_id IS NULL').run(uid, s.id)).changes) fail(409, 'This person already has a sign-in');
    return { id: uid, username: await syncUsername(uid) };
  });
  await audit(user.id, 'user.created', `#${id} ${username} (employee)`, ip);
  await notifyShift({ ...s, user_id: id }, { title: `Your shift, from ${user.name}` });
  return { id, username };
});
/** Any of: a new temporary password, access on/off, and turning 2-step verification off for someone who lost their phone. */
route('PUT', '/api/staff/:id/account', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'employee_accounts', 'managing employee sign-ins');
  const s = await staffInScope(user, params.id);
  const acc = s.user_id ? await db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id) : null;
  if (acc?.role !== 'employee') fail(400, 'This person has no employee sign-in');
  if (body.password !== undefined && !passwordOk(body.password)) fail(400, PASSWORD_RULE);
  if (body.reset_2fa && !acc.totp_enabled) fail(400, '2-step verification is not on for this account');
  const log = (action) => audit(user.id, action, `#${acc.id} ${acc.username}`, ip);
  if (body.password !== undefined) {
    await db.prepare('UPDATE users SET password_hash=?, must_change_password=1, default_password=0 WHERE id=?').run(hashPassword(body.password), acc.id);
    await log('user.password_reset');
  }
  if (body.active !== undefined) {
    await db.prepare('UPDATE users SET active=? WHERE id=?').run(asBool(body.active), acc.id);
    await log(asBool(body.active) ? 'user.access_on' : 'user.access_off');
  }
  if (body.reset_2fa) { await clearTwoFactor(acc.id); await log('user.2fa_reset'); }
  // whatever changed, the next request needs a new sign-in
  await db.prepare('DELETE FROM sessions WHERE user_id=?').run(acc.id);
  await db.prepare('DELETE FROM pending_2fa WHERE user_id=?').run(acc.id);
  return { ok: true };
});

// ------------------------------------------------------------- punching
/** Records one attendance action for a person, using the server clock. s.property_id is the hotel where they are working. */
async function recordPunch(s, type, opts) {
  try {
    return await tx(async () => {
      // one at a time per person: after a double tap, or when the manager and the employee press at the same moment, only one is recorded
      await db.prepare('SELECT id FROM staff WHERE id=? FOR UPDATE').get(s.id);
      return await recordPunchLocked(s, type, opts);
    });
  } catch (e) {
    // an attempt from somewhere else is written to the audit log (after the transaction was undone)
    if (e.tooFar) await audit(opts.by, `${opts.label ?? 'punch'}.refused`, `${s.name}: ${EVENT_TEXT[type]} ${distanceText(e.tooFar)} from ${s.property_name}`, opts.ip, s.property_id);
    throw e;
  }
}
/**
 * Check-in and check-out only work at the hotel: the device doing it reports a
 * precise position within the hotel's permitted radius. Returns the distance in metres, or null when the owner switched the check off.
 * The position comes from the browser: this stops ordinary remote check-ins, not someone who deliberately fakes their GPS.
 */
async function checkLocation(pid, rules, location) {
  if (!rules.require_location) return null;
  const p = await db.prepare('SELECT name, latitude, longitude, geo_radius FROM properties WHERE id=?').get(pid);
  if (p.latitude == null || p.longitude == null) fail(409, `The location of ${p.name} is not set yet, so nobody can check in or out. The owner sets it under My Hotels.`);
  const pos = readPosition(location) || fail(400, 'Your location is needed to check in or out. Allow location access for this site and try again.');
  if (pos.accuracy > accuracyLimit(p.geo_radius)) fail(400, `Your location is not precise enough (within ${distanceText(Math.round(pos.accuracy))}). Turn on GPS and Wi-Fi, move near a window and try again.`);
  const d = distanceMeters(pos.lat, pos.lng, p.latitude, p.longitude);
  if (d > p.geo_radius) {
    try { fail(403, `You are ${distanceText(d)} from ${p.name}. Check-in and check-out only work within ${distanceText(p.geo_radius)} of the hotel.`); } catch (e) { e.tooFar = d; throw e; }
  }
  return d;
}
async function recordPunchLocked(s, type, { reason = null, note = '', by, ip, label = 'punch', location = null }) {
  const last = await db.prepare('SELECT type, at FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id);
  const status = statusOf(last?.type);
  const lastIn = await db.prepare("SELECT at, property_id FROM events WHERE staff_id=? AND type='in' ORDER BY at DESC, id DESC LIMIT 1").get(s.id);
  // someone shared between hotels is checked out by the hotel where they checked in
  if (status !== 'off' && lastIn && lastIn.property_id !== s.property_id) {
    const where = (await db.prepare('SELECT name FROM properties WHERE id=?').get(lastIn.property_id))?.name;
    fail(409, `${s.name} is checked in at ${where}. Only that hotel's manager can record their break or check-out.`);
  }
  if (!ALLOWED[status].includes(type)) fail(409, 'That action is not available right now - the board may be out of date. Refresh and try again.');
  // One check-in per shift: once someone has checked in and out, they wait for their next shift (or the next part of a split shift).
  const rules = await rulesForProperty(s.property_id);
  const leave = type === 'in' ? await leaveAround([s.id]) : null;
  const win = type === 'in' ? shiftWindow(s, s.timezone, { early: rules.early_checkin_minutes, leave, lastInAt: lastIn?.at }) : null;
  if (type === 'in' && !win.open && shiftDone(s, lastIn?.at, status, s.timezone)) {
    fail(409, label === 'self' ? `You have already checked in and out for this shift. You can check in again at your next shift${s.split_start ? ' or the second part of your split shift' : ''}.`
      : `${s.name} has already checked in and out for this shift. They can check in again at their next shift${s.split_start ? ' or the second part of their split shift' : ''}.`);
  }
  // Check-in is only open during the allotted shift. A check-out closes the shift they are in, also when it runs late.
  if (type === 'in' && !win.open) {
    const self = s.user_id === by;
    if (leave.get(`${s.id}|${todayIn(s.timezone)}`)?.status === 'approved') fail(400, self ? 'You are on approved leave today. Ask your manager if you need to work.' : `${s.name} is on approved leave today. Cancel the leave first if they are working.`);
    fail(409, `${self ? 'You have' : `${s.name} has`} no shift right now. ${win.next ? `The next one is ${instanceText(win.next, s.timezone)}; check-in opens at ${clockIn(win.next.start - rules.early_checkin_minutes * 60000, s.timezone)}.` : 'There is no shift in the next two weeks.'}`);
  }
  const distance = type === 'in' || type === 'out' ? await checkLocation(s.property_id, rules, location) : null;
  const now = new Date();
  const at = new Date(Math.max(now.getTime(), last ? Date.parse(last.at) + 1000 : 0)); // server clock only
  const local = localParts(at, s.timezone).date;
  // minutes after the start of the shift they are checking in for
  const after = type === 'in' ? Math.floor(at.getTime() / 60000) - win.open.start / 60000 : 0;
  const late = after > rules.grace_minutes ? after : 0;
  const ins = db.prepare('INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by,distance_m) VALUES (?,?,?,?,?,?,?,?,?,?)');
  if (type === 'out' && status === 'on_break') await ins.run(s.id, s.property_id, 'break_end', null, 'Auto-ended at check-out', at.toISOString(), local, 0, by, null);
  await ins.run(s.id, s.property_id, type, reason, note, at.toISOString(), local, late, by, distance);
  await audit(by, `${label}.${type}`, `${s.name}${reason ? ` (${reason})` : ''}${note ? `: ${note}` : ''}`, ip, s.property_id);
  return { ok: true, at: at.toISOString(), late_minutes: late, distance_m: distance };
}

/** The note and, for a break, its reason. */
function punchInput(body) {
  const note = str(body.note, 300);
  if (body.type !== 'break_start') return { reason: null, note };
  const reason = BREAK_REASONS.includes(body.reason_type) ? body.reason_type : fail(400, 'Choose a reason for the break');
  if (NOTE_REQUIRED.includes(reason) && !note) fail(400, `Please describe the ${reason.toLowerCase()} reason`);
  return { reason, note };
}
route('POST', '/api/staff/:id/punch', MANAGER, async ({ user, body, params, ip }) => {
  const s = await staffInScope(user, params.id, { work: true });
  // a manager records only their own attendance; employees check in and out on their own dashboard
  if (s.user_id !== user.id) fail(403, 'Employees check in and out themselves, on their own dashboard');
  if (!s.active) fail(400, `${s.name} is marked ${String(s.employment_status || 'inactive').toLowerCase()} and cannot be checked in`);
  return await recordPunch(s, body.type, { ...punchInput(body), by: user.id, ip, location: body.location });
});

// ================================================================== TASKS
/** A manager gives work to employees at their own hotel; the employee sees it, is notified, and marks it done. */
const taskRow = (t, today) => ({ ...t, status: t.done_at ? 'done' : t.due_date && t.due_date < today ? 'overdue' : 'open' });
function taskInput(body) {
  const v = { title: need(str(body.title, 120), 'Task'), details: str(body.details, 1000), due_date: body.due_date || null, priority: body.priority === 'high' ? 'high' : 'normal' };
  if (v.due_date && !isDate(v.due_date)) fail(400, 'Choose a valid due date');
  return v;
}
async function taskInScope(user, id) {
  const t = await db.prepare('SELECT t.*, s.name AS staff_name FROM staff_tasks t JOIN staff s ON s.id=t.staff_id WHERE t.id=?').get(id) || fail(404, 'Task not found');
  if (t.property_id !== user.property_id) fail(403, 'That task is at another hotel');
  return t;
}
const taskDue = (v) => (v.due_date ? `Due ${dayText(v.due_date)}` : 'No due date');
route('GET', '/api/tasks', MANAGER, async ({ user }) => {
  const today = todayIn((await db.prepare('SELECT timezone FROM properties WHERE id=?').get(user.property_id)).timezone);
  return (await db.prepare(`SELECT t.*, s.name AS staff_name, s.position, u.name AS created_by_name FROM staff_tasks t JOIN staff s ON s.id=t.staff_id LEFT JOIN users u ON u.id=t.created_by
    WHERE t.property_id=? AND (t.done_at IS NULL OR t.done_at>=?) ORDER BY t.done_at IS NOT NULL, t.due_date IS NULL, t.due_date, t.id DESC LIMIT 500`)
    .all(user.property_id, new Date(Date.now() - 60 * 864e5).toISOString())).map((t) => taskRow(t, today));
});
route('POST', '/api/tasks', MANAGER, async ({ user, body, ip }) => {
  await needPerm(user, 'tasks_manage', 'assigning tasks');
  const v = taskInput(body);
  const ids = [...new Set((Array.isArray(body.staff_ids) ? body.staff_ids : []).map(Number))].slice(0, 200);
  const people = (await db.prepare(`SELECT s.id, s.name, u.id AS uid FROM staff s LEFT JOIN users u ON u.id=s.user_id AND u.role='employee' AND u.active=1
    WHERE s.property_id=? AND s.active=1`).all(user.property_id)).filter((s) => ids.includes(s.id));
  if (!people.length || people.length !== ids.length) fail(400, 'Choose at least one employee of your hotel');
  const without = people.filter((s) => !s.uid).map((s) => s.name);
  if (without.length) fail(400, `${without.join(', ')} ${without.length === 1 ? 'has' : 'have'} no active sign-in, so they could not see the task`);
  await tx(async () => {
    for (const s of people) {
      await db.prepare('INSERT INTO staff_tasks (staff_id, property_id, title, details, due_date, priority, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(s.id, user.property_id, v.title, v.details, v.due_date, v.priority, user.id, new Date().toISOString());
      await notifyStaff(s.id, { type: 'task', severity: v.priority === 'high' ? 'warning' : 'info', title: `New task: ${v.title}`, message: `${taskDue(v)}. From ${user.name}`, link: '#/tasks' });
    }
  });
  await audit(user.id, 'task.assigned', `${v.title} -> ${people.map((s) => s.name).join(', ')}`.slice(0, 400), ip);
  return { created: people.length };
});
route('PUT', '/api/tasks/:id', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'tasks_manage', 'assigning tasks');
  const t = await taskInScope(user, params.id); const v = taskInput(body);
  if (t.done_at) fail(409, 'This task is already done');
  await db.prepare('UPDATE staff_tasks SET title=?, details=?, due_date=?, priority=? WHERE id=?').run(v.title, v.details, v.due_date, v.priority, t.id);
  if (['title', 'details', 'due_date', 'priority'].some((k) => v[k] !== t[k])) {
    await audit(user.id, 'task.updated', `${v.title} (${t.staff_name})`, ip);
    await notifyStaff(t.staff_id, { type: 'task', title: `Task changed: ${v.title}`, message: `${taskDue(v)}. From ${user.name}`, link: '#/tasks' });
  }
  return { ok: true };
});
route('DELETE', '/api/tasks/:id', MANAGER, async ({ user, params, ip }) => {
  await needPerm(user, 'tasks_manage', 'assigning tasks');
  const t = await taskInScope(user, params.id);
  await db.prepare('DELETE FROM staff_tasks WHERE id=?').run(t.id);
  await audit(user.id, 'task.deleted', `${t.title} (${t.staff_name})`, ip);
  if (!t.done_at) await notifyStaff(t.staff_id, { type: 'task', title: `Task cancelled: ${t.title}`, message: `By ${user.name}`, link: '#/tasks' });
  return { ok: true };
});
const ownTasks = async (s, openOnly = false) => (await db.prepare(`SELECT t.id, t.title, t.details, t.due_date, t.priority, t.created_at, t.done_at, t.done_note, u.name AS created_by_name FROM staff_tasks t LEFT JOIN users u ON u.id=t.created_by
  WHERE t.staff_id=? ${openOnly ? 'AND t.done_at IS NULL' : ''} ORDER BY t.done_at IS NOT NULL, t.done_at DESC, t.due_date IS NULL, t.due_date, t.id LIMIT 200`).all(s.id)).map((t) => taskRow(t, todayIn(s.timezone)));
route('GET', '/api/me/tasks', EMPLOYEE, async ({ user }) => await ownTasks(await ownStaff(user)));
/** The employee marks their own task done, or open again. */
route('POST', '/api/me/tasks/:id', EMPLOYEE, async ({ user, body, params, ip }) => {
  const s = await ownStaff(user);
  const t = await db.prepare('SELECT * FROM staff_tasks WHERE id=? AND staff_id=?').get(params.id, s.id) || fail(404, 'Task not found');
  const done = body.done !== false;
  if (done === !!t.done_at) return { ok: true };
  await db.prepare('UPDATE staff_tasks SET done_at=?, done_note=? WHERE id=?').run(done ? new Date().toISOString() : null, done ? str(body.note, 300) : '', t.id);
  await audit(user.id, done ? 'task.done' : 'task.reopened', t.title, ip);
  return { ok: true };
});

// ================================================================== BREAKS
/** Today's breaks at the manager's hotel: running and finished, with allowance, overage and paid/deducted (SRS 4.2). */
route('GET', '/api/breaks', MANAGER, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  const p = await db.prepare('SELECT id, timezone, owner_id FROM properties WHERE id=?').get(pids[0]);
  const rules = await getRules(p.owner_id);
  const today = todayIn(p.timezone);
  const from = isDate(query.get('from') || '') ? query.get('from') : today;
  const to = isDate(query.get('to') || '') ? query.get('to') : today;
  const [evs, people, reviewed] = await par([() => db.prepare(`SELECT id, staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE property_id IN ${inList(pids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...pids, addDays(from, -1), addDays(to, 1)),
  () => db.prepare(`SELECT id, name, position FROM staff WHERE id IN (SELECT DISTINCT staff_id FROM events WHERE property_id IN ${inList(pids)} AND local_date>=?)`).all(...pids, addDays(from, -1)),
  () => db.prepare(`SELECT r.event_id, r.reviewed_at, r.note, u.name AS reviewed_by_name FROM break_reviews r LEFT JOIN users u ON u.id=r.reviewed_by
    WHERE r.event_id IN (SELECT id FROM events WHERE property_id IN ${inList(pids)} AND local_date>=?)`).all(...pids, addDays(from, -1))]);
  const names = new Map(people.map((s) => [s.id, s])); const reviews = new Map(reviewed.map((r) => [r.event_id, r]));
  const rows = [];
  for (const sh of buildShifts(evs)) {
    for (const b of sh.breakList) {
      const date = localParts(new Date(b.start), p.timezone).date;
      if (date < from || date > to) continue;
      const allowed = rules.break_limits[b.reason] ?? 15;
      const minutes = Math.round(b.ms / 60000);
      rows.push({ event_id: b.id, staff_id: sh.staff_id, staff_name: names.get(sh.staff_id)?.name, position: names.get(sh.staff_id)?.position,
        reason: b.reason, note: b.note, start: new Date(b.start).toISOString(), end: b.end ? new Date(b.end).toISOString() : null,
        status: b.end ? 'Completed' : 'Active', minutes, allowed, over: Math.max(0, minutes - allowed), paid: rules.paid_breaks.includes(b.reason),
        needs_review: REVIEW_BREAKS.includes(b.reason), review: reviews.get(b.id) || null });
    }
  }
  rows.sort((a, b) => b.start.localeCompare(a.start));
  return { from, to, timezone: p.timezone, limits: rules.break_limits, paid_breaks: rules.paid_breaks, rows };
});
route('POST', '/api/breaks/:id/review', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'breaks_review', 'reviewing breaks');
  const e = await db.prepare("SELECT e.*, s.name FROM events e JOIN staff s ON s.id=e.staff_id WHERE e.id=? AND e.type='break_start'").get(params.id) || fail(404, 'Break not found');
  await assertProperty(user, e.property_id);
  if (!REVIEW_BREAKS.includes(e.reason_type)) fail(400, 'Only emergency and medical breaks are reviewed');
  if (await db.prepare('SELECT 1 FROM break_reviews WHERE event_id=?').get(e.id)) fail(409, 'This break has already been reviewed');
  const note = str(body.note, 300);
  await db.prepare('INSERT INTO break_reviews (event_id, reviewed_by, reviewed_at, note) VALUES (?,?,?,?)').run(e.id, user.id, new Date().toISOString(), note);
  await audit(user.id, 'break.reviewed', `${e.name} (${e.reason_type})${note ? `: ${note}` : ''}`, ip);
  return { ok: true };
});

// ===================================================================== LEAVE
async function leaveRows(where, args) {
  return await db.prepare(`SELECT l.*, s.name AS staff_name, s.position, p.name AS property_name, d.name AS department,
      u.name AS decided_by_name, c.name AS created_by_name
    FROM leave_requests l JOIN staff s ON s.id=l.staff_id JOIN properties p ON p.id=l.property_id LEFT JOIN departments d ON d.id=s.department_id
    LEFT JOIN users u ON u.id=l.decided_by LEFT JOIN users c ON c.id=l.created_by
    WHERE ${where} ORDER BY (l.status='pending') DESC, l.start_date DESC, l.id DESC LIMIT 500`).all(...args);
}
route('GET', '/api/leave', MANAGER, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  const status = query.get('status');
  const extra = ['pending', 'approved', 'rejected', 'cancelled'].includes(status) ? ' AND l.status=?' : '';
  return await leaveRows(`l.property_id IN ${inList(pids)}${extra}`, [...pids, ...(extra ? [status] : [])]);
});
/** The manager records leave for a staff member: approved straight away, or "waiting for a decision" to approve later. */
route('POST', '/api/leave', MANAGER, async ({ user, body, ip }) => {
  await needPerm(user, 'leave_approve', 'recording leave');
  const s = await staffInScope(user, Number(body.staff_id));
  const status = body.status === 'pending' ? 'pending' : 'approved';
  const { id, type, start, end } = await addLeave(s, body, status, user);
  await notifyStaff(s.id, { type: 'leave_request', title: status === 'approved' ? `${type} leave recorded for you` : `${type} leave entered for you, waiting for a decision`, message: rangeText(start, end), link: '#/leave' });
  await audit(user.id, status === 'approved' ? 'leave.recorded' : 'leave.applied', `${s.name}: ${type} ${start} to ${end}`, ip);
  return { id, status };
});
/** Checks and stores leave for one person: recorded by the manager, or applied for by the employee. */
async function addLeave(s, body, status, user) {
  const type = LEAVE_TYPES.includes(body.type) ? body.type : fail(400, 'Choose a type of leave');
  const start = isDate(body.start_date || '') ? body.start_date : fail(400, 'Choose the first day of leave');
  const end = isDate(body.end_date || '') ? body.end_date : fail(400, 'Choose the last day of leave');
  if (end < start) fail(400, 'The last day must be on or after the first day');
  if ((Date.parse(end) - Date.parse(start)) / 864e5 > 60) fail(400, 'Leave can be at most 60 days at a time');
  const reason = str(body.reason, 500);
  const now = new Date().toISOString();
  const id = await tx(async () => {
    await db.prepare('SELECT id FROM staff WHERE id=? FOR UPDATE').get(s.id); // so two overlapping requests cannot both be stored
    if (await db.prepare(`SELECT 1 FROM leave_requests WHERE staff_id=? AND status IN ('pending','approved') AND start_date<=? AND end_date>=?`).get(s.id, end, start)) {
      fail(409, 'These dates overlap leave that is already approved or waiting');
    }
    return Number((await db.prepare(`INSERT INTO leave_requests (staff_id, property_id, type, start_date, end_date, reason, status, decided_by, decided_at, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(s.id, s.property_id, type, start, end, reason, status, status === 'approved' ? user.id : null, status === 'approved' ? now : null, user.id, now)).lastInsertRowid);
  });
  return { id, type, start, end };
}
route('POST', '/api/leave/:id/decide', MANAGER, async ({ user, params, body, ip }) => {
  await needPerm(user, 'leave_approve', 'approving leave');
  const l = await db.prepare('SELECT l.*, s.name FROM leave_requests l JOIN staff s ON s.id=l.staff_id WHERE l.id=?').get(params.id) || fail(404, 'Leave request not found');
  await assertProperty(user, l.property_id);
  if (l.status !== 'pending') fail(409, `This request was already ${l.status}`);
  const decision = body.decision === 'approved' ? 'approved' : body.decision === 'rejected' ? 'rejected' : fail(400, 'Approve or reject');
  const note = str(body.note, 300);
  if (decision === 'rejected' && !note) fail(400, 'Give a short reason for the record');
  await db.prepare('UPDATE leave_requests SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?').run(decision, user.id, new Date().toISOString(), note, l.id);
  await notifyStaff(l.staff_id, { type: 'leave_request', severity: decision === 'rejected' ? 'warning' : 'info', title: `Your ${l.type.toLowerCase()} leave was ${decision}`,
    message: `${rangeText(l.start_date, l.end_date)}${note ? ` - "${note}"` : ''}`, link: '#/leave' });
  await audit(user.id, `leave.${decision}`, `${l.name}: ${l.type} ${l.start_date} to ${l.end_date}${note ? ` (${note})` : ''}`, ip);
  return { ok: true };
});
route('POST', '/api/leave/:id/cancel', MANAGER, async ({ user, params, ip }) => {
  const l = await db.prepare('SELECT l.*, s.name, s.user_id FROM leave_requests l JOIN staff s ON s.id=l.staff_id WHERE l.id=?').get(params.id) || fail(404, 'Leave request not found');
  await assertProperty(user, l.property_id); await needPerm(user, 'leave_approve', 'changing leave');
  if (!['pending', 'approved'].includes(l.status)) fail(409, `This request is already ${l.status}`);
  await db.prepare("UPDATE leave_requests SET status='cancelled', decided_by=?, decided_at=? WHERE id=?").run(user.id, new Date().toISOString(), l.id);
  await notifyStaff(l.staff_id, { type: 'leave_request', severity: 'warning', title: `Your manager cancelled your ${l.type.toLowerCase()} leave`, message: rangeText(l.start_date, l.end_date), link: '#/leave' });
  await audit(user.id, 'leave.cancelled', `${l.name}: ${l.type} ${l.start_date} to ${l.end_date}`, ip);
  return { ok: true };
});

// ============================================================ EMPLOYEE PORTAL
// Everything here works on the signed-in employee's own staff record; no /api/me route takes somebody else's id.
const EVENT_TEXT = { in: 'check-in', out: 'check-out', break_start: 'break start', break_end: 'break end' };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const shiftText = (s) => `${timeText(s.shift_start)} to ${timeText(s.shift_end)}${s.split_start ? ` and ${timeText(s.split_start)} to ${timeText(s.split_end)}` : ''}, ${String(s.work_days).split(',').length === 7 ? 'every day' : String(s.work_days).split(',').map((d) => DAY_NAMES[d]).join(', ')}`;
/** Leaves a message for an employee (and, about shifts, for a manager). People without a sign-in have nowhere to read it, so nothing is stored for them. */
async function notifyStaff(staffId, { type, title, message = '', link = '', severity = 'info', roles = ['employee'] }) {
  if (!await db.prepare(`SELECT 1 FROM staff s JOIN users u ON u.id=s.user_id WHERE s.id=? AND u.active=1 AND u.role IN ${inList(roles)}`).get(staffId, ...roles)) return false;
  await db.prepare('INSERT INTO staff_notifications (staff_id, type, severity, title, message, link, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(staffId, type, severity, title.slice(0, 160), message.slice(0, 400), link, new Date().toISOString());
  return true;
}
/** The signed-in employee's own staff record. */
async function ownStaff(user) {
  const s = await db.prepare(`SELECT s.*, p.timezone, p.name AS property_name, d.name AS department FROM staff s JOIN properties p ON p.id=s.property_id
    LEFT JOIN departments d ON d.id=s.department_id WHERE s.user_id=?`).get(user.id);
  return s?.active ? s : fail(403, 'Your staff record is not active. Ask your manager.');
}
/** Hotels this person can check in at: their own, and any they are shared with. */
const workplaces = async (s) => [{ id: s.property_id, name: s.property_name, timezone: s.timezone }, ...await db.prepare(`SELECT p.id, p.name, p.timezone FROM staff_assignments a
  JOIN properties p ON p.id=a.property_id WHERE a.staff_id=? AND a.active=1 AND p.active=1 ORDER BY p.name`).all(s.id)];
const approvedLeaveOn = async (staffId, date) => { const l = (await leaveMap([staffId], date, date)).get(`${staffId}|${date}`); return l?.status === 'approved' ? l : null; };

/** Everything the employee's home screen shows. */
route('GET', '/api/me/today', EMPLOYEE, async ({ user }) => {
  const s = await ownStaff(user);
  const tz = s.timezone; const today = todayIn(tz); const now = Date.now();
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
  const [[live], leaveDays, docs, onLeaveToday, leave, places, tasks, evs] = await par([
    async () => await addClock((await staffBoard([s.property_id], true)).filter((r) => r.id === s.id)),
    () => leaveMap([s.id], today, addDays(today, 14)),
    () => documentsOf(s.id),
    () => approvedLeaveOn(s.id, today),
    () => db.prepare("SELECT id, type, start_date, end_date, status FROM leave_requests WHERE staff_id=? AND end_date>=? AND status IN ('approved','pending') ORDER BY start_date LIMIT 4").all(s.id, today),
    () => workplaces(s),
    () => ownTasks(s, true),
    () => db.prepare('SELECT id, staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events WHERE staff_id=? AND local_date>=? ORDER BY at, id').all(s.id, addDays(monday, -1)),
  ]);
  const week = buildShifts(evs).filter((x) => x.date >= monday && x.date <= today);
  // an overnight shift that began yesterday is still "today" while it is open
  const since = live.status !== 'off' && live.in_at ? live.in_at : null;
  const worked = live.in_at ? shiftDateOf(s, Date.parse(live.in_at), tz) : null; // the shift they last checked in for
  let nextShift = null;
  for (let i = 0; i <= 14 && !nextShift; i++) {
    const d = addDays(today, i);
    if (!worksOn(s, d) || leaveDays.get(`${s.id}|${d}`)?.status === 'approved') continue;
    const inst = shiftInstances(s, d, tz).find((x) => x.end > now && `${d}#${x.part}` !== worked);
    if (inst) nextShift = { date: d, start: inst.part ? s.split_start : s.shift_start, end: inst.part ? s.split_end : s.shift_end };
  }
  const docCount = (st) => docs.documents.filter((d) => d.status === st).length;
  return {
    staff: stripPay(user, live), today, nextShift,
    events: evs.filter((e) => e.local_date === today || (since && e.at >= since)).map(({ id, type, reason_type, note, at, late_minutes }) => ({ id, type, reason_type, note, at, late_minutes })),
    weekHours: round1(week.reduce((a, x) => a + x.workedMs, 0) / 3600000), weekShifts: week.length,
    worksToday: worksOn(s, today), onLeaveToday, leave, workplaces: places, tasks,
    documents: { missing: docs.missing.length, rejected: docCount('rejected'), pending: docCount('pending') },
  };
});

/** Own check-in, break and check-out, the only way an employee's attendance is recorded: server clock, one check-in per shift. */
route('POST', '/api/me/punch', EMPLOYEE, async ({ user, body, ip }) => {
  const s = await ownStaff(user);
  if (!Object.hasOwn(EVENT_TEXT, String(body.type))) fail(400, 'Choose check in, break or check out');
  const places = await workplaces(s);
  let at = places[0];
  if (body.type === 'in') {
    if (body.property_id) at = places.find((p) => p.id === Number(body.property_id)) || fail(403, 'You do not work at that hotel');
  } else {
    // breaks and check-out belong to the hotel where they checked in
    const last = await db.prepare("SELECT property_id FROM events WHERE staff_id=? AND type='in' ORDER BY at DESC, id DESC LIMIT 1").get(s.id);
    if (last && last.property_id !== s.property_id) at = await db.prepare('SELECT id, name, timezone FROM properties WHERE id=?').get(last.property_id);
  }
  return await recordPunch({ ...s, property_id: at.id, property_name: at.name, timezone: at.timezone }, body.type, { ...punchInput(body), by: user.id, ip, label: 'self', location: body.location });
});

route('GET', '/api/me/history', EMPLOYEE, async ({ user, query }) => {
  await needPerm(user, 'history_view', 'attendance history');
  const d = await staffProfile(user, await ownStaff(user), query.get('days'));
  delete d.staff.notes; // the manager's own notes about this person
  return d;
});
route('GET', '/api/me/schedule', EMPLOYEE, async ({ user, query }) => {
  const s = await ownStaff(user);
  return await rosterFor([s.property_id], query.get('week'), s.id);
});

// ---------- own details, contact details and photo
const myDetails = (s) => ({ id: s.id, name: s.name, position: s.position, department: s.department, employment_status: s.employment_status, hire_date: s.hire_date,
  shift_start: s.shift_start, shift_end: s.shift_end, split_start: s.split_start, split_end: s.split_end, work_days: s.work_days,
  phone: s.phone, email: s.email, address: s.address, emergency_name: s.emergency_name, emergency_phone: s.emergency_phone });
route('GET', '/api/me/details', EMPLOYEE, async ({ user }) => {
  const s = await ownStaff(user);
  return { ...myDetails(s), workplaces: await workplaces(s) };
});
route('PUT', '/api/me/details', EMPLOYEE, async ({ user, body, ip }) => {
  const s = await ownStaff(user);
  const v = { phone: str(body.phone, 40), email: str(body.email, 120).toLowerCase(), address: str(body.address, 160),
    emergency_name: str(body.emergency_name, 100), emergency_phone: str(body.emergency_phone, 40) };
  if (!v.phone) fail(400, 'Enter your contact number');
  if (!phoneOk(v.phone)) fail(400, 'Enter a valid contact number, e.g. (305) 555-0123');
  if (v.email && !EMAIL.test(v.email)) fail(400, 'Enter a valid email address');
  if (v.emergency_phone && !phoneOk(v.emergency_phone)) fail(400, 'Enter a valid emergency contact number');
  if (v.emergency_phone && !v.emergency_name) fail(400, 'Enter the name of your emergency contact');
  await tx(async () => {
    await db.prepare('UPDATE staff SET phone=?, email=?, address=?, emergency_name=?, emergency_phone=? WHERE id=?').run(v.phone, v.email, v.address, v.emergency_name, v.emergency_phone, s.id);
    await db.prepare('UPDATE users SET phone=?, email=? WHERE id=?').run(v.phone, v.email, user.id);
  });
  await audit(user.id, 'user.profile_updated', `${s.name}: contact details`, ip);
  return { user: await publicUser({ ...user, email: v.email }), details: myDetails({ ...s, ...v }) };
});
route('PUT', '/api/me/photo', EMPLOYEE, async ({ user, body, ip }) => {
  await savePhoto(user, await ownStaff(user), body, ip);
  return { user: await publicUser(user) };
});

// ---------- own leave
route('GET', '/api/me/leave', EMPLOYEE, async ({ user }) => await leaveRows('l.staff_id=?', [(await ownStaff(user)).id]));
route('POST', '/api/me/leave', EMPLOYEE, async ({ user, body, ip }) => {
  await needPerm(user, 'leave_apply', 'leave applications');
  const s = await ownStaff(user);
  if (isDate(body.start_date || '') && body.start_date < addDays(todayIn(s.timezone), -7)) fail(400, 'You can apply for leave from up to 7 days ago. Ask your manager to record anything older.');
  if (!str(body.reason, 500)) fail(400, 'Tell your manager the reason for your leave');
  const { id, type, start, end } = await addLeave(s, body, 'pending', user);
  await audit(user.id, 'leave.applied', `${s.name}: ${type} ${start} to ${end}`, ip);
  return { id, status: 'pending' };
});
route('POST', '/api/me/leave/:id/cancel', EMPLOYEE, async ({ user, params, ip }) => {
  const s = await ownStaff(user);
  const l = await db.prepare('SELECT * FROM leave_requests WHERE id=? AND staff_id=?').get(params.id, s.id) || fail(404, 'Leave request not found');
  // only while it is still waiting, checked again in the same statement
  const r = await db.prepare("UPDATE leave_requests SET status='cancelled', decided_at=? WHERE id=? AND status='pending'").run(new Date().toISOString(), l.id);
  if (!r.changes) fail(409, l.status === 'approved' ? 'This leave is already approved. Ask your manager to cancel it.' : `This request is already ${l.status}`);
  await audit(user.id, 'leave.cancelled', `${s.name}: ${l.type} ${l.start_date} to ${l.end_date}`, ip);
  return { ok: true };
});

// ---------- documents
const documentLabel = (type) => DOCUMENT_TYPES.find((t) => t.key === type)?.label ?? type;
async function documentsOf(staffId) {
  const documents = await db.prepare(`SELECT d.id, d.type, d.file_name, d.mime, d.size, d.expires_on, d.status, d.review_note, d.reviewed_at, d.created_at, u.name AS reviewed_by_name
    FROM staff_documents d LEFT JOIN users u ON u.id=d.reviewed_by WHERE d.staff_id=? ORDER BY d.id DESC`).all(staffId);
  return { documents, missing: DOCUMENT_TYPES.filter((t) => t.required && !documents.some((d) => d.type === t.key)).map((t) => t.key) };
}
/** Removes a stored file. A file that cannot be removed is only logged: its entry is already gone for everyone. */
const dropFile = async (p) => { try { await deleteDocument(p); } catch (e) { console.error('Document file not removed:', e.message); recordError('document storage', e); } };
route('GET', '/api/me/documents', EMPLOYEE, async ({ user }) => await documentsOf((await ownStaff(user)).id));
route('POST', '/api/me/documents', EMPLOYEE, async ({ user, body, ip }) => {
  const s = await ownStaff(user);
  const t = DOCUMENT_TYPES.find((x) => x.key === body.type) || fail(400, 'Choose the kind of document');
  const m = /^data:[\w.+/-]*;base64,([A-Za-z0-9+/]+=*)$/.exec(typeof body.data === 'string' ? body.data : '');
  if (!m) fail(400, 'Choose a PDF, JPEG or PNG file');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_DOCUMENT_BYTES) fail(400, 'The file is too large (max 3 MB)');
  const mime = sniffType(buf) || fail(400, 'That file is not a PDF, JPEG or PNG');
  const expires = t.expires && body.expires_on ? (isDate(body.expires_on) ? body.expires_on : fail(400, 'Enter a valid expiry date')) : null;
  if (expires && expires < todayIn(s.timezone)) fail(400, 'This document has already expired. Upload a current one.');
  const name = str(body.file_name, 120).replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_') || `${t.key}.${mime.split('/')[1]}`;
  const file = await saveDocument(s.id, buf);
  let old = []; let id;
  try {
    await tx(async () => {
      await db.prepare('SELECT id FROM staff WHERE id=? FOR UPDATE').get(s.id);
      if (!t.multiple) old = await db.prepare('SELECT id, file_path FROM staff_documents WHERE staff_id=? AND type=?').all(s.id, t.key);
      for (const o of old) await db.prepare('DELETE FROM staff_documents WHERE id=?').run(o.id);
      if ((await db.prepare('SELECT COUNT(*) AS c FROM staff_documents WHERE staff_id=?').get(s.id)).c >= MAX_DOCUMENTS) fail(400, `You can keep up to ${MAX_DOCUMENTS} documents. Remove one you no longer need.`);
      id = Number((await db.prepare('INSERT INTO staff_documents (staff_id, type, file_name, file_path, mime, size, expires_on, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(s.id, t.key, name, file, mime, buf.length, expires, new Date().toISOString())).lastInsertRowid);
    });
  } catch (e) { await dropFile(file); throw e; }
  for (const o of old) await dropFile(o.file_path);
  await audit(user.id, 'document.uploaded', `${s.name}: ${t.label}`, ip);
  return { id, status: 'pending' };
}, { bodyLimit: Math.ceil(MAX_DOCUMENT_BYTES * 4 / 3) + 10_000 });
route('DELETE', '/api/me/documents/:id', EMPLOYEE, async ({ user, params, ip }) => {
  const s = await ownStaff(user);
  const d = await db.prepare('SELECT * FROM staff_documents WHERE id=? AND staff_id=?').get(params.id, s.id) || fail(404, 'Document not found');
  if (!(await db.prepare("DELETE FROM staff_documents WHERE id=? AND status<>'approved'").run(d.id)).changes) {
    fail(409, 'Your manager has approved this document, so it stays on file. Upload a new one to replace it, or ask your manager.');
  }
  await dropFile(d.file_path);
  await audit(user.id, 'document.deleted', `${s.name}: ${documentLabel(d.type)}`, ip);
  return { ok: true };
});
/** The file itself: for the employee it belongs to, and the manager of their own hotel. */
route('GET', '/api/documents/:id/file', [...MANAGER, 'employee'], async ({ user, params, res, ip }) => {
  const d = await db.prepare('SELECT * FROM staff_documents WHERE id=?').get(params.id) || fail(404, 'Document not found');
  if (user.role === 'employee') { if (d.staff_id !== (await ownStaff(user)).id) fail(404, 'Document not found'); }
  else {
    await needPerm(user, 'staff_manage', 'staff documents');
    const s = await staffInScope(user, d.staff_id);
    await audit(user.id, 'document.opened', `${s.name}: ${documentLabel(d.type)}`, ip);
  }
  let buf;
  try { buf = await readDocument(d.file_path); } catch (e) { recordError('document storage', e); fail(404, 'This file could not be read from storage. It may need to be uploaded again.'); }
  res.writeHead(200, { 'Content-Type': d.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(d.file_name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    'Cache-Control': 'private, no-store', 'Content-Length': buf.length });
  res.end(buf);
});
route('GET', '/api/staff/:id/documents', MANAGER, async ({ user, params }) => {
  await needPerm(user, 'staff_manage', 'staff documents');
  return await documentsOf((await staffInScope(user, params.id)).id);
});
route('POST', '/api/documents/:id/review', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'staff_manage', 'staff documents');
  const d = await db.prepare('SELECT * FROM staff_documents WHERE id=?').get(params.id) || fail(404, 'Document not found');
  const s = await staffInScope(user, d.staff_id);
  const decision = ['approved', 'rejected'].includes(body.decision) ? body.decision : fail(400, 'Approve or reject');
  const note = str(body.note, 300);
  if (decision === 'rejected' && !note) fail(400, 'Tell the employee what is wrong with the document');
  await db.prepare('UPDATE staff_documents SET status=?, review_note=?, reviewed_by=?, reviewed_at=? WHERE id=?').run(decision, note, user.id, new Date().toISOString(), d.id);
  await notifyStaff(s.id, { type: 'document', severity: decision === 'rejected' ? 'warning' : 'info', message: note ? `"${note}"` : '', link: '#/documents',
    title: `${documentLabel(d.type)}: ${decision === 'approved' ? 'approved' : 'please upload it again'}` });
  await audit(user.id, `document.${decision}`, `${s.name}: ${documentLabel(d.type)}${note ? ` (${note})` : ''}`, ip);
  return { ok: true };
});

// ---------- notifications
/** Alerts about right now (break running over, shift not checked in, missing documents). They go away by themselves. */
async function employeeAlerts(user, s) {
  const st = await rulesForUser(user); const now = Date.now(); const out = []; const tz = s.timezone; const today = todayIn(tz);
  const add = (id, severity, type, at, title, message, link = '#/dashboard') => out.push({ id, severity, type, at, title, message, link });
  const [last, lastIn, onLeave, tasks, { documents, missing }] = await par([
    () => db.prepare('SELECT type, at, reason_type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id),
    () => db.prepare("SELECT at FROM events WHERE staff_id=? AND type='in' ORDER BY at DESC, id DESC LIMIT 1").get(s.id),
    () => approvedLeaveOn(s.id, today), () => ownTasks(s, true), () => documentsOf(s.id)]);
  const status = statusOf(last?.type); const nowIso = new Date(now).toISOString();
  if (status === 'on_break') {
    const limit = st.break_limits[last.reason_type] ?? 15; const left = limit - (now - Date.parse(last.at)) / 60000;
    if (left <= 0) add(`my_break_over:${last.at}`, 'critical', 'break_overdue', last.at, 'Your break is over', `${last.reason_type || 'Break'} should have ended ${fmtMin(-left)} ago - please end your break`);
    else if (left <= 5) add(`my_break_end:${last.at}`, 'warning', 'break_ending', last.at, 'Your break ends soon', `${fmtMin(Math.ceil(left))} left of ${limit} min`);
  }
  if (status !== 'off' && lastIn) {
    const over = (now - nearestInstance(s, Date.parse(lastIn.at), tz).end) / 60000;
    if (over > st.missing_checkout_minutes) add(`my_no_out:${lastIn.at}`, 'critical', 'missing_checkout', lastIn.at, "You haven't checked out", `Your shift ended ${fmtMin(over)} ago and you are still marked as working`);
  }
  if (status === 'off' && worksOn(s, today) && !onLeave) {
    const worked = lastIn ? shiftDateOf(s, Date.parse(lastIn.at), tz) : null;
    for (const inst of shiftInstances(s, today, tz)) {
      if (`${today}#${inst.part}` === worked || now > inst.end) continue;
      const mins = (inst.start - now) / 60000;
      if (mins > 0 && mins <= 60) add(`my_shift:${today}:${inst.part}`, 'info', 'shift_soon', nowIso, 'Your shift starts soon', `${clockIn(inst.start, tz)}, in ${fmtMin(Math.ceil(mins))}`);
      else if (mins <= -st.grace_minutes) add(`my_no_in:${today}:${inst.part}`, 'warning', 'not_checked_in', new Date(inst.start).toISOString(), "You haven't checked in", `Your shift started at ${clockIn(inst.start, tz)}`);
    }
  }
  const due = tasks.filter((t) => t.due_date && t.due_date <= today);
  for (const t of due) add(`my_task:${t.id}:${t.status}`, t.status === 'overdue' ? 'warning' : 'info', 'task', nowIso, t.status === 'overdue' ? `Overdue task: ${t.title}` : `Task due today: ${t.title}`, t.created_by_name ? `From ${t.created_by_name}` : '', '#/tasks');
  if (missing.length) add(`my_docs:${missing.join(',')}`, 'warning', 'document', nowIso, `${missing.length} required document${missing.length > 1 ? 's' : ''} missing`, missing.map(documentLabel).join(', '), '#/documents');
  for (const d of documents.filter((x) => x.expires_on && x.expires_on <= addDays(today, 30))) {
    const gone = d.expires_on < today;
    add(`my_doc_exp:${d.id}:${gone}`, 'warning', 'document', nowIso, `${documentLabel(d.type)} ${gone ? 'has expired' : 'expires soon'}`, `${gone ? 'Expired' : 'Expires'} on ${d.expires_on}. Upload the new one.`, '#/documents');
  }
  if (!user.totp_enabled) add('my_2fa', 'info', 'security', nowIso, 'Turn on 2-step verification', 'It protects your account even if someone learns your password', '#/profile');
  return out;
}
const noteRow = (n) => ({ id: `n:${n.id}`, severity: n.severity, type: n.type, at: n.created_at, title: n.title, message: n.message, link: n.link, read: !!n.read_at });
/** For the bell: alerts about now, and messages not read yet. */
async function employeeNotifications(user) {
  const s = await ownStaff(user);
  const [alerts, unread] = await par([() => employeeAlerts(user, s), () => db.prepare('SELECT * FROM staff_notifications WHERE staff_id=? AND read_at IS NULL ORDER BY id DESC LIMIT 50').all(s.id)]);
  return [...alerts, ...unread.map(noteRow)].sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || String(b.at).localeCompare(String(a.at)));
}
/** For the Notifications page: the same alerts, and every message of the last months, read or not. */
route('GET', '/api/me/notifications', EMPLOYEE, async ({ user }) => {
  const s = await ownStaff(user);
  const [alerts, messages] = await par([() => employeeAlerts(user, s), () => db.prepare('SELECT * FROM staff_notifications WHERE staff_id=? ORDER BY created_at DESC, id DESC LIMIT 100').all(s.id)]);
  return { alerts, messages: messages.map(noteRow) };
});
/** Marks chosen messages (ids) as read, or all of them. */
route('POST', '/api/me/notifications/read', [...MANAGER, 'employee'], async ({ user, body }) => {
  const s = await ownStaff(user);
  const ids = Array.isArray(body.ids) ? body.ids.slice(0, 100).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 2147483647) : null;
  if (ids && !ids.length) return { ok: true };
  await db.prepare(`UPDATE staff_notifications SET read_at=? WHERE staff_id=? AND read_at IS NULL${ids ? ` AND id IN ${inList(ids)}` : ''}`).run(new Date().toISOString(), s.id, ...(ids || []));
  return { ok: true };
});

// =============================================================== DEPARTMENTS
// Owners read departments too (to place a shared employee at another of their hotels); managers change them.
route('GET', '/api/departments', MGMT, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  const [desig, deps] = await par([() => db.prepare(`SELECT id, department_id, name FROM designations WHERE property_id IN ${inList(pids)} ORDER BY name`).all(...pids),
  () => db.prepare(`SELECT d.id, d.property_id, d.name, d.created_at, p.name AS property_name,
      (SELECT COUNT(*) FROM staff s WHERE s.department_id=d.id AND s.active=1) AS staff_count,
      (SELECT COUNT(*) FROM staff s WHERE s.department_id=d.id AND s.active=1
        AND (SELECT type FROM events WHERE staff_id=s.id ORDER BY at DESC, id DESC LIMIT 1) IN ('in','break_end','break_start')) AS working_now
    FROM departments d JOIN properties p ON p.id=d.property_id WHERE d.property_id IN ${inList(pids)} ORDER BY p.name, d.name`).all(...pids)]);
  return deps.map((d) => ({ ...d, designations: desig.filter((x) => x.department_id === d.id).map(({ id, name }) => ({ id, name })) }));
});
route('POST', '/api/departments', MANAGER, async ({ user, body, ip }) => {
  await needPerm(user, 'departments_manage', 'managing departments');
  const pid = user.property_id;
  const name = need(str(body.name, 60), 'Department name');
  if (await db.prepare('SELECT 1 FROM departments WHERE property_id=? AND lower(name)=lower(?)').get(pid, name)) fail(409, 'This property already has a department with that name');
  const id = Number((await db.prepare('INSERT INTO departments (property_id, name, created_at) VALUES (?,?,?)').run(pid, name, new Date().toISOString())).lastInsertRowid);
  await audit(user.id, 'department.created', `${name} (property #${pid})`, ip);
  return { id };
});
async function departmentInScope(user, id) {
  const d = await db.prepare('SELECT * FROM departments WHERE id=?').get(id) || fail(404, 'Department not found');
  await assertProperty(user, d.property_id);
  return d;
}
route('PUT', '/api/departments/:id', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'departments_manage', 'managing departments');
  const d = await departmentInScope(user, params.id);
  const name = need(str(body.name, 60), 'Department name');
  if (await db.prepare('SELECT 1 FROM departments WHERE property_id=? AND lower(name)=lower(?) AND id<>?').get(d.property_id, name, d.id)) fail(409, 'This property already has a department with that name');
  await db.prepare('UPDATE departments SET name=? WHERE id=?').run(name, d.id);
  await audit(user.id, 'department.renamed', `${d.name} -> ${name}`, ip);
  return { ok: true };
});
route('DELETE', '/api/departments/:id', MANAGER, async ({ user, params, ip }) => {
  await needPerm(user, 'departments_manage', 'managing departments');
  const d = await departmentInScope(user, params.id);
  await tx(async () => {
    await db.prepare('UPDATE staff SET department_id=NULL WHERE department_id=?').run(d.id);
    await db.prepare('UPDATE staff_assignments SET department_id=NULL WHERE department_id=?').run(d.id);
    await db.prepare('DELETE FROM designations WHERE department_id=?').run(d.id);
    await db.prepare('DELETE FROM departments WHERE id=?').run(d.id);
  });
  await audit(user.id, 'department.deleted', d.name, ip);
  return { ok: true };
});
/** Job titles (designations) inside a department. */
route('POST', '/api/departments/:id/designations', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'departments_manage', 'managing departments');
  const d = await departmentInScope(user, params.id);
  const name = need(str(body.name, 60), 'Job title');
  if (await db.prepare('SELECT 1 FROM designations WHERE department_id=? AND lower(name)=lower(?)').get(d.id, name)) fail(409, `${d.name} already has that job title`);
  const id = Number((await db.prepare('INSERT INTO designations (property_id, department_id, name, created_at) VALUES (?,?,?,?)').run(d.property_id, d.id, name, new Date().toISOString())).lastInsertRowid);
  await audit(user.id, 'designation.created', `${name} (${d.name})`, ip);
  return { id };
});
route('DELETE', '/api/designations/:id', MANAGER, async ({ user, params, ip }) => {
  await needPerm(user, 'departments_manage', 'managing departments');
  const x = await db.prepare('SELECT * FROM designations WHERE id=?').get(params.id) || fail(404, 'Job title not found');
  await assertProperty(user, x.property_id);
  await db.prepare('DELETE FROM designations WHERE id=?').run(x.id);
  await audit(user.id, 'designation.deleted', x.name, ip);
  return { ok: true };
});

// ==================================================================== ROSTER
/** One week (Mon-Sun) of scheduled shifts, approved/pending leave and recorded hours. */
async function rosterFor(pids, weekParam, onlyStaffId) {
  const tz = pids.length === 1 ? (await db.prepare('SELECT timezone FROM properties WHERE id=?').get(pids[0])).timezone : (await getSettings()).timezone;
  const today = todayIn(tz);
  const base = isDate(weekParam || '') ? weekParam : today;
  const start = addDays(base, -((weekdayOf(base) + 6) % 7));
  const end = addDays(start, 6);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const staff = await db.prepare(`SELECT s.id, s.name, s.position, s.shift_start, s.shift_end, s.split_start, s.split_end, s.work_days, s.hire_date, s.created_at, s.user_id, s.property_id,
      d.name AS department, d.id AS department_id, p.timezone FROM staff s JOIN properties p ON p.id=s.property_id LEFT JOIN departments d ON d.id=s.department_id
    WHERE s.property_id IN ${inList(pids)} AND s.active=1 ${onlyStaffId ? 'AND s.id=?' : ''} ORDER BY d.name IS NULL, d.name, s.name`).all(...pids, ...(onlyStaffId ? [onlyStaffId] : []));
  const ids = staff.map((s) => s.id); const userIds = staff.map((s) => s.user_id).filter(Boolean);
  const [leave, evs, managers] = await par([
    () => leaveMap(ids, start, end),
    () => (ids.length ? db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
      WHERE staff_id IN ${inList(ids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...ids, start, addDays(end, 1)) : []),
    () => (userIds.length ? db.prepare(`SELECT id FROM users WHERE role='manager' AND id IN ${inList(userIds)}`).all(...userIds) : []),
  ]);
  const worked = new Map();
  if (ids.length) {
    for (const sh of buildShifts(evs).filter((x) => x.date >= start && x.date <= end)) {
      const k = `${sh.staff_id}|${sh.date}`;
      const w = worked.get(k) || { ms: 0, late: 0 };
      w.ms += sh.workedMs; w.late = Math.max(w.late, sh.late);
      worked.set(k, w);
    }
  }
  const managerIds = new Set(managers.map((u) => u.id));
  const rows = staff.map((s) => ({
    id: s.id, name: s.name, position: s.position, department: s.department, department_id: s.department_id, is_manager: managerIds.has(s.user_id),
    shift_start: s.shift_start, shift_end: s.shift_end, split_start: s.split_start, split_end: s.split_end, work_days: s.work_days,
    days: dates.map((d) => {
      const w = worked.get(`${s.id}|${d}`);
      return { date: d, scheduled: worksOn(s, d), leave: leave.get(`${s.id}|${d}`) || null, hours: w ? round1(w.ms / 3600000) : 0, late: w?.late || 0 };
    }),
  }));
  const totals = dates.map((d, i) => ({ date: d, scheduled: rows.filter((r) => r.days[i].scheduled && r.days[i].leave?.status !== 'approved').length,
    onLeave: rows.filter((r) => r.days[i].leave?.status === 'approved').length }));
  return { start, end, today, dates, rows, totals, timezone: tz };
}
route('GET', '/api/roster', MANAGER, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  if (pids.length !== 1) fail(400, 'Choose a property');
  return await rosterFor(pids, query.get('week'));
});

// ================================================================ EVENTS
route('GET', '/api/events', MANAGER, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  const where = [`e.property_id IN ${inList(pids)}`];
  const args = [...pids];
  const sid = Number(query.get('staff_id'));
  if (sid) { where.push('e.staff_id=?'); args.push(sid); }
  const from = query.get('from'); const to = query.get('to');
  if (from && isDate(from)) { where.push('e.local_date>=?'); args.push(from); }
  if (to && isDate(to)) { where.push('e.local_date<=?'); args.push(to); }
  const type = query.get('type');
  if (['in', 'out', 'break_start', 'break_end'].includes(type)) { where.push('e.type=?'); args.push(type); }
  if (query.get('late') === '1') where.push('e.late_minutes>0');
  return await db.prepare(`SELECT e.id, e.staff_id, e.property_id, e.type, e.reason_type, e.note, e.at, e.local_date, e.late_minutes,
      e.edited_at, e.edit_reason, e.original_at, e.distance_m, s.name AS staff_name, s.position, p.name AS property_name, p.timezone,
      u.name AS recorded_by_name, ed.name AS edited_by_name, (s.user_id=?)::int AS mine,
      (SELECT status FROM correction_requests c WHERE c.event_id=e.id ORDER BY c.id DESC LIMIT 1) AS correction_status
    FROM events e JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id
    LEFT JOIN users u ON u.id=e.recorded_by LEFT JOIN users ed ON ed.id=e.edited_by
    WHERE ${where.join(' AND ')} ORDER BY e.at DESC, e.id DESC LIMIT 1000`).all(user.id, ...args);
});

/** Moves one attendance entry to a new time (kept between the person's previous and next entries). The original time is kept. */
async function applyCorrection(e, at, { by, reason, note }) {
  if (at.getTime() > Date.now()) fail(400, 'A corrected time cannot be in the future');
  const prev = await db.prepare('SELECT at FROM events WHERE staff_id=? AND (at<? OR (at=? AND id<?)) ORDER BY at DESC, id DESC LIMIT 1').get(e.staff_id, e.at, e.at, e.id);
  const next = await db.prepare('SELECT at FROM events WHERE staff_id=? AND (at>? OR (at=? AND id>?)) ORDER BY at, id LIMIT 1').get(e.staff_id, e.at, e.at, e.id);
  if ((prev && at.getTime() <= Date.parse(prev.at)) || (next && at.getTime() >= Date.parse(next.at))) {
    fail(400, 'The corrected time must stay between the previous and next entries for this person');
  }
  const person = await db.prepare('SELECT shift_start, shift_end, split_start, split_end FROM staff WHERE id=?').get(e.staff_id);
  const late = e.type === 'in' ? lateForShift(at, person, e.timezone, (await rulesForProperty(e.property_id)).grace_minutes) : 0;
  await db.prepare(`UPDATE events SET at=?, local_date=?, late_minutes=?, note=?, edited_by=?, edited_at=?, edit_reason=?, original_at=COALESCE(original_at, at) WHERE id=?`)
    .run(at.toISOString(), localParts(at, e.timezone).date, late, note ?? e.note, by, new Date().toISOString(), reason, e.id);
  const before = Date.parse(e.at);
  if (before !== at.getTime()) await notifyStaff(e.staff_id, { type: 'correction_request', title: `Your ${EVENT_TEXT[e.type]} time was corrected`, link: '#/attendance',
    message: `${dayText(localParts(new Date(before), e.timezone).date)}: ${clockIn(before, e.timezone)} is now ${clockIn(at.getTime(), e.timezone)} - "${reason}"` });
}
const eventById = async (id) => await db.prepare('SELECT e.*, s.name AS staff_name, s.user_id AS staff_user_id, p.timezone FROM events e JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id WHERE e.id=?')
  .get(id) || fail(404, 'Entry not found');

route('PATCH', '/api/events/:id', MANAGER, async ({ user, body, params, ip }) => {
  await needPerm(user, 'attendance_correct', 'attendance corrections');
  const e = await eventById(params.id);
  await assertProperty(user, e.property_id);
  if (e.staff_user_id === user.id) fail(403, 'You cannot correct your own attendance entries. Send a correction request to your owner instead.');
  const reason = need(str(body.edit_reason, 200), 'A reason for the correction');
  if (!isDate(body.date || '') || !HHMM.test(body.time || '')) fail(400, 'Enter a valid date and time');
  const at = zonedToUtc(body.date, toMin(body.time), e.timezone);
  await applyCorrection(e, at, { by: user.id, reason, note: body.note === undefined ? e.note : str(body.note, 300) });
  await audit(user.id, 'event.corrected', `${e.staff_name} ${e.type}: ${e.at} -> ${at.toISOString()} (${reason})`, ip);
  return { ok: true };
});

// ------------------------------------------- correction requests (a manager's own attendance -> their owner)
route('POST', '/api/corrections', MANAGER, async ({ user, body, ip }) => {
  const e = await eventById(Number(body.event_id));
  if (e.staff_user_id !== user.id) fail(403, 'Use "Correct" for other people\'s entries. Requests are only for your own attendance.');
  if (await db.prepare("SELECT 1 FROM correction_requests WHERE event_id=? AND status='pending'").get(e.id)) fail(409, 'You already asked for this entry to be corrected');
  const reason = need(str(body.reason, 300), 'A reason');
  if (!isDate(body.date || '') || !HHMM.test(body.time || '')) fail(400, 'Enter a valid date and time');
  const at = zonedToUtc(body.date, toMin(body.time), e.timezone);
  if (at.getTime() > Date.now()) fail(400, 'A corrected time cannot be in the future');
  const id = Number((await db.prepare(`INSERT INTO correction_requests (event_id, staff_id, property_id, requested_by, current_at, requested_at, reason, created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(e.id, e.staff_id, e.property_id, user.id, e.at, at.toISOString(), reason, new Date().toISOString())).lastInsertRowid);
  await audit(user.id, 'correction.requested', `${e.type}: ${e.at} -> ${at.toISOString()} (${reason})`, ip);
  return { id };
});
const correctionRows = async (where, args) => await db.prepare(`SELECT c.*, e.type, s.name AS staff_name, p.name AS property_name, p.timezone, u.name AS decided_by_name
  FROM correction_requests c JOIN events e ON e.id=c.event_id JOIN staff s ON s.id=c.staff_id JOIN properties p ON p.id=c.property_id LEFT JOIN users u ON u.id=c.decided_by
  WHERE ${where} ORDER BY (c.status='pending') DESC, c.id DESC LIMIT 200`).all(...args);
route('GET', '/api/corrections', MANAGER, async ({ user }) => await correctionRows('c.requested_by=?', [user.id]));
route('POST', '/api/corrections/:id/cancel', MANAGER, async ({ user, params, ip }) => {
  const c = await db.prepare("SELECT * FROM correction_requests WHERE id=? AND requested_by=? AND status='pending'").get(params.id, user.id) || fail(404, 'Request not found');
  await db.prepare("UPDATE correction_requests SET status='cancelled', decided_at=? WHERE id=?").run(new Date().toISOString(), c.id);
  await audit(user.id, 'correction.cancelled', `#${c.id}`, ip);
  return { ok: true };
});
route('GET', '/api/owner/corrections', OWNER, async ({ user }) => {
  const ids = await scopeIds(user);
  return await correctionRows(`c.property_id IN ${inList(ids)}`, ids);
});
route('POST', '/api/owner/corrections/:id', OWNER, async ({ user, body, params, ip }) => {
  const c = await db.prepare('SELECT * FROM correction_requests WHERE id=?').get(params.id) || fail(404, 'Request not found');
  await assertProperty(user, c.property_id);
  if (c.status !== 'pending') fail(409, `This request was already ${c.status}`);
  const decision = body.decision === 'approved' ? 'approved' : body.decision === 'rejected' ? 'rejected' : fail(400, 'Approve or reject');
  const note = str(body.note, 300);
  if (decision === 'rejected' && !note) fail(400, 'Give a short reason so your manager knows why');
  const e = await eventById(c.event_id);
  await tx(async () => {
    if (decision === 'approved') await applyCorrection(e, new Date(c.requested_at), { by: user.id, reason: `Approved request: ${c.reason}` });
    await db.prepare('UPDATE correction_requests SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?').run(decision, user.id, new Date().toISOString(), note, c.id);
  });
  await audit(user.id, `correction.${decision}`, `${e.staff_name} ${e.type}: ${c.current_at} -> ${c.requested_at}${note ? ` (${note})` : ''}`, ip, c.property_id);
  return { ok: true };
});

// --------------------------------------------- shared employees (an owner lets someone also work at another of their hotels)
route('POST', '/api/owner/assignments', OWNER, async ({ user, body, ip }) => {
  const s = await db.prepare('SELECT s.*, u.role AS account_role FROM staff s LEFT JOIN users u ON u.id=s.user_id WHERE s.id=?').get(Number(body.staff_id)) || fail(404, 'Employee not found');
  await assertProperty(user, s.property_id);
  if (s.account_role === 'manager') fail(400, 'Managers run one hotel and cannot be shared');
  const pid = Number(body.property_id);
  await assertProperty(user, pid);
  if (pid === s.property_id) fail(400, `${s.name} already works at that hotel`);
  const dep = body.department_id ? Number(body.department_id) : null;
  if (dep && !await db.prepare('SELECT 1 FROM departments WHERE id=? AND property_id=?').get(dep, pid)) fail(400, 'Choose a department at that hotel');
  const position = str(body.position, 60);
  await db.prepare(`INSERT INTO staff_assignments (staff_id, property_id, department_id, position, active, created_by, created_at) VALUES (?,?,?,?,1,?,?)
    ON CONFLICT(staff_id, property_id) DO UPDATE SET department_id=excluded.department_id, position=excluded.position, active=1`)
    .run(s.id, pid, dep, position, user.id, new Date().toISOString());
  const pname = (await db.prepare('SELECT name FROM properties WHERE id=?').get(pid)).name;
  await audit(user.id, 'staff.assigned', `${s.name} can also work at ${pname}`, ip, pid);
  return { ok: true };
});
route('DELETE', '/api/owner/assignments/:id', OWNER, async ({ user, params, ip }) => {
  const a = await db.prepare('SELECT a.*, s.name, p.name AS pname FROM staff_assignments a JOIN staff s ON s.id=a.staff_id JOIN properties p ON p.id=a.property_id WHERE a.id=?').get(params.id) || fail(404, 'Not found');
  await assertProperty(user, a.property_id);
  const lastIn = await db.prepare("SELECT property_id FROM events WHERE staff_id=? AND type='in' ORDER BY at DESC, id DESC LIMIT 1").get(a.staff_id);
  const st = statusOf((await db.prepare('SELECT type FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(a.staff_id))?.type);
  if (st !== 'off' && lastIn?.property_id === a.property_id) fail(400, `${a.name} is checked in at ${a.pname} right now. Remove them after they check out.`);
  await db.prepare('UPDATE staff_assignments SET active=0 WHERE id=?').run(a.id);
  await audit(user.id, 'staff.unassigned', `${a.name} no longer works at ${a.pname}`, ip, a.property_id);
  return { ok: true };
});

// ====================================================== TODAY / ANALYTICS
async function shiftsFor(pids, from, to) {
  const rows = await db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE property_id IN ${inList(pids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...pids, from, addDays(to, 1));
  return buildShifts(rows).filter((s) => s.date >= from && s.date <= to);
}

/** Who is scheduled today (shift already started), who showed up, who hasn't. */
async function todayRoster(p, rows) {
  const now = Date.now(); const today = todayIn(p.timezone);
  let scheduled = 0; let present = 0; const missing = [];
  const yesterday = addDays(today, -1);
  const leave = await leaveMap(rows.map((r) => r.id), yesterday, today);
  for (const s of rows) {
    // today's shift once it has started, plus an overnight shift from yesterday that is still running
    for (const d of [yesterday, today]) {
      if (!worksOn(s, d) || leave.get(`${s.id}|${d}`)?.status === 'approved') continue;
      // a split shift counts once a day; the person is "not in" only while one of its parts is running
      const parts = shiftInstances(s, d, p.timezone).filter((inst) => now >= inst.start && !(d === yesterday && now >= inst.end));
      if (!parts.length) continue;
      scheduled++;
      const came = s.in_at && Date.parse(s.in_at) >= parts[0].start - 3 * 3600000;
      if (came) present++;
      else { const run = parts.find((inst) => now < inst.end); if (run) missing.push({ id: s.id, name: s.name, position: s.position, start: new Date(run.start).toISOString() }); }
    }
  }
  return { today, scheduled, present, missing };
}

async function hoursChart(props, days = 7) {
  const chart = Array.from({ length: days }, () => ({ hours: 0 }));
  const all = await par(props.map((p) => () => { const today = todayIn(p.timezone); return shiftsFor([p.id], addDays(today, -(days - 1)), today); }));
  for (const [i, p] of props.entries()) {
    const today = todayIn(p.timezone); const from = addDays(today, -(days - 1));
    for (const s of all[i]) {
      const idx = Math.round((Date.parse(s.date) - Date.parse(from)) / 86400000);
      if (chart[idx]) chart[idx].hours += s.workedMs / 3600000;
    }
  }
  const refToday = todayIn(props.length === 1 ? props[0].timezone : (await getSettings()).timezone);
  chart.forEach((c, i) => { c.date = addDays(refToday, i - (days - 1)); c.hours = round1(c.hours); });
  return chart;
}

async function recentEvents(pids, limit = 12) {
  return await db.prepare(`SELECT e.id, e.type, e.reason_type, e.note, e.at, e.late_minutes, e.staff_id, s.name AS staff_name, p.name AS property_name, p.timezone
    FROM events e JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id
    WHERE e.property_id IN ${inList(pids)} ORDER BY e.at DESC, e.id DESC LIMIT ?`).all(...pids, limit);
}

/**
 * Announcements go one level down: a super admin writes to owners (all, or chosen owners); an owner writes to the
 * managers of their hotels (all, or chosen hotels). Employees don't receive announcements.
 * Each row carries direction: 'out' (you sent it) or 'in' (sent to you).
 */
async function announcementsFor(user, includeInactive = false) {
  const base = `SELECT a.*, u.name AS author, u.company AS author_company FROM announcements a LEFT JOIN users u ON u.id=a.created_by`;
  const read = (where, ...args) => () => db.prepare(`${base} WHERE ${where} ORDER BY a.id DESC`).all(...args);
  const active = includeInactive ? '' : 'AND a.active=1';
  const [hotels, owners, received, sent] = await par([
    () => db.prepare('SELECT id, name FROM properties').all(),
    () => db.prepare("SELECT id, name, company FROM users WHERE role='owner'").all(),
    isOwnerUser(user) ? read("a.audience='owners' AND a.active=1 AND (a.targets='' OR (','||a.targets||',') LIKE ?)", `%,${user.id},%`)
      : user.role === 'manager' ? read("a.audience='managers' AND a.active=1 AND (','||a.targets||',') LIKE ?", `%,${Number(user.property_id)},%`) : () => [],
    isAdminUser(user) ? read(`a.audience='owners' ${active}`) : isOwnerUser(user) ? read(`a.audience='managers' AND a.created_by=? ${active}`, user.id) : () => [],
  ]);
  const hotel = new Map(hotels.map((p) => [p.id, p.name]));
  const ownerName = new Map(owners.map((o) => [o.id, `${o.name} (${o.company})`]));
  const shape = (a, direction) => {
    const ids = a.targets ? a.targets.split(',').map(Number).filter(Boolean) : [];
    const names = ids.map((i) => (a.audience === 'owners' ? ownerName : hotel).get(i)).filter(Boolean);
    return { ...a, direction, target_ids: ids, target_names: names, to_label: a.audience === 'owners' ? (names.length ? names.join(', ') : 'All owners') : names.join(', ') };
  };
  return [...received.map((a) => shape(a, 'in')), ...sent.map((a) => shape(a, 'out'))];
}

// ---------------------------------------------------------- notifications
const SEVERITY = { critical: 0, warning: 1, info: 2 };
async function computeNotifications(user, pids) {
  const now = Date.now(); const out = [];
  const rules = new Map(); const rulesOf = async (p) => { if (!rules.has(p.owner_id)) rules.set(p.owner_id, await getRules(p.owner_id)); return rules.get(p.owner_id); };
  // an owner hears about their managers (late, not in, no check-out); a manager about everyone at their hotel
  const owner = isOwnerUser(user);
  // someone working at another hotel right now is that hotel's to watch
  const utcToday = new Date().toISOString().slice(0, 10);
  const none = () => []; const forOwner = (f) => (owner ? f : none); const forManager = (f) => (owner ? none : f);
  // everything below is read at the same time
  const [propRows, { board, leave }, lateRows, announced, noManager, requests, toReview, taskRows, answered, docRows, pendingLeave] = await par([
    () => db.prepare(`SELECT id, name, timezone, owner_id, active, latitude FROM properties WHERE id IN ${inList(pids)}`).all(...pids),
    async () => {
      const rows = (await staffBoard(pids, false, !owner)).filter((r) => (!owner || r.account_role === 'manager') && !r.busy_elsewhere);
      return { board: rows, leave: await leaveMap(rows.map((r) => r.id), addDays(utcToday, -2), addDays(utcToday, 1)) }; // covers yesterday and today in every time zone
    },
    () => db.prepare(`SELECT e.id, e.at, e.late_minutes, e.note, e.local_date, e.property_id, s.id AS sid, s.name FROM events e JOIN staff s ON s.id=e.staff_id
      WHERE e.property_id IN ${inList(pids)} AND e.type='in' AND e.local_date>=? AND e.late_minutes>0 ${owner ? "AND s.user_id IN (SELECT id FROM users WHERE role='manager')" : ''} ORDER BY e.id`).all(...pids, addDays(utcToday, -1)),
    () => announcementsFor(user),
    forOwner(() => db.prepare(`SELECT id, name FROM properties p WHERE owner_id=? AND active=1 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.property_id=p.id AND u.role='manager' AND u.active=1)`).all(user.id)),
    forOwner(() => db.prepare(`SELECT c.id, c.created_at, c.reason, s.name, p.id AS pid, p.name AS pname FROM correction_requests c JOIN staff s ON s.id=c.staff_id
        JOIN properties p ON p.id=c.property_id WHERE c.status='pending' AND p.owner_id=?`).all(user.id)),
    // emergency and medical breaks from the last week that the manager has not reviewed yet
    forManager(() => db.prepare(`SELECT e.id, e.reason_type, e.note, e.at, s.id AS sid, s.name, p.id AS pid, p.name AS pname, p.timezone FROM events e
      JOIN staff s ON s.id=e.staff_id JOIN properties p ON p.id=e.property_id
      WHERE e.type='break_start' AND e.reason_type IN ${inList(REVIEW_BREAKS)} AND e.property_id IN ${inList(pids)} AND e.at>=?
      AND NOT EXISTS (SELECT 1 FROM break_reviews r WHERE r.event_id=e.id)`).all(...REVIEW_BREAKS, ...pids, new Date(now - 7 * 864e5).toISOString())),
    // tasks that are late, and the ones finished in the last day
    forManager(() => db.prepare(`SELECT t.id, t.title, t.due_date, t.done_at, t.done_note, t.created_at, s.name, p.timezone FROM staff_tasks t JOIN staff s ON s.id=t.staff_id JOIN properties p ON p.id=t.property_id
      WHERE t.property_id IN ${inList(pids)} AND s.active=1 AND ((t.done_at IS NULL AND t.due_date IS NOT NULL) OR t.done_at>=?)`).all(...pids, new Date(now - 864e5).toISOString())),
    // the owner's answer to the manager's own correction requests
    forManager(() => db.prepare("SELECT id, status, decided_at, decision_note FROM correction_requests WHERE requested_by=? AND status IN ('approved','rejected') AND decided_at>=?")
      .all(user.id, new Date(now - 3 * 864e5).toISOString())),
    forManager(() => db.prepare(`SELECT s.id, s.name, p.id AS pid, p.name AS pname, COUNT(*) AS c, MAX(d.created_at) AS at FROM staff_documents d JOIN staff s ON s.id=d.staff_id
      JOIN properties p ON p.id=s.property_id WHERE d.status='pending' AND s.active=1 AND s.property_id IN ${inList(pids)} GROUP BY s.id, s.name, p.id, p.name`).all(...pids)),
    forManager(() => db.prepare(`SELECT l.property_id, p.name, COUNT(*) AS c, MAX(l.created_at) AS at FROM leave_requests l JOIN properties p ON p.id=l.property_id
    WHERE l.status='pending' AND l.property_id IN ${inList(pids)} GROUP BY l.property_id, p.name`).all(...pids)),
  ]);
  const props = new Map(propRows.map((p) => [p.id, p]));
  for (const s of board) {
    const p = props.get(s.property_id); const tz = p.timezone; const st = await rulesOf(p);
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
      const inst = nearestInstance(s, Date.parse(s.in_at), tz);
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
        if (!worksOn(s, d) || leave.get(`${s.id}|${d}`)?.status === 'approved') continue;
        for (const inst of shiftInstances(s, d, tz)) {
          if (now < inst.start + st.no_show_minutes * 60000 || now > inst.end) continue;
          if (s.in_at && Date.parse(s.in_at) >= inst.start - 3 * 3600000) continue;
          out.push({ ...base, id: `no_show:${s.id}:${d}${inst.part ? ':2' : ''}`, severity: 'warning', type: 'not_checked_in', at: new Date(inst.start).toISOString(),
            title: `${s.name} hasn't checked in`, message: `${inst.part ? 'Second part of the split shift' : 'Shift'} started at ${clockIn(inst.start, tz)} - ${fmtMin((now - inst.start) / 60000)} ago` });
        }
      }
    }
  }
  for (const p of props.values()) {
    const today = todayIn(p.timezone);
    const rows = lateRows.filter((e) => e.property_id === p.id && e.local_date === today);
    for (const e of rows) out.push({ id: `late:${e.id}`, severity: 'info', type: 'late', at: e.at, staff_id: e.sid, staff_name: e.name,
      property_id: p.id, property_name: p.name, timezone: p.timezone,
      title: `${e.name} checked in late`, message: `${e.late_minutes} min after shift start${e.note ? ` - "${e.note}"` : ''}` });
  }
  if (isOwnerUser(user)) {
    for (const p of props.values()) if (p.active && p.latitude == null && (await rulesOf(p)).require_location) out.push({ id: `no_location:${p.id}`, severity: 'warning', type: 'no_location', at: new Date(now).toISOString(), property_id: p.id, property_name: p.name, link: `#/properties/${p.id}`,
      title: `Set the location of ${p.name}`, message: 'Nobody can check in or out there until you do. Open the hotel and select Edit hotel.' });
    for (const p of noManager) {
      out.push({ id: `no_manager:${p.id}`, severity: 'warning', type: 'no_manager', at: new Date().toISOString(), property_id: p.id, property_name: p.name, link: '#/managers',
        title: `${p.name} has no manager`, message: 'Create a manager account under Managers so attendance can be recorded there' });
    }
    for (const a of announced.filter((x) => x.direction === 'in')) out.push({ id: `ann:${a.id}`, severity: a.priority === 'high' ? 'warning' : 'info', type: 'announcement',
      at: a.created_at, title: a.title, message: a.body, author: a.author, link: '#/announcements' });
    // a manager asked to fix their own attendance
    for (const c of requests) {
      out.push({ id: `corr_req:${c.id}`, severity: 'warning', type: 'correction_request', at: c.created_at, property_id: c.pid, property_name: c.pname, link: '#/logs',
        title: `${c.name} asks you to correct their attendance`, message: `"${c.reason}" · approve or reject under Manager attendance` });
    }
    return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || String(b.at).localeCompare(String(a.at)));
  } else {
    for (const a of announced) out.push({ id: `ann:${a.id}`, severity: a.priority === 'high' ? 'warning' : 'info', type: 'announcement',
      at: a.created_at, title: a.title, message: a.body, author: a.author });
  }
  for (const b of toReview) {
    out.push({ id: `break_review:${b.id}`, severity: 'warning', type: 'break_review', at: b.at, staff_id: b.sid, staff_name: b.name,
      property_id: b.pid, property_name: b.pname, timezone: b.timezone, link: '#/breaks',
      title: `${b.reason_type} break to review: ${b.name}`, message: `${b.note ? `"${b.note}" · ` : ''}mark it reviewed under Breaks` });
  }
  for (const t of taskRows) {
    if (t.done_at) out.push({ id: `task_done:${t.id}:${t.done_at}`, severity: 'info', type: 'task', at: t.done_at, link: '#/tasks', title: `${t.name} finished a task`, message: `${t.title}${t.done_note ? ` - "${t.done_note}"` : ''}` });
    else if (t.due_date < todayIn(t.timezone)) out.push({ id: `task_late:${t.id}:${t.due_date}`, severity: 'warning', type: 'task', at: new Date(now).toISOString(), link: '#/tasks', title: `Task overdue: ${t.title}`, message: `${t.name}, due ${dayText(t.due_date)}` });
  }
  // the manager's own shift: messages from the owner, and a reminder in the last hour before it starts
  const me = board.find((r) => r.user_id === user.id);
  if (me) {
    for (const n of await db.prepare('SELECT * FROM staff_notifications WHERE staff_id=? AND read_at IS NULL ORDER BY id DESC LIMIT 50').all(me.id)) out.push(noteRow(n));
    const w = shiftWindow(me, me.timezone, { early: 0, leave, lastInAt: me.in_at });
    if (me.status === 'off' && w.next && w.next.start - now <= 3600000) out.push({ id: `my_shift:${instanceKey(w.next)}`, severity: 'info', type: 'shift_soon', at: new Date(now).toISOString(), link: '#/mytime',
      title: 'Your shift starts soon', message: `${clockIn(w.next.start, me.timezone)}, in ${fmtMin(Math.ceil((w.next.start - now) / 60000))}` });
  }
  for (const p of props.values()) if (p.latitude == null && (await rulesOf(p)).require_location) out.push({ id: `no_location:${p.id}`, severity: 'warning', type: 'no_location', at: new Date(now).toISOString(), property_id: p.id, property_name: p.name, link: '#/settings',
    title: 'The hotel\'s location is not set', message: 'Nobody can check in or out until the owner sets it under My Hotels' });
  for (const c of answered) {
    out.push({ id: `corr_done:${c.id}`, severity: c.status === 'rejected' ? 'warning' : 'info', type: 'correction_request', at: c.decided_at, link: '#/mytime',
      title: `Your owner ${c.status} your correction request`, message: c.decision_note ? `"${c.decision_note}"` : (c.status === 'approved' ? 'Your attendance entry was updated' : '') });
  }
  for (const r of docRows) {
    out.push({ id: `docs:${r.id}:${r.at}`, severity: 'info', type: 'document', at: r.at, staff_id: r.id, staff_name: r.name, property_id: r.pid, property_name: r.pname,
      title: `${r.c} document${r.c > 1 ? 's' : ''} from ${r.name} to check`, message: 'Approve or reject them on their staff page' });
  }
  for (const l of pendingLeave) out.push({ id: `leave_req:${l.property_id}:${l.c}:${l.at}`, severity: 'info', type: 'leave_request', at: l.at, property_id: l.property_id, property_name: l.name,
    link: '#/leave', title: `${l.c} leave application${l.c > 1 ? 's' : ''} waiting`, message: multiProp(user) ? `At ${l.name}` : 'Approve or reject them under Leave' });
  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || String(b.at).localeCompare(String(a.at)));
}

/** The super admin hears about the platform: owners, hotels without an owner and account security - nothing from inside a hotel. */
async function platformNotifications(user) {
  const now = new Date().toISOString(); const out = [];
  const [initial, empty, due, none] = await par([
    () => db.prepare("SELECT id, name, company FROM users WHERE role='owner' AND active=1 AND default_password=1").all(),
    () => db.prepare("SELECT id, name, company FROM users u WHERE role='owner' AND active=1 AND NOT EXISTS (SELECT 1 FROM properties p WHERE p.owner_id=u.id)").all(),
    () => invoiceRows("i.status='due'", []),
    () => db.prepare('SELECT COUNT(*) AS c FROM properties WHERE owner_id IS NULL').get()]);
  for (const o of initial) {
    out.push({ id: `owner_pw:${o.id}`, severity: 'warning', type: 'security', at: now, link: `#/owners/${o.id}`,
      title: `${o.name} still uses the initial password`, message: `${o.company} - reset their password so only they can sign in` });
  }
  for (const o of empty) {
    out.push({ id: `owner_empty:${o.id}`, severity: 'info', type: 'no_manager', at: now, link: `#/owners/${o.id}`,
      title: `${o.name} has no hotels yet`, message: `Add a hotel for ${o.company}, or the owner can register one after signing in` });
  }
  for (const i of due.filter((x) => x.overdue)) {
    out.push({ id: `overdue:${i.id}`, severity: 'warning', type: 'billing', at: i.due_on, link: '#/billing',
      title: `${i.owner_name} has an overdue invoice`, message: `${i.number} for $${i.amount} was due ${i.due_on} (${i.company})` });
  }
  const unowned = none.c;
  if (unowned) out.push({ id: `unowned:${unowned}`, severity: 'warning', type: 'no_manager', at: now, link: '#/owners',
    title: `${unowned} hotel${unowned > 1 ? 's have' : ' has'} no owner`, message: 'Open an owner and tick their hotels so someone looks after them' });
  if (!user.totp_enabled) out.push({ id: 'security:my_2fa', severity: 'info', type: 'security', at: now, link: '#/profile',
    title: 'Your super admin account has no 2-step verification', message: 'Turn on MFA in My Profile so a stolen password alone cannot open the whole platform' });
  return out.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity]);
}
route('GET', '/api/notifications', ANY, async ({ user, query }) => (isAdminUser(user) ? await platformNotifications(user) : user.role === 'employee' ? await employeeNotifications(user) : await computeNotifications(user, await propsFromQuery(user, query))));

// ----------------------------------------------- property dashboard (manager view)
route('GET', '/api/dashboard', MANAGER, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  if (pids.length !== 1) fail(400, 'Choose a property');
  const p = await db.prepare('SELECT id, name, type, city, address, phone, timezone FROM properties WHERE id=?').get(pids[0]);
  const today = todayIn(p.timezone);
  const [{ board, roster }, shiftsToday, { c: lateToday }, chart, recent, announcements, breaksToReview, leaveWaiting, onLeaveToday] = await par([
    async () => { const rows = await staffBoard(pids, false, true); return { board: rows, roster: await todayRoster(p, rows.filter((r) => !r.busy_elsewhere)) }; },
    () => shiftsFor(pids, today, today),
    () => db.prepare("SELECT COUNT(*) AS c FROM events WHERE property_id=? AND type='in' AND local_date=? AND late_minutes>0").get(p.id, today),
    () => hoursChart([p]),
    () => recentEvents(pids, 10),
    () => (multiProp(user) ? [] : announcementsFor(user)),
    () => db.prepare(`SELECT COUNT(*) AS c FROM events e WHERE e.property_id=? AND e.type='break_start' AND e.reason_type IN ${inList(REVIEW_BREAKS)} AND e.at>=?
        AND NOT EXISTS (SELECT 1 FROM break_reviews r WHERE r.event_id=e.id)`).get(p.id, ...REVIEW_BREAKS, new Date(Date.now() - 7 * 864e5).toISOString()),
    () => db.prepare("SELECT COUNT(*) AS c FROM leave_requests WHERE property_id=? AND status='pending'").get(p.id),
    () => db.prepare(`SELECT s.id, s.name, s.position, l.type, l.end_date FROM leave_requests l JOIN staff s ON s.id=l.staff_id
      WHERE l.property_id=? AND l.status='approved' AND l.start_date<=? AND l.end_date>=? ORDER BY s.name`).all(p.id, today, today),
  ]);
  return {
    property: p,
    kpis: { staff: board.length, onDuty: board.filter((r) => r.status === 'on_duty').length, onBreak: board.filter((r) => r.status === 'on_break').length,
      scheduled: roster.scheduled, present: roster.present, notIn: roster.missing.length, lateToday,
      hoursToday: round1(shiftsToday.reduce((a, s) => a + s.workedMs, 0) / 3600000) },
    working: board.filter((r) => r.status !== 'off').map((r) => stripPay(user, r)),
    missing: roster.missing,
    chart, recent, announcements, pending: { breaks: breaksToReview.c, leave: leaveWaiting.c }, onLeaveToday,
  };
});

// ----------------------------------------------- owner overview: all of the owner's hotels
route('GET', '/api/overview', OWNER, async ({ user }) => {
  const ids = await scopeIds(user);
  const inScope = inList(ids); const au = auditScope(user);
  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const [props, board, notifications, counts, activity, managers] = await par([
    () => db.prepare(`SELECT p.id, p.name, p.type, p.city, p.timezone, p.active, o.name AS owner_name, o.company AS owner_company
    FROM properties p LEFT JOIN users o ON o.id=p.owner_id WHERE p.id IN ${inList(ids)} ORDER BY p.name`).all(...ids),
    () => staffBoard(ids, false),
    () => computeNotifications(user, ids),
    () => db.prepare(`SELECT
      (SELECT COUNT(*) FROM users WHERE role='manager' AND active=1 AND property_id IN ${inScope}) AS managers,
      (SELECT COUNT(*) FROM staff s LEFT JOIN users u ON u.id=s.user_id WHERE s.active=1 AND (u.role IS NULL OR u.role<>'manager') AND s.property_id IN ${inScope}) AS employees,
      (SELECT COUNT(*) FROM correction_requests WHERE status='pending' AND property_id IN ${inScope}) AS corrections,
      (SELECT COUNT(*) FROM departments WHERE property_id IN ${inScope}) AS departments,
      (SELECT COUNT(*) FROM leave_requests WHERE status='pending' AND property_id IN ${inScope}) AS leave,
      (SELECT COUNT(*) FROM audit a WHERE a.action='auth.login' AND a.at>=? AND ${au.sql}) AS signins`).get(...ids, ...ids, ...ids, ...ids, ...ids, dayAgo, ...au.args),
    () => db.prepare(`SELECT a.id, a.action, a.details, a.at, u.name AS user_name, u.role FROM audit a LEFT JOIN users u ON u.id=a.user_id
    WHERE a.action NOT LIKE 'punch.%' AND a.action NOT LIKE 'self.%' AND a.action NOT IN ('auth.logout','auth.password_ok_2fa_pending') AND ${au.sql}
    ORDER BY a.id DESC LIMIT 12`).all(...au.args),
    () => db.prepare(`SELECT u.id, u.name, u.email, u.last_login, u.default_password, u.property_id, u.active, u.totp_enabled,
      (SELECT COUNT(*) FROM events e WHERE e.recorded_by=u.id AND e.at >= ?) AS punches_24h
    FROM users u WHERE u.role='manager' AND u.property_id IN ${inList(ids)} ORDER BY u.name`).all(dayAgo, ...ids),
  ]);
  const chartJob = hoursChart(props); chartJob.catch(() => {}); // reads the same week of shifts as below (sent once, see readOnce)
  const perProp = await par(props.map((p) => async () => {
    const rows = board.filter((r) => r.property_id === p.id); const today = todayIn(p.timezone);
    const [roster, weekShifts, late] = await par([() => todayRoster(p, rows), () => shiftsFor([p.id], addDays(today, -6), today),
      () => db.prepare("SELECT COUNT(*) AS c FROM events WHERE property_id=? AND type='in' AND local_date=? AND late_minutes>0").get(p.id, today)]);
    const todayShifts = weekShifts.filter((s) => s.date === roster.today);
    const alerts = notifications.filter((n) => n.property_id === p.id && n.severity !== 'info');
    return { ...p, today: roster.today, staff: rows.length,
      onDuty: rows.filter((r) => r.status === 'on_duty').length, onBreak: rows.filter((r) => r.status === 'on_break').length,
      scheduled: roster.scheduled, present: roster.present, notIn: roster.missing.length,
      attendance: roster.scheduled ? Math.round((roster.present / roster.scheduled) * 100) : null,
      lateToday: late.c,
      hoursToday: round1(todayShifts.reduce((a, s) => a + s.workedMs, 0) / 3600000),
      hoursWeek: round1(weekShifts.reduce((a, s) => a + s.workedMs, 0) / 3600000),
      alerts: alerts.length, critical: alerts.filter((n) => n.severity === 'critical').length,
      managers: managers.filter((m) => m.property_id === p.id && m.active).map((m) => ({ id: m.id, name: m.name, last_login: m.last_login })) };
  }));
  const sum = (k) => perProp.reduce((a, p) => a + p[k], 0);
  const scheduled = sum('scheduled'); const present = sum('present');
  const platform = { properties: props.length, activeProperties: props.filter((p) => p.active).length, managers: counts.managers, employees: counts.employees,
    pendingCorrections: counts.corrections, departments: counts.departments, pendingLeave: counts.leave, signIns24h: counts.signins };
  return {
    platform, activity,
    totals: { properties: props.length, hotels: props.filter((p) => p.type !== 'Motel').length, motels: props.filter((p) => p.type === 'Motel').length,
      staff: board.length, onDuty: sum('onDuty'), onBreak: sum('onBreak'), scheduled, present, notIn: sum('notIn'),
      attendance: scheduled ? Math.round((present / scheduled) * 100) : null, lateToday: sum('lateToday'),
      hoursToday: round1(sum('hoursToday')), hoursWeek: round1(sum('hoursWeek')) },
    properties: perProp, chart: await chartJob, notifications,
    managers: managers.map((m) => ({ ...m, property_name: props.find((p) => p.id === m.property_id)?.name || '-' })),
  };
});

// ----------------------------------------------- owner: one hotel, their managers and the managers' attendance
/** Week (last 7 days) and month (last 30 days) of shifts for a set of staff, worked out in each hotel's own time zone. */
async function managerStats(rows) {
  const out = new Map();
  await par(rows.map((r) => async () => {
    const today = todayIn(r.timezone);
    const evs = await db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
      WHERE staff_id=? AND local_date>=? AND local_date<=? ORDER BY at, id`).all(r.id, addDays(today, -29), addDays(today, 1));
    const sh = buildShifts(evs).filter((x) => x.date >= addDays(today, -29) && x.date <= today);
    const week = sh.filter((x) => x.date >= addDays(today, -6));
    const hrs = (list) => round1(list.reduce((a, x) => a + x.workedMs, 0) / 3600000);
    out.set(r.id, { hoursToday: hrs(sh.filter((x) => x.date === today)), hoursWeek: hrs(week), hoursMonth: hrs(sh), shiftsMonth: sh.length,
      daysWeek: new Set(week.map((x) => x.date)).size, lateMonth: sh.filter((x) => x.late > 0).length,
      onTimeRate: sh.length ? Math.round((sh.filter((x) => !(x.late > 0)).length / sh.length) * 100) : null });
  }));
  return out;
}
const managerRow = (r, st) => ({ staff_id: r.id, user_id: r.user_id, name: r.name, position: r.position, phone: r.phone, email: r.email,
  property_id: r.property_id, property_name: r.property_name, timezone: r.timezone, shift_start: r.shift_start, shift_end: r.shift_end, split_start: r.split_start, split_end: r.split_end, work_days: r.work_days,
  status: r.status, in_at: r.in_at, in_late: r.in_late, last_at: r.last_at, shift: r.shift, shift_done: r.shift_done, active: r.active,
  account_active: r.account_active, username: r.username, last_login: r.account_last_login, totp_enabled: !!r.account_2fa, ...st.get(r.id) });

route('GET', '/api/owner/hotels/:id', OWNER, async ({ user, params }) => {
  const pid = Number(params.id);
  await assertProperty(user, pid);
  const p = await db.prepare('SELECT id, name, type, address, city, phone, timezone, active, created_at, latitude, longitude, geo_radius FROM properties WHERE id=?').get(pid) || fail(404, 'Hotel not found');
  const today = todayIn(p.timezone);
  const isMgr = (r) => r.account_role === 'manager';
  const [{ board, st, roster }, weekShifts, late, onLeave, chart, alerts, deps] = await par([
    async () => {
      const rows = await staffBoard([pid], false);
      const [stats2, today2] = await par([() => managerStats(rows.filter(isMgr)), () => todayRoster(p, rows)]);
      return { board: rows, st: stats2, roster: today2 };
    },
    () => shiftsFor([pid], addDays(today, -6), today),
    () => db.prepare("SELECT COUNT(*) AS c FROM events WHERE property_id=? AND type='in' AND local_date=? AND late_minutes>0").get(pid, today),
    () => db.prepare("SELECT COUNT(*) AS c FROM leave_requests WHERE property_id=? AND status='approved' AND start_date<=? AND end_date>=?").get(pid, today, today),
    () => hoursChart([p]),
    () => computeNotifications(user, [pid]),
    () => db.prepare(`SELECT d.id, d.name, (SELECT COUNT(*) FROM staff s LEFT JOIN users u ON u.id=s.user_id WHERE s.department_id=d.id AND s.active=1 AND (u.role IS NULL OR u.role<>'manager')) AS people
    FROM departments d WHERE d.property_id=? ORDER BY d.name`).all(pid),
  ]);
  const mgrRows = board.filter(isMgr); const emp = board.filter((r) => !isMgr(r));
  const departments = deps.map((d) => ({ ...d, working: emp.filter((r) => r.department_id === d.id && r.status !== 'off').length }));
  return {
    hotel: p,
    managers: mgrRows.map((r) => managerRow(r, st)),
    kpis: { employees: emp.length, managers: mgrRows.length, working: board.filter((r) => r.status !== 'off').length, onBreak: board.filter((r) => r.status === 'on_break').length,
      scheduled: roster.scheduled, present: roster.present, notIn: roster.missing.length,
      attendance: roster.scheduled ? Math.round((roster.present / roster.scheduled) * 100) : null,
      lateToday: late.c,
      hoursWeek: round1(weekShifts.reduce((a, x) => a + x.workedMs, 0) / 3600000),
      onLeave: onLeave.c },
    departments,
    employees: emp.map((r) => ({ id: r.id, name: r.name, position: r.position, department: r.department, status: r.status })),
    chart,
    alerts: alerts.filter((n) => n.property_id === pid),
  };
});

route('GET', '/api/owner/managers', OWNER, async ({ user, query }) => {
  const rows = (await staffBoard(await propsFromQuery(user, query), true)).filter((r) => r.account_role === 'manager');
  const st = await managerStats(rows);
  return rows.map((r) => managerRow(r, st));
});

/** Every shift worked by the owner's managers in a date range: who worked where, and when. */
route('GET', '/api/owner/manager-attendance', OWNER, async ({ user, query }) => {
  const pids = await propsFromQuery(user, query);
  const fallback = todayIn((await getSettings()).timezone);
  const from = isDate(query.get('from') || '') ? query.get('from') : addDays(fallback, -6);
  const to = isDate(query.get('to') || '') ? query.get('to') : fallback;
  if (from > to) fail(400, '"From" must be before "To"');
  const mgr = new Map((await db.prepare(`SELECT s.id, s.name, s.position, s.shift_start, s.shift_end, s.split_start, s.split_end, p.name AS property_name, p.timezone FROM staff s
    JOIN users u ON u.id=s.user_id AND u.role='manager' JOIN properties p ON p.id=s.property_id WHERE s.property_id IN ${inList(pids)}`).all(...pids)).map((m) => [m.id, m]));
  const ids = [...mgr.keys()];
  const evs = ids.length ? await db.prepare(`SELECT staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE staff_id IN ${inList(ids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...ids, from, addDays(to, 1)) : [];
  const shifts = buildShifts(evs).filter((x) => x.date >= from && x.date <= to).map((x) => {
    const m = mgr.get(x.staff_id);
    return { staff_id: x.staff_id, name: m.name, property_name: m.property_name, timezone: m.timezone, scheduled: `${m.shift_start}-${m.shift_end}${m.split_start ? ` + ${m.split_start}-${m.split_end}` : ''}`,
      date: x.date, start: new Date(x.start).toISOString(), end: x.end ? new Date(x.end).toISOString() : null, open: x.open, stale: !!x.stale,
      workedMs: x.workedMs, breakMs: x.liveBreakMs ?? x.breakMs, breaks: x.breaks, late: x.late };
  }).sort((a, b) => b.start.localeCompare(a.start));
  const totals = { shifts: shifts.length, hours: round1(shifts.reduce((a, x) => a + x.workedMs, 0) / 3600000), late: shifts.filter((x) => x.late > 0).length,
    managers: new Set(shifts.map((x) => x.staff_id)).size, open: shifts.filter((x) => x.open).length };
  return { from, to, shifts, totals };
});

// ----------------------------------------------- platform home (super admin): owners and their hotels
route('GET', '/api/platform', ADMIN, async ({ user }) => {
  const month = new Date().toISOString().slice(0, 7);
  const au = auditScope(user);
  const [{ owners, subs }, hotels, due, collected, signIns, revenue, activity, notifications] = await par([
    async () => {
      const list = await db.prepare(`SELECT ${OWNER_COLS} FROM users u WHERE u.role='owner' ORDER BY u.company, u.name`).all();
      return { owners: list, subs: new Map(await par(list.map((o) => async () => [o.id, await ownerSubscription(o.id)]))) };
    },
    () => db.prepare('SELECT p.id, p.name, p.type, p.city, p.active, p.owner_id, p.created_at FROM properties p ORDER BY p.name').all(),
    () => invoiceRows("i.status='due'", []),
    () => db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM owner_invoices WHERE status='paid' AND paid_on LIKE ?").get(`${month}%`),
    () => db.prepare("SELECT COUNT(*) AS c FROM audit a JOIN users u ON u.id=a.user_id WHERE u.role='owner' AND a.action='auth.login' AND a.at>=?").get(new Date(Date.now() - 864e5).toISOString()),
    () => revenueByMonth(),
    () => db.prepare(`SELECT a.id, a.action, a.details, a.at, u.name AS user_name, u.role FROM audit a LEFT JOIN users u ON u.id=a.user_id
      WHERE a.action NOT IN ('auth.logout','auth.password_ok_2fa_pending') AND ${au.sql} ORDER BY a.id DESC LIMIT 12`).all(...au.args),
    () => platformNotifications(user),
  ]);
  return {
    totals: {
      owners: owners.length, activeOwners: owners.filter((o) => o.active).length,
      hotels: hotels.length, activeHotels: hotels.filter((h) => h.active).length, unowned: hotels.filter((h) => !h.owner_id).length,
      newHotelsThisMonth: hotels.filter((h) => String(h.created_at).startsWith(month)).length,
      mrr: money([...subs.values()].filter((x) => x.billed).reduce((a, x) => a + x.monthly, 0)),
      trials: [...subs.values()].filter((x) => x.status === 'trial').length, pastDue: [...subs.values()].filter((x) => x.status === 'past_due').length,
      outstanding: money(due.reduce((a, i) => a + i.amount, 0)), overdueInvoices: due.filter((i) => i.overdue).length,
      collectedThisMonth: money(collected.s),
      ownersWith2fa: owners.filter((o) => o.active && o.totp_enabled).length,
      ownerSignIns24h: signIns.c,
    },
    owners: owners.map((o) => {
      const mine = hotels.filter((h) => h.owner_id === o.id);
      const sub = subs.get(o.id);
      return { ...o, hotels: mine.length, active_hotels: mine.filter((h) => h.active).length, hotel_names: mine.map((h) => h.name),
        plan_name: sub.plan_name ?? null, subscription_status: sub.status, monthly: sub.billed ? sub.monthly : 0,
        outstanding: money(due.filter((i) => i.owner_id === o.id).reduce((a, i) => a + i.amount, 0)) };
    }),
    revenue,
    unowned: hotels.filter((h) => !h.owner_id).map(({ id, name, city }) => ({ id, name, city })),
    activity, notifications,
  };
});

// ============================================================ REPORTS
route('GET', '/api/reports', MANAGER, async ({ user, query }) => {
  await needPerm(user, 'reports_view', 'reports');
  const pids = await propsFromQuery(user, query);
  const p = await db.prepare('SELECT id, name, timezone, owner_id FROM properties WHERE id=?').get(pids[0]);
  const rules = await getRules(p.owner_id);
  const today = todayIn(p.timezone);
  const from = isDate(query.get('from') || '') ? query.get('from') : addDays(today, -6);
  const to = isDate(query.get('to') || '') ? query.get('to') : today;
  if (from > to) fail(400, '"From" must be before "To"');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 366) fail(400, 'Choose at most one year');
  const [evs, leaveList, staff] = await par([() => db.prepare(`SELECT id, staff_id, property_id, type, reason_type, note, at, local_date, late_minutes FROM events
    WHERE property_id IN ${inList(pids)} AND local_date>=? AND local_date<=? ORDER BY at, id`).all(...pids, from, addDays(to, 1)),
  () => leaveRows(`l.property_id IN ${inList(pids)} AND l.status IN ('approved','pending') AND l.start_date<=? AND l.end_date>=?`, [...pids, to, from]),
  // everyone at this hotel, plus people shared from another hotel who worked here in the range
  () => db.prepare(`SELECT s.id, s.name, s.position, s.active, s.employment_status, s.hourly_rate, s.shift_start, s.shift_end, s.split_start, s.split_end,
      s.work_days, s.hire_date, s.created_at, s.property_id, d.name AS department, p.name AS property_name, NULL AS assigned_from
    FROM staff s JOIN properties p ON p.id=s.property_id LEFT JOIN departments d ON d.id=s.department_id WHERE s.property_id IN ${inList(pids)}
    UNION ALL
    SELECT s.id, s.name, COALESCE(NULLIF(a.position,''), s.position), s.active, s.employment_status, s.hourly_rate, s.shift_start, s.shift_end, s.split_start, s.split_end,
      s.work_days, s.hire_date, s.created_at, a.property_id, d.name, p.name, hp.name
    FROM staff_assignments a JOIN staff s ON s.id=a.staff_id JOIN properties p ON p.id=a.property_id JOIN properties hp ON hp.id=s.property_id
    LEFT JOIN departments d ON d.id=a.department_id WHERE a.property_id IN ${inList(pids)} AND s.property_id NOT IN ${inList(pids)}
      AND (a.active=1 OR EXISTS (SELECT 1 FROM events e WHERE e.staff_id=s.id AND e.property_id=a.property_id AND e.local_date>=? AND e.local_date<=?))
    ORDER BY 2`).all(...pids, ...pids, ...pids, from, to)]);
  const shifts = buildShifts(evs).filter((s) => s.date >= from && s.date <= to);
  const ids = staff.map((s) => s.id);
  const leave = await leaveMap(ids, from, to);
  const dates = []; for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const overtimeMs = rules.overtime_hours * 3600000;
  const H = (ms) => round1(ms / 3600000);

  const agg = new Map(staff.map((s) => [s.id, { ...s, days: new Set(), shifts: 0, elapsedMs: 0, workedMs: 0, breakMs: 0, paidBreakMs: 0, deductedBreakMs: 0,
    paidMs: 0, overtimeMs: 0, breaks: 0, late: 0, lateMinutes: 0, early: 0, earlyMinutes: 0, open: 0, absences: 0, leaveDays: 0, scheduledDays: 0 }]));
  const breakAgg = new Map(BREAK_REASONS.map((r) => [r, { reason: r, count: 0, minutes: 0, over: 0, overMinutes: 0, paid: rules.paid_breaks.includes(r), allowed: rules.break_limits[r] ?? 15 }]));
  const perDay = new Map(dates.map((d) => [d, { date: d, scheduled: 0, present: new Set(), onLeave: 0, absent: 0, hoursMs: 0, late: 0 }]));
  for (const sh of shifts) {
    const a = agg.get(sh.staff_id); if (!a) continue;
    const end = sh.end ?? Date.now();
    const elapsed = Math.max(0, end - sh.start);
    let paidBreak = 0;
    for (const b of sh.breakList) {
      const ba = breakAgg.get(b.reason) || breakAgg.get('Other');
      const min = Math.round(b.ms / 60000);
      ba.count++; ba.minutes += min;
      if (min > ba.allowed) { ba.over++; ba.overMinutes += min - ba.allowed; }
      if (rules.paid_breaks.includes(b.reason)) paidBreak += b.ms;
    }
    const breakMs = sh.liveBreakMs ?? sh.breakMs;
    const paid = Math.max(0, elapsed - (breakMs - paidBreak));
    a.days.add(sh.date); a.shifts++; a.elapsedMs += elapsed; a.workedMs += sh.workedMs; a.breakMs += breakMs; a.breaks += sh.breaks;
    a.paidBreakMs += paidBreak; a.deductedBreakMs += breakMs - paidBreak; a.paidMs += paid; a.overtimeMs += Math.max(0, paid - overtimeMs);
    if (sh.late > 0) { a.late++; a.lateMinutes += sh.late; }
    if (sh.open) a.open++;
    // left before the scheduled end of the shift part they checked in for (beyond the grace period)
    if (sh.outAt && !a.assigned_from) {
      const inst = nearestInstance(a, sh.start, p.timezone);
      const early = Math.round((inst.end - sh.outAt) / 60000);
      if (early > rules.grace_minutes && early < 12 * 60) { a.early++; a.earlyMinutes += early; }
    }
    const day = perDay.get(sh.date);
    if (day) { day.present.add(sh.staff_id); day.hoursMs += sh.workedMs; if (sh.late > 0) day.late++; }
  }
  // scheduled days, leave and absences (people shared from another hotel follow their home hotel's schedule, so they are left out here)
  for (const a of agg.values()) {
    if (a.assigned_from || !a.active) continue;
    const start = [a.hire_date, String(a.created_at).slice(0, 10)].filter(Boolean).sort()[0] || from;
    for (const d of dates) {
      if (d < start || d > today || !worksOn(a, d)) continue;
      const l = leave.get(`${a.id}|${d}`);
      const day = perDay.get(d);
      if (l?.status === 'approved') { a.leaveDays++; day.onLeave++; continue; }
      a.scheduledDays++; day.scheduled++;
      if (!a.days.has(d) && d < today) { a.absences++; day.absent++; }
    }
  }
  const rows = [...agg.values()].filter((a) => a.active || a.days.size).map(({ days, created_at, work_days, hire_date, shift_start, shift_end, split_start, split_end, property_id, ...a }) => {
    const r = { ...a, days: days.size, hours: H(a.workedMs), elapsedHours: H(a.elapsedMs), breakHours: H(a.breakMs), paidBreakHours: H(a.paidBreakMs),
      deductedBreakHours: H(a.deductedBreakMs), paidHours: H(a.paidMs), overtimeHours: H(a.overtimeMs),
      schedule: `${shift_start}-${shift_end}${split_start ? ` + ${split_start}-${split_end}` : ''}` };
    return stripPay(user, r);
  });
  const byDept = new Map();
  for (const r of rows) {
    const k = r.department || 'No department';
    const d = byDept.get(k) || { department: k, people: 0, days: 0, hours: 0, paidHours: 0, overtimeHours: 0, breakHours: 0, late: 0, early: 0, absences: 0, leaveDays: 0 };
    d.people++; for (const f of ['days', 'hours', 'paidHours', 'overtimeHours', 'breakHours', 'late', 'early', 'absences', 'leaveDays']) d[f] = round1(d[f] + r[f]);
    byDept.set(k, d);
  }
  const leaveRowsInRange = leaveList
    .map((l) => ({ id: l.id, staff_name: l.staff_name, department: l.department, type: l.type, start_date: l.start_date, end_date: l.end_date, status: l.status, reason: l.reason,
      days: Math.round((Date.parse(l.end_date < to ? l.end_date : to) - Date.parse(l.start_date > from ? l.start_date : from)) / 864e5) + 1 }));
  const totals = rows.reduce((t, r) => { for (const f of ['hours', 'paidHours', 'overtimeHours', 'breakHours', 'paidBreakHours', 'deductedBreakHours', 'late', 'early', 'absences', 'leaveDays']) t[f] = round1((t[f] || 0) + r[f]); return t; }, { people: rows.length });
  return {
    from, to, property: { id: p.id, name: p.name, timezone: p.timezone },
    rules: { overtime_hours: rules.overtime_hours, grace_minutes: rules.grace_minutes, paid_breaks: rules.paid_breaks, break_limits: rules.break_limits },
    totals, rows,
    departments: [...byDept.values()].sort((a, b) => a.department.localeCompare(b.department)),
    daysList: [...perDay.values()].map((d) => ({ date: d.date, scheduled: d.scheduled, present: d.present.size, onLeave: d.onLeave, absent: d.absent, late: d.late, hours: H(d.hoursMs),
      coverage: d.scheduled ? Math.round((Math.min(d.present.size, d.scheduled) / d.scheduled) * 100) : null })),
    breaks: [...breakAgg.values()],
    leave: leaveRowsInRange,
  };
});

// ======================================================= ANNOUNCEMENTS
route('GET', '/api/announcements', ['superadmin', 'owner', 'manager'], async ({ user, query }) => await announcementsFor(user, query.get('all') === '1'));
route('POST', '/api/announcements', MULTI, async ({ user, body, ip }) => {
  const title = need(str(body.title, 120), 'Title');
  const text = str(body.body, 1000);
  const chosen = [...new Set((Array.isArray(body.target_ids) ? body.target_ids : []).map(Number).filter(Boolean))];
  const selected = body.audience === 'selected';
  if (selected && !chosen.length) fail(400, isAdminUser(user) ? 'Choose at least one owner, or send it to all owners' : 'Choose at least one hotel, or send it to all your hotels');
  let targets; let audience; let label;
  if (isAdminUser(user)) {
    // super admin -> owners
    for (const id of chosen) if (!await db.prepare("SELECT 1 FROM users WHERE id=? AND role='owner'").get(id)) fail(400, 'Choose owners from the list');
    audience = 'owners'; targets = selected ? chosen.join(',') : ''; label = selected ? `${chosen.length} owner${chosen.length > 1 ? 's' : ''}` : 'all owners';
  } else {
    // owner -> the managers of their hotels
    for (const pid of chosen) await assertProperty(user, pid);
    const ids = selected ? chosen : await scopeIds(user);
    if (!ids.length) fail(400, 'You have no hotels yet');
    audience = 'managers'; targets = ids.join(','); label = `managers at ${ids.length} hotel${ids.length > 1 ? 's' : ''}`;
  }
  const priority = body.priority === 'high' ? 'high' : 'normal';
  const id = Number((await db.prepare('INSERT INTO announcements (title, body, property_id, targets, audience, priority, created_by, created_at) VALUES (?,?,NULL,?,?,?,?,?)')
    .run(title, text, targets, audience, priority, user.id, new Date().toISOString())).lastInsertRowid);
  await audit(user.id, 'announcement.posted', `#${id} ${title} -> ${label}`, ip);
  return { id };
});
/** Only the person who sent an announcement can archive or delete it. */
async function announcementInScope(user, id) {
  const a = await db.prepare('SELECT * FROM announcements WHERE id=?').get(id) || fail(404, 'Announcement not found');
  if (a.created_by !== user.id && !(isAdminUser(user) && a.audience === 'owners')) fail(403, 'You can only change announcements you sent');
  return a;
}
route('PUT', '/api/announcements/:id', MULTI, async ({ user, body, params, ip }) => {
  const a = await announcementInScope(user, params.id);
  await db.prepare('UPDATE announcements SET active=? WHERE id=?').run(asBool(body.active), a.id);
  await audit(user.id, body.active ? 'announcement.restored' : 'announcement.archived', `#${a.id} ${a.title}`, ip);
  return { ok: true };
});
route('DELETE', '/api/announcements/:id', MULTI, async ({ user, params, ip }) => {
  const a = await announcementInScope(user, params.id);
  await db.prepare('DELETE FROM announcements WHERE id=?').run(a.id);
  await audit(user.id, 'announcement.deleted', `#${a.id} ${a.title}`, ip);
  return { ok: true };
});

// ================================================================ ADMIN
const AUDIT_CATEGORIES = {
  security: ["a.action LIKE 'auth.%'", "a.action LIKE 'user.2fa%'", "a.action IN ('user.password_changed','user.password_reset','roles.updated')"],
  accounts: ["a.action LIKE 'user.%'", "a.action LIKE 'owner.%'"],
  properties: ["a.action LIKE 'property.%'", "a.action LIKE 'department.%'", "a.action LIKE 'designation.%'"],
  attendance: ["a.action LIKE 'punch.%'", "a.action LIKE 'self.%'", "a.action LIKE 'event.%'", "a.action LIKE 'break.%'", "a.action LIKE 'leave.%'", "a.action LIKE 'shift.%'", "a.action LIKE 'task.%'", "a.action LIKE 'staff.%'", "a.action LIKE 'document.%'", "a.action LIKE 'correction.%'"],
  billing: ["a.action LIKE 'billing.%'"],
  system: ["a.action LIKE 'system.%'", "a.action LIKE 'settings.%'", "a.action LIKE 'announcement.%'", "a.action LIKE 'roles.%'"],
  hotels: ["a.action LIKE 'property.%'", "a.action LIKE 'announcement.%'", "a.action LIKE 'settings.%'"],
};
route('GET', '/api/audit', ['superadmin', 'owner', 'manager'], async ({ user, query }) => {
  const cat = AUDIT_CATEGORIES[query.get('category')];
  const au = auditScope(user);
  // a manager also sees when someone on their team tried to check in or out away from the hotel
  if (user.role === 'manager') { au.sql = `(${au.sql} OR (a.action='self.refused' AND a.property_id=?))`; au.args.push(user.property_id); }
  // each entry carries the hotel it happened at (SRS 5)
  return await db.prepare(`SELECT a.id, a.action, a.details, a.ip, a.at, a.property_id, p.name AS property_name, u.name AS user_name, u.username, u.role
    FROM audit a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN properties p ON p.id=a.property_id
    WHERE ${au.sql} ${cat ? `AND (${cat.join(' OR ')})` : ''} ORDER BY a.id DESC LIMIT 1000`).all(...au.args);
});


// ============================================================ ANALYTICS (owner)
/** Billed and collected per month over the last 6 months, from owners' invoices. */
async function revenueByMonth() {
  const now = new Date();
  const [billed, paid] = await par([
    () => db.prepare("SELECT substr(period_start,1,7) AS m, SUM(amount) AS s FROM owner_invoices WHERE status<>'void' GROUP BY m").all(),
    () => db.prepare("SELECT substr(paid_on,1,7) AS m, SUM(amount) AS s FROM owner_invoices WHERE status='paid' GROUP BY m").all()]);
  const of = (rows, m) => money(rows.find((r) => r.m === m)?.s ?? 0);
  return Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1)).toISOString().slice(0, 7))
    .map((m) => ({ month: m, billed: of(billed, m), collected: of(paid, m) }));
}
/** Platform analytics for the super admin: owners, hotels, registrations, subscriptions and sign-ins - no hotel-internal data. */
async function platformAnalytics(user, days) {
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7));
  const pick = (rows, m) => rows.find((r) => r.m === m)?.c || 0;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const au = auditScope(user);
  const auditCount = async (cond) => (await db.prepare(`SELECT COUNT(*) AS c FROM audit a WHERE ${cond} AND a.at>=? AND ${au.sql}`).get(since, ...au.args)).c;
  const [hotelRegs, ownerRegs, byType, subscriptions, revenue, ownerSignIns, failedSignIns, newHotels, newOwners, owners] = await par([
    () => db.prepare('SELECT substr(created_at,1,7) AS m, COUNT(*) AS c FROM properties GROUP BY m').all(),
    () => db.prepare("SELECT substr(created_at,1,7) AS m, COUNT(*) AS c FROM users WHERE role='owner' GROUP BY m").all(),
    () => db.prepare('SELECT type AS label, COUNT(*) AS c FROM properties GROUP BY type ORDER BY c DESC, label').all(),
    () => db.prepare("SELECT COALESCE(s.status,'none') AS label, COUNT(*) AS c FROM users u LEFT JOIN owner_subscriptions s ON s.owner_id=u.id WHERE u.role='owner' GROUP BY label ORDER BY c DESC, label").all(),
    () => revenueByMonth(),
    () => auditCount("a.action='auth.login' AND a.user_id IN (SELECT id FROM users WHERE role='owner')"),
    () => auditCount("a.action IN ('auth.login_failed','auth.2fa_failed')"),
    () => db.prepare('SELECT COUNT(*) AS c FROM properties WHERE created_at>=?').get(since),
    () => db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='owner' AND created_at>=?").get(since),
    async () => Promise.all((await db.prepare(`SELECT u.id, u.name, u.company, u.active, u.last_login, u.totp_enabled,
      (SELECT COUNT(*) FROM properties p WHERE p.owner_id=u.id) AS hotels,
      (SELECT COUNT(*) FROM properties p WHERE p.owner_id=u.id AND p.active=1) AS active_hotels,
      (SELECT COUNT(*) FROM users m WHERE m.role='manager' AND m.active=1 AND m.property_id IN (SELECT id FROM properties WHERE owner_id=u.id)) AS managers
    FROM users u WHERE u.role='owner' ORDER BY hotels DESC, u.company`).all())
    .map(async (o) => { const sub = await ownerSubscription(o.id); return { ...o, plan_name: sub.plan_name ?? null, subscription_status: sub.status, monthly: sub.billed ? sub.monthly : 0 }; })),
  ]);
  return {
    days, scope: 'platform',
    registrations: months.map((m) => ({ month: m, count: pick(hotelRegs, m), owners: pick(ownerRegs, m) })),
    owners,
    byType, subscriptions, revenue,
    usage: { ownerSignIns, failedSignIns, hotelsRegistered: newHotels.c, ownersCreated: newOwners.c,
    },
  };
}
route('GET', '/api/analytics', MULTI, async ({ user, query }) => {
  const days = [7, 30, 90].includes(Number(query.get('days'))) ? Number(query.get('days')) : 30;
  if (isAdminUser(user)) return await platformAnalytics(user, days);
  const ids = await scopeIds(user); const inScope = inList(ids);
  const au = auditScope(user);
  const props = await db.prepare(`SELECT id, name, type, city, timezone, active, created_at FROM properties WHERE id IN ${inScope} ORDER BY name`).all(...ids);
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const ua = auditScope(user, 'u.id');
  const auditCount = async (cond) => (await db.prepare(`SELECT COUNT(*) AS c FROM audit a WHERE ${cond} AND a.at>=? AND ${au.sql}`).get(since, ...au.args)).c;
  const [perProperty, regRows, byPosition, byDepartment, signIns, failedSignIns, corrections, punches, leaveApplications, roles, twoFactor] = await par([() => Promise.all(props.map(async (p) => {
    const to = todayIn(p.timezone); const from = addDays(to, -(days - 1));
    const [sh, { c: staff }, { d: leaveDays }] = await par([() => shiftsFor([p.id], from, to),
      () => db.prepare('SELECT COUNT(*) AS c FROM staff WHERE property_id=? AND active=1').get(p.id),
      () => db.prepare(`SELECT COALESCE(SUM(LEAST(end_date, ?)::date - GREATEST(start_date, ?)::date + 1), 0) AS d FROM leave_requests
        WHERE property_id=? AND status='approved' AND start_date<=? AND end_date>=?`).get(to, from, p.id, to, from)]);
    const late = sh.filter((x) => x.late > 0).length;
    const hours = sh.reduce((a, x) => a + x.workedMs, 0) / 3600000;
    return { id: p.id, name: p.name, type: p.type, city: p.city, active: p.active, staff,
      shifts: sh.length, hours: round1(hours), avgPerStaff: staff ? round1(hours / staff) : 0,
      lateRate: sh.length ? Math.round((late / sh.length) * 100) : null, late,
      leaveDays };
  })),
    () => db.prepare(`SELECT substr(created_at,1,7) AS m, COUNT(*) AS c FROM properties WHERE id IN ${inScope} GROUP BY m`).all(...ids),
    () => db.prepare(`SELECT COALESCE(NULLIF(position,''),'Unassigned') AS label, COUNT(*) AS c FROM staff WHERE active=1 AND property_id IN ${inScope} GROUP BY label ORDER BY c DESC, label`).all(...ids),
    () => db.prepare(`SELECT COALESCE(d.name,'No department') AS label, COUNT(*) AS c FROM staff s LEFT JOIN departments d ON d.id=s.department_id
    WHERE s.active=1 AND s.property_id IN ${inScope} GROUP BY label ORDER BY c DESC, label`).all(...ids),
    () => auditCount("a.action='auth.login'"),
    () => auditCount("a.action IN ('auth.login_failed','auth.2fa_failed')"),
    () => auditCount("a.action IN ('event.corrected','correction.approved')"),
    () => db.prepare(`SELECT COUNT(*) AS c FROM events WHERE at>=? AND property_id IN ${inScope}`).get(since, ...ids),
    () => db.prepare(`SELECT COUNT(*) AS c FROM leave_requests WHERE created_at>=? AND property_id IN ${inScope}`).get(since, ...ids),
    () => db.prepare(`SELECT u.role, COUNT(*) AS c FROM users u WHERE u.active=1 AND ${ua.sql} GROUP BY u.role`).all(...ua.args),
    () => db.prepare(`SELECT COUNT(*) AS c FROM users u WHERE u.active=1 AND u.totp_enabled=1 AND ${ua.sql}`).get(...ua.args),
  ]);
  // property registrations per month, last 12 months
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)); return d.toISOString().slice(0, 7); });
  const regs = new Map(regRows.map((r) => [r.m, r.c]));
  const registrations = months.map((m) => ({ month: m, count: regs.get(m) || 0 }));
  const usage = { signIns, failedSignIns, punches: punches.c, corrections, leaveApplications: leaveApplications.c,
    accounts: Object.fromEntries(roles.map((r) => [r.role, r.c])), twoFactor: twoFactor.c };
  return { days, perProperty, registrations, byPosition, byDepartment, usage };
});

// ===================================================== ROLES & PERMISSIONS (owner)
const ROLE_INFO = [
  { key: 'superadmin', name: 'Super Admin', scope: 'Runs the platform: owners, their subscriptions and the platform itself',
    does: ['Creates owner accounts and gives each owner their hotels', 'Bills each owner (price per hotel) and records payments', 'Sends announcements to owners and reads what owners did', 'Never sees managers, employees or attendance - they belong to the owner'] },
  { key: 'owner', name: 'Owner', scope: 'Owns one or more hotels and the managers who run them',
    does: ['Sees each of their hotels and who manages it', "Creates manager accounts and follows each manager's hours", 'Sets the attendance rules and permissions for their hotels', 'Sends announcements to their managers; reads announcements from the platform'] },
  { key: 'manager', name: 'Hotel Manager', scope: 'Runs the daily work of one hotel',
    does: ['Follows check-ins, breaks and check-outs, and assigns tasks', 'Shifts, roster, break reviews and leave', 'Departments, job titles and staff records', "Reads the owner's announcements and the hotel rules", 'Gives employees their sign-in and checks their documents'] },
  { key: 'employee', name: 'Employee', scope: 'Sees and records only their own work',
    does: ['Checks in and out and takes breaks, once per shift', 'Follows their own hours, shifts and attendance history', 'Applies for leave and is told the decision', 'Keeps their contact details, photo and documents up to date'] },
];
/** Read-only for the super admin: what each role does, how many accounts there are, and the default permissions new owners start with. */
route('GET', '/api/roles', ADMIN, async () => {
  const st = await getSettings();
  const counts = Object.fromEntries((await db.prepare("SELECT role, COUNT(*) AS c FROM users WHERE active=1 GROUP BY role").all()).map((r) => [r.role, r.c]));
  return {
    roles: ROLE_INFO.map((r) => ({ ...r, accounts: counts[r.key] || 0 })),
    permissions: Object.fromEntries(Object.entries(PERMISSIONS).map(([role, list]) => [role, list.map(([key, label, description]) => ({ key, label, description, on: !!st.permissions[role][key] }))])),
    ownersCustomised: (await db.prepare("SELECT COUNT(DISTINCT owner_id) AS c FROM owner_settings WHERE key='permissions'").get()).c,
  };
});

// ================================================ SUBSCRIPTIONS & BILLING (super admin)
// Each owner has one subscription. The plan price is per hotel per month: an owner with 3 active hotels on a
// $99 plan pays $297. ShiftDesk keeps the billing records; it does not charge cards. The super admin records payments.
const SUB_STATUSES = ['trial', 'active', 'past_due', 'cancelled'];
route('GET', '/api/billing', ADMIN, async () => {
  const today = new Date().toISOString().slice(0, 10);
  const [plans, invoices, revenue, list] = await par([
    () => db.prepare(`SELECT pl.*, (SELECT COUNT(*) FROM owner_subscriptions s WHERE s.plan_id=pl.id AND s.status<>'cancelled') AS owners FROM plans pl ORDER BY price_monthly`).all(),
    () => invoiceRows('1=1', []), () => revenueByMonth(),
    () => db.prepare("SELECT id, name, company, email, active FROM users WHERE role='owner' ORDER BY company, name").all()]);
  const owners = await Promise.all(list.map(async (o) => {
    const sub = await ownerSubscription(o.id);
    return { owner_id: o.id, owner_name: o.name, company: o.company, email: o.email, owner_active: o.active,
      plan_id: sub.plan_id ?? null, plan_name: sub.plan_name ?? null, price_per_hotel: sub.price_per_hotel ?? 0, hotels: sub.hotels,
      monthly: sub.monthly, billed: !!sub.billed, status: sub.status, started_on: sub.started_on ?? null, renews_on: sub.renews_on ?? null, notes: sub.notes ?? '',
      outstanding: money(invoices.filter((i) => i.owner_id === o.id && i.status === 'due').reduce((a, i) => a + i.amount, 0)),
      overdue: invoices.some((i) => i.owner_id === o.id && i.overdue) };
  }));
  const month = today.slice(0, 7);
  return { today, plans, subscriptions: owners, invoices, revenue,
    totals: { mrr: money(owners.filter((x) => x.billed).reduce((a, x) => a + x.monthly, 0)), active: owners.filter((x) => x.status === 'active').length,
      trial: owners.filter((x) => x.status === 'trial').length, pastDue: owners.filter((x) => x.status === 'past_due').length,
      billedHotels: owners.filter((x) => x.billed).reduce((a, x) => a + x.hotels, 0),
      outstanding: money(invoices.filter((i) => i.status === 'due').reduce((a, i) => a + i.amount, 0)),
      overdue: money(invoices.filter((i) => i.overdue).reduce((a, i) => a + i.amount, 0)), overdueCount: invoices.filter((i) => i.overdue).length,
      paidThisMonth: money(invoices.filter((i) => i.status === 'paid' && (i.paid_on || '').startsWith(month)).reduce((a, i) => a + i.amount, 0)) } };
});
route('PUT', '/api/billing/plans/:id', ADMIN, async ({ user, body, params, ip }) => {
  const pl = await db.prepare('SELECT * FROM plans WHERE id=?').get(params.id) || fail(404, 'Plan not found');
  const price = Number(body.price_monthly);
  if (!Number.isFinite(price) || price < 0 || price > 100000) fail(400, 'Enter a price per hotel per month');
  const max = body.max_staff === '' || body.max_staff == null ? null : Number(body.max_staff);
  if (max !== null && (!Number.isInteger(max) || max < 1 || max > 100000)) fail(400, 'Staff limit must be a whole number, or empty for unlimited');
  await db.prepare('UPDATE plans SET price_monthly=?, max_staff=?, description=? WHERE id=?').run(money(price), max, str(body.description, 200), pl.id);
  await audit(user.id, 'billing.plan_updated', `${pl.name}: $${money(price)} per hotel/mo, staff limit ${max ?? 'unlimited'}`, ip);
  return { ok: true };
});
route('PUT', '/api/billing/owners/:id', ADMIN, async ({ user, body, params, ip }) => {
  const o = await db.prepare("SELECT id, name, company FROM users WHERE id=? AND role='owner'").get(params.id) || fail(404, 'Owner not found');
  const plan = await db.prepare('SELECT * FROM plans WHERE id=?').get(Number(body.plan_id)) || fail(400, 'Choose a plan');
  const status = SUB_STATUSES.includes(body.status) ? body.status : fail(400, 'Choose a status');
  const renews = body.renews_on ? (isDate(body.renews_on) ? body.renews_on : fail(400, 'Invalid renewal date')) : null;
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO owner_subscriptions (owner_id, plan_id, status, started_on, renews_on, notes, updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(owner_id) DO UPDATE SET plan_id=excluded.plan_id, status=excluded.status, renews_on=excluded.renews_on, notes=excluded.notes, updated_at=excluded.updated_at`)
    .run(o.id, plan.id, status, now.slice(0, 10), renews, str(body.notes, 300), now);
  await audit(user.id, 'billing.subscription_updated', `${o.name} (${o.company}): ${plan.name}, ${status}${renews ? `, renews ${renews}` : ''}`, ip);
  return { ok: true };
});
/** Creates this month's invoice for every active or past-due owner that doesn't have one yet: price per hotel x active hotels. */
route('POST', '/api/billing/invoices/generate', ADMIN, async ({ user, ip }) => {
  const today = new Date().toISOString().slice(0, 10);
  const [y, m] = today.split('-').map(Number);
  const start = `${today.slice(0, 7)}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const subs = (await Promise.all((await db.prepare(`SELECT s.owner_id FROM owner_subscriptions s
    WHERE s.status IN ('active','past_due') AND NOT EXISTS (SELECT 1 FROM owner_invoices i WHERE i.owner_id=s.owner_id AND i.period_start=? AND i.status<>'void')`).all(start))
    .map(async (x) => ({ owner_id: x.owner_id, ...await ownerSubscription(x.owner_id) })))).filter((x) => x.hotels > 0);
  let n = (await db.prepare('SELECT COUNT(*) AS c FROM owner_invoices WHERE number LIKE ?').get(`INV-${y}-%`)).c;
  const ins = db.prepare(`INSERT INTO owner_invoices (number, owner_id, plan_name, hotels, price_per_hotel, period_start, period_end, amount, status, issued_on, due_on, created_at)
    VALUES (?,?,?,?,?,?,?,?,'due',?,?,?)`);
  await tx(async () => { for (const x of subs) await ins.run(`INV-${y}-${String(++n).padStart(4, '0')}`, x.owner_id, x.plan_name, x.hotels, x.price_per_hotel, start, end, x.monthly, today, addDays(today, 15), new Date().toISOString()); });
  await audit(user.id, 'billing.invoices_generated', `${subs.length} invoice(s) for ${today.slice(0, 7)}`, ip);
  return { created: subs.length };
});
route('POST', '/api/billing/invoices/:id', ADMIN, async ({ user, body, params, ip }) => {
  const inv = await db.prepare('SELECT * FROM owner_invoices WHERE id=?').get(params.id) || fail(404, 'Invoice not found');
  if (body.status === 'paid') {
    if (inv.status !== 'due') fail(409, `This invoice is ${inv.status}`);
    const paidOn = isDate(body.paid_on || '') ? body.paid_on : new Date().toISOString().slice(0, 10);
    await db.prepare("UPDATE owner_invoices SET status='paid', paid_on=?, method=?, reference=? WHERE id=?").run(paidOn, str(body.method, 40), str(body.reference, 80), inv.id);
    await audit(user.id, 'billing.invoice_paid', `${inv.number} $${inv.amount} ${str(body.method, 40)}`, ip);
  } else if (body.status === 'void') {
    if (inv.status !== 'due') fail(409, 'Only unpaid invoices can be voided');
    await db.prepare("UPDATE owner_invoices SET status='void' WHERE id=?").run(inv.id);
    await audit(user.id, 'billing.invoice_void', inv.number, ip);
  } else fail(400, 'Mark the invoice paid or void');
  return { ok: true };
});

// ================================================= SYSTEM HEALTH & BACKUPS (super admin)
route('GET', '/api/admin/health', ADMIN, async () => {
  const t0 = performance.now();
  let integrity = 'ok';
  try { await db.prepare('SELECT 1').get(); } catch (e) { integrity = e.message; }
  const checkMs = Math.round((performance.now() - t0) * 10) / 10;
  // platform tables only: what happens inside a hotel (staff, attendance, leave) is the owner's data and is shown as one total
  const tables = await Promise.all(['properties', 'users', 'announcements', 'owner_subscriptions', 'owner_invoices', 'audit', 'sessions', 'recovery_codes']
    .map(async (t) => ({ name: t, rows: (await db.prepare(`SELECT COUNT(*) AS c FROM ${t}${t === 'users' ? " WHERE role<>'employee'" : ''}`).get()).c })));
  const hotelTables = ['staff', 'departments', 'designations', 'events', 'leave_requests', 'break_reviews', 'correction_requests', 'staff_assignments', 'staff_documents', 'staff_notifications'];
  const since = new Date(Date.now() - 864e5).toISOString();
  let backupError = null;
  const [{ c: hotelRows }, backups, errors, info, security] = await par([
    () => db.prepare(`SELECT ${hotelTables.map((t) => `(SELECT COUNT(*) FROM ${t})`).join(' + ')} AS c`).get(),
    () => listBackups().catch((e) => { backupError = e.message; return []; }),
    () => db.prepare('SELECT at, location AS "where", message FROM error_log ORDER BY id DESC LIMIT 20').all(),
    () => db.prepare("SELECT pg_database_size(current_database()) AS size, current_setting('server_version') AS version").get(),
    () => db.prepare(`SELECT (SELECT COUNT(*) FROM sessions WHERE expires_at>?) AS active_sessions,
      (SELECT COUNT(*) FROM audit WHERE action IN ('auth.login_failed','auth.2fa_failed') AND at>=?) AS failed_24h,
      (SELECT COUNT(*) FROM login_attempts WHERE locked_until>?) AS locked_now`).get(Date.now(), since, Date.now()),
  ]);
  tables.push({ name: 'hotel data (owners)', rows: hotelRows });
  const mem = process.memoryUsage();
  const recentErrors = errors.some((e) => Date.now() - Date.parse(e.at) < 3600000);
  return {
    status: integrity !== 'ok' ? 'error' : recentErrors || backupError ? 'degraded' : 'healthy',
    app: { started_at: STARTED_AT.toISOString(), uptime_s: Math.round(process.uptime()), node: process.version,
      platform: IS_SERVERLESS ? `Vercel Functions (${process.env.VERCEL_REGION || process.env.VERCEL_ENV || 'cloud'})` : `${process.platform} ${process.arch}`,
      memory_rss: mem.rss, heap_used: mem.heapUsed, requests: stats.requests, pid: process.pid, serverless: IS_SERVERLESS },
    database: { integrity, check_ms: checkMs, size: info.size, engine: `PostgreSQL ${info.version}`, tables },
    storage: { location: storageLabel(), backups_size: backups.reduce((a, b) => a + b.size, 0), error: backupError },
    security,
    errors, backups,
  };
});
/** Backup storage problems (e.g. Supabase settings missing) are reported plainly instead of as a server error. */
async function backupNow(kind) {
  try { return await makeBackup(kind); } catch (e) { recordError('backup', e); fail(503, `The backup could not be saved: ${e.message}`); }
}
route('POST', '/api/admin/backups', ADMIN, async ({ user, ip }) => {
  const { name } = await backupNow('manual');
  await audit(user.id, 'system.backup', name, ip);
  return { name };
});
function sendFile(res, name, buf) {
  res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
  res.end(buf);
}
route('GET', '/api/admin/backups/file', ADMIN, async ({ user, query, res, ip }) => {
  const name = String(query.get('name') || '');
  if (!BACKUP_NAME.test(name) || !(await listBackups()).some((b) => b.name === name)) fail(404, 'Backup not found');
  const buf = await readBackup(name);
  await audit(user.id, 'system.backup_downloaded', name, ip);
  sendFile(res, name, buf);
});
/** "Download a fresh copy": makes a backup now, keeps it, and downloads it. */
route('GET', '/api/admin/backup', ADMIN, async ({ user, res, ip }) => {
  const { name, buf } = await backupNow('manual');
  await audit(user.id, 'system.backup', name, ip);
  sendFile(res, name, buf);
});

// ================================================= SCHEDULED JOB (Vercel Cron, or any scheduler)
// Runs the automatic backup and clears out expired data. Callers must send "Authorization: Bearer <CRON_SECRET>"
// (Vercel Cron does this by itself when CRON_SECRET is set). Safe to call every hour: a backup is made only when the
// newest automatic one is more than 50 minutes old.
async function runMaintenance() {
  const now = Date.now(); const done = {};
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  await db.prepare('DELETE FROM pending_2fa WHERE expires_at < ?').run(now);
  await pruneAttempts(now);
  await db.prepare('DELETE FROM error_log WHERE id NOT IN (SELECT id FROM error_log ORDER BY id DESC LIMIT 200)').run();
  await db.prepare('DELETE FROM staff_notifications WHERE created_at < ?').run(new Date(now - 180 * 864e5).toISOString());
  const list = await listBackups();
  const last = list.find((b) => b.kind === 'Automatic');
  if (!last || now - Date.parse(last.created_at) > 50 * 60000) {
    const { name, size } = await makeBackup('auto');
    await audit(null, 'system.backup_auto', `${name} (${Math.round(size / 1024)} KB)`);
    done.backup = name;
    list.unshift({ name, size, created_at: new Date().toISOString(), kind: 'Automatic' });
  }
  const drop = backupsToPrune(list, now);
  await deleteBackups(drop);
  done.removed_backups = drop.length;
  return done;
}
const CRON_SECRET = () => process.env.CRON_SECRET || '';
const safeEqual = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
route('GET', '/api/cron/maintenance', null, async ({ req }) => {
  if (!CRON_SECRET() || !safeEqual(req.headers.authorization || '', `Bearer ${CRON_SECRET()}`)) fail(401, 'Not allowed');
  try { return { ok: true, ...(await runMaintenance()) }; }
  catch (e) { recordError('scheduled maintenance', e); throw e; }
});

const META = { propertyTypes: PROPERTY_TYPES, breakReasons: BREAK_REASONS, noteRequired: NOTE_REQUIRED, leaveTypes: LEAVE_TYPES, permissions: PERMISSIONS,
  reviewBreaks: REVIEW_BREAKS, employmentStatuses: EMPLOYMENT_STATUSES, workingStatuses: WORKING_STATUSES,
  documentTypes: DOCUMENT_TYPES, maxDocumentBytes: MAX_DOCUMENT_BYTES };
route('GET', '/api/meta', ANY, () => META);

// ================================================================ SERVER
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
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

function readBody(req, limit = 400_000) {
  // On Vercel the platform may already have read and parsed the body (Node.js helpers)
  if (IS_SERVERLESS && req.body !== undefined) {
    const b = req.body;
    if (b == null || b === '') return Promise.resolve({});
    if (Buffer.isBuffer(b) || typeof b === 'string') {
      try { const v = JSON.parse(String(b)); return Promise.resolve(v && typeof v === 'object' ? v : {}); } catch { return Promise.reject(new HttpError(400, 'Invalid JSON')); }
    }
    return Promise.resolve(typeof b === 'object' ? b : {});
  }
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
      catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

let ready = null; // checked once per server instance: the tables must exist (`npm run db:migrate`)
async function ensureReady() {
  ready ??= schemaReady().then((ok) => { if (!ok) throw new HttpError(503, 'The database is not set up yet. Run "npm run db:migrate".'); })
    .catch((e) => {
      ready = null;
      if (e instanceof HttpError) throw e;
      console.error('Database not reachable:', e.message); // details go to the server log only
      throw new HttpError(503, 'The database cannot be reached right now. Please try again in a minute.');
    });
  return ready;
}

async function handleApi(req, res, url) {
  const ip = clientIp(req);
  stats.requests++;
  try {
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) fail(404, 'Not found');
    if (req.method !== 'GET') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) fail(415, 'Expected application/json');
      const origin = req.headers.origin;
      if (origin) {
        let host = null;
        try { host = new URL(origin).host; } catch { /* "null" or junk: treated as another site */ }
        if (host !== req.headers.host) fail(403, 'Cross-origin request blocked');
      }
    }
    const m = r.re.exec(url.pathname);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, Number(m[i + 1])]));
    // ids in the address are database integers: anything larger cannot exist
    if (Object.values(params).some((v) => !Number.isSafeInteger(v) || v > 2147483647)) fail(404, 'Not found');
    // the session and the platform settings are needed by every page: read together
    const [, user] = await par([ensureReady, () => (r.roles ? readSession(req) : null), () => (r.roles ? getSettings() : null)])
      .catch(async (e) => { await ensureReady(); throw e; }); // a database without tables is reported as exactly that
    if (r.roles && !user) fail(401, 'Please sign in');
    if (Array.isArray(r.roles) && !r.roles.includes(user.role)) fail(403, 'Your role does not have access to that');
    if (user && await mustSetup2fa(user) && !SETUP_2FA_ALLOWED.has(`${req.method} ${url.pathname}`)) fail(403, 'Set up 2-step verification to continue');
    // a password set by someone else must be replaced before anything else works (checked here, not just in the browser)
    if (user && user.must_change_password && !PASSWORD_CHANGE_ALLOWED.has(`${req.method} ${url.pathname}`)) fail(403, 'Choose your own password to continue');
    const body = req.method === 'GET' ? {} : await readBody(req, r.bodyLimit);
    const run = () => r.handler({ req, res, url, query: url.searchParams, params, body, user, ip });
    const [result] = await Promise.all([req.method === 'GET' ? readOnce(run) : run(), user ? touchSession(user) : null]);
    if (!res.headersSent) send(res, 200, result);
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    if (err?.code === '23505') return send(res, 409, { error: 'That record already exists' }); // unique_violation
    if (err?.code === '22P02' || err?.code === '22003') return send(res, 400, { error: 'One of the values is not valid' }); // bad number / out of range
    console.error(err);
    recordError(`${req.method} ${url.pathname}`, err);
    send(res, 500, { error: 'Something went wrong on the server' });
  }
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel.includes('\0')) { res.writeHead(400); return res.end(); }
  let file = path.normalize(path.join(PUBLIC, rel));
  // must be inside public/ itself: a plain prefix check would also accept a sibling folder such as public-old/
  const inside = path.relative(PUBLIC, file);
  if (inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html'); // SPA fallback
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

/** Handles one request. Used by the local server below and by the Vercel Function (api/index.js). */
export function handler(req, res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  // behind HTTPS in production: browsers must always use HTTPS for this site
  if (SECURE_COOKIE) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  return serveStatic(req, res, url);
}

// `node server.js` (npm start) runs a normal web server; when imported (Vercel, tests of the handler) nothing listens.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  http.createServer(handler).listen(PORT, async () => {
    console.log(`\n  ShiftDesk is running at http://localhost:${PORT}\n`);
    try { if (!(await schemaReady())) console.log('  The database has no tables yet. Run "npm run db:migrate" first.\n'); }
    catch (e) { console.error(`  Cannot reach the database: ${e.message}\n  Check DATABASE_URL in your .env file.\n`); }
  });
  // on a computer (not Vercel) the scheduled job runs from here: once at start, then every hour
  const tick = () => runMaintenance().catch((e) => { console.error('Scheduled maintenance failed:', e.message); recordError('scheduled maintenance', e); });
  if (!process.env.SHIFTDESK_NO_MAINTENANCE) { setTimeout(tick, 5000).unref(); setInterval(tick, 3600000).unref(); }
}
