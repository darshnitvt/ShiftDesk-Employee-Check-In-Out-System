// npm run demo:data
// Sample data for the whole system, on top of what db:migrate puts into an empty database. It only ADDS: nothing that already exists is changed or removed.
//   - a sign-in for every active employee who has none, each with its own random temporary password
//   - attendance for the days since each person's last recorded shift (up to yesterday; today stays empty so people can check in)
//   - leave, documents and notifications for employees who have none, and contact details where they are blank
//   - a shift message for every employee (from the manager) and every manager (from the owner)
//   - tasks from the manager for employees who have none
//   - announcements when the last ones are old, and a correction request for owners who have none waiting
// Every account with its role, username and password is written to data/all-logins.csv (passwords people chose themselves are not readable and stay
// out of it). That folder is never committed to git. Keep the file private. A password already planned in that file is used for a new sign-in.
// A backup is made first. Safe to run again: people who already have the data are skipped.
// npm run demo:passwords <password>
// Gives every employee who has not chosen their own password yet this one demo password, so that they are easy to try out. It opens the account
// straight away; ShiftDesk shows a reminder until the person changes it. Adds nothing else. Only for demo data: everyone can guess a shared password.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
if (process.env.DATABASE_URL_DIRECT) process.env.DATABASE_URL = process.env.DATABASE_URL_DIRECT;
const { db, tx, closeDb, schemaReady, hashPassword, verifyPassword, syncUsername, getRules, DATA_DIR } = await import('../src/db.js');
const { makeBackup, storageLabel, useSupabase } = await import('../src/backup.js');
const { DOCUMENT_TYPES, saveDocument, deleteDocument } = await import('../src/documents.js');
const { addDays, todayIn, toMin, zonedToUtc, localParts, lateForShift, worksOn, segmentsOf, shiftMinutes } = await import('../src/time.js');

const rand = (a, b) => a + crypto.randomInt(b - a + 1);
const chance = (pct) => crypto.randomInt(100) < pct;
const pick = (list) => list[crypto.randomInt(list.length)];
const iso = (ms) => new Date(ms).toISOString();
const DAY = 864e5;
function tempPassword() {
  const set = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return `${Array.from({ length: 10 }, () => pick(set)).join('')}${pick('abcdefghjkmnpqrstuvwxyz')}${crypto.randomInt(2, 10)}`;
}
/** A one-page PDF that clearly says it is a sample. */
function samplePdf(title, name) {
  const safe = (t) => String(t).replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '');
  const text = `BT /F1 22 Tf 60 720 Td (${safe(title)}) Tj 0 -34 Td /F1 14 Tf (${safe(name)}) Tj 0 -50 Td /F1 12 Tf (SAMPLE DOCUMENT - demo data, not a real record.) Tj ET`;
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const at = [];
  parts.forEach((p, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${p}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** About 3 days in 100 are absences. Fixed per person and date, so running the script again never fills one in. */
const isAbsent = (id, d) => crypto.createHash('sha256').update(`${id}:${d}`).digest().readUInt16BE() % 100 < 3;

/** Shifts from the day after the person's last entry up to yesterday. */
async function addAttendance(s, managerId, rules) {
  const today = todayIn(s.timezone);
  const last = await db.prepare('SELECT at, local_date FROM events WHERE staff_id=? ORDER BY at DESC, id DESC LIMIT 1').get(s.id);
  const from = [last ? addDays(last.local_date, 1) : addDays(today, -30), addDays(today, -30), s.hire_date || ''].sort().at(-1);
  const leave = await db.prepare("SELECT start_date, end_date FROM leave_requests WHERE staff_id=? AND status='approved'").all(s.id);
  const rows = []; const now = Date.now();
  for (let d = from; d < today; d = addDays(d, 1)) {
    if (!worksOn(s, d) || leave.some((l) => l.start_date <= d && l.end_date >= d) || isAbsent(s.id, d)) continue;
    for (const seg of segmentsOf(s)) {
      const start = toMin(seg.shift_start); const len = shiftMinutes(seg);
      const list = [['in', start + (chance(12) ? rand(12, 30) : rand(-10, 5)), null]];
      if (len >= 300) { const b = start + Math.round(len / 2) + rand(-25, 25); list.push(['break_start', b, 'Lunch'], ['break_end', b + rand(24, 32), null]); }
      if (len >= 300 && chance(3)) { const b = start + Math.round(len * 0.25); list.splice(1, 0, ['break_start', b, pick(['Emergency', 'Medical']), 'Told the manager straight away'], ['break_end', b + rand(8, 18), null]); }
      if (len >= 420 && chance(55)) { const b = start + Math.round(len * 0.8); list.push(['break_start', b, 'Tea/Coffee'], ['break_end', b + rand(8, 15), null]); }
      list.push(['out', start + len + rand(-4, 18), null]);
      const at = list.map(([type, min, reason, note = '']) => ({ type, reason, note, metres: type === 'in' || type === 'out' ? rand(4, 120) : null, at: zonedToUtc(d, min, s.timezone) }));
      // only whole shifts that are over and come after everything already recorded
      if (at.at(-1).at.getTime() > now || (last && at[0].at.toISOString() <= last.at)) continue;
      for (const e of at) rows.push([s.id, s.property_id, e.type, e.reason, e.note, e.at.toISOString(), localParts(e.at, s.timezone).date,
        e.type === 'in' ? lateForShift(e.at, s, s.timezone, rules.grace_minutes) : 0, managerId, e.metres]);
    }
  }
  for (let i = 0; i < rows.length; i += 300) {
    const part = rows.slice(i, i + 300);
    await db.prepare(`INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by,distance_m) VALUES ${part.map(() => '(?,?,?,?,?,?,?,?,?,?)').join(',')}`).run(...part.flat());
  }
  return rows.length;
}

async function addLeave(s, managerId) {
  if (await db.prepare('SELECT 1 FROM leave_requests WHERE staff_id=? LIMIT 1').get(s.id)) return 0;
  const today = todayIn(s.timezone); const now = Date.now();
  const ahead = rand(8, 40); const sick = rand(45, 70);
  const list = [
    { type: 'Sick', from: -sick, days: 1, reason: 'Fever', status: 'approved', note: 'Get well soon', asked: sick },
    chance(50) ? { type: 'Annual', from: ahead, days: rand(2, 5), reason: pick(['Family visit', 'Holiday trip', 'Wedding in the family']), status: 'pending', asked: rand(1, 3) }
      : { type: 'Annual', from: ahead, days: rand(2, 4), reason: 'Holiday trip', status: 'approved', note: '', asked: rand(5, 9) },
    chance(40) && { type: 'Casual', from: rand(2, 6), days: 1, reason: 'Personal errand', status: 'rejected', note: 'Two people are already off that day. Please pick another date.', asked: 4 },
  ].filter(Boolean);
  for (const l of list) {
    const start = addDays(today, l.from); const decided = l.status === 'pending' ? null : iso(now - Math.max(1, l.asked - 1) * DAY);
    await db.prepare(`INSERT INTO leave_requests (staff_id, property_id, type, start_date, end_date, reason, status, decided_by, decided_at, decision_note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(s.id, s.property_id, l.type, start, addDays(start, l.days - 1), l.reason, l.status, decided ? managerId : null, decided, l.note || '', s.user_id, iso(now - l.asked * DAY));
  }
  return list.length;
}

async function addDocuments(s, managerId, files) {
  if (await db.prepare('SELECT 1 FROM staff_documents WHERE staff_id=? LIMIT 1').get(s.id)) return 0;
  const now = Date.now(); let n = 0; const today = todayIn(s.timezone);
  const states = { photo_id: 'approved', work_auth: 'approved', tax_form: pick(['approved', 'approved', 'pending']), contract: pick(['approved', 'pending', 'missing', 'rejected']), certificate: pick(['approved', 'missing']) };
  for (const t of DOCUMENT_TYPES) {
    const status = states[t.key] ?? 'missing';
    if (status === 'missing') continue;
    const pdf = samplePdf(t.label, s.name);
    const file = await saveDocument(s.id, pdf);
    files.push(file);
    const days = rand(4, 25);
    await db.prepare(`INSERT INTO staff_documents (staff_id, type, file_name, file_path, mime, size, expires_on, status, review_note, reviewed_by, reviewed_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(s.id, t.key, `sample-${t.key.replace('_', '-')}.pdf`, file, 'application/pdf', pdf.length, t.expires ? addDays(today, rand(20, 900)) : null, status,
        status === 'rejected' ? 'The last page is not signed. Please upload it again.' : '', status === 'pending' ? null : managerId, status === 'pending' ? null : iso(now - (days - 2) * DAY), iso(now - days * DAY));
    n++;
  }
  return n;
}

const dayText = (ymd) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${ymd}T12:00:00Z`));
const rangeText = (a, b) => (a === b ? dayText(a) : `${dayText(a)} to ${dayText(b)}`);
/** Messages that match the leave and documents this person really has. */
async function addNotifications(s) {
  if (await db.prepare("SELECT 1 FROM staff_notifications WHERE staff_id=? AND type IN ('leave_request','document') LIMIT 1").get(s.id)) return 0;
  const rows = [];
  for (const l of await db.prepare("SELECT * FROM leave_requests WHERE staff_id=? AND status IN ('approved','rejected') AND decided_at IS NOT NULL ORDER BY decided_at DESC LIMIT 3").all(s.id)) {
    rows.push(['leave_request', l.status === 'rejected' ? 'warning' : 'info', `Your ${l.type.toLowerCase()} leave was ${l.status}`, `${rangeText(l.start_date, l.end_date)}${l.decision_note ? ` - "${l.decision_note}"` : ''}`, '#/leave', l.decided_at]);
  }
  for (const d of await db.prepare("SELECT * FROM staff_documents WHERE staff_id=? AND status IN ('approved','rejected') ORDER BY reviewed_at DESC LIMIT 3").all(s.id)) {
    const label = DOCUMENT_TYPES.find((t) => t.key === d.type)?.label ?? d.type;
    rows.push(['document', d.status === 'rejected' ? 'warning' : 'info', `${label}: ${d.status === 'approved' ? 'approved' : 'please upload it again'}`, d.review_note ? `"${d.review_note}"` : '', '#/documents', d.reviewed_at]);
  }
  for (const r of rows.sort((a, b) => a[5].localeCompare(b[5]))) {
    // older than a week: already read
    const read = Date.now() - Date.parse(r[5]) > 7 * DAY ? r[5] : null;
    await db.prepare('INSERT INTO staff_notifications (staff_id, type, severity, title, message, link, created_at, read_at) VALUES (?,?,?,?,?,?,?,?)').run(s.id, ...r, read);
  }
  return rows.length;
}

const TASKS = [['Restock the housekeeping carts', 'Towels, soap and coffee for floors 1 and 2'], ['Check the lobby smoke detectors', 'Note the date on the checklist at the front desk'], ['Prepare welcome cards for tomorrow\'s arrivals', ''],
  ['Report broken lamps on your floor', 'Send the room numbers to the front desk'], ['Read the new fire safety sheet', 'It is on the staff-room board'], ['Count the spare key cards', 'We need at least 40']];
async function addTasks(s, managerId) {
  if (await db.prepare('SELECT 1 FROM staff_tasks WHERE staff_id=? LIMIT 1').get(s.id)) return 0;
  const today = todayIn(s.timezone); const first = crypto.randomInt(TASKS.length);
  const list = [[rand(1, 6), null], chance(60) && [-rand(2, 9), rand(1, 2)], chance(15) && [-1, null]].filter(Boolean);
  for (const [i, [due, doneAgo]] of list.entries()) {
    const [title, details] = TASKS[(first + i) % TASKS.length];
    await db.prepare('INSERT INTO staff_tasks (staff_id, property_id, title, details, due_date, priority, created_by, created_at, done_at, done_note) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(s.id, s.property_id, title, details, addDays(today, due), chance(20) ? 'high' : 'normal', managerId, iso(Date.now() - (Math.max(0, -due) + 2) * DAY), doneAgo ? iso(Date.now() - doneAgo * DAY) : null, doneAgo ? 'All done' : '');
  }
  return list.length;
}
const t12 = (hm) => { const [h, m] = hm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
/** The message about their shift: from the manager to an employee, from the owner to a manager. */
async function addShiftMessage(s, from, rules) {
  if (await db.prepare("SELECT 1 FROM staff_notifications WHERE staff_id=? AND type IN ('shift_notice','shift_changed') LIMIT 1").get(s.id)) return 0;
  const days = String(s.work_days).split(',').map(Number).sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]);
  await db.prepare("INSERT INTO staff_notifications (staff_id, type, severity, title, message, link, created_at) VALUES (?,'shift_notice','info',?,?,?,?)").run(s.id, `Your shift, from ${from}`,
    `${t12(s.shift_start)} to ${t12(s.shift_end)}${s.split_start ? ` and ${t12(s.split_start)} to ${t12(s.split_end)}` : ''}, ${days.length === 7 ? 'every day' : days.join(', ')}. Check-in opens ${rules.early_checkin_minutes} min before the start. ${pick(['Please be on time.', 'Let me know early if you need a change.', 'Thank you for your work this week.'])}`,
    s.role === 'manager' ? '#/mytime' : '#/shifts', iso(Date.now() - rand(2, 30) * 3600000));
  return 1;
}

/** Announcements (platform to owners, owner to managers) when the newest is over a week old, and one waiting correction request per owner. */
async function addCompanyData() {
  const n = { announcements: 0, corrections: 0 }; const old = iso(Date.now() - 7 * DAY);
  const add = async (title, body, audience, targets, by) => {
    if (await db.prepare('SELECT 1 FROM announcements WHERE created_by=? AND active=1 AND created_at>? LIMIT 1').get(by, old)) return;
    await db.prepare("INSERT INTO announcements (title, body, property_id, targets, audience, priority, created_by, created_at) VALUES (?,?,NULL,?,?,'normal',?,?)").run(title, body, targets, audience, by, iso(Date.now() - rand(3, 40) * 3600000));
    n.announcements++;
  };
  const admin = await db.prepare("SELECT id FROM users WHERE role='superadmin' AND active=1 ORDER BY id LIMIT 1").get();
  if (admin) await add('Check-in now works at the hotel only', 'Staff can check in and out only during their shift and within the permitted distance of the hotel. Please check the location of each hotel under My Hotels.', 'owners', '', admin.id);
  for (const o of await db.prepare("SELECT id FROM users WHERE role='owner' AND active=1 ORDER BY id").all()) {
    const hotels = (await db.prepare('SELECT id FROM properties WHERE owner_id=? AND active=1 ORDER BY id').all(o.id)).map((p) => p.id);
    if (!hotels.length) continue;
    await add('Please allow location access on your phone', 'Check-in and check-out now confirm that you are at the hotel. Ask your team to allow location for ShiftDesk before their next shift.', 'managers', hotels.join(','), o.id);
    const marks = hotels.map(() => '?').join(',');
    if (await db.prepare(`SELECT 1 FROM correction_requests WHERE status='pending' AND property_id IN (${marks}) LIMIT 1`).get(...hotels)) continue;
    const e = await db.prepare(`SELECT e.id, e.staff_id, e.property_id, e.at, s.user_id FROM events e JOIN staff s ON s.id=e.staff_id JOIN users u ON u.id=s.user_id AND u.role='manager' AND u.active=1
      WHERE e.type='in' AND e.property_id IN (${marks}) AND e.at<? ORDER BY e.at DESC LIMIT 1`).get(...hotels, iso(Date.now() - DAY));
    if (!e) continue;
    await db.prepare('INSERT INTO correction_requests (event_id, staff_id, property_id, requested_by, current_at, requested_at, reason, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(e.id, e.staff_id, e.property_id, e.user_id, e.at, iso(Date.parse(e.at) - 4 * 60000), 'I was helping a guest and checked in a few minutes late', iso(Date.now() - rand(2, 20) * 3600000));
    n.corrections++;
  }
  return n;
}

// ---------- the list of all accounts
const LIST = path.join(DATA_DIR, 'all-logins.csv');
const ROLE = { superadmin: 'Super Admin', owner: 'Owner', manager: 'Manager', employee: 'Employee' };
const FIRST_PASSWORD = { superadmin: 'Admin@123', owner: 'Owner@123', manager: 'Manager@123' }; // the ones db:migrate gives the demo accounts
const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const line = (r) => `${[r.role, r.hotel, r.name, r.username, r.password, r.note].map(cell).join(',')}\n`;
const HEAD = 'Role,Hotel,Name,Username,Password,Note\n';
function readList() {
  if (!fs.existsSync(LIST)) return [];
  return fs.readFileSync(LIST, 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map((l) => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"')))
    .map(([role, hotel, name, username, password, note]) => ({ role, hotel, name, username, password, note }));
}
/** Rewrites the list from the accounts as they are now. A password is listed only when it really opens the account. */
async function writeList(known) {
  const rows = (await db.prepare(`SELECT u.*, COALESCE(p.name, (SELECT string_agg(h.name, ', ' ORDER BY h.name) FROM properties h WHERE h.owner_id=u.id), '') AS hotel FROM users u LEFT JOIN properties p ON p.id=u.property_id
    ORDER BY CASE u.role WHEN 'superadmin' THEN 0 WHEN 'owner' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END, hotel, u.name`).all()).map((u) => {
    const password = [...known.filter((k) => k.username === u.username).map((k) => k.password), FIRST_PASSWORD[u.role]].find((x) => x && verifyPassword(x, u.password_hash)) ?? '';
    const note = [!u.active && 'Account is off', !password && 'Chose their own password: not readable. Use Reset password if it is lost', password && u.must_change_password && 'Chooses their own password at the first sign-in', u.totp_enabled && '2-step verification is on'].filter(Boolean).join('. ');
    return { role: ROLE[u.role] ?? u.role, hotel: u.hotel || 'All', name: u.name, username: u.username, password, note };
  });
  fs.writeFileSync(`${LIST}.tmp`, HEAD + rows.map(line).join(''), { mode: 0o600 }); fs.renameSync(`${LIST}.tmp`, LIST);
  return rows;
}

/** npm run demo:passwords: one demo password for the employees who still have a temporary (or the demo) password. */
async function setEmployeePassword(password) {
  if (!password || password.length < 8 || !/[a-z]/i.test(password) || !/\d/.test(password)) throw new Error('Give a password of at least 8 characters with a letter and a number, for example: npm run demo:passwords Employee@123');
  console.log(`Setting the demo password for employees in the database at ${new URL(process.env.DATABASE_URL).hostname}.`);
  const people = await db.prepare("SELECT id FROM users WHERE role='employee' AND (must_change_password=1 OR default_password=1) ORDER BY id").all();
  await tx(async () => { for (const u of people) await db.prepare('UPDATE users SET password_hash=?, must_change_password=0, default_password=1 WHERE id=?').run(hashPassword(password), u.id); });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const known = [...(await db.prepare("SELECT username FROM users WHERE role='employee'").all()).map((u) => ({ username: u.username, password })), ...readList()];
  await writeList(known);
  const own = (await db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='employee' AND must_change_password=0 AND default_password=0").get()).c;
  console.log(`${people.length} employees can sign in with it${own ? `; ${own} already chose their own password and keep it` : ''}. All accounts are listed in ${LIST}`);
}

async function main() {
  const flag = process.argv.indexOf('--employee-password');

  if (!await schemaReady() || !(await db.prepare("SELECT to_regclass('public.staff_tasks') AS t").get()).t) throw new Error('The database is not up to date. Run "npm run db:migrate" first.');
  if (flag > 0) return await setEmployeePassword(process.argv[flag + 1]);
  const host = new URL(process.env.DATABASE_URL).hostname;
  const local = ['localhost', '127.0.0.1', '::1'].includes(host);
  // files must end up where the running site looks for them
  const withFiles = local || useSupabase();
  console.log(`Adding sample data to the database at ${host}.`);
  const b = await makeBackup('manual');
  console.log(`Backup first: ${b.name} saved to ${storageLabel()}.`);
  if (!withFiles) console.log('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set, so no sample documents are added.');

  const names = new Map((await db.prepare('SELECT id, name FROM users').all()).map((u) => [u.id, u.name]));
  const managers = new Map((await db.prepare("SELECT property_id, MIN(id) AS id FROM users WHERE role='manager' AND active=1 GROUP BY property_id").all()).map((r) => [r.property_id, r.id]));
  const staff = await db.prepare(`SELECT s.id, s.property_id, s.user_id, s.name, s.email, s.phone, s.address, s.emergency_name, s.emergency_phone, s.shift_start, s.shift_end, s.split_start, s.split_end, s.work_days, s.hire_date,
      p.name AS property_name, p.city, p.timezone, p.owner_id, u.role FROM staff s JOIN properties p ON p.id=s.property_id LEFT JOIN users u ON u.id=s.user_id WHERE s.active=1 AND p.active=1 ORDER BY p.name, s.name`).all();
  const total = { logins: 0, events: 0, leave: 0, documents: 0, notifications: 0, tasks: 0 };
  // The list is written after every person, so a password is never lost if the script stops half-way.
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const known = readList();
  if (!fs.existsSync(LIST)) fs.writeFileSync(LIST, HEAD, { mode: 0o600 });

  for (const s of staff) {
    const managerId = managers.get(s.property_id) ?? null; const files = []; let login = null;
    try {
      const added = await tx(async () => {
        const n = { events: 0, leave: 0, documents: 0, notifications: 0, tasks: 0 };
        if (!s.user_id) {
          const plan = known.findIndex((k) => k.role === 'Employee' && k.hotel === s.property_name && k.name === s.name && k.password && !k.used);
          const password = plan < 0 ? tempPassword() : known[plan].password; if (plan >= 0) known[plan].used = true;
          const uid = Number((await db.prepare("INSERT INTO users (name,email,password_hash,role,property_id,must_change_password,created_at) VALUES (?,?,?,'employee',?,1,?)")
            .run(s.name, s.email || '', hashPassword(password), s.property_id, iso(Date.now()))).lastInsertRowid);
          await db.prepare('UPDATE staff SET user_id=? WHERE id=?').run(uid, s.id);
          s.user_id = uid; s.role = 'employee';
          login = { username: await syncUsername(uid), password };
        }
        const phone = `(${rand(201, 989)}) 555-01${String(rand(0, 99)).padStart(2, '0')}`;
        await db.prepare(`UPDATE staff SET phone=CASE WHEN phone='' THEN ? ELSE phone END, address=CASE WHEN address='' THEN ? ELSE address END,
          emergency_phone=CASE WHEN emergency_name='' AND emergency_phone='' THEN ? ELSE emergency_phone END, emergency_name=CASE WHEN emergency_name='' AND emergency_phone='' THEN ? ELSE emergency_name END WHERE id=?`)
          .run(phone, `${rand(100, 9800)} ${pick(['Maple Ave', 'Oak Street', 'Cedar Lane', 'Lake Drive'])}${s.city ? `, ${s.city}` : ''}`, phone.replace(/01(\d\d)$/, '02$1'), `${pick(['Maria', 'John', 'Linda', 'Robert'])} ${s.name.split(' ').at(-1)}`, s.id);
        n.events = await addAttendance(s, managerId, await getRules(s.owner_id));
        if (s.role === 'employee') {
          n.leave = await addLeave(s, managerId);
          if (withFiles) n.documents = await addDocuments(s, managerId, files);
          n.notifications = await addNotifications(s);
        }
        if (s.role === 'employee' && managerId) n.tasks = await addTasks(s, managerId);
        if (s.role === 'employee' && managerId) n.notifications += await addShiftMessage(s, names.get(managerId), await getRules(s.owner_id));
        if (s.role === 'manager' && s.owner_id) n.notifications += await addShiftMessage(s, names.get(s.owner_id), await getRules(s.owner_id));
        if (login) fs.appendFileSync(LIST, line({ role: 'Employee', hotel: s.property_name, name: s.name, ...login }));
        return n;
      });
      for (const k of Object.keys(added)) total[k] += added[k];
      if (login) { total.logins++; known.push(login); }
    } catch (e) {
      for (const f of files) await deleteDocument(f).catch(() => {});
      throw new Error(`${s.name} (${s.property_name}): ${e.message}`);
    }
  }
  console.log(`Added: ${total.logins} sign-ins, ${total.events} attendance entries, ${total.leave} leave requests, ${total.documents} sample documents, ${total.notifications} notifications.`);
  const company = await tx(addCompanyData);
  console.log(`Also: ${company.announcements} announcements, ${company.corrections} correction requests, ${total.tasks} tasks.`);
  const rows = await writeList(known);
  const counts = Object.values(ROLE).map((r) => `${rows.filter((x) => x.role === r).length} ${r}`).join(', ');
  console.log(`All ${rows.length} accounts (${counts}) are listed in ${LIST}\nEmployees choose their own password at the first sign-in. Keep this file private and delete it when you are done.`);
}

try { await main(); } catch (e) {
  console.error(`Stopped: ${e.message}\nPeople handled before this point are complete. Fix the problem and run it again to continue.`);
  process.exitCode = 1;
} finally { await closeDb(); }
