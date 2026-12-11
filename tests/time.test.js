// Unit tests for the time-zone and shift maths in src/time.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  localParts, zonedToUtc, addDays, toMin, isValidTz, weekdayOf, shiftMinutes, worksOn, shiftInstance,
  segmentsOf, scheduledMinutes, lateMinutes, lateForShift, buildShifts,
} from '../src/time.js';

const NY = 'America/New_York';
const PHX = 'America/Phoenix';

test('addDays crosses month, year and leap-day boundaries', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-06-15', 0), '2026-06-15');
});

test('toMin, weekdayOf and isValidTz', () => {
  assert.equal(toMin('00:00'), 0);
  assert.equal(toMin('07:30'), 450);
  assert.equal(toMin('23:59'), 1439);
  assert.equal(weekdayOf('2026-12-13'), 0); // Sunday
  assert.equal(weekdayOf('2026-12-14'), 1); // Monday
  assert.equal(isValidTz(NY), true);
  assert.equal(isValidTz('Mars/Olympus_Mons'), false);
});

test('zonedToUtc gives the right instant in winter, summer and on DST change days', () => {
  assert.equal(zonedToUtc('2026-01-15', toMin('09:00'), NY).toISOString(), '2026-01-15T14:00:00.000Z'); // EST, UTC-5
  assert.equal(zonedToUtc('2026-07-15', toMin('09:00'), NY).toISOString(), '2026-07-15T13:00:00.000Z'); // EDT, UTC-4
  // 2026-03-08: clocks jump 02:00 -> 03:00 in New York; 09:00 that day is already EDT
  assert.equal(zonedToUtc('2026-03-08', toMin('09:00'), NY).toISOString(), '2026-03-08T13:00:00.000Z');
  // 2026-11-01: clocks fall back; 09:00 that day is EST again
  assert.equal(zonedToUtc('2026-11-01', toMin('09:00'), NY).toISOString(), '2026-11-01T14:00:00.000Z');
  // Arizona has no daylight saving time: UTC-7 all year
  assert.equal(zonedToUtc('2026-07-15', toMin('09:00'), PHX).toISOString(), '2026-07-15T16:00:00.000Z');
  assert.equal(zonedToUtc('2026-01-15', toMin('09:00'), PHX).toISOString(), '2026-01-15T16:00:00.000Z');
});

test('localParts round-trips with zonedToUtc', () => {
  for (const tz of [NY, PHX, 'America/Chicago', 'America/Denver', 'America/Los_Angeles']) {
    const at = zonedToUtc('2026-12-10', toMin('23:45'), tz);
    const p = localParts(at, tz);
    assert.equal(p.date, '2026-12-10', tz);
    assert.equal(p.time, '23:45', tz);
  }
});

test('shiftMinutes handles day, overnight and 24-hour shifts', () => {
  assert.equal(shiftMinutes({ shift_start: '09:00', shift_end: '17:00' }), 480);
  assert.equal(shiftMinutes({ shift_start: '23:00', shift_end: '07:00' }), 480); // overnight
  assert.equal(shiftMinutes({ shift_start: '06:00', shift_end: '06:00' }), 1440); // same time = full day
});

test('overnight shift instance ends the next morning', () => {
  const inst = shiftInstance({ shift_start: '23:00', shift_end: '07:00' }, '2026-12-10', NY);
  assert.equal(new Date(inst.start).toISOString(), '2026-12-11T04:00:00.000Z');
  assert.equal(new Date(inst.end).toISOString(), '2026-12-11T12:00:00.000Z');
  assert.equal(inst.date, '2026-12-10');
});

test('worksOn follows the working-days list', () => {
  const weekdays = { work_days: '1,2,3,4,5' };
  assert.equal(worksOn(weekdays, '2026-12-14'), true);  // Monday
  assert.equal(worksOn(weekdays, '2026-12-13'), false); // Sunday
  assert.equal(worksOn({}, '2026-12-13'), true);        // default: every day
});

test('split shifts have two parts and both count towards scheduled time', () => {
  const s = { shift_start: '07:00', shift_end: '11:00', split_start: '16:00', split_end: '20:00' };
  assert.equal(segmentsOf(s).length, 2);
  assert.equal(scheduledMinutes(s), 480);
  assert.equal(segmentsOf({ shift_start: '09:00', shift_end: '17:00' }).length, 1);
});

test('lateMinutes respects the grace period and the 4-hour window', () => {
  const at = (hhmm) => zonedToUtc('2026-12-10', toMin(hhmm), NY);
  assert.equal(lateMinutes(at('09:05'), '09:00', NY, 10), 0);   // inside grace
  assert.equal(lateMinutes(at('09:10'), '09:00', NY, 10), 0);   // exactly the grace period
  assert.equal(lateMinutes(at('09:11'), '09:00', NY, 10), 11);
  assert.equal(lateMinutes(at('08:45'), '09:00', NY, 10), 0);   // early
  assert.equal(lateMinutes(at('13:00'), '09:00', NY, 10), 240); // 4 h is still late
  assert.equal(lateMinutes(at('13:01'), '09:00', NY, 10), 0);   // past 4 h: an extra shift, not late
  // overnight shift: arriving 23:20 for a 23:00 start, and 00:15 (past midnight)
  assert.equal(lateMinutes(at('23:20'), '23:00', NY, 10), 20);
  assert.equal(lateMinutes(zonedToUtc('2026-12-11', toMin('00:15'), NY), '23:00', NY, 10), 75);
});

test('lateForShift measures against the nearest part of a split shift', () => {
  const s = { shift_start: '07:00', shift_end: '11:00', split_start: '16:00', split_end: '20:00' };
  assert.equal(lateForShift(zonedToUtc('2026-12-10', toMin('07:20'), NY), s, NY, 10), 20);
  assert.equal(lateForShift(zonedToUtc('2026-12-10', toMin('16:30'), NY), s, NY, 10), 30);
  assert.equal(lateForShift(zonedToUtc('2026-12-10', toMin('15:55'), NY), s, NY, 10), 0);
});

const ev = (staff_id, type, at, extra = {}) => ({ id: Math.floor(Math.random() * 1e9), staff_id, property_id: 1, type, at, local_date: at.slice(0, 10), late_minutes: 0, note: '', reason_type: null, ...extra });

test('buildShifts: worked time excludes breaks', () => {
  const [s] = buildShifts([
    ev(1, 'in', '2026-12-10T14:00:00.000Z'),
    ev(1, 'break_start', '2026-12-10T18:00:00.000Z', { reason_type: 'Lunch' }),
    ev(1, 'break_end', '2026-12-10T18:30:00.000Z'),
    ev(1, 'out', '2026-12-10T22:00:00.000Z'),
  ]);
  assert.equal(s.open, false);
  assert.equal(s.breakMs, 30 * 60000);
  assert.equal(s.workedMs, 7.5 * 3600000);
  assert.equal(s.breaks, 1);
  assert.equal(s.breakList[0].reason, 'Lunch');
  assert.equal(s.breakList[0].ms, 30 * 60000);
});

test('buildShifts: checking out during a break ends the break', () => {
  const [s] = buildShifts([
    ev(1, 'in', '2026-12-10T14:00:00.000Z'),
    ev(1, 'break_start', '2026-12-10T21:30:00.000Z', { reason_type: 'Tea/Coffee' }),
    ev(1, 'out', '2026-12-10T22:00:00.000Z'),
  ]);
  assert.equal(s.breakMs, 30 * 60000);
  assert.equal(s.workedMs, 7.5 * 3600000);
});

test('buildShifts: an open shift counts up to now, live break included', () => {
  const now = Date.parse('2026-12-10T18:00:00.000Z');
  const [s] = buildShifts([
    ev(1, 'in', '2026-12-10T14:00:00.000Z'),
    ev(1, 'break_start', '2026-12-10T17:45:00.000Z', { reason_type: 'Lunch' }),
  ], now);
  assert.equal(s.open, true);
  assert.equal(s.liveBreakMs, 15 * 60000);
  assert.equal(s.workedMs, 3.75 * 3600000);
});

test('buildShifts: a shift left open for over 16 h is flagged and capped', () => {
  const now = Date.parse('2026-12-11T14:00:00.000Z');
  const [s] = buildShifts([ev(1, 'in', '2026-12-10T14:00:00.000Z')], now);
  assert.equal(s.stale, true);
  assert.equal(s.workedMs, 16 * 3600000);
});

test('buildShifts: several people are tracked separately; stray events are ignored', () => {
  const shifts = buildShifts([
    ev(1, 'break_end', '2026-12-10T13:00:00.000Z'), // nothing open yet: ignored
    ev(1, 'in', '2026-12-10T14:00:00.000Z'),
    ev(2, 'in', '2026-12-10T15:00:00.000Z'),
    ev(1, 'out', '2026-12-10T16:00:00.000Z'),
    ev(2, 'out', '2026-12-10T19:00:00.000Z'),
  ]);
  assert.equal(shifts.length, 2);
  assert.equal(shifts.find((x) => x.staff_id === 1).workedMs, 2 * 3600000);
  assert.equal(shifts.find((x) => x.staff_id === 2).workedMs, 4 * 3600000);
});

test('buildShifts: a second check-in without a check-out closes the first shift', () => {
  const shifts = buildShifts([
    ev(1, 'in', '2026-12-10T14:00:00.000Z'),
    ev(1, 'in', '2026-12-10T16:00:00.000Z'),
    ev(1, 'out', '2026-12-10T18:00:00.000Z'),
  ]);
  assert.equal(shifts.length, 2);
  assert.equal(shifts[0].workedMs, 2 * 3600000);
  assert.equal(shifts[1].workedMs, 2 * 3600000);
});
