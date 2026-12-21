// Security: what an attacker would try. Guessing passwords, broken addresses, demo passwords, old sign-ins, backups, and direct database access.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import pg from 'pg';
import { startServer, startDatabase, runScript, Client } from './helpers.js';
import { currentStep, totpAt } from '../src/totp.js';

const is = (r, status, what) => assert.equal(r.status, status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
const OWNER = 'richard_owner@shiftdesk'; const MANAGER = 'olivia_manager_seasidegrandhotel@shiftdesk';
let database; let srv; let admin; let owner; let mgr;
const sql = async (q, args = []) => { const c = new pg.Client(database.url); await c.connect(); try { return (await c.query(q, args)).rows; } finally { await c.end(); } };
const login = (username, password) => new Client(srv.base).post('/api/auth/login', { username, password });
const count = (list) => list.reduce((o, r) => ({ ...o, [r.status]: (o[r.status] || 0) + 1 }), {});

before(async () => {
  database = await startDatabase({ maxConnections: 2 });
  await runScript('migrate.js', [], { DATABASE_URL: database.url });
  srv = await startServer({ database });
  admin = new Client(srv.base); owner = new Client(srv.base); mgr = new Client(srv.base);
  await admin.login('alex_admin@shiftdesk', 'Admin@123'); await owner.login(OWNER, 'Owner@123'); await mgr.login(MANAGER, 'Manager@123');
});
after(async () => { await srv?.stop(); await database?.stop(); });

describe('guessing passwords', () => {
  it('many guesses at the same moment count one by one: at most 5 are checked, and the lock holds for the right password too', async () => {
    const user = 'priya_owner@shiftdesk';
    const all = count(await Promise.all(Array.from({ length: 40 }, (_, i) => login(user, `wrong-${i}`))));
    assert.deepEqual(all, { 401: 5, 429: 35 });
    is(await login(user, 'Owner@123'), 429, 'right password while locked');
    await sql('DELETE FROM login_attempts'); is(await login(user, 'Owner@123'), 200, 'after the lock');
  });
  it('right passwords never add up to a lock, and a wrong one is forgotten after a right one', async () => {
    for (let i = 0; i < 8; i++) is(await login(OWNER, 'Owner@123'), 200, `sign-in ${i}`);
    for (let i = 0; i < 4; i++) is(await login(OWNER, 'nope'), 401, 'wrong'); is(await login(OWNER, 'Owner@123'), 200, 'right');
    for (let i = 0; i < 4; i++) is(await login(OWNER, 'nope'), 401, 'wrong again'); is(await login(OWNER, 'Owner@123'), 200, 'right again');
  });
  it('one password tried on many usernames stops after 40 failures from the same address', async () => {
    await sql('DELETE FROM login_attempts');
    const r = []; for (let i = 0; i < 45; i++) r.push(await login(`someone${i}@shiftdesk`, 'Manager@123'));
    assert.deepEqual(count(r), { 401: 40, 429: 5 });
    await sql('DELETE FROM login_attempts');
  });
  it('a lock ends after 15 minutes and then counts from the start', async () => {
    for (let i = 0; i < 5; i++) await login(OWNER, 'nope'); is(await login(OWNER, 'Owner@123'), 429, 'locked');
    await sql('UPDATE login_attempts SET first_at=first_at-900001, locked_until=CASE WHEN locked_until>0 THEN locked_until-900001 ELSE 0 END');
    for (let i = 0; i < 4; i++) is(await login(OWNER, 'nope'), 401, 'counted again'); is(await login(OWNER, 'Owner@123'), 200, 'right');
  });
  it('in a signed-in session, new recovery codes, turning off 2-step and other password checks share one 5-try lock', async () => {
    const su = await mgr.post('/api/me/2fa/setup'); const en = await mgr.post('/api/me/2fa/enable', { code: totpAt(su.data.secret, currentStep()) }); is(en, 200, '2-step on');
    for (let i = 0; i < 5; i++) is(await mgr.post('/api/me/2fa/recovery-codes', { password: `bad${i}`, code: '000000' }), 400, 'wrong');
    is(await mgr.post('/api/me/2fa/recovery-codes', { password: 'Manager@123', code: '000000' }), 429, 'recovery codes locked');
    is(await mgr.post('/api/me/2fa/disable', { password: 'Manager@123', code: '000000' }), 429, '2-step off locked'); is(await mgr.post('/api/me/password', { current: 'Manager@123', next: 'Another1234' }), 429, 'password locked');
    await sql('DELETE FROM login_attempts');
    // a sign-in waiting for its code ends when the owner resets the password
    const wait = new Client(srv.base); const t = await wait.post('/api/auth/login', { username: MANAGER, password: 'Manager@123' }); assert.ok(t.data.ticket);
    is(await owner.post(`/api/users/${mgr.id ?? (await sql('SELECT id FROM users WHERE username=$1', [MANAGER]))[0].id}/reset-password`, { password: 'NewOne1234' }), 200, 'reset');
    is(await wait.post('/api/auth/2fa', { ticket: t.data.ticket, code: en.data.recovery_codes[0] }), 401, 'old ticket');
  });
});

describe('the server', () => {
  it('answers broken addresses and keeps running', async () => {
    const raw = (line) => new Promise((resolve, reject) => { const c = net.connect(new URL(srv.base).port, '127.0.0.1', () => c.write(`${line}\r\nHost: x\r\nConnection: close\r\n\r\n`)); let d = ''; c.on('data', (x) => { d += x; }); c.on('close', () => resolve(d)); c.on('error', reject); });
    for (const p of ['//', '///', 'http://[', '/%zz', '/%00']) assert.match(await raw(`GET ${p} HTTP/1.1`), /^HTTP\/1\.1 (400|200)/, p);
    assert.match(await raw('GET // HTTP/1.1'), /^HTTP\/1\.1 400/); is(await admin.get('/api/me'), 200, 'still running');
  });
  it('gives a backup only with the password, encrypted, and no longer by a plain link', async () => {
    is(await admin.post('/api/admin/backups/download', {}), 400, 'no password'); is(await admin.post('/api/admin/backups/download', { password: 'wrong' }), 400, 'wrong password');
    is(await admin.get('/api/admin/backup'), 404, 'old link'); is(await owner.post('/api/admin/backups/download', { password: 'Owner@123' }), 403, 'an owner');
    const res = await fetch(`${srv.base}/api/admin/backups/download`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ password: 'Admin@123' }) });
    assert.equal(res.status, 200); const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.subarray(0, 14).toString(), 'SHIFTDESK-ENC1'); assert.equal(buf.indexOf(Buffer.from([0x1f, 0x8b, 0x08])) === 15, false);
    const stored = path.join(srv.dataDir, 'backups'); for (const f of fs.readdirSync(stored)) assert.equal(fs.readFileSync(path.join(stored, f)).subarray(0, 14).toString(), 'SHIFTDESK-ENC1', f);
    assert.ok((await sql("SELECT 1 FROM audit WHERE action='system.backup_downloaded'")).length);
  });
  it('makes demo accounts choose their own password before anything else, unless a local demo turns that off', async () => {
    const strict = await startServer({ database, env: { SHIFTDESK_DEMO_PASSWORDS: '' } });
    try {
      const c = new Client(strict.base); const u = await c.login('alex_admin@shiftdesk', 'Admin@123');
      assert.equal(u.must_change_password, true); is(await c.get('/api/admin/health'), 403, 'blocked');
      is(await c.post('/api/me/password', { current: 'Admin@123', next: 'Admin@123' }), 400, 'the same password again');
      is(await c.post('/api/me/password', { current: 'Admin@123', next: 'MyOwn-Pass-77' }), 200, 'changed'); is(await c.get('/api/admin/health'), 200, 'works');
    } finally { await strict.stop(); }
    // the switch does nothing in production
    const live = await startServer({ database, env: { NODE_ENV: 'production', SHIFTDESK_SECRET_KEY_HEX: 'ab'.repeat(32) } });
    try { const c = new Client(live.base); assert.equal((await c.login('michael_owner@shiftdesk', 'Owner@123')).must_change_password, true); is(await c.get('/api/overview'), 403, 'production'); } finally { await live.stop(); }
  });
});

describe('the database', () => {
  it('has row level security on every table', async () => {
    assert.deepEqual(await sql("SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND NOT relrowsecurity"), []);
  });
  it('shows nothing to a role like the public one of Supabase, even with every right granted', async () => {
    const c = new pg.Client(database.url); await c.connect();
    try {
      await c.query('BEGIN'); await c.query('CREATE ROLE anon_test'); await c.query('GRANT USAGE ON SCHEMA public TO anon_test'); await c.query('GRANT ALL ON ALL TABLES IN SCHEMA public TO anon_test'); await c.query('SET LOCAL ROLE anon_test');
      for (const t of ['users', 'sessions', 'staff', 'audit', 'payslips']) assert.equal((await c.query(`SELECT COUNT(*)::int AS c FROM ${t}`)).rows[0].c, 0, t);
      await assert.rejects(c.query("INSERT INTO settings (key, value) VALUES ('x','y')"), /row-level security/);
    } finally { await c.query('ROLLBACK'); await c.end(); }
  });
  it('refuses to change or remove audit entries', async () => {
    const n = (await sql('SELECT COUNT(*)::int AS c FROM audit'))[0].c; assert.ok(n > 0);
    for (const q of ["UPDATE audit SET details='x'", 'DELETE FROM audit', 'TRUNCATE audit']) await assert.rejects(sql(q), /audit log cannot be changed/, q);
    assert.equal((await sql('SELECT COUNT(*)::int AS c FROM audit'))[0].c, n);
  });
  it('is only connected to when its certificate is right', async () => {
    const { poolConfig } = await import('../src/db.js'); const ca = process.env.DATABASE_CA; delete process.env.DATABASE_CA;
    try {
      const supa = poolConfig('postgres://u:p@aws-0-x.pooler.supabase.com:6543/postgres').ssl; assert.equal(supa.rejectUnauthorized, true); assert.match(supa.ca, /BEGIN CERTIFICATE/);
      assert.deepEqual(poolConfig('postgres://u:p@db.example.com/x').ssl, { rejectUnauthorized: true }); assert.deepEqual(poolConfig('postgres://u:p@supabase.com.evil.example/x').ssl, { rejectUnauthorized: true });
      assert.equal(poolConfig('postgres://u:p@localhost/x').ssl, false); assert.equal(poolConfig('postgres://u:p@db.example.com/x?sslmode=no-verify').ssl.rejectUnauthorized, false);
    } finally { if (ca !== undefined) process.env.DATABASE_CA = ca; }
  });
});
