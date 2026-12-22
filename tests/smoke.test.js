// End-to-end smoke test: starts a real ShiftDesk server with a fresh demo database and goes through every
// role and every module over the HTTP API, the same calls the browser makes. Steps run in order and share state.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, localNow, localOf, AT_SEASIDE, AT_LIBERTY } from './helpers.js';
import { totpAt, currentStep } from '../src/totp.js';

const ADMIN = ['alex_admin@shiftdesk', 'Admin@123'];
const OWNER_RICHARD = ['richard_owner@shiftdesk', 'Owner@123']; // Seaside Grand, Liberty Square, Golden Gate
const OWNER_PRIYA = ['priya_owner@shiftdesk', 'Owner@123'];     // Pinewood, Desert Bloom, Palm Coast
const MGR_OLIVIA = ['olivia_manager_seasidegrandhotel@shiftdesk', 'Manager@123'];
const MGR_JAMES = ['james_manager_libertysquarehotel@shiftdesk', 'Manager@123'];
const MGR_MARCUS = ['marcus_manager_pinewoodmotorinn@shiftdesk', 'Manager@123'];

let srv; let anon; let admin; let richard; let priya; let olivia; let james; let marcus;
const S = {}; // ids and values shared between steps

const ok = (r, what) => assert.ok(r.status >= 200 && r.status < 300, `${what}: expected success, got ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const is = (r, status, what) => assert.equal(r.status, status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);

before(async () => {
  srv = await startServer();
  anon = new Client(srv.base);
  admin = new Client(srv.base); richard = new Client(srv.base); priya = new Client(srv.base);
  olivia = new Client(srv.base, AT_SEASIDE); james = new Client(srv.base, AT_LIBERTY); marcus = new Client(srv.base);
});
after(async () => { await srv?.stop(); });

// ------------------------------------------------------------------------------------------------
describe('1. Web pages and browser protections', () => {
  it('serves the app shell, scripts, styles and fonts', async () => {
    const page = await anon.get('/');
    is(page, 200, 'GET /');
    assert.match(page.data, /<html/i);
    for (const f of ['/js/app.js', '/js/qr.js', '/js/theme.js', '/css/app.css', '/favicon.svg']) is(await anon.get(f), 200, f);
  });
  it('sends the security headers', async () => {
    const r = await anon.get('/');
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  });
  it('never serves files outside public/', async () => {
    for (const p of ['/..%2fserver.js', '/..%5cserver.js', '/%2e%2e/server.js', '/..%2f..%2fdata%2fshiftdesk.db', '/js/..%2f..%2fpackage.json']) {
      const r = await anon.get(p);
      assert.ok(r.status === 403 || r.status === 400 || (r.status === 200 && /<html/i.test(r.data)), `${p} -> ${r.status}`);
      assert.doesNotMatch(String(r.data), /createServer|"scripts"|SQLite format/, `${p} leaked a file`);
    }
    is(await anon.get('/%00'), 400, 'null byte');
  });
  it('answers unknown pages with the app (single-page routing)', async () => {
    const r = await anon.get('/some/deep/link');
    is(r, 200, 'deep link'); assert.match(r.data, /<html/i);
  });
});

// ------------------------------------------------------------------------------------------------
describe('2. Signing in', () => {
  it('refuses API calls without a session', async () => {
    is(await anon.get('/api/me'), 401, 'GET /api/me signed out');
    is(await anon.get('/api/staff'), 401, 'GET /api/staff signed out');
  });
  it('refuses a wrong password with a generic message', async () => {
    const r = await anon.post('/api/auth/login', { username: ADMIN[0], password: 'wrong-password-1' });
    is(r, 401, 'wrong password'); assert.equal(r.data.error, 'Invalid username or password');
    const r2 = await anon.post('/api/auth/login', { username: 'nobody@shiftdesk', password: 'whatever1' });
    is(r2, 401, 'unknown user'); assert.equal(r2.data.error, 'Invalid username or password');
  });
  it('signs in the super admin, two owners and three managers', async () => {
    assert.equal((await admin.login(...ADMIN)).role, 'superadmin');
    assert.equal((await richard.login(...OWNER_RICHARD)).role, 'owner');
    assert.equal((await priya.login(...OWNER_PRIYA)).role, 'owner');
    const o = await olivia.login(...MGR_OLIVIA);
    assert.equal(o.role, 'manager'); assert.equal(o.property_name, 'Seaside Grand Hotel');
    S.oliviaProp = o.property_id; S.oliviaStaffId = o.staff_id; S.tz = o.timezone;
    const j = await james.login(...MGR_JAMES); S.jamesProp = j.property_id;
    const m = await marcus.login(...MGR_MARCUS); S.marcusProp = m.property_id;
  });
  it('rejects requests that are not JSON or come from another site', async () => {
    is(await admin.post('/api/auth/logout', {}, { 'content-type': 'text/plain' }), 415, 'text/plain body');
    is(await admin.post('/api/me/sessions/revoke-others', {}, { origin: 'https://evil.example' }), 403, 'foreign Origin');
    is(await admin.post('/api/me/sessions/revoke-others', {}, { origin: 'null' }), 403, 'Origin: null');
    ok(await admin.get('/api/me'), 'admin still signed in');
  });
  it('locks sign-in after 5 wrong passwords (forged X-Forwarded-For is ignored)', async () => {
    const c = new Client(srv.base);
    for (let i = 0; i < 5; i++) is(await c.post('/api/auth/login', { username: OWNER_PRIYA[0], password: `bad-${i}-x1` }, { 'x-forwarded-for': `9.9.9.${i}` }), 401, `wrong try ${i + 1}`);
    const r = await c.post('/api/auth/login', { username: OWNER_PRIYA[0], password: OWNER_PRIYA[1] }, { 'x-forwarded-for': '8.8.8.8' });
    is(r, 429, 'locked even with the right password'); assert.match(r.data.error, /Too many failed attempts/);
    ok(await priya.get('/api/me'), "an existing session isn't affected");
  });
  it('lists my sessions and signs out', async () => {
    const extra = new Client(srv.base); await extra.login(...MGR_JAMES);
    const list = await james.get('/api/me/sessions'); ok(list, 'sessions');
    assert.ok(list.data.length >= 2 && list.data.some((s) => s.current));
    ok(await james.post('/api/me/sessions/revoke-others'), 'sign out other devices');
    is(await extra.get('/api/me'), 401, 'other device signed out');
    await extra.login(...MGR_JAMES);
    ok(await extra.post('/api/auth/logout'), 'logout'); is(await extra.get('/api/me'), 401, 'after logout');
  });
});

// ------------------------------------------------------------------------------------------------
describe('3. Who can see what (role separation)', () => {
  it('keeps the super admin out of hotel operations', async () => {
    for (const p of ['/api/staff', '/api/dashboard', '/api/roster', '/api/events', '/api/leave', '/api/breaks', '/api/reports', '/api/overview']) is(await admin.get(p), 403, `admin ${p}`);
    const props = await admin.get('/api/properties'); ok(props, 'admin properties');
    assert.ok(props.data.length >= 8 && props.data.every((p) => p.staff_count === undefined && p.managers === undefined), 'admin sees hotels but not who works there');
  });
  it('keeps owners out of daily operations and platform admin', async () => {
    for (const p of ['/api/dashboard', '/api/roster', '/api/events', '/api/leave', '/api/breaks', '/api/owners', '/api/billing', '/api/admin/health', '/api/platform']) is(await richard.get(p), 403, `owner ${p}`);
    is(await richard.post('/api/staff/1/punch', { type: 'in' }), 403, 'owner cannot punch people in');
  });
  it('keeps managers out of owner and admin pages', async () => {
    for (const p of ['/api/owners', '/api/billing', '/api/admin/health', '/api/overview', '/api/owner/managers', '/api/users', '/api/analytics', '/api/platform']) is(await olivia.get(p), 403, `manager ${p}`);
  });
  it('limits each owner to their own hotels', async () => {
    const mine = await richard.get('/api/properties'); ok(mine, 'richard hotels');
    assert.deepEqual(mine.data.map((p) => p.name).sort(), ['Golden Gate Suites', 'Liberty Square Hotel', 'Seaside Grand Hotel']);
    S.richardProps = mine.data.map((p) => p.id);
    assert.ok(![S.marcusProp].some((id) => S.richardProps.includes(id)));
    assert.ok([403, 404].includes((await richard.get(`/api/owner/hotels/${S.marcusProp}`)).status), "richard cannot open priya's hotel");
    assert.ok([403, 404].includes((await richard.get(`/api/staff?property_id=${S.marcusProp}`)).status), "richard cannot list priya's staff");
  });
  it('limits each manager to their own hotel', async () => {
    const theirs = await marcus.get('/api/staff'); ok(theirs, 'marcus staff');
    S.marcusStaffId = theirs.data.find((s) => s.account_role !== 'manager').id;
    assert.ok([403, 404].includes((await olivia.get(`/api/staff/${S.marcusStaffId}`)).status), 'olivia cannot open marcus staff');
    assert.ok([403, 404].includes((await olivia.post(`/api/staff/${S.marcusStaffId}/punch`, { type: 'in' })).status), 'olivia cannot punch marcus staff');
    assert.ok([403, 404].includes((await olivia.get(`/api/staff?property_id=${S.marcusProp}`)).status), "olivia cannot list another hotel's staff");
  });
  it('hides pay rates from managers', async () => {
    const r = await olivia.get('/api/staff'); ok(r, 'olivia staff');
    assert.ok(r.data.length > 0 && r.data.every((s) => !('hourly_rate' in s)));
  });
});

// ------------------------------------------------------------------------------------------------
describe('4. Super Admin panel', () => {
  it('opens every super admin page', async () => {
    for (const p of ['/api/platform', '/api/owners', '/api/billing', '/api/roles', '/api/admin/health', '/api/audit', '/api/audit?category=security',
      '/api/analytics', '/api/analytics?days=90', '/api/announcements', '/api/notifications', '/api/properties', '/api/users', '/api/settings', '/api/meta', '/api/me/activity']) ok(await admin.get(p), `admin ${p}`);
    const h = await admin.get('/api/admin/health');
    assert.equal(h.data.database.integrity, 'ok');
  });
  it('creates an owner with a new hotel, then edits them', async () => {
    const hotel = await admin.post('/api/properties', { name: 'Smoke Test Inn', type: 'Inn', city: 'Boston, MA', timezone: 'America/New_York', address: '1 Test St' }); ok(hotel, 'create hotel');
    S.newHotel = hotel.data.id;
    const o = await admin.post('/api/owners', { name: 'Tess Tester', company: 'Smoke Co', email: 'tess@example.com', phone: '(617) 555-0101', password: 'Owner@456', property_ids: [S.newHotel] });
    ok(o, 'create owner'); assert.equal(o.data.username, 'tess_owner@shiftdesk'); S.newOwner = o.data.id;
    const one = await admin.get(`/api/owners/${S.newOwner}`); ok(one, 'owner detail');
    assert.deepEqual(one.data.hotels.map((h) => h.name), ['Smoke Test Inn']);
    ok(await admin.put(`/api/owners/${S.newOwner}`, { name: 'Tess Tester', company: 'Smoke Co Ltd', email: 'tess@example.com', phone: '(617) 555-0101' }), 'edit owner');
    is(await admin.post('/api/owners', { name: 'X', company: 'Y', password: 'short' }), 400, 'weak password refused');
    is(await admin.post('/api/owners', { name: 'X', company: 'Y', phone: 'not a phone', password: 'Owner@456' }), 400, 'bad phone refused');
  });
  it('makes the new owner change their temporary password before anything else', async () => {
    const tess = new Client(srv.base);
    const u = await tess.login('tess_owner@shiftdesk', 'Owner@456');
    assert.equal(u.must_change_password, true);
    const blocked = await tess.get('/api/overview');
    is(blocked, 403, 'blocked until password changed'); assert.match(blocked.data.error, /Choose your own password/);
    ok(await tess.post('/api/me/password', { current: 'Owner@456', next: 'TessOwn99' }), 'change password');
    ok(await tess.get('/api/overview'), 'works after the change');
  });
  it('sends an announcement to owners', async () => {
    const a = await admin.post('/api/announcements', { title: 'Smoke: maintenance window', body: 'Saturday 2 AM', audience: 'all', priority: 'high' }); ok(a, 'post');
    S.adminAnn = a.data.id;
    const seen = await richard.get('/api/announcements'); ok(seen, 'owner reads');
    assert.ok(seen.data.some((x) => x.id === S.adminAnn), 'owner sees the announcement');
    ok(await admin.put(`/api/announcements/${S.adminAnn}`, { active: false }), 'archive');
    ok(await admin.del(`/api/announcements/${S.adminAnn}`), 'delete');
  });
  it('runs billing: plan price, subscription, invoices and payment', async () => {
    const b = await admin.get('/api/billing'); ok(b, 'billing');
    const plan = b.data.plans[0];
    ok(await admin.put(`/api/billing/plans/${plan.id}`, { price_monthly: plan.price_monthly, max_staff: plan.max_staff ?? '', description: plan.description }), 'edit plan');
    ok(await admin.put(`/api/billing/owners/${S.newOwner}`, { plan_id: plan.id, status: 'active', renews_on: '2027-01-01' }), 'subscription');
    is(await admin.put(`/api/billing/owners/${S.newOwner}`, { plan_id: plan.id, status: 'active', renews_on: '2027-02-30' }), 400, 'impossible renewal date refused');
    ok(await admin.post('/api/billing/invoices/generate'), 'generate invoices');
    const after = await admin.get('/api/billing');
    const inv = after.data.invoices.find((i) => i.owner_id === S.newOwner && i.status === 'due');
    assert.ok(inv, 'an invoice was created for the new owner');
    ok(await admin.post(`/api/billing/invoices/${inv.id}`, { status: 'paid', method: 'Bank transfer', reference: 'SMOKE-1' }), 'mark paid');
    is(await admin.post(`/api/billing/invoices/${inv.id}`, { status: 'void' }), 409, 'paid invoice cannot be voided');
  });
  it('makes, lists and downloads a backup', async () => {
    const r = await admin.post('/api/admin/backups'); ok(r, 'backup'); assert.match(r.data.name, /^shiftdesk-manual-/);
    const h = await admin.get('/api/admin/health');
    assert.ok(h.data.backups.some((b) => b.name === r.data.name));
    const get = (name, password = 'Admin@123') => admin.post('/api/admin/backups/download', { name, password });
    is(await get(r.data.name, 'wrong-pass1'), 400, 'download without the password'); const file = await get(r.data.name);
    is(file, 200, 'download'); assert.match(file.headers.get('content-disposition'), /attachment/);
    is(await get('../shiftdesk.db'), 404, 'path in backup name refused');
  });
  it('saves platform settings', async () => {
    const cur = (await admin.get('/api/settings')).data;
    ok(await admin.put('/api/settings', { platform_name: cur.platform_name || 'ShiftDesk', company_name: cur.company_name || 'ShiftDesk', timezone: 'America/New_York', session_hours: 8 }), 'save');
    is(await admin.put('/api/settings', { platform_name: 'X', company_name: 'Y', timezone: 'Not/AZone', session_hours: 8 }), 400, 'bad time zone refused');
  });
});

// ------------------------------------------------------------------------------------------------
describe('5. Owner panel', () => {
  it('opens every owner page', async () => {
    for (const p of ['/api/overview', '/api/owner/managers', '/api/owner/manager-attendance', '/api/owner/settings', '/api/owner/corrections', '/api/staff',
      '/api/users', '/api/announcements', '/api/audit', '/api/analytics', '/api/notifications', '/api/departments']) ok(await richard.get(p), `owner ${p}`);
    ok(await richard.get(`/api/owner/hotels/${S.oliviaProp}`), 'owner opens one hotel');
    const emp = await richard.get('/api/staff'); assert.ok(emp.data.every((x) => !('phone' in x) && !('hourly_rate' in x)), 'owner sees names and roles only');
  });
  it('saves attendance rules and permissions', async () => {
    const cur = (await richard.get('/api/owner/settings')).data.rules;
    ok(await richard.put('/api/owner/settings', { ...cur, grace_minutes: 10 }), 'save rules');
    is(await richard.put('/api/owner/settings', { ...cur, grace_minutes: 500 }), 400, 'out-of-range grace refused');
  });
  it('creates a manager who must change the temporary password', async () => {
    const r = await richard.post('/api/users', { name: 'Gina Grant', role: 'manager', property_id: S.richardProps.find((id) => id !== S.oliviaProp && id !== S.jamesProp), password: 'Temp1234x', must_change_password: true, phone: '(415) 555-0199' });
    ok(r, 'create manager'); S.ginaId = r.data.id; S.ginaUser = r.data.username;
    is(await richard.post('/api/users', { name: 'Nope', role: 'manager', property_id: S.marcusProp, password: 'Temp1234x' }), 403, "cannot add a manager to someone else's hotel");
    const gina = new Client(srv.base); await gina.login(S.ginaUser, 'Temp1234x');
    is(await gina.get('/api/staff'), 403, 'blocked before changing password');
    ok(await gina.post('/api/me/password', { current: 'Temp1234x', next: 'GinaOwn123' }), 'change');
    ok(await gina.get('/api/staff'), 'works after');
    ok(await richard.post(`/api/users/${S.ginaId}/reset-password`, { password: 'Reset1234x' }), 'owner resets password');
    is(await gina.get('/api/me'), 401, 'reset signs the manager out');
  });
  it('sends an announcement that managers can read', async () => {
    const a = await richard.post('/api/announcements', { title: 'Smoke: staff meeting', body: 'Monday 9 AM', audience: 'all' }); ok(a, 'post');
    const seen = await olivia.get('/api/announcements'); assert.ok(seen.data.some((x) => x.id === a.data.id), 'manager sees it');
    const notSeen = await marcus.get('/api/announcements'); assert.ok(!notSeen.data.some((x) => x.id === a.data.id), "another owner's manager does not");
  });
});

// ------------------------------------------------------------------------------------------------
describe('6. Hotel manager: profile, staff, departments and shifts', () => {
  it('opens every manager page', async () => {
    for (const p of ['/api/dashboard', '/api/staff', '/api/roster', '/api/events', '/api/leave', '/api/breaks', '/api/departments', '/api/reports',
      '/api/reports?from=2026-11-01&to=2026-11-30', '/api/announcements', '/api/audit', '/api/notifications', '/api/corrections', '/api/settings', '/api/me/activity']) ok(await olivia.get(p), `manager ${p}`);
    ok(await olivia.get(`/api/staff/${S.oliviaStaffId}`), 'own profile');
  });
  it('requires a valid contact number on My Profile', async () => {
    is(await olivia.put('/api/me', { name: 'Olivia Bennett', phone: '' }), 400, 'empty phone');
    is(await olivia.put('/api/me', { name: 'Olivia Bennett', phone: 'call me' }), 400, 'bad phone');
    const r = await olivia.put('/api/me', { name: 'Olivia Bennett', phone: '(305) 555-0123', email: 'olivia@example.com' }); ok(r, 'good phone');
    assert.equal(r.data.user.phone, '(305) 555-0123');
  });
  it('manages departments and job titles', async () => {
    const d = await olivia.post('/api/departments', { name: 'Smoke Spa' }); ok(d, 'create'); S.dept = d.data.id;
    is(await olivia.post('/api/departments', { name: 'smoke spa' }), 409, 'duplicate name (any case)');
    ok(await olivia.put(`/api/departments/${S.dept}`, { name: 'Smoke Spa & Wellness' }), 'rename');
    const t = await olivia.post(`/api/departments/${S.dept}/designations`, { name: 'Therapist' }); ok(t, 'job title');
    ok(await olivia.del(`/api/designations/${t.data.id}`), 'remove job title');
  });
  it('adds and edits staff', async () => {
    const base = { name: 'Sam Smoke', position: 'Front Desk Agent', phone: '(305) 555-0144', shift_start: '00:00', shift_end: '23:59', work_days: '0,1,2,3,4,5,6', department_id: S.dept };
    const a = await olivia.post('/api/staff', base); ok(a, 'add staff'); S.sam = a.data.id;
    const b = await olivia.post('/api/staff', { ...base, name: 'Riley Shared' }); ok(b, 'add second'); S.riley = b.data.id;
    ok(await olivia.put(`/api/staff/${S.sam}`, { ...base, notes: 'Smoke test', employment_status: 'Probation', hire_date: '2026-01-15' }), 'edit');
    is(await olivia.put(`/api/staff/${S.sam}`, { ...base, hire_date: '2026-02-31' }), 400, 'impossible hire date refused');
    is(await olivia.post('/api/staff', { ...base, shift_start: '25:00' }), 400, 'bad shift time refused');
    const prof = await olivia.get(`/api/staff/${S.sam}?days=7`); ok(prof, 'profile'); assert.equal(prof.data.staff.employment_status, 'Probation');
  });
  it('uploads and removes a staff photo', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    ok(await olivia.put(`/api/staff/${S.sam}/photo`, { data: `data:image/png;base64,${png}` }), 'upload');
    is(await olivia.get(`/api/staff/${S.sam}/photo`), 200, 'read photo');
    is(await olivia.put(`/api/staff/${S.sam}/photo`, { data: 'data:image/png;base64,AAAA' }), 400, 'not a picture refused');
    ok(await olivia.put(`/api/staff/${S.sam}/photo`, { data: null }), 'remove');
  });
  it('changes shifts on the roster, including split shifts', async () => {
    ok(await olivia.put(`/api/staff/${S.riley}/schedule`, { shift_start: '07:00', shift_end: '11:00', split_start: '16:00', split_end: '20:00', work_days: '1,2,3,4,5' }), 'split shift');
    is(await olivia.put(`/api/staff/${S.riley}/schedule`, { shift_start: '07:00', shift_end: '11:00', split_start: '10:00', split_end: '12:00', work_days: '1,2,3' }), 400, 'overlapping parts refused');
    is(await olivia.put(`/api/staff/${S.riley}/schedule`, { shift_start: '07:00', shift_end: '11:00', work_days: '' }), 400, 'no working days refused');
    ok(await olivia.put(`/api/staff/${S.riley}/schedule`, { shift_start: '00:00', shift_end: '23:59', work_days: '0,1,2,3,4,5,6' }), 'back to all day');
    const r = await olivia.get('/api/roster'); ok(r, 'roster');
    assert.equal(r.data.dates.length, 7); assert.ok(r.data.rows.some((x) => x.id === S.riley));
    ok(await olivia.get('/api/roster?week=2026-11-02'), 'another week');
  });
});

// ------------------------------------------------------------------------------------------------
describe('7. Hotel manager: time clock, breaks, leave and corrections', () => {
  let sam; let riley;
  before(async () => {
    const make = async (id) => { const r = await olivia.post(`/api/staff/${id}/account`, { password: 'Temp1234x' }); ok(r, 'sign-in'); const c = new Client(srv.base, AT_SEASIDE); await c.login(r.data.username, 'Temp1234x'); ok(await c.post('/api/me/password', { current: 'Temp1234x', next: 'OwnPass123' }), 'password'); return c; };
    sam = await make(S.sam); riley = await make(S.riley);
  });
  it('cannot punch employees in: they do it themselves', async () => {
    for (const type of ['in', 'out', 'break_start']) is(await olivia.post(`/api/staff/${S.sam}/punch`, { type, reason_type: 'Lunch' }), 403, type);
  });
  it('records a full shift: punch in, lunch break, punch out', async () => {
    ok(await sam.post('/api/me/punch', { type: 'in' }), 'punch in');
    is(await sam.post('/api/me/punch', { type: 'in' }), 409, 'already punched in');
    is(await sam.post('/api/me/punch', { type: 'break_start' }), 400, 'break needs a reason');
    is(await sam.post('/api/me/punch', { type: 'break_start', reason_type: 'Other' }), 400, '"Other" needs a note');
    ok(await sam.post('/api/me/punch', { type: 'break_start', reason_type: 'Lunch' }), 'lunch');
    const board = await olivia.get('/api/staff'); assert.equal(board.data.find((s) => s.id === S.sam).status, 'on_break');
    ok(await sam.post('/api/me/punch', { type: 'break_end' }), 'end break');
    ok(await sam.post('/api/me/punch', { type: 'break_start', reason_type: 'Medical', note: 'Smoke test' }), 'medical break');
    ok(await sam.post('/api/me/punch', { type: 'out' }), 'punch out (ends the break)');
  });
  it('allows only one punch-in per shift', async () => {
    const r = await sam.post('/api/me/punch', { type: 'in' });
    is(r, 409, 'second punch-in'); assert.match(r.data.error, /already punched in and out/);
    const board = await olivia.get('/api/staff'); assert.equal(board.data.find((s) => s.id === S.sam).shift_done, true);
  });
  it('lists breaks and reviews the medical one', async () => {
    const r = await olivia.get('/api/breaks'); ok(r, 'breaks');
    const mine = r.data.rows.filter((b) => b.staff_id === S.sam);
    assert.equal(mine.length, 2);
    const medical = mine.find((b) => b.reason === 'Medical'); assert.equal(medical.needs_review, true);
    ok(await olivia.post(`/api/breaks/${medical.event_id}/review`, { note: 'Checked' }), 'review');
    is(await olivia.post(`/api/breaks/${medical.event_id}/review`, { note: 'again' }), 409, 'already reviewed');
    is(await olivia.post(`/api/breaks/${mine.find((b) => b.reason === 'Lunch').event_id}/review`, {}), 400, 'lunch is not reviewed');
  });
  it('corrects someone else\'s entry with a reason and keeps the original time', async () => {
    const evs = (await olivia.get(`/api/events?staff_id=${S.sam}`)).data;
    const inEv = evs.find((e) => e.type === 'in');
    const t = localOf(inEv.at, S.tz, 5);
    is(await olivia.patch(`/api/events/${inEv.id}`, { date: t.date, time: t.time }), 400, 'reason required');
    is(await olivia.patch(`/api/events/${inEv.id}`, { date: '2026-02-31', time: t.time, edit_reason: 'x' }), 400, 'impossible date refused');
    ok(await olivia.patch(`/api/events/${inEv.id}`, { date: t.date, time: t.time, edit_reason: 'Forgot to tap in' }), 'correct');
    const after = (await olivia.get(`/api/events?staff_id=${S.sam}`)).data.find((e) => e.id === inEv.id);
    assert.equal(after.original_at, inEv.at); assert.equal(after.edit_reason, 'Forgot to tap in');
  });
  it('sends a manager\'s own correction to the owner, who approves it', async () => {
    const own = (await olivia.get(`/api/events?staff_id=${S.oliviaStaffId}&type=in`)).data;
    assert.ok(own.length, 'the demo data has attendance for the manager');
    const e = own[own.length - 1]; // oldest
    const t = localOf(e.at, S.tz, 1);
    is(await olivia.patch(`/api/events/${e.id}`, { date: t.date, time: t.time, edit_reason: 'self' }), 403, 'cannot correct own entry');
    const req = await olivia.post('/api/corrections', { event_id: e.id, date: t.date, time: t.time, reason: 'Clocked in a minute earlier' }); ok(req, 'request');
    is(await olivia.post('/api/corrections', { event_id: e.id, date: t.date, time: t.time, reason: 'again' }), 409, 'one request at a time');
    const list = await richard.get('/api/owner/corrections'); assert.ok(list.data.some((c) => c.id === req.data.id && c.status === 'pending'));
    is(await priya.post(`/api/owner/corrections/${req.data.id}`, { decision: 'approved' }), 403, "another owner can't decide it");
    ok(await richard.post(`/api/owner/corrections/${req.data.id}`, { decision: 'approved' }), 'owner approves');
    const after = (await olivia.get(`/api/events?staff_id=${S.oliviaStaffId}&type=in`)).data.find((x) => x.id === e.id);
    assert.equal(after.original_at, e.at, 'original time kept');
    assert.equal(localOf(after.at, S.tz).time, t.time, 'moved to the requested minute');
    assert.match(after.edit_reason, /^Approved request/);
  });
  it('records, approves, rejects and cancels leave', async () => {
    const d0 = localNow(S.tz).date;
    const plus = (n) => new Date(Date.parse(`${d0}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
    const a = await olivia.post('/api/leave', { staff_id: S.riley, type: 'Annual', start_date: plus(10), end_date: plus(12), reason: 'Holiday' }); ok(a, 'record approved leave');
    assert.equal(a.data.status, 'approved');
    is(await olivia.post('/api/leave', { staff_id: S.riley, type: 'Sick', start_date: plus(11), end_date: plus(11) }), 409, 'overlap refused');
    is(await olivia.post('/api/leave', { staff_id: S.riley, type: 'Sick', start_date: '2026-02-30', end_date: '2026-03-01' }), 400, 'impossible date refused');
    is(await olivia.post('/api/leave', { staff_id: S.riley, type: 'Sick', start_date: plus(5), end_date: plus(3) }), 400, 'end before start refused');
    is(await olivia.post('/api/leave', { staff_id: S.marcusStaffId, type: 'Sick', start_date: plus(20), end_date: plus(20) }), 403, "other hotel's staff refused");
    const p = await olivia.post('/api/leave', { staff_id: S.riley, type: 'Casual', start_date: plus(20), end_date: plus(20), status: 'pending' }); ok(p, 'pending leave');
    is(await olivia.post(`/api/leave/${p.data.id}/decide`, { decision: 'rejected' }), 400, 'rejecting needs a reason');
    ok(await olivia.post(`/api/leave/${p.data.id}/decide`, { decision: 'rejected', note: 'Short-staffed' }), 'reject');
    ok(await olivia.post(`/api/leave/${a.data.id}/cancel`), 'cancel approved leave');
    const list = await olivia.get('/api/leave'); assert.equal(list.data.find((l) => l.id === a.data.id).status, 'cancelled');
  });
  it('shares an employee with another hotel of the same owner', async () => {
    ok(await richard.post('/api/owner/assignments', { staff_id: S.riley, property_id: S.jamesProp, position: 'Relief Agent' }), 'share');
    const atJames = await james.get('/api/staff'); assert.ok(atJames.data.some((s) => s.id === S.riley), 'shows on the other hotel\'s board');
    ok(await riley.post('/api/me/punch', { type: 'in', property_id: S.jamesProp, location: AT_LIBERTY }), 'other hotel punches them in');
    is(await riley.post('/api/me/punch', { type: 'out' }), 403, 'punch-out is at the hotel they punched in at');
    is(await james.put(`/api/staff/${S.riley}`, { name: 'Hacked', shift_start: '09:00', shift_end: '17:00', work_days: '1' }), 403, 'other hotel cannot edit the record');
    ok(await riley.post('/api/me/punch', { type: 'out', location: AT_LIBERTY }), 'other hotel punches them out');
    const asg = (await richard.get('/api/staff')).data.find((s) => s.id === S.riley).assignments[0];
    ok(await richard.del(`/api/owner/assignments/${asg.id}`), 'stop sharing');
    is(await priya.post('/api/owner/assignments', { staff_id: S.riley, property_id: S.marcusProp }), 403, "another owner can't share it");
  });
  it('produces reports and the dashboard', async () => {
    const r = await olivia.get(`/api/reports?from=${localNow(S.tz).date}&to=${localNow(S.tz).date}`); ok(r, 'report');
    is(await olivia.get('/api/reports?from=2026-12-10&to=2026-01-01'), 400, 'from after to refused');
    is(await olivia.get('/api/reports?from=2020-01-01&to=2026-12-10'), 400, 'more than a year refused');
    const d = await olivia.get('/api/dashboard'); ok(d, 'dashboard'); assert.ok('kpis' in d.data);
    const o = await richard.get('/api/overview'); ok(o, 'owner overview');
    ok(await richard.get(`/api/owner/manager-attendance?from=${localNow(S.tz).date}&to=${localNow(S.tz).date}`), 'manager attendance');
  });
  it('writes everything to the audit log', async () => {
    const mine = await olivia.get('/api/audit'); ok(mine, 'manager audit');
    for (const action of ['event.corrected', 'leave.recorded', 'department.created', 'staff.created']) assert.ok(mine.data.some((a) => a.action === action), action);
    // an owner's log shows what their managers did; the owner's own actions go to the super admin's log
    const owner = await richard.get('/api/audit'); assert.ok(owner.data.some((a) => a.action === 'correction.requested'), "owner sees the manager's request");
    assert.ok(!owner.data.some((a) => a.action === 'punch.in' && a.username === MGR_MARCUS[0]), "owner doesn't see another owner's managers");
    const platform = await admin.get('/api/audit'); assert.ok(platform.data.some((a) => a.action === 'correction.approved'), "super admin sees the owner's decision");
    assert.ok(!platform.data.some((a) => a.action === 'punch.in'), 'super admin never sees attendance');
  });
});

// ------------------------------------------------------------------------------------------------
describe('8. 2-step verification and password safety', () => {
  it('turns on 2-step, signs in with a recovery code, then turns it off', async () => {
    const c = new Client(srv.base); await c.login(...MGR_MARCUS);
    const setup = await c.post('/api/me/2fa/setup'); ok(setup, 'setup');
    assert.match(setup.data.uri, /^otpauth:\/\/totp\//);
    is(await c.post('/api/me/2fa/enable', { code: '000000' }), 400, 'wrong code');
    const step = currentStep();
    const en = await c.post('/api/me/2fa/enable', { code: totpAt(setup.data.secret, step) }); ok(en, 'enable');
    assert.equal(en.data.recovery_codes.length, 10);
    ok(await c.post('/api/auth/logout'), 'logout');
    const first = await c.post('/api/auth/login', { username: MGR_MARCUS[0], password: MGR_MARCUS[1] });
    ok(first, 'password step'); assert.equal(first.data.two_factor, true);
    is(await c.post('/api/auth/2fa', { ticket: first.data.ticket, code: totpAt(setup.data.secret, step) }), 401, 'a used code cannot be replayed');
    ok(await c.post('/api/auth/2fa', { ticket: first.data.ticket, code: en.data.recovery_codes[0] }), 'recovery code works');
    const again = await c.post('/api/auth/login', { username: MGR_MARCUS[0], password: MGR_MARCUS[1] });
    is(await c.post('/api/auth/2fa', { ticket: again.data.ticket, code: en.data.recovery_codes[0] }), 401, 'a recovery code works only once');
    ok(await c.post('/api/me/2fa/disable', { password: MGR_MARCUS[1], code: totpAt(setup.data.secret, step + 1) }), 'disable');
  });
  it('limits wrong current-password guesses when changing a password', async () => {
    const c = new Client(srv.base); await c.login(...MGR_JAMES);
    for (let i = 0; i < 5; i++) is(await c.post('/api/me/password', { current: `nope-${i}-x1`, next: 'Whatever123' }), 400, `wrong current ${i + 1}`);
    const r = await c.post('/api/me/password', { current: MGR_JAMES[1], next: 'Whatever123' });
    is(r, 429, 'locked after 5 wrong guesses'); assert.match(r.data.error, /Too many failed attempts/);
  });
  it('turns away a deactivated hotel\'s manager', async () => {
    const hotel = S.richardProps.find((id) => id !== S.oliviaProp && id !== S.jamesProp);
    ok(await richard.post(`/api/properties/${hotel}/active`, { active: false }), 'deactivate');
    const r = await new Client(srv.base).post('/api/auth/login', { username: 'hannah_manager_goldengatesuites@shiftdesk', password: 'Manager@123' });
    is(r, 403, 'blocked'); assert.match(r.data.error, /deactivated/);
    ok(await richard.post(`/api/properties/${hotel}/active`, { active: true }), 'reactivate');
  });
  it('logged no server errors during the whole run', async () => {
    const h = await admin.get('/api/admin/health');
    assert.deepEqual(h.data.errors, [], `server errors: ${JSON.stringify(h.data.errors)}`);
  });
});
