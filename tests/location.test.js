// Check-in and check-out only at the hotel and only during the allotted shift; who sets and announces whose shift.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, localNow, AT_SEASIDE, AT_LIBERTY } from './helpers.js';
import { distanceMeters, readPosition, distanceText } from '../src/geo.js';

const TEMP = 'Temp12345'; const PW = 'Employee2026x'; const TZ = 'America/New_York'; const ALL = '0,1,2,3,4,5,6';
let srv; let ida; let mgr; let owner; let otherOwner; let emp; const S = {};
const ok = (r, what) => assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const is = (r, status, what) => assert.equal(r.status, status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const at = (minutesFromNow) => localNow(TZ, -minutesFromNow).time;
/** A shift from a minutes from now to b minutes from now, every day. */
const shift = (a, b, days = ALL) => ({ shift_start: at(a), shift_end: at(b), work_days: days });
const me = (type, location) => emp.post('/api/me/punch', { type, location });
/** Adds an employee with a sign-in and returns their browser. */
const person = async (name, v) => {
  const r = await mgr.post('/api/staff', { name, position: 'Porter', ...v }); ok(r, 'add'); const a = await mgr.post(`/api/staff/${r.data.id}/account`, { password: TEMP }); ok(a, 'sign-in');
  const c = new Client(srv.base); await c.login(a.data.username, TEMP); ok(await c.post('/api/me/password', { current: TEMP, next: PW }), 'password'); return Object.assign(c, { staffId: r.data.id });
};
const north = (m) => ({ ...AT_SEASIDE, lat: AT_SEASIDE.lat + m / 111195 });

before(async () => {
  srv = await startServer();
  const c = () => new Client(srv.base); mgr = c(); owner = c(); otherOwner = c(); emp = c();
  const m = await mgr.login('olivia_manager_seasidegrandhotel@shiftdesk', 'Manager@123'); S.hotel = m.property_id;
  await owner.login('richard_owner@shiftdesk', 'Owner@123'); await otherOwner.login('priya_owner@shiftdesk', 'Owner@123');
  const r = await mgr.post('/api/staff', { name: 'Gus Porter', position: 'Porter', ...shift(-60, 420) }); ok(r, 'add'); S.id = r.data.id;
  const a = await mgr.post(`/api/staff/${S.id}/account`, { password: TEMP }); ok(a, 'sign-in'); S.username = a.data.username;
  await emp.login(S.username, TEMP); ok(await emp.post('/api/me/password', { current: TEMP, next: PW }), 'password');
  S.manager = (await mgr.get('/api/staff')).data.find((s) => s.is_manager ?? s.user_id === m.id).id;
});
after(async () => { await srv?.stop(); });

describe('distances', () => {
  it('measures metres and refuses nonsense positions', () => {
    assert.equal(distanceMeters(10, 20, 10, 20), 0);
    assert.ok(Math.abs(distanceMeters(51.5074, -0.1278, 48.8566, 2.3522) - 343_556) < 1000, 'London to Paris');
    assert.ok(Math.abs(distanceMeters(0, 179.999, 0, -179.999) - 222) < 2, 'across the date line');
    for (const p of [null, {}, { lat: 91, lng: 0, accuracy: 1 }, { lat: '10', lng: 0, accuracy: 1 }, { lat: 1, lng: 1 }, { lat: 1, lng: 1, accuracy: -1 }]) assert.equal(readPosition(p), null);
    assert.equal(distanceText(350), '350 m'); assert.equal(distanceText(5240), '5.2 km');
  });
});

describe('check-in at the hotel only', () => {
  it('is refused without a position, with a vague one, and from anywhere else', async () => {
    is(await me('in'), 400, 'no position'); is(await me('in', { lat: 'x' }), 400, 'nonsense');
    is(await me('in', { ...AT_SEASIDE, accuracy: 3000 }), 400, 'vague');
    const r = await me('in', AT_LIBERTY); is(r, 403, 'New York'); assert.match(r.data.error, /km from Seaside Grand Hotel.*within 200 m/);
    is(await me('in', north(230)), 403, 'just outside');
    const rows = (await mgr.get('/api/audit')).data;
    assert.ok(rows.some((a) => a.action === 'self.refused' && /Gus Porter/.test(a.details)), 'the attempt is in the audit log');
    assert.doesNotMatch(JSON.stringify(rows), /40\.754/, 'the position itself is not stored');
    assert.equal((await emp.get('/api/me/today')).data.staff.status, 'off');
  });
  it('works inside the radius, for check-out too; breaks need no position', async () => {
    const r = await me('in', north(150)); ok(r, 'in'); assert.ok(Math.abs(r.data.distance_m - 150) <= 2);
    ok(await emp.post('/api/me/punch', { type: 'break_start', reason_type: 'Lunch' }), 'break');
    ok(await me('break_end'), 'end break');
    is(await me('out', AT_LIBERTY), 403, 'check-out elsewhere'); is(await me('out'), 400, 'check-out without a position');
    ok(await me('out', AT_SEASIDE), 'out');
    const ev = (await mgr.get(`/api/events?staff_id=${S.id}`)).data.find((e) => e.type === 'in'); assert.ok(ev.distance_m >= 148);
  });
  it('applies to the manager recording at the time clock and to their own shift', async () => {
    is(await mgr.put(`/api/staff/${S.manager}/schedule`, shift(-30, 400)), 403, 'a manager cannot set their own shift');
    const row = (await mgr.get(`/api/staff/${S.manager}`)).data; const s = row.staff ?? row;
    is(await mgr.put(`/api/staff/${S.manager}`, { name: s.name, position: s.position, ...shift(-30, 400) }), 403, 'nor in the profile');
    is(await otherOwner.put(`/api/owner/managers/${S.manager}/schedule`, shift(-30, 400)), 403, 'another owner');
    is(await owner.put(`/api/owner/managers/${S.id}/schedule`, shift(-30, 400)), 404, 'not a manager');
    ok(await owner.put(`/api/owner/managers/${S.manager}/schedule`, shift(-30, 400)), 'owner sets it');
    const n = (await mgr.get('/api/notifications')).data; const items = n.items ?? n;
    const note = items.find((x) => x.type === 'shift_changed'); assert.ok(note, 'the manager is told'); assert.match(note.title, /^Richard .* changed your shift/); assert.equal(note.link, '#/mytime');
    is(await mgr.post(`/api/staff/${S.manager}/punch`, { type: 'in', location: AT_LIBERTY }), 403, 'manager elsewhere');
    ok(await mgr.post(`/api/staff/${S.manager}/punch`, { type: 'in', location: AT_SEASIDE }), 'manager at the hotel');
    ok(await mgr.post(`/api/staff/${S.manager}/punch`, { type: 'out', location: AT_SEASIDE }), 'and out');
    is(await owner.get('/api/me/today'), 403, 'owners do not check in');
  });
  it('needs the hotel position, which only the owner sets', async () => {
    const p = (await owner.get('/api/properties')).data.find((x) => x.id === S.hotel);
    const body = { name: p.name, type: p.type, address: p.address, city: p.city, phone: p.phone, timezone: p.timezone };
    const put = (v) => owner.put(`/api/properties/${S.hotel}`, { ...body, ...v });
    is(await put({ latitude: 95, longitude: 0 }), 400, 'latitude'); is(await put({ latitude: 10, longitude: '' }), 400, 'half'); is(await put({ geo_radius: 5 }), 400, 'radius');
    is(await mgr.put(`/api/properties/${S.hotel}`, { ...body, latitude: 1, longitude: 1 }), 403, 'manager');
    ok(await put({}), 'without a position: unchanged'); assert.equal((await owner.get('/api/properties')).data.find((x) => x.id === S.hotel).latitude, AT_SEASIDE.lat);
    assert.ok(!('latitude' in (await emp.get('/api/properties')).data[0]), 'employees do not see it');
    const fresh = await person('Nia Dunn', shift(-5, 300));
    const tryIn = () => fresh.post('/api/me/punch', { type: 'in', location: AT_SEASIDE });
    ok(await put({ latitude: null, longitude: null }), 'clear'); const none = await tryIn(); is(none, 409, 'no position set'); assert.match(none.data.error, /not set yet/);
    const list = (await owner.get('/api/notifications')).data; assert.ok((list.items ?? list).some((x) => x.type === 'no_location'), 'the owner is warned');
    ok(await put({ latitude: AT_LIBERTY.lat, longitude: AT_LIBERTY.lng, geo_radius: 500 }), 'moved'); is(await tryIn(), 403, 'the old place');
    ok(await put({ latitude: AT_SEASIDE.lat, longitude: AT_SEASIDE.lng, geo_radius: 200 }), 'back'); ok(await tryIn(), 'works again');
  });
});

describe('check-in during the allotted shift only', () => {
  before(async () => {
    ida = await person('Ida Moss', shift(60, 420)); S.ida = ida.staffId;
  });
  const punch = (type = 'in') => ida.post('/api/me/punch', { type, location: AT_SEASIDE });
  const set = async (v) => ok(await mgr.put(`/api/staff/${S.ida}/schedule`, v), 'set');
  const clock = async () => (await mgr.get('/api/staff')).data.find((s) => s.id === S.ida).clock;
  it('opens 15 minutes before the start, or as the owner chooses', async () => {
    const r = await punch(); is(r, 409, 'an hour early'); assert.match(r.data.error, /^You have no shift right now\. The next one is .*check-in opens at/);
    const c = await clock(); assert.equal(c.open, null); assert.ok(c.next.text && Date.parse(c.next.opens) > Date.now());
    const cur = (await owner.get('/api/owner/settings')).data; const st = { ...cur.rules };
    const save = async (v) => ok(await owner.put('/api/owner/settings', { ...st, ...v }), 'settings');
    is(await owner.put('/api/owner/settings', { ...st, early_checkin_minutes: 500 }), 400, 'too early');
    await save({ early_checkin_minutes: 90 }); assert.ok((await clock()).open);
    await save({ early_checkin_minutes: 15, require_location: false });
    await set(shift(-30, 300)); const x = await ida.post('/api/me/punch', { type: 'in' }); ok(x, 'no position needed when switched off'); assert.equal(x.data.distance_m, null);
    assert.ok(x.data.late_minutes >= 29 && x.data.late_minutes <= 32, `late ${x.data.late_minutes}`);
    await save({ require_location: true }); ok(await punch('out'), 'out');
  });
  it('is closed after the shift, on days off and on approved leave; a late check-out still works', async () => {
    let k = 0; const add = (v) => person(`Temp${'abcdef'[k++]} Porter`, v);
    const go = (c, type = 'in') => c.post('/api/me/punch', { type, location: AT_SEASIDE });
    is(await go(await add(shift(-300, -10))), 409, 'the shift is over');
    const dow = new Date(`${localNow(TZ).date}T12:00:00Z`).getUTCDay(); const away = [2, 3, 4].map((n) => (dow + n) % 7).join(',');
    is(await go(await add(shift(-30, 300, away))), 409, 'day off');
    const onLeave = await add(shift(-30, 300)); const d = localNow(TZ, 24 * 60).date;
    ok(await mgr.post('/api/leave', { staff_id: onLeave.staffId, type: 'Sick', start_date: d, end_date: new Date(Date.parse(d) + 3 * 864e5).toISOString().slice(0, 10) }), 'leave');
    const r = await go(onLeave); is(r, 400, 'on leave'); assert.match(r.data.error, /approved leave/);
    const late = await add(shift(-60, 60)); ok(await go(late), 'in'); ok(await mgr.put(`/api/staff/${late.staffId}/schedule`, shift(-60, -2)), 'shift over'); ok(await go(late, 'out'), 'late check-out');
  });
});

describe('shift messages', () => {
  it('the manager tells the team, the owner tells the manager', async () => {
    is(await emp.post('/api/shifts/notify', {}), 403, 'employee'); is(await owner.post('/api/shifts/notify', {}), 403, 'owner'); is(await mgr.post(`/api/owner/managers/${S.manager}/notify-shift`, {}), 403, 'manager');
    const one = await mgr.post('/api/shifts/notify', { staff_ids: [S.id], note: 'Bring your badge' }); ok(one, 'one person'); assert.deepEqual(one.data, { sent: 1, skipped: [] });
    const n = (await emp.get('/api/notifications')).data; const note = (n.items ?? n).find((x) => x.type === 'shift_notice' && /badge/.test(x.message));
    assert.ok(note); assert.match(note.title, /from Olivia/); assert.match(note.message, /Check-in opens 15 min before/);
    const all = await mgr.post('/api/shifts/notify', {}); ok(all, 'team'); assert.ok(all.data.sent >= 1); assert.ok(all.data.skipped.length > 3, 'people without a sign-in are named');
    is(await mgr.post('/api/shifts/notify', { staff_ids: [S.manager] }), 400, 'not for themselves');
    is(await otherOwner.post(`/api/owner/managers/${S.manager}/notify-shift`, {}), 403, 'another owner');
    ok(await owner.post(`/api/owner/managers/${S.manager}/notify-shift`, { note: 'Busy weekend' }), 'owner');
    const items = async () => { const x = (await mgr.get('/api/notifications')).data; return (x.items ?? x).filter((y) => y.type === 'shift_notice'); };
    assert.equal((await items()).length, 1); ok(await mgr.post('/api/me/notifications/read', {}), 'read'); assert.equal((await items()).length, 0);
  });
});
