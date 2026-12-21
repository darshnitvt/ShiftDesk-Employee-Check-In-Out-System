// The salary slip as a PDF, drawn from a finished payslip (its stored calculation never changes once approved).
import crypto from 'node:crypto';
import { newPage, buildPdf, fit } from './pdf.js';
import { periodLabel } from './payroll.js';

const usd = (c) => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hrs = (m) => `${(m / 60).toFixed(2)} h`;
const dateText = (ymd) => (ymd ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${ymd.slice(0, 10)}T12:00:00Z`)) : '-');
const dateTimeText = (iso, tz) => (iso ? new Intl.DateTimeFormat('en-US', { timeZone: tz || 'UTC', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso)) : '-');
/** The pay period in words (plain hyphen: the PDF font has no en dash in this writer). */
const monthText = (p) => periodLabel(p, '-');
const STATUS = { processed: 'Paid', processing: 'On its way', awaiting_authorization: 'Waiting for authorization', failed: 'Failed', reversed: 'Returned by the bank', cancelled: 'Cancelled' };

/** A short code that changes if any figure on the slip changes; printed next to the authorization. */
export const slipSeal = (s) => crypto.createHash('sha256').update(JSON.stringify([s.number, s.staff.id, s.data.gross_cents, s.data.deductions_cents, s.data.net_cents, s.approved_at, s.approved_by]))
  .digest('hex').slice(0, 12).toUpperCase();

/**
 * s: { number, version, period, status, hotel: { name, address, city, phone, timezone }, staff: { id, name, phone, address, position, department, role },
 *      reports_to, data (calculatePay result), approved_by, approved_at, payout: { status, at, reference, method, payout_ref } | null, generated_at }
 */
export function payslipPdf(s) {
  const p = newPage(); const L = 48; const R = 564; const tz = s.hotel.timezone;
  const d = s.data; const t = d.totals;
  // header
  p.box(0, 0, 612, 92, { fill: '#0f3d3e' });
  p.text(L, 40, fit(s.hotel.name, 20, 330, true), { size: 20, bold: true, color: '#ffffff' });
  p.text(L, 58, fit([s.hotel.address, s.hotel.city].filter(Boolean).join(', '), 9, 330), { size: 9, color: '#d7efe9' });
  p.text(L, 71, fit(s.hotel.phone ? `Phone ${s.hotel.phone}` : '', 9, 330), { size: 9, color: '#d7efe9' });
  p.text(R, 40, s.payout?.status === 'processed' ? 'SALARY SLIP' : 'PAY STATEMENT', { size: 16, bold: true, color: '#ffffff', align: 'right' });
  p.text(R, 58, monthText(s.period), { size: 10, color: '#d7efe9', align: 'right' });
  p.text(R, 71, `Slip ${s.number}`, { size: 9, color: '#d7efe9', align: 'right' });
  if (s.status !== 'final') { p.text(R, 84, s.status === 'draft' ? 'DRAFT - not approved yet' : 'FOR REVIEW - not approved yet', { size: 8, bold: true, color: '#ffd27a', align: 'right' }); }

  // person and period
  let y = 118;
  const pair = (x, yy, label, value, w = 240) => { p.text(x, yy, label, { size: 7.5, color: '#6b7280' }); p.text(x, yy + 12, fit(value || '-', 9.5, w), { size: 9.5 }); };
  pair(L, y, 'EMPLOYEE', s.staff.name); pair(L + 190, y, 'EMPLOYEE ID', `#${String(s.staff.id).padStart(4, '0')}`, 90); pair(L + 300, y, 'PAY PERIOD', `${dateText(d.period_start)} - ${dateText(d.period_end)}`, 220);
  y += 32;
  pair(L, y, 'DESIGNATION / DEPARTMENT', [s.staff.position, s.staff.department].filter(Boolean).join(' / ')); pair(L + 300, y, s.staff.role === 'manager' ? 'REPORTS TO (OWNER)' : 'REPORTS TO (MANAGER)', s.reports_to, 220);
  y += 32;
  pair(L, y, 'MOBILE', s.staff.phone); pair(L + 190, y, 'CURRENCY', 'USD ($)', 90); pair(L + 300, y, 'ADDRESS', s.staff.address, 216);
  y += 40;

  // rates and hours
  p.box(L, y, R - L, 58, { fill: '#f4f7f6' });
  const cols = [['Regular rate', d.rate ? `${usd(d.rate.hourly_cents)}/h` : '-'], ['Overtime rate', d.rate ? `${usd(d.rate.overtime_cents)}/h` : '-'],
    ['Regular hours', hrs(t.regular_minutes)], ['Overtime hours', hrs(t.overtime_minutes)], ['Days worked', String(t.days_worked)]];
  cols.forEach(([k, v], i) => { const x = L + 12 + i * 103; p.text(x, y + 20, k, { size: 7.5, color: '#6b7280' }); p.text(x, y + 38, v, { size: 11, bold: true }); });
  y += 72;
  const small = [`Breaks: ${t.breaks} (paid ${hrs(t.paid_break_minutes)}, unpaid ${hrs(t.unpaid_break_minutes)} not paid)`,
    `Leave: ${t.paid_leave_days} paid day(s), ${t.unpaid_leave_days} unpaid day(s)`,
    d.rate ? `Rates in force from ${dateText(d.rate.effective_from)}${d.rate_changes?.length ? ' (the rate changed during the month: each day is paid at its own rate)' : ''}` : 'No hourly rate set'];
  small.forEach((line) => { p.text(L, y, fit(line, 8.5, R - L), { size: 8.5, color: '#374151' }); y += 13; });
  y += 8;

  // earnings and deductions side by side
  const half = (R - L - 16) / 2; const xE = L; const xD = L + half + 16;
  const head = (x, label) => { p.box(x, y, half, 20, { fill: '#0f3d3e' }); p.text(x + 8, y + 14, label, { size: 9, bold: true, color: '#ffffff' }); p.text(x + half - 8, y + 14, 'Amount', { size: 9, bold: true, color: '#ffffff', align: 'right' }); };
  head(xE, 'EARNINGS'); head(xD, 'TAXES AND DEDUCTIONS');
  let yE = y + 34; let yD = y + 34;
  for (const e of d.earnings) {
    const sub = e.minutes != null ? ` - ${hrs(e.minutes)}${e.rate_cents && !d.rate_changes?.length ? ` x ${usd(e.rate_cents)}` : ''}` : '';
    p.text(xE + 8, yE, fit(`${e.label}${sub}`, 8.5, half - 90), { size: 8.5 }); p.text(xE + half - 8, yE, usd(e.amount_cents), { size: 8.5, align: 'right' });
    p.line(xE, yE + 5, xE + half, yE + 5, { color: '#e5e7eb' }); yE += 17;
  }
  const minus = [...(d.taxes || []), ...d.deductions]; // taxes first, then the other deductions
  if (!minus.length) { p.text(xD + 8, yD, 'No deductions', { size: 8.5, color: '#6b7280' }); yD += 17; }
  for (const x of minus) {
    p.text(xD + 8, yD, fit(x.label, 8.5, half - 90), { size: 8.5 }); p.text(xD + half - 8, yD, usd(x.amount_cents), { size: 8.5, align: 'right' });
    p.line(xD, yD + 5, xD + half, yD + 5, { color: '#e5e7eb' }); yD += 17;
  }
  y = Math.max(yE, yD) + 4;
  p.text(xE + 8, y, 'Gross salary', { size: 9.5, bold: true }); p.text(xE + half - 8, y, usd(d.gross_cents), { size: 9.5, bold: true, align: 'right' });
  p.text(xD + 8, y, d.tax ? 'Total taxes and deductions' : 'Total deductions', { size: 9.5, bold: true }); p.text(xD + half - 8, y, usd(d.deductions_cents), { size: 9.5, bold: true, align: 'right' });
  y += 16;
  p.box(L, y, R - L, 34, { fill: '#e6f4f1' });
  p.text(L + 12, y + 22, 'NET SALARY (USD)', { size: 11, bold: true, color: '#0f3d3e' });
  p.text(R - 12, y + 23, usd(d.net_cents), { size: 16, bold: true, color: '#0f3d3e', align: 'right' });
  y += 52;
  if (d.tax?.estimate) { p.text(L, y, fit(`Taxes are estimates from ${d.tax.provider} for testing; they are not an official tax calculation.`, 7.5, R - L), { size: 7.5, color: '#6b7280' }); y += 6; }
  if (d.deductions.some((x) => x.code === 'tax')) { p.text(L, y, fit('Tax lines are amounts set by the payer; they are not an official tax calculation.', 7.5, R - L), { size: 7.5, color: '#6b7280' }); y += 6; }
  y += 8;

  // payment
  p.text(L, y, 'PAYMENT', { size: 9, bold: true, color: '#0f3d3e' }); y += 6; p.line(L, y, R, y, { color: '#0f3d3e', width: 0.8 }); y += 16;
  const pay = s.payout;
  pair(L, y, 'STATUS', pay ? (pay.scheduled ? `Scheduled for ${dateText(pay.scheduled)}` : STATUS[pay.status] || pay.status) : s.status === 'final' ? 'Authorized, not paid yet' : 'Not approved yet', 150);
  pair(L + 160, y, 'PAYMENT DATE', pay?.at ? dateTimeText(pay.at, tz) : s.payout_date ? `Planned ${dateText(s.payout_date)}` : '-', 150);
  pair(L + 320, y, 'METHOD / PAYOUT', pay ? `${pay.method} - ${pay.payout_ref}` : '-', 196);
  if (pay?.reference) p.text(L + 320, y + 36, fit(`Bank reference ${pay.reference}`, 8.5, 196), { size: 8.5, color: '#374151' });
  y += 50;

  // authorization
  p.text(L, y, 'AUTHORIZATION', { size: 9, bold: true, color: '#0f3d3e' }); y += 6; p.line(L, y, R, y, { color: '#0f3d3e', width: 0.8 }); y += 16;
  if (s.approved_at) {
    p.text(L, y, fit(`Authorized electronically by ${s.approved_by} (${s.approved_role || (s.staff.role === 'manager' ? 'Hotel Owner' : 'Hotel Manager')}) on ${dateTimeText(s.approved_at, tz)}`, 9, R - L), { size: 9 });
    p.text(L, y + 14, `Verification code ${slipSeal(s)} - confirmed with the approver's password in ShiftDesk.`, { size: 8, color: '#6b7280' });
  } else p.text(L, y, 'Not authorized yet. Figures may still change.', { size: 9, color: '#b45309' });

  // footer
  p.line(L, 752, R, 752, { color: '#e5e7eb' });
  p.text(L, 766, fit(`Slip ${s.number} (calculation version ${s.version}) - generated ${dateTimeText(s.generated_at, tz)} by ShiftDesk`, 7.5, 380), { size: 7.5, color: '#6b7280' });
  p.text(R, 766, 'All amounts in US dollars', { size: 7.5, color: '#6b7280', align: 'right' });

  // page 2: day by day
  const pages = [p];
  let q = newPage(); let yy = 48;
  const dayHead = () => {
    q.text(L, yy, `${s.staff.name} - ${monthText(s.period)} - day by day`, { size: 12, bold: true }); yy += 22;
    q.box(L, yy - 12, R - L, 18, { fill: '#f4f7f6' });
    ['Date', 'Shifts', 'Worked', 'Unpaid breaks', 'Regular', 'Overtime', 'Pay'].forEach((h, i) => q.text([L + 6, L + 90, L + 230, L + 290, L + 370, L + 430, R - 6][i], yy, h, { size: 8, bold: true, align: i === 6 ? 'right' : 'left' }));
    yy += 18;
  };
  dayHead();
  const tm = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  for (const day of d.days) {
    if (yy > 740) { pages.push(q); q = newPage(); yy = 48; dayHead(); }
    q.text(L + 6, yy, dateText(day.date), { size: 8 });
    q.text(L + 90, yy, fit(day.shifts.map((x) => `${tm(x.in)}-${tm(x.out)}`).join(', '), 8, 135), { size: 8 });
    q.text(L + 230, yy, hrs(day.worked_minutes), { size: 8 });
    q.text(L + 290, yy, hrs(day.breaks.filter((b) => !b.paid).reduce((a, b) => a + b.minutes, 0)), { size: 8 });
    q.text(L + 370, yy, hrs(day.regular_minutes), { size: 8 }); q.text(L + 430, yy, hrs(day.overtime_minutes), { size: 8 });
    q.text(R - 6, yy, usd(day.regular_pay_cents + day.overtime_pay_cents), { size: 8, align: 'right' });
    q.line(L, yy + 5, R, yy + 5, { color: '#eef0f2' }); yy += 15;
  }
  if (!d.days.length) q.text(L + 6, yy, 'No worked shifts in this month.', { size: 8.5, color: '#6b7280' });
  pages.push(q);
  return buildPdf(pages, { title: `Salary slip ${s.number}` });
}
