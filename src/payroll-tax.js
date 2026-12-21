// Withholding ESTIMATES for the demo payroll provider. A real payroll provider calculates and files taxes itself; ShiftDesk
// only asks for the lines through calculateTaxes() in src/payouts.js, so this file is not used once a real one is connected.
// Not for paying real people: no local taxes outside New York City, no state payroll programs (e.g. California SDI, New York
// PFL), state tax uses the single filer's brackets for everyone, and every earning is treated as taxable wages.
// Sources:
//   federal 2026  IRS IR-2025-103 / Rev. Proc. 2025-32 (Tax Foundation's table for head of household)
//   federal 2027  IRS Publication 15-T (2027), annual percentage method (standard deduction = first bracket start + line 1g)
//   Social Security wage base  SSA: $184,500 (2026), $192,300 (2027)
//   states  Tax Foundation, "State Individual Income Tax Rates and Brackets, 2026" (as of January 1, 2026), single filer
import { STATE_NAMES } from './payroll.js';

export const FILING = { single: 'Single or married filing separately', married: 'Married filing jointly', head: 'Head of household' };
const RATES = [10, 12, 22, 24, 32, 35, 37];
// from: where the 12, 22, 24, 32, 35 and 37% brackets start, on income after the standard deduction
const FEDERAL = {
  2026: { ss_base: 184500, single: { std: 16100, from: [12400, 50400, 105700, 201775, 256225, 640600] }, married: { std: 32200, from: [24800, 100800, 211400, 403550, 512450, 768700] },
    head: { std: 24150, from: [17700, 67450, 105700, 201750, 256200, 640600] } },
  2027: { ss_base: 192300, single: { std: 16600, from: [12800, 52025, 109125, 208325, 264550, 661375] }, married: { std: 33200, from: [25600, 104050, 218250, 416650, 529100, 793650] },
    head: { std: 24925, from: [18250, 69650, 109100, 208300, 264550, 661350] } },
};
const YEARS = Object.keys(FEDERAL).map(Number);
const NO_TAX = ['AK', 'FL', 'NV', 'NH', 'SD', 'TN', 'TX', 'WA', 'WY'];
// state: [standard deduction, rate, from, rate, from ...]
const STATES = {
  AZ: [8350, 2.5, 0], CO: [16100, 4.4, 0], GA: [12000, 5.19, 0], ID: [16100, 5.3, 4811], IL: [0, 4.95, 0], IN: [0, 2.95, 0], IA: [16100, 3.8, 0], KY: [3360, 3.5, 0], LA: [12875, 3, 0],
  MI: [0, 4.25, 0], MS: [2300, 4, 10000], NC: [12750, 3.99, 0], OH: [0, 2.75, 26050], PA: [0, 3.07, 0], UT: [0, 4.5, 0],
  AL: [3000, 2, 0, 4, 500, 5, 3000], AR: [2470, 2, 0, 3.9, 4600],
  CA: [5540, 1, 0, 2, 11079, 4, 26264, 6, 41452, 8, 57542, 9.3, 72724, 10.3, 371479, 11.3, 445771, 12.3, 742953, 13.3, 1000000],
  CT: [0, 2, 0, 4.5, 10000, 5.5, 50000, 6, 100000, 6.5, 200000, 6.9, 250000, 6.99, 500000], DE: [3250, 2.2, 2000, 3.9, 5000, 4.8, 10000, 5.2, 20000, 5.55, 25000, 6.6, 60000],
  HI: [4400, 1.4, 0, 3.2, 9600, 5.5, 14400, 6.4, 19200, 6.8, 24000, 7.2, 36000, 7.6, 48000, 7.9, 125000, 8.25, 175000, 9, 225000, 10, 275000, 11, 325000],
  KS: [3605, 5.2, 0, 5.58, 23000], ME: [8350, 5.8, 0, 6.75, 27399, 7.15, 64849],
  MD: [3350, 2, 0, 3, 1000, 4, 2000, 4.75, 3000, 5, 100000, 5.25, 125000, 5.5, 150000, 5.75, 250000, 6.25, 500000, 6.5, 1000000], MA: [0, 5, 0, 9, 1083150],
  MN: [15300, 5.35, 0, 6.8, 33310, 7.85, 109430, 9.85, 203150], MO: [16100, 2, 1348, 2.5, 2696, 3, 4044, 3.5, 5392, 4, 6740, 4.5, 8088, 4.7, 9436], MT: [16100, 4.7, 0, 5.65, 47500],
  NE: [8850, 2.46, 0, 3.51, 4130, 4.55, 24760], NJ: [0, 1.4, 0, 1.75, 20000, 3.5, 35000, 5.53, 40000, 6.37, 75000, 8.97, 500000, 10.75, 1000000],
  NM: [16100, 1.5, 0, 3.2, 5500, 4.3, 16500, 4.7, 33500, 4.9, 66500, 5.9, 210000],
  NY: [8000, 3.9, 0, 4.4, 8500, 5.15, 11700, 5.4, 13900, 5.9, 80650, 6.85, 215400, 9.65, 1077550, 10.3, 5000000, 10.9, 25000000], ND: [16100, 1.95, 48475, 2.5, 244825],
  OK: [6350, 2.5, 3750, 3.5, 4900, 4.5, 7200], OR: [2910, 4.75, 0, 6.75, 4550, 8.75, 11400, 9.9, 125000], RI: [11200, 3.75, 0, 4.75, 82050, 5.99, 186450],
  SC: [8350, 3, 3640, 6, 18230], VT: [7650, 3.35, 0, 6.6, 49400, 7.6, 119700, 8.75, 249700], VA: [8750, 2, 0, 3, 3000, 5, 5000, 5.75, 17000],
  WV: [0, 2.22, 0, 2.96, 10000, 3.33, 25000, 4.44, 40000, 4.82, 60000], WI: [13960, 3.5, 0, 4.4, 15110, 5.3, 51950, 7.65, 332720],
  DC: [16100, 4, 0, 6, 10000, 6.5, 40000, 8.5, 60000, 9.25, 250000, 9.75, 500000, 10.75, 1000000],
};
const NYC = [8000, 3.078, 0, 3.762, 12000, 3.819, 25000, 3.876, 50000]; // city residents only

/** Tax on a yearly amount. brackets: [[percent, from], ...] in rising order. */
function progressive(amount, brackets) {
  let tax = 0;
  brackets.forEach(([pct, from], i) => { const to = brackets[i + 1]?.[1] ?? Infinity; if (amount > from) tax += ((Math.min(amount, to) - from) * pct) / 100; });
  return tax;
}
function yearlyTax([std, ...rest], annual) {
  const brackets = []; for (let i = 0; i < rest.length; i += 2) brackets.push([rest[i], rest[i + 1]]);
  return progressive(Math.max(0, annual - std), brackets);
}

const NO_W4 = { filing_status: 'single', two_jobs: 0, dependents_cents: 0, other_income_cents: 0, deductions_cents: 0, extra_cents: 0, exempt: 0, nyc_resident: 0 };
/**
 * One person's estimated withholding for one pay period.
 * gross_cents: this period's pay; ytd_gross_cents: what was already paid this year; periods: pay periods in a year;
 * pay_date: decides the tax year; profile: their Form W-4 choices (null = not given: withheld as single, as the IRS asks).
 */
export function estimateTaxes({ gross_cents, ytd_gross_cents = 0, periods, pay_date, state = '', city = '', profile = null }) {
  const w4 = { ...NO_W4, ...(profile || {}) };
  const year = Number(pay_date.slice(0, 4)); const used = Math.min(Math.max(year, YEARS[0]), YEARS.at(-1));
  const F = FEDERAL[used];
  const annual = (gross_cents / 100) * periods;
  const cents = (yearly) => Math.round((yearly / periods) * 100);
  // federal income tax: Form W-4 steps 2 to 4 (the step 2 checkbox halves the deduction and the brackets)
  const f = F[w4.filing_status] || F.single; const half = w4.two_jobs ? 2 : 1;
  const base = Math.max(0, annual + w4.other_income_cents / 100 - w4.deductions_cents / 100 - f.std / half);
  const brackets = RATES.map((r, i) => [r, i ? f.from[i - 1] / half : 0]);
  const federal = w4.exempt || !gross_cents ? 0 : cents(Math.max(0, progressive(base, brackets) - w4.dependents_cents / 100)) + w4.extra_cents;
  // Social Security stops at the yearly wage base; the extra 0.9% Medicare starts at $200,000 of wages in the year
  const ss = Math.round(Math.max(0, Math.min(gross_cents, F.ss_base * 100 - ytd_gross_cents)) * 0.062);
  const over = Math.max(0, Math.min(gross_cents, ytd_gross_cents + gross_cents - 20000000));
  const medicare = Math.round(gross_cents * 0.0145 + over * 0.009);
  const notes = [];
  const lines = [{ code: 'federal_income', label: 'Federal income tax', amount_cents: federal }, { code: 'social_security', label: 'Social Security (6.2%)', amount_cents: ss },
    { code: 'medicare', label: over ? 'Medicare (1.45% + 0.9%)' : 'Medicare (1.45%)', amount_cents: medicare }];
  if (STATES[state]) lines.push({ code: 'state_income', label: `${STATE_NAMES[state] || state} income tax`, amount_cents: cents(yearlyTax(STATES[state], annual)) });
  else if (NO_TAX.includes(state)) notes.push(`${STATE_NAMES[state] || state} has no state income tax on wages.`);
  else notes.push('The state of the hotel is not set: no state tax was calculated.');
  if (state === 'NY' && w4.nyc_resident && /new york/i.test(city)) lines.push({ code: 'local_income', label: 'New York City income tax', amount_cents: cents(yearlyTax(NYC, annual)) });
  // never withhold more than the pay itself (a large extra withholding is cut first)
  let left = gross_cents;
  for (const l of [...lines.slice(1), lines[0]]) { l.amount_cents = Math.min(l.amount_cents, left); left -= l.amount_cents; }
  if (!profile) notes.push('No Form W-4 details yet: federal tax is withheld as single.');
  if (used !== year) notes.push(`Tax tables for ${year} are not loaded: the ${used} tables were used.`);
  return { lines, notes, estimate: true, year, filing_status: w4.filing_status, exempt: !!w4.exempt, ytd_gross_cents };
}

/** Checks Form W-4 details typed into a form (dollar amounts). Returns { value } or { error }. */
export function cleanW4(b) {
  if (!Object.hasOwn(FILING, String(b.filing_status))) return { error: 'Choose the filing status from your Form W-4' };
  const value = { filing_status: b.filing_status, two_jobs: b.two_jobs ? 1 : 0, exempt: b.exempt ? 1 : 0, nyc_resident: b.nyc_resident ? 1 : 0 };
  for (const [k, label, max] of [['dependents', 'Step 3: dependents and credits', 100000], ['other_income', 'Step 4a: other income', 1000000],
    ['deductions', 'Step 4b: deductions', 1000000], ['extra', 'Step 4c: extra withholding', 10000]]) {
    const n = Number(b[k] || 0); const c = Math.round(n * 100);
    if (!Number.isFinite(n) || n < 0 || n > max || Math.abs(c - n * 100) > 1e-4) return { error: `${label} must be between $0 and $${max.toLocaleString('en-US')}` };
    value[`${k}_cents`] = c;
  }
  return { value };
}
