// Employee portal: sign-in, own attendance, details, photo, documents, leave, notifications - and what an employee may NOT reach.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { startServer, startDatabase, Client, runScript, localNow, AT_SEASIDE } from './helpers.js';
import { totpAt, currentStep } from '../src/totp.js';

const TEMP = 'Temp12345'; const PW = 'Employee2026x';
let srv; let mgr; let other; let owner; let admin; let emp; const S = {};
const ok = (r, what) => assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const is = (r, status, what) => assert.equal(r.status, status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const pdf = (text = 'x') => `data:application/pdf;base64,${Buffer.from(`%PDF-1.4\n${text}\n%%EOF`).toString('base64')}`;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const plus = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  srv = await startServer();
  const c = () => new Client(srv.base);
  mgr = new Client(srv.base, AT_SEASIDE); other = c(); owner = c(); admin = c(); emp = new Client(srv.base, AT_SEASIDE);
  await mgr.login('olivia_manager_seasidegrandhotel@shiftdesk', 'Manager@123');
  await other.login('james_manager_libertysquarehotel@shiftdesk', 'Manager@123');
  await owner.login('richard_owner@shiftdesk', 'Owner@123');
  await admin.login('alex_admin@shiftdesk', 'Admin@123');
  S.tz = 'America/New_York';
  // a new person whose shift is running right now, so nothing depends on the time of day the test runs
  const start = localNow(S.tz, 60).time; const end = localNow(S.tz, -420).time;
  const r = await mgr.post('/api/staff', { name: 'Tess Walker', position: 'Concierge', phone: '(305) 555-0111', shift_start: start, shift_end: end, work_days: '0,1,2,3,4,5,6', notes: 'private manager note' });
  ok(r, 'add staff'); S.id = r.data.id;
});
after(async () => { await srv?.stop(); });

describe('employee sign-in', () => {
  it('is created by their own manager only', async () => {
    is(await other.post(`/api/staff/${S.id}/account`, { password: TEMP }), 403, 'another hotel');
    is(await owner.post(`/api/staff/${S.id}/account`, { password: TEMP }), 403, 'owner');
    is(await mgr.post(`/api/staff/${S.id}/account`, { password: 'short' }), 400, 'weak password');
    const r = await mgr.post(`/api/staff/${S.id}/account`, { password: TEMP }); ok(r, 'create');
    assert.equal(r.data.username, 'tess_employee_seasidegrandhotel@shiftdesk'); S.username = r.data.username;
    is(await mgr.post(`/api/staff/${S.id}/account`, { password: TEMP }), 400, 'twice');
  });
  it('makes the employee choose their own password first', async () => {
    const u = await emp.login(S.username, TEMP);
    assert.equal(u.role, 'employee'); assert.equal(u.must_change_password, true);
    is(await emp.get('/api/me/today'), 403, 'before the password change');
    ok(await emp.post('/api/me/password', { current: TEMP, next: PW }), 'change');
    ok(await emp.get('/api/me/today'), 'after');
  });
  it('gives access to nobody else\'s data', async () => {
    const someone = (await mgr.get('/api/staff')).data.find((s) => s.id !== S.id); S.someone = someone.id;
    for (const p of ['/api/staff', `/api/staff/${S.id}`, `/api/staff/${someone.id}/documents`, '/api/leave', '/api/events', '/api/roster', '/api/dashboard', '/api/breaks', '/api/reports', '/api/users',
      '/api/audit', '/api/announcements', '/api/departments', '/api/owners', '/api/admin/health', '/api/owner/settings']) is(await emp.get(p), 403, p);
    is(await emp.get(`/api/staff/${someone.id}/photo`), 403, "someone else's photo");
    is(await emp.post(`/api/staff/${S.id}/punch`, { type: 'in' }), 403, 'manager punch');
    is(await emp.put('/api/me', { name: 'New Name', phone: '(305) 555-0111' }), 403, 'own name');
    const props = (await emp.get('/api/properties')).data;
    assert.equal(props.length, 1); assert.ok(!('owner_name' in props[0]));
    for (const p of ['/api/me/today', '/api/me/history', '/api/me/details']) assert.doesNotMatch(JSON.stringify((await emp.get(p)).data), /private manager note|hourly_rate/, p);
    for (const c of [mgr, owner, admin]) is(await c.get('/api/me/today'), 403, 'employee route for other roles');
  });
});

describe('tasks', () => {
  it('the manager assigns, the employee finishes', async () => {
    const d = localNow(S.tz).date; const T = { title: 'Polish the bell', details: 'Front desk', due_date: plus(d, -1), priority: 'high', staff_ids: [S.id] };
    is(await emp.post('/api/tasks', T), 403, 'employee'); is(await owner.post('/api/tasks', T), 403, 'owner'); is(await other.post('/api/tasks', T), 400, 'another hotel');
    is(await mgr.post('/api/tasks', { ...T, title: '' }), 400, 'no title'); is(await mgr.post('/api/tasks', { ...T, staff_ids: [] }), 400, 'nobody'); is(await mgr.post('/api/tasks', { ...T, due_date: '2026-02-31' }), 400, 'date');
    is(await mgr.post('/api/tasks', { ...T, staff_ids: [S.someone] }), 400, 'no sign-in');
    ok(await mgr.post('/api/tasks', T), 'assign');
    const [t] = (await emp.get('/api/me/tasks')).data; assert.equal(t.status, 'overdue'); assert.equal((await emp.get('/api/me/today')).data.tasks.length, 1);
    assert.ok((await emp.get('/api/notifications')).data.some((n) => n.title === 'New task: Polish the bell')); assert.ok((await mgr.get('/api/notifications')).data.some((n) => n.title === 'Task overdue: Polish the bell'));
    is(await other.put(`/api/tasks/${t.id}`, T), 403, 'another manager'); is(await other.del(`/api/tasks/${t.id}`), 403, 'another manager'); is(await mgr.post(`/api/me/tasks/${t.id}`, {}), 403, 'manager');
    ok(await mgr.put(`/api/tasks/${t.id}`, { ...T, due_date: plus(d, 2) }), 'edit'); assert.equal((await emp.get('/api/me/tasks')).data[0].status, 'open');
    ok(await emp.post(`/api/me/tasks/${t.id}`, { done: true, note: 'Shiny' }), 'done'); const m = (await mgr.get('/api/tasks')).data.find((x) => x.id === t.id); assert.equal(m.status, 'done'); assert.equal(m.done_note, 'Shiny');
    is(await mgr.put(`/api/tasks/${t.id}`, T), 409, 'finished'); ok(await emp.post(`/api/me/tasks/${t.id}`, { done: false }), 'open again');
    ok(await mgr.del(`/api/tasks/${t.id}`), 'delete'); assert.equal((await emp.get('/api/me/tasks')).data.length, 0);
  });
  it('the manager moves someone to another department with the shift', async () => {
    const s = (await mgr.get('/api/staff')).data.find((x) => x.id === S.id); const dep = (await mgr.get('/api/departments')).data[0];
    const body = { shift_start: s.shift_start, shift_end: s.shift_end, work_days: s.work_days };
    is(await mgr.put(`/api/staff/${S.id}/schedule`, { ...body, department_id: 999999 }), 400, 'unknown'); ok(await mgr.put(`/api/staff/${S.id}/schedule`, { ...body, department_id: dep.id }), 'set');
    assert.equal((await mgr.get('/api/staff')).data.find((x) => x.id === S.id).department_id, dep.id); ok(await mgr.put(`/api/staff/${S.id}/schedule`, body), 'left out'); assert.equal((await emp.get('/api/me/today')).data.staff.department, dep.name);
  });
});

describe('own attendance', () => {
  it('follows check in, break, check out, once per shift', async () => {
    is(await mgr.post(`/api/staff/${S.id}/punch`, { type: 'in' }), 403, 'the manager cannot check them in');
    is(await emp.post('/api/me/punch', { type: 'out' }), 409, 'out before in');
    is(await emp.post('/api/me/punch', { type: 'constructor' }), 400, 'nonsense');
    const two = await Promise.all([emp.post('/api/me/punch', { type: 'in' }), emp.post('/api/me/punch', { type: 'in' })]);
    assert.deepEqual(two.map((r) => r.status).sort(), [200, 409], 'a double tap is recorded once');
    is(await emp.post('/api/me/punch', { type: 'break_start' }), 400, 'break without a reason');
    is(await emp.post('/api/me/punch', { type: 'break_start', reason_type: 'Other' }), 400, '"Other" without details');
    ok(await emp.post('/api/me/punch', { type: 'break_start', reason_type: 'Lunch' }), 'break');
    assert.equal((await emp.get('/api/me/today')).data.staff.status, 'on_break');
    ok(await emp.post('/api/me/punch', { type: 'break_end' }), 'end break');
    ok(await emp.post('/api/me/punch', { type: 'out', note: 'Done' }), 'out');
    const again = await emp.post('/api/me/punch', { type: 'in' });
    is(again, 409, 'second check-in'); assert.match(again.data.error, /^You have already checked in/);
    const d = (await emp.get('/api/me/today')).data;
    assert.equal(d.staff.shift_done, true); assert.equal(d.events.length, 4);
  });
  it('shows up for the manager, and in the own history and schedule', async () => {
    const ev = (await mgr.get(`/api/events?staff_id=${S.id}`)).data;
    assert.equal(ev.length, 4); assert.equal(ev[0].recorded_by_name, 'Tess Walker'); S.event = ev.find((e) => e.type === 'in');
    const h = (await emp.get('/api/me/history?days=7')).data;
    assert.equal(h.staff.id, S.id); assert.equal(h.stats.shifts, 1);
    const w = (await emp.get('/api/me/schedule')).data;
    assert.deepEqual(w.rows.map((r) => r.id), [S.id]);
  });
  it('can be switched off by the owner', async () => {
    const s = (await owner.get('/api/owner/settings')).data;
    const body = { ...s.rules, permissions: { employee: { history_view: false, leave_apply: false } } };
    ok(await owner.put('/api/owner/settings', body), 'switch off');
    is(await emp.get('/api/me/history'), 403, 'history');
    is(await emp.post('/api/me/leave', {}), 403, 'leave');
    body.permissions.employee = { history_view: true, leave_apply: true };
    ok(await owner.put('/api/owner/settings', body), 'switch on');
  });
});

describe('details, photo and documents', () => {
  it('saves contact details', async () => {
    is(await emp.put('/api/me/details', { phone: 'abc' }), 400, 'bad phone');
    is(await emp.put('/api/me/details', { phone: '(305) 555-0112', emergency_phone: '(305) 555-0113' }), 400, 'emergency number without a name');
    ok(await emp.put('/api/me/details', { phone: '(305) 555-0112', email: 'tess@example.com', address: '1 Main St', emergency_name: 'Sam', emergency_phone: '(305) 555-0113' }), 'save');
    const s = (await mgr.get(`/api/staff/${S.id}`)).data.staff;
    assert.equal(s.phone, '(305) 555-0112'); assert.equal(s.emergency_name, 'Sam'); assert.equal(s.notes, 'private manager note');
  });
  it('adds and removes the profile photo', async () => {
    is(await emp.put('/api/me/photo', { data: 'data:image/png;base64,AAAA' }), 400, 'not a picture');
    const r = await emp.put('/api/me/photo', { data: PNG }); ok(r, 'photo'); assert.equal(r.data.user.has_photo, true);
    is(await emp.get(`/api/staff/${S.id}/photo`), 200, 'own photo');
    assert.equal((await emp.put('/api/me/photo', { data: null })).data.user.has_photo, false);
  });
  it('takes documents, encrypted on disk, and lets only the right people open them', async () => {
    assert.equal((await emp.get('/api/me/documents')).data.missing.length, 4);
    is(await emp.post('/api/me/documents', { type: 'photo_id', data: `data:application/pdf;base64,${Buffer.from('<html><script>').toString('base64')}` }), 400, 'not a pdf');
    is(await emp.post('/api/me/documents', { type: 'nope', data: pdf() }), 400, 'unknown type');
    is(await emp.post('/api/me/documents', { type: 'photo_id', data: pdf(), expires_on: '2020-01-01' }), 400, 'expired');
    const big = await emp.post('/api/me/documents', { type: 'contract', data: pdf('y'.repeat(2_500_000)) }); ok(big, '2.5 MB file');
    is(await emp.post('/api/me/documents', { type: 'contract', data: pdf('y'.repeat(3_000_100)) }), 400, 'over 3 MB');
    const r = await emp.post('/api/me/documents', { type: 'photo_id', data: pdf('secret text'), file_name: "my id'(1).pdf", expires_on: plus(localNow(S.tz).date, 400) }); ok(r, 'upload'); S.doc = r.data.id;
    const files = fs.readdirSync(path.join(srv.dataDir, 'documents', String(S.id))); assert.equal(files.length, 2);
    for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(srv.dataDir, 'documents', String(S.id), f), 'latin1'), /%PDF|secret text/);
    const f = await emp.get(`/api/documents/${S.doc}/file`); is(f, 200, 'own file');
    assert.match(f.data, /secret text/); assert.equal(f.headers.get('content-type'), 'application/pdf'); assert.match(f.headers.get('content-disposition'), /^attachment/);
    is(await mgr.get(`/api/documents/${S.doc}/file`), 200, 'manager');
    for (const [c, code] of [[other, 403], [owner, 403], [admin, 403], [new Client(srv.base), 401]]) is(await c.get(`/api/documents/${S.doc}/file`), code, 'others');
    is(await other.get(`/api/staff/${S.id}/documents`), 403, 'list from another hotel');
  });
  it('is reviewed by the manager and replaced by a new upload', async () => {
    assert.ok((await mgr.get('/api/notifications')).data.some((n) => n.type === 'document' && n.staff_id === S.id), 'manager is told');
    is(await other.post(`/api/documents/${S.doc}/review`, { decision: 'approved' }), 403, 'another hotel');
    is(await emp.post(`/api/documents/${S.doc}/review`, { decision: 'approved' }), 403, 'the employee');
    is(await mgr.post(`/api/documents/${S.doc}/review`, { decision: 'rejected' }), 400, 'reject without a reason');
    ok(await mgr.post(`/api/documents/${S.doc}/review`, { decision: 'approved' }), 'approve');
    is(await emp.del(`/api/me/documents/${S.doc}`), 409, 'delete an approved document');
    ok(await emp.post('/api/me/documents', { type: 'photo_id', data: pdf('new') }), 'replace');
    const l = (await emp.get('/api/me/documents')).data.documents.filter((d) => d.type === 'photo_id');
    assert.equal(l.length, 1); assert.equal(l[0].status, 'pending');
    is(await emp.get(`/api/documents/${S.doc}/file`), 404, 'the old one is gone');
    ok(await emp.del(`/api/me/documents/${l[0].id}`), 'delete a waiting one');
    assert.equal(fs.readdirSync(path.join(srv.dataDir, 'documents', String(S.id))).length, 1, 'files are removed too');
  });
});

describe('leave and notifications', () => {
  it('applies, is decided by the manager, and the employee is told', async () => {
    const today = localNow(S.tz).date; const a = { type: 'Annual', start_date: plus(today, 10), end_date: plus(today, 12), reason: 'Trip' };
    is(await emp.post('/api/me/leave', { ...a, reason: '' }), 400, 'no reason');
    is(await emp.post('/api/me/leave', { ...a, start_date: plus(today, -30) }), 400, 'long ago');
    const r = await emp.post('/api/me/leave', { ...a, status: 'approved', staff_id: S.someone }); ok(r, 'apply'); assert.equal(r.data.status, 'pending');
    is(await emp.post('/api/me/leave', a), 409, 'overlap');
    const l = (await mgr.get('/api/leave')).data.find((x) => x.id === r.data.id); assert.equal(l.staff_id, S.id); assert.equal(l.status, 'pending');
    ok(await mgr.post(`/api/leave/${l.id}/decide`, { decision: 'approved', note: 'Enjoy' }), 'approve');
    is(await emp.post(`/api/me/leave/${l.id}/cancel`), 409, 'cancel approved leave');
    const b = await emp.post('/api/me/leave', { ...a, start_date: plus(today, 20), end_date: plus(today, 20) });
    ok(await emp.post(`/api/me/leave/${b.data.id}/cancel`), 'cancel waiting leave');
    const foreign = (await mgr.get('/api/leave')).data.find((x) => x.staff_id !== S.id);
    is(await emp.post(`/api/me/leave/${foreign.id}/cancel`), 404, "someone else's leave");
    assert.ok((await emp.get('/api/me/leave')).data.every((x) => x.staff_id === S.id));
  });
  it('tells the employee about shift changes and corrections', async () => {
    const e = S.event; const at = new Date(Date.parse(e.at) - 10 * 60000);
    const p = localNow(S.tz, (Date.now() - at.getTime()) / 60000);
    ok(await mgr.patch(`/api/events/${e.id}`, { date: p.date, time: p.time, edit_reason: 'Tablet was slow' }), 'correct');
    const s = (await mgr.get(`/api/staff/${S.id}`)).data.staff;
    ok(await mgr.put(`/api/staff/${S.id}/schedule`, { shift_start: s.shift_start, shift_end: s.shift_end, work_days: '1,2,3' }), 'schedule');
    const n = (await emp.get('/api/me/notifications')).data;
    for (const t of ['leave_request', 'document', 'shift_changed', 'correction_request']) assert.ok(n.messages.some((m) => m.type === t), t);
    assert.ok(n.messages.every((m) => !m.read));
    const bell = (await emp.get('/api/notifications')).data;
    assert.ok(bell.some((x) => x.id === n.messages[0].id)); assert.ok(bell.some((x) => /required document/.test(x.title)));
    assert.ok(!/has(n't)? checked|Daniel|Chloe/.test(JSON.stringify(bell).replace(/You haven't/g, '')), 'nothing about colleagues');
    ok(await emp.post('/api/me/notifications/read', { ids: [Number(n.messages[0].id.slice(2))] }), 'read one');
    assert.ok(!(await emp.get('/api/notifications')).data.some((x) => x.id === n.messages[0].id));
    ok(await emp.post('/api/me/notifications/read'), 'read all');
    assert.ok((await emp.get('/api/me/notifications')).data.messages.every((m) => m.read));
  });
});

describe('2-step verification and access', () => {
  it('works for employees, and the manager can reset it', async () => {
    const { secret } = (await emp.post('/api/me/2fa/setup')).data;
    ok(await emp.post('/api/me/2fa/enable', { code: totpAt(secret, currentStep()) }), 'enable');
    const c = new Client(srv.base); const r = await c.post('/api/auth/login', { username: S.username, password: PW });
    assert.equal(r.data.two_factor, true); is(await c.get('/api/me'), 401, 'not signed in yet');
    ok(await c.post('/api/auth/2fa', { ticket: r.data.ticket, code: totpAt(secret, currentStep() + 1) }), 'second step');
    is(await other.put(`/api/staff/${S.id}/account`, { reset_2fa: true }), 403, 'another hotel');
    ok(await mgr.put(`/api/staff/${S.id}/account`, { reset_2fa: true }), 'reset');
    is(await emp.get('/api/me'), 401, 'signed out'); assert.equal((await emp.login(S.username, PW)).two_factor, false);
  });
  it('can be required for every employee by the super admin', async () => {
    const s = (await admin.get('/api/settings')).data;
    ok(await admin.put('/api/settings', { ...s, require_2fa_employees: true }), 'require');
    is(await emp.get('/api/me/today'), 403, 'must set it up'); assert.equal((await emp.get('/api/me')).data.user.must_setup_2fa, true);
    ok(await admin.put('/api/settings', { ...s, require_2fa_employees: false }), 'undo');
  });
  it('ends when access is switched off or the person leaves', async () => {
    ok(await mgr.put(`/api/staff/${S.id}/account`, { active: false }), 'off');
    is(await emp.get('/api/me'), 401, 'signed out'); is(await emp.post('/api/auth/login', { username: S.username, password: PW }), 401, 'sign in');
    ok(await mgr.put(`/api/staff/${S.id}/account`, { active: true }), 'on'); await emp.login(S.username, PW);
    const s = (await mgr.get(`/api/staff/${S.id}`)).data.staff;
    ok(await mgr.put(`/api/staff/${S.id}`, { ...s, employment_status: 'Suspended' }), 'suspend');
    is(await emp.get('/api/me'), 401, 'session'); is(await emp.post('/api/auth/login', { username: S.username, password: PW }), 403, 'sign in');
    const r = await mgr.put(`/api/staff/${S.id}`, { ...s, name: 'Tessa Walker' }); ok(r, 'back, with a new first name');
    assert.equal(r.data.username, 'tessa_employee_seasidegrandhotel@shiftdesk'); await emp.login(r.data.username, PW);
  });
});

describe('sample data script', () => {
  it('only adds, gives everyone a sign-in, and can run twice', async () => {
    const database = await startDatabase(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftdesk-demo-'));
    const env = { DATABASE_URL: database.url, SHIFTDESK_DATA_DIR: dir };
    const sql = async (q) => { const c = new pg.Client(database.url); await c.connect(); try { return (await c.query(q)).rows; } finally { await c.end(); } };
    let s2;
    try {
      await runScript('migrate.js', [], env);
      // Daniel's last recorded shift was a week ago; the script fills the days since then
      const [daniel] = await sql("SELECT id FROM staff WHERE name='Daniel Brooks'");
      await sql(`DELETE FROM events WHERE staff_id=${daniel.id} AND at > '${new Date(Date.now() - 7 * 864e5).toISOString()}'`);
      const leave = await sql('SELECT * FROM leave_requests ORDER BY id'); const [{ m }] = await sql('SELECT MAX(id) AS m FROM events'); const old = await sql(`SELECT * FROM events WHERE id<=${m} ORDER BY id`);
      assert.match(await runScript('demo-data.js', [], env), /Added: [1-9]\d* sign-ins, [1-9]\d* attendance entries/);
      assert.deepEqual(await sql(`SELECT * FROM events WHERE id<=${m} ORDER BY id`), old, 'recorded attendance is untouched');
      assert.deepEqual(await sql(`SELECT * FROM leave_requests WHERE id<=${leave.at(-1).id} ORDER BY id`), leave, 'recorded leave is untouched');
      const seq = (await sql(`SELECT type FROM events WHERE staff_id=${daniel.id} AND id>${m} ORDER BY at`)).map((r) => r.type);
      assert.ok(seq.length >= 6 && seq[0] === 'in' && seq.at(-1) === 'out'); assert.ok(seq.every((x, i) => x !== 'in' || i === 0 || seq[i - 1] === 'out'));
      assert.equal((await sql('SELECT COUNT(*)::int AS c FROM staff WHERE active=1 AND user_id IS NULL'))[0].c, 0);
      const rows = fs.readFileSync(path.join(dir, 'all-logins.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.slice(1, -1).split('","')).filter((r) => r[0] === 'Employee').map((r) => r.slice(1));
      const all = fs.readFileSync(path.join(dir, 'all-logins.csv'), 'utf8'); for (const x of ['"Super Admin","All"', 'richard_owner@shiftdesk","Owner@123"', 'olivia_manager_seasidegrandhotel@shiftdesk","Manager@123"']) assert.ok(all.includes(x), x);
      assert.equal((await sql("SELECT COUNT(*)::int AS c FROM staff s JOIN users u ON u.id=s.user_id WHERE s.active=1 AND NOT EXISTS (SELECT 1 FROM staff_notifications n WHERE n.staff_id=s.id AND n.type='shift_notice')"))[0].c, 0, 'everyone has a shift message');
      assert.ok(rows.length > 30); assert.equal(new Set(rows.map((r) => r[3])).size, rows.length, 'every password is different');
      assert.match(await runScript('demo-data.js', [], env), /Added: 0 sign-ins, 0 attendance entries, 0 leave requests, 0 sample documents, 0 notifications\.\s+Also: 0 announcements, 0 correction requests, 0 tasks/);
      assert.equal(fs.readFileSync(path.join(dir, 'all-logins.csv'), 'utf8'), all, 'the list is the same the second time');
      // one shared demo password for everyone who has not chosen their own
      await assert.rejects(runScript('demo-data.js', ['--employee-password', 'short'], env));
      await sql("UPDATE users SET must_change_password=0 WHERE username='" + rows[1][2] + "'");
      assert.match(await runScript('demo-data.js', ['--employee-password', 'Demo-Pass-9'], env), new RegExp(`${rows.length - 1} employees can sign in with it; 1 already chose`));
      const list2 = fs.readFileSync(path.join(dir, 'all-logins.csv'), 'utf8'); assert.equal(list2.split('"Demo-Pass-9"').length - 1, rows.length - 1); assert.ok(list2.includes(rows[1][3]), 'the other password is still listed'); rows[0][3] = 'Demo-Pass-9';
      s2 = await startServer({ database, env: { SHIFTDESK_DATA_DIR: dir } });
      const c = new Client(s2.base); const [, , username, password] = rows[0]; assert.equal((await c.login(username, password)).must_change_password, false); ok(await c.get('/api/me/today'), 'works straight away');
      ok(await c.post('/api/me/password', { current: password, next: PW }), 'own password');
      const d = (await c.get('/api/me/documents')).data.documents; assert.ok(d.length >= 2);
      assert.match((await c.get(`/api/documents/${d[0].id}/file`)).data, /SAMPLE DOCUMENT/);
    } finally { await s2?.stop(); await database.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
