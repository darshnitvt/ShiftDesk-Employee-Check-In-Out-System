// Payroll payouts: bank accounts, preparing, authorizing and following payouts (demo provider), who may do what,
// webhooks, and the exact requests sent to RazorpayX in test mode (checked against a stand-in, nothing goes to the internet).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startServer, Client, approveAccount } from './helpers.js';

const ok = (r, what) => assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const is = (r, status, what) => assert.equal(r.status, status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MONTH = new Date().toISOString().slice(0, 7);
const LAST_MONTH = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
const ACCOUNT = { holder_name: 'Tess Walker', account_number: '123456781234', bank_code: '021000021' };
const WEBHOOK_SECRET = 'whsec-test-0123456789';

let srv; let mgr; let other; let owner; let owner2; let admin; let emp; const S = {};
const TEMP = 'Temp12345'; const PW = 'Employee2026x';

before(async () => {
  srv = await startServer({ env: { DEMO_PAYOUT_DELAY_MS: '300' } });
  const c = () => new Client(srv.base);
  mgr = c(); other = c(); owner = c(); owner2 = c(); admin = c(); emp = c();
  await mgr.login('olivia_manager_seasidegrandhotel@shiftdesk', 'Manager@123');
  await other.login('james_manager_libertysquarehotel@shiftdesk', 'Manager@123');
  await owner.login('richard_owner@shiftdesk', 'Owner@123');
  await owner2.login('priya_owner@shiftdesk', 'Owner@123');
  await admin.login('alex_admin@shiftdesk', 'Admin@123');
  const r = await mgr.post('/api/staff', { name: 'Tess Walker', position: 'Concierge', phone: '(305) 555-0111', shift_start: '09:00', shift_end: '17:00', work_days: '0,1,2,3,4,5,6' });
  ok(r, 'add staff'); S.tess = r.data.id;
  const a = await mgr.post(`/api/staff/${S.tess}/account`, { password: TEMP }); ok(a, 'employee sign-in');
  await emp.login(a.data.username, TEMP);
  ok(await emp.post('/api/me/password', { current: TEMP, next: PW }), 'own password');
  S.olivia = (await mgr.get('/api/me')).data.user.staff_id;
});
after(async () => { await srv?.stop(); });

describe('payroll set-up', () => {
  it('runs on the demo provider by default, in test mode', async () => {
    const c = (await mgr.get('/api/payroll/config')).data;
    assert.equal(c.provider, 'demo'); assert.equal(c.test, true); assert.equal(c.ready, true); assert.equal(c.currency, 'USD');
    const h = (await admin.get('/api/admin/health')).data; assert.equal(h.payments.provider, 'demo');
  });
  it('lists the people each payer handles: a manager sees employees only, an owner also sees managers', async () => {
    const mine = (await mgr.get('/api/payroll/payees')).data;
    assert.ok(mine.some((p) => p.id === S.tess)); assert.ok(mine.every((p) => p.payee_role === 'employee'));
    const all = (await owner.get('/api/payroll/payees')).data;
    assert.ok(all.some((p) => p.id === S.olivia && p.payee_role === 'manager'));
    is(await admin.get('/api/payroll/payees'), 403, 'super admin');
    is(await emp.get('/api/payroll/payees'), 403, 'employee');
  });
});

describe('bank accounts', () => {
  it('need the password and valid details, and keep only the last 4 digits', async () => {
    is(await emp.put('/api/me/bank-account', { ...ACCOUNT, password: 'wrong-pass1' }), 400, 'wrong password');
    is(await emp.put('/api/me/bank-account', { ...ACCOUNT, bank_code: '123456789', password: PW }), 400, 'bad routing number');
    is(await emp.put('/api/me/bank-account', { ...ACCOUNT, account_number: '12', password: PW }), 400, 'short number');
    const r = await emp.put('/api/me/bank-account', { ...ACCOUNT, password: PW }); ok(r, 'save own');
    assert.equal(r.data.status, 'verified'); assert.equal(r.data.account_last4, '1234');
    assert.doesNotMatch(JSON.stringify((await emp.get('/api/me/pay')).data), /12345678/);
  });
  it('can be entered by the payer, who must also give their password; the employee is told', async () => {
    is(await other.put(`/api/payroll/payees/${S.tess}/bank-account`, { ...ACCOUNT, password: 'Manager@123' }), 403, 'another hotel');
    is(await mgr.put(`/api/payroll/payees/${S.olivia}/bank-account`, { ...ACCOUNT, password: 'Manager@123' }), 403, "a manager's own pay is the owner's");
    is(await owner2.put(`/api/payroll/payees/${S.tess}/bank-account`, { ...ACCOUNT, password: 'Owner@123' }), 403, "another owner's hotel");
    ok(await mgr.put(`/api/payroll/payees/${S.tess}/bank-account`, { ...ACCOUNT, account_number: '99887766', password: 'Manager@123' }), 'manager saves');
    const n = (await emp.get('/api/me/notifications')).data;
    assert.ok(JSON.stringify(n).includes('Your bank account for pay was changed'));
    ok(await emp.put('/api/me/bank-account', { ...ACCOUNT, password: PW }), 'back to the first account');
  });
  it('of employees are approved by the owner before any pay goes to them', async () => {
    const of = async () => (await owner.get('/api/payroll/payees')).data.find((p) => p.id === S.tess).account;
    const url = `/api/payroll/payees/${S.tess}/bank-account/approve`; const a = await of();
    assert.equal(a.needs_owner, true); assert.match(JSON.stringify((await owner.get('/api/notifications')).data), /Approve Tess Walker's bank account/);
    const early = await mgr.post('/api/payouts', { staff_id: S.tess, period: MONTH, amount: 100 }); is(early, 409, 'pay before approval'); assert.match(early.data.error, /owner has not approved/);
    is(await mgr.post(url, { account_id: a.id, password: 'Manager@123' }), 403, 'the manager'); is(await emp.post(url, { account_id: a.id, password: PW }), 403, 'the employee');
    is(await owner2.post(url, { account_id: a.id, password: 'Owner@123' }), 403, "another hotel's owner"); is(await owner.post(url, { account_id: a.id, password: 'nope12345' }), 400, 'wrong password');
    is(await owner.post(url, { account_id: a.id - 1, password: 'Owner@123' }), 409, 'an account that was replaced');
    await approveAccount(owner, S.tess); assert.equal((await of()).needs_owner, false); is(await owner.post(url, { account_id: a.id, password: 'Owner@123' }), 409, 'twice');
  });
  it('fail the bank check for a demo account ending in 9999', async () => {
    const r = await owner.put(`/api/payroll/payees/${S.olivia}/bank-account`, { holder_name: 'Olivia Bennett', account_number: '5555559999', bank_code: '021000021', password: 'Owner@123' });
    ok(r, 'saved'); assert.equal(r.data.status, 'failed');
    const p = await owner.post('/api/payouts', { staff_id: S.olivia, period: MONTH, amount: 4200 });
    is(p, 400, 'no payout to an unchecked account'); assert.match(p.data.error, /bank check/);
    ok(await owner.put(`/api/payroll/payees/${S.olivia}/bank-account`, { holder_name: 'Olivia Bennett', account_number: '5555554321', bank_code: '021000021', password: 'Owner@123' }), 'fixed');
  });
});

describe('a payout from start to finish', () => {
  it('is prepared, waits for authorization and cannot be doubled', async () => {
    is(await mgr.post('/api/payouts', { staff_id: S.tess, period: MONTH, amount: 0 }), 400, 'zero');
    is(await mgr.post('/api/payouts', { staff_id: S.tess, period: MONTH, amount: 10.005 }), 400, 'part of a cent');
    is(await mgr.post('/api/payouts', { staff_id: S.tess, period: '2999-01', amount: 100 }), 400, 'future month');
    is(await mgr.post('/api/payouts', { staff_id: S.olivia, period: MONTH, amount: 100 }), 403, 'manager pays themselves');
    is(await admin.post('/api/payouts', { staff_id: S.tess, period: MONTH, amount: 100 }), 403, 'super admin');
    const r = await mgr.post('/api/payouts', { staff_id: S.tess, period: MONTH, amount: 1850.5, note: 'December hours' }); ok(r, 'prepare');
    assert.equal(r.data.status, 'awaiting_authorization'); assert.equal(r.data.amount, 1850.5); assert.match(r.data.reference, /^PO-\d{6}$/);
    S.p1 = r.data.id;
    is(await mgr.post('/api/payouts', { staff_id: S.tess, period: MONTH, amount: 10 }), 409, 'second salary for the same month');
    is(await emp.put('/api/me/bank-account', { ...ACCOUNT, password: PW }), 409, 'account change while a payout waits');
  });
  it('is authorized only with the password, by someone who handles this pay', async () => {
    is(await other.post(`/api/payouts/${S.p1}/authorize`, { password: 'Manager@123' }), 404, 'another hotel cannot see it');
    is(await emp.post(`/api/payouts/${S.p1}/authorize`, { password: PW }), 403, 'employee');
    is(await owner.post(`/api/payouts/${S.p1}/authorize`, { password: 'nope12345' }), 400, 'wrong password');
    is(await mgr.post(`/api/payouts/${S.p1}/authorize`, { password: 'Manager@123' }), 403, 'a payment outside payroll, by the manager');
    assert.equal((await mgr.get(`/api/payouts/${S.p1}`)).data.can_authorize, false); assert.match(JSON.stringify((await owner.get('/api/notifications')).data), /\$1,850\.50 to Tess Walker waits for you/);
    const r = await owner.post(`/api/payouts/${S.p1}/authorize`, { password: 'Owner@123' }); ok(r, 'authorize');
    assert.equal(r.data.status, 'processing'); assert.ok(r.data.provider_payout_id);
    is(await mgr.post(`/api/payouts/${S.p1}/authorize`, { password: 'Manager@123' }), 409, 'twice');
    is(await mgr.post(`/api/payouts/${S.p1}/cancel`), 409, 'cancel once sent');
  });
  it('arrives, and the employee sees it and is told', async () => {
    await sleep(400);
    ok(await mgr.post('/api/payouts/refresh'), 'status check');
    const p = (await mgr.get(`/api/payouts/${S.p1}`)).data;
    assert.equal(p.status, 'processed'); assert.match(p.utr, /^DEMO\d{12}$/);
    assert.deepEqual(p.events.map((e) => e.status), ['awaiting_authorization', 'processing', 'processing', 'processed']);
    const mine = (await emp.get('/api/me/pay')).data;
    assert.equal(mine.payouts[0].status, 'processed'); assert.ok(!('provider_payout_id' in mine.payouts[0]));
    assert.ok(JSON.stringify((await emp.get('/api/me/notifications')).data).includes('Your pay has been sent'));
    is(await emp.get('/api/payouts'), 403, "the hotel's payout list");
  });
  it('is visible to the owner and the super admin, who cannot change it', async () => {
    const o = (await owner.get('/api/payouts')).data;
    assert.ok(o.payouts.some((p) => p.id === S.p1 && p.can_handle)); assert.equal(o.totals.paid >= 1850.5, true);
    const a = (await admin.get('/api/payouts')).data;
    assert.ok(a.payouts.some((p) => p.id === S.p1 && !p.can_handle));
    is(await admin.post(`/api/payouts/${S.p1}/retry`), 403, 'super admin retry');
    assert.ok(!(await owner2.get('/api/payouts')).data.payouts.some((p) => p.id === S.p1), "another owner's list");
    is(await owner2.get(`/api/payouts/${S.p1}`), 404, 'another owner');
  });
  it('is written to the audit log', async () => {
    const log = JSON.stringify((await owner.get('/api/audit')).data);
    assert.match(log, /payroll\.payout_prepared|payroll\.payout_authorized/);
  });
});

describe('failed payouts', () => {
  it('are reported, and can be prepared again to a corrected account', async () => {
    ok(await emp.put('/api/me/bank-account', { ...ACCOUNT, account_number: '44440000', password: PW }), 'demo account that fails'); await approveAccount(owner, S.tess);
    const r = await mgr.post('/api/payouts', { staff_id: S.tess, period: LAST_MONTH, amount: 300 }); ok(r, 'prepare');
    ok(await owner.post(`/api/payouts/${r.data.id}/authorize`, { password: 'Owner@123' }), 'authorize');
    await sleep(400); await mgr.post('/api/payouts/refresh');
    const f = (await mgr.get(`/api/payouts/${r.data.id}`)).data;
    assert.equal(f.status, 'failed'); assert.ok(f.failure_reason);
    assert.ok(JSON.stringify((await emp.get('/api/me/notifications')).data).includes('Your pay could not be sent'));
    ok(await emp.put('/api/me/bank-account', { ...ACCOUNT, password: PW }), 'corrected account');
    is(await mgr.post(`/api/payouts/${r.data.id}/retry`), 409, 'the changed account is not approved yet'); await approveAccount(owner, S.tess);
    const again = await mgr.post(`/api/payouts/${r.data.id}/retry`); ok(again, 'retry');
    assert.equal(again.data.status, 'awaiting_authorization'); assert.equal(again.data.retry_of, f.reference);
    is(await mgr.post(`/api/payouts/${r.data.id}/retry`), 409, 'retry twice');
    ok(await mgr.post(`/api/payouts/${again.data.id}/cancel`), 'cancel the new one');
  });
  it("go to the owner for a manager's pay", async () => {
    const r = await owner.post('/api/payouts', { staff_id: S.olivia, period: MONTH, amount: 4200 }); ok(r, 'owner prepares');
    assert.equal(r.data.payee_role, 'manager');
    is(await mgr.post(`/api/payouts/${r.data.id}/authorize`, { password: 'Manager@123' }), 403, 'the manager cannot authorize their own pay');
    ok(await owner.post(`/api/payouts/${r.data.id}/authorize`, { password: 'Owner@123' }), 'owner authorizes');
    const mine = (await mgr.get('/api/me/pay')).data;
    assert.equal(mine.handled_by, 'owner'); assert.ok(mine.payouts.some((p) => p.id === r.data.id));
    assert.ok(!(await mgr.get('/api/payouts')).data.payouts.some((p) => p.id === r.data.id), "not in the manager's hotel list");
  });
});

describe('webhooks', () => {
  it('are not accepted while Stripe is not the provider', async () => {
    is(await new Client(srv.base).post('/api/webhooks/stripe', { type: 'payout.paid' }), 404, 'demo');
  });
});

describe('Stripe in test mode', () => {
  let server; let stripeMgr;
  before(async () => {
    server = await startServer({ env: { PAYOUT_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_abc', STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET } });
    stripeMgr = new Client(server.base); await stripeMgr.login('olivia_manager_seasidegrandhotel@shiftdesk', 'Manager@123');
  });
  after(async () => { await server?.stop(); });
  const signed = (body, t = Math.floor(Date.now() / 1000)) => {
    const raw = JSON.stringify(body);
    return fetch(`${server.base}/api/webhooks/stripe`, { method: 'POST', body: raw, headers: { 'content-type': 'application/json',
      'stripe-signature': `t=${t},v1=${crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex')}` } });
  };
  it('checks webhook signatures and their age, and handles each event once', async () => {
    const body = { id: 'evt_1', type: 'payout.paid', account: 'acct_1', data: { object: { object: 'payout', id: 'po_unknown', status: 'paid' } } };
    const bad = await fetch(`${server.base}/api/webhooks/stripe`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=${'a'.repeat(64)}` } });
    assert.equal(bad.status, 400);
    assert.equal((await signed(body, Math.floor(Date.now() / 1000) - 3600)).status, 400, 'an hour old');
    const first = await signed(body); assert.equal(first.status, 200); assert.deepEqual(await first.json(), { ok: true });
    assert.deepEqual(await (await signed(body)).json(), { ok: true, duplicate: true });
  });
  it('takes bank details on Stripe\'s pages, not in a ShiftDesk form', async () => {
    const r = await stripeMgr.put(`/api/payroll/payees/${(await stripeMgr.get('/api/payroll/payees')).data[0].id}/bank-account`, { ...ACCOUNT, password: 'Manager@123' });
    is(r, 400, 'form'); assert.match(r.data.error, /Stripe/);
  });
  it('is ready with test keys and refuses live keys', async () => {
    const { payoutConfig } = await import('../src/payouts.js');
    const keep = { ...process.env };
    Object.assign(process.env, { PAYOUT_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_live_abc' });
    try {
      const live = payoutConfig(); assert.equal(live.ready, false); assert.match(live.problem, /test keys/);
      process.env.STRIPE_SECRET_KEY = 'rk_test_abc'; assert.equal(payoutConfig().ready, true);
    } finally { for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k]; Object.assign(process.env, keep); }
  });
  it('sends accounts, transfers and payouts the way Stripe expects, and takes money back when a payout fails', async () => {
    const P = await import('../src/payouts.js');
    const keep = { ...process.env }; const realFetch = globalThis.fetch; const calls = [];
    Object.assign(process.env, { PAYOUT_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_abc' });
    globalThis.fetch = async (url, o) => {
      calls.push({ path: new URL(url).pathname, method: o.method, headers: o.headers, body: Object.fromEntries(new URLSearchParams(o.body || '')) });
      const path = new URL(url).pathname;
      const out = path === '/v1/accounts' ? { id: 'acct_1' } : path === '/v1/account_links' ? { url: 'https://connect.stripe.com/setup/x' }
        : path === '/v1/accounts/acct_1' ? { id: 'acct_1', details_submitted: true, payouts_enabled: true, capabilities: { transfers: 'active' },
          external_accounts: { data: [{ object: 'bank_account', last4: '6789', routing_number: '110000000', bank_name: 'STRIPE TEST BANK', account_holder_name: 'Tess Walker' }] } }
        : path === '/v1/transfers' ? { id: 'tr_1' } : path === '/v1/payouts' ? { id: 'po_1', status: 'pending', amount: 185050, currency: 'usd' }
        : path === '/v1/payouts/po_1' ? { id: 'po_1', status: 'failed', failure_message: 'No account', amount: 185050 } : { id: 'trr_1' };
      return new Response(JSON.stringify(out), { status: 200 });
    };
    try {
      const o = await P.startOnboarding({ account_id: null, name: 'Tess Walker', email: 't@example.com', reference: 'staff-7', return_url: 'http://x/#/pay', refresh_url: 'http://x/#/pay' });
      assert.deepEqual(o, { fund_account_id: 'acct_1', url: 'https://connect.stripe.com/setup/x' });
      assert.equal(calls[0].headers.Authorization, 'Bearer sk_test_abc'); assert.ok(calls[0].headers['Idempotency-Key']);
      assert.equal(calls[0].body.type, 'express'); assert.equal(calls[0].body['capabilities[transfers][requested]'], 'true');
      assert.equal(calls[0].body['settings[payouts][schedule][interval]'], 'manual');
      assert.equal(calls[1].body.type, 'account_onboarding');
      const st = await P.accountStatus({ fund_account_id: 'acct_1' });
      assert.equal(st.status, 'verified'); assert.equal(st.account_last4, '6789');
      const p = await P.createPayout({ fund_account_id: 'acct_1', amount_cents: 185050, reference: 'PO-000001', note: 'Salary 2026-12', idempotency_key: 'key-1' });
      const tr = calls.find((c) => c.path === '/v1/transfers'); const po = calls.find((c) => c.path === '/v1/payouts');
      assert.deepEqual([tr.body.amount, tr.body.currency, tr.body.destination, tr.headers['Idempotency-Key']], ['185050', 'usd', 'acct_1', 'key-1-transfer']);
      assert.deepEqual([po.headers['Stripe-Account'], po.headers['Idempotency-Key'], po.body.currency], ['acct_1', 'key-1-payout', 'usd']);
      assert.equal(p.status, 'processing'); assert.equal(p.provider_payout_id, 'po_1'); assert.deepEqual(JSON.parse(p.provider_meta), { account: 'acct_1', transfer: 'tr_1' });
      const f = await P.fetchPayout('po_1', p.provider_meta);
      assert.equal(f.status, 'failed'); assert.ok(calls.some((c) => c.path === '/v1/transfers/tr_1/reversals'), 'money taken back');
      assert.ok(P.cleanBankInput({ holder_name: 'A B', account_number: '123456', bank_code: '123456789' }).error, 'bad routing number');
    } finally {
      globalThis.fetch = realFetch;
      for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k]; Object.assign(process.env, keep);
    }
  });
});
