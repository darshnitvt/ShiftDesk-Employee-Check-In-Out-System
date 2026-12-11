// Test helpers: start a private ShiftDesk server on a free port with a throwaway database,
// and a tiny API client that keeps its own session cookie (one client = one signed-in browser).
import { spawn } from 'node:child_process';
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

/** Starts the server with a fresh database (the demo data is created on first start). */
export async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftdesk-test-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), SHIFTDESK_DATA_DIR: dataDir, NODE_ENV: 'test', TRUST_PROXY: '' },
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
    base, dataDir,
    log: () => log,
    async stop() {
      child.kill();
      await new Promise((r) => (child.exitCode != null ? r() : child.once('exit', r)));
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** One signed-in "browser": remembers the sid cookie between calls. */
export class Client {
  constructor(base) { this.base = base; this.cookie = ''; }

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
  post(url, body, headers) { return this.req('POST', url, body ?? {}, headers); }
  put(url, body, headers) { return this.req('PUT', url, body ?? {}, headers); }
  patch(url, body, headers) { return this.req('PATCH', url, body ?? {}, headers); }
  del(url, headers) { return this.req('DELETE', url, {}, headers); }

  async login(username, password) {
    const r = await this.post('/api/auth/login', { username, password });
    if (r.status !== 200 || !r.data.user) throw new Error(`Sign-in failed for ${username}: ${r.status} ${JSON.stringify(r.data)}`);
    return r.data.user;
  }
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
