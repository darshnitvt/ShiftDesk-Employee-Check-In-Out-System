// Payroll end to end: rules, rates, pay items, taxes, calculation from real attendance, the review request, questions,
// approve / return for correction, new versions, Authorize Payroll with the password, payment, the PDF salary slip, locks after approval, and who may do what.
import crypto from 'node:crypto';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { startServer, startDatabase, runScript, Client, approveAccount } from './helpers.js';
import { calculatePay, payoutDate, usHolidays, parsePeriod, periodFor, periodLabel, frequencyProblem, stateFrom, itemIn, applyTaxes, reviewWindow } from '../src/payroll.js';
import { estimateTaxes } from '../src/payroll-tax.js';
import { CRON_SECRET } from './helpers.js';

const ok = (r, what) => assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 400)}`);
const is = (r, status, what) => assert.equal(r.status, status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 400)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LAST = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
const weekday = (ymd) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const HOOK = 'payroll-hook-secret-0123456789';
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
  srv = await startServer({ database, env: { DEMO_PAYOUT_DELAY_MS: '200', PAYROLL_WEBHOOK_SECRET: HOOK } });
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
  ok(await emp.put('/api/me/bank-account', { holder_name: 'Tess Walker', account_number: '123456781234', bank_code: '021000021', password: PW }), 'bank account'); await approveAccount(owner, S.tess);
  // six 9-hour days (30-minute lunch, 10-minute coffee) from the 8th of last month, and one punch-in without a punch-out on the 20th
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
    ok(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'deduction', category: 'benefit', label: 'Health plan', percent: 10, period_from: LAST }), 'benefit');
    is(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'deduction', category: 'tax', label: 'Tax by hand', percent: 10, period_from: LAST }), 400, 'the provider calculates taxes');
    is(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'deduction', category: 'benefit', label: 'Bad', percent: 150, period_from: LAST }), 400, 'over 100%');
    const p = (await mgr.get(`/api/payroll/people/${S.tess}`)).data;
    assert.equal(p.items.length, 2); assert.equal(p.rates[0].hourly, 18);
  });
});

describe('tax details (Form W-4)', () => {
  it('are saved by the person or their payer only', async () => {
    is(await emp.put('/api/me/tax-profile', { filing_status: 'divorced' }), 400, 'unknown status');
    is(await emp.put('/api/me/tax-profile', { filing_status: 'single', extra: -5 }), 400, 'negative');
    const r = await emp.put('/api/me/tax-profile', { filing_status: 'single', extra: 0 }); ok(r, 'own'); assert.equal(r.data.filing_status, 'single');
    is(await other.put(`/api/payroll/people/${S.tess}/tax-profile`, { filing_status: 'head' }), 403, 'another hotel');
    is(await mgr.put(`/api/payroll/people/${S.olivia}/tax-profile`, { filing_status: 'head' }), 403, "a manager's own, by the payer route");
    is(await admin.put(`/api/payroll/people/${S.tess}/tax-profile`, { filing_status: 'head' }), 403, 'super admin');
    ok(await mgr.put(`/api/payroll/people/${S.tess}/tax-profile`, { filing_status: 'single' }), 'the manager, from the paper form');
    assert.equal((await emp.get('/api/me/payroll')).data.tax_profile.updated_by, 'Olivia Bennett');
    assert.ok(JSON.stringify((await emp.get('/api/me/notifications')).data).includes('Your tax details for pay were changed'));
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
    assert.equal(t.taxes, 70.62 + 16.52);                    // Social Security and Medicare; a year at this pay is below the standard deduction, no Florida tax
    assert.equal(t.deductions, 113.9); assert.equal(t.net, 937.96);
    assert.ok(t.warnings.some((w) => w.code === 'missing_out' && w.date === `${LAST}-20`));
    is(await emp.get(`/api/payslips/${S.slip}`), 404, 'a draft is not shown to the employee');
    assert.equal((await emp.get('/api/me/payroll')).data.statements.length, 0);
    is(await other.get(`/api/payroll/runs/${S.run}`), 404, 'another hotel');
    is(await mgr.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Manager@123' }), 409, 'authorize before review');
    is(await mgr.post(`/api/payroll/payslips/${S.slip}/review`, { decision: 'approve' }), 409, 'approve a draft');
  });
  it('goes to the employee, whose review request with a question reaches the manager', async () => {
    ok(await mgr.post(`/api/payroll/runs/${S.run}/publish`), 'publish');
    const mine = (await emp.get('/api/me/payroll')).data.statements;
    assert.equal(mine.length, 1); assert.equal(mine[0].can_request, true);
    const v = (await emp.get(`/api/payslips/${S.slip}`)).data;
    assert.equal(v.can_request, true); assert.equal(v.can_review, false); assert.ok(v.data.taxes.some((x) => x.code === 'social_security'));
    const url = `/api/me/payslips/${S.slip}/review-request`;
    is(await emp.post(url, { message: 'no' }), 400, 'too short');
    is(await emp.post(url, { file: { name: 'schedule.png', data: PNG } }), 400, 'a file without a question');
    is(await emp.post(url, { message: 'Wrong hours on the 20th', file: { name: 'x.exe', data: 'data:application/octet-stream;base64,TVqQAAMAAAAEAAAA' } }), 400, 'not a PDF or image');
    is(await mgr.post(url, {}), 403, 'the manager for the employee');
    ok(await emp.post(url, { message: 'I worked on the 20th until 6 PM but forgot to punch out.', file: { name: 'schedule.png', data: PNG } }), 'request with a question');
    is(await emp.post(url, {}), 409, 'again with an open question');
    const bell = (await mgr.get('/api/notifications')).data;
    assert.ok(bell.some((n) => n.type === 'payroll_dispute'), 'the manager is told');
    assert.ok(bell.some((n) => n.title === `Tess Walker's ${periodLabel(LAST)} payroll is ready for review` && /1 file attached/.test(n.message)), 'and gets a message');
    assert.ok((await emp.get('/api/me/notifications')).data.messages.some((m) => m.title === 'Your payroll review request was sent'), 'the employee hears it was sent');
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
    is(await mgr.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Manager@123' }), 409, 'authorize with an open question');
  });
  it('is returned for correction, recalculated as a new version, and approved with an answer', async () => {
    const review = (c, body, id = S.slip) => c.post(`/api/payroll/payslips/${id}/review`, body);
    is(await review(emp, { decision: 'approve' }), 403, 'the employee'); is(await review(other, { decision: 'approve' }), 404, 'another hotel');
    is(await review(admin, { decision: 'approve' }), 403, 'the super admin'); is(await review(mgr, { decision: 'maybe' }), 400, 'unknown decision');
    is(await review(mgr, { decision: 'return' }), 400, 'return without a reason');
    is(await review(mgr, { decision: 'approve' }), 400, 'approve without answering the question');
    ok(await review(mgr, { decision: 'return', note: 'The hours of the 20th are missing.' }), 'return');
    assert.ok((await emp.get('/api/me/notifications')).data.messages.some((m) => m.title === `Your ${periodLabel(LAST)} payroll is being corrected`));
    is(await mgr.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Manager@123' }), 409, 'authorize a returned statement');
    ok(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'earning', category: 'bonus', label: 'Hours on the 20th', amount: 162, period_from: LAST, period_to: LAST }), 'bonus');
    const r = await mgr.post(`/api/payroll/runs/${S.run}/calculate`); ok(r, 'recalculate');
    const t = r.data.slips.find((s) => s.staff_id === S.tess);
    assert.equal(r.data.version, 2); assert.equal(t.version, 2); assert.equal(t.gross, 1301); assert.equal(t.review, 'none'); assert.equal(t.open_question, true);
    is(await emp.post(`/api/me/payslips/${S.slip}/review-request`, {}), 409, 'the old version'); is(await review(mgr, { decision: 'approve', note: 'old one' }), 409, 'approve the old version');
    S.slip = t.id;
    ok(await review(mgr, { decision: 'approve', note: 'Added the hours of the 20th.' }), 'approve with an answer');
    const v = (await emp.get(`/api/payslips/${S.slip}`)).data;
    assert.equal(v.versions.length, 2); assert.equal(v.review, 'approved'); assert.equal(v.disputes[0].status, 'resolved'); assert.equal(v.disputes[0].answer, 'Added the hours of the 20th.');
  });
  it('a question after the approval takes it back; the same figures keep their review when recalculated', async () => {
    const url = `/api/me/payslips/${S.slip}/review-request`;
    is(await emp.post(url, {}), 409, 'already approved');
    ok(await emp.post(url, { message: 'Is the health plan right?' }), 'one more question');
    is(await mgr.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Manager@123' }), 409, 'authorize');
    const x = (await mgr.get(`/api/payroll/runs/${S.run}`)).data.disputes.find((d) => d.status === 'open');
    ok(await mgr.post(`/api/payroll/disputes/${x.id}/answer`, { status: 'rejected', answer: 'Yes, it is 10%.' }), 'answer only');
    ok(await emp.post(url, {}), 'a request without a question'); is(await emp.post(url, {}), 409, 'twice');
    const r = await mgr.post(`/api/payroll/runs/${S.run}/calculate`); ok(r, 'recalculate, nothing changed');
    const t = r.data.slips.find((s) => s.staff_id === S.tess);
    assert.equal(t.version, 3); assert.equal(t.review, 'requested'); S.slip = t.id;
    is(await emp.post(`/api/payroll/runs/${S.run}/review-all`), 403, 'the employee approves all');
    const a = await mgr.post(`/api/payroll/runs/${S.run}/review-all`); ok(a, 'approve all');
    assert.equal(a.data.slips.find((s) => s.staff_id === S.tess).review, 'approved');
    is(await mgr.post(`/api/payroll/runs/${S.run}/review-all`), 409, 'nothing left');
    // people who worked without an hourly rate are left for a look at each one
    const left = a.data.slips.filter((s) => s.review !== 'approved');
    assert.ok(left.length && left.every((s) => s.warnings.some((w) => w.code === 'no_rate')));
    for (const s of left) ok(await mgr.post(`/api/payroll/payslips/${s.id}/review`, { decision: 'approve' }), 'one by one');
    const all = (await mgr.get(`/api/payroll/runs/${S.run}`)).data; assert.equal(all.reviewed, all.people);
  });
  it('Authorize Payroll needs the password, submits the payment, and locks the payroll', async () => {
    is(await admin.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Admin@123' }), 403, 'super admin');
    is(await other.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Manager@123' }), 404, 'another hotel');
    is(await mgr.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'wrong-pass1' }), 400, 'wrong password');
    const r = await mgr.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Manager@123', when: 'now' }); ok(r, 'authorize');
    assert.equal(r.data.status, 'approved'); assert.equal(r.data.approved_by, 'Olivia Bennett'); assert.equal(r.data.result.sent, 1);
    is(await mgr.post(`/api/payroll/runs/${S.run}/authorize`, { password: 'Manager@123' }), 409, 'twice');
    // locked
    is(await mgr.post(`/api/payroll/runs/${S.run}/calculate`), 409, 'recalculate');
    is(await emp.post(`/api/me/payslips/${S.slip}/review-request`, { message: 'Too late now' }), 409, 'a question after it');
    is(await mgr.post(`/api/payroll/people/${S.tess}/rates`, { hourly: 25, overtime: 37.5, effective_from: `${LAST}-15` }), 409, 'rate in an authorized month');
    is(await mgr.post(`/api/payroll/people/${S.tess}/items`, { type: 'earning', category: 'bonus', label: 'Late bonus', amount: 10, period_from: LAST }), 409, 'item in an authorized month');
    const before = (await emp.get(`/api/payslips/${S.slip}/pdf`)).data; assert.match(before, /PAY STATEMENT/);
  });
  it('the provider\'s signed webhook confirms the payment; the salary slip and history show it', async () => {
    const [p] = await sql('SELECT id, provider_payout_id AS pid FROM payouts WHERE staff_id=$1', [S.tess]);
    const hook = async (evt, secret = HOOK) => { const raw = JSON.stringify(evt); const t = Math.floor(Date.now() / 1000);
      const r = await fetch(`${srv.base}/api/webhooks/payroll`, { method: 'POST', headers: { 'content-type': 'application/json', 'payroll-signature': `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}` }, body: raw });
      return { status: r.status, data: await r.json() }; };
    const evt = { id: 'evt_1', type: 'payment.updated', data: { id: p.pid, status: 'paid', trace_number: '021000021234567' } };
    is(await hook(evt, 'wrong-secret'), 400, 'bad signature'); ok(await hook(evt), 'paid'); assert.equal((await hook(evt)).data.duplicate, true);
    const done = (await mgr.get(`/api/payroll/runs/${S.run}`)).data; const t = done.slips.find((s) => s.staff_id === S.tess);
    assert.equal(t.payout_status, 'processed'); assert.equal(t.payout_reference, '021000021234567'); assert.ok(done.paid_at, 'run marked paid');
    const paid = (await mgr.get('/api/payouts')).data.payouts.find((x) => x.staff_id === S.tess && x.period === LAST);
    assert.equal(paid.amount, 1071.38); // 1301 - 80.66 Social Security - 18.86 Medicare - 130.10 health plan
    is(await mgr.post('/api/payouts', { staff_id: S.tess, period: LAST, amount: 5 }), 409, 'a second salary for the month');
    const msgs = (await emp.get('/api/me/notifications')).data.messages.map((x) => x.title);
    for (const x of [`Your ${periodLabel(LAST)} pay is authorized`, 'Your pay is on its way', 'Your pay has been sent', `Your salary slip for ${periodLabel(LAST)} is ready`]) assert.ok(msgs.includes(x), x);
  });
  it('gives the employee a PDF salary slip; others cannot get it', async () => {
    const r = await emp.get(`/api/payslips/${S.slip}/pdf`);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/pdf'); assert.match(r.data, /^%PDF-1\.4/);
    assert.match(r.data, /SALARY SLIP/); assert.match(r.data, /Tess Walker/); assert.match(r.data, /Authorized electronically by Olivia Bennett/); assert.match(r.data, /1,071\.38/); assert.match(r.data, /Social Security/); assert.match(r.data, /021000021234567/);
    is(await other.get(`/api/payslips/${S.slip}/pdf`), 404, 'another hotel');
    is(await owner2.get(`/api/payslips/${S.slip}`), 404, 'another owner');
    ok(await owner.get(`/api/payslips/${S.slip}`), 'the owner');
    ok(await admin.get(`/api/payslips/${S.slip}/pdf`), 'the super admin');
  });
  it('shows in the super admin overview', async () => {
    const o = (await admin.get(`/api/payroll/overview?period=${LAST}`)).data;
    const h = o.hotels.find((x) => x.id === S.pid);
    assert.equal(h.employee.length, 1); assert.equal(h.employee[0].status, 'approved'); assert.equal(h.employee[0].net, 1071.38); assert.equal(h.employee[0].taxes, 99.52);
    assert.ok(o.rate_changes.some((x) => x.name === 'Tess Walker'));
    is(await mgr.get('/api/payroll/overview'), 403, 'manager');
  });
  it('an authorized salary slip never changes, whatever changes at the hotel later', async () => {
    const pdf = async () => (await emp.get(`/api/payslips/${S.slip}/pdf`)).data;
    const first = await pdf(); assert.match(first, /Seaside Grand Hotel/); assert.match(first, /Olivia Bennett/);
    const [h] = await sql('SELECT name, phone FROM properties WHERE id=$1', [S.pid]);
    await sql("UPDATE properties SET name='Renamed Resort', phone='(305) 555-9999' WHERE id=$1", [S.pid]);
    await sql("UPDATE users SET name='Olivia Changed' WHERE property_id=$1 AND role='manager'", [S.pid]);
    try {
      await sleep(1100); assert.equal(await pdf(), first, 'the same file, also the date it was generated');
      const v = (await emp.get(`/api/payslips/${S.slip}`)).data; assert.equal(v.hotel.name, 'Seaside Grand Hotel'); assert.equal(v.reports_to, 'Olivia Bennett');
      // a slip authorized before this was kept is frozen by the migration, once
      await sql('UPDATE payslips SET issued=NULL WHERE id=$1', [S.slip]); assert.match(await pdf(), /Renamed Resort/);
      await runScript('migrate.js', ['--no-seed'], { DATABASE_URL: database.url });
    } finally {
      await sql('UPDATE properties SET name=$1, phone=$2 WHERE id=$3', [h.name, h.phone, S.pid]);
      await sql("UPDATE users SET name='Olivia Bennett' WHERE property_id=$1 AND role='manager'", [S.pid]);
    }
    assert.match(await pdf(), /Renamed Resort/); assert.match(await pdf(), /Authorized electronically by Olivia Changed/);
  });
  it('payroll report: authorized payrolls by pay period, person and hotel', async () => {
    const url = `/api/payroll/report?from=${LAST}&to=${LAST}`;
    const r = await mgr.get(url); ok(r, 'manager'); const d = r.data;
    const run = (await mgr.get(`/api/payroll/runs/${S.run}`)).data; const cents = (n) => Math.round(n * 100);
    assert.equal(d.periods.length, 1); assert.equal(d.periods[0].run_id, S.run);
    for (const k of ['gross', 'taxes', 'net']) assert.equal(cents(d.totals[k]), cents(run[k]), k);
    assert.equal(cents(d.totals.gross - d.totals.taxes - d.totals.deductions), cents(d.totals.net));
    const t = d.people.find((x) => x.staff_id === S.tess);
    assert.equal(t.gross, 1301); assert.equal(t.taxes, 99.52); assert.equal(t.deductions, 130.1); assert.equal(t.net, 1071.38); assert.equal(t.paid, 1071.38); assert.equal(t.unpaid, 0);
    assert.equal(t.overtime_minutes, 660); assert.equal(t.regular_minutes, 40 * 60 + 240); assert.equal(t.pay_periods, 1);
    const all = (await owner.get(url)).data;
    assert.ok(all.hotels.some((h) => h.property_id === S.pid && h.grp === 'employee')); assert.equal(cents(all.totals.net), cents(d.totals.net));
    assert.equal((await owner2.get(url)).data.periods.length, 0, "another owner's hotels are not in it"); assert.equal((await other.get(url)).data.people.length, 0, 'another hotel');
    is(await mgr.get(`${url}&grp=manager`), 403, "the managers' pay"); is(await mgr.get(`${url}&property_id=${S.pid + 1}`), 403, 'another hotel by id');
    is(await emp.get(url), 403, 'employee'); is(await admin.get(url), 403, 'super admin');
    is(await mgr.get('/api/payroll/report?from=2026-05&to=2026-01'), 400, 'the wrong way round'); is(await mgr.get('/api/payroll/report?from=2020-01&to=2026-01'), 400, 'too long');
  });
  it('one paid-break setting: pay rules, attendance reports and the owner\'s settings agree', async () => {
    const report = async () => (await mgr.get(`/api/reports?from=${LAST}-08&to=${LAST}-13`)).data; const tess = (d) => d.rows.find((x) => x.id === S.tess);
    const rules = async () => (await mgr.get('/api/payroll/settings')).data.rules;
    // six days with a 30-minute lunch (unpaid) and a 10-minute coffee (paid)
    let d = await report(); assert.equal(tess(d).paidHours, 51); assert.equal(tess(d).paidBreakHours, 1); assert.deepEqual(d.rules.paid_breaks, ['Tea/Coffee', 'Medical']);
    const before = await rules();
    // coffee is no longer a paid type, but a break of up to 20 minutes still is: the same as in payroll
    ok(await mgr.put('/api/payroll/settings', { paid_breaks: ['Medical'] }), 'manager'); assert.equal(tess(await report()).paidHours, 51);
    ok(await mgr.put('/api/payroll/settings', { short_break_paid_minutes: 0 }), 'no short paid breaks'); assert.equal(tess(await report()).paidHours, 50);
    ok(await mgr.put('/api/payroll/settings', { short_break_paid_minutes: before.short_break_paid_minutes, paid_breaks: before.paid_breaks }), 'back');
    // the owner's switch writes the pay rules of every hotel they own, and touches nothing else
    const own = async () => (await owner.get('/api/owner/settings')).data; const s = await own();
    assert.deepEqual(s.rules.paid_breaks, ['Tea/Coffee', 'Medical']); assert.deepEqual(s.paid_breaks_some, []);
    ok(await owner.put('/api/owner/settings', { ...s.rules, paid_breaks: [...s.rules.paid_breaks, 'Lunch'] }), 'owner adds lunch');
    assert.deepEqual({ ...await rules(), paid_breaks: null }, { ...before, paid_breaks: null }); assert.ok((await rules()).paid_breaks.includes('Lunch'));
    assert.ok((await other.get('/api/payroll/settings')).data.rules.paid_breaks.includes('Lunch'), 'their other hotel'); assert.equal(tess(await report()).paidHours, 54);
    // one hotel differs: the owner sees it, and saving other settings does not overwrite it
    ok(await mgr.put('/api/payroll/settings', { paid_breaks: before.paid_breaks }), 'this hotel only');
    const mixed = await own(); assert.deepEqual(mixed.paid_breaks_some, ['Lunch']);
    ok(await owner.put('/api/owner/settings', { ...mixed.rules, grace_minutes: 12 }), 'something else');
    assert.ok(!(await rules()).paid_breaks.includes('Lunch')); assert.ok((await other.get('/api/payroll/settings')).data.rules.paid_breaks.includes('Lunch'));
    assert.equal(tess((await report())).paidHours, 51);
  });
  it("runs the managers' payroll for the owner only", async () => {
    const r = await owner.post('/api/payroll/runs', { property_id: S.pid, period: LAST, grp: 'manager' }); ok(r, 'owner');
    assert.equal(r.data.grp, 'manager');
    is(await mgr.get(`/api/payroll/runs/${r.data.id}`), 403, 'the manager');
  });
});

describe('taxes', () => {
  const of = (o) => Object.fromEntries(estimateTaxes({ gross_cents: 500000, periods: 12, pay_date: '2026-12-05', state: 'FL', ...o }).lines.map((l) => [l.code, l.amount_cents]));
  it('follow the federal tables of the pay date, and Form W-4', () => {
    assert.deepEqual(of({}), { federal_income: 41833, social_security: 31000, medicare: 7250 }); // ($60,000 - $16,100): $1,240 + 12% of $31,500
    // IRS Publication 15-T (2027), single: $1,280 + 12% of ($60,000 - $8,600 - $20,800) = $4,952 a year; the same with step 2 checked and married
    assert.equal(of({ pay_date: '2027-01-05' }).federal_income, 41267); assert.equal(of({ pay_date: '2027-01-05', profile: { filing_status: 'married', two_jobs: 1 } }).federal_income, 41267);
    assert.equal(of({ profile: { filing_status: 'single', dependents_cents: 220000, extra_cents: 2500 } }).federal_income, 23500 + 2500); // $5,020 - $2,200
    assert.equal(of({ profile: { filing_status: 'single', exempt: 1 } }).federal_income, 0);
  });
  it('stop Social Security at the yearly wage base, add 0.9% Medicare, and know state and city tax', () => {
    assert.equal(of({ ytd_gross_cents: 18400000 }).social_security, 3100); assert.equal(of({ ytd_gross_cents: 19000000 }).social_security, 0);
    assert.equal(of({ ytd_gross_cents: 19800000 }).medicare, 7250 + 2700);
    assert.equal(of({ state: 'CA' }).state_income, 15021); assert.equal(of({ state: 'IL' }).state_income, 24750); assert.equal(of({}).state_income, undefined);
    assert.equal(of({ state: 'NY', city: 'New York, NY' }).local_income, undefined);
    assert.ok(of({ state: 'NY', city: 'New York, NY', profile: { filing_status: 'single', nyc_resident: 1 } }).local_income > 0);
    const all = of({ gross_cents: 1000, profile: { filing_status: 'single', extra_cents: 99999 } }); assert.equal(Object.values(all).reduce((a, b) => a + b, 0), 1000); // never more than the pay
  });
  it('come before other deductions, and replace tax lines entered by hand', () => {
    const base = { gross_cents: 10000, warnings: [], deductions: [{ code: 'tax', label: 'By hand', amount_cents: 1000 }, { code: 'advance', label: 'Advance', amount_cents: 9500 }] };
    const r = applyTaxes(base, { lines: [{ code: 'medicare', label: 'Medicare', amount_cents: 1500 }], notes: [] });
    assert.equal(r.net_cents, 0); assert.equal(r.taxes_cents, 1500); assert.deepEqual(r.deductions.map((d) => d.code), ['advance']);
    assert.deepEqual(r.warnings.map((w) => w.code).sort(), ['manual_tax', 'negative']);
    assert.equal(applyTaxes(base, null).deductions.length, 2);
  });
});

describe('the review window', () => {
  it('closes the day before pay day, but stays open when the statement was ready too late', () => {
    assert.deepEqual(reviewWindow('2026-12-15', '2026-12-10', '2026-12-14'), { until: '2026-12-14', open: true });
    assert.equal(reviewWindow('2026-12-15', '2026-12-10', '2026-12-15').open, false);
    assert.deepEqual(reviewWindow('2026-12-15', '2026-12-14', '2026-12-16'), { until: null, open: true });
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
  it('sends the statements to the staff by itself when everyone has a rate, and schedules payments for the pay day', async () => {
    const me = (await other.get('/api/me')).data.user;
    const run = (await other.get('/api/payroll/runs')).data.find((x) => x.grp === 'employee');
    const people = (await other.get('/api/payroll/payees')).data.filter((p) => p.active);
    // worked, but no hourly rate: never approved in bulk
    ok(await other.post(`/api/payroll/runs/${run.id}/publish`), 'send'); await other.post(`/api/payroll/runs/${run.id}/review-all`);
    const unrated = (await other.get(`/api/payroll/runs/${run.id}`)).data.slips.filter((s) => s.warnings.some((w) => w.code === 'no_rate'));
    assert.ok(unrated.length); assert.ok(unrated.every((s) => s.review !== 'approved'));
    is(await other.post(`/api/payroll/runs/${run.id}/authorize`, { password: 'Manager@123' }), 409, 'authorize with missing rates');
    for (const p of people) ok(await other.post(`/api/payroll/people/${p.id}/rates`, { hourly: 20, overtime: 30, effective_from: addDays(run.period_start, -30) }), 'rate');
    await sql('DELETE FROM payslips WHERE run_id=$1', [run.id]); await sql('DELETE FROM payroll_runs WHERE id=$1', [run.id]);
    ok(await other.put(`/api/payroll/payees/${people[0].id}/bank-account`, { holder_name: people[0].name, account_number: '445566778', bank_code: '021000021', password: 'Manager@123' }), 'bank account');
    await approveAccount(owner, people[0].id);
    ok(await other.put('/api/payroll/settings', { employee_pay_lag_days: 20 }), 'a pay day after today');
    await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` });
    const x = (await other.get('/api/payroll/runs')).data.find((q) => q.grp === 'employee' && q.period === run.period);
    assert.equal(x.status, 'review'); assert.equal(x.property_id, me.property_id);
    ok(await other.post(`/api/payroll/runs/${x.id}/review-all`), 'approve all');
    const a = await other.post(`/api/payroll/runs/${x.id}/authorize`, { password: 'Manager@123' }); ok(a, 'authorize');
    assert.ok(a.data.payout_date > today()); assert.equal(a.data.result.sent, 1); assert.equal(a.data.result.skipped.length, a.data.slips.filter((s) => s.net > 0).length - 1);
    const paidOne = a.data.slips.find((s) => s.staff_id === people[0].id);
    assert.equal(paidOne.payout_status, 'processing'); assert.equal(paidOne.payout_scheduled, a.data.payout_date);
    ok(await other.post('/api/payouts/refresh'), 'refresh'); await sleep(300);
    assert.equal((await other.get(`/api/payroll/runs/${x.id}`)).data.slips.find((s) => s.staff_id === people[0].id).payout_status, 'processing', 'not paid before the day');
    // someone who adds a bank account later is submitted by the daily job
    const next = a.data.slips.find((s) => s.net > 0 && s.staff_id !== people[0].id);
    ok(await other.put(`/api/payroll/payees/${next.staff_id}/bank-account`, { holder_name: next.name, account_number: '998877665', bank_code: '021000021', password: 'Manager@123' }), 'second account');
    const waiting = async () => (await other.get(`/api/payroll/runs/${x.id}`)).data.slips.find((s) => s.staff_id === next.staff_id);
    await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` }); assert.equal((await waiting()).payout_status, null, 'nothing is sent before the owner approves the account');
    await approveAccount(owner, next.staff_id);
    await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` });
    assert.equal((await other.get(`/api/payroll/runs/${x.id}`)).data.slips.find((s) => s.staff_id === next.staff_id).payout_scheduled, a.data.payout_date);
  });
  it('holds back only the person with an open question: the others are paid, and they follow after the answer', async () => {
    const PASS = { password: 'Manager@123' }; const get = async (c, id) => (await c.get(`/api/payroll/runs/${id}`)).data;
    const older = (await other.get('/api/payroll/periods')).data.periods.filter((x) => x.ended)[2];
    // (a later week is authorized already, so this also checks that a held-back week can still be corrected)
    let run = (await other.post('/api/payroll/runs', { period: older.period })).data; const total = run.slips.length; assert.ok(total > 2);
    ok(await other.post(`/api/payroll/runs/${run.id}/publish`), 'publish');
    const who = run.slips.find((s) => s.net > 0); // asks a question from their own sign-in
    const acc = await other.post(`/api/staff/${who.staff_id}/account`, { password: TEMP }); ok(acc, 'sign-in');
    const me = new Client(srv.base); await me.login(acc.data.username, TEMP); ok(await me.post('/api/me/password', { current: TEMP, next: PW }), 'password');
    const slip = (await me.get('/api/me/payroll')).data.statements.find((x) => x.period === older.period);
    ok(await me.post(`/api/me/payslips/${slip.id}/review-request`, { message: 'Is my overtime right?' }), 'question');
    is(await other.post(`/api/payroll/runs/${run.id}/authorize`, PASS), 409, 'the others are not approved yet');
    ok(await other.post(`/api/payroll/runs/${run.id}/review-all`), 'approve the others');
    const a = await other.post(`/api/payroll/runs/${run.id}/authorize`, PASS); ok(a, 'authorize'); run = a.data;
    assert.equal(run.status, 'approved'); assert.deepEqual(run.result.held, [who.name]); assert.equal(run.slips.length, total - 1); assert.ok(!run.slips.some((s) => s.staff_id === who.staff_id));
    assert.equal(run.other_parts.length, 1); const heldId = run.other_parts[0].id;
    let held = await get(other, heldId);
    assert.equal(held.status, 'review'); assert.equal(held.part, 2); assert.equal(held.slips.length, 1); assert.equal(held.slips[0].staff_id, who.staff_id); assert.equal(held.disputes.filter((x) => x.status === 'open').length, 1);
    assert.ok((await me.get('/api/me/notifications')).data.messages.some((m) => /waits for the answer to your question/.test(m.title)));
    const mine = async () => (await me.get('/api/me/payroll')).data.statements.filter((x) => x.period === older.period);
    assert.equal((await mine()).length, 1); assert.equal((await mine())[0].run_status, 'review');
    assert.equal((await sql('SELECT COUNT(*)::int AS c FROM payouts WHERE staff_id=$1 AND period=$2', [who.staff_id, older.period]))[0].c, 0, 'not paid yet');
    is(await other.post(`/api/payroll/runs/${heldId}/authorize`, PASS), 409, 'nobody left without a question'); is(await mgr.get(`/api/payroll/runs/${heldId}`), 404, 'another hotel');
    // the main payroll is locked and found again for the period; the held one can still be corrected, and only has this person
    is(await other.post('/api/payroll/runs', { period: older.period }), 409, 'the period is locked');
    const item = (o) => ({ type: 'earning', category: 'bonus', label: 'Missing overtime', amount: 25, period_from: older.period, period_to: older.period, ...o }); const items = `/api/payroll/people/${who.staff_id}/items`;
    is(await other.post(items, item({ period_to: null })), 409, 'an ongoing item would reach into authorized weeks');
    is(await other.post(`/api/payroll/people/${run.slips[0].staff_id}/items`, item()), 409, 'someone whose week is authorized');
    const person = async () => (await other.get(`/api/payroll/people/${who.staff_id}`)).data;
    assert.ok((await person()).periods.some((x) => x.period === older.period));
    ok(await other.post(items, item({ label: 'Mistake' })), 'a wrong one'); ok(await other.del(`/api/payroll/items/${(await person()).items.find((i) => i.label === 'Mistake').id}`), 'removed');
    assert.ok(!(await person()).items.some((i) => i.label === 'Mistake')); ok(await other.post(items, item()), 'correction');
    held = (await other.post(`/api/payroll/runs/${heldId}/calculate`)).data; assert.equal(held.slips.length, 1); assert.equal(held.slips[0].gross, who.gross + 25); assert.equal(held.version, 2);
    const rep = (await other.get(`/api/payroll/report?from=${older.first.slice(0, 7)}&to=${older.first.slice(0, 7)}`)).data; assert.ok(rep.pending.some((x) => x.id === heldId && /held back/.test(x.period_label)));
    ok(await other.post(`/api/payroll/payslips/${held.slips[0].id}/review`, { decision: 'approve', note: 'Added the missing overtime.' }), 'answer and approve');
    if (held.slips[0].account_status !== 'verified') { ok(await other.put(`/api/payroll/payees/${who.staff_id}/bank-account`, { holder_name: who.name, account_number: '445566779', bank_code: '021000021', ...PASS }), 'bank account'); await approveAccount(owner, who.staff_id); }
    // pay above the hotel's limit: only the owner can authorize it, and only the owner sets the limit
    is(await other.put('/api/payroll/settings', { manager_pay_limit: 50000 }), 400, 'the manager raises the limit'); const lim = (n) => owner.put('/api/payroll/settings', { property_id: held.property_id, manager_pay_limit: n });
    ok(await lim(1), 'owner lowers it'); const no = await other.post(`/api/payroll/runs/${heldId}/authorize`, PASS); is(no, 403, 'above the limit'); assert.match(no.data.error, new RegExp(who.name));
    assert.match(JSON.stringify((await owner.get('/api/notifications')).data), /only you can authorize it/); ok(await lim(5000), 'back');
    const b = await other.post(`/api/payroll/runs/${heldId}/authorize`, PASS); ok(b, 'authorize the held one'); assert.equal(b.data.status, 'approved'); assert.equal(b.data.result.sent, 1); assert.deepEqual(b.data.result.held, []);
    const paid = await sql("SELECT amount_cents FROM payouts WHERE staff_id=$1 AND period=$2 AND purpose='salary'", [who.staff_id, older.period]);
    assert.equal(paid.length, 1, 'paid once'); assert.equal(paid[0].amount_cents, Math.round(b.data.net * 100)); assert.equal((await mine()).length, 1);
    assert.equal((await get(other, run.id)).net, run.net, 'the main payroll did not change');
  });
  it('reminds people who have not answered their statement for two days, once', async () => {
    const me = (await other.get('/api/me')).data.user;
    const older = (await other.get('/api/payroll/periods')).data.periods.filter((x) => x.ended)[1];
    const run = (await other.post('/api/payroll/runs', { period: older.period })).data;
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
