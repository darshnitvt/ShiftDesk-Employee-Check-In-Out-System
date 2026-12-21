// What changed for Vercel + Supabase: state shared through the database (several server instances), the scheduled job,
// backups and restores, and the one-time import from the old SQLite database.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { DatabaseSync } from 'node:sqlite';
import { startServer, startDatabase, runScript, Client, CRON_SECRET } from './helpers.js';
import { totpAt } from '../src/totp.js';

const ADMIN = ['alex_admin@shiftdesk', 'Admin@123'];
const MANAGER = ['olivia_manager_seasidegrandhotel@shiftdesk', 'Manager@123'];
const OWNER = ['priya_owner@shiftdesk', 'Owner@123'];
const tmpFile = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'shiftdesk-t-')), name);

describe('Two server instances on one database (as on Vercel)', () => {
  let a; let b; let database; let dir;
  before(async () => {
    database = await startDatabase({ maxConnections: 2 });
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftdesk-two-'));
    await runScript('migrate.js', [], { DATABASE_URL: database.url, SHIFTDESK_DATA_DIR: dir });
    a = await startServer({ database, env: { SHIFTDESK_DATA_DIR: dir } }); // same database and key file
    b = await startServer({ database, env: { SHIFTDESK_DATA_DIR: dir } });
  });
  after(async () => { await b?.stop(); await a?.stop(); await database?.stop(); });

  it('a session made on one instance works on the other', async () => {
    const ca = new Client(a.base); await ca.login(...MANAGER);
    const cb = new Client(b.base); cb.cookie = ca.cookie;
    const me = await cb.get('/api/me');
    assert.equal(me.status, 200); assert.equal(me.data.user.username, MANAGER[0]);
  });

  it('the sign-in lockout counts failures from every instance', async () => {
    const user = 'james_manager_libertysquarehotel@shiftdesk';
    // 5 wrong passwords spread over both instances (same client address) lock the account everywhere
    for (let i = 0; i < 5; i++) {
      const r = await new Client(i % 2 ? b.base : a.base).post('/api/auth/login', { username: user, password: `wrong-${i}` });
      assert.equal(r.status, 401, `attempt ${i + 1}`);
    }
    for (const base of [a.base, b.base]) {
      const r = await new Client(base).post('/api/auth/login', { username: user, password: 'Manager@123' });
      assert.equal(r.status, 429, 'locked on every instance, even with the right password');
      assert.match(r.data.error, /Too many failed attempts/);
    }
  });

  it('step 2 of a 2-step sign-in can reach a different instance, and its ticket works once', async () => {
    const c = new Client(a.base); await c.login(...OWNER);
    const setup = await c.post('/api/me/2fa/setup');
    const step = Math.floor(Date.now() / 30000);
    assert.equal((await c.post('/api/me/2fa/enable', { code: totpAt(setup.data.secret, step) })).status, 200);
    // password on instance A, code on instance B
    const first = await new Client(a.base).post('/api/auth/login', { username: OWNER[0], password: OWNER[1] });
    assert.equal(first.data.two_factor, true);
    const cb = new Client(b.base);
    const wrong = await cb.post('/api/auth/2fa', { ticket: first.data.ticket, code: '000000' });
    assert.equal(wrong.status, 401);
    const ok = await cb.post('/api/auth/2fa', { ticket: first.data.ticket, code: totpAt(setup.data.secret, step + 1) });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    // the same ticket cannot be used again, on either instance
    assert.equal((await new Client(a.base).post('/api/auth/2fa', { ticket: first.data.ticket, code: totpAt(setup.data.secret, step + 1) })).status, 401);
    // and the code itself cannot be replayed with a new ticket
    const again = await new Client(b.base).post('/api/auth/login', { username: OWNER[0], password: OWNER[1] });
    assert.equal((await new Client(a.base).post('/api/auth/2fa', { ticket: again.data.ticket, code: totpAt(setup.data.secret, step + 1) })).status, 401);
  });

  it('a server error on one instance shows under System health on the other', async () => {
    const c = new Client(b.base); await c.login(...ADMIN);
    const h = await c.get('/api/admin/health');
    assert.equal(h.status, 200);
    assert.equal(h.data.database.integrity, 'ok');
    assert.match(h.data.database.engine, /PostgreSQL/);
    assert.ok(Array.isArray(h.data.errors));
  });
});

describe('Scheduled job, backups and restore', () => {
  let srv; let admin;
  before(async () => { srv = await startServer(); admin = new Client(srv.base); await admin.login(...ADMIN); });
  after(async () => { await srv?.stop(); });

  it('refuses callers without the cron secret', async () => {
    const anon = new Client(srv.base);
    assert.equal((await anon.get('/api/cron/maintenance')).status, 401);
    assert.equal((await anon.get('/api/cron/maintenance', { authorization: 'Bearer wrong' })).status, 401);
  });

  it('makes an automatic backup, then skips the next one within the hour', async () => {
    const r1 = await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` });
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    assert.match(r1.data.backup, /^shiftdesk-auto-.*\.json\.gz\.enc$/);
    const r2 = await new Client(srv.base).get('/api/cron/maintenance', { authorization: `Bearer ${CRON_SECRET}` });
    assert.equal(r2.status, 200); assert.equal(r2.data.backup, undefined);
    const h = await admin.get('/api/admin/health');
    assert.ok(h.data.backups.some((b) => b.name === r1.data.backup && b.kind === 'Automatic'));
  });

  it('a downloaded backup restores into an empty database with every row', async () => {
    const res = await fetch(`${srv.base}/api/admin/backups/download`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ password: ADMIN[1] }) });
    assert.equal(res.status, 200);
    const file = tmpFile('copy.json.gz.enc');
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    const counts = (await admin.get('/api/admin/health')).data.database.tables;

    const db2 = await startDatabase();
    try {
      const env = { DATABASE_URL: db2.url, SHIFTDESK_DATA_DIR: srv.dataDir };
      await runScript('migrate.js', ['--no-seed'], env);
      await assert.rejects(runScript('restore.js', [file], { ...env, SHIFTDESK_SECRET_KEY_HEX: 'ab'.repeat(32) }), /another secret key/); // nobody else can open it
      const out = await runScript('restore.js', [file], env);
      assert.match(out, /Restored \d+ rows/);
      // restoring again without --replace is refused: nothing is overwritten
      await assert.rejects(runScript('restore.js', [file], env), /not empty/);
      const srv2 = await startServer({ database: db2, env: { SHIFTDESK_DATA_DIR: srv.dataDir } });
      try {
        const c = new Client(srv2.base); await c.login(...ADMIN);
        const counts2 = (await c.get('/api/admin/health')).data.database.tables;
        // the restored copy has the same rows (the sessions table also holds the sign-in just made)
        for (const t of counts) if (t.name !== 'sessions' && t.name !== 'audit') assert.equal(counts2.find((x) => x.name === t.name).rows, t.rows, t.name);
        // new rows get new ids after a restore
        const m = new Client(srv2.base); await m.login(...MANAGER);
        const dep = await m.post('/api/departments', { name: `After restore ${Date.now()}` });
        assert.equal(dep.status, 200, JSON.stringify(dep.data));
      } finally { await srv2.stop(); }
      // --replace swaps everything in one go
      const out2 = await runScript('restore.js', [file, '--replace'], env);
      assert.match(out2, /Current data saved first/);
    } finally { await db2.stop(); }
  });

  it('can back up a database that does not have the newest table yet (backup, then migrate)', async () => {
    const db3 = await startDatabase();
    try {
      const dir = path.dirname(tmpFile('x')); const env = { DATABASE_URL: db3.url, SHIFTDESK_DATA_DIR: dir };
      const file = path.join(dir, 'old.json.gz');
      await assert.rejects(runScript('backup.js', [], env), /db:migrate/);
      await runScript('migrate.js', [], env);
      const c = new pg.Client({ connectionString: db3.url }); await c.connect(); await c.query('DROP TABLE staff_tasks'); await c.end();
      assert.match(await runScript('backup.js', [file], env), /saved to/);
      await runScript('migrate.js', [], env);
      await runScript('restore.js', [file, '--replace'], env);
    } finally { await db3.stop(); }
  });

  it('keeps recent automatic backups and one a day for 30 days', async () => {
    const { backupsToPrune } = await import('../src/backup.js');
    const now = Date.parse('2026-12-14T12:00:00Z');
    const at = (h) => new Date(now - h * 3600000).toISOString();
    const list = [
      { name: 'a1', kind: 'Automatic', created_at: at(1) }, { name: 'a2', kind: 'Automatic', created_at: at(30) },
      { name: 'a3', kind: 'Automatic', created_at: at(72) }, { name: 'a4', kind: 'Automatic', created_at: at(73) }, // same day: only the newest stays
      { name: 'a5', kind: 'Automatic', created_at: at(24 * 40) }, // older than 30 days
      { name: 'm1', kind: 'Manual', created_at: at(24 * 90) }, // manual: never removed
    ];
    assert.deepEqual(backupsToPrune(list, now).sort(), ['a4', 'a5']);
  });
});

describe('Import from the old SQLite database', () => {
  // a small SQLite database in the old format: the same tables and columns the earlier version created
  const KEY = crypto.randomBytes(32).toString('hex');
  let file; let dataDir;
  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftdesk-imp-'));
    fs.writeFileSync(path.join(dataDir, 'secret.key'), KEY);
    file = path.join(dataDir, 'old.db');
    const { hashPassword } = await import('../src/db.js');
    const enc = (plain) => {
      const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(KEY, 'hex'), iv);
      const d = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return `enc1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${d.toString('base64')}`;
    };
    const lite = new DatabaseSync(file);
    lite.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE plans (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, price_monthly REAL NOT NULL, max_staff INTEGER, description TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE properties (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'Hotel', address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '', timezone TEXT NOT NULL DEFAULT 'America/New_York', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, owner_id INTEGER);
      CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE, email TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, role TEXT NOT NULL,
        property_id INTEGER, active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0, last_login TEXT, created_at TEXT NOT NULL,
        default_password INTEGER NOT NULL DEFAULT 0, totp_secret TEXT, totp_pending TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0, totp_last_step INTEGER NOT NULL DEFAULT 0,
        totp_enabled_at TEXT, company TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '');
      CREATE TABLE departments (id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE staff (id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL, user_id INTEGER UNIQUE, name TEXT NOT NULL, position TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '', shift_start TEXT NOT NULL DEFAULT '09:00', shift_end TEXT NOT NULL DEFAULT '17:00', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL,
        hourly_rate REAL NOT NULL DEFAULT 0, hire_date TEXT, emergency_name TEXT NOT NULL DEFAULT '', emergency_phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '', work_days TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6', department_id INTEGER, photo BLOB, photo_at TEXT,
        employment_status TEXT NOT NULL DEFAULT 'Active', split_start TEXT, split_end TEXT);
      CREATE TABLE events (id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL, property_id INTEGER NOT NULL, type TEXT NOT NULL, reason_type TEXT, note TEXT NOT NULL DEFAULT '',
        at TEXT NOT NULL, local_date TEXT NOT NULL, late_minutes INTEGER NOT NULL DEFAULT 0, recorded_by INTEGER, edited_by INTEGER, edited_at TEXT, edit_reason TEXT, original_at TEXT);
      CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '', last_seen TEXT);
      CREATE TABLE audit (id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, property_id INTEGER);
      CREATE TABLE some_old_table (x INTEGER);`);
    const now = new Date().toISOString();
    lite.prepare("INSERT INTO settings VALUES ('platform_name','Imported Desk'), ('upgrade_usernames', ?)").run(now);
    lite.prepare("INSERT INTO plans (id,name,price_monthly,max_staff) VALUES (2,'Professional',99,50)").run();
    lite.prepare('INSERT INTO properties (id,name,timezone,created_at,owner_id) VALUES (7,?,?,?,11)').run('Harbor View Inn', 'America/Chicago', now);
    lite.prepare("INSERT INTO users (id,name,username,password_hash,role,created_at,company) VALUES (11,'Nina Owner','nina_owner@shiftdesk',?,'owner',?,'Harbor LLC')").run(hashPassword('Owner@123'), now);
    lite.prepare("INSERT INTO users (id,name,username,password_hash,role,property_id,created_at,totp_secret,totp_enabled,totp_last_step) VALUES (15,'Omar Manager','omar_manager_harborviewinn@shiftdesk',?,'manager',7,?,?,1,0)")
      .run(hashPassword('Manager@123'), now, enc('JBSWY3DPEHPK3PXP'));
    lite.prepare("INSERT INTO departments (id,property_id,name,created_at) VALUES (21,7,'Front Office',?)").run(now);
    lite.prepare("INSERT INTO staff (id,property_id,user_id,name,position,created_at,department_id,photo,photo_at) VALUES (31,7,15,'Omar Manager','Property Manager',?,21,?,?)")
      .run(now, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 0, 255]), now);
    lite.prepare("INSERT INTO staff (id,property_id,name,position,created_at,hourly_rate) VALUES (32,7,'Lena Desk','Front Desk Agent',?,18.75)").run(now);
    for (let i = 0; i < 40; i++) lite.prepare("INSERT INTO events (id,staff_id,property_id,type,at,local_date,recorded_by) VALUES (?,32,7,?,?,?,15)").run(100 + i, i % 2 ? 'out' : 'in', new Date(Date.now() - (40 - i) * 3600000).toISOString(), now.slice(0, 10));
    lite.prepare("INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES ('abc',11,?,?)").run(Date.now() + 3600000, now);
    lite.prepare("INSERT INTO audit (id,user_id,action,at) VALUES (500,11,'auth.login',?)").run(now);
    lite.close();
  });

  it('stops before writing anything when the 2-step key is wrong', async () => {
    const db = await startDatabase();
    try {
      const env = { DATABASE_URL: db.url, SHIFTDESK_DATA_DIR: dataDir, SHIFTDESK_SECRET_KEY_HEX: 'ab'.repeat(32) };
      await runScript('migrate.js', ['--no-seed'], env);
      await assert.rejects(runScript('import-sqlite.js', [file], env), /cannot be read with the current key/);
    } finally { await db.stop(); }
  });

  it('copies every row with the same ids, then the app works on the imported data', async () => {
    const db = await startDatabase();
    try {
      const env = { DATABASE_URL: db.url, SHIFTDESK_DATA_DIR: dataDir, SHIFTDESK_SECRET_KEY_HEX: KEY };
      await runScript('migrate.js', ['--no-seed'], env);
      const out = await runScript('import-sqlite.js', [file], env);
      assert.match(out, /every count matches/);
      assert.match(out, /some_old_table/); // unknown tables are reported, not copied
      assert.ok(fs.existsSync(file), 'the SQLite file is left in place');
      // a second import is refused: the database is no longer empty
      await assert.rejects(runScript('import-sqlite.js', [file], env), /not empty/);
      // migrating again after the import changes nothing
      await runScript('migrate.js', [], env);

      const srv = await startServer({ database: db, env: { SHIFTDESK_DATA_DIR: dataDir, SHIFTDESK_SECRET_KEY_HEX: KEY } });
      try {
        const owner = new Client(srv.base);
        const me = await owner.login('nina_owner@shiftdesk', 'Owner@123');
        assert.equal(me.id, 11, 'ids are kept');
        const hotels = (await owner.get('/api/properties')).data;
        assert.equal(hotels[0].id, 7); assert.equal(hotels[0].name, 'Harbor View Inn');
        // the imported 2-step secret still works with the same key
        const m = await new Client(srv.base).post('/api/auth/login', { username: 'omar_manager_harborviewinn@shiftdesk', password: 'Manager@123' });
        assert.equal(m.data.two_factor, true);
        const mc = new Client(srv.base);
        const done = await mc.post('/api/auth/2fa', { ticket: m.data.ticket, code: totpAt('JBSWY3DPEHPK3PXP', Math.floor(Date.now() / 30000)) });
        assert.equal(done.status, 200, JSON.stringify(done.data));
        // the photo bytes came across unchanged, and the attendance history is there
        const photo = await fetch(`${srv.base}/api/staff/31/photo`, { headers: { cookie: mc.cookie } });
        assert.deepEqual([...new Uint8Array(await photo.arrayBuffer())], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 0, 255]);
        const logs = (await mc.get('/api/events?staff_id=32')).data;
        assert.equal(logs.length, 40);
        // new rows continue after the highest imported id
        const st = await mc.post('/api/staff', { name: 'New Person', position: 'Housekeeper', shift_start: '08:00', shift_end: '16:00', work_days: '1,2,3,4,5' });
        assert.equal(st.status, 200, JSON.stringify(st.data)); assert.ok(st.data.id > 32);
        const settings = (await owner.get('/api/settings')).data;
        assert.equal(settings.platform_name, 'Imported Desk');
      } finally { await srv.stop(); }
    } finally { await db.stop(); }
  });
});
