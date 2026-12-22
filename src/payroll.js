// Pay calculation for one pay period (weekly, every two weeks, twice a month or monthly). Pure functions: everything comes in as plain data (punches, rates, leave, pay items, the hotel's
// payroll rules), so the same input always gives the same payslip. Money is whole US cents; time is whole minutes.
//
//   Regular pay  = regular hours x the hourly rate in force that day
//   Overtime pay = overtime hours x the separate overtime rate in force that day
//   Gross        = regular + overtime + paid leave + allowances, bonuses and other earnings
//   Net          = gross - deductions (fixed amounts, or a percentage of gross)
//
// Overtime: hours above the weekly limit (default 40, as under the US FLSA), counted per workweek. A week that starts in the
// previous pay period still counts its earlier days towards the limit, but only days inside the period are paid here.
//
// Pay periods. How often people must be paid depends on the state (see STATE_PAY_RULES), so each hotel chooses a schedule
// per group. A period's id says which schedule it belongs to, and always starts with the year and month it starts in:
//   monthly      2026-11        (1st to the last day)
//   semimonthly  2026-11-H1     (1st to 15th), 2026-11-H2 (16th to the last day)
//   weekly       2026-11-01w    (7 days from the start of the workweek)
//   biweekly     2026-11-01b    (14 days, counted from biweekly_anchor) An optional
// daily limit (e.g. 8 hours, as in California) turns longer days into overtime first.
import { buildShifts, addDays, weekdayOf, worksOn } from './time.js';
import { BREAK_REASONS, LEAVE_TYPES } from './db.js';

export const FREQUENCIES = ['weekly', 'biweekly', 'semimonthly', 'monthly'];
export const FREQUENCY_TEXT = { weekly: 'Weekly', biweekly: 'Every two weeks', semimonthly: 'Twice a month', monthly: 'Monthly' };
export const PER_YEAR = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };
export const DEFAULT_POLICY = {
  state: '',                     // US state of the hotel (two letters); decides the default pay schedule
  employee_frequency: 'monthly', // how often employees are paid (set by the manager)
  manager_frequency: 'monthly',  // how often managers are paid (set by the owner)
  employee_payday: 5,            // monthly schedule: day of the following month employees are paid (0 = last day)
  manager_payday: 5,             // the same for managers (set by the owner)
  employee_pay_lag_days: 6,      // other schedules: days after the period ends that pay is sent
  manager_pay_lag_days: 6,
  biweekly_anchor: '2023-01-01', // a day a two-week period starts on (moved to the start of its workweek)
  paid_breaks: ['Tea/Coffee', 'Medical'], // break types that are paid
  short_break_paid_minutes: 20,  // breaks this short are paid whatever the type (US rule of thumb: rest breaks under 20 minutes)
  overtime_weekly_hours: 40,
  overtime_daily_hours: 0,       // 0 = no daily limit
  week_starts: 0,                // 0 = Sunday
  paid_leave_types: ['Annual', 'Sick'],
  leave_hours_per_day: 8,
  manager_pay_limit: 5000,       // dollars: a manager cannot authorize more than this for one person at a time; the owner does (set by the owner)
};

// ------------------------------------------------------------------ state pay frequency
// The least frequent schedule a state allows for hotel staff, from the US Department of Labor's "State Payday Requirements"
// (dol.gov/agencies/whd/state/payday, revised January 1, 2023). employees: hourly, non-exempt staff; managers: salaried
// executive staff where the state lets them be paid less often. Where the law depends on the job or allows exceptions,
// the stricter choice is used and the note says so. Paying more often than this is always allowed. Check current state law.
const R = (employees, managers = employees, note = '') => ({ employees, managers, note });
export const STATE_PAY_RULES = {
  AL: R('monthly', 'monthly', 'No state payday rule.'), AK: R('monthly'), AZ: R('semimonthly', 'semimonthly', 'Two or more paydays a month, no more than 16 days apart.'),
  AR: R('semimonthly'), CA: R('semimonthly', 'monthly', 'Most hourly staff at least twice a month; exempt executive, administrative and professional staff may be paid monthly.'),
  CO: R('monthly'), CT: R('weekly', 'weekly', 'Weekly unless the Labor Commissioner approves longer periods (up to monthly).'), DE: R('monthly'),
  DC: R('semimonthly'), FL: R('monthly', 'monthly', 'No state payday rule.'), GA: R('semimonthly'),
  HI: R('semimonthly', 'semimonthly', 'Twice a month; employees may elect monthly pay under a special procedure.'), ID: R('monthly'),
  IL: R('semimonthly', 'monthly', 'Executive, administrative and professional staff may be paid monthly.'), IN: R('semimonthly'), IA: R('monthly'), KS: R('monthly'),
  KY: R('semimonthly'), LA: R('monthly', 'monthly', 'The twice-a-month rule covers only some industries (not hotels).'), ME: R('semimonthly', 'semimonthly', 'Regular intervals of no more than 16 days.'),
  MD: R('semimonthly'), MA: R('biweekly', 'semimonthly', 'Hourly staff weekly or every two weeks; salaried staff twice a month (monthly if they agree).'),
  MI: R('semimonthly', 'semimonthly', 'Depends on the job; twice a month is the safe choice.'), MN: R('monthly', 'monthly', 'At least every 31 days.'),
  MS: R('monthly', 'monthly', 'The twice-a-month rule covers only some industries (not hotels).'), MO: R('semimonthly'),
  MT: R('semimonthly', 'semimonthly', 'Twice a month is presumed when no pay period is set.'), NE: R('monthly', 'monthly', 'The employer sets the payday.'),
  NV: R('semimonthly', 'monthly', 'Executive, administrative and professional staff may be paid monthly.'),
  NH: R('biweekly', 'biweekly', 'Weekly or every two weeks; less often only with written permission from the state.'),
  NJ: R('semimonthly', 'monthly', 'Executive and supervisory staff may be paid monthly.'), NM: R('semimonthly', 'monthly', 'Executive, administrative and professional staff may be paid monthly.'),
  NY: R('weekly', 'semimonthly', 'Manual workers (housekeeping, maintenance, kitchen) weekly unless the state approves otherwise; clerical and other staff twice a month.'),
  NC: R('monthly'), ND: R('monthly'), OH: R('semimonthly'), OK: R('semimonthly'), OR: R('monthly'), PA: R('monthly', 'monthly', 'Regular paydays; no set frequency.'),
  RI: R('weekly', 'weekly', 'Most employers weekly; never less than twice a month even with state approval.'), SC: R('monthly'), SD: R('monthly'), TN: R('semimonthly'),
  TX: R('semimonthly', 'monthly', 'Non-exempt staff at least twice a month; FLSA-exempt staff at least monthly.'),
  UT: R('semimonthly', 'semimonthly', 'Staff on a yearly salary may be paid monthly.'), VT: R('weekly', 'weekly', 'Weekly; every two weeks or twice a month after written notice.'),
  VA: R('semimonthly', 'monthly', 'Hourly staff every two weeks or twice a month; salaried staff monthly.'), WA: R('monthly'), WV: R('biweekly'), WI: R('monthly'), WY: R('semimonthly'),
};
export const STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
export const STATE_SOURCE = 'US Department of Labor, State Payday Requirements (revised January 1, 2023)';
/** The state in a hotel's city or address, e.g. "Miami, FL" -> "FL". */
export function stateFrom(...texts) {
  for (const t of texts) { const m = /(?:,|\s)\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/.exec(String(t || '').trim()); if (m && STATE_PAY_RULES[m[1]]) return m[1]; }
  return '';
}
/** The schedule a hotel starts with: what its state requires (twice a month when the state is not known). */
export function defaultFrequencies(state) {
  const r = STATE_PAY_RULES[state];
  return r ? { employee_frequency: r.employees, manager_frequency: r.managers } : { employee_frequency: 'semimonthly', manager_frequency: 'semimonthly' };
}
/** null if the schedule meets the state's rule; otherwise what the state asks for. grp: employee | manager */
export function frequencyProblem(state, grp, frequency) {
  const r = STATE_PAY_RULES[state];
  if (!r) return null;
  const need = grp === 'manager' ? r.managers : r.employees;
  return PER_YEAR[frequency] >= PER_YEAR[need] ? null : { state, required: need, required_text: FREQUENCY_TEXT[need], note: r.note, source: STATE_SOURCE };
}

/** Checks payroll rules sent by a payer. Returns { value } or { error }. Fields left out keep their current value. */
export function cleanPolicy(body, current = DEFAULT_POLICY, { owner = false } = {}) {
  const v = { ...DEFAULT_POLICY, ...current };
  const int = (k, lo, hi, label) => {
    if (body[k] === undefined) return null;
    const n = Number(body[k]);
    if (!Number.isInteger(n) || n < lo || n > hi) return `${label} must be a whole number from ${lo} to ${hi}`;
    v[k] = n; return null;
  };
  const list = (k, allowed, label) => {
    if (body[k] === undefined) return null;
    if (!Array.isArray(body[k]) || body[k].some((x) => !allowed.includes(x))) return `${label}: choose from ${allowed.join(', ')}`;
    v[k] = [...new Set(body[k])]; return null;
  };
  if ((body.manager_payday !== undefined || body.manager_frequency !== undefined || body.manager_pay_lag_days !== undefined) && !owner) return { error: "Only the owner sets when managers are paid" };
  if (body.manager_pay_limit !== undefined && !owner) return { error: 'Only the owner sets how much a manager can authorize' };
  for (const k of ['employee_frequency', 'manager_frequency']) {
    if (body[k] === undefined) continue;
    if (!FREQUENCIES.includes(body[k])) return { error: 'Choose weekly, every two weeks, twice a month or monthly' };
    v[k] = body[k];
  }
  if (body.state !== undefined) {
    if (body.state !== '' && !STATE_PAY_RULES[body.state]) return { error: 'Choose the US state the hotel is in' };
    v.state = body.state;
  }
  if (body.biweekly_anchor !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.biweekly_anchor)) || Number.isNaN(Date.parse(`${body.biweekly_anchor}T12:00:00Z`))) return { error: 'Choose a day a two-week pay period starts on' };
    v.biweekly_anchor = body.biweekly_anchor;
  }
  const err = int('employee_payday', 0, 28, 'Employee pay day') || int('manager_payday', 0, 28, 'Manager pay day')
    || int('short_break_paid_minutes', 0, 60, 'Short paid breaks') || int('overtime_weekly_hours', 1, 80, 'Weekly overtime limit')
    || int('overtime_daily_hours', 0, 24, 'Daily overtime limit') || int('week_starts', 0, 6, 'First day of the workweek')
    || int('leave_hours_per_day', 0, 24, 'Paid leave hours per day')
    || int('employee_pay_lag_days', 1, 20, 'Days until employees are paid') || int('manager_pay_lag_days', 1, 20, 'Days until managers are paid')
    || int('manager_pay_limit', 0, 50000, 'The most a manager can authorize for one person')
    || list('paid_breaks', BREAK_REASONS, 'Paid breaks') || list('paid_leave_types', LEAVE_TYPES.filter((t) => t !== 'Unpaid'), 'Paid leave');
  return err ? { error: err } : { value: v };
}

// ------------------------------------------------------------------ dates
const pad = (n) => String(n).padStart(2, '0');
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const validDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
const dayNumber = (d) => Math.round(Date.parse(`${d}T12:00:00Z`) / 86400000);
/** A pay period id -> { frequency, first, last }, or null if it is not one. */
export function parsePeriod(id) {
  const s = String(id ?? '');
  let m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(s);
  if (m) return { frequency: 'monthly', first: `${s}-01`, last: `${s}-${pad(daysInMonth(+m[1], +m[2]))}` };
  m = /^((\d{4})-(0[1-9]|1[0-2]))-H([12])$/.exec(s);
  if (m) return { frequency: 'semimonthly', first: `${m[1]}-${m[4] === '1' ? '01' : '16'}`, last: `${m[1]}-${m[4] === '1' ? '15' : pad(daysInMonth(+m[2], +m[3]))}` };
  m = /^(\d{4}-\d{2}-\d{2})([wb])$/.exec(s);
  if (m && validDay(m[1])) return { frequency: m[2] === 'w' ? 'weekly' : 'biweekly', first: m[1], last: addDays(m[1], m[2] === 'w' ? 6 : 13) };
  return null;
}
/** First and last day of a pay period. */
export function periodBounds(period) {
  const p = parsePeriod(period);
  if (!p) throw new Error(`Not a pay period: ${period}`);
  return { first: p.first, last: p.last };
}
/** The pay period of a schedule that a day falls in. */
export function periodFor(date, frequency, policy = DEFAULT_POLICY) {
  const P = { ...DEFAULT_POLICY, ...policy };
  if (frequency === 'monthly') return date.slice(0, 7);
  if (frequency === 'semimonthly') return `${date.slice(0, 7)}-H${Number(date.slice(8, 10)) <= 15 ? 1 : 2}`;
  if (frequency === 'weekly') return `${weekStartOf(date, P.week_starts)}w`;
  const anchor = weekStartOf(P.biweekly_anchor || DEFAULT_POLICY.biweekly_anchor, P.week_starts);
  const n = Math.floor((dayNumber(date) - dayNumber(anchor)) / 14);
  return `${addDays(anchor, n * 14)}b`;
}
/** Is this id a period of the hotel's schedule (and not, say, a week that does not start on the workweek's first day)? */
export const isPeriodOf = (id, frequency, policy) => { const p = parsePeriod(id); return !!p && p.frequency === frequency && periodFor(p.first, frequency, policy) === id; };
export const nextPeriodOf = (id, policy) => { const p = parsePeriod(id); return periodFor(addDays(p.last, 1), p.frequency, policy); };
export const prevPeriodOf = (id, policy) => { const p = parsePeriod(id); return periodFor(addDays(p.first, -1), p.frequency, policy); };
/** The month after a YYYY-MM month. */
export const nextPeriod = (period) => { const [y, m] = period.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "November 2026", "Nov 1 – 15, 2026", "Oct 26 – Nov 8, 2026", "Dec 28, 2026 – Jan 10, 2027". */
export function periodLabel(id, dash = '–') {
  const p = parsePeriod(id);
  if (!p) return String(id ?? '');
  const [y1, m1, d1] = p.first.split('-').map(Number); const [y2, m2, d2] = p.last.split('-').map(Number);
  if (p.frequency === 'monthly') return `${MONTH[m1 - 1]} ${y1}`;
  if (y1 !== y2) return `${MON[m1 - 1]} ${d1}, ${y1} ${dash} ${MON[m2 - 1]} ${d2}, ${y2}`;
  if (m1 !== m2) return `${MON[m1 - 1]} ${d1} ${dash} ${MON[m2 - 1]} ${d2}, ${y1}`;
  return `${MON[m1 - 1]} ${d1} ${dash} ${d2}, ${y1}`;
}
/** US federal holidays of a year, on the day they are observed (Saturday -> Friday, Sunday -> Monday). */
export function usHolidays(year) {
  const nth = (m, wd, n) => { const first = weekdayOf(`${year}-${pad(m)}-01`); return `${year}-${pad(m)}-${pad(1 + ((wd - first + 7) % 7) + (n - 1) * 7)}`; };
  const last = (m, wd) => { const d = daysInMonth(year, m); const lw = weekdayOf(`${year}-${pad(m)}-${pad(d)}`); return `${year}-${pad(m)}-${pad(d - ((lw - wd + 7) % 7))}`; };
  const fixed = (m, d) => { const s = `${year}-${pad(m)}-${pad(d)}`; const w = weekdayOf(s); return w === 6 ? addDays(s, -1) : w === 0 ? addDays(s, 1) : s; };
  return new Set([fixed(1, 1), nth(1, 1, 3), nth(2, 1, 3), last(5, 1), fixed(6, 19), fixed(7, 4), nth(9, 1, 1), nth(10, 1, 2), fixed(11, 11), nth(11, 4, 4), fixed(12, 25)]);
}
export const isBankDay = (d) => { const w = weekdayOf(d); return w !== 0 && w !== 6 && !usHolidays(Number(d.slice(0, 4))).has(d); };
/**
 * When a period's pay is sent. Monthly: the pay day of the next month (0 = its last day). Other schedules: a number of days
 * after the period ends. A weekend or holiday moves it to the bank day before (but never back into the period itself:
 * then to the next bank day). The second argument is the pay day (monthly) or a { payday, lag } pair.
 */
export function payoutDate(period, payday) {
  const p = parsePeriod(period);
  const { payday: day, lag } = typeof payday === 'object' ? payday : { payday, lag: DEFAULT_POLICY.employee_pay_lag_days };
  let d;
  if (p.frequency === 'monthly') {
    const np = nextPeriod(period); const [y, m] = np.split('-').map(Number);
    d = `${np}-${pad(day === 0 ? daysInMonth(y, m) : Math.min(day, daysInMonth(y, m)))}`;
  } else d = addDays(p.last, lag);
  let back = d;
  while (!isBankDay(back)) back = addDays(back, -1);
  if (back > p.last) return back;
  while (!isBankDay(d)) d = addDays(d, 1);
  return d;
}
/** The pay date rules of one group, for payoutDate. */
export const payTiming = (policy, grp) => { const P = { ...DEFAULT_POLICY, ...policy }; return { payday: P[`${grp}_payday`], lag: P[`${grp}_pay_lag_days`] }; };

// ------------------------------------------------------------------ calculation
/** The rate in force on a date: the newest one that started on or before it. rates: [{ effective_from, hourly_cents, overtime_cents }] */
export function rateOn(rates, date) {
  let best = null;
  for (const r of rates) if (r.effective_from <= date && (!best || r.effective_from > best.effective_from)) best = r;
  return best;
}
/** Is a break of this type and length paid? Used by payroll and by the attendance reports, so both always agree. */
export const isPaidBreak = (reason, minutes, policy = DEFAULT_POLICY) => policy.paid_breaks.includes(reason) || minutes <= policy.short_break_paid_minutes;
const weekStartOf = (date, startsOn) => addDays(date, -((weekdayOf(date) - startsOn + 7) % 7));
const centsFor = (minutes, rateCents) => Math.round((minutes * rateCents) / 60);
/**
 * Is a pay item in force for this pay period? Items run from one pay period to another (both may be months or periods of
 * any schedule); a period is in when it starts inside that range. Amounts are per pay period.
 */
export function itemIn(it, period) {
  const start = periodBounds(period).first;
  const from = parsePeriod(it.period_from); const to = it.period_to ? parsePeriod(it.period_to) : null;
  return !!from && from.first <= start && (!to || to.last >= start);
}

/**
 * One person's pay for one pay period.
 * events: their punches (in, break_start, break_end, out) sorted by time, from at least the start of the first workweek
 *   to a day after the month (so overnight shifts are complete). leave: Map date -> { type, status }.
 * items: [{ type: earning|deduction, category, label, amount_cents|null, percent|null, period_from, period_to }]
 */
export function calculatePay({ period, staff, events, rates, leave = new Map(), items = [], policy = DEFAULT_POLICY, pendingCorrections = 0, now = Date.now() }) {
  const P = { ...DEFAULT_POLICY, ...policy };
  const { first, last } = periodBounds(period);
  const warnings = [];
  const from = weekStartOf(first, P.week_starts);
  // shifts that started in the first workweek or the month; each belongs to the day it started (overnight shifts too)
  const shifts = buildShifts(events, now).filter((s) => s.date >= from && s.date <= last);
  const byDay = new Map();
  for (const s of shifts) {
    const inMonth = s.date >= first; // inside the pay period
    if (s.open) { if (inMonth) warnings.push({ date: s.date, code: 'open', text: 'Still punched in: this shift is not counted until it ends' }); continue; }
    if (s.outAt == null) { if (inMonth) warnings.push({ date: s.date, code: 'missing_out', text: 'No punch-out: this shift is not paid until the attendance is corrected' }); continue; }
    const total = Math.round((s.end - s.start) / 60000);
    const breaks = s.breakList.map((b) => {
      const minutes = Math.round(b.ms / 60000);
      return { reason: b.reason, minutes, paid: isPaidBreak(b.reason, minutes, P) };
    });
    const unpaid = breaks.filter((b) => !b.paid).reduce((a, b) => a + b.minutes, 0);
    const payable = Math.max(0, total - unpaid);
    if (inMonth && total > 16 * 60) warnings.push({ date: s.date, code: 'long', text: `A shift of ${Math.round(total / 60)} hours: check the attendance` });
    const d = byDay.get(s.date) || { date: s.date, shifts: [], breaks: [], total: 0, payable: 0 };
    d.shifts.push({ in: new Date(s.start).toISOString(), out: new Date(s.end).toISOString(), minutes: total });
    d.breaks.push(...breaks); d.total += total; d.payable += payable;
    byDay.set(s.date, d);
  }
  // regular and overtime minutes, workweek by workweek
  const weekReg = new Map();
  const days = [];
  for (const d of [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    let reg = d.payable; let ot = 0;
    if (P.overtime_daily_hours > 0 && reg > P.overtime_daily_hours * 60) { ot = reg - P.overtime_daily_hours * 60; reg -= ot; }
    const wk = weekStartOf(d.date, P.week_starts); const before = weekReg.get(wk) || 0; const limit = P.overtime_weekly_hours * 60;
    if (before + reg > limit) { const extra = Math.min(reg, before + reg - limit); reg -= extra; ot += extra; }
    weekReg.set(wk, before + reg);
    if (d.date < first) continue; // only counted towards the week's limit
    const r = rateOn(rates, d.date);
    if (!r) warnings.push({ date: d.date, code: 'no_rate', text: 'No hourly rate was set for this day: it is not paid' });
    days.push({ date: d.date, shifts: d.shifts, breaks: d.breaks, worked_minutes: d.total, payable_minutes: d.payable, regular_minutes: reg, overtime_minutes: ot,
      hourly_cents: r?.hourly_cents ?? 0, overtime_cents: r?.overtime_cents ?? 0, regular_pay_cents: r ? centsFor(reg, r.hourly_cents) : 0, overtime_pay_cents: r ? centsFor(ot, r.overtime_cents) : 0 });
  }
  // leave on scheduled days with no work
  const leaveDays = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const l = leave.get(d);
    if (!l) continue;
    if (l.status !== 'approved') { warnings.push({ date: d, code: 'leave_pending', text: `${l.type} leave is still waiting for a decision` }); continue; }
    if (!worksOn(staff, d) || byDay.has(d)) continue;
    const paid = P.paid_leave_types.includes(l.type);
    const r = rateOn(rates, d);
    const minutes = paid ? P.leave_hours_per_day * 60 : 0;
    leaveDays.push({ date: d, type: l.type, paid, minutes, pay_cents: paid && r ? centsFor(minutes, r.hourly_cents) : 0 });
  }
  if (pendingCorrections) warnings.push({ date: null, code: 'corrections', text: `${pendingCorrections} attendance correction${pendingCorrections === 1 ? ' is' : 's are'} still waiting for the owner` });

  const sum = (arr, k) => arr.reduce((a, x) => a + x[k], 0);
  const t = {
    days_worked: days.length, shifts: days.reduce((a, d) => a + d.shifts.length, 0),
    worked_minutes: sum(days, 'worked_minutes'), payable_minutes: sum(days, 'payable_minutes'),
    regular_minutes: sum(days, 'regular_minutes'), overtime_minutes: sum(days, 'overtime_minutes'),
    paid_break_minutes: days.reduce((a, d) => a + d.breaks.filter((b) => b.paid).reduce((x, b) => x + b.minutes, 0), 0),
    unpaid_break_minutes: days.reduce((a, d) => a + d.breaks.filter((b) => !b.paid).reduce((x, b) => x + b.minutes, 0), 0),
    breaks: days.reduce((a, d) => a + d.breaks.length, 0),
    paid_leave_days: leaveDays.filter((l) => l.paid).length, unpaid_leave_days: leaveDays.filter((l) => !l.paid).length,
    paid_leave_minutes: sum(leaveDays, 'minutes'),
  };
  const current = rateOn(rates, last);
  const earnings = [
    { code: 'regular', label: 'Regular pay', minutes: t.regular_minutes, rate_cents: current?.hourly_cents ?? 0, amount_cents: sum(days, 'regular_pay_cents') },
    { code: 'overtime', label: 'Overtime pay', minutes: t.overtime_minutes, rate_cents: current?.overtime_cents ?? 0, amount_cents: sum(days, 'overtime_pay_cents') },
  ];
  if (t.paid_leave_days) earnings.push({ code: 'paid_leave', label: `Paid leave (${t.paid_leave_days} day${t.paid_leave_days === 1 ? '' : 's'})`, minutes: t.paid_leave_minutes, rate_cents: current?.hourly_cents ?? 0, amount_cents: sum(leaveDays, 'pay_cents') });
  const active = items.filter((it) => itemIn(it, period));
  for (const it of active.filter((x) => x.type === 'earning')) earnings.push({ code: it.category, label: it.label, amount_cents: it.amount_cents ?? 0, item_id: it.id });
  const gross = earnings.reduce((a, e) => a + e.amount_cents, 0);
  const deductions = active.filter((x) => x.type === 'deduction').map((it) => ({ code: it.category, label: it.percent != null ? `${it.label} (${it.percent}%)` : it.label,
    percent: it.percent ?? null, amount_cents: it.percent != null ? Math.round((gross * it.percent) / 100) : it.amount_cents ?? 0, item_id: it.id }));
  let ded = deductions.reduce((a, x) => a + x.amount_cents, 0);
  if (ded > gross) { warnings.push({ date: null, code: 'negative', text: 'Deductions are more than the pay: the net pay is set to $0.00' }); ded = gross; }
  return {
    period, period_start: first, period_end: last, currency: 'USD', policy: P,
    rate: current ? { hourly_cents: current.hourly_cents, overtime_cents: current.overtime_cents, effective_from: current.effective_from } : null,
    rate_changes: rates.filter((r) => r.effective_from > first && r.effective_from <= last).map((r) => ({ effective_from: r.effective_from, hourly_cents: r.hourly_cents, overtime_cents: r.overtime_cents })),
    totals: t, days, leave: leaveDays, earnings, deductions,
    gross_cents: gross, deductions_cents: ded, net_cents: gross - ded, warnings,
  };
}

/**
 * Adds the provider's tax withholding to a calculation. tax: { lines, notes, ... } from calculateTaxes, or null when the
 * provider does not calculate taxes (then the payer's own tax lines stay as they are).
 * Taxes come first; the other deductions can take at most what is left.
 */
export function applyTaxes(r, tax) {
  if (!tax) return { ...r, taxes: [], taxes_cents: 0, tax: null };
  const manual = r.deductions.filter((d) => d.code === 'tax');
  const deductions = r.deductions.filter((d) => d.code !== 'tax');
  const warnings = r.warnings.filter((w) => w.code !== 'negative');
  if (manual.length) warnings.push({ date: null, code: 'manual_tax', text: `Not used, because the payroll provider calculates the taxes: ${manual.map((m) => m.label).join(', ')}` });
  const taxes = tax.lines; const taxTotal = taxes.reduce((a, x) => a + x.amount_cents, 0);
  let other = deductions.reduce((a, x) => a + x.amount_cents, 0);
  if (taxTotal + other > r.gross_cents) { warnings.push({ date: null, code: 'negative', text: 'Taxes and deductions are more than the pay: the net pay is set to $0.00' }); other = r.gross_cents - taxTotal; }
  const { lines, ...info } = tax;
  return { ...r, warnings, deductions, taxes, taxes_cents: taxTotal, tax: info, deductions_cents: taxTotal + other, net_cents: r.gross_cents - taxTotal - other };
}
/**
 * Until when a person can send a payroll review request: the end of the day before the pay day. A statement that only became
 * ready on that day or later stays open until the payroll is authorized. Dates are YYYY-MM-DD in the hotel's time zone.
 */
export function reviewWindow(payDate, readyDate, today) {
  const until = addDays(payDate, -1);
  if (readyDate >= until) return { until: null, open: true };
  return { until, open: today <= until };
}
