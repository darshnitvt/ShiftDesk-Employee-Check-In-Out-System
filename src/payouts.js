// Sending pay to people's bank accounts, in US dollars. The rest of ShiftDesk only calls the functions exported here, so
// the payment provider can be swapped without touching payroll. Two providers:
//   demo    built in, no account needed. Nothing leaves ShiftDesk: bank details are typed into a form, and bank checks,
//           payments and failures are simulated.
//   stripe  Stripe Connect in TEST MODE (keys that start with sk_test_ or rk_test_). Live keys are refused on purpose.
//           Each person gets a Stripe Express account and enters their own bank details on Stripe's pages (ShiftDesk never
//           sees them). Paying = a transfer from the platform's Stripe balance to the person's account, then a payout
//           from there to their bank. If the bank payout fails, the transfer is reversed so the money comes back.
// What a provider can do is told by payoutConfig(): taxes = it calculates tax withholding (calculateTaxes); scheduled = it takes
// a payment before the pay day and pays it on that day. Without them, tax lines are entered by hand and pay waits for the pay day.
// Choose with PAYOUT_PROVIDER (default: demo). Settings are read on every call, so tests can change them.
import crypto from 'node:crypto';
import { estimateTaxes } from './payroll-tax.js';

export class ProviderError extends Error {
  constructor(message, { status = 502, retryable = false } = {}) { super(message); this.status = status; this.retryable = retryable; }
}

const env = (k, d = '') => (process.env[k] ?? d).trim();
/** US bank routing number (9 digits with the ABA check digit). */
const isRouting = (v) => /^\d{9}$/.test(v) && [3, 7, 1, 3, 7, 1, 3, 7, 1].reduce((a, w, i) => a + w * Number(v[i]), 0) % 10 === 0;

/** Which provider is in use and whether it can be used right now. Safe to show to anyone who handles pay (no secrets). */
export function payoutConfig() {
  const name = env('PAYOUT_PROVIDER', 'demo').toLowerCase();
  if (name === 'stripe') {
    const key = env('STRIPE_SECRET_KEY');
    let problem = null;
    if (!key) problem = 'Stripe is chosen but STRIPE_SECRET_KEY is missing.';
    else if (!/^(sk|rk)_test_/.test(key)) problem = 'Only Stripe test keys (sk_test_... or rk_test_...) are allowed. Live payouts are switched off in this version.';
    return { provider: 'stripe', label: 'Stripe (test mode)', test: true, ready: !problem, problem, currency: 'USD', onboarding: 'hosted', webhooks: !!env('STRIPE_WEBHOOK_SECRET'), taxes: false, scheduled: false };
  }
  if (name !== 'demo') return { provider: name, label: name, test: true, ready: false, problem: `Unknown PAYOUT_PROVIDER "${name}". Use demo or stripe.`, currency: 'USD', onboarding: 'form', taxes: false, scheduled: false };
  return { provider: 'demo', label: 'Demo payments (simulated)', test: true, ready: true, problem: null, currency: 'USD', onboarding: 'form', webhooks: !!env('PAYROLL_WEBHOOK_SECRET'), taxes: true, scheduled: true };
}
function ready() { const c = payoutConfig(); if (!c.ready) throw new ProviderError(c.problem, { status: 503 }); return c; }

/** Demo provider only: checks and tidies bank details typed in by a person. Returns the clean values or an error message. */
export function cleanBankInput(body) {
  const holder = String(body.holder_name ?? '').trim().replace(/\s+/g, ' ');
  const number = String(body.account_number ?? '').replace(/[\s-]/g, '');
  const code = String(body.bank_code ?? '').replace(/\s/g, '').toUpperCase();
  if (holder.length < 2 || holder.length > 80) return { error: 'Enter the account holder name as the bank has it' };
  if (!/^\d{4,17}$/.test(number)) return { error: 'The account number must be 4 to 17 digits (a US bank account)' };
  if (!isRouting(code)) return { error: 'Enter a valid 9-digit US routing number' };
  return { holder_name: holder, account_number: number, bank_code: code, account_last4: number.slice(-4) };
}

// ------------------------------------------------------------------ demo provider
// Test accounts: an account number ending in 9999 fails the bank check; 0000 makes the payment fail; 1111 makes it
// bounce back (returned) after being paid. Every other account works. A payment takes about 4 seconds to arrive.
const DEMO_DELAY = () => Number(env('DEMO_PAYOUT_DELAY_MS', '4000'));
const rid = (n = 12) => crypto.randomBytes(n).toString('hex').slice(0, n);
const demo = {
  async createRecipient({ account_last4 }) { return { contact_id: `demo_cont_${rid()}`, fund_account_id: `demo_fa_${account_last4}_${rid()}` }; },
  async accountStatus({ fund_account_id, holder_name }) {
    if (/^demo_fa_9999_/.test(fund_account_id)) return { status: 'failed', note: 'The bank says this account does not exist' };
    return { status: 'verified', registered_name: holder_name.toUpperCase(), note: 'Account is active' };
  },
  async createPayout({ fund_account_id, amount_cents, pay_date }) {
    const last4 = /^demo_fa_(\w{4})_/.exec(fund_account_id)?.[1] || '';
    const outcome = last4 === '0000' ? 'f' : last4 === '1111' ? 'r' : 'p';
    // a later pay date: the payment is scheduled and starts that day
    const start = Math.max(Date.now(), pay_date ? Date.parse(`${pay_date}T12:00:00Z`) : 0); const later = start > Date.now() && pay_date > new Date().toISOString().slice(0, 10);
    return { provider_payout_id: `demo_pout_${outcome}${(later ? start : Date.now()).toString(36)}_${rid(8)}`, provider_status: later ? 'scheduled' : 'processing', status: 'processing', provider_amount: amount_cents, provider_currency: 'USD' };
  },
  async fetchPayout(id) {
    const m = /^demo_pout_([fpr])([0-9a-z]+)_/.exec(id);
    if (!m) throw new ProviderError('Unknown demo payout');
    if (parseInt(m[2], 36) > Date.now()) return { provider_status: 'scheduled', status: 'processing' };
    if (Date.now() - parseInt(m[2], 36) < DEMO_DELAY()) return { provider_status: 'processing', status: 'processing' };
    const ref = `DEMO${parseInt(crypto.createHash('sha256').update(id).digest('hex').slice(0, 10), 16).toString().padStart(12, '0').slice(0, 12)}`;
    if (m[1] === 'f') return { provider_status: 'failed', status: 'failed', failure_reason: 'The bank rejected the transfer (demo)' };
    if (m[1] === 'r') return { provider_status: 'returned', status: 'reversed', bank_reference: ref, failure_reason: 'The bank returned the money (demo)' };
    return { provider_status: 'paid', status: 'processed', bank_reference: ref };
  },
};

// ------------------------------------------------------------------ Stripe Connect (test mode)
const STRIPE_BASE = 'https://api.stripe.com';
const STRIPE_VERSION = '2024-06-20';
/** Stripe's form encoding: { a: { b: 1 } } -> a[b]=1 */
function formEncode(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') formEncode(v, key, out); else out.append(key, String(v));
  }
  return out;
}
async function stripe(method, url, body, { account, idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${env('STRIPE_SECRET_KEY')}`, 'Stripe-Version': STRIPE_VERSION };
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (account) headers['Stripe-Account'] = account;
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let res;
  try { res = await fetch(STRIPE_BASE + url, { method, headers, body: body ? formEncode(body).toString() : undefined, signal: AbortSignal.timeout(15000) }); }
  catch (e) { throw new ProviderError(`Stripe could not be reached (${e.name === 'TimeoutError' ? 'no answer in 15 s' : e.message}). Nothing was lost: check the status again shortly.`, { retryable: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error || {};
    const msg = e.code === 'balance_insufficient' ? 'The platform\'s Stripe balance is too low for this payment. In test mode, add test funds first (npm run stripe:test-funds).'
      : `Stripe: ${e.message || `answered ${res.status}`}`;
    // 409 (idempotency conflict), 429 (rate limit) and 5xx: not decided, the same request may be sent again
    throw new ProviderError(msg, { status: res.status >= 500 ? 502 : 400, retryable: res.status >= 500 || res.status === 429 || res.status === 409 || e.type === 'api_error' });
  }
  return data;
}
const STRIPE_PAYOUT = { paid: 'processed', failed: 'failed', canceled: 'cancelled' };
const stripePayoutResult = (po) => ({ provider_status: po.status, status: STRIPE_PAYOUT[po.status] || 'processing',
  bank_reference: po.trace_id?.status === 'supported' ? po.trace_id.value : null, failure_reason: po.failure_message || null });
/** What Stripe says about a person's account, in our terms (verified = Stripe can send money to their bank). */
function stripeAccountStatus(acct) {
  const bank = acct.external_accounts?.data?.find((x) => x.object === 'bank_account') || acct.external_accounts?.data?.[0];
  const bankInfo = bank ? { account_last4: bank.last4, bank_code: bank.routing_number || bank.bank_name || '', holder_name: bank.account_holder_name || null, registered_name: bank.bank_name || null } : {};
  const reason = acct.requirements?.disabled_reason || '';
  if (reason.startsWith('rejected')) return { status: 'failed', note: 'Stripe could not approve this account', ...bankInfo };
  if (acct.payouts_enabled && acct.capabilities?.transfers === 'active') return { status: 'verified', note: 'Ready to receive pay', ...bankInfo };
  if (!acct.details_submitted) return { status: 'unverified', note: 'The Stripe set-up is not finished', ...bankInfo };
  if (acct.requirements?.currently_due?.length) return { status: 'unverified', note: 'Stripe needs more details', ...bankInfo };
  return { status: 'verifying', note: 'Stripe is checking the details', ...bankInfo };
}
/** Our payout reference at Stripe: the person's account, the transfer and the bank payout. */
const ref = (meta) => (typeof meta === 'string' ? JSON.parse(meta || '{}') : meta || {});
const stripeImpl = {
  /** Creates the person's Stripe account (first time only) and a one-time link to Stripe's set-up pages. */
  async startOnboarding({ account_id, name, email, reference, return_url, refresh_url }) {
    let id = account_id;
    if (!id) {
      const a = await stripe('POST', '/v1/accounts', { type: 'express', country: 'US', business_type: 'individual', ...(email ? { email } : {}),
        capabilities: { transfers: { requested: true } }, business_profile: { product_description: 'Hotel staff wages paid through ShiftDesk' },
        settings: { payouts: { schedule: { interval: 'manual' } } }, metadata: { shiftdesk_staff: reference, name: name.slice(0, 100) } },
      { idempotencyKey: `acct-${reference}-${crypto.randomUUID()}` });
      id = a.id;
    }
    const link = await stripe('POST', '/v1/account_links', { account: id, type: 'account_onboarding', return_url, refresh_url });
    return { fund_account_id: id, url: link.url };
  },
  async accountStatus({ fund_account_id }) { return stripeAccountStatus(await stripe('GET', `/v1/accounts/${encodeURIComponent(fund_account_id)}`)); },
  /** A link to the person's own Stripe Express dashboard (to change their bank account). */
  async dashboardLink({ fund_account_id }) { return (await stripe('POST', `/v1/accounts/${encodeURIComponent(fund_account_id)}/login_links`, {})).url; },
  async createPayout({ fund_account_id, amount_cents, reference, note, idempotency_key }) {
    const tr = await stripe('POST', '/v1/transfers', { amount: amount_cents, currency: 'usd', destination: fund_account_id, transfer_group: reference,
      description: `${reference} ${note}`.slice(0, 200), metadata: { shiftdesk_payout: reference } }, { idempotencyKey: `${idempotency_key}-transfer` });
    let po;
    try {
      po = await stripe('POST', '/v1/payouts', { amount: amount_cents, currency: 'usd', description: `${reference} ${note}`.slice(0, 200),
        statement_descriptor: 'SHIFTDESK PAY', metadata: { shiftdesk_payout: reference, transfer: tr.id } },
      { account: fund_account_id, idempotencyKey: `${idempotency_key}-payout` });
    } catch (e) {
      // the bank payout was refused: take the money back from the person's Stripe balance, then report the failure
      if (e instanceof ProviderError && !e.retryable) await stripe('POST', `/v1/transfers/${tr.id}/reversals`, {}, { idempotencyKey: `${idempotency_key}-reversal` }).catch(() => {});
      throw e;
    }
    return { provider_payout_id: po.id, provider_meta: JSON.stringify({ account: fund_account_id, transfer: tr.id }), provider_amount: po.amount, provider_currency: 'USD', ...stripePayoutResult(po) };
  },
  async fetchPayout(id, meta) {
    const m = ref(meta);
    const r = stripePayoutResult(await stripe('GET', `/v1/payouts/${encodeURIComponent(id)}`, null, { account: m.account }));
    if (r.status === 'failed' || r.status === 'cancelled') await stripeImpl.recover(m);
    return r;
  },
  /** Money that did not reach the bank goes back to the platform, so it can be sent again without paying twice. */
  async recover(meta) {
    const m = ref(meta);
    if (m.transfer) await stripe('POST', `/v1/transfers/${m.transfer}/reversals`, {}, { idempotencyKey: `reverse-${m.transfer}` }).catch(() => {});
  },
};

const impl = () => (ready().provider === 'stripe' ? stripeImpl : demo);
/** Demo only: saves a typed-in bank account. */
export const createRecipient = (r) => { if (ready().provider !== 'demo') throw new ProviderError('Bank details are entered on Stripe\'s own pages', { status: 400 }); return demo.createRecipient(r); };
/** Stripe only: the person's set-up link. */
export const startOnboarding = (o) => { if (ready().provider !== 'stripe') throw new ProviderError('Not used by this provider', { status: 400 }); return stripeImpl.startOnboarding(o); };
export const dashboardLink = (a) => { if (ready().provider !== 'stripe') throw new ProviderError('Not used by this provider', { status: 400 }); return stripeImpl.dashboardLink(a); };
/** Checks whether money can be sent to the account. Returns { status: verified|verifying|unverified|failed, note, ... }. */
export const accountStatus = (a) => impl().accountStatus(a);
/** Sends one payout. The same idempotency key always means the same payout, so calling again after a time-out is safe. */
export const createPayout = (p) => impl().createPayout(p);
export const fetchPayout = (id, meta) => impl().fetchPayout(id, meta);
export const recoverFunds = (meta) => (ready().provider === 'stripe' ? stripeImpl.recover(meta) : null);

/**
 * Tax withholding for several people at once, or null when this provider does not calculate taxes.
 * list: [{ gross_cents, ytd_gross_cents, periods, pay_date, state, city, profile }]; answers in the same order: { lines: [{ code, label, amount_cents }], notes, ... }.
 */
export async function calculateTaxes(list) {
  const c = payoutConfig();
  if (!c.ready || !c.taxes) return null;
  return list.map((x) => ({ ...estimateTaxes(x), provider: c.label }));
}

// ------------------------------------------------------------------ webhooks
/**
 * True when the body was signed with the provider's webhook secret in the last 5 minutes (header: t=...,v1=...).
 * stripe: STRIPE_WEBHOOK_SECRET. demo: PAYROLL_WEBHOOK_SECRET (off unless it is set).
 */
export function verifyWebhook(raw, header, now = Date.now()) {
  const secret = env(payoutConfig().provider === 'stripe' ? 'STRIPE_WEBHOOK_SECRET' : 'PAYROLL_WEBHOOK_SECRET');
  if (!secret || typeof header !== 'string') return false;
  const parts = header.split(',').map((p) => p.split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300) return false;
  const want = crypto.createHmac('sha256', secret).update(`${t}.`).update(raw).digest();
  return parts.filter(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/i.test(v || '')).some(([, v]) => crypto.timingSafeEqual(want, Buffer.from(v, 'hex')));
}
const DEMO_STATUS = { paid: 'processed', failed: 'failed', returned: 'reversed', processing: 'processing' };
/** What an event says, in our terms: a payment update, an account update, or nothing we use. */
export function readWebhook(evt) {
  if (payoutConfig().provider === 'demo') {
    // { id, type: 'payment.updated', data: { id, status: paid|failed|returned|processing, trace_number, failure_reason } }
    const d = evt?.data;
    if (evt?.type !== 'payment.updated' || !Object.hasOwn(DEMO_STATUS, String(d?.status))) return { kind: 'other' };
    return { kind: 'payout', id: String(d.id), provider_status: d.status, status: DEMO_STATUS[d.status], bank_reference: d.trace_number ? String(d.trace_number).slice(0, 60) : null, failure_reason: d.failure_reason ? String(d.failure_reason).slice(0, 200) : null };
  }
  const o = evt?.data?.object;
  if (!o) return { kind: 'other' };
  if (o.object === 'payout' && String(evt.type).startsWith('payout.')) return { kind: 'payout', id: o.id, account: evt.account || null, ...stripePayoutResult(o) };
  if (o.object === 'account' && evt.type === 'account.updated') return { kind: 'account', id: o.id, ...stripeAccountStatus(o) };
  return { kind: 'other' };
}
