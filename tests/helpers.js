// Test helpers: start a private ShiftDesk server on a free port with a throwaway PostgreSQL database
// (PGlite: real Postgres running inside the test process, nothing to install), and a tiny API client that keeps its
// own session cookie (one client = one signed-in browser). Tests never touch the database in your .env file.
import { spawn } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});

/** A new, empty Postgres database reachable at the returned url. */
export async function startDatabase({ maxConnections = 1 } = {}) {
  const pg = await PGlite.create();
  // PGlite serves one connection at a time; more are multiplexed (fine for requests sent one after another)
  const server = new PGLiteSocketServer({ db: pg, port: 0, host: '127.0.0.1', maxConnections });
  await server.start();
  const { port } = server.server.address();
  return { url: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`, async stop() { await server.stop(); await pg.close(); } };
}

export const CRON_SECRET = 'test-cron-secret-0123456789';
/** Environment for the app: only the test database; production settings from the shell are left out. */
function testEnv(extra) {
  const env = { ...process.env };
  for (const k of ['DATABASE_URL_DIRECT', 'DATABASE_CA', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_BACKUP_BUCKET', 'VERCEL', 'VERCEL_ENV',
    'SHIFTDESK_SECRET_KEY', 'SHIFTDESK_SECRET_KEY_HEX', 'NODE_OPTIONS']) delete env[k];
  // one connection: PGlite is a single-connection database
  return { ...env, NODE_ENV: 'test', TRUST_PROXY: '', PG_POOL_MAX: '1', CRON_SECRET, SHIFTDESK_NO_MAINTENANCE: '1', SHIFTDESK_DEMO_PASSWORDS: '1', ...extra };
}
/** Runs a script from scripts/ against a database. Resolves with its output; rejects if it fails. */
export function runScript(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', path.join('scripts', script), ...args], { cwd: ROOT, env: testEnv(env), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => (code === 0 ? resolve(out) : reject(Object.assign(new Error(`${script} failed (${code}):\n${out}`), { out, code }))));
  });
}

/** Starts the server with a fresh database holding the demo data (unless options.database is given: then that one is used as it is). */
export async function startServer(options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftdesk-test-'));
  const database = options.database ?? await startDatabase();
  const ownDb = !options.database;
  const env = { DATABASE_URL: database.url, SHIFTDESK_DATA_DIR: dataDir, ...options.env };
  if (ownDb) await runScript('migrate.js', [], env);
  const port = await freePort();
  const child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server.js'], {
    cwd: ROOT,
    env: testEnv({ ...env, PORT: String(port) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (child.exitCode != null) throw new Error(`Server exited during start-up:\n${log}`);
    try { if ((await fetch(`${base}/api/meta`)).status) break; } catch { /* not listening yet */ }
    if (Date.now() > deadline) { child.kill(); throw new Error(`Server did not start within 30 s:\n${log}`); }
    await new Promise((r) => setTimeout(r, 150));
  }
  return {
    base, dataDir, database,
    log: () => log,
    async stop() {
      child.kill();
      await new Promise((r) => (child.exitCode != null ? r() : child.once('exit', r)));
      if (ownDb) await database.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** Positions inside two of the demo hotels. */
export const AT_SEASIDE = { lat: 25.7826, lng: -80.1307, accuracy: 20 };
export const AT_LIBERTY = { lat: 40.7540, lng: -73.9985, accuracy: 20 };

/** One signed-in "browser": remembers the sid cookie between calls. */
export class Client {
  constructor(base, location = null) { this.base = base; this.cookie = ''; this.location = location; }

  async req(method, url, body, headers = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (method !== 'GET' && method !== 'HEAD' && !('content-type' in h)) h['content-type'] = 'application/json';
    const res = await fetch(this.base + url, { method, headers: h, body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body), redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const m = /^sid=([^;]*)/.exec(c);
      if (m) this.cookie = m[1] ? `sid=${m[1]}` : '';
    }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }

  get(url, headers) { return this.req('GET', url, undefined, headers); }
  /** Punch-ins and punch-outs carry this browser's position, like the real page does (a test can pass its own location). */
  post(url, body, headers) {
    const at = url.endsWith('/punch') && this.location ? { location: this.location } : {};
    return this.req('POST', url, { ...at, ...body }, headers);
  }
  put(url, body, headers) { return this.req('PUT', url, body ?? {}, headers); }
  patch(url, body, headers) { return this.req('PATCH', url, body ?? {}, headers); }
  del(url, headers) { return this.req('DELETE', url, {}, headers); }

  async login(username, password) {
    const r = await this.post('/api/auth/login', { username, password });
    if (r.status !== 200 || !r.data.user) throw new Error(`Sign-in failed for ${username}: ${r.status} ${JSON.stringify(r.data)}`);
    return r.data.user;
  }
}

/** The hotel's owner approves the bank account an employee's pay goes to. */
export async function approveAccount(owner, staffId, password = 'Owner@123') {
  const p = (await owner.get('/api/payroll/payees')).data.find((x) => x.id === staffId);
  const r = await owner.post(`/api/payroll/payees/${staffId}/bank-account/approve`, { account_id: p?.account?.id, password });
  if (r.status !== 200) throw new Error(`Bank account not approved: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

/** Today's local date (YYYY-MM-DD) and the time `minutesAgo` minutes ago (HH:MM) in a time zone. */
export function localNow(tz, minutesAgo = 0) {
  const d = new Date(Date.now() - minutesAgo * 60000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
/** Local date and HH:MM of an ISO instant in a time zone. */
export const localOf = (iso, tz, minusMinutes = 0) => {
  const d = new Date(Date.parse(iso) - minusMinutes * 60000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
