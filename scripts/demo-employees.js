// npm run demo:employees
// Fills the employee portal with sample data. It only ADDS: nothing that already exists is changed or removed.
//   - a sign-in for every active employee who has none, each with its own random temporary password
//   - attendance for the days since each person's last recorded shift (up to yesterday; today stays empty so people can check in)
//   - leave, documents and notifications for employees who have none, and contact details where they are blank
// The sign-ins are written to data/employee-logins.csv. That folder is never committed to git. Keep the file private.
// A backup is made first. Safe to run again: people who already have the data are skipped.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
if (process.env.DATABASE_URL_DIRECT) process.env.DATABASE_URL = process.env.DATABASE_URL_DIRECT;
const { db, tx, closeDb, schemaReady, hashPassword, syncUsername, getRules, DATA_DIR } = await import('../src/db.js');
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
      if (len >= 420 && chance(55)) { const b = start + Math.round(len * 0.8); list.push(['break_start', b, 'Tea/Coffee'], ['break_end', b + rand(8, 15), null]); }
      list.push(['out', start + len + rand(-4, 18), null]);
      const at = list.map(([type, min, reason]) => ({ type, reason, at: zonedToUtc(d, min, s.timezone) }));
      // only whole shifts that are over and come after everything already recorded
      if (at.at(-1).at.getTime() > now || (last && at[0].at.toISOString() <= last.at)) continue;
      for (const e of at) rows.push([s.id, s.property_id, e.type, e.reason, '', e.at.toISOString(), localParts(e.at, s.timezone).date,
        e.type === 'in' ? lateForShift(e.at, s, s.timezone, rules.grace_minutes) : 0, managerId]);
    }
  }
  for (let i = 0; i < rows.length; i += 300) {
    const part = rows.slice(i, i + 300);
    await db.prepare(`INSERT INTO events (staff_id,property_id,type,reason_type,note,at,local_date,late_minutes,recorded_by) VALUES ${part.map(() => '(?,?,?,?,?,?,?,?,?)').join(',')}`).run(...part.flat());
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
  if (await db.prepare('SELECT 1 FROM staff_notifications WHERE staff_id=? LIMIT 1').get(s.id)) return 0;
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

async function main() {
  if (!await schemaReady() || !(await db.prepare("SELECT to_regclass('public.staff_documents') AS t").get()).t) throw new Error('The database is not up to date. Run "npm run db:migrate" first.');
  const host = new URL(process.env.DATABASE_URL).hostname;
  const local = ['localhost', '127.0.0.1', '::1'].includes(host);
  // files must end up where the running site looks for them
  const withFiles = local || useSupabase();
  console.log(`Adding sample employee data to the database at ${host}.`);
  const b = await makeBackup('manual');
  console.log(`Backup first: ${b.name} saved to ${storageLabel()}.`);
  if (!withFiles) console.log('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set, so no sample documents are added.');

  const managers = new Map((await db.prepare("SELECT property_id, MIN(id) AS id FROM users WHERE role='manager' AND active=1 GROUP BY property_id").all()).map((r) => [r.property_id, r.id]));
  const staff = await db.prepare(`SELECT s.id, s.property_id, s.user_id, s.name, s.email, s.phone, s.address, s.emergency_name, s.emergency_phone, s.shift_start, s.shift_end, s.split_start, s.split_end, s.work_days, s.hire_date,
      p.name AS property_name, p.city, p.timezone, p.owner_id, u.role FROM staff s JOIN properties p ON p.id=s.property_id LEFT JOIN users u ON u.id=s.user_id WHERE s.active=1 AND p.active=1 ORDER BY p.name, s.name`).all();
  const total = { logins: 0, events: 0, leave: 0, documents: 0, notifications: 0 };
  // The list is written after every person, so a password is never lost if the script stops half-way.
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const csv = path.join(DATA_DIR, 'employee-logins.csv');
  if (!fs.existsSync(csv)) fs.writeFileSync(csv, 'Hotel,Name,Username,Temporary password\n', { mode: 0o600 });
  const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;

  for (const s of staff) {
    const managerId = managers.get(s.property_id) ?? null; const files = []; let login = null;
    try {
      const added = await tx(async () => {
        const n = { events: 0, leave: 0, documents: 0, notifications: 0 };
        if (!s.user_id) {
          const password = tempPassword();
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
        if (login) fs.appendFileSync(csv, `${[s.property_name, s.name, login.username, login.password].map(cell).join(',')}\n`);
        return n;
      });
      for (const k of Object.keys(added)) total[k] += added[k];
      if (login) total.logins++;
    } catch (e) {
      for (const f of files) await deleteDocument(f).catch(() => {});
      throw new Error(`${s.name} (${s.property_name}): ${e.message}`);
    }
  }
  console.log(`Added: ${total.logins} sign-ins, ${total.events} attendance entries, ${total.leave} leave requests, ${total.documents} sample documents, ${total.notifications} notifications.`);
  if (total.logins) console.log(`The usernames and temporary passwords are in ${csv}\nEveryone chooses their own password at the first sign-in. Keep this file private and delete it when you are done.`);
}

try { await main(); } catch (e) {
  console.error(`Stopped: ${e.message}\nPeople handled before this point are complete. Fix the problem and run it again to continue.`);
  process.exitCode = 1;
} finally { await closeDb(); }
