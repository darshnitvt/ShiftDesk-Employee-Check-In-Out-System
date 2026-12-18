// Monthly payroll end to end: rules, rates, pay items, calculation from real attendance, review (confirm / dispute),
// new versions, approval with the password, payment, the PDF salary slip, locks after approval, and who may do what.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { startServer, startDatabase, runScript, Client } from './helpers.js';
import { calculatePay, payoutDate, usHolidays, parsePeriod, periodFor, periodLabel, frequencyProblem, stateFrom, itemIn } from '../src/payroll.js';
import { CRON_SECRET } from './helpers.js';

const ok = (r, what) => assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 400)}`);
const is = (r, status, what) => assert.equal(r.status, status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 400)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LAST = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
const weekday = (ymd) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const TEMP = 'Temp12345'; const PW = 'Employee2026x';
const PNG = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString('base64')}`;
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n% test file\n%%EOF\n').toString('base64')}`;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

let database; let srv; let mgr; let other; let owner; let owner2; let admin; let emp; const S = {};
const sql = async (q, args = []) => { const c = new pg.Client(database.url); await c.connect(); try { return (await c.query(q, args)).rows; } finally { await c.end(); } };

before(async () => {
  database = await startDatabase({ maxConnections: 2 });
  await runScript('migrate.js', [], { DATABASE_URL: database.url });
  srv = await startServer({ database, env: { DEMO_PAYOUT_DELAY_MS: '200' } });
  const c = () => new Client(srv.base);
  mgr = c(); other = c(); owner = c(); owner2 = c(); admin = c(); emp = c();
  await mgr.login('olivia_manager_seasidegrandhotel@shiftdesk', 'Manager@123');
  await other.login('james_manager_libertysquarehotel@shiftdesk', 'Manager@123');
  await owner.login('richard_owner@shiftdesk', 'Owner@123');
  await owner2.login('priya_owner@shiftdesk', 'Owner@123');
  await admin.login('alex_admin@shiftdesk', 'Admin@123');
  const me = (await mgr.get('/api/me')).data.user; S.pid = me.property_id; S.olivia = me.staff_id;
  const r = await mgr.post('/api/staff', { name: 'Tess Walker', position: 'Concierge', phone: '(305) 555-0111', shift_start: '09:00', shift_end: '18:00', work_days: '0,1,2,3,4,5,6' });
  ok(r, 'add staff'); S.tess = r.data.id;
  const a = await mgr.post(`/api/staff/${S.tess}/account`, { password: TEMP }); ok(a, 'sign-in');
  await emp.login(a.data.username, TEMP); ok(await emp.post('/api/me/password', { current: TEMP, next: PW }), 'own password');
  ok(await emp.put('/api/me/bank-account', { holder_name: 'Tess Walker', account_number: '123456781234', bank_code: '021000021', password: PW }), 'bank account');
  // six 9-hour days (30-minute lunch, 10-minute coffee) from the 8th of last month, and one check-in without a check-out on the 20th
  for (let i = 0; i < 6; i++) {
    const d = `${LAST}-${String(8 + i).padStart(2, '0')}`; const t = (h, m = 0) => new Date(Date.parse(`${d}T14:00:00Z`) + (h * 60 + m) * 60000).toISOString();
    for (const [type, at, reason] of [['in', t(0)], ['break_start', t(4), 'Lunch'], ['break_end', t(4, 30)], ['break_start', t(6), 'Tea/Coffee'], ['break_end', t(6, 10)], ['out', t(9)]]) {
      await sql('INSERT INTO events (staff_id, property_id, type, reason_type, at, local_date) VALUES ($1,$2,$3,$4,$5,$6)', [S.tess, S.pid, type, reason ?? null, at, d]);
    }
  }
  await sql('INSERT INTO events (staff_id, property_id, type, at, local_date) VALUES ($1,$2,$3,$4,$5)', [S.tess, S.pid, 'in', `${LAST}-20T14:00:00Z`, `${LAST}-20`]);
  await sql('INSERT INTO events (staff_id, property_id, type, at, local_date) VALUES ($1,$2,$3,$4,$5)', [S.tess, S.pid, 'in', `${LAST}-21T14:00:00Z`, `${LAST}-21`]);
  await sql('INSERT INTO events (staff_id, property_id, type, at, local_date) VALUES ($1,$2,$3,$4,$5)', [S.tess, S.pid, 'out', `${LAST}-21T18:00:00Z`, `${LAST}-21`]);
});
after(async () => { await srv?.stop(); await database?.stop(); });

describe('payroll rules', () => {
  it('are set by the manager (employees) and the owner (also the managers\' pay day); the super admin only looks', async () => {
    const g = (await mgr.get('/api/payroll/settings')).data;
    assert.equal(g.rules.overtime_weekly_hours, 40); assert.deepEqual(g.rules.paid_breaks, ['Tea/Coffee', 'Medical']);
    // the workweek starts on the 8th, so the six days fall in one week
    ok(await mgr.put('/api/payroll/settings', { week_starts: weekday(`${LAST}-08`), paid_leave_types: ['Annual'] }), 'manager');
    is(await mgr.put('/api/payroll/settings', { manager_payday: 10 }), 400, "managers' pay day");
    is(await mgr.put('/api/payroll/settings', { paid_breaks: ['Nap'] }), 400, 'unknown break type');
    ok(await owner.put('/api/payroll/settings', { property_id: S.pid, manager_payday: 10 }), 'owner');
    is(await owner2.put('/api/payroll/settings', { property_id: S.pid, employee_payday: 1 }), 403, 'another owner');
    ok(await admin.get(`/api/payroll/settings?property_id=${S.pid}`), 'super admin reads');
    is(await admin.put('/api/payroll/settings', { property_id: S.pid, employee_payday: 1 }), 403, 'super admin writes');
    is(await emp.get('/api/payroll/settings'), 403, 'employee');
  });
});

describe('rates and pay items', () => {
  it('employee rates come from the manager, managers\' rates from the owner, and the person is told', async () => {
    is(await mgr.post(`/api/payroll/people/${S.tess}/rates`, { hourly: 18, overtime: 12, effective_from: `${LAST}-01` }), 400, 'overtime below regular');
    is(await mgr.post(`/api/payroll/people/${S.tess}/rates`, { hourly: 18.001, overtime: 27, effective_from: `${LAST}-01` }), 400, 'part of a cent');
    ok(await mgr.post(`/api/payroll/people/${S.tess}/rates`, { hourly: 18, overtime: 27, effective_from: `${LAST}-01`, note: 'Starting rate' }), 'set');
    is(await other.post(`/api/payroll/people/${S.tess}/rates`, { hourly: 30, overtime: 45, effective_from: `${LAST}-01` }), 403, 'another hotel');
    is(await mgr.post(`/api/payroll/people/${S.olivia}/rates`, { hourly: 30, overtime: 45, effective_from: `${LAST}-01` }), 403, 'manager sets own rate');
    ok(await owner.post(`/api/payroll/people/${S.olivia}/rates`, { hourly: 32, overtime: 48, effective_from: `${LAST}-01` }), 'owner sets the manager rate');
    assert.ok(JSON.stringify((await emp.get('/api/me/notifications')).data).includes('Your pay rate is set'));
    const me = (await emp.get('/api/me/payroll')).data;
    assert.equal(me.current.hourly, 18); assert.equal(me.current.overtime, 27); assert.equal(me.handled_by, 'manager');
    is(await emp.post(`/api/payroll/people/${S.tess}/rates`, { hourly: 99, overtime: 99, effective_from: `${LAST}-01` }), 403, 'own rate');
  });
  it('allowances and deductions are added for chosen months', async () => {
    ok(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'earning', category: 'allowance', label: 'Meal allowance', amount: 50, period_from: LAST, period_to: LAST }), 'allowance');
    ok(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'deduction', category: 'tax', label: 'Tax withholding (estimate)', percent: 10, period_from: LAST }), 'tax');
    is(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'deduction', category: 'tax', label: 'Bad', percent: 150, period_from: LAST }), 400, 'over 100%');
    const p = (await mgr.get(`/api/payroll/people/${S.tess}`)).data;
    assert.equal(p.items.length, 2); assert.equal(p.rates[0].hourly, 18);
  });
});

describe('a month of payroll', () => {
  it('is calculated from attendance: breaks, weekly overtime, items, and warnings', async () => {
    is(await mgr.post('/api/payroll/runs', { period: LAST, grp: 'manager' }), 403, "the managers' run");
    is(await mgr.post('/api/payroll/runs', { period: '2999-01' }), 400, 'future month');
    const r = await mgr.post('/api/payroll/runs', { period: LAST }); ok(r, 'calculate');
    S.run = r.data.id; const t = r.data.slips.find((s) => s.staff_id === S.tess); S.slip = t.id;
    assert.equal(r.data.status, 'draft');
    assert.equal(t.totals.payable_minutes, 6 * 510 + 240); // lunch unpaid, coffee paid; the 21st: 4 hours
    assert.equal(t.totals.overtime_minutes, 660);            // 51 hours in the first week: 11 over 40
    assert.equal(t.gross, 720 + 297 + 72 + 50);              // 40 h x $18 + 11 h x $27 + 4 h x $18 + allowance
    assert.equal(t.deductions, 113.9); assert.equal(t.net, 1025.1);
    assert.ok(t.warnings.some((w) => w.code === 'missing_out' && w.date === `${LAST}-20`));
    is(await emp.get(`/api/payslips/${S.slip}`), 404, 'a draft is not shown to the employee');
    assert.equal((await emp.get('/api/me/payroll')).data.statements.length, 0);
    is(await other.get(`/api/payroll/runs/${S.run}`), 404, 'another hotel');
    is(await mgr.post(`/api/payroll/runs/${S.run}/approve`, { password: 'Manager@123' }), 409, 'approve before review');
  });
  it('is sent for review; a dispute blocks approval until it is answered', async () => {
    ok(await mgr.post(`/api/payroll/runs/${S.run}/publish`), 'publish');
    const mine = (await emp.get('/api/me/payroll')).data.statements;
    assert.equal(mine.length, 1); assert.equal(mine[0].can_respond, true);
    is(await emp.post(`/api/me/payslips/${S.slip}/dispute`, { message: 'no' }), 400, 'too short');
    is(await emp.post(`/api/me/payslips/${S.slip}/dispute`, { message: 'Wrong hours on the 20th', file: { name: 'x.exe', data: 'data:application/octet-stream;base64,TVqQAAMAAAAEAAAA' } }), 400, 'not a PDF or image');
    ok(await emp.post(`/api/me/payslips/${S.slip}/dispute`, { message: 'I worked on the 20th until 6 PM but forgot to check out.', file: { name: 'schedule.png', data: PNG } }), 'dispute with a file');
    is(await emp.post(`/api/me/payslips/${S.slip}/confirm`), 409, 'confirm with an open dispute');
    const bell = (await mgr.get('/api/notifications')).data;
    assert.ok(bell.some((n) => n.type === 'payroll_dispute'), 'the manager is told');
    assert.ok(bell.some((n) => n.title === `Tess Walker disputes their ${periodLabel(LAST)} pay` && /1 file attached/.test(n.message)), 'and gets a message');
    assert.ok((await emp.get('/api/me/notifications')).data.messages.some((m) => m.title === 'Your dispute was sent'), 'the employee hears it was sent');
    // files: more can be added while it is open, up to 3; the payer and owner can open them, other hotels cannot
    let x = (await emp.get(`/api/payslips/${S.slip}`)).data.disputes[0];
    assert.equal(x.files.length, 1); assert.equal(x.files[0].name, 'schedule.png'); assert.equal(x.can_add_file, true);
    ok(await emp.post(`/api/me/disputes/${x.id}/files`, { file: { name: 'timesheet.pdf', data: PDF } }), 'second file');
    ok(await emp.post(`/api/me/disputes/${x.id}/files`, { file: { name: 'more.png', data: PNG } }), 'third file');
    is(await emp.post(`/api/me/disputes/${x.id}/files`, { file: { name: 'fourth.png', data: PNG } }), 400, 'a fourth file');
    is(await mgr.post(`/api/me/disputes/${x.id}/files`, { file: { name: 'm.png', data: PNG } }), 404, "someone else's dispute");
    x = (await mgr.get(`/api/payroll/runs/${S.run}`)).data.disputes[0];
    assert.equal(x.files.length, 3);
    const f = await mgr.get(`/api/payroll/dispute-files/${x.files[1].id}`);
    assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'application/pdf');
    ok(await emp.get(`/api/payroll/dispute-files/${x.files[0].id}`), 'the employee');
    ok(await owner.get(`/api/payroll/dispute-files/${x.files[0].id}`), 'the owner');
    ok(await admin.get(`/api/payroll/dispute-files/${x.files[0].id}`), 'the super admin');
    is(await other.get(`/api/payroll/dispute-files/${x.files[0].id}`), 404, 'another hotel');
    is(await owner2.get(`/api/payroll/dispute-files/${x.files[0].id}`), 404, 'another owner');
    is(await mgr.post(`/api/payroll/runs/${S.run}/approve`, { password: 'Manager@123' }), 409, 'approve with an open dispute');
    const d = (await mgr.get(`/api/payroll/runs/${S.run}`)).data.disputes[0];
    ok(await mgr.post(`/api/payroll/disputes/${d.id}/answer`, { status: 'resolved', answer: 'Added a one-time bonus for the 20th.' }), 'answer');
  });
  it('can be recalculated after review: a new version, the old one kept', async () => {
    ok(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'earning', category: 'bonus', label: 'Hours on the 20th', amount: 162, period_from: LAST, period_to: LAST }), 'bonus');
    const r = await mgr.post(`/api/payroll/runs/${S.run}/calculate`); ok(r, 'recalculate');
    const t = r.data.slips.find((s) => s.staff_id === S.tess);
    assert.equal(r.data.version, 2); assert.equal(t.version, 2); assert.equal(t.gross, 1301); assert.equal(t.status, 'pending');
    is(await emp.post(`/api/me/payslips/${S.slip}/confirm`), 409, 'the old version');
    S.slip = t.id;
    const v = (await emp.get(`/api/payslips/${S.slip}`)).data;
    assert.equal(v.versions.length, 2); assert.equal(v.can_respond, true);
    ok(await emp.post(`/api/me/payslips/${S.slip}/confirm`), 'confirm');
  });
  it('is approved with the password, then locked, and paid', async () => {
    is(await admin.post(`/api/payroll/runs/${S.run}/approve`, { password: 'Admin@123' }), 403, 'super admin');
    is(await mgr.post(`/api/payroll/runs/${S.run}/approve`, { password: 'wrong-pass1' }), 400, 'wrong password');
    const r = await mgr.post(`/api/payroll/runs/${S.run}/approve`, { password: 'Manager@123' }); ok(r, 'approve');
    assert.equal(r.data.status, 'approved'); assert.equal(r.data.approved_by, 'Olivia Bennett');
    const { rules } = (await mgr.get('/api/payroll/settings')).data;
    assert.equal(r.data.payout_date, payoutDate(LAST, rules.employee_payday));
    // locked
    is(await mgr.post(`/api/payroll/runs/${S.run}/calculate`), 409, 'recalculate');
    is(await mgr.post(`/api/payroll/people/${S.tess}/rates`, { hourly: 25, overtime: 37.5, effective_from: `${LAST}-15` }), 409, 'rate in an approved month');
    is(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'earning', category: 'bonus', label: 'Late bonus', amount: 10, period_from: LAST }), 409, 'item in an approved month');
    // paid (today is after the pay day, or paid now)
    ok(await mgr.post(`/api/payroll/runs/${S.run}/pay`, { password: 'Manager@123' }), 'pay');
    await sleep(300); await mgr.post('/api/payouts/refresh');
    const done = (await mgr.get(`/api/payroll/runs/${S.run}`)).data;
    const t = done.slips.find((s) => s.staff_id === S.tess);
    assert.equal(t.payout_status, 'processed'); assert.ok(done.paid_at, 'run marked paid');
    const paid = (await mgr.get('/api/payouts')).data.payouts.find((p) => p.staff_id === S.tess && p.period === LAST);
    assert.equal(paid.amount, 1301 - 130.1);
    is(await mgr.post('/api/payouts', { staff_id: S.tess, period: LAST, amount: 5 }), 409, 'a second salary for the month');
    const msgs = (await emp.get('/api/me/notifications')).data.messages.map((m) => m.title);
    for (const t of [`Your ${periodLabel(LAST)} pay is approved`, 'Your pay is on its way', 'Your pay has been sent', `Your salary slip for ${periodLabel(LAST)} is ready`]) assert.ok(msgs.includes(t), t);
  });
  it('gives the employee a PDF salary slip; others cannot get it', async () => {
    const r = await emp.get(`/api/payslips/${S.slip}/pdf`);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/pdf'); assert.match(r.data, /^%PDF-1\.4/);
    assert.match(r.data, /Tess Walker/); assert.match(r.data, /Approved electronically by Olivia Bennett/); assert.match(r.data, /1,170\.90/);
    is(await other.get(`/api/payslips/${S.slip}/pdf`), 404, 'another hotel');
    is(await owner2.get(`/api/payslips/${S.slip}`), 404, 'another owner');
    ok(await owner.get(`/api/payslips/${S.slip}`), 'the owner');
    ok(await admin.get(`/api/payslips/${S.slip}/pdf`), 'the super admin');
  });
  it('shows in the super admin overview', async () => {
    const o = (await admin.get(`/api/payroll/overview?period=${LAST}`)).data;
    const h = o.hotels.find((x) => x.id === S.pid);
    assert.equal(h.employee.length, 1); assert.equal(h.employee[0].status, 'approved'); assert.equal(h.employee[0].net, 1170.9);
    assert.ok(o.rate_changes.some((x) => x.name === 'Tess Walker'));
    is(await mgr.get('/api/payroll/overview'), 403, 'manager');
  });
  it("runs the managers' payroll for the owner only", async () => {
    const r = await owner.post('/api/payroll/runs', { property_id: S.pid, period: LAST, grp: 'manager' }); ok(r, 'owner');
    assert.equal(r.data.grp, 'manager');
    is(await mgr.get(`/api/payroll/runs/${r.data.id}`), 403, 'the manager');
  });
});

describe('the calculation engine', () => {
  it('pays each day at its own rate and counts overtime per workweek', () => {
    const ev = []; const add = (type, at, date, reason) => ev.push({ staff_id: 1, type, at, local_date: date, reason_type: reason });
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']) { add('in', `${d}T14:00:00Z`, d); add('out', `${d}T23:00:00Z`, d); }
    const r = calculatePay({ period: '2026-12', staff: { work_days: '1,2,3,4,5' }, events: ev, policy: { week_starts: 1 },
      rates: [{ effective_from: '2026-01-01', hourly_cents: 2000, overtime_cents: 3000 }, { effective_from: '2026-12-10', hourly_cents: 2200, overtime_cents: 3300 }], now: Date.parse('2027-01-01') });
    assert.equal(r.totals.overtime_minutes, 300); // 45 h in the week
    // Mon-Wed at $20, Thu at $22, Fri: 4 h at $22 and 5 h overtime at $33
    assert.equal(r.gross_cents, 3 * 9 * 2000 + 9 * 2200 + 4 * 2200 + 5 * 3300);
  });
  it('knows US federal holidays and moves pay days off weekends', () => {
    assert.ok(usHolidays(2026).has('2026-07-03'));  // July 4th on a Saturday
    assert.equal(payoutDate('2026-08', 5), '2026-09-04'); // Sat 5 Sep -> Fri 4 Sep
    assert.equal(payoutDate('2026-11', 0), '2026-12-31');
  });
});

describe('pay schedules by state', () => {
  it('picks a pay schedule the state allows and warns about one it does not', async () => {
    const g = (await other.get('/api/payroll/settings')).data; // Liberty Square Hotel, New York
    assert.equal(g.rules.state, 'NY'); assert.equal(g.rules.employee_frequency, 'weekly'); assert.equal(g.rules.manager_frequency, 'semimonthly');
    assert.equal(g.schedule.employee.problem, null);
    assert.equal((await mgr.get('/api/payroll/settings')).data.rules.state, 'FL'); // Miami: no state rule, monthly stays
    const r = await other.put('/api/payroll/settings', { employee_frequency: 'monthly' }); ok(r, 'saved anyway');
    assert.equal(r.data.problems.length, 1); assert.equal(r.data.problems[0].problem.required, 'weekly');
    is(await other.put('/api/payroll/settings', { employee_frequency: 'daily' }), 400, 'unknown schedule');
    is(await other.put('/api/payroll/settings', { manager_frequency: 'monthly' }), 400, "the managers' schedule is the owner's");
    is(await other.put('/api/payroll/settings', { state: 'XX' }), 400, 'unknown state');
    ok(await other.put('/api/payroll/settings', { employee_frequency: 'weekly' }), 'back to weekly');
  });
  it('runs weekly payroll, calculates it by itself when the week ends, and never pays a day twice', async () => {
    const me = (await other.get('/api/me')).data.user;
    const people = (await other.get(`/api/payroll/payees?property_id=${me.property_id}`)).data.filter((p) => p.payee_role === 'employee' && p.active);
    const p = people[0];
    const per = (await other.get('/api/payroll/periods')).data;
    assert.equal(per.schedule.frequency, 'weekly');
    const last = per.periods.find((x) => x.ended);
    assert.match(last.period, /^\d{4}-\d{2}-\d{2}w$/); assert.equal(parsePeriod(last.period).last, addDays(last.first, 6));
    ok(await other.post(`/api/payroll/people/${p.id}/rates`, { hourly: 20, overtime: 30, effective_from: addDays(last.first, -30) }), 'rate');
    is(await other.post('/api/payroll/runs', { period: LAST }), 400, 'a month is not one of this hotel\'s pay periods');
    // the scheduled job calculates the week that just ended, and tells the manager
    const job = await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` });
    ok(job, 'job'); assert.ok(job.data.payroll.generated >= 1);
    const run = (await other.get(`/api/payroll/runs?period=${last.period}`)).data.find((x) => x.grp === 'employee');
    assert.ok(run, 'calculated'); assert.equal(run.status, 'draft'); assert.equal(run.period_label, periodLabel(last.period));
    assert.ok((await other.get('/api/notifications')).data.some((n) => n.title === `Employees' payroll for ${periodLabel(last.period)} is calculated`), 'the manager is told');
    // a second run does not make another one
    assert.equal((await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` })).data.payroll.generated, 0);
    // switching to twice a month: a half-month that overlaps the weekly payroll is refused
    ok(await other.put('/api/payroll/settings', { employee_frequency: 'semimonthly' }), 'twice a month');
    const half = periodFor(last.first, 'semimonthly');
    const clash = await other.post('/api/payroll/runs', { period: half });
    is(clash, 409, 'overlap'); assert.match(clash.data.error, /overlaps/);
    ok(await other.put('/api/payroll/settings', { employee_frequency: 'weekly' }), 'back to weekly');
  });
  it('reminds people who have not answered their statement for two days, once', async () => {
    const me = (await other.get('/api/me')).data.user;
    const run = (await other.get('/api/payroll/runs')).data.find((x) => x.grp === 'employee' && x.status === 'draft');
    ok(await other.post(`/api/payroll/runs/${run.id}/publish`), 'publish');
    const old = new Date(Date.now() - 3 * 86400000).toISOString();
    await sql('UPDATE payroll_runs SET published_at=$1 WHERE id=$2', [old, run.id]);
    await sql('UPDATE payslips SET created_at=$1 WHERE run_id=$2', [old, run.id]);
    const a = await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` });
    assert.ok(a.data.payroll.reminded >= 1);
    const b = await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` });
    assert.equal(b.data.payroll.reminded, 0);
    // marked, so nobody is reminded twice (people without a sign-in have nowhere to read it, so no message is stored for them)
    const rows = await sql('SELECT reminded_at FROM payslips WHERE run_id=$1 AND current=1', [run.id]);
    assert.ok(rows.length && rows.every((s) => s.reminded_at)); assert.ok(me.property_id);
  });
});

describe('pay periods', () => {
  it('know their days, names and pay dates', () => {
    assert.deepEqual(parsePeriod('2026-02-H2'), { frequency: 'semimonthly', first: '2026-02-16', last: '2026-02-28' });
    assert.deepEqual(parsePeriod('2026-12-27b'), { frequency: 'biweekly', first: '2026-12-27', last: '2027-01-09' });
    assert.equal(parsePeriod('2026-13'), null); assert.equal(parsePeriod('2026-02-30w'), null);
    assert.equal(periodLabel('2026-11-H1'), 'Nov 1 – 15, 2026'); assert.equal(periodLabel('2026-12-27b'), 'Dec 27, 2026 – Jan 9, 2027');
    assert.equal(periodFor('2026-11-20', 'weekly', { week_starts: 1 }), '2026-11-16w');
    assert.equal(periodFor('2026-11-20', 'biweekly', { week_starts: 0, biweekly_anchor: '2023-01-01' }), '2026-11-15b');
    // twice a month: 6 days after the period ends, moved off the weekend (Sat Nov 21 -> Fri Nov 20)
    assert.equal(payoutDate('2026-11-H1', { payday: 5, lag: 6 }), '2026-11-20');
  });
  it('apply items per pay period, and follow the state table', () => {
    assert.equal(itemIn({ period_from: '2026-11-H2', period_to: '2026-11-H2' }, '2026-11-H2'), true);
    assert.equal(itemIn({ period_from: '2026-11-H2', period_to: '2026-11-H2' }, '2026-12-H1'), false);
    assert.equal(itemIn({ period_from: '2026-11', period_to: null }, '2026-12-06w'), true);
    assert.equal(stateFrom('Miami, FL'), 'FL'); assert.equal(stateFrom('', '1 Main St, Austin, TX 78701'), 'TX'); assert.equal(stateFrom('Paris'), '');
    assert.equal(frequencyProblem('CA', 'employee', 'monthly').required, 'semimonthly');
    assert.equal(frequencyProblem('CA', 'manager', 'monthly'), null);
    assert.equal(frequencyProblem('MA', 'employee', 'semimonthly').required, 'biweekly');
    assert.equal(frequencyProblem('FL', 'employee', 'monthly'), null);
  });
  it('a twice-a-month period is calculated on its own days, with the week before counted for overtime', () => {
    const ev = []; const add = (type, at, date) => ev.push({ staff_id: 1, type, at, local_date: date });
    // the workweek starts on Thursday: Thu Nov 12 - Sun Nov 15 (40 h) are in the first half, Mon Nov 16 in the second, same week
    for (const d of ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16']) { add('in', `${d}T13:00:00Z`, d); add('out', `${d}T23:00:00Z`, d); }
    const rates = [{ effective_from: '2026-01-01', hourly_cents: 2000, overtime_cents: 3000 }];
    const h1 = calculatePay({ period: '2026-11-H1', staff: { work_days: '1,2,3,4,5' }, events: ev, rates, policy: { week_starts: 1 }, now: Date.parse('2027-01-01') });
    assert.equal(h1.totals.regular_minutes, 40 * 60); assert.equal(h1.totals.overtime_minutes, 0);
    const h2 = calculatePay({ period: '2026-11-H2', staff: { work_days: '1,2,3,4,5' }, events: ev, rates, policy: { week_starts: 4 }, now: Date.parse('2027-01-01') });
    assert.equal(h2.days.length, 1); assert.equal(h2.totals.overtime_minutes, 600); assert.equal(h2.gross_cents, 10 * 3000); // the 40 h before count
  });
});
