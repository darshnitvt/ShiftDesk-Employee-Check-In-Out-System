// Time-zone helpers. Every property has its own IANA time zone, so "today",
// "late" and the day a shift belongs to are all computed in property-local time.

const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }));
  }
  return fmtCache.get(tz);
}

export function localParts(date, tz) {
  const p = {};
  for (const x of fmt(tz).formatToParts(date)) p[x.type] = x.value;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second,
  };
}

function offsetMs(ts, tz) {
  const p = localParts(new Date(ts), tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(ts / 1000) * 1000;
}

/** Local date (YYYY-MM-DD) + minutes after local midnight in `tz` -> UTC Date. */
export function zonedToUtc(dateStr, minutes, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let t = guess - offsetMs(guess, tz);
  t = guess - offsetMs(t, tz);
  return new Date(t);
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export function isValidTz(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

export const todayIn = (tz) => localParts(new Date(), tz).date;

/** 0 = Sunday ... 6 = Saturday for a YYYY-MM-DD date. */
export const weekdayOf = (dateStr) => { const [y, m, d] = dateStr.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
/** Scheduled shift length in minutes (overnight shifts wrap past midnight). */
export const shiftMinutes = (s) => ((toMin(s.shift_end) - toMin(s.shift_start) + 1440) % 1440) || 1440;
/** Is this staff member scheduled to work on that date? work_days = "1,2,3,4,5" */
export const worksOn = (s, dateStr) => String(s.work_days ?? '0,1,2,3,4,5,6').split(',').includes(String(weekdayOf(dateStr)));
/** The concrete start/end instants (ms) of a scheduled shift that begins on dateStr. */
export function shiftInstance(s, dateStr, tz) {
  const start = zonedToUtc(dateStr, toMin(s.shift_start), tz).getTime();
  return { date: dateStr, start, end: start + shiftMinutes(s) * 60000 };
}

/** The parts of a person's day: the main shift, plus the second part of a split shift when there is one. */
export const segmentsOf = (s) => [{ shift_start: s.shift_start, shift_end: s.shift_end }]
  .concat(s.split_start && s.split_end ? [{ shift_start: s.split_start, shift_end: s.split_end }] : []);
/** Scheduled minutes in one working day (both parts of a split shift). */
export const scheduledMinutes = (s) => segmentsOf(s).reduce((a, x) => a + shiftMinutes(x), 0);
/** Every scheduled part that begins on dateStr, as start/end instants; `part` is 0 or 1. */
export const shiftInstances = (s, dateStr, tz) => segmentsOf(s).map((seg, part) => ({ ...shiftInstance(seg, dateStr, tz), part }));
/** Late minutes measured against the nearest part of the person's shift (split shifts have two starts). */
export function lateForShift(date, s, tz, grace) {
  const lp = localParts(date, tz);
  const dist = (start) => { let d = lp.h * 60 + lp.min - toMin(start); if (d > 720) d -= 1440; if (d < -720) d += 1440; return Math.abs(d); };
  const seg = segmentsOf(s).reduce((a, b) => (dist(a.shift_start) <= dist(b.shift_start) ? a : b));
  return lateMinutes(date, seg.shift_start, tz, grace);
}

/** Minutes late versus the scheduled shift start (0 if within the grace period). */
export function lateMinutes(date, shiftStart, tz, grace) {
  const lp = localParts(date, tz);
  let diff = lp.h * 60 + lp.min - toMin(shiftStart);
  if (diff > 720) diff -= 1440;
  if (diff < -720) diff += 1440;
  // Only arrivals within 4 h after shift start count as "late"; anything further
  // off is an unscheduled / extra shift rather than a late arrival.
  return diff > grace && diff <= 240 ? diff : 0;
}

const MAX_OPEN_SHIFT_MS = 16 * 3600 * 1000;

/**
 * Turn a chronologically sorted list of punch events (any number of staff)
 * into shifts: start, end, worked time, break time, late minutes.
 */
export function buildShifts(events, now = Date.now()) {
  const cur = new Map();
  const shifts = [];
  // every break with its reason and length, so reports can tell paid breaks from deducted ones
  const endBreak = (s, t) => { const b = s.breakList[s.breakList.length - 1]; if (b && b.end == null) { b.end = t; b.ms = t - b.start; } };
  const close = (s, t) => {
    if (s.breakStart != null) { s.breakMs += t - s.breakStart; s.breakStart = null; endBreak(s, t); }
    s.end = t; s.open = false;
    s.workedMs = Math.max(0, s.end - s.start - s.breakMs);
  };
  for (const e of events) {
    const t = Date.parse(e.at);
    let s = cur.get(e.staff_id);
    if (e.type === 'in') {
      if (s) close(s, t);
      s = { staff_id: e.staff_id, property_id: e.property_id, date: e.local_date, start: t, end: null,
        open: true, breakMs: 0, breakStart: null, breaks: 0, late: e.late_minutes || 0, workedMs: 0,
        inNote: e.note || '', outNote: '', reasons: [], breakList: [], outAt: null };
      cur.set(e.staff_id, s); shifts.push(s);
      continue;
    }
    if (!s) continue;
    if (e.type === 'break_start') {
      if (s.breakStart == null) {
        s.breakStart = t; s.breaks++;
        s.breakList.push({ id: e.id, reason: e.reason_type || 'Other', note: e.note || '', start: t, end: null, ms: 0 });
      }
      if (e.reason_type) s.reasons.push(e.note ? `${e.reason_type}: ${e.note}` : e.reason_type);
    }
    else if (e.type === 'break_end') { if (s.breakStart != null) { s.breakMs += t - s.breakStart; s.breakStart = null; endBreak(s, t); } }
    else if (e.type === 'out') { s.outNote = e.note || ''; s.outAt = t; close(s, t); cur.delete(e.staff_id); }
  }
  for (const s of cur.values()) {
    const openBreak = s.breakStart != null ? now - s.breakStart : 0;
    const b = s.breakList[s.breakList.length - 1]; if (b && b.end == null) b.ms = now - b.start;
    s.liveBreakMs = s.breakMs + openBreak;
    s.workedMs = Math.max(0, now - s.start - s.breakMs - openBreak);
    if (now - s.start > MAX_OPEN_SHIFT_MS) { s.stale = true; s.workedMs = Math.min(s.workedMs, MAX_OPEN_SHIFT_MS); }
  }
  return shifts;
}
