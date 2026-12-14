// npm run db:import-sqlite [-- path/to/shiftdesk.db]
// Copies every row of every table from the old SQLite database (default data/shiftdesk.db) into the new, EMPTY Postgres
// database, keeping all ids. The SQLite file is only read: a copy is opened, the original is never changed.
// Everything is copied in one transaction (all of it, or nothing), and the row counts are compared afterwards.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

if (process.env.DATABASE_URL_DIRECT) process.env.DATABASE_URL = process.env.DATABASE_URL_DIRECT;
const { applySchema, closeDb, decryptSecret, db } = await import('../src/db.js');
const { TABLES, importData, rowCounts } = await import('../src/backup.js');

const src = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || 'data/shiftdesk.db');
const fail = (msg) => { console.error(`\nImport stopped: ${msg}\nNothing was written to the new database.`); process.exit(1); };
if (!fs.existsSync(src)) fail(`${src} does not exist.`);

// work on a copy, so the original file (and its -wal journal) stays exactly as it is
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftdesk-import-'));
const copy = path.join(tmp, 'copy.db');
for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(src + ext)) fs.copyFileSync(src + ext, copy + ext);
const lite = new DatabaseSync(copy);
try {
  const check = lite.prepare('PRAGMA integrity_check').get();
  if (check?.integrity_check !== 'ok') fail(`the SQLite file failed its integrity check (${check?.integrity_check}).`);
  const have = new Set(lite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name));
  if (!have.has('users')) fail('this is not a ShiftDesk database (no users table).');

  // 2-step secrets are encrypted with the key in SHIFTDESK_SECRET_KEY_HEX: it must be the same key as before
  const enc = lite.prepare("SELECT username, totp_secret, totp_pending FROM users WHERE totp_secret LIKE 'enc1:%' OR totp_pending LIKE 'enc1:%'").all();
  for (const u of enc) {
    const v = u.totp_secret?.startsWith('enc1:') ? u.totp_secret : u.totp_pending;
    if (decryptSecret(v) == null) fail(`the 2-step secret of ${u.username} cannot be read with the current key. Set SHIFTDESK_SECRET_KEY_HEX to the contents of data/secret.key.`);
  }
  if (enc.length) console.log(`Secret key checked: ${enc.length} encrypted 2-step secret(s) can be read.`);

  const data = { format: 'shiftdesk-backup', version: 1, created_at: new Date().toISOString(), tables: {} };
  const expected = {};
  for (const t of TABLES) {
    if (!have.has(t)) { expected[t] = 0; continue; }
    const cols = lite.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    // the sessions table had no id column in SQLite: its hidden rowid becomes the id
    const select = t === 'sessions' ? `SELECT rowid AS id, * FROM ${t} ORDER BY rowid` : `SELECT * FROM ${t}`;
    const columns = t === 'sessions' ? ['id', ...cols] : cols;
    const rows = lite.prepare(select).all().map((r) => columns.map((c) => (r[c] instanceof Uint8Array ? { b64: Buffer.from(r[c]).toString('base64') } : r[c])));
    data.tables[t] = { columns, rows };
    expected[t] = rows.length;
  }
  const extra = [...have].filter((t) => !TABLES.includes(t) && !t.startsWith('sqlite_'));
  if (extra.length) console.log(`Note: these SQLite tables are not part of ShiftDesk and were skipped: ${extra.join(', ')}`);

  console.log(`Reading ${src}`);
  await applySchema();
  await importData(data, { onTable: (t, n) => console.log(`  ${t.padEnd(22)} ${String(n).padStart(7)} rows`) });

  // compare: every table must have exactly as many rows as in SQLite
  const got = await rowCounts();
  const bad = TABLES.filter((t) => got[t] !== expected[t]);
  if (bad.length) {
    console.error('\nRow counts differ after the import:');
    for (const t of bad) console.error(`  ${t}: SQLite ${expected[t]}, Postgres ${got[t]}`);
    process.exitCode = 1;
  } else {
    const total = Object.values(got).reduce((a, b) => a + b, 0);
    console.log(`\nImport complete: ${total} rows in ${TABLES.length} tables, every count matches the SQLite file.`);
    const sample = await db.prepare('SELECT COUNT(*) AS c FROM events').get();
    console.log(`(Attendance entries now in Postgres: ${sample.c}.)`);
  }
} catch (e) {
  fail(e.message);
} finally {
  lite.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  await closeDb();
}
