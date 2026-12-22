// ShiftDesk front-end - vanilla JS single-page app (no build step).
import { qrSvg } from './qr.js';
import { loginArt, setArtClock } from './login-art.js';
// Every piece of user-supplied text goes through esc() before it reaches innerHTML.

/* ============================================================ utilities */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null) p.set(k, v); const s = p.toString(); return s ? `?${s}` : ''; };
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const firstName = (n) => String(n || '').split(' ')[0];
const hashTint = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 4; };
const avatar = (name, size = '') => `<span class="avatar ${size} t${hashTint(name)}" aria-hidden="true">${esc(initials(name))}</span>`;
const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(n || 0);

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  list: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  settings: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5M15 12H3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  coffee: '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><path d="M6 2v2M10 2v2M14 2v2"/>',
  play: '<polygon points="7 4 19 12 7 20 7 4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M10 2h4M12 13l3-3"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  printer: '<path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  dollar: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7z"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  id: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M15 8h2M15 12h2M7 16h10"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7l10-5z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  userKey: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 9.5-4.9"/><circle cx="17" cy="16" r="2.5"/><path d="m19 18 3 3M21 19l-1 1"/>',
  plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  server: '<rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/><path d="M6 7h.01M6 17h.01"/>',
};
const icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/* ---------- dates: always shown in the relevant property's own time zone ---------- */
const fmtCache = new Map();
const dtf = (tz, opts) => {
  const k = `${tz}|${JSON.stringify(opts)}`;
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, ...opts }));
  return fmtCache.get(k);
};
const fTime = (iso, tz) => dtf(tz, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const fTimeSec = (d, tz) => dtf(tz, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(d);
const fDate = (iso, tz) => dtf(tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
const fDateLong = (d, tz) => dtf(tz, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(d);
const fDay = (d, tz) => dtf(tz, { weekday: 'long' }).format(d);
const fYmd = (ymd, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => dtf('UTC', opts).format(new Date(`${ymd}T12:00:00Z`));
const fDateTime = (iso, tz) => dtf(tz, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const tzShort = (tz) => (dtf(tz, { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '');
const ymdIn = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const hmIn = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const addDays = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const t12 = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const fShift = (a, b) => `${t12(a)} – ${t12(b)}`;
const tShort = (hhmm) => t12(hhmm).replace(':00', '');
const fShiftShort = (a, b) => `${tShort(a)} – ${tShort(b)}`;
const shiftMins = (s) => (((Number(s.shift_end.slice(0, 2)) * 60 + Number(s.shift_end.slice(3))) - (Number(s.shift_start.slice(0, 2)) * 60 + Number(s.shift_start.slice(3))) + 1440) % 1440) || 1440;
const fDur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); const h = Math.floor(m / 60); return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };
const fHours = (h) => `${(Math.round(h * 10) / 10).toLocaleString('en-US')}h`;
const timeAgo = (iso) => {
  if (!iso) return 'Never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 172800) return 'Yesterday';
  if (s < 30 * 86400) return `${Math.round(s / 86400)} days ago`;
  return fDateTime(iso, S.settings?.timezone);
};
const tenure = (ymd) => {
  if (!ymd) return '';
  const months = Math.floor((Date.now() - Date.parse(`${ymd}T12:00:00Z`)) / (30.44 * 86400000));
  if (months < 1) return 'New this month';
  if (months < 12) return `${months} month${months > 1 ? 's' : ''}`;
  const y = Math.floor(months / 12); const m = months % 12;
  return `${y} yr${y > 1 ? 's' : ''}${m ? ` ${m} mo` : ''}`;
};
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
function daysLabel(str) {
  const set = new Set(String(str || '').split(',').filter(Boolean).map(Number));
  if (set.size === 7) return 'Every day';
  const ord = ORDER.filter((d) => set.has(d));
  const idx = ord.map((d) => ORDER.indexOf(d));
  const contiguous = ord.length > 2 && idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return contiguous ? `${DAY_SHORT[ord[0]]}–${DAY_SHORT[ord[ord.length - 1]]}` : ord.map((d) => DAY_SHORT[d]).join(', ');
}

const STATUS = { on_duty: 'On duty', on_break: 'On break', off: 'Off duty' };
const EVENT = {
  in: { label: 'Punched in', icon: 'login', title: 'Punch in', btn: 'btn-in' },
  out: { label: 'Punched out', icon: 'logout', title: 'Punch out', btn: 'btn-out' },
  break_start: { label: 'Break started', icon: 'coffee', title: 'Start a break', btn: 'btn-break' },
  break_end: { label: 'Break ended', icon: 'play', title: 'End break', btn: 'btn-primary' },
};
const pill = (status, label) => `<span class="pill ${status}"><span class="dot"></span>${esc(label ?? STATUS[status] ?? status)}</span>`;

/* ============================================================ state + api */
const S = {
  me: null, settings: null, meta: null, props: [],
  prop: localStorage.getItem('sd-prop') || '',
  timers: [], shellTimers: [], observers: [], crumbs: [],
  page: null, opening: null, // the open page, and the page being opened right now (see router)
};
const isAdmin = () => S.me?.role === 'superadmin';
const isOwner = () => S.me?.role === 'owner';
const isManager = () => S.me?.role === 'manager';
const isEmployee = () => S.me?.role === 'employee';
/** Super admins and owners look after several properties; a manager or employee has one. */
const isMulti = () => isAdmin() || isOwner();
/** Permissions for managers and employees (set by the owner). Super admins and owners don't run hotel operations. */
const can = (perm) => !isMulti() && !!S.me?.permissions?.[perm];
const ROLE_LABEL = { superadmin: 'Super Admin', owner: 'Owner', manager: 'Hotel Manager', employee: 'Employee' };
const PANEL = { superadmin: 'Super Admin Panel', owner: 'Owner Panel', manager: 'Manager Panel', employee: 'Employee Portal' };
const homeTz = () => (isMulti() ? S.settings.timezone : S.me.timezone);
/** Short label under the signed-in person's name. */
const roleTag = () => (isAdmin() ? 'Super Admin' : isOwner() ? `Owner${S.me.company ? ` · ${S.me.company}` : ''}` : `${ROLE_LABEL[S.me.role]} · ${S.me.property_name}`);

/*
 * Pages opened before are shown at once from the last answer, then checked with the server and redrawn if something changed (see router).
 * Only opening a page reads these copies: buttons, filters and refreshes always ask the server. Saving anything throws all copies away.
 */
const CACHE = new Map(); // address -> { text, at }
const CACHE_MS = 3 * 60000;
let cacheVersion = 0;
function clearCache() { CACHE.clear(); cacheVersion++; }

async function api(method, url, body) {
  const page = method === 'GET' && url !== '/api/notifications' ? S.opening : null;
  if (page) {
    page.urls.add(url);
    const hit = CACHE.get(url);
    if (hit && (page.fresh || Date.now() - hit.at < CACHE_MS)) { page.fromCache = true; return JSON.parse(hit.text); }
  }
  if (method !== 'GET') { clearCache(); N.at = 0; }
  const version = cacheVersion;
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
  let res;
  try { res = await fetch(url, opts); } catch { throw Object.assign(new Error('Cannot reach the server. Check your connection.'), { status: 0 }); }
  let data = null; let text = '';
  try { text = await res.text(); data = JSON.parse(text); } catch { /* empty */ }
  if (method !== 'GET') clearCache();
  else if (res.ok && data && version === cacheVersion) CACHE.set(url, { text, at: Date.now() });
  if (!res.ok) {
    const err = Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status });
    if (res.status === 401 && S.me && !url.includes('/auth/')) { S.me = null; toast('Your session has ended. Please sign in again.', 'error'); viewLogin(); }
    throw err;
  }
  return data;
}

function every(ms, fn) { S.timers.push(setInterval(fn, ms)); }
/** Stops what the current page started; with shell = true also the clock and the notification check around it. */
function clearTimers(shell = true) {
  S.timers.forEach(clearInterval); S.timers = []; S.observers.forEach((o) => o.disconnect()); S.observers = [];
  if (shell) { S.shellTimers.forEach(clearInterval); S.shellTimers = []; }
}

/* ============================================================ ui helpers */
function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `<span class="dot"></span><span>${esc(msg)}</span>`;
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('leaving'); setTimeout(() => t.remove(), 300); }, 4200);
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  $('.sd-art')?.setAttribute('data-theme', theme);
  $$('[data-theme-toggle]').forEach((b) => { b.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon'); b.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`); });
}
const curTheme = () => document.documentElement.getAttribute('data-theme');
const themeBtn = (cls = 'btn btn-ghost btn-icon') => `<button class="${cls}" type="button" data-theme-toggle aria-label="Toggle theme">${icon(curTheme() === 'dark' ? 'sun' : 'moon')}</button>`;
document.addEventListener('click', (e) => { if (!e.target.closest('[data-theme-toggle]')) return;
  setTheme(curTheme() === 'dark' ? 'light' : 'dark');
  try { sessionStorage.setItem('sd-theme', curTheme()); } catch { /* ignore */ } // for this tab only
});
// the device switches between light and dark (by hand or at sunset): follow it, and forget a choice made with the button
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { try { sessionStorage.removeItem('sd-theme'); } catch { /* ignore */ } setTheme(e.matches ? 'dark' : 'light'); });

/** Modal dialog wrapping a form. onSubmit(form, close) may throw - the message is shown inline. */
function openModal({ title, sub = '', body, submit = 'Save', submitClass = 'btn-primary', wide = false, onSubmit, onOpen, cancel = 'Cancel', dismissable = true }) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<form class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="m-title" novalidate>
      <div class="modal-head"><div class="grow"><h3 id="m-title">${esc(title)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>
        ${dismissable ? `<button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Close">${icon('x')}</button>` : ''}</div>
      <div class="modal-body">${body}<div class="error-box hidden" data-error role="alert"></div></div>
      <div class="modal-foot">${dismissable && cancel ? `<button type="button" class="btn" data-close>${esc(cancel)}</button>` : ''}
        ${submit ? `<button type="submit" class="btn ${submitClass}" data-submit>${submit}</button>` : ''}</div>
    </form>`;
  const prevFocus = document.activeElement;
  $('#modal-root').append(back);
  const form = $('form', back);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); prevFocus?.focus?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable) close(); };
  document.addEventListener('keydown', onKey);
  if (dismissable) back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  $$('[data-close]', back).forEach((b) => b.addEventListener('click', close));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('[data-submit]', form); const errBox = $('[data-error]', form);
    errBox.classList.add('hidden'); btn.disabled = true;
    try { await onSubmit?.(form, close); } catch (err) { errBox.textContent = err.message; errBox.classList.remove('hidden'); } finally { btn.disabled = false; }
  });
  onOpen?.(form, close);
  setTimeout(() => ($('input:not([type=hidden]):not([type=checkbox]):not([disabled]), select, textarea', form) || $('[data-submit]', form))?.focus({ preventScroll: true }), 30);
  return { form, close };
}
const val = (form, name) => form.elements[name]?.value?.trim?.() ?? '';

function confirmModal(title, message, confirmLabel, onConfirm, danger = true) {
  openModal({ title, body: `<p class="muted">${esc(message)}</p>`, submit: esc(confirmLabel), submitClass: danger ? 'btn-danger' : 'btn-primary',
    onSubmit: async (f, close) => { await onConfirm(); close(); } });
}

function downloadCsv(filename, headers, rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula-injection guard
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- exports: CSV, Excel (.xlsx) and PDF (through the browser's "Save as PDF") ---------- */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** A plain ZIP file (no compression) - enough for an .xlsx workbook. */
function zipStore(files) {
  const enc = new TextEncoder(); const parts = []; const central = []; let offset = 0;
  const now = new Date(); const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const [name, text] of files) {
    const nb = enc.encode(name); const data = enc.encode(text); const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, nb.length, 2], [28, 0, 2]]
      .forEach(([o, v, n]) => (n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true)));
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4],
      [28, nb.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]].forEach(([o, v, n]) => (n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true)));
    parts.push(new Uint8Array(h.buffer), nb, data); central.push(new Uint8Array(c.buffer), nb);
    offset += 30 + nb.length + data.length;
  }
  const cdSize = central.reduce((a, x) => a + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, cdSize, 4], [16, offset, 4], [20, 0, 2]]
    .forEach(([o, v, n]) => (n === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true)));
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const xmlEsc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
function downloadXlsx(filename, headers, rows, sheet = 'Report') {
  const cell = (v, r, c, bold) => {
    const ref = `${colName(c)}${r}`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${bold ? ' s="1"' : ''}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${
    [headers, ...rows].map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i + 1, c, i === 0)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const blob = zipStore([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheet.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>'],
    ['xl/worksheets/sheet1.xml', sheetXml],
  ]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
/** PDF: a clean printable page with just this table; the browser's print window saves it as a PDF. */
function printTable(title, sub, headers, rows) {
  $('#print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'print-root';
  if (headers.length > 8) root.className = 'wide'; // many columns: landscape page
  root.innerHTML = `<h1>${esc(title)}</h1><p class="print-sub">${esc(sub)}</p><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p class="print-foot">Workforce Control · printed ${esc(new Date().toLocaleString('en-US'))}</p>`;
  document.body.append(root); document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); root.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  toast('Choose "Save as PDF" in the print window to get a PDF file');
  setTimeout(() => window.print(), 50);
}
/** CSV / Excel / PDF buttons. get() returns { name, title, sub, headers, rows }. */
const exportButtons = (id) => `<div class="export-group" id="${id}" role="group" aria-label="Export">
  <button class="btn btn-sm" type="button" data-exp="csv">${icon('download')}CSV</button>
  <button class="btn btn-sm" type="button" data-exp="xlsx">${icon('table')}Excel</button>
  <button class="btn btn-sm" type="button" data-exp="pdf">${icon('printer')}PDF</button></div>`;
function bindExport(id, get) {
  $$(`#${id} [data-exp]`).forEach((b) => b.addEventListener('click', () => {
    const d = get(); if (!d) return;
    if (b.dataset.exp === 'csv') downloadCsv(`${d.name}.csv`, d.headers, d.rows);
    else if (b.dataset.exp === 'xlsx') downloadXlsx(`${d.name}.xlsx`, d.headers, d.rows, d.title);
    else printTable(d.title, d.sub || '', d.headers, d.rows);
  }));
}
/** Staff photo when there is one, otherwise their initials. */
const staffAvatar = (s, size = '') => (s?.has_photo ? `<img class="avatar photo ${size}" src="/api/staff/${Number(s.id)}/photo?v=${encodeURIComponent(s.photo_at || '')}" alt="" loading="lazy">` : avatar(s?.name, size));
const empId = (id) => `#${String(id).padStart(4, '0')}`;
const EMP_STATUS_CLS = { Active: 'on_duty', Probation: 'on_break', Seasonal: 'brand', Suspended: 'late', Inactive: 'inactive' };
const empStatusPill = (st) => `<span class="pill ${EMP_STATUS_CLS[st] || ''}">${esc(st || 'Active')}</span>`;
/** "7 AM – 3 PM" or, for a split shift, "7 AM – 11 AM + 4 PM – 8 PM". */
const fSchedule = (s, short = true) => { const f = short ? fShiftShort : fShift; return `${f(s.shift_start, s.shift_end)}${s.split_start ? ` + ${f(s.split_start, s.split_end)}` : ''}`; };

function propertyOptions(selected, { all = true, allLabel = 'All properties' } = {}) {
  return (all ? `<option value="">${esc(allLabel)}</option>` : '') +
    S.props.map((p) => `<option value="${p.id}" ${String(p.id) === String(selected) ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}
const US_ZONES = [['America/New_York', 'Eastern'], ['America/Chicago', 'Central'], ['America/Denver', 'Mountain'], ['America/Phoenix', 'Arizona'],
  ['America/Los_Angeles', 'Pacific'], ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii']];
function tzOptions(selected) {
  let others = [];
  try { others = Intl.supportedValuesOf('timeZone').filter((z) => !US_ZONES.some(([u]) => u === z)); } catch { /* old browser */ }
  return `<optgroup label="United States">${US_ZONES.map(([z, l]) => `<option value="${z}" ${z === selected ? 'selected' : ''}>${l} time (${z.split('/').pop().replace('_', ' ')})</option>`).join('')}</optgroup>
    <optgroup label="Other time zones">${others.map((z) => `<option ${z === selected ? 'selected' : ''}>${esc(z)}</option>`).join('')}</optgroup>`;
}
const propById = (id) => S.props.find((p) => p.id === Number(id));
const emptyState = (title, ic = 'search', sub = '') => `<div class="empty">${icon(ic)}<div class="empty-title">${esc(title)}</div>${sub ? `<div class="empty-sub">${esc(sub)}</div>` : ''}</div>`;
const skeleton = () => `<div class="skel-page"><div class="skel skel-title"></div><div class="skel skel-sub"></div>
  <div class="tiles">${'<div class="card skel-tile"><div class="skel skel-line"></div><div class="skel skel-num"></div></div>'.repeat(4)}</div>
  <div class="grid-2"><div class="card skel-block"></div><div class="card skel-block"></div></div></div>`;
function tile(label, value, sub, dot, ic) {
  return `<div class="card tile"><div class="t-label">${dot ? `<span class="dot dot-${dot}"></span>` : ''}<span>${esc(label)}</span>${ic ? `<span class="tile-icon">${icon(ic)}</span>` : ''}</div>
    <div class="t-value">${esc(value)}</div><div class="t-sub">${esc(sub)}</div></div>`;
}
function setMeters(root = document) { $$('.meter-fill[data-w]', root).forEach((m) => { m.style.width = `${Math.max(0, Math.min(100, Number(m.dataset.w)))}%`; }); }

/* ============================================================ notifications */
const N = { list: [], loaded: false, at: 0, // at: when the list was last asked for
  toasted: new Set(), dismissed: new Set(JSON.parse(localStorage.getItem('sd-dismissed') || '[]')) };
const NOTE_ICON = { break_overdue: 'coffee', break_ending: 'coffee', missing_checkout: 'logout', not_checked_in: 'clock', overtime: 'timer', overtime_soon: 'timer',
  late: 'alert', security: 'lock', no_manager: 'building', announcement: 'megaphone', break_request: 'coffee', break_review: 'heart', leave_request: 'plane', billing: 'card',
  correction_request: 'edit', document: 'note', shift_soon: 'clock', shift_changed: 'calendar', shift_notice: 'calendar', task: 'check', department: 'layers', no_location: 'pin' };
const visibleNotes = (pid) => N.list.filter((n) => !N.dismissed.has(n.id) && (!pid || n.property_id === Number(pid)));
function saveDismissed() { localStorage.setItem('sd-dismissed', JSON.stringify([...N.dismissed])); }

/** An employee's messages (n:12) are marked as read on the server, so they stay read on every device. */
async function markRead(ids) {
  const own = ids.filter((id) => id.startsWith('n:'));
  if (!own.length) return;
  N.list = N.list.filter((n) => !own.includes(n.id)); renderBell(); renderNotePanels();
  await api('POST', '/api/me/notifications/read', { ids: own.map((id) => Number(id.slice(2))) });
}
async function pollNotifications() {
  N.at = Date.now();
  try { N.list = await api('GET', '/api/notifications'); } catch { return; }
  const ids = new Set(N.list.map((n) => n.id));
  N.dismissed = new Set([...N.dismissed].filter((id) => ids.has(id))); saveDismissed();
  for (const n of N.list) {
    if (n.severity === 'critical' && !N.dismissed.has(n.id) && !N.toasted.has(n.id)) {
      if (N.loaded) toast(`${n.title} - ${n.message}`, 'error');
      N.toasted.add(n.id);
    }
  }
  N.loaded = true;
  renderBell(); renderNotePanels();
}

function noteItem(n) {
  const href = isEmployee() || n.id.startsWith('n:') ? n.link : isOwner() && n.staff_id ? `#/managers/${n.staff_id}` : isMulti() && ['break_request', 'leave_request'].includes(n.type) ? `#/properties/${n.property_id}`
    : ['break_request', 'break_review', 'leave_request', 'correction_request', 'task'].includes(n.type) ? n.link : n.staff_id ? `#/staff/${n.staff_id}` : n.link || '';
  return `<li class="note-item ${n.severity}">
    <span class="note-ic">${icon(NOTE_ICON[n.type] || 'bell')}</span>
    <${href ? `a href="${href}"` : 'div'} class="note-body">
      <span class="note-title">${esc(n.title)}</span>
      <span class="note-msg">${esc(n.message)}</span>
      <span class="note-meta">${isMulti() && n.property_name ? `${esc(n.property_name)} · ` : ''}${n.author ? `From ${esc(n.author)} · ` : ''}${esc(timeAgo(n.at))}</span>
    </${href ? 'a' : 'div'}>
    <button class="btn btn-ghost btn-icon btn-xs" data-dismiss="${esc(n.id)}" aria-label="Dismiss" title="Dismiss">${icon('x')}</button></li>`;
}
function renderBell() {
  const b = $('#bell'); if (!b) return;
  const list = visibleNotes();
  const urgent = list.filter((n) => n.severity !== 'info').length;
  b.dataset.count = urgent ? String(urgent > 99 ? '99+' : urgent) : list.length ? '•' : '';
  b.setAttribute('aria-label', `Notifications${urgent ? `, ${urgent} need attention` : ''}`);
  const panel = $('#note-dropdown .note-list');
  if (panel) panel.innerHTML = list.length ? list.map(noteItem).join('') : `<li>${emptyState("You're all caught up", 'check', isEmployee() ? 'Messages about your leave, documents and shifts appear here.' : 'Alerts about breaks, late arrivals and missed punch-outs appear here.')}</li>`;
}
function renderNotePanels() {
  $$('[data-note-panel]').forEach((p) => {
    const list = visibleNotes(p.dataset.property || '');
    const limit = Number(p.dataset.limit || 6);
    const count = $(`[data-note-count="${p.dataset.notePanel}"]`);
    if (count) count.innerHTML = list.length ? pill(list.some((n) => n.severity === 'critical') ? 'late' : list.some((n) => n.severity === 'warning') ? 'on_break' : 'brand', `${list.length} active`) : pill('on_duty', 'All clear');
    p.innerHTML = list.length ? `<ul class="note-list">${list.slice(0, limit).map(noteItem).join('')}</ul>${list.length > limit ? `<button class="btn btn-ghost btn-sm more-notes" data-open-bell>View all ${list.length} alerts</button>` : ''}`
      : emptyState('All clear', 'check', isEmployee() ? 'Nothing needs your attention.' : 'No breaks running over, no missed punch-ins.');
  });
}
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-dismiss]');
  if (d) { e.preventDefault(); e.stopPropagation(); N.dismissed.add(d.dataset.dismiss); saveDismissed(); renderBell(); renderNotePanels(); markRead([d.dataset.dismiss]).catch(() => {}); return; }
  if (e.target.closest('[data-open-bell]')) { e.stopPropagation(); window.scrollTo(0, 0); toggleDropdown('note-dropdown', true); return; }
  if (e.target.closest('#bell')) { e.stopPropagation(); toggleDropdown('note-dropdown'); return; }
  if (e.target.closest('#user-btn')) { e.stopPropagation(); toggleDropdown('user-dropdown'); return; }
  if (!e.target.closest('.dropdown')) closeDropdowns();
  else if (e.target.closest('.dropdown a')) closeDropdowns();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDropdowns(); });
function toggleDropdown(id, force) {
  const el = $(`#${id}`); if (!el) return;
  const open = force ?? el.classList.contains('hidden');
  closeDropdowns();
  el.classList.toggle('hidden', !open);
  $(`[aria-controls="${id}"]`)?.setAttribute('aria-expanded', String(open));
}
function closeDropdowns() { $$('.dropdown').forEach((d) => d.classList.add('hidden')); $$('[aria-controls]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }

/* ============================================================ router */
const ALL = ['superadmin', 'owner', 'manager', 'employee'];
// Each role has its own panel: super admin -> owners; owner -> hotels and managers; manager -> one hotel;
// employee -> only their own record.
const ROUTES = {
  dashboard: { title: 'Dashboard', icon: 'dashboard', roles: ALL,
    render: (el) => (isAdmin() ? viewPlatformHome(el) : isOwner() ? viewOverview(el) : isEmployee() ? viewEmployeeHome(el) : viewPropertyDashboard(el, S.me.property_id)) },
  attendance: { title: 'My attendance', icon: 'list', roles: ['employee'], perm: 'history_view', render: (el) => viewMyAttendance(el) },
  documents: { title: 'My documents', icon: 'note', roles: ['employee'], render: (el) => viewMyDocuments(el) },
  notifications: { title: 'Notifications', icon: 'bell', roles: ['employee'], render: (el) => viewMyNotifications(el) },
  owners: { title: 'Owners', icon: 'briefcase', roles: ['superadmin'], render: viewOwners, detail: viewOwnerDetail },
  properties: { title: 'My Hotels', icon: 'building', roles: ['owner'], render: viewProperties, detail: viewOwnerHotel },
  managers: { title: 'Managers', icon: 'shield', roles: ['owner'], render: viewOwnerManagers, detail: (el, id) => viewProfile(el, id) },
  staff: { title: () => (isOwner() ? 'All Employees' : 'Staff'), icon: 'users', roles: ['owner', 'manager'], render: (el) => (isOwner() ? viewOwnerEmployees(el) : viewStaff(el)), detail: viewProfile },
  tasks: { title: () => (isEmployee() ? 'My tasks' : 'Tasks'), icon: 'check', roles: ['manager', 'employee'], render: (el) => (isEmployee() ? viewMyTasks(el) : viewTasks(el)) },
  clock: { title: 'Live attendance', icon: 'clock', roles: ['manager'], render: viewClock },
  breaks: { title: 'Breaks', icon: 'coffee', roles: ['manager'], render: viewBreaks },
  shifts: { title: () => (isEmployee() ? 'My shifts' : 'Shifts'), icon: 'calendar', roles: ['manager', 'employee'], render: (el) => (isEmployee() ? viewMyShifts(el) : viewShifts(el)) },
  leave: { title: () => (isEmployee() ? 'My leave' : 'Leave'), icon: 'plane', roles: ['manager', 'employee'], render: (el) => (isEmployee() ? viewMyLeave(el) : viewLeave(el)) },
  departments: { title: 'Departments', icon: 'layers', roles: ['manager'], render: viewDepartments },
  logs: { title: () => (isOwner() ? 'Manager attendance' : 'Attendance logs'), icon: 'list', roles: ['owner', 'manager'], render: (el) => (isOwner() ? viewOwnerManagerLogs(el) : viewLogs(el)) },
  mytime: { title: 'My attendance', icon: 'timer', roles: ['manager'], render: (el) => viewProfile(el, S.me.staff_id) },
  reports: { title: () => (isMulti() ? 'Reports & Analytics' : 'Reports'), icon: 'chart', roles: ['superadmin', 'owner', 'manager'], perm: 'reports_view', render: (el) => (isAdmin() ? viewPlatformAnalytics(el) : isOwner() ? viewAnalytics(el) : viewReports(el)) },
  announcements: { title: () => (isManager() ? 'Announcements' : 'Notifications & Announcements'), icon: 'megaphone', roles: ['superadmin', 'owner', 'manager'], render: viewAnnouncements },
  audit: { title: () => (isManager() ? 'My audit log' : 'Audit Logs'), icon: 'history', roles: ['superadmin', 'owner', 'manager'], render: viewAudit },
  roles: { title: 'Roles & Permissions', icon: 'userKey', roles: ['superadmin'], render: viewRoles },
  settings: { title: () => (isAdmin() ? 'Platform Settings' : isOwner() ? 'Settings' : 'Hotel settings'), icon: 'settings', roles: ['superadmin', 'owner', 'manager'],
    render: (el) => (isAdmin() ? viewSettings(el) : isOwner() ? viewOwnerSettings(el) : viewHotelSettings(el)) },
  billing: { title: 'Subscriptions & Billing', icon: 'card', roles: ['superadmin'], render: viewBilling },
  system: { title: 'System Health & Backups', icon: 'activity', roles: ['superadmin'], render: viewSystem },
  payroll: { title: 'Payroll', icon: 'dollar', roles: ['superadmin', 'owner', 'manager'], render: (el) => (isAdmin() ? viewPayrollOverview(el) : viewPayroll(el)), detail: viewPayrollRun },
  pay: { title: () => (isManager() ? 'My pay' : 'My salary & payslips'), icon: 'card', roles: ['employee', 'manager'], render: viewMyPay },
  profile: { title: 'My Profile', icon: 'user', roles: ALL, render: viewMyProfile },
};
const routeTitle = (k) => (typeof ROUTES[k].title === 'function' ? ROUTES[k].title() : ROUTES[k].title);
const routeAllowed = (k) => ROUTES[k] && ROUTES[k].roles.includes(S.me.role) && (!ROUTES[k].perm || isMulti() || can(ROUTES[k].perm));

async function loadSession() {
  try {
    // theme.js already asked while this file was loading
    const early = window.sdStart; window.sdStart = null;
    const res = early ? await early : null;
    if (res?.status === 401) return false;
    startSession(res?.ok ? await res.json() : await api('GET', '/api/me'));
    return true;
  } catch { return false; }
}
/** Signing in and GET /api/me give the same answer: the person, the rules, their hotels and the fixed lists. */
function startSession(d) { S.me = d.user; S.settings = d.settings; S.props = d.props; S.meta = d.meta; }

async function router() {
  clearTimers();
  $('#modal-root').innerHTML = '';
  if (!S.me && !(await loadSession())) return viewLogin();
  if (S.me.must_change_password) return viewForcePassword();
  if (S.me.must_setup_2fa) return viewForce2fa();
  const [name, idPart] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  const r = ROUTES[name];
  if (!r || !routeAllowed(name) || (idPart && !r.detail)) { location.replace('#/dashboard'); return; }
  S.crumbs = isMulti() ? [[routeTitle(name)]] : [[S.me.property_name], [routeTitle(name)]];
  renderShell(name);
  S.shellTimers = S.timers; S.timers = [];
  const content = $('#content');
  content.innerHTML = skeleton();
  window.scrollTo(0, 0);
  const page = S.page = { draw: (el) => (idPart ? r.detail(el, Number(idPart)) : r.render(el)), urls: new Set(), fromCache: false, fresh: false, touched: false };
  if (!await drawPage(page, content) || S.page !== page) return;
  page.shown = new Map([...page.urls].map((u) => [u, CACHE.get(u)?.text]));
  if (page.fromCache) refreshPage(page); // shown from the copy: now see whether the server has something newer
  else { content.classList.remove('enter'); void content.offsetWidth; content.classList.add('enter'); }
}
async function drawPage(page, content) {
  S.opening = page;
  try { await page.draw(content); } catch (err) {
    if (err.status === 401) return false;
    if (S.page === page) content.innerHTML = `<div class="card">${emptyState(err.message, 'alert')}</div>`;
  } finally { if (S.opening === page) S.opening = null; }
  if (S.page !== page) return false;
  renderCrumbs(); setMeters(content); renderBell(); renderNotePanels();
  return true;
}
/**
 * Gets the open page's data again and, only if it changed, draws the page again in place: no empty screen and no jump to the top.
 * Left alone while a window or menu is open, and after opening from a copy once someone has started using the page.
 */
async function refreshPage(page = S.page, always = false) {
  if (!page || page.busy || document.hidden) return;
  const before = new Map([...page.urls].map((u) => [u, page.shown?.get(u) ?? CACHE.get(u)?.text]));
  page.busy = true;
  try { await Promise.all([...page.urls].map((u) => api('GET', u))); } catch { return; } finally { page.busy = false; }
  const inUse = () => $('.modal-backdrop') || $('.dropdown:not(.hidden)') || (!always && page.touched);
  if (S.page !== page || !S.me || inUse()) return;
  const now = new Map([...page.urls].map((u) => [u, CACHE.get(u)?.text]));
  if ([...now.values()].includes(undefined) || [...now].every(([u, t]) => t === before.get(u))) return; // something was saved meanwhile, or nothing changed
  const top = window.scrollY; const old = $('#content');
  const content = document.createElement('main'); content.className = 'content'; content.id = 'content';
  clearTimers(false); page.fresh = true;
  old.replaceWith(content); // a new element, so that nothing listens twice
  await drawPage(page, content);
  page.fresh = false; page.shown = now;
  if (S.page === page) window.scrollTo(0, top);
}
for (const type of ['pointerdown', 'keydown', 'input']) document.addEventListener(type, (e) => { if (S.page && e.target.closest?.('#content')) S.page.touched = true; }, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me && S.shellTimers.length && Date.now() - N.at > 30000) pollNotifications(); });
window.addEventListener('hashchange', router);

/* ============================================================ shell */
function navGroups() {
  const groups = isAdmin() ? [['Overview', ['dashboard', 'owners']], ['Analytics & Control', ['reports', 'payroll', 'announcements', 'audit', 'roles']],
    ['Platform Management', ['settings', 'billing', 'system', 'profile']]]
    : isOwner() ? [['Overview', ['dashboard', 'properties', 'managers', 'staff']], ['Pay', ['payroll']], ['Insights', ['logs', 'reports', 'announcements', 'audit']], ['Account', ['settings', 'profile']]]
    : isManager() ? [['Daily operations', ['dashboard', 'clock', 'shifts', 'tasks', 'leave', 'breaks', 'logs']], ['Team', ['staff', 'departments', 'payroll']], ['Insights', ['reports', 'audit']],
      ['From the owner', ['announcements', 'settings']], ['Account', ['mytime', 'pay', 'profile']]]
    : [['My work', ['dashboard', 'tasks', 'attendance', 'shifts', 'leave']], ['My record', ['pay', 'documents', 'notifications', 'profile']]];
  return groups.map(([l, keys]) => [l, keys.filter(routeAllowed)]).filter(([, keys]) => keys.length);
}
function setCrumbs(list) { S.crumbs = list; renderCrumbs(); }
function renderCrumbs() {
  const c = $('#crumbs'); if (!c) return;
  c.innerHTML = S.crumbs.filter((x) => x[0]).map(([label, href], i, a) => (i < a.length - 1 && href
    ? `<a href="${href}">${esc(label)}</a><span class="sep">${icon('chevron')}</span>`
    : i < a.length - 1 ? `<span class="crumb-muted">${esc(label)}</span><span class="sep">${icon('chevron')}</span>` : `<span aria-current="page">${esc(label)}</span>`)).join('');
}

function renderShell(active) {
  const tz = homeTz();
  const navHtml = navGroups().map(([label, keys]) => `${label ? `<div class="nav-label">${label}</div>` : ''}${keys.map((k) =>
    `<a href="#/${k}" title="${esc(routeTitle(k))}" class="${k === active ? 'active' : ''}" ${k === active ? 'aria-current="page"' : ''}>${icon(ROUTES[k].icon)}<span>${esc(routeTitle(k))}</span></a>`).join('')}`).join('');
  const bottom = (isAdmin() ? [['dashboard', 'Home'], ['owners', 'Owners'], ['reports', 'Reports'], ['billing', 'Billing']]
    : isOwner() ? [['dashboard', 'Home'], ['properties', 'Hotels'], ['managers', 'Managers'], ['logs', 'Attendance']]
    : isEmployee() ? [['dashboard', 'Home'], ['tasks', 'Tasks'], ['leave', 'Leave'], ['notifications', 'Alerts']]
    : [['dashboard', 'Home'], ['clock', 'Live'], ['tasks', 'Tasks'], ['shifts', 'Shifts']]).filter(([k]) => routeAllowed(k));
  $('#app').className = '';
  $('#app').innerHTML = `
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/dashboard"><span class="brand-mark">${icon('clock')}</span>
        <span class="brand-text"><span class="brand-name">Workforce Control</span><span class="brand-sub panel-name">${esc(PANEL[S.me.role])}</span></span></a>
      <a class="side-user" href="#/profile" title="My Profile">${meAvatar('sm')}<span class="side-text"><b>${esc(S.me.name)}</b>
        <span class="role-chip ${esc(S.me.role)}">${esc(ROLE_LABEL[S.me.role])}</span></span></a>
      ${isAdmin() ? '' : isOwner() ? (S.me.company ? `<div class="side-card"><span class="side-ic">${icon('briefcase')}</span><span class="side-text"><b>${esc(S.me.company)}</b><span>${S.props.length} propert${S.props.length === 1 ? 'y' : 'ies'}</span></span></div>` : '') : `<div class="side-card"><span class="side-ic">${icon('building')}</span><span class="side-text"><b>${esc(S.me.property_name)}</b><span>${esc(S.me.property_city || '')}</span></span></div>`}
      <nav class="nav" aria-label="Main">${navHtml}</nav>
      <div class="sidebar-foot">
        <button class="nav-logout" type="button" id="side-logout" title="Logout">${icon('logout')}<span>Logout</span></button>
      </div>
    </aside>
    <div class="scrim" id="scrim"></div>
    <div class="main">
      <header class="topbar">
        <button class="btn btn-ghost btn-icon menu-btn" id="btn-menu" aria-label="Open menu">${icon('menu')}</button>
        <nav class="crumbs grow" id="crumbs" aria-label="Breadcrumb"></nav>
        <div class="clock-chip" title="${esc(tz)}">${icon('clock')}<span id="top-clock">${fTime(new Date(), tz)}</span><span class="tz">${esc(tzShort(tz))}</span></div>
        <div class="dd-wrap">
          <button class="btn btn-ghost btn-icon bell" id="bell" aria-haspopup="true" aria-controls="note-dropdown" aria-expanded="false" aria-label="Notifications">${icon('bell')}</button>
          <div class="dropdown note-dropdown hidden" id="note-dropdown" role="dialog" aria-label="Notifications">
            <div class="dd-head"><b>Notifications</b><button class="btn btn-ghost btn-sm" id="dismiss-all">Dismiss all</button></div>
            <ul class="note-list"></ul>
            <div class="dd-foot">Alerts refresh every 30 seconds. A dismissed alert returns if the situation changes.</div>
          </div>
        </div>
        ${themeBtn()}
        <div class="dd-wrap">
          <button class="user-btn" id="user-btn" aria-haspopup="true" aria-controls="user-dropdown" aria-expanded="false" aria-label="Account menu">${meAvatar('sm')}<span class="user-name">${esc(firstName(S.me.name))}</span></button>
          <div class="dropdown user-dropdown hidden" id="user-dropdown">
            <div class="dd-user">${meAvatar()}<div><b>${esc(S.me.name)}</b><span class="mono-sm">${esc(S.me.username)}</span><span class="role-tag">${esc(roleTag())}</span></div></div>
            <a class="dd-item" href="#/profile">${icon('user')}My Profile</a>
            <a class="dd-item" href="#/profile">${icon('shield')}MFA &amp; sign-in security</a>
            <button class="dd-item" id="btn-pw">${icon('key')}Change password</button>
            <div class="dd-sep"></div>
            <button class="dd-item danger" id="btn-logout">${icon('logout')}Logout</button>
          </div>
        </div>
      </header>
      ${S.me.default_password && !S.me.must_change_password ? `<div class="banner warn top-banner">${icon('lock')}<span class="grow"><b>You're still using the initial password.</b> Change it so only you can sign in to this account.</span><button class="btn btn-sm" id="banner-pw">Change password</button></div>` : ''}
      <main class="content" id="content"></main>
    </div>
    <nav class="bottom-nav" aria-label="Quick navigation">
      ${bottom.map(([k, l]) => `<a href="#/${k}" class="${k === active ? 'active' : ''}" ${k === active ? 'aria-current="page"' : ''}>${icon(ROUTES[k].icon)}<span>${l}</span></a>`).join('')}
      <button type="button" id="btn-more" aria-label="More options">${icon('menu')}<span>More</span></button>
    </nav>
  </div>`;
  renderCrumbs();
  every(1000, () => { const c = $('#top-clock'); if (c) c.textContent = fTime(new Date(), tz); });
  const sb = $('#sidebar'); const scrim = $('#scrim');
  const toggle = (open) => { sb.classList.toggle('open', open); scrim.classList.toggle('open', open); };
  $('#btn-menu').onclick = () => toggle(true);
  $('#btn-more').onclick = () => toggle(true);
  scrim.onclick = () => toggle(false);
  $$('.nav a').forEach((a) => a.addEventListener('click', () => toggle(false)));
  const logout = async () => { try { await api('POST', '/api/auth/logout'); } catch { /* ignore */ } S.me = null; N.list = []; N.loaded = false; location.hash = '#/login'; viewLogin(); };
  $('#btn-logout').onclick = logout;
  $('#side-logout').onclick = logout;
  $('#btn-pw').onclick = () => { closeDropdowns(); changePasswordModal(false); };
  $('#banner-pw')?.addEventListener('click', () => changePasswordModal(false));
  $('#dismiss-all').onclick = (e) => { e.stopPropagation(); const ids = visibleNotes().map((n) => n.id); ids.forEach((id) => N.dismissed.add(id)); saveDismissed(); renderBell(); renderNotePanels(); markRead(ids).catch(() => {}); };
  // opening another page does not ask again straight away, unless something was saved
  if (Date.now() - N.at > 15000) pollNotifications();
  every(30000, () => { if (!document.hidden) pollNotifications(); });
}

/** Shown instead of "Punch in" once today's shift has been punched in and out. */
/** Punch in button, or why punch-in is closed. The server applies the same rules (s.clock). */
function checkInAction(s, button) {
  const c = s.clock; const closed = (why, more) => `<span class="pill inactive shift-done">${icon('lock', 'pill-ic')}${why}</span><span class="hint">${more}</span>`;
  if (c && c.need_location && !c.location_set) return closed('Punch-in not possible yet', 'The owner must set the location of this hotel first');
  if (!c || c.open) return button;
  const next = c.next ? `Next shift: ${esc(c.next.text)}. Punch-in opens at ${esc(fTime(c.next.opens, s.timezone))}` : 'No shift in the next two weeks';
  if (c.on_leave) return closed('On approved leave', next);
  return s.shift_done ? `${shiftDoneNote()}` : closed('Punch-in is closed', next);
}

/* ---------- location for punch-in and punch-out ---------- */
/** The most precise position the device gives within a few seconds. Asked for once, only when someone punches in or out. */
function getLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation || !window.isSecureContext) { reject(new Error('This browser cannot share its location. Open ShiftDesk in Chrome, Safari, Edge or Firefox over https.')); return; }
    let best = null; let done = false; let watch; let timer;
    const finish = (message) => {
      if (done) return; done = true; clearTimeout(timer); navigator.geolocation.clearWatch(watch);
      if (best) resolve(best); else reject(new Error(message));
    };
    const late = 'Your location could not be found in time. Turn on GPS, move near a window and try again.';
    watch = navigator.geolocation.watchPosition((p) => {
      const c = p.coords;
      if (!best) { clearTimeout(timer); timer = setTimeout(() => finish(late), 8000); } // a first reading is often vague: wait a little for a better one
      if (!best || c.accuracy < best.accuracy) best = { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy };
      if (best.accuracy <= 50) finish();
    }, (e) => finish(e.code === 1 ? 'Location access is blocked. Allow location for this site in your browser settings (and turn on location on your device), then try again.'
      : e.code === 2 ? 'Your device could not find its location. Turn on GPS or Wi-Fi and try again.' : late), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    timer = setTimeout(() => finish(late), 60000); // also covers a permission question nobody answers
  });
}
const locationBox = (type, s) => (['in', 'out'].includes(type) && s.clock?.need_location ? `<ul class="checks">
    ${type === 'in' && s.clock.open ? `<li class="ok">${icon('check')}<span><b>Shift</b> ${esc(s.clock.open.text)}</span></li>` : ''}
    <li data-loc>${icon('pin')}<span></span></li></ul>` : '');
/** Finds the position while the dialog is open. get() waits for it; again() looks once more. */
function locationCheck(form, place) {
  const li = $('[data-loc]', form); if (!li) return { get: async () => undefined, again() {} };
  let pending;
  const show = (cls, html) => { li.className = cls; $('span', li).innerHTML = html; };
  const start = () => {
    show('busy', '<b>Location</b> Finding where you are…');
    pending = getLocation();
    pending.then((p) => show('ok', `<b>Location</b> Found, accurate to ${Math.round(p.accuracy)} m. You must be ${esc(place)}.`),
      (e) => show('bad', `<b>Location</b> ${esc(e.message)} <button type="button" class="btn btn-sm" data-loc-retry>Try again</button>`));
  };
  li.addEventListener('click', (e) => { if (e.target.closest('[data-loc-retry]')) start(); });
  start();
  return { get: () => pending, again: start };
}
const within = (s, name) => `within ${s.clock?.radius ?? 200} m of ${name}`;
const shiftDoneNote = () => `<span class="pill brand shift-done">${icon('check', 'pill-ic')}Shift completed today</span><span class="hint">Next punch-in at the next scheduled shift</span>`;

function myProfileModal(done = () => router()) {
  const needPhone = S.me.role === 'manager';
  openModal({
    title: 'Edit my profile', sub: 'Your username is created from your first name and role, so it changes if your first name changes.',
    body: `<div class="field"><label for="mp-name">Full name</label><input class="input" id="mp-name" name="name" value="${esc(S.me.name)}" maxlength="80" required autocomplete="name"></div>
      ${S.me.staff_id || isOwner() ? `<div class="field"><label for="mp-phone">Contact number${needPhone ? '' : ' (optional)'}</label><input class="input" id="mp-phone" name="phone" type="tel" value="${esc(S.me.phone)}" maxlength="25" autocomplete="tel" inputmode="tel" placeholder="(305) 555-0123" ${needPhone ? 'required' : ''}>
        <p class="hint">${needPhone ? 'The owner and your staff use this number to reach you.' : isOwner() ? 'The ShiftDesk team and your managers use this number to reach you.' : 'Your manager uses this number to reach you.'}</p></div>` : ''}
      <div class="field"><label for="mp-email">Email (for contact, optional)</label><input class="input" id="mp-email" name="email" type="email" value="${esc(S.me.email)}" maxlength="120" autocomplete="email"></div>`,
    submit: 'Save profile',
    onSubmit: async (f, close) => {
      const d = await api('PUT', '/api/me', { name: val(f, 'name'), email: val(f, 'email'), phone: val(f, 'phone') });
      S.me = d.user; close();
      toast(d.username_changed ? `Profile updated. Your new username is ${d.user.username}` : 'Profile updated');
      done();
    },
  });
}

function changePasswordModal(forced) {
  openModal({
    title: forced ? 'Set a new password' : 'Change password',
    sub: forced ? `Your password was set by ${isEmployee() ? 'your manager' : 'someone else'}. Choose your own to continue.` : 'Other devices signed in to this account will be signed out.',
    dismissable: !forced, submit: 'Update password',
    body: `<div class="field"><label for="pw-cur">Current password</label><input class="input" id="pw-cur" name="current" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pw-new">New password</label><input class="input" id="pw-new" name="next" type="password" autocomplete="new-password" minlength="8" required>
      <span class="hint">At least 8 characters, with a letter and a number.</span></div>
      <div class="field"><label for="pw-new2">Confirm new password</label><input class="input" id="pw-new2" name="next2" type="password" autocomplete="new-password" required></div>`,
    onSubmit: async (f, close) => {
      if (f.elements.next.value !== f.elements.next2.value) throw new Error('The new passwords do not match');
      await api('POST', '/api/me/password', { current: f.elements.current.value, next: f.elements.next.value });
      const wasForced = S.me.must_change_password;
      S.me.must_change_password = false; S.me.default_password = false;
      close(); toast('Password updated');
      if (wasForced) S.me = null; // load everything again now that the account is unlocked
      router();
    },
  });
}

/** A password set by an owner or admin must be replaced first. The server refuses everything else until then. */
function viewForcePassword() {
  clearTimers();
  $('#modal-root').innerHTML = '';
  $('#app').className = '';
  $('#app').innerHTML = `<div class="force-2fa"><div class="theme-float">${themeBtn()}</div>
    <div class="card force-card"><div class="row"><span class="brand-mark">${icon('lock')}</span><div class="grow"><h1>Choose your own password</h1>
      <p class="muted">Hi ${esc(firstName(S.me.name))}. Your password was set by someone else, so you need to choose your own before you can continue.</p></div></div>
      <div class="row"><button class="btn btn-primary" type="button" id="fp-go">${icon('key')}Choose a password</button>
        <button class="btn btn-ghost" type="button" id="fp-out">${icon('logout')}Sign out</button></div></div></div>`;
  $('#fp-go').onclick = () => changePasswordModal(true);
  $('#fp-out').onclick = async () => { try { await api('POST', '/api/auth/logout'); } catch { /* ignore */ } S.me = null; viewLogin(); };
  changePasswordModal(true);
}

/* ============================================================ login */
function viewLogin() {
  clearTimers(); clearCache(); S.page = null; N.at = 0;
  $('#modal-root').innerHTML = '';
  if (location.hash !== '#/login') history.replaceState(null, '', '#/login');
  $('#app').className = '';
  $('#app').innerHTML = `
  <div class="login">
    <div class="login-art">${loginArt(curTheme())}</div>
    <main class="login-form-wrap">
      <div class="theme-float">${themeBtn()}</div>
      <form class="login-form" id="login-form" novalidate>
        <div class="login-head"><h1>Sign in</h1><p class="muted">Welcome back. Sign in to manage attendance.</p></div>
        <div class="field"><label for="l-user">Username</label><input class="input input-lg" id="l-user" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Enter your username" required></div>
        <div class="field"><label for="l-pw">Password</label>
          <div class="pw-field"><input class="input input-lg" id="l-pw" name="password" type="password" autocomplete="current-password" required>
          <button class="btn btn-ghost btn-icon" type="button" id="l-show" aria-label="Show password">${icon('eye')}</button></div></div>
        <div class="error-box hidden" id="l-err" role="alert"></div>
        <button class="btn btn-primary btn-lg" type="submit" id="l-submit">Sign in ${icon('login')}</button>
      </form>
    </main>
    <footer class="login-foot">© 2026 ShiftDesk - A product by Tomatovation pvt. ltd.</footer>
  </div>`;
  setArtClock($('.sd-art')); every(20000, () => { const art = $('.sd-art'); if (art) setArtClock(art); });
  const f = $('#login-form');
  $('#l-show').onclick = () => { const show = f.password.type === 'password'; f.password.type = show ? 'text' : 'password'; $('#l-show').setAttribute('aria-label', show ? 'Hide password' : 'Show password'); };
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#l-err'); err.classList.add('hidden');
    const btn = $('#l-submit'); btn.disabled = true;
    try {
      const r = await api('POST', '/api/auth/login', { username: f.username.value.trim(), password: f.password.value });
      if (r.two_factor) return loginCodeStep(r.ticket, f.username.value.trim().toLowerCase());
      afterLogin(r);
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); } finally { btn.disabled = false; }
  });
  setTimeout(() => f.username.focus(), 30);
}
function afterLogin(d) {
  startSession(d);
  N.toasted.clear(); N.loaded = false;
  if (location.hash === '#/dashboard') router(); else location.hash = '#/dashboard';
}
/** Second sign-in step for accounts with 2-step verification turned on. */
function loginCodeStep(ticket, username) {
  const wrap = $('.login-form-wrap');
  const form = document.createElement('form');
  form.className = 'login-form'; form.noValidate = true;
  form.innerHTML = `
    <span class="brand-mark lg">${icon('shield')}</span>
    <div><h1>2-step verification</h1><p class="muted">Open <b>Google Authenticator</b> (or the authenticator app you set up) on your phone and enter the 6-digit code shown for <b>ShiftDesk</b>.</p></div>
    <div class="signed-as">${icon('user')}<span>${esc(username)}</span></div>
    <div class="field"><label for="l-code" id="l-code-label">6-digit code</label>
      <input class="input input-lg code-input" id="l-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="7" placeholder="123 456" required></div>
    <div class="error-box hidden" id="c-err" role="alert"></div>
    <button class="btn btn-primary btn-lg" type="submit" id="c-submit">Verify and sign in ${icon('check')}</button>
    <button class="btn btn-ghost btn-sm" type="button" id="c-recovery">${icon('key')}<span>Use a recovery code instead</span></button>
    <p class="hint center">The code changes every 30 seconds. Lost your phone? Use one of your recovery codes, or ask the person who manages your account to reset 2-step verification.</p>
    <button class="btn btn-ghost" type="button" id="c-back">${icon('back')}Use a different account</button>`;
  $('.login-form', wrap).replaceWith(form);
  const input = $('#l-code', form);
  let recovery = false;
  // a recovery code looks like ABCD-EFGH and is used once
  $('#c-recovery', form).onclick = () => {
    recovery = !recovery;
    $('#l-code-label', form).textContent = recovery ? 'Recovery code' : '6-digit code';
    $('#c-recovery span', form).textContent = recovery ? 'Use the code from my app instead' : 'Use a recovery code instead';
    Object.assign(input, { value: '', maxLength: recovery ? 9 : 7, placeholder: recovery ? 'ABCD-EFGH' : '123 456', inputMode: recovery ? 'text' : 'numeric' });
    input.autocomplete = recovery ? 'off' : 'one-time-code'; input.pattern = recovery ? '.*' : '[0-9]*';
    input.focus();
  };
  input.addEventListener('input', () => {
    if (recovery) { input.value = input.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''); return; }
    const digits = input.value.replace(/\D/g, '').slice(0, 6);
    input.value = digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits;
    if (digits.length === 6) form.requestSubmit();
  });
  $('#c-back', form).onclick = () => viewLogin();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#c-err', form); err.classList.add('hidden');
    const btn = $('#c-submit', form); if (btn.disabled) return; btn.disabled = true;
    try {
      const r = await api('POST', '/api/auth/2fa', { ticket, code: recovery ? input.value.trim() : input.value.replace(/\D/g, '') });
      if (recovery) toast(`Signed in with a recovery code. ${r.user.recovery_codes_left} left - make new ones in My Profile if you are running low.`);
      afterLogin(r);
    } catch (ex) {
      err.textContent = ex.message; err.classList.remove('hidden'); input.value = ''; input.focus();
      if (/again/.test(ex.message) && /password|sign in/i.test(ex.message)) setTimeout(() => viewLogin(), 2500);
    } finally { btn.disabled = false; }
  });
  setTimeout(() => input.focus(), 30);
}

/* ============================================================ shared pieces */
function greeting(tz) {
  const h = Number(hmIn(new Date(), tz).slice(0, 2));
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
function pageHead({ eyebrow = '', title, sub = '', actions = '', back = '' }) {
  return `<div class="page-head">${back}<div class="grow">${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}<h2>${title}</h2>${sub ? `<p class="page-sub">${sub}</p>` : ''}</div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div>`;
}
function feedItem(e) {
  const ev = EVENT[e.type];
  const detail = e.type === 'break_start' && e.reason_type ? ` · ${e.reason_type}` : '';
  return `<li><span class="ic ${e.type}">${icon(ev.icon)}</span><div class="grow"><div class="what"><a href="#/staff/${e.staff_id}">${esc(e.staff_name)}</a> ${esc(ev.label.toLowerCase())}${esc(detail)}
    ${e.late_minutes ? ` ${pill('late', `${e.late_minutes}m late`)}` : ''}</div>
    <div class="when">${esc(fDate(e.at, e.timezone))}, ${esc(fTime(e.at, e.timezone))}${isMulti() ? ` · ${esc(e.property_name)}` : ''}${e.note ? ` · “${esc(e.note)}”` : ''}</div></div></li>`;
}
/** Live break status against the allowance for its reason. */
function breakInfo(s) {
  const limit = S.settings.break_limits?.[s.last_reason] ?? 15;
  const left = limit - (Date.now() - Date.parse(s.last_at)) / 60000;
  if (left <= 0) return { cls: 'late', text: `Overdue ${fDur(-left * 60000)}`, limit };
  if (left <= 5) return { cls: 'on_break', text: `${Math.ceil(left)} min left`, limit };
  return { cls: 'brand', text: `${Math.ceil(left)} min left`, limit };
}
function notesCard(key, pid, title = 'Notifications', sub = 'Breaks, late arrivals and missed punch-ins') {
  return `<div class="card"><div class="card-head"><div class="grow"><h3>${icon('bell', 'h-ic')}${esc(title)}</h3><div class="sub">${esc(sub)}</div></div><span data-note-count="${key}"></span></div>
    <div data-note-panel="${key}" data-property="${pid || ''}" data-limit="6"></div></div>`;
}

/* ---------- bar chart (single series; optional highlighted last bar; hover + keyboard) ---------- */
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw || 1)); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function barChart(box, data, { format = String, noun = '', legend = null, height = 240 } = {}) {
  const draw = () => {
    const W = Math.max(240, box.clientWidth - (box.clientWidth < 500 ? 24 : 40)); const H = height;
    const m = { t: 14, r: 6, b: 30, l: 44 };
    const iw = W - m.l - m.r; const ih = H - m.t - m.b;
    const mx = Math.max(...data.map((d) => d.value), 1);
    const step = niceStep(mx / 4);
    const max = Math.max(step * 4, Math.ceil(mx / step) * step);
    const y = (v) => m.t + ih - (v / max) * ih;
    const band = iw / data.length; const bw = Math.max(3, Math.min(46, band * 0.58));
    const labelEvery = Math.ceil(data.length / Math.max(4, Math.floor(iw / 52)));
    let g = '';
    for (let v = 0; v <= max + 1e-9; v += step) g += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis-text" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${esc(format(v))}</text>`;
    let bars = '';
    data.forEach((d, i) => {
      const cx = m.l + band * i + band / 2; const x = cx - bw / 2; const top = y(d.value); const h = m.t + ih - top; const r = Math.min(4, h, bw / 2);
      const path = h > 0 ? `M${x},${m.t + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${m.t + ih} Z` : '';
      const showLabel = (data.length - 1 - i) % labelEvery === 0;
      bars += `<rect class="col-hover hidden" data-col="${i}" x="${m.l + band * i + 1}" y="${m.t}" width="${Math.max(1, band - 2)}" height="${ih}" rx="6"/>
        <path class="bar ${d.highlight ? 'today' : ''}" d="${path}"/>
        ${showLabel ? `<text class="axis-text" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>` : ''}
        <rect class="hit" data-hit="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ih}" tabindex="0" aria-label="${esc(`${d.full}: ${format(d.value)} ${noun}`)}"/>`;
    });
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="chart-svg h${height}" role="img" aria-label="Bar chart of ${esc(noun)}">${g}<line class="gridline base" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>${bars}</svg>
      <div class="tooltip hidden" role="tooltip"></div>${legend ? `<div class="legend">${legend}</div>` : ''}`;
    const tip = $('.tooltip', box);
    const show = (i) => {
      const d = data[i]; const cx = m.l + band * i + band / 2;
      $$('.col-hover', box).forEach((c) => c.classList.toggle('hidden', c.dataset.col !== String(i)));
      tip.innerHTML = `${esc(d.full)}<br><b>${esc(format(d.value))}</b> ${esc(noun)}${d.extra ? `<br><span class="tip-sub">${esc(d.extra)}</span>` : ''}`;
      tip.classList.remove('hidden');
      const padL = parseFloat(getComputedStyle(box).paddingLeft) || 0; const padT = parseFloat(getComputedStyle(box).paddingTop) || 0;
      tip.style.left = `${Math.min(Math.max(padL + cx, 80), box.clientWidth - 80)}px`; tip.style.top = `${padT + y(d.value) - 8}px`;
    };
    const hide = () => { tip.classList.add('hidden'); $$('.col-hover', box).forEach((c) => c.classList.add('hidden')); };
    $$('[data-hit]', box).forEach((h) => {
      const i = Number(h.dataset.hit);
      h.addEventListener('mouseenter', () => show(i)); h.addEventListener('focus', () => show(i));
      h.addEventListener('mouseleave', hide); h.addEventListener('blur', hide);
    });
  };
  draw();
  let lastW = box.clientWidth;
  const ro = new ResizeObserver(() => { if (Math.abs(box.clientWidth - lastW) > 2) { lastW = box.clientWidth; draw(); } });
  ro.observe(box); S.observers.push(ro);
}
function chartWithTable(el, boxSel, toggleSel, data, opts, tableHead) {
  const box = $(boxSel, el);
  const showChart = () => barChart(box, data, opts);
  const showTable = () => { box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>${tableHead[0]}</th><th class="right">${tableHead[1]}</th></tr></thead><tbody>${data.map((c) => `<tr><td>${esc(c.full)}</td><td class="right num">${esc(opts.format(c.value))}</td></tr>`).join('')}</tbody></table></div>`; };
  showChart();
  $$(`${toggleSel} [data-view]`, el).forEach((b) => b.addEventListener('click', () => {
    $$(`${toggleSel} [data-view]`, el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    S.observers.forEach((o) => o.disconnect()); S.observers = [];
    (b.dataset.view === 'chart' ? showChart : showTable)();
  }));
}
const viewToggle = (id) => `<div class="seg" id="${id}" role="group" aria-label="View as"><button class="seg-btn" aria-pressed="true" data-view="chart">${icon('chart')}<span>Chart</span></button><button class="seg-btn" aria-pressed="false" data-view="table">${icon('table')}<span>Table</span></button></div>`;
const weekChartData = (chart) => chart.map((c, i) => ({ label: i === chart.length - 1 ? 'Today' : fYmd(c.date, { weekday: 'short' }), full: fYmd(c.date, { weekday: 'long', month: 'short', day: 'numeric' }), value: c.hours, highlight: i === chart.length - 1 }));
const weekLegend = '<span><i class="sw-brand"></i>Previous days</span><span><i class="sw-accent"></i>Today so far</span>';

/* ============================================================ owner overview */
async function viewOverview(el) {
  const [d, props] = await Promise.all([api('GET', '/api/overview'), api('GET', '/api/properties')]);
  const tz = S.settings.timezone; const t = d.totals;
  S.props = props;
  el.innerHTML = `
    ${pageHead({ eyebrow: esc(fDateLong(new Date(), tz)), title: `${greeting(tz)}, ${esc(firstName(S.me.name))}`,
    sub: `${isOwner() ? esc(S.me.company || 'Your hotels') : 'Platform overview'} · ${d.platform.activeProperties} active propert${d.platform.activeProperties === 1 ? 'y' : 'ies'} · <b>${t.onDuty + t.onBreak}</b> people working right now`,
    actions: `<button class="btn" id="ov-ann">${icon('megaphone')}<span>Announcement</span></button><button class="btn" id="ov-mgr">${icon('plus')}<span>Manager</span></button><button class="btn btn-primary" id="ov-prop">${icon('plus')}<span>Property</span></button>` })}
    <div class="tiles">
      ${tile(isOwner() ? 'Your properties' : 'Registered properties', d.platform.properties, `${d.platform.activeProperties} active · ${t.hotels} hotels/inns · ${t.motels} motels`, null, 'building')}
      ${tile('Managers', d.platform.managers, `${d.managers.filter((m) => m.active && m.totp_enabled).length} with 2-step verification`, null, 'shield')}
      ${tile('Employees', d.platform.employees, `${d.platform.departments} departments${d.platform.pendingCorrections ? ` · ${d.platform.pendingCorrections} correction request${d.platform.pendingCorrections > 1 ? 's' : ''} waiting` : ''}`, null, 'users')}
      ${tile('Working right now', t.onDuty + t.onBreak, `${t.onBreak} on break · ${d.platform.signIns24h} sign-ins in 24h`, 'good')}
    </div>
    <div class="tiles">
      ${tile('Attendance today', t.attendance == null ? '—' : `${t.attendance}%`, t.scheduled ? `${t.present} of ${t.scheduled} scheduled have punched in` : 'No shifts have started yet', null, 'check')}
      ${tile('Late arrivals today', t.lateToday, t.notIn ? `${t.notIn} still not punched in` : 'Everyone scheduled is in', 'critical')}
      ${tile('Hours today', fHours(t.hoursToday || 0), `Worked so far today across ${t.properties} propert${t.properties === 1 ? 'y' : 'ies'}`, null, 'clock')}
      ${tile('Hours this week', fHours(t.hoursWeek), `${d.platform.pendingLeave} leave application${d.platform.pendingLeave === 1 ? '' : 's'} waiting at your hotels`, null, 'timer')}
    </div>
    <div class="section-title"><h3>Your hotels</h3><a href="#/properties" class="link">My Hotels ${icon('chevron')}</a></div>
    <div class="prop-overview">${d.properties.map(propOverviewCard).join('') || `<div class="card">${emptyState('No properties yet', 'building', 'Add your first hotel or motel to get started.')}</div>`}</div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Hours worked</h3><div class="sub">All properties · last 7 days · ${fHours(t.hoursWeek)} total</div></div>${viewToggle('ov-toggle')}</div><div class="chart-box" id="ov-chart"></div></div>
      ${notesCard('ov', '', 'Needs your attention', 'Across every property, most urgent first')}
    </div>
    <div class="grid-2 even">
      <div class="card"><div class="card-head"><div class="grow"><h3>${isOwner() ? 'Recent activity' : 'Recent platform activity'}</h3><div class="sub">${isOwner() ? 'Accounts, hotels and security at your properties' : 'Accounts, properties, security and settings changes'}</div></div><a class="btn btn-ghost btn-sm" href="#/audit">Audit Logs</a></div>
        ${d.activity.length ? `<ul class="feed">${d.activity.map(activityItem).join('')}</ul>` : emptyState('No activity yet', 'history')}</div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Manager activity</h3><div class="sub">Are managers using ShiftDesk every day?</div></div><a class="btn btn-ghost btn-sm" href="#/managers">All managers</a></div>
        <div class="table-wrap"><table class="table compact"><thead><tr><th>Manager</th><th>Last sign-in</th><th class="right">Punches (24h)</th></tr></thead><tbody>
        ${d.managers.filter((m) => m.active).map((m) => `<tr><td><div class="cell-person">${avatar(m.name, 'sm')}<div><div class="n">${esc(m.name)}</div><div class="s">${esc(m.property_name)}</div></div></div></td>
          <td>${esc(timeAgo(m.last_login))}${m.default_password ? ` ${pill('on_break', 'Initial password')}` : ''}${m.totp_enabled ? ` <span class="pill brand" title="2-step verification on">${icon('shield', 'pill-ic')}2-step</span>` : ''}</td><td class="right num">${m.punches_24h || '<span class="faint">0</span>'}</td></tr>`).join('')}</tbody></table></div></div>
    </div>
    <div class="card"><div class="card-head"><div class="grow"><h3>Hours by property</h3><div class="sub">Last 7 days · recorded hours</div></div></div>
      <div class="hbars">${hoursBars(d.properties)}</div></div>`;
  chartWithTable(el, '#ov-chart', '#ov-toggle', weekChartData(d.chart), { format: fHours, noun: 'hours worked', legend: weekLegend }, ['Day', 'Hours worked']);
  N.list = d.notifications; renderNotePanels(); renderBell();
  $('#ov-prop').onclick = () => propertyModal(null, () => router());
  $('#ov-mgr').onclick = () => userModal(null, () => router());
  $('#ov-ann').onclick = () => announcementModal(() => router());
  every(60000, () => refreshPage(S.page, true));
}
const ACTION_LABEL = { 'auth.login': 'signed in', 'auth.login_failed': 'failed sign-in', 'auth.2fa_failed': 'entered a wrong 2-step code', 'auth.login_blocked': 'sign-in blocked',
  'user.created': 'created an account', 'user.updated': 'updated an account', 'user.password_reset': 'reset a password', 'user.password_changed': 'changed their password',
  'user.2fa_enabled': 'turned on 2-step verification', 'user.2fa_disabled': 'turned off 2-step verification', 'user.2fa_reset': 'reset 2-step verification',
  'user.profile_updated': 'updated their profile', 'user.access_on': 'gave sign-in access', 'user.access_off': 'turned off sign-in access',
  'owner.created': 'created an owner account', 'owner.updated': 'updated an owner', 'owner.disabled': 'disabled an owner', 'owner.enabled': 'enabled an owner',
  'property.created': 'registered a property', 'property.updated': 'updated a property', 'property.activated': 'activated a property', 'property.deactivated': 'deactivated a property',
  'settings.updated': 'changed platform settings', 'roles.updated': 'changed role permissions', 'announcement.posted': 'posted an announcement',
  'staff.created': 'added a staff member', 'staff.updated': 'updated a staff member', 'event.corrected': 'corrected an attendance entry',
  'leave.applied': 'applied for leave', 'leave.approved': 'approved leave', 'leave.rejected': 'rejected leave', 'leave.recorded': 'recorded leave', 'leave.cancelled': 'cancelled leave',
  'break.requested': 'requested a break', 'break.approved': 'approved a break', 'break.declined': 'declined a break', 'shift.updated': 'changed a shift',
  'department.created': 'created a department', 'department.renamed': 'renamed a department', 'department.deleted': 'removed a department',
  'billing.invoices_generated': 'generated invoices', 'billing.invoice_paid': 'recorded a payment', 'billing.subscription_updated': 'changed a subscription',
  'system.backup': 'made a backup', 'system.backup_auto': 'automatic backup', 'system.initialized': 'platform set up', 'system.backup_downloaded': 'downloaded a backup',
  'settings.owner_updated': 'changed hotel rules', 'announcement.archived': 'archived an announcement', 'announcement.restored': 'restored an announcement', 'announcement.deleted': 'deleted an announcement',
  'billing.plan_updated': 'changed a plan price', 'billing.invoice_void': 'voided an invoice', 'break.request_cancelled': 'cancelled a break request', 'auth.logout': 'signed out',
  'punch.in': 'recorded a punch-in', 'punch.out': 'recorded a punch-out', 'punch.break_start': 'recorded a break', 'punch.break_end': 'recorded a break end',
  'punch.refused': 'tried to record attendance away from the hotel', 'self.refused': 'tried to punch in or out away from the hotel', 'shift.notified': 'sent shift messages', 'property.location_updated': 'changed a hotel\'s punch-in location',
  'task.assigned': 'assigned a task', 'task.updated': 'changed a task', 'task.deleted': 'deleted a task', 'task.done': 'finished a task', 'task.reopened': 'opened a task again', 'staff.department_changed': 'changed a department',
  'self.in': 'punched in', 'self.out': 'punched out', 'self.break_start': 'started a break', 'self.break_end': 'ended a break',
  'break.reviewed': 'reviewed an emergency/medical break', 'correction.requested': 'asked the owner to correct an entry', 'correction.approved': 'approved a correction request',
  'correction.rejected': 'rejected a correction request', 'correction.cancelled': 'cancelled a correction request', 'designation.created': 'added a job title', 'designation.deleted': 'removed a job title',
  'document.uploaded': 'uploaded a document', 'document.deleted': 'deleted a document', 'document.opened': 'opened a staff document', 'document.approved': 'approved a document', 'document.rejected': 'rejected a document',
  'staff.photo_updated': 'updated a staff photo', 'staff.photo_removed': 'removed a staff photo', 'staff.assigned': 'shared an employee with another hotel', 'staff.unassigned': 'stopped sharing an employee',
  'auth.session_revoked': 'signed out a device', 'auth.sessions_revoked': 'signed out all other devices', 'user.recovery_code_used': 'signed in with a recovery code',
  'user.recovery_codes_created': 'made new recovery codes', 'property.details_updated': 'updated hotel phone/address' };
const actionText = (a) => ACTION_LABEL[a] || a.replace(/[._]/g, ' ');
function activityItem(a) {
  const ic = a.action.startsWith('auth') ? 'lock' : a.action.startsWith('user') ? 'user' : a.action.startsWith('property') ? 'building' : a.action.startsWith('billing') ? 'card'
    : a.action.startsWith('leave') ? 'plane' : a.action.startsWith('system') ? 'database' : a.action.startsWith('correction') ? 'edit' : 'history';
  const bad = /failed|blocked/.test(a.action);
  return `<li><span class="ic ${bad ? 'out' : ''}">${icon(ic)}</span><div class="grow"><div class="what"><b>${esc(a.user_name || 'System')}</b> ${esc(actionText(a.action))}</div>
    <div class="when">${esc(timeAgo(a.at))}${a.details ? ` · ${esc(a.details.length > 90 ? `${a.details.slice(0, 90)}…` : a.details)}` : ''}</div></div></li>`;
}
function propOverviewCard(p) {
  const status = p.critical ? pill('late', `${p.critical} urgent`) : p.alerts ? pill('on_break', `${p.alerts} alert${p.alerts > 1 ? 's' : ''}`) : pill('on_duty', 'All clear');
  const mgr = p.managers[0];
  return `<a class="card prop-ov" href="#/properties/${p.id}">
    <div class="po-head"><span class="prop-icon">${icon('building')}</span><div class="grow"><div class="po-name">${esc(p.name)}</div><div class="po-sub">${esc(p.type)} · ${esc(p.city)}</div></div>
      <span class="po-time">${esc(fTime(new Date(), p.timezone))} <span class="faint">${esc(tzShort(p.timezone))}</span></span></div>
    <div class="po-att"><div class="row"><span class="muted grow">Attendance today</span><b class="num">${p.attendance == null ? '—' : `${p.attendance}%`}</b></div>
      <span class="meter wide"><span class="meter-fill" data-w="${p.attendance ?? 0}"></span></span></div>
    <div class="po-stats"><div><span class="k">On duty</span><span class="v num">${p.onDuty + p.onBreak}<span class="faint">/${p.staff}</span></span></div>
      <div><span class="k">Late</span><span class="v num">${p.lateToday}</span></div><div><span class="k">Not in</span><span class="v num">${p.notIn}</span></div>
      <div><span class="k">Hours today</span><span class="v num">${esc(fHours(p.hoursToday || 0))}</span></div></div>
    <div class="po-foot">${mgr ? `${avatar(mgr.name, 'xs')}<span class="grow"><b>${esc(mgr.name)}</b> <span class="faint">· ${esc(timeAgo(mgr.last_login))}</span></span>` : `<span class="grow warn-text">${icon('alert')} No manager assigned</span>`}${status}</div>
  </a>`;
}
function hoursBars(props) {
  const max = Math.max(...props.map((p) => p.hoursWeek || 0), 1);
  return [...props].sort((a, b) => (b.hoursWeek || 0) - (a.hoursWeek || 0)).map((p) => `<a class="hbar" href="#/properties/${p.id}"><span class="hbar-label">${esc(p.name)}</span>
    <span class="meter wide"><span class="meter-fill" data-w="${((p.hoursWeek || 0) / max) * 100}"></span></span><span class="hbar-val num">${esc(fHours(p.hoursWeek || 0))}</span></a>`).join('');
}

/* ============================================================ property dashboard */
async function viewPropertyDashboard(el, pid) {
  const d = await api('GET', `/api/dashboard${qs({ property_id: pid })}`);
  const p = d.property; const tz = p.timezone; const k = d.kpis;
  if (isMulti()) setCrumbs([['Overview', '#/dashboard'], ['Properties', '#/properties'], [p.name]]);
  el.innerHTML = `
    ${isMulti() ? `<a class="back-row" href="#/dashboard">${icon('back')}Overview</a>` : ''}
    ${pageHead({ eyebrow: `${esc(fDateLong(new Date(), tz))} · ${esc(fTime(new Date(), tz))} ${esc(tzShort(tz))}`,
    title: isMulti() ? esc(p.name) : `${greeting(tz)}, ${esc(firstName(S.me.name))}`,
    sub: `${esc(p.type)} · ${esc(p.city)}${isMulti() ? '' : ' · here is your property today'}`,
    actions: isMulti() ? `<a class="btn" href="#/staff" id="pd-staff">${icon('users')}<span>Staff</span></a><a class="btn" href="#/reports" id="pd-rep">${icon('chart')}<span>Reports</span></a>`
      : `<a class="btn" href="#/staff">${icon('users')}<span>Staff</span></a><a class="btn btn-primary" href="#/clock">${icon('clock')}<span>Live attendance</span></a>` })}
    ${d.announcements.map((a) => `<div class="banner ${a.priority === 'high' ? 'warn' : 'info'}">${icon('megaphone')}<span><b>${esc(a.title)}</b>${a.body ? ` — ${esc(a.body)}` : ''}<span class="faint"> · ${esc(a.author || 'Owner')}, ${esc(timeAgo(a.created_at))}</span></span></div>`).join('')}
    ${!isMulti() && (d.pending.breaks || d.pending.leave) ? `<div class="banner warn">${icon('bell')}<span class="grow"><b>Waiting for you:</b> ${[d.pending.breaks ? `${d.pending.breaks} emergency/medical break${d.pending.breaks > 1 ? 's' : ''} to review` : '', d.pending.leave ? `${d.pending.leave} leave application${d.pending.leave > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</span>
      ${d.pending.breaks ? `<a class="btn btn-sm" href="#/breaks">Breaks</a>` : ''}${d.pending.leave ? `<a class="btn btn-sm" href="#/leave">Leave</a>` : ''}</div>` : ''}
    <div class="tiles">
      ${tile('Working right now', k.onDuty + k.onBreak, `${k.onBreak} on break · ${k.staff} active staff`, 'good')}
      ${tile('Punched in today', k.scheduled ? `${k.present}/${k.scheduled}` : '—', k.scheduled ? 'Scheduled shifts that have started' : 'No shifts have started yet', null, 'check')}
      ${tile('Not punched in yet', k.notIn, k.notIn ? d.missing.slice(0, 2).map((m) => firstName(m.name)).join(', ') + (k.notIn > 2 ? ` +${k.notIn - 2}` : '') : 'Everyone scheduled is in', 'warning')}
      ${tile('Late arrivals today', k.lateToday, `Grace period ${S.settings.grace_minutes} min · ${fHours(k.hoursToday)} worked`, 'critical')}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Working right now</h3><div class="sub">Live status · break time counts down against its allowance</div></div>${isMulti() ? '' : `<a class="btn btn-ghost btn-sm" href="#/clock">Live attendance</a>`}</div>
        <ul class="people">${d.working.map((s) => workingRow(s, tz)).join('') || `<li>${emptyState('Nobody is on shift right now', 'users')}</li>`}</ul>
        ${d.missing.length ? `<div class="subhead">Not punched in yet</div><ul class="people">${d.missing.map((m) => `<li><a class="person" href="#/staff/${m.id}">${avatar(m.name, 'sm')}<span class="grow"><span class="n">${esc(m.name)}</span><span class="s">${esc(m.position)}</span></span>
          ${pill('late', `Due ${fTime(m.start, tz)}`)}</a></li>`).join('')}</ul>` : ''}
        ${d.onLeaveToday.length ? `<div class="subhead">On leave today</div><ul class="people">${d.onLeaveToday.map((m) => `<li><a class="person" href="#/staff/${m.id}">${avatar(m.name, 'sm')}<span class="grow"><span class="n">${esc(m.name)}</span><span class="s">${esc(m.position)}</span></span>
          <span class="pill brand">${icon('plane', 'pill-ic')}${esc(m.type)} · until ${esc(fYmd(m.end_date, { month: 'short', day: 'numeric' }))}</span></a></li>`).join('')}</ul>` : ''}</div>
      ${notesCard('pd', pid, 'Notifications', 'Breaks ending, overdue breaks, missed punch-ins')}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Hours worked</h3><div class="sub">Last 7 days</div></div>${viewToggle('pd-toggle')}</div><div class="chart-box" id="pd-chart"></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Recent activity</h3><div class="sub">Latest punch-ins, breaks and punch-outs</div></div><a class="btn btn-ghost btn-sm" href="#/logs">View all</a></div>
        ${d.recent.length ? `<ul class="feed">${d.recent.slice(0, 8).map(feedItem).join('')}</ul>` : emptyState('No activity yet', 'clock')}</div>
    </div>`;
  chartWithTable(el, '#pd-chart', '#pd-toggle', weekChartData(d.chart), { format: fHours, noun: 'hours worked', legend: weekLegend }, ['Day', 'Hours worked']);
  if (isMulti()) $$('#pd-staff, #pd-rep', el).forEach((a) => a.addEventListener('click', () => { S.prop = String(pid); localStorage.setItem('sd-prop', S.prop); }));
  renderNotePanels();
  every(30000, () => refreshPage(S.page, true));
}
function workingRow(s, tz) {
  let right;
  if (s.status === 'on_break') { const b = breakInfo(s); right = `<span class="row-right"><span class="s">${esc(s.last_reason || 'Break')} since ${esc(fTime(s.last_at, tz))}</span>${pill(b.cls, b.text)}</span>`; }
  else right = `<span class="row-right"><span class="s">In since ${esc(fTime(s.in_at, tz))} · ${esc(fDur(s.shift?.workedMs || 0))}</span>${s.shift?.stale ? pill('late', 'No punch-out') : pill('on_duty')}</span>`;
  return `<li><a class="person" href="#/staff/${s.id}">${avatar(s.name, 'sm')}<span class="grow"><span class="n">${esc(s.name)}</span><span class="s">${esc(s.position)}</span></span>${right}</a></li>`;
}

/* ============================================================ live attendance (managers): own punch-in, and the team to look at */
async function viewClock(el) {
  const pid = S.me.property_id;
  const tz = S.me.timezone;
  let board = []; let filter = 'all'; let search = ''; let fetchedAt = new Date();
  el.innerHTML = `
    ${pageHead({ title: 'Live attendance', sub: 'Punch yourself in and out, and see who on your team is working now. Employees punch in and out on their own dashboard.' })}
    <div class="clock-hero">
      <div class="card hero-time">
        <div class="day" id="hc-day"></div>
        <div class="big num" id="hc-time"></div>
        <div class="meta"><span id="hc-date"></span><span>${icon('building')} ${esc(S.me.property_name)}</span><span>${icon('clock')} ${esc(tzShort(tz))}</span></div>
      </div>
      <div class="card my-card" id="my-card"></div>
    </div>
    <div class="toolbar">
      <div class="search">${icon('search')}<input class="input" id="clock-search" placeholder="Search staff or position" aria-label="Search staff"></div>
      <div class="chips chips-scroll" id="clock-filters" role="group" aria-label="Filter by status"></div>
      <div class="grow"></div>
      <span class="hint" id="clock-updated"></span>
      <button class="btn btn-sm" id="clock-refresh">${icon('refresh')}Refresh</button>
    </div>
    <div class="staff-grid" id="staff-grid"></div>`;

  const tick = () => {
    const now = new Date(); const parts = fTimeSec(now, tz).split(' ');
    $('#hc-time').innerHTML = `${esc(parts[0])}<small>${esc(parts[1] || '')}</small>`;
    $('#hc-day').textContent = fDay(now, tz);
    $('#hc-date').textContent = dtf(tz, { month: 'long', day: 'numeric', year: 'numeric' }).format(now);
  };
  tick(); every(1000, tick);
  const load = async () => { board = await api('GET', `/api/staff${qs({ property_id: pid })}`); fetchedAt = new Date(); draw(); };
  const actionsFor = (s, big = false) => {
    const b = (type, text) => `<button class="btn ${EVENT[type].btn} ${big ? 'btn-lg' : ''}" data-punch="${type}" data-id="${s.id}">${icon(EVENT[type].icon)}${text}</button>`;
    // shared with another hotel and punched in there: that hotel records their break and punch-out
    if (s.busy_elsewhere) return `<span class="pill brand">${icon('building', 'pill-ic')}Working at ${esc(s.busy_elsewhere)}</span>`;
    if (s.status === 'off') return checkInAction(s, b('in', 'Punch in'));
    if (s.status === 'on_duty') return b('break_start', 'Break') + b('out', 'Punch out');
    return b('break_end', 'End break') + b('out', 'Punch out');
  };
  const infoFor = (s) => {
    if (s.status === 'off' || s.busy_elsewhere) return `<div><div class="k">Last activity</div><div class="v">${s.last_at ? `${esc(fDate(s.last_at, tz))}, ${esc(fTime(s.last_at, tz))}` : '-'}</div></div>
        <div><div class="k">Shift</div><div class="v">${esc(fSchedule(s, false))}</div></div>`;
    return `<div><div class="k">Punched in</div><div class="v">${esc(fTime(s.in_at, tz))}${s.in_late ? ` ${pill('late', `${s.in_late}m late`)}` : ''}</div></div>
      <div><div class="k">Worked so far</div><div class="v">${esc(fDur(s.shift?.workedMs || 0))}</div></div>
      <div><div class="k">Breaks</div><div class="v">${s.shift?.breaks || 0} · ${esc(fDur(s.shift?.breakMs || 0))}</div></div>
      <div><div class="k">Shift</div><div class="v">${esc(fSchedule(s, false))}</div></div>`;
  };
  const noteFor = (s) => {
    if (s.shift?.stale) return `<div class="note warn">${icon('alert')} <b>Missing punch-out?</b> Punched in ${esc(fDur(Date.now() - Date.parse(s.in_at)))} ago.</div>`;
    if (s.status === 'on_break') {
      const b = breakInfo(s);
      return `<div class="note ${b.cls === 'late' ? 'danger' : ''}"><div class="row"><b>${esc(s.last_reason || 'Break')}</b><span class="grow faint">since ${esc(fTime(s.last_at, tz))} · ${b.limit} min allowed</span>${pill(b.cls, b.text)}</div>${s.last_note ? `<div>“${esc(s.last_note)}”</div>` : ''}</div>`;
    }
    return '';
  };
  const card = (s) => `<div class="card staff-card ${s.busy_elsewhere ? 'off' : s.status}">
      <div class="top"><a href="#/staff/${s.id}" class="who-link">${staffAvatar(s)}<span class="who"><span class="n">${esc(s.name)}</span><span class="p">${esc(s.position || 'Staff')}${s.assigned_from ? ` · from ${esc(s.assigned_from)}` : ''}</span></span></a>${s.busy_elsewhere ? pill('off', 'Elsewhere') : pill(s.status)}</div>
      <div class="info">${infoFor(s)}</div>${noteFor(s)}${s.user_id || s.status !== 'off' ? '' : `<div class="note">${icon('key')} No sign-in yet, so they cannot punch in. Create one on their page.</div>`}</div>`;
  const draw = () => {
    const mine = board.find((s) => s.id === S.me.staff_id);
    $('#my-card').innerHTML = mine ? `<div class="row">${staffAvatar(mine, 'lg')}<div class="grow"><div class="eyebrow">My attendance</div><h3>${esc(mine.name)}</h3><div class="hint">${esc(mine.position)} · ${esc(fSchedule(mine, false))}</div></div>${pill(mine.status)}</div>
        <div class="staff-card plain"><div class="info">${infoFor(mine)}</div>${noteFor(mine)}</div><div class="actions">${actionsFor(mine, true)}</div>`
      : emptyState('Your own attendance record is not set up', 'user', 'Ask the owner to link your account to a staff record.');
    const others = board.filter((s) => s.id !== S.me.staff_id);
    const counts = { all: others.length, on_duty: 0, on_break: 0, off: 0 };
    others.forEach((s) => counts[s.status]++);
    $('#clock-filters').innerHTML = ['all', 'on_duty', 'on_break', 'off'].map((x) => `<button class="chip" data-f="${x}" aria-pressed="${filter === x}">${x === 'all' ? 'All' : STATUS[x]}<span class="count">${counts[x]}</span></button>`).join('');
    const q = search.toLowerCase();
    const list = others.filter((s) => (filter === 'all' || s.status === filter) && (!q || `${s.name} ${s.position}`.toLowerCase().includes(q)));
    $('#staff-grid').innerHTML = list.length ? list.map(card).join('') : `<div class="card">${emptyState(others.length ? 'No staff match this filter' : 'No staff yet', 'users', others.length ? '' : 'Add your team on the Staff page.')}</div>`;
    $('#clock-updated').textContent = `Updated ${fTime(fetchedAt, tz)}`;
  };
  el.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]'); if (f) { filter = f.dataset.f; draw(); return; }
    const p = e.target.closest('[data-punch]');
    if (p) { const s = board.find((x) => x.id === Number(p.dataset.id)); if (s) punchModal(s, p.dataset.punch, tz, load); }
  });
  $('#clock-search').addEventListener('input', (e) => { search = e.target.value; draw(); });
  $('#clock-refresh').onclick = () => load().then(() => toast('Board refreshed'));
  await load();
  every(15000, () => { if (!$('.modal-backdrop')) draw(); });
  every(30000, () => { if (!$('.modal-backdrop') && !document.hidden) load().catch(() => {}); });
}

function punchModal(s, type, tz, done) {
  const ev = EVENT[type];
  const reasons = S.meta.breakReasons;
  const limits = S.settings.break_limits || {};
  const placeholders = { in: 'Optional - e.g. "Arrived late, bus delayed"', out: 'Optional - e.g. "Left early, approved"', break_end: 'Optional note', break_start: 'e.g. "Lunch in staff room" or "Family emergency - back in 30 min"' };
  const body = `
    <div class="stamp">${staffAvatar(s, 'lg')}<div><div class="t" id="pm-time"></div><div class="d" id="pm-date"></div></div></div>
    ${locationBox(type, s)}
    ${type === 'break_start' ? `<div class="field"><span class="label">Reason for break</span><div class="chips" id="pm-reasons" role="radiogroup" aria-label="Reason for break">
      ${reasons.map((r, i) => `<button type="button" class="chip" role="radio" aria-checked="${i === 0}" aria-pressed="${i === 0}" data-reason="${esc(r)}">${esc(r)} <span class="count">${limits[r] ?? 15}m</span></button>`).join('')}</div></div>` : ''}
    <div class="field"><label for="pm-note" id="pm-note-label">${type === 'break_start' ? 'Details' : 'Note'}</label>
      <textarea class="textarea" id="pm-note" name="note" maxlength="300" placeholder="${esc(placeholders[type])}"></textarea>
      <span class="hint" id="pm-hint">${type === 'in' ? `Scheduled shift ${esc(fSchedule(s, false))}. Arriving more than ${S.settings.grace_minutes} min after the start is marked late.`
    : type === 'break_start' ? 'You will be alerted 5 minutes before the break allowance ends, and again if it runs over. Emergency and medical breaks start straight away; you review them afterwards under Breaks.' : 'Visible to managers and in attendance logs.'}</span></div>`;
  let reason = reasons[0]; let loc;
  openModal({
    title: `${ev.title} - ${s.name}`, sub: `${esc(s.position || 'Staff')} · ${esc(s.property_name || S.me.property_name || '')}`,
    body, submit: `${icon(ev.icon)}Confirm ${ev.title.toLowerCase()}`, submitClass: ev.btn,
    onOpen: (form) => {
      loc = locationCheck(form, within(s, s.property_name || S.me.property_name));
      const tick = () => { const n = new Date(); const t = $('#pm-time', form); if (!t) return; t.textContent = fTimeSec(n, tz); $('#pm-date', form).textContent = `${fDateLong(n, tz)} · ${tzShort(tz)}`; };
      tick(); const iv = setInterval(() => { if (!document.body.contains(form)) clearInterval(iv); else tick(); }, 1000);
      const syncReq = () => { $('#pm-note-label', form).textContent = S.meta.noteRequired.includes(reason) ? 'Details (required)' : 'Details (optional)'; };
      $$('[data-reason]', form).forEach((c) => c.addEventListener('click', () => {
        reason = c.dataset.reason;
        $$('[data-reason]', form).forEach((x) => { const on = x === c; x.setAttribute('aria-checked', String(on)); x.setAttribute('aria-pressed', String(on)); });
        syncReq();
      }));
      if (type === 'break_start') syncReq();
    },
    onSubmit: async (form, close) => {
      const note = val(form, 'note');
      if (type === 'break_start' && S.meta.noteRequired.includes(reason) && !note) throw new Error(`Please describe the ${reason.toLowerCase()} reason`);
      const location = await loc.get(); let r;
      try { r = await api('POST', `/api/staff/${s.id}/punch`, { type, note, reason_type: type === 'break_start' ? reason : undefined, location }); } catch (e) { loc.again(); throw e; }
      close();
      toast(`${firstName(s.name)} ${ev.label.toLowerCase()} at ${fTime(r.at, tz)}${r.late_minutes ? ` · ${r.late_minutes} min late` : ''}`);
      pollNotifications();
      await done();
    },
  });
}

/* ============================================================ staff */
const POSITIONS = ['Front Desk Agent', 'Guest Services Agent', 'Night Auditor', 'Housekeeper', 'Housekeeping Supervisor', 'Maintenance Technician', 'Concierge', 'Bellhop', 'Security Officer', 'Laundry Attendant', 'Breakfast Attendant', 'Valet'];

async function viewStaff(el) {
  let pid = isMulti() ? S.prop : '';
  const hashQ = new URLSearchParams(location.hash.split('?')[1] || '');
  let search = ''; let showInactive = false; let status = ''; let empStatus = ''; let dept = hashQ.get('dept') || ''; let rows = [];
  el.innerHTML = `
    ${pageHead({ title: isMulti() ? 'All Employees' : 'Staff', sub: isMulti() ? `Every employee and manager across ${isOwner() ? 'your hotels' : 'all registered properties'}. Select anyone for their profile, role, contact details and history.`
      : 'Everyone who works at your hotel, including people your owner shares from another hotel. Select anyone for their profile and attendance history.',
    actions: `${exportButtons('st-exp')}${can('staff_manage') ? `<button class="btn btn-primary" id="add-staff">${icon('plus')}<span>Add staff member</span></button>` : ''}` })}
    <div class="filters">
      ${isMulti() ? `<div class="field"><label for="st-prop">Property</label><select class="select select-sm" id="st-prop">${propertyOptions(pid)}</select></div>` : ''}
      <div class="field"><label for="st-dept">Department</label><select class="select select-sm" id="st-dept"><option value="">All departments</option></select></div>
      <div class="field grow"><label for="st-search">Search</label><input class="input input-sm" id="st-search" placeholder="Name, employee ID, job title, phone or email"></div>
      <div class="field"><label for="st-emp">Employment</label><select class="select select-sm" id="st-emp"><option value="">All</option>${S.meta.employmentStatuses.map((x) => `<option>${esc(x)}</option>`).join('')}</select></div>
      <div class="field"><label for="st-status">Status now</label><select class="select select-sm" id="st-status"><option value="">Everyone</option><option value="on_duty">On duty</option><option value="on_break">On break</option><option value="off">Off duty</option></select></div>
      <label class="check"><input type="checkbox" id="st-inactive"> Show suspended &amp; inactive</label>
    </div>
    <div class="card"><div class="card-head"><h3 id="st-count">Staff</h3></div><div class="table-wrap" id="st-table"></div></div>`;
  const load = async () => {
    rows = await api('GET', `/api/staff${qs({ property_id: pid, include_inactive: 1 })}`);
    const deps = [...new Map(rows.filter((r) => r.department_id).map((r) => [r.department_id, `${r.department}${isMulti() && !pid ? ` · ${r.property_name}` : ''}`])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    if (dept && !deps.some(([id]) => String(id) === dept)) dept = '';
    $('#st-dept').innerHTML = `<option value="">All departments</option>${deps.map(([id, n]) => `<option value="${id}" ${String(id) === dept ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="none" ${dept === 'none' ? 'selected' : ''}>No department</option>`;
    draw();
  };
  const draw = () => {
    const q = search.toLowerCase();
    const list = filtered();
    $('#st-count').textContent = `${list.length} ${list.length === 1 ? 'person' : 'people'}`;
    // SRS 3.1: employee ID, photo, department, job title, property, employment status, shift and contact
    $('#st-table').innerHTML = list.length ? `<table class="table clickable-rows staff-table"><thead><tr><th>Employee</th><th>ID</th><th>Department &amp; job title</th><th>Employment</th><th>Shift</th><th>Contact</th><th>Now</th><th></th></tr></thead><tbody>
      ${list.map((r) => { const bi = r.status === 'on_break' ? breakInfo(r) : null; return `<tr data-href="#/staff/${r.id}"><td><a class="cell-person" href="#/staff/${r.id}">${staffAvatar(r)}<span><span class="n">${esc(r.name)}</span>${r.account_role === 'manager' ? `<span class="s">${icon('shield', 'pill-ic')}Manager</span>` : ''}</span></a></td>
        <td class="num mono-sm">${esc(empId(r.id))}</td>
        <td><span class="n2">${esc(r.department || 'No department')}</span><span class="s">${esc(r.position || '-')}</span>${r.assigned_from ? `<span class="s"><span class="pill brand xs">${icon('layers', 'pill-ic')}Assigned from ${esc(r.assigned_from)}</span></span>` : ''}</td>
        <td>${empStatusPill(r.employment_status)}</td>
        <td><span class="n2">${esc(fSchedule(r))}</span><span class="s">${esc(daysLabel(r.work_days))}${r.split_start ? ' · split shift' : ''}</span></td>
        <td><span class="n2 num">${r.phone ? `<a class="tel" href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a>` : '<span class="faint">-</span>'}</span><span class="s">${r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ''}</span></td>
        <td>${r.busy_elsewhere ? pill('off', `At ${r.busy_elsewhere}`) : bi ? pill(bi.cls === 'late' ? 'late' : 'on_break', bi.cls === 'late' ? 'Break overdue' : 'On break') : pill(r.status)}</td>
        <td class="right chev">${icon('chevron')}</td></tr>`; }).join('')}</tbody></table>`
      : emptyState('No staff found', 'users', 'Try a different search or filter.');
  };
  const filtered = () => {
    const q = search.toLowerCase();
    return rows.filter((r) => (showInactive || r.active || empStatus) && (!status || r.status === status) && (!empStatus || r.employment_status === empStatus)
      && (!dept || (dept === 'none' ? !r.department_id : String(r.department_id) === dept))
      && (!q || `${r.name} ${empId(r.id)} ${r.position} ${r.phone} ${r.email} ${r.department || ''} ${r.assigned_from || ''}`.toLowerCase().includes(q)));
  };
  bindExport('st-exp', () => ({ name: `staff_${S.me.property_name?.replace(/\W+/g, '_') || 'list'}`, title: 'Staff', sub: `${S.me.property_name || ''} · ${filtered().length} people`,
    headers: ['Employee ID', 'Name', 'Department', 'Job title', 'Property', 'Assigned from', 'Employment status', 'Shift', 'Working days', 'Phone', 'Email', 'Now'],
    rows: filtered().map((r) => [empId(r.id), r.name, r.department || '', r.position || '', r.property_name, r.assigned_from || '', r.employment_status, fSchedule(r), daysLabel(r.work_days), r.phone || '', r.email || '', r.busy_elsewhere ? `At ${r.busy_elsewhere}` : STATUS[r.status]]) }));
  $('#st-emp').addEventListener('change', (e) => { empStatus = e.target.value; draw(); });
  $('#st-prop')?.addEventListener('change', (e) => { pid = e.target.value; S.prop = pid; localStorage.setItem('sd-prop', pid); load(); });
  $('#st-dept').addEventListener('change', (e) => { dept = e.target.value; draw(); });
  $('#st-search').addEventListener('input', (e) => { search = e.target.value; draw(); });
  $('#st-status').addEventListener('change', (e) => { status = e.target.value; draw(); });
  $('#st-inactive').addEventListener('change', (e) => { showInactive = e.target.checked; draw(); });
  $('#add-staff')?.addEventListener('click', () => staffModal(null, pid, load));
  el.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-href]'); if (tr) location.hash = tr.dataset.href;
  });
  await load();
}

async function departmentOptions(pid, selected, deps) {
  if (!pid) return '<option value="">No department</option>';
  deps = deps || await api('GET', `/api/departments${qs({ property_id: pid })}`);
  return `<option value="">No department</option>${deps.map((d) => `<option value="${d.id}" ${String(d.id) === String(selected) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}`;
}
/** Resizes a chosen picture to a small square JPEG (about 256 px) before it is uploaded. */
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return reject(new Error('Choose a JPEG or PNG picture'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('That picture is too large (max 15 MB)'));
    // read as a data: URL - the page's security policy allows data: images but not blob: ones
    const reader = new FileReader(); const img = new Image();
    img.onload = () => {
      const size = 256; const c = document.createElement('canvas'); c.width = size; c.height = size;
      const side = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('That picture could not be read'));
    reader.onload = () => { img.src = reader.result; };
    reader.onerror = () => reject(new Error('That picture could not be read'));
    reader.readAsDataURL(file);
  });
}
async function staffModal(s, pid, done) {
  const linked = s?.account_role === 'manager' || (!!s?.user_id && !s?.account_role);
  const days = new Set(String(s?.work_days ?? '1,2,3,4,5').split(',').filter(Boolean));
  const propId = s?.property_id || pid || (isMulti() ? S.props[0]?.id : S.me.property_id);
  const deps = await api('GET', `/api/departments${qs({ property_id: propId })}`);
  const depOpts = await departmentOptions(propId, s?.department_id, deps);
  // job titles come from the chosen department (Departments page); any other title can still be typed
  const titlesFor = (depId) => { const d = deps.find((x) => String(x.id) === String(depId)); return (d ? d.designations.map((x) => x.name) : deps.flatMap((x) => x.designations.map((y) => y.name))).concat(d ? [] : POSITIONS); };
  const statusOpts = S.meta.employmentStatuses.map((x) => `<option ${x === (s?.employment_status || 'Active') ? 'selected' : ''}>${esc(x)}</option>`).join('');
  let photo; // undefined = unchanged, null = remove, string = new picture
  openModal({
    title: s ? `Edit ${s.name}` : 'Add staff member', wide: true,
    sub: linked ? 'This person has a manager account - their name, email and status are managed under Managers.' : 'Fields marked * are required.',
    body: `<div class="photo-row">${staffAvatar(s || { name: '?' }, 'xl')}<div class="grow"><b>Photo</b><span class="hint">A clear face picture helps at the front desk. It is resized to a small square.</span>
        <div class="row"><label class="btn btn-sm" for="sf-photo">${icon('user')}Choose picture</label><input class="sr-only" type="file" id="sf-photo" accept="image/jpeg,image/png,image/webp">
        ${s?.has_photo ? `<button type="button" class="btn btn-ghost btn-sm" id="sf-photo-rm">${icon('trash')}Remove</button>` : ''}</div></div></div>
      <div class="form-section">Job &amp; schedule</div>
      <div class="form-grid">
      <div class="field"><label for="sf-name">Full name *</label><input class="input" id="sf-name" name="name" value="${esc(s?.name)}" ${linked ? 'disabled' : ''} required maxlength="80" autocomplete="off"></div>
      ${s ? `<div class="field"><label>Employee ID</label><input class="input" value="${esc(empId(s.id))}" disabled></div>` : ''}
      ${isMulti() ? `<div class="field"><label for="sf-prop">Property *</label><select class="select" id="sf-prop" name="property_id" ${s?.user_id ? 'disabled' : ''}>${propertyOptions(propId, { all: false })}</select></div>` : ''}
      <div class="field"><label for="sf-dept">Department</label><select class="select" id="sf-dept" name="department_id">${depOpts}</select></div>
      <div class="field"><label for="sf-pos">Job title</label><input class="input" id="sf-pos" name="position" list="positions" value="${esc(s?.position)}" maxlength="60" placeholder="e.g. Front Desk Agent"><datalist id="positions">${titlesFor(s?.department_id).map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
        <span class="hint">Titles listed for the department; add more on the Departments page.</span></div>
      ${linked ? '' : `<div class="field"><label for="sf-status">Employment status</label><select class="select" id="sf-status" name="employment_status">${statusOpts}</select><span class="hint">Suspended and inactive people cannot be punched in.</span></div>`}
      <div class="field"><label for="sf-hire">Hire date</label><input class="input" id="sf-hire" name="hire_date" type="date" value="${esc(s?.hire_date || '')}"></div>
      <div class="field"><label for="sf-start">Shift starts *</label><input class="input" id="sf-start" name="shift_start" type="time" value="${esc(s?.shift_start || '09:00')}" required></div>
      <div class="field"><label for="sf-end">Shift ends *</label><input class="input" id="sf-end" name="shift_end" type="time" value="${esc(s?.shift_end || '17:00')}" required></div>
      <label class="check full"><input type="checkbox" id="sf-split" ${s?.split_start ? 'checked' : ''}> Split shift - a second part later the same day (e.g. 7–11 AM and 4–8 PM)</label>
      <div class="field split-f ${s?.split_start ? '' : 'hidden'}"><label for="sf-s2">Second part starts</label><input class="input" id="sf-s2" name="split_start" type="time" value="${esc(s?.split_start || '16:00')}"></div>
      <div class="field split-f ${s?.split_start ? '' : 'hidden'}"><label for="sf-e2">Second part ends</label><input class="input" id="sf-e2" name="split_end" type="time" value="${esc(s?.split_end || '20:00')}"></div>
      <div class="field full"><span class="label">Working days *</span><div class="day-picker" role="group" aria-label="Working days">
        ${ORDER.map((d) => `<label><input type="checkbox" name="wd" value="${d}" ${days.has(String(d)) ? 'checked' : ''}><span>${DAY_SHORT[d]}</span></label>`).join('')}</div>
        <span class="hint">Used for "not punched in" alerts and absence tracking. Overnight shifts (e.g. 11 PM – 7 AM) are fine.</span></div>
      </div>
      <div class="form-section">Contact</div>
      <div class="form-grid">
      <div class="field"><label for="sf-phone">Phone</label><input class="input" id="sf-phone" name="phone" type="tel" value="${esc(s?.phone)}" maxlength="40" placeholder="(555) 555-0100"></div>
      <div class="field"><label for="sf-email">Email</label><input class="input" id="sf-email" name="email" type="email" value="${esc(s?.email)}" ${linked ? 'disabled' : ''} maxlength="120"></div>
      <div class="field full"><label for="sf-addr">Home address</label><input class="input" id="sf-addr" name="address" value="${esc(s?.address)}" maxlength="160"></div>
      <div class="field"><label for="sf-ename">Emergency contact</label><input class="input" id="sf-ename" name="emergency_name" value="${esc(s?.emergency_name)}" maxlength="100" placeholder="Name (relationship)"></div>
      <div class="field"><label for="sf-ephone">Emergency phone</label><input class="input" id="sf-ephone" name="emergency_phone" type="tel" value="${esc(s?.emergency_phone)}" maxlength="40"></div>
      <div class="field full"><label for="sf-notes">Notes</label><textarea class="textarea" id="sf-notes" name="notes" maxlength="1000" placeholder="Certifications, languages spoken, availability…">${esc(s?.notes)}</textarea></div>
      </div>`,
    submit: s ? 'Save changes' : 'Add staff member',
    onOpen: (f) => {
      f.elements.property_id?.addEventListener('change', async () => { f.elements.department_id.innerHTML = await departmentOptions(f.elements.property_id.value, ''); });
      f.elements.department_id.addEventListener('change', () => { $('#positions', f).innerHTML = titlesFor(f.elements.department_id.value).map((p) => `<option value="${esc(p)}">`).join(''); });
      $('#sf-split', f).addEventListener('change', (e) => $$('.split-f', f).forEach((x) => x.classList.toggle('hidden', !e.target.checked)));
      const preview = (src) => { const cur = $('.photo-row .avatar', f); const img = document.createElement('img'); img.className = 'avatar photo xl'; img.alt = ''; if (src) { img.src = src; cur.replaceWith(img); } };
      $('#sf-photo', f).addEventListener('change', async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try { photo = await resizePhoto(file); preview(photo); } catch (err) { toast(err.message, 'error'); }
      });
      $('#sf-photo-rm', f)?.addEventListener('click', () => { photo = null; $('.photo-row .avatar', f).outerHTML = avatar(s.name, 'xl'); });
    },
    onSubmit: async (f, close) => {
      const wd = $$('input[name=wd]:checked', f).map((c) => c.value).sort().join(',');
      const body = { name: val(f, 'name') || s?.name, position: val(f, 'position'), phone: val(f, 'phone'), email: val(f, 'email') || s?.email || '',
        shift_start: val(f, 'shift_start'), shift_end: val(f, 'shift_end'), work_days: wd, hire_date: val(f, 'hire_date'),
        split_start: $('#sf-split', f).checked ? val(f, 'split_start') : '', split_end: $('#sf-split', f).checked ? val(f, 'split_end') : '',
        emergency_name: val(f, 'emergency_name'), emergency_phone: val(f, 'emergency_phone'), address: val(f, 'address'), notes: val(f, 'notes'),
        property_id: val(f, 'property_id') || s?.property_id, department_id: val(f, 'department_id') };
      if (f.elements.hourly_rate) body.hourly_rate = val(f, 'hourly_rate');
      if (f.elements.employment_status) body.employment_status = val(f, 'employment_status');
      if (!wd) throw new Error('Choose at least one working day');
      const r = await api(s ? 'PUT' : 'POST', s ? `/api/staff/${s.id}` : '/api/staff', body);
      const id = s ? s.id : r.id;
      if (photo !== undefined) await api('PUT', `/api/staff/${id}/photo`, { data: photo });
      close(); await done();
      if (r.username) openModal({ title: 'The username changed too', body: `<p class="muted">It is made from the first name. Tell ${esc(firstName(body.name))} to sign in with this username from now on:</p><p><code>${esc(r.username)}</code></p>`, submit: 'Done', cancel: '', onSubmit: async (f2, close2) => close2() });
      else toast(s ? 'Profile updated' : `${body.name} added`);
    },
  });
}

/* ============================================================ employee profile */
async function viewProfile(el, id) {
  let days = 30;
  const render = async () => {
    const d = await api('GET', `/api/staff/${id}?days=${days}`);
    const s = d.staff; const tz = s.timezone; const st = d.stats;
    const mine = !isMulti() && s.id === S.me.staff_id;
    setCrumbs(isOwner() ? [['Managers', '#/managers'], [s.name]] : mine ? [[S.me.property_name], ['My attendance']] : [[S.me.property_name], ['Staff', '#/staff'], [s.name]]);
    const tel = (n) => (n ? `tel:${n.replace(/[^\d+]/g, '')}` : '');
    const canPunch = mine && s.active; // employees punch themselves in and out
    const actionsFor = () => {
      if (!canPunch) return '';
      if (s.busy_elsewhere) return `<span class="pill brand">${icon('building', 'pill-ic')}Working at ${esc(s.busy_elsewhere)}</span>`;
      const b = (type, text) => `<button class="btn ${EVENT[type].btn}" data-punch="${type}">${icon(EVENT[type].icon)}${text}</button>`;
      return s.status === 'off' ? checkInAction(s, b('in', 'Punch in')) : s.status === 'on_duty' ? b('break_start', 'Break') + b('out', 'Punch out') : b('break_end', 'End break') + b('out', 'Punch out');
    };
    const live = s.status === 'on_break' ? (() => { const b = breakInfo(s); return `${esc(s.last_reason || 'Break')} since ${esc(fTime(s.last_at, tz))} ${pill(b.cls, b.text)}`; })()
      : s.status === 'on_duty' ? `Punched in at ${esc(fTime(s.in_at, tz))} · worked ${esc(fDur(s.shift?.workedMs || 0))}`
        : s.last_at ? `Last seen ${esc(fDate(s.last_at, tz))}, ${esc(fTime(s.last_at, tz))}` : 'No attendance recorded yet';
    const dl = (ic, k, v) => `<div class="dl-row"><span class="dl-ic">${icon(ic)}</span><div><dt>${k}</dt><dd>${v}</dd></div></div>`;
    const isMgrAccount = s.account_role === 'manager';
    el.innerHTML = `
      ${mine ? '' : `<a class="back-row" href="${isOwner() ? '#/managers' : '#/staff'}">${icon('back')}${isOwner() ? 'All managers' : 'All staff'}</a>`}
      <div class="card profile-hero">
        ${staffAvatar(s, 'xl')}
        <div class="grow ph-main">
          <div class="row wrap"><h2>${esc(s.name)}</h2>${s.busy_elsewhere ? pill('off', `At ${s.busy_elsewhere}`) : pill(s.status)}${isMgrAccount ? '<span class="pill brand">Manager</span>' : empStatusPill(s.employment_status)}${s.assigned ? `<span class="pill brand">${icon('layers', 'pill-ic')}Assigned from ${esc(s.home_property_name)}</span>` : ''}</div>
          <div class="role-line">${icon('id')}<span><b>${esc(s.position || 'No role set')}</b> at <b>${esc(s.property_name)}</b>${s.department ? ` · ${esc(s.department)} department` : ''}${s.hire_date ? ` · ${esc(tenure(s.hire_date))} with the team` : ''}</span></div>
          <div class="ph-live">${live}</div>
        </div>
        <div class="ph-actions">
          ${s.phone ? `<a class="btn" href="${esc(tel(s.phone))}">${icon('phone')}<span>Call</span></a>` : ''}
          ${s.email ? `<a class="btn" href="mailto:${esc(s.email)}">${icon('mail')}<span>Email</span></a>` : ''}
          ${can('staff_manage') && !mine && !s.assigned ? `<button class="btn" id="pf-edit">${icon('edit')}<span>Edit</span></button>` : ''}
          ${!isMulti() && !mine && !s.assigned && can('leave_approve') && s.active ? `<button class="btn" id="pf-leave">${icon('plane')}<span>Record leave</span></button>` : ''}
          ${mine ? `<button class="btn" id="pf-corr">${icon('edit')}<span>Ask owner to correct</span></button>` : ''}
          ${isOwner() && isMgrAccount ? `<button class="btn" id="pf-shift">${icon('calendar')}<span>Set shift</span></button><button class="btn" id="pf-tell">${icon('bell')}<span>Notify shift</span></button>` : ''}
          ${isOwner() && s.user_id ? `<button class="btn" id="pf-acc-edit">${icon('edit')}<span>Edit account</span></button><button class="btn" id="pf-acc-reset">${icon('key')}<span>Reset password</span></button>` : ''}
          ${actionsFor()}
        </div>
      </div>
      <div class="profile-grid">
        <aside class="profile-side">
          <div class="card"><div class="card-head"><h3>Role &amp; employment</h3></div><dl class="dl">
            ${dl('id', 'Employee ID', `${esc(empId(s.id))} · ${d.lifetime.shifts} shifts recorded`)}
            ${dl('briefcase', `Job title at ${esc(s.property_name)}`, `${esc(s.position || 'Not set')}${isMgrAccount ? '<br><span class="faint">Runs this property</span>' : ''}`)}
            ${dl('layers', 'Department', s.department ? esc(s.department) : '<span class="faint">Not assigned</span>')}
            ${dl('building', 'Property', `${esc(s.property_name)}${s.assigned ? `<br><span class="faint">Home hotel: ${esc(s.home_property_name)} (their record is kept there)</span>` : ''}<br><span class="faint">${esc(tzShort(tz))} · local time ${esc(fTime(new Date(), tz))}</span>`)}
            ${isMgrAccount ? dl('key', 'Sign-in', `<span class="pill brand">${icon('shield', 'pill-ic')}Manager account</span><br><code class="mono-sm">${esc(s.username)}</code>`) : dl('check', 'Employment status', `${empStatusPill(s.employment_status)}`)}
            ${d.assignments.length ? dl('layers', 'Also works at', d.assignments.map((a) => `${esc(a.property_name)}${a.position ? ` · ${esc(a.position)}` : ''}`).join('<br>')) : ''}
          </dl></div>
          <div class="card"><div class="card-head"><h3>Contact &amp; details</h3></div><dl class="dl">
            ${dl('phone', 'Phone', s.phone ? `<a href="${esc(tel(s.phone))}">${esc(s.phone)}</a>` : '<span class="faint">Not provided</span>')}
            ${dl('mail', 'Email', s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : '<span class="faint">Not provided</span>')}
            ${dl('pin', 'Home address', s.address ? esc(s.address) : '<span class="faint">Not provided</span>')}
            ${dl('heart', 'Emergency contact', s.emergency_name || s.emergency_phone ? `${esc(s.emergency_name || '')}${s.emergency_phone ? `<br><a href="${esc(tel(s.emergency_phone))}">${esc(s.emergency_phone)}</a>` : ''}` : '<span class="faint">Not provided</span>')}
            ${dl('clock', 'Schedule', `${esc(fSchedule(s, false))}<br><span class="faint">${esc(daysLabel(s.work_days))}${s.split_start ? ' · split shift' : ''}</span>`)}
            ${dl('calendar', 'Hired', s.hire_date ? `${esc(fYmd(s.hire_date, { month: 'long', day: 'numeric', year: 'numeric' }))}<br><span class="faint">${esc(tenure(s.hire_date))}</span>` : '<span class="faint">Not recorded</span>')}
            ${s.notes ? dl('note', 'Notes', esc(s.notes)) : ''}
          </dl></div>
          ${isManager() && !mine && !isMgrAccount && !s.assigned && can('employee_accounts') ? accountCard(s) : ''}
          ${isManager() && !mine && !isMgrAccount && !s.assigned && can('staff_manage') ? '<div class="card" id="pf-docs"></div>' : ''}
          ${d.upcomingLeave.length ? `<div class="card"><div class="card-head"><div class="grow"><h3>Upcoming leave</h3></div></div><ul class="people">${d.upcomingLeave.map((l) => `<li><div class="person">${icon('plane')}<span class="grow"><span class="n">${esc(l.type)}</span><span class="s">${esc(fRange(l.start_date, l.end_date))}</span></span>${leavePill(l.status)}</div></li>`).join('')}</ul></div>` : ''}
          <div class="card"><div class="card-head"><div class="grow"><h3>Today</h3><div class="sub">${esc(fDateLong(new Date(), tz))}</div></div></div>
            ${d.today.length ? `<ol class="timeline">${d.today.map((e) => `<li class="${e.type}"><span class="tl-dot">${icon(EVENT[e.type].icon)}</span><div><b>${esc(EVENT[e.type].label)}</b>${e.reason_type ? ` · ${esc(e.reason_type)}` : ''} <span class="num muted">${esc(fTime(e.at, tz))}</span>
              ${e.late_minutes ? pill('late', `${e.late_minutes}m late`) : ''}${e.correction_status === 'pending' ? pill('on_break', 'Correction asked') : ''}${e.note ? `<div class="s">“${esc(e.note)}”</div>` : ''}<div class="s faint">by ${esc(e.recorded_by_name || 'System')}</div></div></li>`).join('')}</ol>`
    : emptyState('No activity today', 'clock')}</div>
          ${mine ? '<div class="card" id="pf-corr-list"></div>' : ''}
        </aside>
        <section class="profile-main">
          <div class="row wrap range-row"><div class="seg" role="group" aria-label="Period">${[7, 14, 30, 90].map((n) => `<button class="seg-btn" data-days="${n}" aria-pressed="${n === days}">${n} days</button>`).join('')}</div>
            <span class="grow hint">${esc(fYmd(d.from, { month: 'short', day: 'numeric' }))} – ${esc(fYmd(d.to, { month: 'short', day: 'numeric', year: 'numeric' }))}</span>
            ${exportButtons('pf-exp')}</div>
          <div class="tiles">
            ${tile('Hours worked', fHours(st.hours), `${st.daysWorked} days · avg ${fHours(st.avgShift)} per shift`, null, 'timer')}
            ${tile('On-time rate', st.onTimeRate == null ? '—' : `${st.onTimeRate}%`, st.late ? `${st.late} late arrival${st.late > 1 ? 's' : ''} · ${st.lateMinutes} min total` : 'No late arrivals', null, 'check')}
            ${tile('Absences', st.absences, `of ${st.scheduledDays} scheduled days${st.leaveDays ? ` · ${st.leaveDays} on leave` : ''}`, st.absences ? 'critical' : null, st.absences ? null : 'calendar')}
            ${tile('Breaks', st.breaks, `${fHours(st.breakHours)} in total`, null, 'coffee')}
          </div>
          <div class="card"><div class="card-head"><div class="grow"><h3>Hours per day</h3><div class="sub">Scheduled days with no hours are absences</div></div></div><div class="chart-box" id="pf-chart"></div></div>
          <div class="card"><div class="card-head"><div class="grow"><h3>Attendance history</h3><div class="sub">Every shift in this period with punch-in, punch-out and breaks</div></div></div>
            <div class="table-wrap">${historyTable(d, s, tz)}</div></div>
        </section>
      </div>`;
    profileChart($('#pf-chart', el), d, days);
    $$('[data-days]', el).forEach((b) => b.addEventListener('click', () => { days = Number(b.dataset.days); S.observers.forEach((o) => o.disconnect()); S.observers = []; render(); }));
    $('#pf-edit')?.addEventListener('click', () => staffModal(s, s.property_id, render));
    if (isOwner()) {
      const account = async () => (await api('GET', '/api/users')).find((u) => u.id === s.user_id);
      $('#pf-shift')?.addEventListener('click', () => scheduleModal(s, render, 'owner'));
      $('#pf-tell')?.addEventListener('click', () => notifyShiftModal({ manager: s }));
      $('#pf-acc-edit')?.addEventListener('click', async () => userModal(await account(), render));
      $('#pf-acc-reset')?.addEventListener('click', async () => resetModal(await account(), render));
    }
    bindAccountCard(el, s, render);
    if ($('#pf-docs')) staffDocuments($('#pf-docs'), s);
    $('#pf-leave')?.addEventListener('click', () => leaveModal({ staff: [s], done: render }));
    $$('[data-punch]', el).forEach((b) => b.addEventListener('click', () => punchModal(s, b.dataset.punch, tz, render)));
    bindExport('pf-exp', () => historyExport(s.name, d, tz));
    if (mine) {
      $('#pf-corr').onclick = () => correctionRequestModal(s, render);
      myCorrections($('#pf-corr-list'), render);
    }
    setMeters(el);
  };
  await render();
}

/* ---------- shared by the staff profile and the employee's own history ---------- */
const fRange = (a, b) => (a === b ? fYmd(a, { weekday: 'short', month: 'short', day: 'numeric' }) : `${fYmd(a, { month: 'short', day: 'numeric' })} – ${fYmd(b, { month: 'short', day: 'numeric', year: 'numeric' })}`);
const dayCount = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const leavePill = (st) => ({ pending: pill('on_break', 'Waiting'), approved: pill('on_duty', 'Approved'), rejected: pill('late', 'Rejected'), cancelled: '<span class="pill inactive">Cancelled</span>' }[st] || esc(st));
function historyTable(d, s, tz) {
  if (!d.history.length) return emptyState('No shifts in this period', 'calendar');
  const missingOut = (h) => h.open && Date.now() - Date.parse(h.start) > (shiftMins(s) + S.settings.missing_checkout_minutes) * 60000;
  const histStatus = (h) => (h.leave ? `<span class="pill brand">${icon('plane', 'pill-ic')}On leave</span>` : h.absent ? pill('late', 'Absent') : missingOut(h) ? pill('late', 'No punch-out') : h.open ? pill('on_duty', 'In progress')
    : h.late ? pill('on_break', `Late ${h.late}m`) : pill('on_duty', 'On time'));
  const off = (h) => h.absent || h.leave;
  return `<table class="table"><thead><tr><th>Date</th><th>Punch in</th><th>Punch out</th><th class="right">Worked</th><th class="right">Breaks</th><th>Status</th><th>Notes</th></tr></thead><tbody>
    ${d.history.map((h) => `<tr><td><span class="n2">${esc(fYmd(h.date))}</span></td>
      <td class="num">${off(h) ? '<span class="faint">-</span>' : esc(fTime(h.start, tz))}</td>
      <td class="num">${off(h) || !h.end ? '<span class="faint">-</span>' : esc(fTime(h.end, tz))}</td>
      <td class="right num">${off(h) ? '-' : esc(fDur(h.workedMs))}</td>
      <td class="right num">${off(h) ? '-' : `${h.breaks} · ${esc(fDur(h.breakMs))}`}</td>
      <td>${histStatus(h)}</td>
      <td class="notes-cell">${h.leave ? esc(`${h.leave} leave`) : h.absent ? '<span class="faint">Scheduled, no punch-in</span>' : esc([h.property_name ? `At ${h.property_name}` : '', h.inNote, ...(h.reasons || []), h.outNote].filter(Boolean).join(' · ')) || '<span class="faint">-</span>'}</td></tr>`).join('')}
    </tbody></table>`;
}
function profileChart(box, d, days) {
  barChart(box, d.chart.map((c) => ({ label: fYmd(c.date, days > 14 ? { month: 'numeric', day: 'numeric' } : { weekday: 'short' }), full: fYmd(c.date, { weekday: 'long', month: 'short', day: 'numeric' }),
    value: c.hours, extra: c.leave ? `On leave (${c.leave})` : c.scheduled ? (c.hours ? 'Scheduled' : c.date === d.to ? 'Scheduled today' : 'Scheduled - absent') : 'Day off' })), { format: fHours, noun: 'worked', height: 200 });
}
function historyExport(name, d, tz) {
  return { name: `${name.replace(/\W+/g, '_')}_${d.from}_to_${d.to}`, title: `${name} - attendance`, sub: `${d.from} to ${d.to}`,
    headers: ['Date', 'Punch in', 'Punch out', 'Worked (h)', 'Breaks', 'Break time (h)', 'Late (min)', 'Status', 'Notes'],
    rows: d.history.map((h) => [h.date, h.absent || h.leave ? '' : fTime(h.start, tz), h.end ? fTime(h.end, tz) : '', h.absent || h.leave ? 0 : Math.round(h.workedMs / 360000) / 10,
      h.breaks || 0, h.absent || h.leave ? 0 : Math.round(h.breakMs / 360000) / 10, h.late || '', h.leave ? `Leave (${h.leave})` : h.absent ? 'Absent' : h.open ? 'Open' : h.late ? 'Late' : 'On time',
      [h.property_name ? `At ${h.property_name}` : '', h.inNote, ...(h.reasons || []), h.outNote].filter(Boolean).join(' | ')]) };
}
const EVENT_SHORT = { in: 'Punch-in', out: 'Punch-out', break_start: 'Break start', break_end: 'Break end' };
const corrPill = (st) => ({ pending: pill('on_break', 'Waiting for owner'), approved: pill('on_duty', 'Approved'), rejected: pill('late', 'Rejected'), cancelled: '<span class="pill inactive">Cancelled</span>' }[st] || esc(st));
/** A manager cannot fix their own entries: they ask their owner (SRS 3.4). */
async function correctionRequestModal(s, done) {
  const tz = s.timezone; const today = ymdIn(new Date(), tz);
  const evs = (await api('GET', `/api/events${qs({ staff_id: s.id, from: addDays(today, -13), to: today })}`)).filter((e) => e.correction_status !== 'pending');
  if (!evs.length) { toast('You have no entries from the last two weeks to correct', 'error'); return; }
  openModal({
    title: 'Ask your owner to correct an entry', sub: 'You cannot change your own attendance. Your owner sees this request and approves or rejects it.',
    body: `<div class="field"><label for="cr-ev">Entry</label><select class="select" id="cr-ev" name="event_id">${evs.map((e) => `<option value="${e.id}" data-date="${esc(e.local_date)}" data-time="${esc(hmIn(new Date(e.at), tz))}">${esc(fYmd(e.local_date))} · ${esc(EVENT_SHORT[e.type])} at ${esc(fTime(e.at, tz))}</option>`).join('')}</select></div>
      <div class="form-grid"><div class="field"><label for="cr-date">Correct date</label><input class="input" type="date" id="cr-date" name="date" required></div>
      <div class="field"><label for="cr-time">Correct time</label><input class="input" type="time" id="cr-time" name="time" required></div></div>
      <div class="field"><label for="cr-reason">Why it needs fixing</label><textarea class="textarea" id="cr-reason" name="reason" maxlength="300" required placeholder="e.g. The tablet was offline, I arrived at 7:40"></textarea></div>`,
    submit: 'Send to owner',
    onOpen: (f) => { const sync = () => { const o = f.elements.event_id.selectedOptions[0]; f.elements.date.value = o.dataset.date; f.elements.time.value = o.dataset.time; }; f.elements.event_id.addEventListener('change', sync); sync(); },
    onSubmit: async (f, close) => {
      await api('POST', '/api/corrections', { event_id: Number(val(f, 'event_id')), date: val(f, 'date'), time: val(f, 'time'), reason: val(f, 'reason') });
      close(); toast('Request sent to your owner'); done();
    },
  });
}
async function myCorrections(box, done) {
  const list = await api('GET', '/api/corrections');
  box.innerHTML = `<div class="card-head"><div class="grow"><h3>My correction requests</h3><div class="sub">Changes to your own attendance are approved by your owner</div></div></div>
    ${list.length ? `<ul class="people">${list.slice(0, 8).map((c) => `<li><div class="person">${icon('edit')}<span class="grow"><span class="n">${esc(EVENT_SHORT[c.type])}: ${esc(fDateTime(c.current_at, c.timezone))} → ${esc(fTime(c.requested_at, c.timezone))}</span>
      <span class="s">“${esc(c.reason)}”${c.decision_note ? ` · Owner: “${esc(c.decision_note)}”` : ''}</span></span>${corrPill(c.status)}
      ${c.status === 'pending' ? `<button class="btn btn-ghost btn-xs" data-corr-cancel="${c.id}">Cancel</button>` : ''}</div></li>`).join('')}</ul>`
    : emptyState('No requests', 'check', 'Use "Ask owner to correct" if one of your times is wrong.')}`;
  $$('[data-corr-cancel]', box).forEach((b) => b.addEventListener('click', async () => {
    try { await api('POST', `/api/corrections/${b.dataset.corrCancel}/cancel`); toast('Request cancelled'); done(); } catch (e) { toast(e.message, 'error'); }
  }));
}
/* ============================================================ logs */
async function viewLogs(el) {
  const today = ymdIn(new Date(), homeTz());
  const st = { property_id: isMulti() ? S.prop : '', staff_id: '', from: addDays(today, -6), to: today, type: '', late: '' };
  let rows = [];
  el.innerHTML = `
    ${pageHead({ title: 'Attendance logs', sub: 'Every punch with day, date and time. Corrections keep the original time and are written to the audit log.',
    actions: exportButtons('lg-exp') })}
    <div class="filters">
      ${isMulti() ? `<div class="field"><label for="lg-prop">Property</label><select class="select select-sm" id="lg-prop" data-k="property_id">${propertyOptions(st.property_id)}</select></div>` : ''}
      <div class="field"><label for="lg-staff">Staff</label><select class="select select-sm" id="lg-staff" data-k="staff_id"></select></div>
      <div class="field"><label for="lg-from">From</label><input class="input input-sm" type="date" id="lg-from" data-k="from" value="${st.from}"></div>
      <div class="field"><label for="lg-to">To</label><input class="input input-sm" type="date" id="lg-to" data-k="to" value="${st.to}"></div>
      <div class="field"><label for="lg-type">Action</label><select class="select select-sm" id="lg-type" data-k="type"><option value="">All actions</option>${Object.entries(EVENT).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="lg-late" data-k="late"> Late arrivals only</label>
    </div>
    <div class="card"><div class="card-head"><h3 id="lg-count">Entries</h3></div><div class="table-wrap" id="lg-table"></div></div>`;
  const loadStaff = async () => {
    const staff = await api('GET', `/api/staff${qs({ property_id: st.property_id, include_inactive: 1 })}`);
    $('#lg-staff').innerHTML = `<option value="">All staff</option>${staff.map((s) => `<option value="${s.id}">${esc(s.name)}${isMulti() && !st.property_id ? ` - ${esc(s.property_name)}` : ''}</option>`).join('')}`;
  };
  const load = async () => {
    rows = await api('GET', `/api/events${qs(st)}`);
    $('#lg-count').textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? 'entry' : 'entries'}${rows.length >= 1000 ? ' (showing first 1,000)' : ''}`;
    $('#lg-table').innerHTML = rows.length ? `<table class="table"><thead><tr><th>Day &amp; date</th><th>Time</th><th>Staff</th>${isMulti() ? '<th>Property</th>' : ''}<th>Action</th><th>Reason / note</th><th>Recorded by</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(fYmd(r.local_date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</td>
        <td class="num">${esc(fTime(r.at, r.timezone))}${r.edited_at ? `<div class="edited" title="${esc(`Originally ${fDateTime(r.original_at, r.timezone)} - changed by ${r.edited_by_name}: ${r.edit_reason}`)}">Edited</div>` : ''}</td>
        <td><a class="n" href="#/staff/${r.staff_id}">${esc(r.staff_name)}</a><div class="hint">${esc(r.position)}</div></td>${isMulti() ? `<td>${esc(r.property_name)}</td>` : ''}
        <td><span class="row ev-${r.type}">${icon(EVENT[r.type].icon)}${esc(EVENT[r.type].label)}</span></td>
        <td>${r.reason_type ? `<b>${esc(r.reason_type)}</b> ` : ''}${r.note ? esc(r.note) : r.reason_type ? '' : '<span class="faint">-</span>'}${r.late_minutes ? ` ${pill('late', `${r.late_minutes}m late`)}` : ''}${r.distance_m != null ? `<div class="hint">${icon('pin')} ${r.distance_m} m from the hotel</div>` : ''}</td>
        <td class="muted">${esc(r.recorded_by_name || 'System')}</td>
        <td class="right">${r.correction_status === 'pending' ? pill('on_break', 'Owner reviewing') : r.mine ? `<button class="btn btn-sm btn-ghost" data-ask="${r.id}" title="Your own entries are corrected by your owner">${icon('edit')}Ask owner</button>` : can('attendance_correct') ? `<button class="btn btn-sm btn-ghost" data-fix="${r.id}">${icon('edit')}Correct</button>` : ''}</td></tr>`).join('')}</tbody></table>`
      : emptyState('No entries for these filters', 'list', 'Widen the date range or clear a filter.');
  };
  $$('[data-k]', el).forEach((inp) => inp.addEventListener('change', async () => {
    st[inp.dataset.k] = inp.type === 'checkbox' ? (inp.checked ? '1' : '') : inp.value;
    if (inp.dataset.k === 'property_id') { st.staff_id = ''; S.prop = inp.value; localStorage.setItem('sd-prop', inp.value); await loadStaff(); }
    load().catch((e) => toast(e.message, 'error'));
  }));
  bindExport('lg-exp', () => ({ name: `attendance_${st.from}_to_${st.to}`, title: 'Attendance log', sub: `${S.me.property_name || ''} · ${st.from} to ${st.to}`,
    headers: ['Date', 'Day', 'Time', 'Staff', 'Position', 'Property', 'Action', 'Break reason', 'Note', 'Late (min)', 'Metres from hotel', 'Recorded by', 'Edited', 'Edit reason'],
    rows: rows.map((r) => [r.local_date, fYmd(r.local_date, { weekday: 'long' }), fTime(r.at, r.timezone), r.staff_name, r.position, r.property_name, EVENT[r.type].label,
      r.reason_type || '', r.note, r.late_minutes || '', r.distance_m ?? '', r.recorded_by_name || '', r.edited_at ? 'Yes' : '', r.edit_reason || '']) }));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fix]'); if (b) correctModal(rows.find((r) => r.id === Number(b.dataset.fix)), load);
    if (e.target.closest('[data-ask]')) correctionRequestModal({ id: S.me.staff_id, timezone: S.me.timezone }, load);
  });
  await loadStaff();
  await load();
}

function correctModal(r, done) {
  const d = new Date(r.at);
  openModal({
    title: 'Correct an entry', sub: `${esc(r.staff_name)} · ${esc(EVENT[r.type].label)} · recorded ${esc(fDateTime(r.at, r.timezone))}`,
    body: `<div class="form-grid">
      <div class="field"><label for="cf-date">Date</label><input class="input" type="date" id="cf-date" name="date" value="${ymdIn(d, r.timezone)}" required></div>
      <div class="field"><label for="cf-time">Time (${esc(tzShort(r.timezone))})</label><input class="input" type="time" id="cf-time" name="time" value="${hmIn(d, r.timezone)}" required></div>
      <div class="field full"><label for="cf-note">Note</label><input class="input" id="cf-note" name="note" value="${esc(r.note)}" maxlength="300"></div>
      <div class="field full"><label for="cf-reason">Reason for correction (required)</label><input class="input" id="cf-reason" name="edit_reason" maxlength="200" placeholder="e.g. Forgot to punch out - confirmed with the shift supervisor" required></div>
      <p class="hint full">${icon('lock')} The original time is kept, and this change is written to the audit log with your name.</p></div>`,
    submit: 'Save correction',
    onSubmit: async (f, close) => {
      await api('PATCH', `/api/events/${r.id}`, { date: val(f, 'date'), time: val(f, 'time'), note: val(f, 'note'), edit_reason: val(f, 'edit_reason') });
      close(); toast('Entry corrected'); pollNotifications(); await done();
    },
  });
}

/* ============================================================ reports (manager) */
// SRS 6: today / this week / this month or any range; by employee, department, day (shift coverage), breaks and leave;
// export as CSV, Excel or PDF.
async function viewReports(el) {
  const tz = homeTz(); const today = ymdIn(new Date(), tz);
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const st = { from: monday, to: today };
  let data = null; let tab = 'people';
  const ranges = { today: [today, today], week: [monday, today], month: [`${today.slice(0, 8)}01`, today], last30: [addDays(today, -29), today] };
  const TABS = [['people', 'By employee'], ['departments', 'By department'], ['days', 'By day'], ['breaks', 'Breaks'], ['leave', 'Leave']];
  el.innerHTML = `
    ${pageHead({ title: 'Reports', sub: 'Hours worked, overtime, breaks, lateness, early departures, absences and leave.', actions: exportButtons('rp-exp') })}
    <div class="filters">
      <div class="chips" role="group" aria-label="Quick ranges">${Object.entries({ today: 'Today', week: 'This week', month: 'This month', last30: 'Last 30 days' }).map(([k, v]) => `<button class="chip" data-range="${k}" aria-pressed="${k === 'week'}">${v}</button>`).join('')}</div>
      <div class="field"><label for="rp-from">From</label><input class="input input-sm" type="date" id="rp-from" data-k="from" value="${st.from}"></div>
      <div class="field"><label for="rp-to">To</label><input class="input input-sm" type="date" id="rp-to" data-k="to" value="${st.to}"></div>
    </div>
    <div class="tiles" id="rp-tiles"></div>
    <div class="card"><div class="card-head wrap"><div class="seg" role="tablist" aria-label="Report">${TABS.map(([k, v]) => `<button class="seg-btn" role="tab" data-tab="${k}" aria-pressed="${k === tab}">${v}</button>`).join('')}</div>
      <span class="grow"></span><span class="hint" id="rp-rules"></span></div><div class="table-wrap" id="rp-table"></div></div>`;
  const h = (n) => fHours(n || 0);
  // every tab is one table: the same rows are drawn on screen and exported
  const views = {
    people: () => ({ title: 'Hours by employee',
      headers: ['Employee', 'ID', 'Department', 'Job title', 'Schedule', 'Days worked', 'Hours worked', 'Counted hours', 'Overtime (h)', 'Breaks', 'Breaks counted as work (h)', 'Breaks not counted (h)', 'Late arrivals', 'Late minutes', 'Early departures', 'Early minutes', 'Absences', 'Leave days'],
      rows: data.rows.map((r) => [r.name + (r.assigned_from ? ` (from ${r.assigned_from})` : ''), empId(r.id), r.department || '', r.position || '', r.schedule, r.days, r.hours, r.paidHours, r.overtimeHours, r.breaks, r.paidBreakHours, r.deductedBreakHours, r.late, r.lateMinutes, r.early, r.earlyMinutes, r.absences, r.leaveDays]),
      html: () => `<table class="table"><thead><tr><th>Employee</th><th class="right">Days</th><th class="right">Worked</th><th class="right">Counted</th><th class="right">Overtime</th><th class="right">Breaks</th><th class="right">Late</th><th class="right">Early out</th><th class="right">Absent</th><th class="right">Leave</th></tr></thead><tbody>
        ${data.rows.map((r) => `<tr><td><a class="cell-person" href="#/staff/${r.id}">${avatar(r.name, 'sm')}<span><span class="n">${esc(r.name)}</span><span class="s">${esc(r.position || '')}${r.department ? ` · ${esc(r.department)}` : ''}${r.assigned_from ? ` · from ${esc(r.assigned_from)}` : ''}</span></span></a></td>
          <td class="right num">${r.days}</td><td class="right num">${h(r.hours)}</td><td class="right num"><b>${h(r.paidHours)}</b></td>
          <td class="right">${r.overtimeHours ? pill('on_break', h(r.overtimeHours)) : '<span class="faint">0</span>'}</td>
          <td class="right num">${r.breaks} · ${h(r.breakHours)}${r.paidBreakHours ? `<div class="s faint">${h(r.paidBreakHours)} counted as work</div>` : ''}</td>
          <td class="right">${r.late ? pill('late', `${r.late}× · ${r.lateMinutes}m`) : '<span class="faint">0</span>'}</td>
          <td class="right">${r.early ? pill('on_break', `${r.early}× · ${r.earlyMinutes}m`) : '<span class="faint">0</span>'}</td>
          <td class="right">${r.absences ? pill('late', String(r.absences)) : '<span class="faint">0</span>'}</td><td class="right num">${r.leaveDays || '<span class="faint">0</span>'}</td></tr>`).join('')}</tbody></table>` }),
    departments: () => ({ title: 'Hours by department',
      headers: ['Department', 'People', 'Days worked', 'Hours worked', 'Counted hours', 'Overtime (h)', 'Break hours', 'Late arrivals', 'Early departures', 'Absences', 'Leave days'],
      rows: data.departments.map((d) => [d.department, d.people, d.days, d.hours, d.paidHours, d.overtimeHours, d.breakHours, d.late, d.early, d.absences, d.leaveDays]) }),
    days: () => ({ title: 'Shift coverage by day',
      headers: ['Date', 'Scheduled', 'Present', 'On leave', 'Absent', 'Coverage %', 'Late arrivals', 'Hours worked'],
      rows: data.daysList.map((d) => [d.date, d.scheduled, d.present, d.onLeave, d.absent, d.coverage ?? '', d.late, d.hours]),
      html: () => `<table class="table"><thead><tr><th>Date</th><th class="right">Scheduled</th><th class="right">Present</th><th class="right">On leave</th><th class="right">Absent</th><th>Coverage</th><th class="right">Late</th><th class="right">Hours</th></tr></thead><tbody>
        ${data.daysList.map((d) => `<tr><td>${esc(fYmd(d.date))}</td><td class="right num">${d.scheduled}</td><td class="right num">${d.present}</td><td class="right num">${d.onLeave}</td>
          <td class="right">${d.absent ? pill('late', String(d.absent)) : '<span class="faint">0</span>'}</td>
          <td><div class="row"><span class="num hrs">${d.coverage == null ? '-' : `${d.coverage}%`}</span><span class="meter"><span class="meter-fill" data-w="${d.coverage || 0}"></span></span></div></td>
          <td class="right num">${d.late}</td><td class="right num">${h(d.hours)}</td></tr>`).join('')}</tbody></table>` }),
    breaks: () => ({ title: 'Breaks by category',
      headers: ['Category', 'Allowed (min)', 'Counted as work time', 'Breaks taken', 'Total minutes', 'Minutes counted as work', 'Average minutes', 'Over the allowance', 'Minutes over'],
      rows: data.breaks.map((b) => [b.reason, b.allowed, b.paid ? 'Yes' : data.rules.short_break_paid_minutes ? `Up to ${data.rules.short_break_paid_minutes} min` : 'No', b.count, b.minutes, b.paidMinutes, b.count ? Math.round(b.minutes / b.count) : 0, b.over, b.overMinutes]) }),
    leave: () => ({ title: 'Leave in this period',
      headers: ['Employee', 'Department', 'Type', 'From', 'To', 'Days in period', 'Status', 'Reason'],
      rows: data.leave.map((l) => [l.staff_name, l.department || '', l.type, l.start_date, l.end_date, l.days, l.status === 'pending' ? 'Waiting for decision' : 'Approved', l.reason || '']) }),
  };
  const plainTable = (v) => (v.rows.length ? `<table class="table"><thead><tr>${v.headers.map((x, i) => `<th class="${i ? 'right' : ''}">${esc(x)}</th>`).join('')}</tr></thead><tbody>
    ${v.rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'right num' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : emptyState('Nothing in this period', 'chart'));
  const draw = () => {
    const v = views[tab]();
    $('#rp-table').innerHTML = !data.rows.length && tab === 'people' ? emptyState('No attendance in this range', 'chart') : v.html ? v.html() : plainTable(v);
    $$('[data-tab]', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
    setMeters(el);
  };
  const load = async () => {
    data = await api('GET', `/api/reports${qs(st)}`);
    const t = data.totals;
    $('#rp-rules').textContent = `Overtime after ${data.rules.overtime_hours}h a shift · breaks counted as work time: ${data.rules.paid_breaks.join(', ') || 'none'}${data.rules.short_break_paid_minutes ? `, and any break up to ${data.rules.short_break_paid_minutes} min` : ''} · from Payroll > Pay rules`;
    $('#rp-tiles').innerHTML = [
      tile('Counted hours', fHours(t.paidHours || 0), `${fHours(t.hours || 0)} worked, with break rules applied · ${fYmd(data.from)} – ${fYmd(data.to)}`, null, 'timer'),
      tile('Overtime', fHours(t.overtimeHours || 0), `After ${data.rules.overtime_hours}h in one shift`, t.overtimeHours ? 'warning' : null, 'clock'),
      tile('Breaks', fHours(t.breakHours || 0), `${fHours(t.paidBreakHours || 0)} counted as work · ${fHours(t.deductedBreakHours || 0)} not counted`, null, 'coffee'),
      tile('Late · early · absent', `${t.late || 0} · ${t.early || 0} · ${t.absences || 0}`, `${t.leaveDays || 0} leave days`, (t.late || t.absences) ? 'critical' : null),
    ].join('');
    draw();
  };
  bindExport('rp-exp', () => { const v = views[tab](); return { name: `${tab}_report_${st.from}_to_${st.to}`, title: v.title, sub: `${S.me.property_name} · ${st.from} to ${st.to}`, headers: v.headers, rows: v.rows }; });
  $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
  $$('[data-k]', el).forEach((inp) => inp.addEventListener('change', () => {
    st[inp.dataset.k] = inp.value;
    $$('[data-range]', el).forEach((c) => c.setAttribute('aria-pressed', 'false'));
    load().catch((e) => toast(e.message, 'error'));
  }));
  $$('[data-range]', el).forEach((c) => c.addEventListener('click', () => {
    [st.from, st.to] = ranges[c.dataset.range];
    $('#rp-from').value = st.from; $('#rp-to').value = st.to;
    $$('[data-range]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    load().catch((e) => toast(e.message, 'error'));
  }));
  await load();
}


/* ============================================================ properties */
const SUB_LABEL = { trial: 'Trial', active: 'Active', past_due: 'Past due', cancelled: 'Cancelled' };
async function viewProperties(el) {
  let filter = 'all';
  const draw = async () => {
    S.props = await api('GET', '/api/properties');
    el.innerHTML = `
      ${pageHead({ title: 'My Hotels', sub: 'Each of your hotels on its own. Open a hotel to see who manages it and how it is doing today.',
    actions: `<button class="btn btn-primary" id="add-prop">${icon('plus')}<span>Register property</span></button>` })}
      <div class="chips" role="group" aria-label="Filter properties" id="pp-filter">${[['all', 'All'], ['active', 'Active'], ['inactive', 'Deactivated']].map(([k, l]) => `<button class="chip" data-pf="${k}" aria-pressed="${k === filter}">${l}<span class="count">${S.props.filter((p) => k === 'all' || (k === 'active' ? p.active : !p.active)).length}</span></button>`).join('')}</div>
      <div class="prop-grid mt">${S.props.filter((p) => filter === 'all' || (filter === 'active' ? p.active : !p.active)).map((p) => `<div class="card prop-card ${p.active ? '' : 'is-off'}">
        <div class="head"><span class="prop-icon">${icon('building')}</span><div class="grow"><h3>${esc(p.name)}</h3><div class="hint">${esc(p.type)} · ${esc(p.city || '-')}</div></div>${p.active ? pill('on_duty', 'Active') : '<span class="pill inactive">Deactivated</span>'}</div>
        <div class="prop-stats"><div><div class="k">Staff</div><div class="v num">${p.staff_count}</div></div><div><div class="k">Local time</div><div class="v num">${esc(fTime(new Date(), p.timezone))} <span class="faint">${esc(tzShort(p.timezone))}</span></div></div></div>
        <div class="hint row">${icon('user')}<span>${p.managers ? `Manager: <b>${esc(p.managers)}</b>` : '<span class="warn-text">No manager assigned</span>'}</span></div>
        <div class="hint row">${icon('pin')}<span>${esc(p.address || '-')}${p.phone ? ` · ${esc(p.phone)}` : ''}</span></div>
        <div class="row wrap"><a class="btn btn-sm btn-primary" href="#/properties/${p.id}">Open hotel</a><button class="btn btn-sm" data-edit="${p.id}">${icon('edit')}Edit</button>
          <button class="btn btn-sm btn-ghost ${p.active ? 'danger-text' : ''}" data-active="${p.id}">${p.active ? 'Deactivate' : 'Activate'}</button></div>
      </div>`).join('') || `<div class="card">${emptyState('No properties here', 'building', 'Register your first hotel or motel.')}</div>`}</div>`;
    $('#add-prop').onclick = () => propertyModal(null, draw);
    $$('[data-pf]', el).forEach((b) => b.addEventListener('click', () => { filter = b.dataset.pf; draw(); }));
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => propertyModal(propById(b.dataset.edit), draw)));
    $$('[data-active]', el).forEach((b) => b.addEventListener('click', () => {
      const p = propById(b.dataset.active);
      if (p.active) {
        confirmModal(`Deactivate ${p.name}?`, `Its manager is signed out straight away and cannot sign in until you activate it again. Attendance history is kept.`, 'Deactivate', async () => {
          await api('POST', `/api/properties/${p.id}/active`, { active: false }); toast(`${p.name} deactivated`); await draw();
        });
      } else api('POST', `/api/properties/${p.id}/active`, { active: true }).then(() => { toast(`${p.name} activated`); draw(); }).catch((e) => toast(e.message, 'error'));
    }));
  };
  await draw();
}

async function propertyModal(p, done, ownerId = null) {
  let owners = [];
  if (isAdmin()) { try { owners = await api('GET', '/api/owners'); } catch (e) { toast(e.message, 'error'); return; } }
  openModal({
    title: p ? `Edit ${p.name}` : 'Add property', wide: true,
    body: `<div class="form-grid">
      <div class="field full"><label for="pf-name">Property name *</label><input class="input" id="pf-name" name="name" value="${esc(p?.name)}" maxlength="80" required></div>
      <div class="field"><label for="pf-type">Type</label><select class="select" id="pf-type" name="type">${S.meta.propertyTypes.map((t) => `<option ${t === (p?.type || 'Hotel') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label for="pf-tz">Time zone</label><select class="select" id="pf-tz" name="timezone">${tzOptions(p?.timezone || S.settings.timezone)}</select></div>
      <div class="field full"><label for="pf-addr">Street address</label><input class="input" id="pf-addr" name="address" value="${esc(p?.address)}" maxlength="160"></div>
      <div class="field"><label for="pf-city">City, State</label><input class="input" id="pf-city" name="city" value="${esc(p?.city)}" maxlength="80" placeholder="Austin, TX"></div>
      <div class="field"><label for="pf-phone">Front desk phone</label><input class="input" id="pf-phone" name="phone" value="${esc(p?.phone)}" maxlength="40"></div>
      ${isAdmin() ? `<div class="field full"><label for="pf-owner">Owner</label><select class="select" id="pf-owner" name="owner_id"><option value="">No owner yet</option>${owners.map((o) => `<option value="${o.id}" ${o.id === (p ? p.owner_id : ownerId) ? 'selected' : ''}>${esc(o.name)} · ${esc(o.company)}${o.active ? '' : ' (disabled)'}</option>`).join('')}</select>
        <span class="hint">The owner sees this hotel and creates its managers. You see the hotel only.</span></div>` : ''}
      <div class="field full form-part"><span class="label">${icon('pin')} Punch-in location</span><span class="hint">Staff can only punch in and out near this point. Stand at the hotel and use your current location, or copy the position from a map (right-click the hotel in Google Maps and paste it under Latitude).</span></div>
      <div class="field"><label for="pf-lat">Latitude</label><input class="input" id="pf-lat" name="latitude" inputmode="text" maxlength="60" value="${p?.latitude ?? ''}" placeholder="25.7826"></div>
      <div class="field"><label for="pf-lng">Longitude</label><input class="input" id="pf-lng" name="longitude" inputmode="text" maxlength="30" value="${p?.longitude ?? ''}" placeholder="-80.1307"></div>
      <div class="field"><label for="pf-radius">Permitted distance</label><div class="input-suffix"><input class="input" id="pf-radius" name="geo_radius" type="number" min="50" max="2000" value="${p?.geo_radius ?? 200}" required><span>metres</span></div></div>
      <div class="field"><span class="label">&nbsp;</span><div class="row wrap"><button type="button" class="btn btn-sm" id="pf-here">${icon('pin')}Use my current location</button><a class="btn btn-sm btn-ghost" id="pf-map" target="_blank" rel="noopener noreferrer">View on map</a></div></div>
      <span class="hint full" id="pf-loc-note" role="status"></span>
      ${p ? `<label class="check full"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Active</label>` : ''}</div>`,
    submit: p ? 'Save changes' : 'Add property',
    onOpen: (f) => {
      const lat = f.elements.latitude; const lng = f.elements.longitude; const note = $('#pf-loc-note', f); const map = $('#pf-map', f);
      const sync = () => {
        const pair = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(lat.value); // "25.78, -80.13" pasted from a map
        if (pair) { lat.value = pair[1]; lng.value = pair[2]; }
        const ok = lat.value.trim() && lng.value.trim();
        map.classList.toggle('hidden', !ok); if (ok) map.href = `https://www.google.com/maps?q=${encodeURIComponent(`${lat.value.trim()},${lng.value.trim()}`)}`;
      };
      lat.addEventListener('input', sync); lng.addEventListener('input', sync); sync();
      $('#pf-here', f).onclick = async (e) => {
        const b = e.currentTarget; b.disabled = true; note.textContent = 'Finding your location…';
        try { const at = await getLocation(); lat.value = at.lat.toFixed(6); lng.value = at.lng.toFixed(6); sync(); note.textContent = `Found, accurate to ${Math.round(at.accuracy)} m. ${at.accuracy > 100 ? 'That is not very precise: check it on the map, or use a phone with GPS.' : 'Select Save to use it.'}`; } catch (x) { note.textContent = x.message; } finally { b.disabled = false; }
      };
    },
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name'), type: val(f, 'type'), timezone: val(f, 'timezone'), address: val(f, 'address'), city: val(f, 'city'), phone: val(f, 'phone'),
        latitude: val(f, 'latitude'), longitude: val(f, 'longitude'), geo_radius: Number(val(f, 'geo_radius')) };
      if (f.elements.active) body.active = f.elements.active.checked;
      if (f.elements.owner_id) body.owner_id = f.elements.owner_id.value;
      if (p) await api('PUT', `/api/properties/${p.id}`, body); else await api('POST', '/api/properties', body);
      S.props = await api('GET', '/api/properties');
      close(); toast(p ? 'Hotel updated' : isAdmin() ? 'Hotel registered. Its owner can now create the manager account.' : 'Hotel registered with default departments. Now create its manager account under Managers.'); await done();
    },
  });
}

/* ============================================================ managers (users) */
const genPassword = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz'; const d = '23456789'; const s = '@#$%!';
  const r = (set) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  return [r(a), r(a), r(a), r(a), r(a), r(a), r(d), r(d), r(s), r(a.slice(0, 24))].join('');
};

function userModal(u, done, presetProperty = '') {
  const pw = genPassword();
  openModal({
    title: u ? `Edit ${u.name}` : 'Create manager account', wide: true,
    body: `<div class="form-grid">
      <div class="field"><label for="uf-name">Full name *</label><input class="input" id="uf-name" name="name" value="${esc(u?.name)}" maxlength="80" required></div>
      <div class="field"><label for="uf-email">Email (contact)</label><input class="input" id="uf-email" name="email" type="email" value="${esc(u?.email)}" maxlength="120"></div>
      <div class="field ${isAdmin() ? '' : 'hidden'}"><label for="uf-role">Role</label><select class="select" id="uf-role" name="role"><option value="manager" ${u?.role !== 'superadmin' ? 'selected' : ''}>Hotel Manager</option>${isAdmin() ? `<option value="superadmin" ${u?.role === 'superadmin' ? 'selected' : ''}>Super Admin (full access)</option>` : ''}</select></div>
      <div class="field" id="uf-prop-wrap"><label for="uf-prop">Assigned property *</label><select class="select" id="uf-prop" name="property_id">${propertyOptions(u?.property_id ?? presetProperty, { all: false })}</select></div>
      <div class="field full"><span class="label">Sign-in username (created automatically)</span><div class="username-preview" id="uf-user"></div>
        <span class="hint">Pattern: firstname_manager_hotelname@shiftdesk${isAdmin() ? ' for managers, firstname_admin@shiftdesk for super admins' : ''}. A number is added if the name is already taken.</span></div>
      ${u ? `<label class="check full"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Account active - disabling signs the person out immediately</label>` : `
      <div class="field"><label for="uf-phone">Phone</label><input class="input" id="uf-phone" name="phone" type="tel" maxlength="40"></div><div></div>
      <div class="field"><label for="uf-start">Shift starts</label><input class="input" type="time" id="uf-start" name="shift_start" value="08:00"></div>
      <div class="field"><label for="uf-end">Shift ends</label><input class="input" type="time" id="uf-end" name="shift_end" value="17:00"></div>
      <div class="field full"><label for="uf-pw">Temporary password</label><div class="input-group"><input class="input num" id="uf-pw" name="password" value="${esc(pw)}" required><button type="button" class="btn" id="uf-gen">${icon('refresh')}New</button></div>
        <span class="hint">Share it privately. They will be asked to choose their own password the first time they sign in.</span></div>`}</div>`,
    submit: u ? 'Save changes' : 'Create account',
    onOpen: (f) => {
      const sync = () => {
        $('#uf-prop-wrap', f).classList.toggle('hidden', f.elements.role.value !== 'manager');
        $('#uf-user', f).textContent = usernamePreview(val(f, 'name') || 'firstname', f.elements.role.value, propById(f.elements.property_id.value)?.name);
      };
      ['role', 'property_id', 'name'].forEach((n) => f.elements[n].addEventListener(n === 'name' ? 'input' : 'change', sync)); sync();
      $('#uf-gen', f)?.addEventListener('click', () => { f.elements.password.value = genPassword(); });
    },
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name'), email: val(f, 'email'), role: val(f, 'role'), property_id: val(f, 'property_id') };
      let r;
      if (u) { body.active = f.elements.active.checked; r = await api('PUT', `/api/users/${u.id}`, body); }
      else { Object.assign(body, { password: f.elements.password.value, phone: val(f, 'phone'), shift_start: val(f, 'shift_start'), shift_end: val(f, 'shift_end'), must_change_password: true }); r = await api('POST', '/api/users', body); }
      close();
      S.props = await api('GET', '/api/properties');
      await done();
      // after done(): a full re-render clears open dialogs
      if (!u) credentialsModal(body.name, r.username, body.password);
      else toast(r.username !== u.username ? `Account updated. New username: ${r.username}` : 'Account updated');
    },
  });
}

const slugPart = (v, max) => String(v ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, max);
/** Mirrors the server's username rule so people can see the username before saving. */
function usernamePreview(name, role, propertyName) {
  const first = slugPart(String(name).trim().split(/\s+/)[0], 20) || 'firstname';
  return role === 'superadmin' ? `${first}_admin@shiftdesk` : role === 'owner' ? `${first}_owner@shiftdesk`
    : `${first}_${role === 'manager' ? 'manager' : 'employee'}_${slugPart(propertyName, 32) || 'hotelname'}@shiftdesk`;
}
/** Shown once after an account is created: the details to hand to the person. */
function credentialsModal(name, username, password) {
  openModal({
    title: `Sign-in details for ${name}`, sub: 'Give these to the person privately. They choose their own password the first time they sign in.',
    body: `<dl class="kv cred"><dt>Username</dt><dd><code>${esc(username)}</code> <button type="button" class="btn btn-sm btn-ghost" data-copy="${esc(username)}">${icon('copy')}Copy</button></dd>
      <dt>Temporary password</dt><dd><code>${esc(password)}</code> <button type="button" class="btn btn-sm btn-ghost" data-copy="${esc(password)}">${icon('copy')}Copy</button></dd>
      <dt>Sign-in page</dt><dd><code>${esc(location.origin)}</code></dd></dl>`,
    submit: 'Done', cancel: '',
    onOpen: (f) => $$('[data-copy]', f).forEach((b) => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy it'; } })),
    onSubmit: async (f, close) => close(),
  });
}

function resetModal(u, done) {
  openModal({
    title: `Reset password - ${u.name}`, sub: 'They are signed out everywhere and must choose a new password when they next sign in.',
    body: `<div class="field"><label for="rs-pw">New temporary password</label><div class="input-group"><input class="input num" id="rs-pw" name="password" value="${esc(genPassword())}" required><button type="button" class="btn" id="rs-gen">${icon('refresh')}New</button></div></div>`,
    submit: 'Reset password',
    onOpen: (f) => { $('#rs-gen', f).onclick = () => { f.elements.password.value = genPassword(); }; },
    onSubmit: async (f, close) => { await api('POST', `/api/users/${u.id}/reset-password`, { password: f.elements.password.value }); close(); toast('Password reset'); await done?.(); },
  });
}

/* ============================================================ super admin: platform home, owners and their hotels */
const ownerStatus = (o) => (!o.active ? '<span class="pill inactive">Disabled</span>' : o.default_password || o.must_change_password ? pill('on_break', 'Initial password') : pill('on_duty', 'Active'));

function ownerCard(o, names) {
  return `<a class="card owner-card ${o.active ? '' : 'is-off'}" href="#/owners/${o.id}">
    <div class="oc-head">${avatar(o.name)}<div class="grow"><div class="oc-name">${esc(o.name)}</div><div class="oc-company">${esc(o.company)}</div></div>${ownerStatus(o)}</div>
    <div class="oc-stats"><div><span class="k">Hotels</span><span class="v num">${names.length}</span></div><div><span class="k">Active</span><span class="v num">${o.active_hotels ?? o.active_properties ?? 0}</span></div>
      <div><span class="k">Monthly</span><span class="v num">${esc(usd(o.monthly || 0))}</span></div></div>
    <div class="oc-hotels">${names.length ? names.map((n) => `<span class="chip-sm">${icon('building')}${esc(n)}</span>`).join('') : '<span class="faint">No hotels yet</span>'}</div>
    <div class="row wrap">${o.plan_name ? `<span class="chip-sm">${icon('card')}${esc(o.plan_name)}</span>` : ''}${o.subscription_status !== undefined ? subStatusPill(o.subscription_status) : ''}</div>
    <div class="oc-foot"><span class="mono-sm grow">${esc(o.username)}</span><span class="faint">Last sign-in ${esc(timeAgo(o.last_login))}</span>${icon('chevron')}</div></a>`;
}

/** Super admin home: owners, their hotels and platform health. Nothing from inside a hotel. */
async function viewPlatformHome(el) {
  const d = await api('GET', '/api/platform');
  const tz = S.settings.timezone; const t = d.totals;
  el.innerHTML = `
    ${pageHead({ eyebrow: esc(fDateLong(new Date(), tz)), title: `${greeting(tz)}, ${esc(firstName(S.me.name))}`,
    sub: `Platform overview · <b>${t.activeOwners}</b> active owner${t.activeOwners === 1 ? '' : 's'} · ${t.activeHotels} active hotel${t.activeHotels === 1 ? '' : 's'}`,
    actions: `<button class="btn" id="ph-ann">${icon('megaphone')}<span>Announcement</span></button><button class="btn btn-primary" id="ph-owner">${icon('plus')}<span>Create owner</span></button>` })}
    <div class="tiles">
      ${tile('Owners', t.owners, `${t.activeOwners} active · ${t.ownersWith2fa} with 2-step verification`, null, 'briefcase')}
      ${tile('Hotels', t.hotels, `${t.activeHotels} active · ${t.newHotelsThisMonth} new this month`, null, 'building')}
      ${tile('Monthly subscriptions', usd(t.mrr), `${t.trials} on trial · ${t.pastDue} past due`, t.pastDue ? 'warning' : null, 'card')}
      ${tile('Owner sign-ins (24h)', t.ownerSignIns24h, t.unowned ? `${t.unowned} hotel${t.unowned > 1 ? 's' : ''} without an owner` : 'Every hotel has an owner', t.unowned ? 'warning' : null, 'lock')}
    </div>
    <div class="tiles">
      ${tile('Collected this month', usd(t.collectedThisMonth), 'Owner payments recorded', 'good')}
      ${tile('Outstanding', usd(t.outstanding), `${t.overdueInvoices} overdue invoice${t.overdueInvoices === 1 ? '' : 's'}`, t.overdueInvoices ? 'critical' : null, t.overdueInvoices ? null : 'dollar')}
      ${tile('Owners with 2-step', `${t.ownersWith2fa}/${t.activeOwners}`, 'Active owner accounts protected by MFA', null, 'shield')}
      ${tile('New hotels this month', t.newHotelsThisMonth, `${t.hotels} hotels on the platform`, null, 'building')}
    </div>
    <div class="section-title"><h3>Owners</h3><a href="#/owners" class="link">All owners ${icon('chevron')}</a></div>
    <div class="owner-grid">${d.owners.map((o) => ownerCard(o, o.hotel_names)).join('') || `<div class="card">${emptyState('No owners yet', 'briefcase', 'Create the first owner and give them their hotels.')}</div>`}</div>
    <div class="grid-2 even">
      ${notesCard('ph', '', 'Needs your attention', 'Owner accounts, hotels without an owner and security')}
      <div class="card"><div class="card-head"><div class="grow"><h3>Recent owner activity</h3><div class="sub">What owners did on the platform</div></div><a class="btn btn-ghost btn-sm" href="#/audit">Audit Logs</a></div>
        ${d.activity.length ? `<ul class="feed">${d.activity.map(activityItem).join('')}</ul>` : emptyState('No activity yet', 'history')}</div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Money collected</h3><div class="sub">Owner payments per month · last 6 months</div></div>${viewToggle('ph-toggle')}</div><div class="chart-box" id="ph-chart"></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Subscriptions</h3><div class="sub">One per owner</div></div><a class="btn btn-ghost btn-sm" href="#/billing">Billing</a></div>
        <div class="table-wrap"><table class="table compact"><thead><tr><th>Owner</th><th>Plan</th><th class="right">Monthly</th><th class="right">Unpaid</th></tr></thead><tbody>
        ${d.owners.map((o) => `<tr><td><a class="n2" href="#/owners/${o.id}">${esc(o.name)}</a><span class="s">${esc(o.company)}</span></td><td>${esc(o.plan_name || '-')} ${subStatusPill(o.subscription_status)}</td>
          <td class="right num">${esc(usd(o.monthly))}</td><td class="right num">${o.outstanding ? `<b>${esc(usd(o.outstanding))}</b>` : '<span class="faint">$0</span>'}</td></tr>`).join('')}</tbody></table></div></div>
    </div>`;
  revenueChart(el, '#ph-chart', '#ph-toggle', d.revenue);
  N.list = d.notifications; renderNotePanels(); renderBell();
  $('#ph-owner').onclick = () => ownerModal(null, () => router());
  $('#ph-ann').onclick = () => announcementModal(() => router());
}

/** All owners. Select one to see the hotels they own. */
async function viewOwners(el) {
  let q = ''; let filter = 'all';
  const owners = await api('GET', '/api/owners');
  const unowned = S.props.filter((p) => !p.owner_id);
  el.innerHTML = `
    ${pageHead({ title: 'Owners', sub: 'Every owner on the platform. Select an owner to see the hotels they own. Each owner creates and runs their own managers and employees.',
    actions: `<button class="btn btn-primary" id="add-owner">${icon('plus')}<span>Create owner</span></button>` })}
    ${unowned.length ? `<div class="banner warn">${icon('building')}<span><b>${unowned.length} hotel${unowned.length > 1 ? 's have' : ' has'} no owner:</b> ${esc(unowned.map((p) => p.name).join(', '))}. Open an owner, select "Edit owner" and tick the hotel.</span></div>` : ''}
    <div class="filters"><div class="chips" role="group" aria-label="Filter owners">${[['all', 'All'], ['active', 'Active'], ['disabled', 'Disabled']].map(([k, l]) => `<button class="chip" data-of="${k}" aria-pressed="${k === filter}">${l}<span class="count">${owners.filter((o) => k === 'all' || (k === 'active' ? o.active : !o.active)).length}</span></button>`).join('')}</div>
      <div class="field grow"><label for="ow-q">Search</label><input class="input input-sm" id="ow-q" placeholder="Owner, company, username or hotel"></div></div>
    <div class="owner-grid" id="ow-grid"></div>`;
  const draw = () => {
    const list = owners.filter((o) => (filter === 'all' || (filter === 'active' ? o.active : !o.active))
      && (!q || `${o.name} ${o.company} ${o.username} ${o.email} ${o.properties.map((p) => p.name).join(' ')}`.toLowerCase().includes(q)));
    $('#ow-grid').innerHTML = list.map((o) => ownerCard(o, o.properties.map((p) => p.name))).join('')
      || `<div class="card">${emptyState(owners.length ? 'No owner matches' : 'No owners yet', 'briefcase', owners.length ? '' : 'Create the first owner and give them their hotels.')}</div>`;
  };
  $('#add-owner').onclick = () => ownerModal(null, () => router());
  $$('[data-of]', el).forEach((c) => c.addEventListener('click', () => { filter = c.dataset.of; $$('[data-of]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === c))); draw(); }));
  $('#ow-q').addEventListener('input', (e) => { q = e.target.value.toLowerCase(); draw(); });
  draw();
}

/** One owner: their details and the hotels they own. The super admin can manage the hotels, not the people inside them. */
async function viewOwnerDetail(el, id) {
  const d = await api('GET', `/api/owners/${id}`);
  const o = d.owner; const hotels = d.hotels;
  setCrumbs([['Owners', '#/owners'], [o.name]]);
  const row = (ic, k, v) => `<div class="dl-row"><span class="dl-ic">${icon(ic)}</span><div><dt>${k}</dt><dd>${v}</dd></div></div>`;
  const sub = d.subscription;
  el.innerHTML = `
    <a class="back-row" href="#/owners">${icon('back')}All owners</a>
    ${pageHead({ title: esc(o.name), sub: `${esc(o.company)} · ${hotels.length} hotel${hotels.length === 1 ? '' : 's'}`,
    actions: `<button class="btn" id="od-edit">${icon('edit')}<span>Edit owner</span></button><button class="btn btn-primary" id="od-add">${icon('plus')}<span>Add hotel</span></button>` })}
    <div class="tiles">
      ${tile('Hotels', hotels.length, `${hotels.filter((h) => h.active).length} active`, null, 'building')}
      ${tile('Subscription', sub.status ? usd(sub.billed ? sub.monthly : 0) : '—', sub.status ? `${esc(sub.plan_name)} · ${esc(SUB_LABEL[sub.status])} · ${sub.hotels} × ${usd(sub.price_per_hotel)}` : 'No subscription', sub.status === 'past_due' ? 'critical' : null, 'card')}
      ${tile('Last sign-in', timeAgo(o.last_login), o.totp_enabled ? '2-step verification on' : '2-step verification off', o.totp_enabled ? 'good' : null, 'lock')}
      ${tile('Owner since', fYmd(o.created_at.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' }), o.active ? 'Account active' : 'Account disabled', o.active ? null : 'critical', 'briefcase')}
    </div>
    <div class="grid-2 owner-detail">
      <div class="card profile-card"><div class="pc-head">${avatar(o.name, 'xl')}<div class="grow"><h3>${esc(o.name)}</h3><span class="role-chip owner">Owner</span> ${ownerStatus(o)}</div></div>
        <dl class="dl">
          ${row('briefcase', 'Company', esc(o.company))}
          ${row('key', 'Username (for signing in)', `<code class="mono-sm">${esc(o.username)}</code>`)}
          ${row('mail', 'Email', o.email ? `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : '<span class="faint">Not provided</span>')}
          ${row('phone', 'Phone', o.phone ? `<a href="tel:${esc(o.phone.replace(/[^\d+]/g, ''))}">${esc(o.phone)}</a>` : '<span class="faint">Not provided</span>')}
          ${row('pin', 'Business address', o.address ? esc(o.address) : '<span class="faint">Not provided</span>')}
          ${o.notes ? row('note', 'Notes', esc(o.notes)) : ''}
        </dl>
        <div class="card-pad row wrap"><button class="btn btn-sm" id="od-reset">${icon('key')}Reset password</button>
          ${o.totp_enabled ? `<button class="btn btn-sm btn-ghost" id="od-2fa">${icon('shield')}Reset 2-step</button>` : ''}
          <button class="btn btn-sm btn-ghost ${o.active ? 'danger-text' : ''}" id="od-active">${o.active ? 'Disable owner' : 'Enable owner'}</button></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Recent activity</h3><div class="sub">${esc(firstName(o.name))}'s own sign-ins and changes</div></div></div>
        ${d.activity.length ? `<ul class="feed">${d.activity.map((a) => activityItem({ ...a, user_name: o.name })).join('')}</ul>` : emptyState('No activity yet', 'history', 'Activity appears after their first sign-in.')}</div>
    </div>
    <div class="section-title"><h3>Hotels owned by ${esc(firstName(o.name))}</h3><span class="hint">Managers and employees are run by the owner and are not shown here.</span></div>
    <div class="prop-grid">${hotels.map((h) => `<div class="card prop-card ${h.active ? '' : 'is-off'}">
      <div class="head"><span class="prop-icon">${icon('building')}</span><div class="grow"><h3>${esc(h.name)}</h3><div class="hint">${esc(h.type)} · ${esc(h.city || '-')}</div></div>${h.active ? pill('on_duty', 'Active') : '<span class="pill inactive">Deactivated</span>'}</div>
      <div class="hint row">${icon('pin')}<span>${esc(h.address || '-')}${h.phone ? ` · ${esc(h.phone)}` : ''}</span></div>
      <div class="hint row">${icon('clock')}<span>Local time ${esc(fTime(new Date(), h.timezone))} ${esc(tzShort(h.timezone))}</span></div>
      <div class="hint row">${icon('calendar')}<span>Registered ${esc(fYmd(String(h.created_at).slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' }))}</span></div>
      <div class="row wrap"><button class="btn btn-sm" data-edit="${h.id}">${icon('edit')}Edit</button>
        <button class="btn btn-sm btn-ghost ${h.active ? 'danger-text' : ''}" data-active="${h.id}">${h.active ? 'Deactivate' : 'Activate'}</button></div>
    </div>`).join('') || `<div class="card">${emptyState('No hotels yet', 'building', `Add a hotel for ${o.company}, or ${firstName(o.name)} can register one after signing in.`)}</div>`}</div>
    <div class="section-title"><h3>Subscription &amp; invoices</h3>${sub.status ? '<button class="btn btn-sm" id="od-sub">' + icon('edit') + 'Change subscription</button>' : ''}</div>
    <div class="card"><div class="card-pad row wrap">${sub.status ? `${subStatusPill(sub.status)}<span><b>${esc(sub.plan_name)} plan</b> · ${esc(usd(sub.price_per_hotel))} per hotel × ${sub.hotels} active hotel${sub.hotels === 1 ? '' : 's'} = <b>${esc(usd(sub.monthly))}</b> a month</span>
      <span class="grow faint">${sub.renews_on ? `${sub.status === 'trial' ? 'Trial ends' : 'Renews'} ${esc(fYmd(sub.renews_on, { month: 'short', day: 'numeric', year: 'numeric' }))}` : ''}${sub.notes ? ` · ${esc(sub.notes)}` : ''}</span>` : '<span class="faint">No subscription</span>'}</div>
      <div class="table-wrap">${d.invoices.length ? invoiceTable(d.invoices, { owner: false }) : emptyState('No invoices yet', 'card', sub.status === 'trial' ? 'Invoices start when the trial becomes an active subscription.' : 'Create invoices under Subscriptions & Billing.')}</div></div>`;
  const reload = () => router();
  $('#od-edit').onclick = () => ownerModal(o, reload);
  $('#od-add').onclick = () => propertyModal(null, reload, o.id);
  $('#od-reset').onclick = () => resetModal(o, reload);
  $('#od-sub')?.addEventListener('click', async () => {
    const b = await api('GET', '/api/billing');
    ownerSubModal(b.subscriptions.find((x) => x.owner_id === o.id), b.plans, reload);
  });
  bindInvoiceActions(el, d.invoices.map((i) => ({ ...i, owner_name: o.name, company: o.company })), new Date().toISOString().slice(0, 10), reload);
  $('#od-2fa')?.addEventListener('click', () => confirmModal(`Reset 2-step verification for ${o.name}?`,
    `Use this if ${firstName(o.name)} lost or replaced their phone. They are signed out and can sign in with just their password. Make sure you are really talking to ${firstName(o.name)} first.`,
    'Reset 2-step', async () => { await api('POST', `/api/users/${o.id}/reset-2fa`); toast(`2-step verification reset for ${o.name}`); reload(); }));
  $('#od-active').onclick = () => {
    const body = { name: o.name, company: o.company, email: o.email, phone: o.phone, address: o.address, notes: o.notes, active: !o.active };
    if (o.active) confirmModal(`Disable ${o.name}?`, `${o.name} and everyone at their ${hotels.length} hotel${hotels.length === 1 ? '' : 's'} are signed out straight away and cannot sign in until you enable the owner again. All data is kept.`,
      'Disable owner', async () => { await api('PUT', `/api/owners/${o.id}`, body); toast(`${o.name} disabled`); reload(); });
    else api('PUT', `/api/owners/${o.id}`, body).then(() => { toast(`${o.name} enabled`); reload(); }).catch((e) => toast(e.message, 'error'));
  };
  $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => propertyModal(hotels.find((h) => h.id === Number(b.dataset.edit)), reload)));
  $$('[data-active]', el).forEach((b) => b.addEventListener('click', () => {
    const h = hotels.find((x) => x.id === Number(b.dataset.active));
    if (h.active) confirmModal(`Deactivate ${h.name}?`, 'Everyone working there is signed out and cannot sign in until it is activated again. All history is kept.', 'Deactivate',
      async () => { await api('POST', `/api/properties/${h.id}/active`, { active: false }); toast(`${h.name} deactivated`); reload(); });
    else api('POST', `/api/properties/${h.id}/active`, { active: true }).then(() => { toast(`${h.name} activated`); reload(); }).catch((e) => toast(e.message, 'error'));
  }));
}

/** Platform analytics: owners, hotels, subscriptions and sign-ins. No data from inside the hotels. */
async function viewPlatformAnalytics(el) {
  let days = 30;
  const draw = async () => {
    const d = await api('GET', `/api/analytics?days=${days}`);
    const u = d.usage; const O = d.owners;
    const hotels = O.reduce((a, o) => a + o.hotels, 0);
    const bars = (list, fmt, href) => { const max = Math.max(...list.map((x) => x.v), 1); return list.map((x) => `<${href ? `a href="${href(x)}"` : 'div'} class="hbar"><span class="hbar-label">${esc(x.label)}</span><span class="meter wide"><span class="meter-fill" data-w="${(x.v / max) * 100}"></span></span><span class="hbar-val num">${esc(fmt(x.v))}</span></${href ? 'a' : 'div'}>`).join(''); };
    el.innerHTML = `
      ${pageHead({ title: 'Reports & Analytics', sub: 'Platform reports: owners, hotel registrations, subscriptions and sign-ins. Attendance and staff reports belong to each owner.' })}
      <div class="chips mb" role="group" aria-label="Period">${[7, 30, 90].map((n) => `<button class="chip" data-days="${n}" aria-pressed="${n === days}">Last ${n} days</button>`).join('')}</div>
      <div class="tiles">
        ${tile('Owners', O.length, `${O.filter((o) => o.active).length} active · ${u.ownersCreated} added in ${days} days`, null, 'briefcase')}
        ${tile('Hotels with an owner', hotels, `${u.hotelsRegistered} registered in the last ${days} days`, null, 'building')}
        ${tile('Monthly subscriptions', usd(O.reduce((a, o) => a + o.monthly, 0)), `Collected in 6 months: ${usd(d.revenue.reduce((a, r) => a + r.collected, 0))}`, null, 'card')}
        ${tile('Owner sign-ins', u.ownerSignIns.toLocaleString(), `${u.failedSignIns} failed sign-in attempts`, u.failedSignIns > 20 ? 'warning' : null, 'lock')}
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><div class="grow"><h3>Hotel registrations</h3><div class="sub">New hotels per month · last 12 months</div></div>${viewToggle('pa-toggle')}</div><div class="chart-box" id="pa-reg"></div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Hotels per owner</h3><div class="sub">Select an owner to see their hotels</div></div></div>
          <div class="hbars">${bars(O.map((o) => ({ label: o.company, v: o.hotels, id: o.id })), String, (x) => `#/owners/${x.id}`)}</div></div>
      </div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Money collected</h3><div class="sub">Owner payments per month · last 6 months</div></div>${viewToggle('pa-rev-toggle')}</div><div class="chart-box" id="pa-rev"></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Owners</h3><div class="sub">Hotels, managers, subscriptions and account security</div></div>${exportButtons('pa-export')}</div>
        <div class="table-wrap"><table class="table clickable-rows"><thead><tr><th>Owner</th><th class="right">Hotels</th><th class="right">Managers</th><th>Plan</th><th class="right">Monthly</th><th>2-step</th><th>Last sign-in</th></tr></thead><tbody>
        ${O.map((o) => `<tr data-href="#/owners/${o.id}"><td><a class="n2" href="#/owners/${o.id}">${esc(o.name)}</a><span class="s">${esc(o.company)}${o.active ? '' : ' · disabled'}</span></td>
          <td class="right num">${o.hotels}<span class="s">${o.active_hotels} active</span></td><td class="right num">${o.managers}</td><td>${esc(o.plan_name || '-')} ${subStatusPill(o.subscription_status)}</td><td class="right num"><b>${esc(usd(o.monthly))}</b></td>
          <td>${o.totp_enabled ? '<span class="pill brand">On</span>' : '<span class="pill">Off</span>'}</td><td class="muted">${esc(timeAgo(o.last_login))}</td></tr>`).join('')
          || `<tr><td colspan="8">${emptyState('No owners yet', 'briefcase')}</td></tr>`}</tbody></table></div></div>
      <div class="grid-2 even">
        <div class="card"><div class="card-head"><div class="grow"><h3>Hotels by type</h3></div></div><div class="hbars">${bars(d.byType.map((x) => ({ label: x.label, v: x.c })), String)}</div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Subscriptions by status</h3></div></div><div class="hbars">${bars(d.subscriptions.map((x) => ({ label: SUB_LABEL[x.label] || (x.label === 'none' ? 'No plan' : x.label), v: x.c })), String)}</div></div>
      </div>`;
    const monthNow = new Date().toISOString().slice(0, 7);
    chartWithTable(el, '#pa-reg', '#pa-toggle', d.registrations.map((r) => ({ label: fYmd(`${r.month}-15`, { month: 'short' }), full: fYmd(`${r.month}-15`, { month: 'long', year: 'numeric' }), value: r.count, highlight: r.month === monthNow })),
      { format: (v) => String(Math.round(v * 10) / 10), noun: 'hotels registered', legend: '<span><i class="sw-brand"></i>Earlier months</span><span><i class="sw-accent"></i>This month</span>' }, ['Month', 'Hotels registered']);
    revenueChart(el, '#pa-rev', '#pa-rev-toggle', d.revenue);
    $$('[data-days]', el).forEach((c) => c.addEventListener('click', () => { days = Number(c.dataset.days); S.observers.forEach((o) => o.disconnect()); S.observers = []; draw().catch((e) => toast(e.message, 'error')); }));
    $$('tr[data-href]', el).forEach((r) => r.addEventListener('click', (e) => { if (!e.target.closest('a')) location.hash = r.dataset.href; }));
    bindExport('pa-export', () => ({ name: `owners_${days}d`, title: 'Owners', headers: ['Owner', 'Company', 'Active', 'Hotels', 'Active hotels', 'Managers', 'Plan', 'Status', 'Monthly', '2-step', 'Last sign-in'],
      rows: O.map((o) => [o.name, o.company, o.active ? 'Yes' : 'No', o.hotels, o.active_hotels, o.managers, o.plan_name || '', o.subscription_status || '', o.monthly, o.totp_enabled ? 'On' : 'Off', o.last_login || '']) }));
    setMeters(el);
  };
  await draw();
}

async function ownerModal(o, done) {
  let props;
  try { props = await api('GET', '/api/properties'); S.props = props; } catch (e) { toast(e.message, 'error'); return; }
  const pw = genPassword();
  openModal({
    title: o ? `Edit ${o.name}` : 'Create owner account', wide: true,
    sub: o ? '' : 'The owner signs in and sees only the hotels you give them. They can then register more hotels and create their own managers.',
    body: `<div class="form-grid">
      <div class="field"><label for="of-name">Owner's full name *</label><input class="input" id="of-name" name="name" value="${esc(o?.name)}" maxlength="80" required></div>
      <div class="field"><label for="of-company">Company / business name *</label><input class="input" id="of-company" name="company" value="${esc(o?.company)}" maxlength="120" required placeholder="e.g. Horizon Hospitality Group"></div>
      <div class="field"><label for="of-email">Email</label><input class="input" id="of-email" name="email" type="email" value="${esc(o?.email)}" maxlength="120"></div>
      <div class="field"><label for="of-phone">Phone</label><input class="input" id="of-phone" name="phone" type="tel" value="${esc(o?.phone)}" maxlength="40" placeholder="(305) 555-0123"></div>
      <div class="field full"><label for="of-addr">Business address</label><input class="input" id="of-addr" name="address" value="${esc(o?.address)}" maxlength="200"></div>
      <div class="field full"><label for="of-notes">Notes (only you see these)</label><textarea class="textarea" id="of-notes" name="notes" maxlength="1000">${esc(o?.notes)}</textarea></div>
      <div class="field full"><span class="label">Hotels this owner owns</span>
        ${props.length ? `<div class="check-list">${props.map((p) => {
    const mine = o && p.owner_id === o.id;
    return `<label class="check"><input type="checkbox" name="pid" value="${p.id}" ${mine ? 'checked' : ''}> ${esc(p.name)} <span class="faint">${esc(p.city || '')}${p.owner_id && !mine ? ` · now owned by ${esc(p.owner_name)}` : ''}</span></label>`;
  }).join('')}</div><span class="hint">Ticking a hotel that already has an owner moves it to this owner.</span>` : '<p class="hint">No properties yet. The owner can register their own hotels after signing in.</p>'}</div>
      <div class="field full"><span class="label">Sign-in username (created automatically)</span><div class="username-preview" id="of-user"></div></div>
      ${o ? `<label class="check full"><input type="checkbox" name="active" ${o.active ? 'checked' : ''}> Account active - disabling signs out the owner and everyone at their hotels, and blocks their sign-in</label>` : `
      <div class="field full"><label for="of-pw">Temporary password</label><div class="input-group"><input class="input num" id="of-pw" name="password" value="${esc(pw)}" required><button type="button" class="btn" id="of-gen">${icon('refresh')}New</button></div>
        <span class="hint">Share it privately. They choose their own password the first time they sign in.</span></div>`}</div>`,
    submit: o ? 'Save changes' : 'Create owner',
    onOpen: (f) => {
      const sync = () => { $('#of-user', f).textContent = o?.username && val(f, 'name') === o.name ? o.username : usernamePreview(val(f, 'name') || 'firstname', 'owner'); };
      f.elements.name.addEventListener('input', sync); sync();
      $('#of-gen', f)?.addEventListener('click', () => { f.elements.password.value = genPassword(); });
    },
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name'), company: val(f, 'company'), email: val(f, 'email'), phone: val(f, 'phone'), address: val(f, 'address'), notes: val(f, 'notes'),
        property_ids: $$('input[name=pid]:checked', f).map((c) => Number(c.value)) };
      let r;
      if (o) { body.active = f.elements.active.checked; r = await api('PUT', `/api/owners/${o.id}`, body); }
      else { body.password = f.elements.password.value; r = await api('POST', '/api/owners', body); }
      close();
      S.props = await api('GET', '/api/properties');
      if (!o) { location.hash = `#/owners/${r.id}`; await router(); credentialsModal(body.name, r.username, body.password); return; }
      await done();
      toast(r.username !== o.username ? `Owner updated. New username: ${r.username}` : 'Owner updated');
    },
  });
}

/* ============================================================ owner: hotels, managers, employees, manager attendance */
const mgrNow = (m) => (m.status === 'on_break' ? pill('on_break', 'On break')
  : m.status === 'on_duty' ? `${pill('on_duty', 'Working')} <span class="faint">since ${esc(fTime(m.in_at, m.timezone))}</span>`
    : m.shift_done ? '<span class="pill brand">Done for today</span>' : '<span class="pill inactive">Off duty</span>');

/** One of the owner's hotels: who manages it, how it is doing today, departments and a simple list of employees. */
async function viewOwnerHotel(el, pid) {
  const d = await api('GET', `/api/owner/hotels/${pid}`);
  const h = d.hotel; const k = d.kpis; const tz = h.timezone;
  setCrumbs([['My Hotels', '#/properties'], [h.name]]);
  el.innerHTML = `
    <a class="back-row" href="#/properties">${icon('back')}My Hotels</a>
    ${pageHead({ eyebrow: `${esc(fDateLong(new Date(), tz))} · ${esc(fTime(new Date(), tz))} ${esc(tzShort(tz))}`, title: esc(h.name),
    sub: `${esc(h.type)} · ${esc(h.city || '-')}${h.address ? ` · ${esc(h.address)}` : ''}${h.active ? '' : ' · <b>deactivated</b>'}`,
    actions: `<button class="btn" id="oh-edit">${icon('edit')}<span>Edit hotel</span></button><button class="btn btn-primary" id="oh-mgr">${icon('plus')}<span>Add manager</span></button>` })}
    ${h.latitude == null && S.settings.require_location !== false ? `<div class="banner warn">${icon('pin')}<span class="grow"><b>The location of this hotel is not set.</b> Nobody can punch in or out here until you set it under Edit hotel.</span></div>` : ''}
    ${d.managers.length ? '' : `<div class="banner warn">${icon('alert')}<span class="grow"><b>This hotel has no manager yet.</b> Create one so attendance can be recorded here.</span></div>`}
    <div class="tiles">
      ${tile('Working right now', k.working, `${k.onBreak} on break · ${k.employees} employees`, 'good')}
      ${tile('Attendance today', k.attendance == null ? '—' : `${k.attendance}%`, k.scheduled ? `${k.present} of ${k.scheduled} scheduled are in` : 'No shifts have started yet', null, 'check')}
      ${tile('Late today', k.lateToday, k.notIn ? `${k.notIn} not punched in yet` : 'Everyone scheduled is in', k.lateToday ? 'critical' : null, k.lateToday ? null : 'clock')}
      ${tile('Hours this week', fHours(k.hoursWeek), `${k.onLeave} on leave today`, null, 'timer')}
    </div>
    <div class="section-title"><h3>Who manages ${esc(h.name)}</h3><a class="link" href="#/managers">All managers ${icon('chevron')}</a></div>
    <div class="owner-grid">${d.managers.map((m) => `<a class="card owner-card" href="#/managers/${m.staff_id}">
      <div class="oc-head">${avatar(m.name)}<div class="grow"><div class="oc-name">${esc(m.name)}</div><div class="oc-company">${esc(m.position || 'Hotel Manager')} · ${esc(fShiftShort(m.shift_start, m.shift_end))}</div></div>${m.account_active ? '' : '<span class="pill inactive">Disabled</span>'}</div>
      <div class="row wrap">${mgrNow(m)}</div>
      <div class="oc-stats"><div><span class="k">Today</span><span class="v num">${fHours(m.hoursToday)}</span></div><div><span class="k">This week</span><span class="v num">${fHours(m.hoursWeek)}</span></div>
        <div><span class="k">On time</span><span class="v num">${m.onTimeRate == null ? '—' : `${m.onTimeRate}%`}</span></div></div>
      <div class="oc-foot"><span class="grow faint">${m.phone ? esc(m.phone) : esc(m.username || '')}</span><span class="faint">Signed in ${esc(timeAgo(m.last_login))}</span>${icon('chevron')}</div></a>`).join('')
      || `<div class="card">${emptyState('No manager yet', 'shield', 'Select "Add manager" to create the account.')}</div>`}</div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Hours worked</h3><div class="sub">Everyone at this hotel · last 7 days</div></div>${viewToggle('oh-toggle')}</div><div class="chart-box" id="oh-chart"></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>${icon('bell', 'h-ic')}Alerts</h3><div class="sub">About the manager on duty</div></div></div>
        ${d.alerts.length ? `<ul class="note-list">${d.alerts.map(noteItem).join('')}</ul>` : emptyState('All clear', 'check', 'No late or missing punch-ins for the manager.')}</div>
    </div>
    <div class="grid-2 even">
      <div class="card"><div class="card-head"><div class="grow"><h3>Departments</h3><div class="sub">People in each department, and how many are working now</div></div></div>
        <div class="table-wrap"><table class="table compact"><thead><tr><th>Department</th><th class="right">People</th><th class="right">Working now</th></tr></thead><tbody>
        ${d.departments.map((x) => `<tr><td>${esc(x.name)}</td><td class="right num">${x.people}</td><td class="right num">${x.working || '<span class="faint">0</span>'}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Employees</h3><div class="sub">${d.employees.length} people · details are kept by the manager</div></div><a class="btn btn-ghost btn-sm" href="#/staff">All employees</a></div>
        <div class="table-wrap"><table class="table compact"><thead><tr><th>Name</th><th>Role</th><th>Status</th></tr></thead><tbody>
        ${d.employees.map((e) => `<tr><td><div class="cell-person">${avatar(e.name, 'sm')}<span class="n">${esc(e.name)}</span></div></td><td><span class="n2">${esc(e.position || '-')}</span><span class="s">${esc(e.department || '')}</span></td><td>${pill(e.status)}</td></tr>`).join('')
          || `<tr><td colspan="3">${emptyState('No employees yet', 'users')}</td></tr>`}</tbody></table></div></div>
    </div>`;
  chartWithTable(el, '#oh-chart', '#oh-toggle', weekChartData(d.chart), { format: fHours, noun: 'hours worked', legend: weekLegend }, ['Day', 'Hours worked']);
  $('#oh-edit').onclick = () => propertyModal(propById(pid) || { ...h, owner_id: S.me.id }, () => router());
  $('#oh-mgr').onclick = () => userModal(null, () => router(), pid);
  every(60000, () => refreshPage(S.page, true));
}

/** The owner's managers: who runs which hotel, whether they are working now, and how many hours they put in. */
async function viewOwnerManagers(el) {
  let prop = '';
  const draw = async () => {
    const [list, users] = await Promise.all([api('GET', `/api/owner/managers${qs({ property_id: prop })}`), api('GET', '/api/users')]);
    const acc = new Map(users.map((u) => [u.id, u]));
    const initial = users.filter((u) => u.default_password && u.active).length;
    const working = list.filter((m) => m.status !== 'off').length;
    el.innerHTML = `
      ${pageHead({ title: 'Managers', sub: 'The managers of your hotels. Select a manager to see their punch-ins, punch-outs, hours and full history.',
    actions: `<button class="btn btn-primary" id="add-user">${icon('plus')}<span>Create manager</span></button>` })}
      ${initial ? `<div class="banner warn">${icon('lock')}<span><b>${initial} manager${initial > 1 ? 's are' : ' is'} still using the initial password.</b> Use "Reset password" to give each person their own temporary password.</span></div>` : ''}
      <div class="tiles">
        ${tile('Managers', list.length, `${list.filter((m) => m.account_active).length} with active sign-in`, null, 'shield')}
        ${tile('Working right now', working, `${list.length - working} off duty`, 'good')}
        ${tile('Hours this week', fHours(list.reduce((a, m) => a + (m.hoursWeek || 0), 0)), 'All managers, last 7 days', null, 'timer')}
        ${tile('Late this month', list.reduce((a, m) => a + (m.lateMonth || 0), 0), 'Late punch-ins in the last 30 days', null, 'clock')}
      </div>
      <div class="filters"><div class="field"><label for="om-prop">Hotel</label><select class="select select-sm" id="om-prop">${propertyOptions(prop, { allLabel: 'All my hotels' })}</select></div></div>
      <div class="card"><div class="table-wrap"><table class="table clickable-rows"><thead><tr><th>Manager &amp; hotel</th><th>Right now</th><th class="right">Today</th><th class="right">This week</th><th class="right">30 days</th><th class="right">On time</th><th>Last sign-in</th><th></th></tr></thead><tbody>
      ${list.map((m) => { const u = acc.get(m.user_id) || {}; return `<tr data-href="#/managers/${m.staff_id}"><td><div class="cell-person">${avatar(m.name)}<div><a class="n" href="#/managers/${m.staff_id}">${esc(m.name)}</a><div class="s">${esc(m.property_name)} · ${esc(fShiftShort(m.shift_start, m.shift_end))} ${esc(tzShort(m.timezone))}</div></div></div></td>
        <td>${mgrNow(m)}</td><td class="right num">${fHours(m.hoursToday)}</td><td class="right num"><b>${fHours(m.hoursWeek)}</b><span class="s">${m.daysWeek} day${m.daysWeek === 1 ? '' : 's'}</span></td>
        <td class="right num">${fHours(m.hoursMonth)}<span class="s">${m.shiftsMonth} shifts</span></td>
        <td class="right">${m.onTimeRate == null ? '<span class="faint">-</span>' : m.onTimeRate < 85 ? pill('late', `${m.onTimeRate}%`) : `<span class="num">${m.onTimeRate}%</span>`}</td>
        <td><span class="n2 muted">${esc(timeAgo(m.last_login))}</span><span class="s">${!m.account_active ? '<span class="pill inactive">Disabled</span>' : u.default_password ? pill('on_break', 'Initial password') : ''}${m.totp_enabled ? ` <span class="pill brand">${icon('shield', 'pill-ic')}2-step</span>` : ''}</span></td>
        <td class="right"><div class="row row-end user-actions"><button class="btn btn-sm btn-ghost" data-shift="${m.staff_id}" title="Set shift" aria-label="Set the shift of ${esc(m.name)}">${icon('calendar')}</button><button class="btn btn-sm btn-ghost" data-tell="${m.staff_id}" title="Notify about their shift" aria-label="Notify ${esc(m.name)} about their shift">${icon('bell')}</button><button class="btn btn-sm btn-ghost" data-edit="${m.user_id}" title="Edit account" aria-label="Edit ${esc(m.name)}">${icon('edit')}</button><button class="btn btn-sm btn-ghost" data-reset="${m.user_id}" title="Reset password" aria-label="Reset password for ${esc(m.name)}">${icon('key')}</button>
          ${m.totp_enabled ? `<button class="btn btn-sm btn-ghost" data-reset2fa="${m.user_id}" title="Reset 2-step (lost or replaced phone)" aria-label="Reset 2-step for ${esc(m.name)}">${icon('shield')}</button>` : ''}</div></td></tr>`; }).join('')
        || `<tr><td colspan="8">${emptyState('No managers yet', 'shield', 'Create a manager account for each of your hotels.')}</td></tr>`}
      </tbody></table></div></div>`;
    $('#add-user').onclick = () => userModal(null, draw, prop);
    $('#om-prop').onchange = (e) => { prop = e.target.value; draw().catch((x) => toast(x.message, 'error')); };
    $$('tr[data-href]', el).forEach((r) => r.addEventListener('click', (e) => { if (!e.target.closest('a,button')) location.hash = r.dataset.href; }));
    const mgr = (b, k) => { const m = list.find((x) => x.staff_id === Number(b.dataset[k])); return { ...m, id: m.staff_id }; };
    $$('[data-shift]', el).forEach((b) => b.addEventListener('click', () => scheduleModal(mgr(b, 'shift'), draw, 'owner')));
    $$('[data-tell]', el).forEach((b) => b.addEventListener('click', () => notifyShiftModal({ manager: mgr(b, 'tell') })));
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => userModal(acc.get(Number(b.dataset.edit)), draw)));
    $$('[data-reset]', el).forEach((b) => b.addEventListener('click', () => resetModal(acc.get(Number(b.dataset.reset)), draw)));
    $$('[data-reset2fa]', el).forEach((b) => b.addEventListener('click', () => {
      const u = acc.get(Number(b.dataset.reset2fa));
      confirmModal(`Reset 2-step verification for ${u.name}?`, `Use this if ${firstName(u.name)} lost or replaced their phone. They are signed out and can sign in with just their password, then set it up again. Make sure you are really talking to ${firstName(u.name)} first.`,
        'Reset 2-step', async () => { await api('POST', `/api/users/${u.id}/reset-2fa`); toast(`2-step verification reset for ${u.name}`); await draw(); });
    }));
  };
  await draw();
}

/** All employees at the owner's hotels: names and roles only. Their details are kept by each hotel's manager. */
async function viewOwnerEmployees(el) {
  let prop = ''; let q = ''; let filter = 'all'; let emp = '';
  let all = [];
  el.innerHTML = `
    ${pageHead({ title: 'All Employees', sub: 'Who works at your hotels. Contact details, pay and attendance are kept by each hotel\'s manager. You can let someone also work at another of your hotels.',
    actions: exportButtons('oe-exp') })}
    <div class="tiles" id="oe-tiles"></div>
    <div class="filters">
      <div class="field"><label for="oe-prop">Hotel</label><select class="select select-sm" id="oe-prop">${propertyOptions('', { allLabel: 'All my hotels' })}</select></div>
      <div class="field"><label for="oe-emp">Employment</label><select class="select select-sm" id="oe-emp"><option value="">Any</option>${(S.meta.employmentStatuses || []).map((x) => `<option>${esc(x)}</option>`).join('')}</select></div>
      <div class="chips" role="group" aria-label="Status">${[['all', 'Everyone'], ['working', 'Working now'], ['off', 'Off duty'], ['shared', 'Shared']].map(([k, l]) => `<button class="chip" data-of="${k}" aria-pressed="${k === filter}">${l}</button>`).join('')}</div>
      <div class="field grow"><label for="oe-q">Search</label><input class="input input-sm" id="oe-q" placeholder="Name, job title or department"></div></div>
    <div class="card"><div class="card-head"><h3 id="oe-count">Employees</h3></div><div class="table-wrap" id="oe-table"></div></div>`;
  const alsoAt = (x) => x.assignments.map((a) => `${a.property_name}${a.department ? ` (${a.department})` : ''}`).join('; ');
  const visible = () => all.filter((x) => (!prop || x.property_id === Number(prop) || x.assignments.some((a) => a.property_id === Number(prop)))
    && (!emp || (x.employment_status || 'Active') === emp)
    && (filter === 'all' || (filter === 'working' ? x.status !== 'off' : filter === 'off' ? x.status === 'off' : x.assignments.length))
    && (!q || `${x.name} ${x.position} ${x.department}`.toLowerCase().includes(q)));
  const draw = () => {
    const list = visible();
    $('#oe-count').textContent = `${list.length} employee${list.length === 1 ? '' : 's'}`;
    $('#oe-table').innerHTML = list.length ? `<table class="table"><thead><tr><th>Name</th><th>Job title</th><th>Department</th><th>Hotel</th><th>Employment</th><th>Status</th><th class="right"><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${list.map((x) => `<tr><td><div class="cell-person">${avatar(x.name, 'sm')}<div><span class="n">${esc(x.name)}</span><span class="s">${esc(empId(x.id))}</span></div></div></td>
        <td>${esc(x.position || '-')}</td><td>${esc(x.department || '-')}</td>
        <td>${esc(x.property_name)}${x.assignments.map((a) => `<div class="hint row">${icon('building')}<span>Also at ${esc(a.property_name)}${a.department ? ` · ${esc(a.department)}` : ''}</span>
          <button class="btn btn-ghost btn-xs" data-unassign="${a.id}" data-who="${esc(x.name)}" data-where="${esc(a.property_name)}" aria-label="Stop ${esc(x.name)} working at ${esc(a.property_name)}">${icon('x')}</button></div>`).join('')}</td>
        <td>${empStatusPill(x.employment_status)}</td>
        <td>${pill(x.status)}${x.busy_elsewhere ? ` <span class="hint">at ${esc(x.busy_elsewhere)}</span>` : ''}</td>
        <td class="right">${S.props.length > 1 ? `<button class="btn btn-sm" data-share="${x.id}">${icon('plus')}Share</button>` : ''}</td></tr>`).join('')}</tbody></table>`
      : emptyState('Nobody matches', 'users');
    $$('[data-share]', el).forEach((b) => b.addEventListener('click', () => shareModal(all.find((x) => x.id === Number(b.dataset.share)))));
    $$('[data-unassign]', el).forEach((b) => b.addEventListener('click', () => confirmModal(`Stop sharing ${b.dataset.who}?`,
      `${b.dataset.who} will no longer work at ${b.dataset.where}. Their past shifts there are kept.`, 'Stop sharing', async () => {
        await api('DELETE', `/api/owner/assignments/${b.dataset.unassign}`); toast('Done'); await load();
      })));
  };
  const load = async () => {
    all = await api('GET', '/api/staff');
    const shared = all.filter((x) => x.assignments.length).length;
    $('#oe-tiles').innerHTML = `${tile('Employees', all.length, `${new Set(all.map((x) => x.property_id)).size} hotels`, null, 'users')}
      ${tile('Working right now', all.filter((x) => x.status !== 'off').length, `${all.filter((x) => x.status === 'on_break').length} on break`, 'good')}
      ${tile('Shared between hotels', shared, shared ? 'Also work at another of your hotels' : 'Use "Share" to let someone help at another hotel', null, 'building')}
      ${tile('Departments', new Set(all.map((x) => `${x.property_id}|${x.department}`)).size, 'Across all hotels', null, 'layers')}`;
    draw();
  };
  async function shareModal(x) {
    const others = S.props.filter((p) => p.id !== x.property_id);
    openModal({
      title: `Share ${x.name} with another hotel`, sub: `${esc(x.name)} stays an employee of ${esc(x.property_name)}. They can also punch in there, and that hotel's manager sees their attendance. Only their own manager can edit their details.`,
      body: `<div class="field"><label for="sh-prop">Also works at</label><select class="select" id="sh-prop" name="property_id">${others.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
        <div class="form-grid"><div class="field"><label for="sh-dep">Department there</label><select class="select" id="sh-dep" name="department_id"></select></div>
        <div class="field"><label for="sh-pos">Job title there</label><input class="input" id="sh-pos" name="position" maxlength="60" value="${esc(x.position || '')}"></div></div>`,
      submit: 'Share',
      onOpen: (f) => {
        const loadDeps = async () => {
          const deps = await api('GET', `/api/departments${qs({ property_id: f.elements.property_id.value })}`).catch(() => []);
          f.elements.department_id.innerHTML = `<option value="">No department</option>${deps.map((d) => `<option value="${d.id}" ${d.name === x.department ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}`;
        };
        f.elements.property_id.addEventListener('change', loadDeps); loadDeps();
      },
      onSubmit: async (f, close) => {
        await api('POST', '/api/owner/assignments', { staff_id: x.id, property_id: Number(val(f, 'property_id')), department_id: val(f, 'department_id') ? Number(val(f, 'department_id')) : null, position: val(f, 'position') });
        close(); toast(`${x.name} can now work there too`); await load();
      },
    });
  }
  $('#oe-prop').onchange = (e) => { prop = e.target.value; draw(); };
  $('#oe-emp').onchange = (e) => { emp = e.target.value; draw(); };
  $('#oe-q').addEventListener('input', (e) => { q = e.target.value.toLowerCase(); draw(); });
  $$('[data-of]', el).forEach((c) => c.addEventListener('click', () => { filter = c.dataset.of; $$('[data-of]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === c))); draw(); }));
  bindExport('oe-exp', () => ({ name: 'employees', title: 'All employees', sub: S.me.company || '',
    headers: ['Employee ID', 'Name', 'Job title', 'Department', 'Hotel', 'Also works at', 'Employment', 'Status'],
    rows: visible().map((x) => [empId(x.id), x.name, x.position || '', x.department || '', x.property_name, alsoAt(x), x.employment_status || 'Active', STATUS[x.status] || x.status]) }));
  await load();
}

/** Managers' attendance: which manager worked at which hotel, when they came in and left, and for how long. */
async function viewOwnerManagerLogs(el) {
  const today = ymdIn(new Date(), homeTz());
  const st = { property_id: '', from: addDays(today, -6), to: today };
  let data = null;
  el.innerHTML = `
    ${pageHead({ title: 'Manager attendance', sub: 'When each of your managers punched in and out, and how long they worked. Employee attendance is kept by the managers.',
    actions: exportButtons('ml-exp') })}
    <div class="card mb" id="ml-corr"></div>
    <div class="card"><div class="card-head"><div class="grow"><h3>Right now</h3><div class="sub">Which manager is working at each hotel</div></div></div><div class="card-pad row wrap" id="ml-now"></div></div>
    <div class="filters">
      <div class="field"><label for="ml-prop">Hotel</label><select class="select select-sm" id="ml-prop" data-k="property_id">${propertyOptions('', { allLabel: 'All my hotels' })}</select></div>
      <div class="field"><label for="ml-from">From</label><input class="input input-sm" type="date" id="ml-from" data-k="from" value="${st.from}"></div>
      <div class="field"><label for="ml-to">To</label><input class="input input-sm" type="date" id="ml-to" data-k="to" value="${st.to}"></div></div>
    <div class="tiles" id="ml-tiles"></div>
    <div class="card"><div class="card-head"><h3 id="ml-count">Shifts</h3></div><div class="table-wrap" id="ml-table"></div></div>`;
  const loadCorrections = async () => {
    const list = await api('GET', '/api/owner/corrections');
    const pending = list.filter((c) => c.status === 'pending'); const done = list.filter((c) => c.status !== 'pending').slice(0, 5);
    const item = (c) => `<li><div class="person">${icon('edit')}<span class="grow"><span class="n">${esc(c.staff_name)} · ${esc(c.property_name)} · ${esc(EVENT_SHORT[c.type])}</span>
      <span class="s">Recorded ${esc(fDateTime(c.current_at, c.timezone))} → asks for ${esc(fDateTime(c.requested_at, c.timezone))} · “${esc(c.reason)}”${c.decision_note ? ` · Your note: “${esc(c.decision_note)}”` : ''}</span></span>
      ${c.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-corr="${c.id}" data-d="approved">${icon('check')}Approve</button><button class="btn btn-sm" data-corr="${c.id}" data-d="rejected">Reject</button>` : corrPill(c.status)}</div></li>`;
    $('#ml-corr').innerHTML = `<div class="card-head"><div class="grow"><h3>Correction requests</h3><div class="sub">Managers cannot change their own times. They ask you, and the change is written to the audit log.</div></div>${pending.length ? pill('on_break', `${pending.length} waiting`) : ''}</div>
      ${pending.length || done.length ? `<ul class="people">${pending.map(item).join('')}${done.map(item).join('')}</ul>` : emptyState('No requests', 'check', 'When a manager asks you to fix one of their times, it shows up here.')}`;
    $$('[data-corr]', $('#ml-corr')).forEach((b) => b.addEventListener('click', () => {
      const approve = b.dataset.d === 'approved';
      openModal({
        title: approve ? 'Approve this correction?' : 'Reject this correction?', sub: approve ? 'The time is changed. The original time is kept in the audit log.' : 'The manager sees your reason.',
        body: `<div class="field"><label for="cd-note">${approve ? 'Note (optional)' : 'Reason'}</label><textarea class="textarea" id="cd-note" name="note" maxlength="300" ${approve ? '' : 'required'}></textarea></div>`,
        submit: approve ? 'Approve' : 'Reject', submitClass: approve ? 'btn-primary' : 'btn-danger',
        onSubmit: async (f, close) => { await api('POST', `/api/owner/corrections/${b.dataset.corr}`, { decision: b.dataset.d, note: val(f, 'note') }); close(); toast(approve ? 'Correction approved' : 'Correction rejected'); await loadCorrections(); await load(); },
      });
    }));
  };
  const load = async () => {
    const [d, now] = await Promise.all([api('GET', `/api/owner/manager-attendance${qs(st)}`), api('GET', `/api/owner/managers${qs({ property_id: st.property_id })}`)]);
    data = d; const t = d.totals;
    $('#ml-now').innerHTML = now.map((m) => `<a class="chip-sm" href="#/managers/${m.staff_id}">${avatar(m.name, 'xs')}<b>${esc(m.name)}</b> · ${esc(m.property_name)} · ${m.status === 'off' ? 'off duty' : m.status === 'on_break' ? 'on break' : `working since ${esc(fTime(m.in_at, m.timezone))}`}</a>`).join('') || '<span class="faint">No managers yet</span>';
    $('#ml-tiles').innerHTML = `${tile('Shifts worked', t.shifts, `${t.managers} manager${t.managers === 1 ? '' : 's'} in this period`, null, 'calendar')}
      ${tile('Hours worked', fHours(t.hours), t.shifts ? `${fHours(t.hours / t.shifts)} per shift` : 'No shifts yet', null, 'timer')}
      ${tile('Late punch-ins', t.late, t.shifts ? `${Math.round((t.late / t.shifts) * 100)}% of shifts` : '-', t.late ? 'critical' : null, t.late ? null : 'check')}
      ${tile('Still punched in', t.open, 'Shifts without a punch-out yet', t.open ? 'warning' : null, 'clock')}`;
    $('#ml-count').textContent = `${d.shifts.length} shift${d.shifts.length === 1 ? '' : 's'}`;
    $('#ml-table').innerHTML = d.shifts.length ? `<table class="table"><thead><tr><th>Date</th><th>Manager</th><th>Hotel</th><th>Scheduled</th><th>Punched in</th><th>Punched out</th><th class="right">Breaks</th><th class="right">Worked</th></tr></thead><tbody>
      ${d.shifts.map((x) => `<tr><td class="num">${esc(fYmd(x.date))}</td><td><a class="n2" href="#/managers/${x.staff_id}">${esc(x.name)}</a></td><td>${esc(x.property_name)}</td>
        <td class="muted num">${esc(fShiftShort(...x.scheduled.split('-')))}</td>
        <td class="num">${esc(fTime(x.start, x.timezone))}${x.late ? ` ${pill('late', `${x.late}m late`)}` : ''}</td>
        <td class="num">${x.end ? esc(fTime(x.end, x.timezone)) : x.stale ? pill('late', 'No punch-out') : pill('on_duty', 'Still working')}</td>
        <td class="right num">${x.breaks ? `${x.breaks} · ${esc(fDur(x.breakMs))}` : '<span class="faint">0</span>'}</td><td class="right num"><b>${esc(fDur(x.workedMs))}</b></td></tr>`).join('')}</tbody></table>`
      : emptyState('No manager shifts in this period', 'calendar');
    setMeters(el);
  };
  $$('[data-k]', el).forEach((i) => i.addEventListener('change', () => { st[i.dataset.k] = i.value; load().catch((e) => toast(e.message, 'error')); }));
  bindExport('ml-exp', () => ({ name: `manager_attendance_${st.from}_${st.to}`, title: 'Manager attendance', sub: `${fYmd(st.from)} – ${fYmd(st.to)}`,
    headers: ['Date', 'Manager', 'Hotel', 'Scheduled', 'Punch-in', 'Punch-out', 'Late minutes', 'Breaks', 'Break minutes', 'Worked hours'],
    rows: (data?.shifts || []).map((x) => [x.date, x.name, x.property_name, x.scheduled, fTime(x.start, x.timezone), x.end ? fTime(x.end, x.timezone) : '', x.late || 0, x.breaks, Math.round(x.breakMs / 60000), Math.round((x.workedMs / 3600000) * 100) / 100]) }));
  await Promise.all([load(), loadCorrections()]);
}

/* ============================================================ owner settings / manager's read-only hotel settings */
const ruleFields = (s, num) => `
  ${num('grace_minutes', 'Late grace period', s.grace_minutes, 0, 120, 'Punch-ins later than this after shift start are marked late.')}
  ${num('overtime_hours', 'Overtime alert after', s.overtime_hours, 4, 16, 'Alert when a single shift runs longer than this.', 'hours')}
  ${num('no_show_minutes', '"Not punched in" alert after', s.no_show_minutes, 5, 240, 'Minutes after a scheduled shift starts. Not sent for people on approved leave.')}
  ${num('missing_checkout_minutes', '"No punch-out" alert after', s.missing_checkout_minutes, 5, 480, 'Minutes after a scheduled shift ends.')}`;
const numField = (name, label, value, min, max, hint, suffix = 'min') => `<div class="field"><label for="s-${name.replace(/\W/g, '')}">${esc(label)}</label><div class="input-suffix"><input class="input" id="s-${name.replace(/\W/g, '')}" name="${esc(name)}" type="number" min="${min}" max="${max}" value="${value}" required><span>${suffix}</span></div>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;

/** Owner: the rules and permissions for all of their hotels. */
async function viewOwnerSettings(el) {
  const d = await api('GET', '/api/owner/settings');
  const s = d.rules;
  const permCard = (role, title, sub, ic) => `<div class="card"><div class="card-head"><div class="grow"><h3>${icon(ic, 'h-ic')}${title}</h3><div class="sub">${sub}</div></div></div>
    <div class="card-pad sec-stack">${d.permissions[role].map((p) => `<div class="switch-row"><div class="grow"><b>${esc(p.label)}</b><p class="hint">${esc(p.description)}</p></div>${toggle(`${role}.${p.key}`, p.on, `${title}: ${p.label}`, `perm-${role}-${p.key}`)}</div>`).join('')}</div></div>`;
  el.innerHTML = `
    ${pageHead({ title: 'Settings', sub: `Rules and permissions for all of your hotels (${esc(S.props.map((p) => p.name).join(', ') || 'none yet')}). Managers see these as read-only.` })}
    <form id="os-form" novalidate>
      <div class="settings-grid">
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('check', 'h-ic')}Attendance rules</h3><div class="sub">When people count as late, and when managers are alerted</div></div></div><div class="card-pad form-grid">${ruleFields(s, numField)}</div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('pin', 'h-ic')}When and where people can punch in</h3><div class="sub">For employees and managers</div></div></div><div class="card-pad sec-stack">
          ${numField('early_checkin_minutes', 'Punch-in opens before the shift', s.early_checkin_minutes, 0, 120, 'Punch-in is closed outside the allotted shift, on days off and on approved leave.')}
          <div class="switch-row"><div class="grow"><b>Only at the hotel</b><p class="hint">Punch-in and punch-out need the device's location, within the permitted distance of the hotel. Set each hotel's location and distance under My Hotels &gt; Edit hotel.</p></div>${toggle('require_location', s.require_location, 'Punch in and out only at the hotel')}</div></div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('coffee', 'h-ic')}Break allowances</h3><div class="sub">Alerts fire 5 minutes before a break ends and when it runs over</div></div></div><div class="card-pad form-grid">
          ${S.meta.breakReasons.map((r) => numField(`break_${r}`, r, s.break_limits[r] ?? 15, 5, 120, '')).join('')}</div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('clock', 'h-ic')}Breaks counted as work time</h3><div class="sub">Used for pay and reports at all your hotels. Each hotel's Payroll &gt; Pay rules show the same setting and can differ from the others.</div></div></div>
          <div class="card-pad sec-stack">${S.meta.breakReasons.map((r) => `<div class="switch-row"><div class="grow"><b>${esc(r)}</b>${d.paid_breaks_some.includes(r) ? '<p class="hint">Paid at some of your hotels only. Switch it on to pay it at all of them.</p>' : ''}</div>${toggle(`paid.${r}`, (s.paid_breaks || []).includes(r), `${r} break counts as work time`, `paid-${r.replace(/\W/g, '')}`)}</div>`).join('')}</div></div>
        ${permCard('manager', 'What managers may do', 'Daily operations at their own hotel', 'shield')}
        ${permCard('employee', 'What employees may do', 'In the Employee Portal, for their own record only', 'user')}
      </div>
      <div class="banner info card-gap">${icon('shield')}<span><b>Always true:</b> a manager only sees their own hotel, and an employee only their own record. Employees record their own attendance, so each one needs a sign-in; their manager creates it.</span></div>
      <div class="save-bar"><div class="error-box hidden grow" id="os-err" role="alert"></div><button class="btn btn-primary" type="submit">${icon('check')}Save settings</button></div>
    </form>`;
  $('#os-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const n = (k) => Number(val(f, k)); const err = $('#os-err'); err.classList.add('hidden');
    const permissions = {};
    for (const role of Object.keys(d.permissions)) if (f.elements[`${role}.${d.permissions[role][0]?.key}`]) permissions[role] = Object.fromEntries(d.permissions[role].map((p) => [p.key, f.elements[`${role}.${p.key}`].checked]));
    try {
      const r = await api('PUT', '/api/owner/settings', { grace_minutes: n('grace_minutes'), overtime_hours: n('overtime_hours'), no_show_minutes: n('no_show_minutes'),
        missing_checkout_minutes: n('missing_checkout_minutes'), early_checkin_minutes: n('early_checkin_minutes'), require_location: f.elements.require_location.checked,
        break_limits: Object.fromEntries(S.meta.breakReasons.map((r2) => [r2, n(`break_${r2}`)])),
        paid_breaks: S.meta.breakReasons.filter((r2) => f.elements[`paid.${r2}`]?.checked), permissions });
      S.settings = r.settings; toast('Settings saved for all your hotels'); router();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
}

/** Manager: their hotel's details and the rules their owner set. Read-only. */
async function viewHotelSettings(el) {
  const p = S.props.find((x) => x.id === S.me.property_id) || {};
  const s = S.settings;
  const pay = (await api('GET', '/api/payroll/settings')).rules;
  const row = (ic, k, v) => `<div class="dl-row"><span class="dl-ic">${icon(ic)}</span><div><dt>${k}</dt><dd>${v}</dd></div></div>`;
  const perms = S.meta.permissions?.manager || [];
  const canEdit = !!S.me.permissions?.property_edit;
  el.innerHTML = `
    ${pageHead({ title: 'Hotel settings', sub: `The details of ${esc(p.name || S.me.property_name)} and the rules set by ${esc(S.me.owner_name || 'your owner')}. ${canEdit ? 'Your owner lets you update the hotel\'s phone and address. The rules can only be changed by the owner.' : 'Only the owner can change them.'}` })}
    <div class="settings-grid">
      <div class="card"><div class="card-head"><div class="grow"><h3>${icon('building', 'h-ic')}Your hotel</h3></div>${canEdit ? `<button class="btn btn-sm" id="hs-edit">${icon('edit')}Edit details</button>` : ''}</div><dl class="dl">
        ${row('building', 'Name', `${esc(p.name || S.me.property_name)} <span class="faint">· ${esc(p.type || '')}</span>`)}
        ${row('pin', 'Address', esc([p.address, p.city].filter(Boolean).join(', ') || '-'))}
        ${row('phone', 'Front desk', esc(p.phone || '-'))}
        ${row('clock', 'Time zone', `${esc(p.timezone || S.me.timezone)} · local time ${esc(fTime(new Date(), S.me.timezone))}`)}
        ${row('briefcase', 'Owner', esc(S.me.owner_name || '-'))}
      </dl></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>${icon('check', 'h-ic')}Attendance rules</h3><div class="sub">Set by the owner</div></div></div><dl class="dl">
        ${row('calendar', 'Punch-in opens', `${esc(s.early_checkin_minutes)} min before the shift, until it ends`)}
        ${row('pin', 'Where', s.require_location ? (p.latitude == null ? '<span class="warn-text">The location is not set yet. Ask the owner to set it.</span>' : `Within ${esc(p.geo_radius)} m of the hotel, for punch-in and punch-out`) : 'Anywhere (location check is off)')}
        ${row('clock', 'Late grace period', `${esc(s.grace_minutes)} min after shift start`)}
        ${row('timer', 'Overtime alert', `After ${esc(s.overtime_hours)} hours in one shift`)}
        ${row('alert', '"Not punched in" alert', `${esc(s.no_show_minutes)} min after a shift starts`)}
        ${row('logout', '"No punch-out" alert', `${esc(s.missing_checkout_minutes)} min after a shift ends`)}
      </dl></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>${icon('coffee', 'h-ic')}Break allowances</h3></div></div><dl class="dl">
        ${S.meta.breakReasons.map((r) => row('coffee', esc(r), `${esc(s.break_limits?.[r] ?? 15)} min`)).join('')}
      </dl></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>${icon('shield', 'h-ic')}What you may do</h3><div class="sub">Permissions the owner gave managers</div></div></div>
        <div class="card-pad sec-stack">${perms.map(([key, label, description]) => `<div class="switch-row"><div class="grow"><b>${esc(label)}</b><p class="hint">${esc(description)}</p></div>${S.me.permissions?.[key] ? pill('on_duty', 'Allowed') : '<span class="pill inactive">Off</span>'}</div>`).join('')}</div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>${icon('coffee', 'h-ic')}Breaks counted as work time</h3><div class="sub">From the hotel's pay rules, used for pay and reports</div></div></div><dl class="dl">
        ${S.meta.breakReasons.map((r) => row('coffee', esc(r), pay.paid_breaks.includes(r) ? 'Counted as work' : pay.short_break_paid_minutes ? `Counted up to ${pay.short_break_paid_minutes} min` : 'Not counted')).join('')}
      </dl></div>
    </div>`;
  if (canEdit) $('#hs-edit').onclick = () => openModal({
    title: 'Edit hotel details', sub: 'Name, time zone and everything else stay with the owner.',
    body: `<div class="field"><label for="hd-phone">Front desk phone</label><input class="input" id="hd-phone" name="phone" maxlength="40" value="${esc(p.phone || '')}" placeholder="(305) 555-0100"></div>
      <div class="field"><label for="hd-addr">Street address</label><input class="input" id="hd-addr" name="address" maxlength="160" required value="${esc(p.address || '')}"></div>
      <div class="field"><label for="hd-city">City</label><input class="input" id="hd-city" name="city" maxlength="80" value="${esc(p.city || '')}"></div>`,
    onSubmit: async (f, close) => {
      await api('PUT', `/api/properties/${p.id}/details`, { phone: val(f, 'phone'), address: val(f, 'address'), city: val(f, 'city') });
      S.props = await api('GET', '/api/properties'); close(); toast('Hotel details saved'); router();
    },
  });
}

/* ============================================================ announcements */
// Announcements go one level down: super admin -> owners, owner -> their managers. Managers only read.
function annCard(a, mine) {
  return `<div class="card ann ${a.active ? '' : 'archived'}">
    <span class="ann-ic ${a.priority}">${icon('megaphone')}</span>
    <div class="grow"><div class="row wrap"><h3>${esc(a.title)}</h3>${a.priority === 'high' ? pill('on_break', 'Important') : ''}${a.active ? '' : '<span class="pill inactive">Archived</span>'}</div>
      ${a.body ? `<p>${esc(a.body)}</p>` : ''}
      <div class="hint row">${icon(mine ? (a.audience === 'owners' ? 'briefcase' : 'building') : 'user')}<span>${mine ? `To ${esc(a.audience === 'owners' ? a.to_label : `managers at ${a.to_label}`)}` : `From ${esc(a.author || 'Platform')}${a.author_company && a.audience === 'managers' ? ` · ${esc(a.author_company)}` : a.audience === 'owners' ? ' · ShiftDesk platform' : ''}`} · ${esc(timeAgo(a.created_at))}</span></div></div>
    ${mine ? `<div class="ann-actions"><button class="btn btn-sm" data-toggle="${a.id}" data-active="${a.active ? 1 : 0}">${icon('archive')}${a.active ? 'Archive' : 'Restore'}</button>
      <button class="btn btn-sm btn-ghost" data-del="${a.id}" aria-label="Delete">${icon('trash')}</button></div>` : ''}</div>`;
}
async function viewAnnouncements(el) {
  const draw = async () => {
    const list = await api('GET', '/api/announcements?all=1');
    const inbox = list.filter((a) => a.direction === 'in'); const sent = list.filter((a) => a.direction === 'out');
    const sentHtml = sent.map((a) => annCard(a, true)).join('') || `<div class="card">${emptyState('Nothing sent yet', 'megaphone', isAdmin() ? 'Post a message and owners see it in their panel.' : 'Post a message and your managers see it on their dashboard.')}</div>`;
    const inboxHtml = inbox.map((a) => annCard(a, false)).join('') || `<div class="card">${emptyState('No announcements', 'megaphone', isOwner() ? 'Messages from the ShiftDesk platform appear here.' : 'Messages from your owner appear here.')}</div>`;
    if (isManager()) {
      el.innerHTML = `${pageHead({ title: 'Announcements', sub: `Messages from ${esc(S.me.owner_name || 'your owner')} to the managers of ${esc(S.me.property_name)}. Read-only.` })}<div class="ann-list">${inboxHtml}</div>`;
      return;
    }
    el.innerHTML = `
      ${pageHead({ title: 'Notifications & Announcements', sub: isAdmin() ? 'Send platform news and notices to owners - all of them, or chosen owners. Owners pass them on to their own managers.' : 'Read messages from the ShiftDesk platform, and send notices to the managers of your hotels.',
    actions: `<button class="btn btn-primary" id="add-ann">${icon('megaphone')}<span>${isAdmin() ? 'Send to owners' : 'Send to managers'}</span></button>` })}
      ${isAdmin() ? `<div class="grid-2"><div><div class="section-title"><h3>Sent to owners</h3></div><div class="ann-list">${sentHtml}</div></div>
        ${notesCard('ann', '', 'Live platform alerts', 'Owner accounts, hotels without an owner, billing and security')}</div>`
    : `<div class="grid-2 even"><div><div class="section-title"><h3>From the platform</h3><span class="hint">${inbox.length} message${inbox.length === 1 ? '' : 's'}</span></div><div class="ann-list">${inboxHtml}</div></div>
        <div><div class="section-title"><h3>Sent to your managers</h3><span class="hint">${sent.length} message${sent.length === 1 ? '' : 's'}</span></div><div class="ann-list">${sentHtml}</div></div></div>`}`;
    renderNotePanels();
    $('#add-ann').onclick = () => announcementModal(draw);
    $$('[data-toggle]', el).forEach((b) => b.addEventListener('click', async () => { await api('PUT', `/api/announcements/${b.dataset.toggle}`, { active: b.dataset.active !== '1' }); toast(b.dataset.active === '1' ? 'Announcement archived' : 'Announcement restored'); draw(); }));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => confirmModal('Delete announcement?', `${isAdmin() ? 'Owners' : 'Managers'} will no longer see it. This cannot be undone.`, 'Delete', async () => { await api('DELETE', `/api/announcements/${b.dataset.del}`); toast('Announcement deleted'); draw(); })));
  };
  await draw();
}
async function announcementModal(done) {
  let targets;
  if (isAdmin()) { try { targets = (await api('GET', '/api/owners')).filter((o) => o.active).map((o) => ({ id: o.id, name: o.name, sub: o.company })); } catch (e) { toast(e.message, 'error'); return; } }
  else targets = S.props.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, sub: p.managers ? `Manager: ${p.managers}` : 'No manager yet' }));
  openModal({
    title: isAdmin() ? 'Announcement to owners' : 'Announcement to your managers',
    sub: isAdmin() ? 'Owners see this in their panel and in their notifications until you archive it.' : 'Managers see this on their dashboard and under Announcements until you archive it.',
    body: `<div class="field"><label for="an-title">Title *</label><input class="input" id="an-title" name="title" maxlength="120" required placeholder="${isAdmin() ? 'e.g. Scheduled maintenance on Sunday night' : 'e.g. New uniform policy from Monday'}"></div>
      <div class="field"><label for="an-body">Message</label><textarea class="textarea" id="an-body" name="body" maxlength="1000"></textarea></div>
      <div class="field"><span class="label">Send to</span><div class="seg" role="radiogroup" aria-label="Audience">
        <label class="seg-btn"><input type="radio" name="audience" value="all" checked> ${isAdmin() ? 'All owners' : 'Managers of all my hotels'}</label><label class="seg-btn"><input type="radio" name="audience" value="selected"> ${isAdmin() ? 'Chosen owners' : 'Chosen hotels'}</label></div></div>
      <div class="field hidden" id="an-targets"><span class="label">${isAdmin() ? 'Owners' : 'Hotels'}</span><div class="check-list">${targets.map((t) => `<label class="check"><input type="checkbox" name="tid" value="${t.id}"> ${esc(t.name)} <span class="faint">${esc(t.sub || '')}</span></label>`).join('')}</div></div>
      <div class="field"><label for="an-pri">Priority</label><select class="select" id="an-pri" name="priority"><option value="normal">Normal</option><option value="high">Important (highlighted)</option></select></div>`,
    submit: `${icon('megaphone')}Send announcement`,
    onOpen: (f) => { $$('input[name=audience]', f).forEach((r) => r.addEventListener('change', () => $('#an-targets', f).classList.toggle('hidden', f.elements.audience.value !== 'selected'))); },
    onSubmit: async (f, close) => {
      const ids = $$('input[name=tid]:checked', f).map((c) => Number(c.value));
      await api('POST', '/api/announcements', { title: val(f, 'title'), body: val(f, 'body'), audience: f.elements.audience.value, target_ids: ids, priority: val(f, 'priority') });
      close(); toast('Announcement sent'); await done();
    },
  });
}

/* ============================================================ audit */
// Each level reads the level below: super admin -> owners; owner -> their managers and employees; manager -> their own actions.
const auditCats = () => (isAdmin() ? [['', 'All activity'], ['security', 'Security'], ['hotels', 'Hotels & announcements'], ['accounts', 'Accounts']]
  : isOwner() ? [['', 'All activity'], ['attendance', 'Attendance'], ['security', 'Security'], ['accounts', 'Accounts'], ['properties', 'Departments']]
    : [['', 'All activity'], ['attendance', 'Attendance'], ['security', 'Security']]);
async function viewAudit(el) {
  let cat = ''; let q = ''; let rows = []; let prop = '';
  const showProp = !isManager();
  const visible = () => rows.filter((r) => (!prop || r.property_id === Number(prop)) && (!q || `${r.user_name} ${r.username} ${r.action} ${actionText(r.action)} ${r.details} ${r.ip} ${r.property_name || ''}`.toLowerCase().includes(q)));
  el.innerHTML = `
    ${pageHead({ title: isManager() ? 'My audit log' : 'Audit Logs', sub: isAdmin() ? 'What owners did: sign-ins, hotel changes, announcements and account changes. Newest first, up to 1,000 entries.'
    : isOwner() ? 'What you and the managers at your hotels did: attendance, leave, breaks, corrections, sign-ins and changes. Newest first, up to 1,000 entries.'
      : 'Everything you did in ShiftDesk: sign-ins, punch-ins you recorded, leave and break decisions and changes. Newest first.',
    actions: exportButtons('au-exp') })}
    <div class="filters">${isOwner() && S.props.length > 1 ? `<div class="field"><label for="au-prop">Hotel</label><select class="select select-sm" id="au-prop">${propertyOptions('', { allLabel: 'All my hotels' })}</select></div>` : ''}<div class="chips" role="group" aria-label="Category">${auditCats().map(([k, l]) => `<button class="chip" data-cat="${k}" aria-pressed="${k === cat}">${l}</button>`).join('')}</div>
      <div class="field grow"><label for="au-q">Search</label><input class="input input-sm" id="au-q" placeholder="Person, username, action or detail"></div></div>
    <div class="card"><div class="card-head"><h3 id="au-count">Entries</h3></div><div class="table-wrap" id="au-table"></div></div>`;
  const draw = () => {
    const list = visible();
    $('#au-count').textContent = `${list.length.toLocaleString()} ${list.length === 1 ? 'entry' : 'entries'}`;
    $('#au-table').innerHTML = list.length ? `<table class="table"><thead><tr><th>When</th><th>Who</th><th>Action</th>${showProp ? '<th>Hotel</th>' : ''}<th>Details</th><th>IP address</th></tr></thead><tbody>
      ${list.map((r) => `<tr class="${/failed|blocked/.test(r.action) ? 'row-bad' : ''}"><td class="num muted">${esc(fDateTime(r.at, S.settings.timezone))}</td>
        <td><span class="n2">${esc(r.user_name || 'System')}</span>${r.role ? `<span class="s">${esc(ROLE_LABEL[r.role] || r.role)}</span>` : ''}</td>
        <td><span class="n2">${esc(actionText(r.action))}</span><code class="s">${esc(r.action)}</code></td>${showProp ? `<td>${r.property_name ? esc(r.property_name) : '<span class="faint">-</span>'}</td>` : ''}<td class="notes-cell">${esc(r.details) || '<span class="faint">-</span>'}</td><td class="num muted">${esc(r.ip || '-')}</td></tr>`).join('')}</tbody></table>`
      : emptyState('Nothing matches', 'history');
  };
  const load = async () => { rows = await api('GET', `/api/audit${qs({ category: cat })}`); draw(); };
  $$('[data-cat]', el).forEach((c) => c.addEventListener('click', () => { cat = c.dataset.cat; $$('[data-cat]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === c))); load().catch((e) => toast(e.message, 'error')); }));
  $('#au-q').addEventListener('input', (e) => { q = e.target.value.toLowerCase(); draw(); });
  if ($('#au-prop')) $('#au-prop').onchange = (e) => { prop = e.target.value; draw(); };
  bindExport('au-exp', () => ({ name: `audit_log${cat ? `_${cat}` : ''}`, title: 'Audit log', sub: `${visible().length} entries`,
    headers: ['When (UTC)', 'User', 'Username', 'Role', 'Action', 'Hotel', 'Details', 'IP'],
    rows: visible().map((r) => [r.at, r.user_name || 'System', r.username || '', r.role || '', actionText(r.action), r.property_name || '', r.details, r.ip]) }));
  await load();
}

/* ============================================================ platform settings */
async function viewSettings(el) {
  const s = await api('GET', '/api/settings');
  const num = (name, label, value, min, max, hint, suffix = 'min') => `<div class="field"><label for="s-${name.replace(/\W/g, '')}">${esc(label)}</label><div class="input-suffix"><input class="input" id="s-${name.replace(/\W/g, '')}" name="${esc(name)}" type="number" min="${min}" max="${max}" value="${value}" required><span>${suffix}</span></div>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  el.innerHTML = `
    ${pageHead({ title: 'Platform Settings', sub: 'Branding, the platform time zone and security policies. Hotel rules are set by each owner.' })}
    <form id="set-form" novalidate>
      <div class="settings-grid">
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('sliders', 'h-ic')}Branding</h3><div class="sub">How the platform names itself</div></div></div><div class="card-pad form-grid">
          <div class="field"><label for="s-pn">Platform name</label><input class="input" id="s-pn" name="platform_name" value="${esc(s.platform_name)}" maxlength="40" required><span class="hint">Shown as the issuer in authenticator apps.</span></div>
          <div class="field"><label for="s-co">Company / group name</label><input class="input" id="s-co" name="company_name" value="${esc(s.company_name)}" maxlength="80" required></div>
        </div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('clock', 'h-ic')}Regional defaults</h3><div class="sub">Used for your dashboards and new properties</div></div></div><div class="card-pad form-grid">
          <div class="field full"><label for="s-tz">Platform home time zone</label><select class="select" id="s-tz" name="timezone">${tzOptions(s.timezone)}</select><span class="hint">Your overview, the audit logs and date filters use this zone. Each property keeps its own.</span></div>
        </div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('shield', 'h-ic')}Security policies</h3><div class="sub">Who must use 2-step verification (MFA), and how long sign-ins last</div></div></div><div class="card-pad sec-stack">
          <div class="switch-row"><div class="grow"><b>Require MFA for all owners</b>
            <p class="hint">Owners who haven't turned it on are taken through the setup at their next sign-in.</p></div>
            ${toggle('require_2fa_owners', s.require_2fa_owners, 'Require MFA for all owners')}</div>
          <div class="switch-row"><div class="grow"><b>Require MFA for all managers</b>
            <p class="hint">Managers who haven't turned it on are taken through the setup at their next sign-in, and can't turn it off.</p></div>
            ${toggle('require_2fa_managers', s.require_2fa_managers, 'Require MFA for all managers')}</div>
          <div class="switch-row"><div class="grow"><b>Require MFA for all employees</b>
            <p class="hint">Every employee then needs their own phone with an authenticator app to sign in. Their manager can reset it if a phone is lost.</p></div>
            ${toggle('require_2fa_employees', s.require_2fa_employees, 'Require MFA for all employees')}</div>
          <div class="switch-row"><div class="grow"><b>Require MFA for all super admins</b>
            <p class="hint">${S.me.two_factor ? 'Every super admin account then needs a code from their phone to sign in.' : `Turn on MFA for your own account first, in <a href="#/profile">My Profile</a>.`}</p></div>
            ${S.me.two_factor ? toggle('require_2fa_admins', s.require_2fa_admins, 'Require MFA for all super admins') : `<span class="pill">Needs your MFA</span><input type="hidden" name="require_2fa_admins" value="">`}</div>
          <div class="form-grid">${num('session_hours', 'Sign-in session length', s.session_hours, 1, 24, 'People are signed out after this long and must sign in again.', 'hours')}</div>
          <p class="hint">${icon('alert')} Sign-in locks for 15 minutes after 5 wrong passwords or codes. Owner lost their phone? <b>Owners → open the owner → Reset 2-step</b>.</p>
        </div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('briefcase', 'h-ic')}Hotel rules belong to owners</h3><div class="sub">Late grace, overtime, alerts, break times and permissions</div></div></div><div class="card-pad">
          <p class="hint">Each owner sets these for their own hotels under <b>Settings</b> in the Owner Panel. A new owner starts with the platform defaults: ${esc(s.grace_minutes)} min grace, ${esc(s.overtime_hours)} h overtime alert, ${S.meta.breakReasons.map((r) => `${esc(r)} ${esc(s.break_limits[r] ?? 15)} min`).join(', ')}.</p>
        </div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('userKey', 'h-ic')}Related</h3></div></div><div class="card-pad stack-links">
          <a class="link-row" href="#/roles">${icon('userKey')}<span class="grow"><b>Roles &amp; Permissions</b><span>What each role does, and the defaults owners start with</span></span>${icon('chevron')}</a>
          <a class="link-row" href="#/system">${icon('activity')}<span class="grow"><b>System Health &amp; Backups</b><span>Database, storage, errors and backup copies</span></span>${icon('chevron')}</a>
          <a class="link-row" href="#/profile">${icon('shield')}<span class="grow"><b>My Profile &amp; MFA</b><span>Your own password and 2-step verification</span></span>${icon('chevron')}</a>
        </div></div>
      </div>
      <div class="save-bar"><div class="error-box hidden grow" id="s-err" role="alert"></div><button class="btn btn-primary" type="submit">${icon('check')}Save settings</button></div>
    </form>`;
  $('#set-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const err = $('#s-err'); err.classList.add('hidden');
    try {
      const n = (k) => Number(val(f, k));
      const r = await api('PUT', '/api/settings', { platform_name: val(f, 'platform_name'), company_name: val(f, 'company_name'), timezone: val(f, 'timezone'),
        session_hours: n('session_hours'), require_2fa_owners: f.elements.require_2fa_owners.checked,
        require_2fa_managers: f.elements.require_2fa_managers.checked, require_2fa_employees: f.elements.require_2fa_employees.checked, require_2fa_admins: f.elements.require_2fa_admins.type === 'checkbox' ? f.elements.require_2fa_admins.checked : false });
      S.settings = r.settings || r;
      toast('Platform settings saved'); router();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
}

/* ============================================================ 2-step verification */
const AUTH_APPS = {
  android: 'https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2',
  ios: 'https://apps.apple.com/app/google-authenticator/id388497605',
};
function toggle(name, on, label, id = `tg-${name}`) {
  return `<label class="switch" for="${id}"><input type="checkbox" role="switch" id="${id}" ${name ? `name="${name}"` : ''} ${on ? 'checked' : ''} aria-label="${esc(label)}"><span class="track"><span class="thumb"></span></span></label>`;
}
/** Status line + switch for the signed-in user's own 2-step verification. */
function twoFactorRow() {
  const on = S.me.two_factor;
  const locked = on && ((isManager() && S.settings.require_2fa_managers) || (isEmployee() && S.settings.require_2fa_employees) || (isOwner() && S.settings.require_2fa_owners) || (isAdmin() && S.settings.require_2fa_admins));
  return `<div class="switch-row tfa-row ${on ? 'on' : ''}">
    <span class="tfa-ic">${icon(on ? 'shield' : 'lock')}</span>
    <div class="grow"><b>2-step verification for my account</b>
      <p class="hint">${on ? `On since ${esc(fDateTime(S.me.two_factor_since, homeTz()))}. Signing in needs your password <b>and</b> a code from your phone.` : 'Off. Anyone who learns your password can sign in as you.'}
      ${locked ? `<br>Required for every ${isAdmin() ? 'super admin' : S.me.role} by the platform's security policy.` : ''}</p></div>
    ${pill(on ? 'on_duty' : 'late', on ? 'On' : 'Off')}
    ${locked ? '' : toggle('', on, '2-step verification for my account', 'tg-my2fa')}
  </div>`;
}
function bindTwoFactorRow(root) {
  const sw = $('#tg-my2fa', root); if (!sw) return;
  sw.addEventListener('change', () => {
    const wanted = sw.checked;
    sw.checked = !wanted; // only flips once the change succeeds
    (wanted ? setupTwoFactorModal : disableTwoFactorModal)(() => router());
  });
}

/** The three setup steps: install the app, add the account, confirm a code. */
function setupStepsHtml(d) {
  const key = d.secret.match(/.{1,4}/g).join(' ');
  return `<ol class="tfa-steps">
    <li><span class="step-n">1</span><div><b>Install an authenticator app on your phone</b>
      <p>Google Authenticator is free: <a href="${AUTH_APPS.android}" target="_blank" rel="noopener noreferrer">Android (Google Play)</a> · <a href="${AUTH_APPS.ios}" target="_blank" rel="noopener noreferrer">iPhone (App Store)</a>. Microsoft Authenticator, Authy or 1Password also work.</p></div></li>
    <li><span class="step-n">2</span><div><b>Add ShiftDesk to the app</b>
      <p>In the app tap <b>+</b>, then <b>Scan a QR code</b>, and point your camera at this code.</p>
      <div class="tfa-qr">${qrSvg(d.uri, 184)}</div>
      <details class="tfa-manual"><summary>Can't scan it? Enter a setup key instead</summary>
        <p>Tap <b>+</b> → <b>Enter a setup key</b>, then fill in:</p>
        <dl class="kv"><dt>Account name</dt><dd>ShiftDesk (${esc(d.account)})</dd>
          <dt>Your key</dt><dd><code class="tfa-key">${esc(key)}</code> <button type="button" class="btn btn-sm btn-ghost" data-copy="${esc(d.secret)}">Copy</button></dd>
          <dt>Type of key</dt><dd>Time based</dd></dl>
      </details></div></li>
    <li><span class="step-n">3</span><div><b>Enter the 6-digit code the app shows</b>
      <p>The app now lists <b>ShiftDesk</b> with a code that changes every 30 seconds.</p>
      <input class="input input-lg code-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" aria-label="6-digit code" required></div></li>
  </ol>
  <p class="hint">${icon('lock')} Keep this code private. Never send a screenshot of it. Anyone who scans it could create your sign-in codes.</p>`;
}
function bindSetupForm(form) {
  const input = $('input[name=code]', form);
  input.addEventListener('input', () => { const dg = input.value.replace(/\D/g, '').slice(0, 6); input.value = dg.length > 3 ? `${dg.slice(0, 3)} ${dg.slice(3)}` : dg; });
  $$('[data-copy]', form).forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy it'; }
  }));
}
async function enableTwoFactor(form) {
  const code = $('input[name=code]', form).value.replace(/\D/g, '');
  if (code.length !== 6) throw new Error('Enter the 6-digit code from the app');
  const r = await api('POST', '/api/me/2fa/enable', { code });
  S.me = r.user;
  return r.recovery_codes || [];
}
/** Shown once: the one-time recovery codes for when the phone is lost. */
function recoveryCodesModal(codes, done = () => {}) {
  openModal({
    title: 'Save your recovery codes', wide: false, dismissable: false, cancel: '',
    sub: 'If you lose your phone, each of these codes lets you sign in once instead of the 6-digit code. They are shown only now.',
    body: `<ol class="recovery-codes">${codes.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ol>
      <div class="row wrap"><button type="button" class="btn btn-sm" id="rc-copy">${icon('copy')}Copy all</button><button type="button" class="btn btn-sm" id="rc-dl">${icon('download')}Download .txt</button></div>
      <p class="hint">${icon('lock')} Keep them somewhere safe, like a password manager or a printed page in a locked drawer. Do not keep them on the same phone.</p>
      <label class="check"><input type="checkbox" name="saved" required> I have saved these codes</label>`,
    submit: 'Done',
    onOpen: (f) => {
      const text = `ShiftDesk recovery codes for ${S.me.username}\nEach code works once.\n\n${codes.join('\n')}\n`;
      $('#rc-copy', f).onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Codes copied'); } catch { toast('Select the codes and copy them', 'error'); } };
      $('#rc-dl', f).onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'shiftdesk-recovery-codes.txt'; document.body.append(a); a.click(); a.remove(); };
    },
    onSubmit: async (f, close) => { if (!f.elements.saved.checked) throw new Error('Tick the box once you have saved the codes'); close(); done(); },
  });
}
function newRecoveryCodesModal(done) {
  openModal({
    title: 'Make new recovery codes', submit: `${icon('refresh')}Make new codes`,
    sub: 'Your old recovery codes stop working straight away.',
    body: `<div class="field"><label for="rc-pw">Your password</label><input class="input" id="rc-pw" name="password" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="rc-code">Current 6-digit code from your app</label><input class="input code-input" id="rc-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div>`,
    onSubmit: async (f, close) => {
      const r = await api('POST', '/api/me/2fa/recovery-codes', { password: f.elements.password.value, code: val(f, 'code').replace(/\D/g, '') });
      close(); recoveryCodesModal(r.codes, done);
    },
  });
}
/** A readable name for a browser's user-agent string. */
function deviceName(ua) {
  if (!ua) return 'Unknown device';
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl/i.test(ua) ? 'Command line' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
}
async function setupTwoFactorModal(done) {
  let d;
  try { d = await api('POST', '/api/me/2fa/setup'); } catch (e) { toast(e.message, 'error'); return; }
  openModal({
    title: 'Turn on 2-step verification', wide: true,
    sub: 'After this, signing in needs your password and a code from your phone. Setup takes about 2 minutes.',
    body: setupStepsHtml(d), submit: `${icon('shield')}Turn on`,
    onOpen: bindSetupForm,
    onSubmit: async (f, close) => { const codes = await enableTwoFactor(f); close(); toast('2-step verification is on'); recoveryCodesModal(codes, done); },
  });
}
function disableTwoFactorModal(done) {
  openModal({
    title: 'Turn off 2-step verification?', submit: 'Turn off', submitClass: 'btn-danger',
    sub: 'Your account will be protected by your password only.',
    body: `<div class="field"><label for="d-pw">Your password</label><input class="input" id="d-pw" name="password" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="d-code">Current 6-digit code from your app</label><input class="input code-input" id="d-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div>`,
    onSubmit: async (f, close) => {
      const r = await api('POST', '/api/me/2fa/disable', { password: f.elements.password.value, code: val(f, 'code').replace(/\D/g, '') });
      S.me = r.user; close(); toast('2-step verification is off'); done();
    },
  });
}

/** Instructions panel shown next to the switch. */
function twoFactorGuide() {
  return `<div class="card"><div class="card-head"><div class="grow"><h3>${icon('note', 'h-ic')}How 2-step verification works</h3><div class="sub">A one-time setup on your phone, then a few seconds at each sign-in</div></div></div>
    <div class="card-pad guide">
      <h4>Turning it on</h4>
      <ol class="guide-list">
        <li>Install <b>Google Authenticator</b> on your phone: <a href="${AUTH_APPS.android}" target="_blank" rel="noopener noreferrer">Android</a> or <a href="${AUTH_APPS.ios}" target="_blank" rel="noopener noreferrer">iPhone</a>.</li>
        <li>Switch on <b>2-step verification for my account</b> in My Profile.</li>
        <li>In the app, tap <b>+</b> → <b>Scan a QR code</b> and scan the code ShiftDesk shows you.</li>
        <li>Type the 6-digit code the app shows into ShiftDesk and select <b>Turn on</b>.</li>
      </ol>
      <h4>Signing in afterwards</h4>
      <ol class="guide-list">
        <li>Enter your username and password as usual.</li>
        <li>Open the authenticator app and type the 6-digit code shown for <b>ShiftDesk</b>.</li>
      </ol>
      <h4>Good to know</h4>
      <ul class="guide-tips">
        <li>${icon('clock')}<span>Codes change every 30 seconds. If one is about to change, wait for the next.</span></li>
        <li>${icon('alert')}<span>If codes are rejected, turn on <b>automatic date &amp; time</b> on your phone.</span></li>
        <li>${icon('phone')}<span>New or lost phone? Use a recovery code, or ${isAdmin() ? 'ask another super admin' : isOwner() ? 'ask the ShiftDesk super admin' : isEmployee() ? 'ask your manager' : 'ask your hotel’s owner'} to reset your 2-step verification, then set it up again.</span></li>
        <li>${icon('lock')}<span>ShiftDesk will never ask for your code by phone, text or email. Only type it on the sign-in page.</span></li>
      </ul>
    </div></div>`;
}

/** My Profile (every role): account details, password, MFA and recent sign-ins. */
async function viewMyProfile(el) {
  const [activity, sessions, mine] = await Promise.all([api('GET', '/api/me/activity'), api('GET', '/api/me/sessions'), isEmployee() ? api('GET', '/api/me/details') : null]);
  const me = S.me;
  const row = (ic, k, v) => `<div class="dl-row"><span class="dl-ic">${icon(ic)}</span><div><dt>${k}</dt><dd>${v}</dd></div></div>`;
  el.innerHTML = `
    ${pageHead({ title: 'My Profile', sub: isAdmin() ? 'Your Super Admin profile, password and account security (MFA).' : 'Your profile, password and sign-in security.' })}
    <div class="settings-grid">
      <div class="settings-col">
        ${mine ? employeeProfileCards(mine) : `<div class="card profile-card"><div class="pc-head">${meAvatar('xl')}<div class="grow"><h3>${esc(me.name)}</h3>
          <span class="role-chip ${esc(me.role)}">${esc(ROLE_LABEL[me.role])}</span></div></div>
          <dl class="dl">
            ${row('key', 'Username (for signing in)', `<code class="mono-sm">${esc(me.username)}</code> <button class="btn btn-sm btn-ghost" data-copy="${esc(me.username)}">${icon('copy')}Copy</button>`)}
            ${row('mail', 'Email', me.email ? esc(me.email) : '<span class="faint">Not provided</span>')}
            ${me.staff_id || isOwner() ? row('phone', 'Contact number', me.phone ? `<a href="tel:${esc(me.phone.replace(/[^\d+]/g, ''))}">${esc(me.phone)}</a>`
    : me.role === 'manager' ? '<span class="faint">Not added yet</span> <button class="btn btn-xs btn-primary" id="mp-add-phone">Add contact number</button>' : '<span class="faint">Not provided</span>') : ''}
            ${isOwner() ? `${row('briefcase', 'Company', esc(me.company || '-'))}${row('building', 'Your hotels', S.props.length ? esc(S.props.map((p) => p.name).join(', ')) : '<span class="faint">None yet</span>')}`
    : isAdmin() ? row('shield', 'Access', 'Full control of the platform and every registered property')
    : row('building', 'Property', `${esc(me.property_name)}<br><span class="faint">${esc(me.property_city || '')} · ${esc(tzShort(me.timezone))}</span>`)}
            ${me.position ? row('id', `Role at ${esc(me.property_name)}`, `${esc(me.position)}${me.department ? `<br><span class="faint">${esc(me.department)} department</span>` : ''}`) : ''}
          </dl>
          <div class="card-pad row wrap"><button class="btn" id="mp-edit">${icon('edit')}Edit profile</button><button class="btn" id="mp-pw">${icon('key')}Change password</button></div></div>`}
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('shield', 'h-ic')}Multi-factor authentication (MFA)</h3><div class="sub">2-step verification with Google Authenticator or a similar app</div></div></div>
          <div class="card-pad sec-stack">${twoFactorRow()}
          ${me.two_factor ? `<div class="switch-row"><span class="tfa-ic">${icon('key')}</span><div class="grow"><b>Recovery codes</b><p class="hint">${me.recovery_codes_left} of 10 unused. Each one signs you in once if you lose your phone.</p></div>
            ${me.recovery_codes_left <= 3 ? pill('late', 'Running low') : ''}<button class="btn btn-sm" id="mp-codes">${icon('refresh')}Make new codes</button></div>` : ''}
          ${me.two_factor ? '' : `<div class="banner ${isAdmin() ? 'warn' : 'info'}">${icon('shield')}<span><b>${isAdmin() ? 'Strongly recommended for the super admin account.' : 'Recommended.'}</b> ${isAdmin() ? 'Your account controls every owner and their hotels. With MFA, a stolen password alone cannot open it.' : 'With 2-step verification nobody can sign in as you without your phone, not even someone from another hotel who learns your password.'}</span></div>`}
          ${isAdmin() ? `<p class="hint">${icon('sliders')} Require MFA for every manager or every super admin in <a href="#/settings">Platform Settings → Security policies</a>.</p>` : ''}</div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('server', 'h-ic')}Where you're signed in</h3><div class="sub">Sign out any device you don't recognise or no longer use</div></div>
          ${sessions.length > 1 ? '<button class="btn btn-sm" id="mp-out-all">Sign out all other devices</button>' : ''}</div>
          <ul class="people">${sessions.map((x) => `<li><div class="person">${icon(/iPhone|Android/.test(x.user_agent) ? 'phone' : 'server')}<span class="grow"><span class="n">${esc(deviceName(x.user_agent))}${x.current ? ' <span class="pill on_duty">This device</span>' : ''}</span>
            <span class="s">${esc(x.ip || 'unknown address')} · signed in ${esc(fDateTime(x.created_at, homeTz()))} · last active ${esc(timeAgo(x.last_seen || x.created_at))}</span></span>
            ${x.current ? '' : `<button class="btn btn-sm btn-ghost" data-revoke="${x.id}">Sign out</button>`}</div></li>`).join('')}</ul></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('history', 'h-ic')}Recent sign-in activity</h3><div class="sub">If you don't recognise something here, change your password</div></div></div>
          ${activity.length ? `<ul class="feed">${activity.map((a) => `<li><span class="ic ${/failed|blocked/.test(a.action) ? 'out' : a.action === 'auth.login' ? 'in' : ''}">${icon(a.action.startsWith('auth') ? 'lock' : 'shield')}</span>
            <div class="grow"><div class="what">${esc(actionText(a.action).replace(/^./, (c) => c.toUpperCase()))}${a.details ? ` <span class="faint">· ${esc(a.details)}</span>` : ''}</div><div class="when">${esc(fDateTime(a.at, homeTz()))} · ${esc(a.ip || 'unknown address')}</div></div></li>`).join('')}</ul>` : emptyState('No sign-ins yet', 'lock')}</div>
      </div>
      ${twoFactorGuide()}
    </div>`;
  bindTwoFactorRow(el);
  $('#mp-codes')?.addEventListener('click', () => newRecoveryCodesModal(() => router()));
  $$('[data-revoke]', el).forEach((b) => b.addEventListener('click', async () => {
    try { await api('POST', `/api/me/sessions/${b.dataset.revoke}/revoke`); toast('That device is signed out'); router(); } catch (e) { toast(e.message, 'error'); }
  }));
  $('#mp-out-all')?.addEventListener('click', () => confirmModal('Sign out all other devices?', 'Every other browser and phone signed in to your account is signed out now. This device stays signed in.', 'Sign out others', async () => {
    const r = await api('POST', '/api/me/sessions/revoke-others'); toast(`${r.signed_out} device${r.signed_out === 1 ? '' : 's'} signed out`); router();
  }));
  if (mine) bindEmployeeProfile(el, mine); else $('#mp-edit').onclick = () => myProfileModal();
  $('#mp-add-phone')?.addEventListener('click', () => { myProfileModal(); setTimeout(() => $('#mp-phone')?.focus(), 50); });
  $('#mp-pw').onclick = () => changePasswordModal(false);
  $$('[data-copy]', el).forEach((b) => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Username copied'); } catch { toast('Select the username and copy it', 'error'); } }));
}

/** Full-screen setup when the owner requires 2-step verification and it isn't on yet. */
async function viewForce2fa() {
  clearTimers();
  $('#app').className = '';
  $('#app').innerHTML = `<div class="force-2fa"><div class="theme-float">${themeBtn()}</div>
    <form class="card force-card" id="f2-form" novalidate>
      <div class="row"><span class="brand-mark">${icon('shield')}</span><div class="grow"><h1>Set up 2-step verification</h1>
        <p class="muted">${esc(S.settings.company_name)} requires it for every ${isAdmin() ? 'super admin' : S.me.role}. It takes about 2 minutes. You'll need your phone.</p></div></div>
      <div class="signed-as">${icon('user')}<span>${esc(S.me.name)} · ${esc(S.me.username)}</span></div>
      <div id="f2-steps"><div class="skel skel-block"></div></div>
      <div class="error-box hidden" id="f2-err" role="alert"></div>
      <div class="row wrap"><button class="btn btn-primary btn-lg grow" type="submit" id="f2-submit">${icon('shield')}Turn on and continue</button>
        <button class="btn btn-ghost" type="button" id="f2-out">${icon('logout')}Sign out</button></div>
    </form></div>`;
  const form = $('#f2-form');
  $('#f2-out').onclick = async () => { try { await api('POST', '/api/auth/logout'); } catch { /* ignore */ } S.me = null; viewLogin(); };
  try {
    $('#f2-steps').innerHTML = setupStepsHtml(await api('POST', '/api/me/2fa/setup'));
    bindSetupForm(form);
  } catch (e) { $('#f2-steps').innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#f2-err'); err.classList.add('hidden');
    const btn = $('#f2-submit'); btn.disabled = true;
    try { const codes = await enableTwoFactor(form); S.me = null; toast('2-step verification is on'); await loadSession(); location.hash = '#/dashboard'; await router(); recoveryCodesModal(codes); }
    catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); } finally { btn.disabled = false; }
  });
}

/* ============================================================ shifts (roster) */
async function viewShifts(el) {
  let week = '';
  const draw = async () => {
    const d = await api('GET', `/api/roster${qs({ property_id: S.me.property_id, week })}`);
    week = d.start;
    const head = d.dates.map((dt) => `<th class="${dt === d.today ? 'is-today' : ''}"><span class="n2">${esc(fYmd(dt, { weekday: 'short' }))}</span><span class="s">${esc(fYmd(dt, { month: 'short', day: 'numeric' }))}</span></th>`).join('');
    const short = (hhmm) => t12(hhmm).replace(':00', '');
    const cell = (r, x) => {
      const past = x.date < d.today; const today = x.date === d.today ? 'is-today' : '';
      if (x.leave) return `<td class="rs-cell leave ${x.leave.status} ${today}"><span class="rs-tag">${icon('plane')}${esc(x.leave.type)}</span>${x.leave.status === 'pending' ? '<span class="s">waiting</span>' : ''}</td>`;
      if (!x.scheduled) return `<td class="rs-cell off ${today}">${x.hours ? `<span class="rs-time">${fHours(x.hours)}</span><span class="s">extra</span>` : '<span class="faint">Off</span>'}</td>`;
      return `<td class="rs-cell on ${today}"><span class="rs-time">${esc(short(r.shift_start))}–${esc(short(r.shift_end))}</span>${r.split_start ? `<span class="rs-time split">+ ${esc(short(r.split_start))}–${esc(short(r.split_end))}</span>` : ''}
        ${past || today ? (x.hours ? `<span class="s">${fHours(x.hours)}${x.late ? ` · <span class="warn-text">late ${x.late}m</span>` : ''}</span>` : past ? '<span class="s warn-text">absent</span>' : '') : ''}</td>`;
    };
    let lastDept;
    const rowsHtml = d.rows.map((r) => {
      const deptRow = r.department !== lastDept ? `<tr class="rs-dept"><td colspan="8">${icon('layers')}${esc(r.department || 'No department')}</td></tr>` : '';
      lastDept = r.department;
      return `${deptRow}<tr ${can('shifts_manage') && !r.is_manager ? `data-sched="${r.id}" class="rs-row editable" tabindex="0"` : 'class="rs-row"'}><td class="rs-who">
        <a class="cell-person" href="#/staff/${r.id}">${avatar(r.name, 'sm')}<span><span class="n">${esc(r.name)}</span><span class="s">${esc(r.position || '-')}${r.split_start ? ' · split shift' : ''}${r.is_manager ? ' · set by the owner' : ''}</span></span></a></td>${r.days.map((x) => cell(r, x)).join('')}</tr>`;
    }).join('');
    el.innerHTML = `
      ${pageHead({ title: 'Shifts', sub: `Weekly roster for ${esc(S.me.property_name)}.${can('shifts_manage') ? ' Select a person to change their shift, working days or department. They are told automatically.' : ''}`,
        actions: can('shifts_manage') ? `<button class="btn btn-primary" id="rs-tell">${icon('bell')}<span>Notify team</span></button>` : '' })}
      <div class="toolbar"><div class="seg"><button class="seg-btn" id="rs-prev" aria-label="Previous week">${icon('back')}</button><button class="seg-btn" id="rs-now">This week</button><button class="seg-btn" id="rs-next" aria-label="Next week">${icon('chevron')}</button></div>
        <b>${esc(fRange(d.start, d.end))}</b><div class="grow"></div>
        <span class="hint">${d.totals.reduce((a, t) => a + t.scheduled, 0)} shifts this week · ${d.totals.reduce((a, t) => a + t.onLeave, 0)} leave days</span></div>
      <div class="card"><div class="roster-wrap"><table class="roster"><thead><tr><th>Employee</th>${head}</tr></thead><tbody>${rowsHtml || `<tr><td colspan="8">${emptyState('No active staff', 'users')}</td></tr>`}</tbody>
        <tfoot><tr><td>Scheduled</td>${d.totals.map((t) => `<td class="${t.date === d.today ? 'is-today' : ''}"><b>${t.scheduled}</b>${t.onLeave ? `<span class="s">${t.onLeave} on leave</span>` : ''}</td>`).join('')}</tr></tfoot></table></div></div>
      <p class="hint">${icon('plane')} Approved leave replaces the shift. Leave still waiting for a decision is marked “waiting”.</p>`;
    $('#rs-tell')?.addEventListener('click', () => notifyShiftModal({ team: d.rows.filter((r) => !r.is_manager) }));
    $('#rs-prev').onclick = () => { week = addDays(week, -7); draw(); };
    $('#rs-next').onclick = () => { week = addDays(week, 7); draw(); };
    $('#rs-now').onclick = () => { week = ''; draw(); };
    $$('[data-sched]', el).forEach((tr) => {
      const open = (e) => { if (e.target.closest('a')) return; scheduleModal(d.rows.find((r) => r.id === Number(tr.dataset.sched)), draw); };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e); });
    });
  };
  await draw();
}
/** A message with their shift: the manager to the team (or one person), the owner to a manager. */
function notifyShiftModal({ team = null, manager = null }) {
  openModal({
    title: manager ? `Notify ${manager.name}` : 'Notify your team', sub: 'Everyone gets their own shift times, next working day and when punch-in opens, in their ShiftDesk notifications.',
    body: `${team ? `<div class="field"><label for="ns-who">Who</label><select class="select" id="ns-who" name="who"><option value="">Everyone on the team (${team.length})</option>${team.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="ns-note">Message (optional)</label><textarea class="textarea" id="ns-note" name="note" maxlength="200" placeholder="e.g. Busy weekend, please be on time"></textarea></div>`,
    submit: `${icon('bell')}Send`,
    onSubmit: async (f, close) => {
      const who = val(f, 'who'); const note = val(f, 'note');
      const r = manager ? await api('POST', `/api/owner/managers/${manager.id}/notify-shift`, { note }) : await api('POST', '/api/shifts/notify', { note, staff_ids: who ? [Number(who)] : undefined });
      if (!r.sent) throw new Error(`${r.skipped.join(', ')} ${r.skipped.length === 1 ? 'has' : 'have'} no employee sign-in yet, so there is nowhere to read the message. Create one on their staff page.`);
      close(); toast(`${manager ? firstName(manager.name) : plural(r.sent, 'person').replace('persons', 'people')} notified${r.skipped.length ? `. Without a sign-in: ${r.skipped.join(', ')}` : ''}`);
    },
  });
}
/** by = 'owner' when the owner sets a manager's shift. */
async function scheduleModal(r, done, by = 'manager') {
  const deps = by === 'manager' ? await departmentOptions(r.property_id ?? S.me.property_id, r.department_id).catch(() => null) : null;
  const days = new Set(String(r.work_days).split(','));
  openModal({
    title: `Shift for ${r.name}`, sub: `${esc(r.position || '')}${r.department ? ` · ${esc(r.department)}` : ''}`,
    body: `<div class="form-grid"><div class="field"><label for="sc-start">Shift starts</label><input class="input" type="time" id="sc-start" name="shift_start" value="${esc(r.shift_start)}" required></div>
      <div class="field"><label for="sc-end">Shift ends</label><input class="input" type="time" id="sc-end" name="shift_end" value="${esc(r.shift_end)}" required></div>
      <label class="check full"><input type="checkbox" id="sc-split" ${r.split_start ? 'checked' : ''}> Split shift - a second part later the same day</label>
      <div class="field split-f ${r.split_start ? '' : 'hidden'}"><label for="sc-s2">Second part starts</label><input class="input" type="time" id="sc-s2" name="split_start" value="${esc(r.split_start || '16:00')}"></div>
      <div class="field split-f ${r.split_start ? '' : 'hidden'}"><label for="sc-e2">Second part ends</label><input class="input" type="time" id="sc-e2" name="split_end" value="${esc(r.split_end || '20:00')}"></div>
      ${deps ? `<div class="field full"><label for="sc-dep">Department</label><select class="select" id="sc-dep" name="department_id">${deps}</select></div>` : ''}
      <div class="field full"><span class="label">Working days</span><div class="day-picker" role="group" aria-label="Working days">${ORDER.map((d) => `<label><input type="checkbox" name="wd" value="${d}" ${days.has(String(d)) ? 'checked' : ''}><span>${DAY_SHORT[d]}</span></label>`).join('')}</div>
      <span class="hint">Applies from today onwards. Overnight shifts (e.g. 11 PM – 7 AM) are fine. Each part of a split shift is punched in and out on its own. Punch-in only works during this shift, and ${esc(firstName(r.name))} is notified when you change it.</span></div></div>`,
    submit: 'Save shift',
    onOpen: (f) => $('#sc-split', f).addEventListener('change', (e) => $$('.split-f', f).forEach((x) => x.classList.toggle('hidden', !e.target.checked))),
    onSubmit: async (f, close) => {
      const wd = $$('input[name=wd]:checked', f).map((c) => c.value).sort().join(',');
      if (!wd) throw new Error('Choose at least one working day');
      const split = $('#sc-split', f).checked;
      await api('PUT', by === 'owner' ? `/api/owner/managers/${r.id}/schedule` : `/api/staff/${r.id}/schedule`, { shift_start: val(f, 'shift_start'), shift_end: val(f, 'shift_end'), work_days: wd,
        split_start: split ? val(f, 'split_start') : '', split_end: split ? val(f, 'split_end') : '', department_id: deps ? val(f, 'department_id') : undefined });
      close(); toast(`Shift updated for ${firstName(r.name)}`); await done();
    },
  });
}

/* ============================================================ leave (manager) */
async function viewLeave(el) {
  let status = 'pending';
  let staff = [];
  const draw = async () => {
    const all = await api('GET', '/api/leave');
    const rows = status === 'all' ? all : all.filter((x) => x.status === status);
    if (!staff.length) staff = (await api('GET', `/api/staff${qs({ property_id: S.me.property_id })}`)).filter((p) => !p.assigned_from);
    const count = (k) => (k === 'all' ? all.length : all.filter((x) => x.status === k).length);
    const canDecide = can('leave_approve');
    el.innerHTML = `
      ${pageHead({ title: 'Leave', sub: 'Leave for your team. Record it as approved, or as waiting for a decision and approve it later. Approved leave appears on the roster and stops absence alerts.',
      actions: canDecide ? `<button class="btn btn-primary" id="lv-new">${icon('plus')}<span>Record leave</span></button>` : '' })}
      <div class="chips mb" role="group" aria-label="Status">${[['pending', 'Waiting for decision'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled'], ['all', 'All']].map(([k, l]) => `<button class="chip" data-st="${k}" aria-pressed="${k === status}">${l}<span class="count">${count(k)}</span></button>`).join('')}</div>
      <div class="card"><div class="table-wrap">${rows.length ? `<table class="table"><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th class="right">Days</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
        ${rows.map((l) => {
    const cancellable = (l.status === 'pending' || l.status === 'approved') && canDecide;
    return `<tr><td><a class="cell-person" href="#/staff/${l.staff_id}">${avatar(l.staff_name, 'sm')}<span><span class="n">${esc(l.staff_name)}</span><span class="s">${esc(l.position || '')}${l.department ? ` · ${esc(l.department)}` : ''}</span></span></a></td>
          <td><span class="n2">${esc(l.type)}</span></td><td><span class="n2">${esc(fRange(l.start_date, l.end_date))}</span></td><td class="right num">${dayCount(l.start_date, l.end_date)}</td>
          <td class="notes-cell">${esc(l.reason) || '<span class="faint">-</span>'}${l.decision_note ? `<div class="s">${l.status === 'rejected' ? 'Reason' : 'Note'}: “${esc(l.decision_note)}”</div>` : ''}</td>
          <td>${leavePill(l.status)}<span class="s">${l.status === 'pending' ? `recorded ${esc(timeAgo(l.created_at))}` : l.decided_by_name ? `by ${esc(l.decided_by_name)}` : ''}</span></td>
          <td class="right"><div class="row row-end">${canDecide && l.status === 'pending' ? `<button class="btn btn-sm btn-in" data-approve="${l.id}">${icon('check')}Approve</button><button class="btn btn-sm btn-ghost" data-reject="${l.id}">Reject</button>` : ''}
            ${cancellable ? `<button class="btn btn-sm btn-ghost" data-cancel="${l.id}">Cancel</button>` : ''}</div></td></tr>`;
  }).join('')}
        </tbody></table>` : emptyState('Nothing here', 'plane')}</div></div>`;
    $$('[data-st]', el).forEach((c) => c.addEventListener('click', () => { status = c.dataset.st; draw(); }));
    $('#lv-new')?.addEventListener('click', () => leaveModal({ staff, done: draw }));
    $$('[data-approve]', el).forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await api('POST', `/api/leave/${b.dataset.approve}/decide`, { decision: 'approved' }); toast('Leave approved'); pollNotifications(); draw(); } catch (e) { toast(e.message, 'error'); draw(); }
    }));
    $$('[data-reject]', el).forEach((b) => b.addEventListener('click', () => openModal({
      title: 'Reject leave', submit: 'Reject', submitClass: 'btn-danger',
      body: '<div class="field"><label for="rj-note">Reason (kept with the record)</label><textarea class="textarea" id="rj-note" name="note" maxlength="300" required placeholder="e.g. Two people from Housekeeping are already off that week"></textarea></div>',
      onSubmit: async (f, close) => { await api('POST', `/api/leave/${b.dataset.reject}/decide`, { decision: 'rejected', note: val(f, 'note') }); close(); toast('Leave rejected'); pollNotifications(); draw(); },
    })));
    $$('[data-cancel]', el).forEach((b) => b.addEventListener('click', () => confirmModal('Cancel this leave?', 'Those days go back to normal scheduled shifts.', 'Cancel leave', async () => {
      await api('POST', `/api/leave/${b.dataset.cancel}/cancel`); toast('Leave cancelled'); draw();
    })));
  };
  await draw();
}
/** The manager records leave for someone on their team: approved now, or waiting for a decision. */
function leaveModal({ staff, done }) {
  const today = ymdIn(new Date(), homeTz());
  openModal({
    title: 'Record leave', sub: 'Choose "Approved" when it is already agreed, or "Waiting for decision" to approve or reject it later.',
    body: `<div class="form-grid">
      <div class="field full"><label for="lv-staff">Employee</label><select class="select" id="lv-staff" name="staff_id">${staff.map((p) => `<option value="${p.id}">${esc(p.name)}${p.position ? ` - ${esc(p.position)}` : ''}</option>`).join('')}</select></div>
      <div class="field"><label for="lv-type">Type of leave</label><select class="select" id="lv-type" name="type">${S.meta.leaveTypes.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label for="lv-status">Status</label><select class="select" id="lv-status" name="status"><option value="approved">Approved</option><option value="pending">Waiting for decision</option></select></div>
      <div class="field"><label for="lv-from">First day</label><input class="input" type="date" id="lv-from" name="start_date" value="${today}" required></div>
      <div class="field"><label for="lv-to">Last day</label><input class="input" type="date" id="lv-to" name="end_date" value="${today}" required></div>
      <div class="field full"><label for="lv-reason">Reason / notes</label><textarea class="textarea" id="lv-reason" name="reason" maxlength="500" placeholder="Optional"></textarea></div></div>`,
    submit: 'Record leave',
    onOpen: (f) => f.elements.start_date.addEventListener('change', () => { if (f.elements.end_date.value < f.elements.start_date.value) f.elements.end_date.value = f.elements.start_date.value; }),
    onSubmit: async (f, close) => {
      const r = await api('POST', '/api/leave', { staff_id: val(f, 'staff_id'), type: val(f, 'type'), status: val(f, 'status'), start_date: val(f, 'start_date'), end_date: val(f, 'end_date'), reason: val(f, 'reason') });
      close(); toast(r.status === 'pending' ? 'Leave recorded - waiting for your decision' : 'Leave recorded'); await done();
    },
  });
}

/* ============================================================ breaks (manager) */
// SRS 4.2: live breaks, today's break log (active / completed, allowance, overage, counted as work time or not) and the review of emergency and medical breaks.
async function viewBreaks(el) {
  const tz = S.me.timezone; const today = ymdIn(new Date(), tz);
  let from = today;
  const draw = async () => {
    const [d, board] = await Promise.all([api('GET', `/api/breaks${qs({ from, to: today })}`), api('GET', `/api/staff${qs({ property_id: S.me.property_id })}`)]);
    const onBreak = board.filter((r) => r.status === 'on_break' && !r.busy_elsewhere);
    const toReview = d.rows.filter((r) => r.needs_review && !r.review);
    const canReview = can('breaks_review');
    el.innerHTML = `
      ${pageHead({ title: 'Breaks', sub: 'Who is on a break now, every break taken, and the emergency and medical breaks you review afterwards.', actions: exportButtons('br-exp') })}
      <div class="grid-2">
        <div class="card"><div class="card-head"><div class="grow"><h3>On break now</h3><div class="sub">Counting down against the allowance</div></div></div>
          ${onBreak.length ? `<ul class="people">${onBreak.map((s) => workingRow(s, tz)).join('')}</ul>` : emptyState('Nobody is on a break', 'coffee')}</div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('heart', 'h-ic')}To review</h3><div class="sub">Emergency and medical breaks start straight away; mark them reviewed afterwards</div></div>${toReview.length ? pill('on_break', `${toReview.length} to review`) : pill('on_duty', 'All reviewed')}</div>
          ${toReview.length ? `<ul class="people">${toReview.map((r) => `<li><div class="person req">${avatar(r.staff_name, 'sm')}<span class="grow"><span class="n">${esc(r.staff_name)}</span>
            <span class="s"><b>${esc(r.reason)}</b> · ${esc(fDate(r.start, tz))} ${esc(fTime(r.start, tz))} · ${r.minutes} min${r.note ? ` · “${esc(r.note)}”` : ''}</span></span>
            ${canReview ? `<button class="btn btn-sm btn-in" data-review="${r.event_id}">${icon('check')}Reviewed</button>` : ''}</div></li>`).join('')}</ul>`
    : emptyState('Nothing to review', 'check', 'Emergency and medical breaks appear here until you review them.')}</div>
      </div>
      <div class="card"><div class="card-head wrap"><div class="grow"><h3>Break log</h3><div class="sub">Some break types count as work time (your owner decides which); the others are taken off the hours</div></div>
        <div class="seg" role="group" aria-label="Period">${[['today', 'Today', today], ['7', 'Last 7 days', addDays(today, -6)]].map(([k, l, f]) => `<button class="seg-btn" data-from="${f}" aria-pressed="${from === f}">${l}</button>`).join('')}</div></div>
        <div class="table-wrap">${d.rows.length ? `<table class="table"><thead><tr><th>Employee</th><th>Category</th><th>Started</th><th>Ended</th><th class="right">Minutes</th><th class="right">Allowed</th><th>Status</th><th>Pay</th><th>Review</th></tr></thead><tbody>
          ${d.rows.map((r) => `<tr><td><a class="n" href="#/staff/${r.staff_id}">${esc(r.staff_name)}</a><div class="hint">${esc(r.position || '')}</div></td>
            <td><b>${esc(r.reason)}</b>${r.note ? `<div class="s">“${esc(r.note)}”</div>` : ''}</td>
            <td class="num">${esc(from === today ? fTime(r.start, tz) : `${fDate(r.start, tz)} ${fTime(r.start, tz)}`)}</td><td class="num">${r.end ? esc(fTime(r.end, tz)) : '<span class="faint">-</span>'}</td>
            <td class="right num">${r.minutes}</td><td class="right num">${r.allowed}</td>
            <td>${r.status === 'Active' ? pill(r.over ? 'late' : 'on_break', r.over ? `Active · ${r.over}m over` : 'Active') : r.over ? pill('late', `${r.over}m over`) : pill('on_duty', 'Completed')}</td>
            <td>${r.paid ? '<span class="pill brand">Counts as work</span>' : '<span class="pill inactive">Not counted</span>'}</td>
            <td>${!r.needs_review ? '<span class="faint">-</span>' : r.review ? `<span class="s">${icon('check', 'pill-ic')}${esc(r.review.reviewed_by_name || 'Reviewed')}${r.review.note ? ` · “${esc(r.review.note)}”` : ''}</span>` : pill('on_break', 'To review')}</td></tr>`).join('')}</tbody></table>`
    : emptyState('No breaks in this period', 'coffee')}</div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Break allowances</h3><div class="sub">Set by your owner</div></div></div><ul class="sec-list pad">${S.meta.breakReasons.map((r) => `<li>${icon('coffee')}<span class="grow">${esc(r)}${S.meta.noteRequired.includes(r) ? ' <span class="faint">(details required)</span>' : ''}${S.meta.reviewBreaks.includes(r) ? ' <span class="faint">(reviewed afterwards)</span>' : ''}</span>${(d.paid_breaks || []).includes(r) ? '<span class="pill brand">Counts as work</span>' : `<span class="pill inactive">${d.short_break_paid_minutes ? `Counts up to ${d.short_break_paid_minutes} min` : 'Not counted'}</span>`}<b class="num">${d.limits[r] ?? 15} min</b></li>`).join('')}</ul></div>`;
    bindExport('br-exp', () => ({ name: `breaks_${from}_to_${today}`, title: 'Break log', sub: `${S.me.property_name} · ${from} to ${today}`,
      headers: ['Employee', 'Category', 'Note', 'Started', 'Ended', 'Minutes', 'Allowed', 'Over', 'Status', 'Counted as work time', 'Reviewed by'],
      rows: d.rows.map((r) => [r.staff_name, r.reason, r.note, fDateTime(r.start, tz), r.end ? fTime(r.end, tz) : '', r.minutes, r.allowed, r.over, r.status, r.paid ? 'Yes' : 'No', r.needs_review ? (r.review?.reviewed_by_name || 'Not yet') : '']) }));
    $$('[data-from]', el).forEach((b) => b.addEventListener('click', () => { from = b.dataset.from; draw(); }));
    $$('[data-review]', el).forEach((b) => b.addEventListener('click', () => openModal({
      title: 'Mark break as reviewed', submit: `${icon('check')}Reviewed`, submitClass: 'btn-in',
      body: '<div class="field"><label for="rv-note">Note (optional)</label><input class="input" id="rv-note" name="note" maxlength="300" placeholder="e.g. Spoke with them - doctor\'s note received"></div>',
      onSubmit: async (f, close) => { await api('POST', `/api/breaks/${b.dataset.review}/review`, { note: val(f, 'note') }); close(); toast('Break reviewed'); pollNotifications(); draw(); },
    })));
  };
  await draw();
  every(20000, () => { if (!$('.modal-backdrop') && !$('.dropdown:not(.hidden)') && !document.hidden) draw().catch(() => {}); });
}

/* ============================================================ departments (manager) */
async function viewDepartments(el) {
  const draw = async () => {
    const deps = await api('GET', `/api/departments${qs({ property_id: S.me.property_id })}`);
    const manage = can('departments_manage');
    el.innerHTML = `
      ${pageHead({ title: 'Departments', sub: `How the team at ${esc(S.me.property_name)} is organised, and the job titles in each department. Assign people from their profile.`,
      actions: manage ? `<button class="btn btn-primary" id="dp-add">${icon('plus')}<span>Add department</span></button>` : '' })}
      <div class="prop-grid">${deps.map((d) => `<div class="card dept-card"><div class="head"><span class="prop-icon">${icon('layers')}</span><div class="grow"><h3>${esc(d.name)}</h3><div class="hint">${d.staff_count} ${d.staff_count === 1 ? 'person' : 'people'}</div></div></div>
        <div class="prop-stats"><div><div class="k">Staff</div><div class="v num">${d.staff_count}</div></div><div><div class="k">Working now</div><div class="v num">${d.working_now}</div></div></div>
        <div class="desig"><span class="k">Job titles</span><div class="chips">${d.designations.map((x) => `<span class="chip static">${esc(x.name)}${manage ? `<button type="button" class="chip-x" data-desig-del="${x.id}" aria-label="Remove ${esc(x.name)}">${icon('x')}</button>` : ''}</span>`).join('') || '<span class="faint">None yet</span>'}
          ${manage ? `<button type="button" class="chip add" data-desig-add="${d.id}">${icon('plus')}Add</button>` : ''}</div></div>
        <div class="row wrap"><a class="btn btn-sm" href="#/staff?dept=${d.id}">${icon('users')}View staff</a>${manage ? `<button class="btn btn-sm btn-ghost" data-ren="${d.id}">${icon('edit')}Rename</button><button class="btn btn-sm btn-ghost" data-del="${d.id}" aria-label="Remove ${esc(d.name)}">${icon('trash')}</button>` : ''}</div></div>`).join('')
        || `<div class="card">${emptyState('No departments yet', 'layers', 'Add departments such as Front Office or Housekeeping.')}</div>`}</div>`;
    $('#dp-add')?.addEventListener('click', () => deptModal(null, draw));
    $$('[data-ren]', el).forEach((b) => b.addEventListener('click', () => deptModal(deps.find((d) => d.id === Number(b.dataset.ren)), draw)));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => {
      const d = deps.find((x) => x.id === Number(b.dataset.del));
      confirmModal(`Remove ${d.name}?`, d.staff_count ? `${d.staff_count} ${d.staff_count === 1 ? 'person keeps their record' : 'people keep their records'} but will have no department. Its job titles are removed.` : 'Nobody is in this department. Its job titles are removed.', 'Remove', async () => {
        await api('DELETE', `/api/departments/${d.id}`); toast('Department removed'); await draw();
      });
    }));
    $$('[data-desig-add]', el).forEach((b) => b.addEventListener('click', () => {
      const d = deps.find((x) => x.id === Number(b.dataset.desigAdd));
      openModal({ title: `Add a job title to ${d.name}`,
        body: '<div class="field"><label for="dg-name">Job title</label><input class="input" id="dg-name" name="name" maxlength="60" required placeholder="e.g. Shift Lead"></div>',
        submit: 'Add job title',
        onSubmit: async (f, close) => { await api('POST', `/api/departments/${d.id}/designations`, { name: val(f, 'name') }); close(); toast('Job title added'); draw(); } });
    }));
    $$('[data-desig-del]', el).forEach((b) => b.addEventListener('click', async () => {
      try { await api('DELETE', `/api/designations/${b.dataset.desigDel}`); toast('Job title removed'); draw(); } catch (e) { toast(e.message, 'error'); }
    }));
  };
  await draw();
}
function deptModal(d, done) {
  openModal({
    title: d ? `Rename ${d.name}` : 'Add department',
    body: `<div class="field"><label for="dp-name">Department name</label><input class="input" id="dp-name" name="name" value="${esc(d?.name)}" maxlength="60" required placeholder="e.g. Spa &amp; Wellness"></div>`,
    submit: d ? 'Save' : 'Add department',
    onSubmit: async (f, close) => {
      if (d) await api('PUT', `/api/departments/${d.id}`, { name: val(f, 'name') }); else await api('POST', '/api/departments', { name: val(f, 'name') });
      close(); toast(d ? 'Department renamed' : 'Department added'); await done();
    },
  });
}

/* ============================================================ reports & analytics (owner) */
async function viewAnalytics(el) {
  let days = 30;
  el.innerHTML = `
    ${pageHead({ title: 'Reports & Analytics', sub: 'Reports for your hotels: hotel comparison, hours, punctuality, workforce and how your managers use ShiftDesk.',
    actions: `<a class="btn" href="#/logs">${icon('list')}<span>Manager attendance</span></a>` })}
    <div id="an-body"></div>`;
  const body = $('#an-body', el);
  const drawPlatform = async () => {
    const d = await api('GET', `/api/analytics?days=${days}`);
    const P = d.perProperty; const u = d.usage;
    const hours = P.reduce((a, p) => a + p.hours, 0); const shifts = P.reduce((a, p) => a + p.shifts, 0); const late = P.reduce((a, p) => a + p.late, 0);
    const staff = P.reduce((a, p) => a + p.staff, 0);
    const mgrs = u.accounts.manager || 0; const admins = u.accounts.superadmin || 0;
    const bars = (list, fmt, href) => { const max = Math.max(...list.map((x) => x.v), 1); return list.map((x) => `<${href ? `a href="${href(x)}"` : 'div'} class="hbar"><span class="hbar-label">${esc(x.label)}</span><span class="meter wide"><span class="meter-fill" data-w="${(x.v / max) * 100}"></span></span><span class="hbar-val num">${esc(fmt(x.v))}</span></${href ? 'a' : 'div'}>`).join(''); };
    body.innerHTML = `
      <div class="chips mb" role="group" aria-label="Period">${[7, 30, 90].map((n) => `<button class="chip" data-days="${n}" aria-pressed="${n === days}">Last ${n} days</button>`).join('')}</div>
      <div class="tiles">
        ${tile('Your hotels', P.length, `${P.filter((p) => p.active).length} active · ${d.registrations.reduce((a, r) => a + r.count, 0)} registered in the last 12 months`, null, 'building')}
        ${tile('Workforce', staff, `${mgrs} manager${mgrs === 1 ? '' : 's'} · employees are managed by them`, null, 'users')}
        ${tile('Hours worked', fHours(hours), `${shifts.toLocaleString()} shifts · ${fHours(staff ? hours / staff : 0)} per person`, null, 'timer')}
        ${tile('Late arrival rate', shifts ? `${Math.round((late / shifts) * 100)}%` : '—', `${late} of ${shifts.toLocaleString()} shifts started late`, late ? 'critical' : null)}
      </div>
      <div class="tiles">
        ${tile('Sign-ins', u.signIns.toLocaleString(), `${u.failedSignIns} failed attempts`, u.failedSignIns > 20 ? 'warning' : null, 'lock')}
        ${tile('Attendance punches', u.punches.toLocaleString(), 'Punch-ins, punch-outs and breaks recorded', null, 'clock')}
        ${tile('Corrections', u.corrections, 'Attendance entries fixed (incl. approved requests)', null, 'edit')}
        ${tile('Managers with 2-step', `${mgrs + admins ? Math.round((u.twoFactor / (mgrs + admins)) * 100) : 0}%`, `${u.twoFactor} of ${mgrs + admins} manager accounts`, null, 'shield')}
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><div class="grow"><h3>Property registrations</h3><div class="sub">New properties per month · last 12 months</div></div>${viewToggle('an-toggle')}</div><div class="chart-box" id="an-reg"></div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Hours by property</h3><div class="sub">Last ${days} days</div></div></div><div class="hbars">${bars([...P].sort((a, b) => b.hours - a.hours).map((p) => ({ label: p.name, v: p.hours, id: p.id })), fHours, (x) => `#/properties/${x.id}`)}</div></div>
      </div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Property performance</h3><div class="sub">Last ${days} days, each property in its own time zone</div></div>${exportButtons('an-export')}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Property</th><th class="right">Staff</th><th class="right">Shifts</th><th class="right">Hours</th><th class="right">Hours / person</th><th class="right">Late rate</th><th class="right">Leave days</th></tr></thead><tbody>
        ${P.map((p) => `<tr><td><a class="n2" href="#/properties/${p.id}">${esc(p.name)}</a><span class="s">${esc(p.type)} · ${esc(p.city)}${p.active ? '' : ' · deactivated'}</span></td><td class="right num">${p.staff}</td><td class="right num">${p.shifts}</td>
          <td class="right num">${fHours(p.hours)}</td><td class="right num">${fHours(p.avgPerStaff)}</td><td class="right">${p.lateRate == null ? '<span class="faint">-</span>' : p.lateRate >= 15 ? pill('late', `${p.lateRate}%`) : `<span class="num">${p.lateRate}%</span>`}</td>
          <td class="right num">${p.leaveDays}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="grid-2 even">
        <div class="card"><div class="card-head"><div class="grow"><h3>Workforce by department</h3><div class="sub">Active staff across all properties</div></div></div><div class="hbars">${bars(d.byDepartment.map((x) => ({ label: x.label, v: x.c })), (v) => String(v))}</div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Workforce by role</h3><div class="sub">Active staff by position</div></div></div><div class="hbars">${bars(d.byPosition.map((x) => ({ label: x.label, v: x.c })), (v) => String(v))}</div></div>
      </div>`;
    const monthNow = new Date().toISOString().slice(0, 7);
    chartWithTable(body, '#an-reg', '#an-toggle', d.registrations.map((r) => ({ label: fYmd(`${r.month}-15`, { month: 'short' }), full: fYmd(`${r.month}-15`, { month: 'long', year: 'numeric' }), value: r.count, highlight: r.month === monthNow })),
      { format: (v) => String(Math.round(v * 10) / 10), noun: 'properties registered', legend: '<span><i class="sw-brand"></i>Earlier months</span><span><i class="sw-accent"></i>This month</span>' }, ['Month', 'Properties registered']);
    $$('[data-days]', body).forEach((c) => c.addEventListener('click', () => { days = Number(c.dataset.days); S.observers.forEach((o) => o.disconnect()); S.observers = []; drawPlatform(); }));
    bindExport('an-export', () => ({ name: `property_performance_${days}d`, title: 'Property performance', headers: ['Property', 'Type', 'City', 'Active', 'Staff', 'Shifts', 'Hours', 'Hours per person', 'Late rate %', 'Leave days'],
      rows: P.map((p) => [p.name, p.type, p.city, p.active ? 'Yes' : 'No', p.staff, p.shifts, p.hours, p.avgPerStaff, p.lateRate ?? '', p.leaveDays]) }));
    setMeters(body);
  };
  const show = async () => {
    S.observers.forEach((o) => o.disconnect()); S.observers = [];
    body.innerHTML = skeleton();
    await drawPlatform();
  };
  await show();
}

/* ============================================================ roles & permissions (super admin, read-only) */
async function viewRoles(el) {
  const d = await api('GET', '/api/roles');
  const ROLE_IC = { superadmin: 'shield', owner: 'briefcase', manager: 'building', employee: 'user' };
  const permCard = (role, title, sub) => `<div class="card"><div class="card-head"><div class="grow"><h3>${icon(ROLE_IC[role], 'h-ic')}${title}</h3><div class="sub">${sub}</div></div></div>
    <div class="card-pad sec-stack">${d.permissions[role].map((p) => `<div class="switch-row"><div class="grow"><b>${esc(p.label)}</b><p class="hint">${esc(p.description)}</p></div>${p.on ? pill('on_duty', 'On by default') : '<span class="pill inactive">Off by default</span>'}</div>`).join('')}</div></div>`;
  el.innerHTML = `
    ${pageHead({ title: 'Roles & Permissions', sub: 'Four roles, each with its own panel. Every level only sees the level below it.' })}
    <div class="role-grid">${d.roles.map((r) => `<div class="card role-card ${r.key}"><div class="rc-head"><span class="rc-ic">${icon(ROLE_IC[r.key])}</span><div class="grow"><h3>${esc(r.name)}</h3><span class="hint">${r.accounts} active account${r.accounts === 1 ? '' : 's'}</span></div></div>
      <p class="rc-scope">${esc(r.scope)}</p><ul class="rc-list">${r.does.map((x) => `<li>${icon('check')}<span>${esc(x)}</span></li>`).join('')}</ul></div>`).join('')}</div>
    <div class="banner info">${icon('briefcase')}<span><b>Each owner decides what their managers and employees may do</b>, under Settings in the Owner Panel. Below are the defaults a new owner starts with. ${d.ownersCustomised} owner${d.ownersCustomised === 1 ? ' has' : 's have'} changed them.</span></div>
    <div class="grid-2 even">
      ${permCard('manager', 'Hotel Manager - defaults', 'Daily operations within their own hotel')}
      ${permCard('employee', 'Employee - defaults', 'Their own record only')}
    </div>`;
}

/* ============================================================ subscriptions & billing (super admin, per owner) */
const subStatusPill = (st) => (st === 'active' ? pill('on_duty', 'Active') : st === 'trial' ? '<span class="pill brand">Trial</span>' : st === 'past_due' ? pill('late', 'Past due') : st === 'cancelled' ? '<span class="pill inactive">Cancelled</span>' : '<span class="faint">None</span>');
const invStatusPill = (i) => (i.status === 'paid' ? pill('on_duty', 'Paid') : i.status === 'void' ? '<span class="pill inactive">Void</span>' : i.overdue ? pill('late', 'Overdue') : pill('on_break', 'Due'));
function invoiceTable(invs, { owner = true, actions = true } = {}) {
  return `<table class="table"><thead><tr><th>Invoice</th>${owner ? '<th>Owner</th>' : ''}<th>Period</th><th class="right">Hotels</th><th class="right">Amount</th><th>Status</th><th>Due / paid</th>${actions ? '<th></th>' : ''}</tr></thead><tbody>
    ${invs.map((i) => `<tr><td><span class="n2 mono-sm">${esc(i.number)}</span><span class="s">${esc(i.plan_name)} plan</span></td>
      ${owner ? `<td><a class="n2" href="#/owners/${i.owner_id}">${esc(i.owner_name)}</a><span class="s">${esc(i.company)}</span></td>` : ''}
      <td>${esc(fRange(i.period_start, i.period_end))}</td><td class="right num">${i.hotels} × ${esc(usd(i.price_per_hotel))}</td><td class="right num"><b>${esc(usd(i.amount))}</b></td><td>${invStatusPill(i)}</td>
      <td class="num">${i.status === 'paid' ? `${esc(fYmd(i.paid_on, { month: 'short', day: 'numeric' }))}<span class="s">${esc(i.method || '')}${i.reference ? ` · ${esc(i.reference)}` : ''}</span>` : esc(fYmd(i.due_on, { month: 'short', day: 'numeric', year: 'numeric' }))}</td>
      ${actions ? `<td class="right">${i.status === 'due' ? `<div class="row row-end"><button class="btn btn-sm btn-in" data-paid="${i.id}">${icon('check')}Mark paid</button><button class="btn btn-sm btn-ghost" data-void="${i.id}">Void</button></div>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table>`;
}
function bindInvoiceActions(root, invoices, today, done) {
  $$('[data-paid]', root).forEach((b) => b.addEventListener('click', () => {
    const i = invoices.find((x) => x.id === Number(b.dataset.paid));
    openModal({ title: `Record payment - ${i.number}`, sub: `${esc(i.owner_name)} (${esc(i.company)}) · ${esc(usd(i.amount))}`,
      body: `<div class="form-grid"><div class="field"><label for="py-date">Paid on</label><input class="input" type="date" id="py-date" name="paid_on" value="${today}" required></div>
        <div class="field"><label for="py-method">Method</label><select class="select" id="py-method" name="method">${['Bank transfer', 'Card', 'Check', 'Cash', 'Other'].map((m) => `<option>${m}</option>`).join('')}</select></div>
        <div class="field full"><label for="py-ref">Reference</label><input class="input" id="py-ref" name="reference" maxlength="80" placeholder="e.g. transfer ID or check number"></div></div>`,
      submit: 'Record payment',
      onSubmit: async (f, close) => { await api('POST', `/api/billing/invoices/${i.id}`, { status: 'paid', paid_on: val(f, 'paid_on'), method: val(f, 'method'), reference: val(f, 'reference') }); close(); toast('Payment recorded'); done(); } });
  }));
  $$('[data-void]', root).forEach((b) => b.addEventListener('click', () => confirmModal('Void this invoice?', 'Use this for an invoice created by mistake. It stays in the list, marked void.', 'Void invoice', async () => {
    await api('POST', `/api/billing/invoices/${b.dataset.void}`, { status: 'void' }); toast('Invoice voided'); done();
  })));
}
function ownerSubModal(x, plans, done) {
  openModal({ title: `Subscription - ${x.owner_name}`, sub: `${esc(x.company)} · ${x.hotels} active hotel${x.hotels === 1 ? '' : 's'}. The owner pays the plan price for each active hotel.`,
    body: `<div class="form-grid"><div class="field"><label for="sb-plan">Plan</label><select class="select" id="sb-plan" name="plan">${plans.map((p) => `<option value="${p.id}" ${p.id === x.plan_id ? 'selected' : ''}>${esc(p.name)} - ${esc(usd(p.price_monthly))} per hotel</option>`).join('')}</select></div>
      <div class="field"><label for="sb-status">Status</label><select class="select" id="sb-status" name="status">${Object.entries(SUB_LABEL).map(([k, l]) => `<option value="${k}" ${k === x.status ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="sb-renew">Renews / trial ends</label><input class="input" type="date" id="sb-renew" name="renews" value="${esc(x.renews_on || '')}"></div>
      <div class="field full"><label for="sb-notes">Notes</label><input class="input" id="sb-notes" name="notes" maxlength="300" value="${esc(x.notes || '')}" placeholder="e.g. Pays by bank transfer"></div></div>`,
    onSubmit: async (f, close) => { await api('PUT', `/api/billing/owners/${x.owner_id}`, { plan_id: val(f, 'plan'), status: val(f, 'status'), renews_on: val(f, 'renews'), notes: val(f, 'notes') }); close(); toast('Subscription updated'); done(); } });
}
function revenueChart(root, boxSel, toggleSel, revenue) {
  const monthNow = new Date().toISOString().slice(0, 7);
  chartWithTable(root, boxSel, toggleSel, revenue.map((r) => ({ label: fYmd(`${r.month}-15`, { month: 'short' }), full: `${fYmd(`${r.month}-15`, { month: 'long', year: 'numeric' })} · billed ${usd(r.billed)}`, value: r.collected, highlight: r.month === monthNow })),
    { format: (v) => usd(v), noun: 'collected', legend: '<span><i class="sw-brand"></i>Earlier months</span><span><i class="sw-accent"></i>This month</span>' }, ['Month', 'Collected']);
}
async function viewBilling(el) {
  let invFilter = 'open';
  const draw = async () => {
    const d = await api('GET', '/api/billing');
    const t = d.totals;
    const invs = d.invoices.filter((i) => invFilter === 'all' || (invFilter === 'open' ? i.status === 'due' : invFilter === 'overdue' ? i.overdue : i.status === invFilter));
    el.innerHTML = `
      ${pageHead({ title: 'Subscriptions & Billing', sub: 'Each owner has one subscription and pays the plan price for every active hotel. Example: 3 hotels on a $99 plan = $297 a month.',
      actions: `${exportButtons('bl-export')}<button class="btn btn-primary" id="bl-gen">${icon('plus')}<span>Create this month's invoices</span></button>` })}
      <div class="banner info">${icon('card')}<span>ShiftDesk keeps the billing records. It does not charge cards. When an owner pays, record the payment here.</span></div>
      <div class="tiles">
        ${tile('Monthly recurring revenue', usd(t.mrr), `${t.billedHotels} billed hotels · ${t.active} active · ${t.trial} on trial`, null, 'card')}
        ${tile('Collected this month', usd(t.paidThisMonth), 'Payments recorded this month', 'good')}
        ${tile('Outstanding', usd(t.outstanding), 'Invoices not yet paid', null, 'dollar')}
        ${tile('Overdue', usd(t.overdue), `${t.overdueCount} invoice${t.overdueCount === 1 ? '' : 's'} past the due date${t.pastDue ? ` · ${t.pastDue} owner${t.pastDue > 1 ? 's' : ''} past due` : ''}`, t.overdue ? 'critical' : null)}
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><div class="grow"><h3>Money collected</h3><div class="sub">Paid invoices per month · last 6 months</div></div>${viewToggle('bl-toggle')}</div><div class="chart-box" id="bl-chart"></div></div>
        <div><div class="section-title"><h3>Plans</h3><span class="hint">Price per hotel per month</span></div>
          <div class="plan-grid">${d.plans.map((p) => `<div class="card plan-card"><div class="row"><h3 class="grow">${esc(p.name)}</h3><button class="btn btn-sm btn-ghost" data-plan="${p.id}">${icon('edit')}Edit</button></div>
            <div class="plan-price"><b class="num">${esc(usd(p.price_monthly))}</b><span>per hotel / month</span></div>
            <p class="hint">${esc(p.description)}</p><div class="hint row">${icon('briefcase')}<span>${p.max_staff ? `Up to ${p.max_staff} staff per hotel` : 'Unlimited staff'} · ${p.owners} owner${p.owners === 1 ? '' : 's'}</span></div></div>`).join('')}</div></div>
      </div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Owner subscriptions</h3><div class="sub">One subscription per owner · change a plan or status at any time</div></div></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Owner</th><th>Plan</th><th>Status</th><th class="right">Active hotels</th><th class="right">Monthly</th><th>Renews</th><th class="right">Outstanding</th><th></th></tr></thead><tbody>
        ${d.subscriptions.map((x) => `<tr><td><a class="n2" href="#/owners/${x.owner_id}">${esc(x.owner_name)}</a><span class="s">${esc(x.company)}${x.owner_active ? '' : ' · disabled'}</span></td>
          <td>${x.plan_name ? `<span class="n2">${esc(x.plan_name)}</span><span class="s">${esc(usd(x.price_per_hotel))} per hotel</span>` : '<span class="faint">-</span>'}</td><td>${subStatusPill(x.status)}${x.notes ? `<span class="s">${esc(x.notes)}</span>` : ''}</td>
          <td class="right num">${x.hotels}</td><td class="right num"><b>${esc(usd(x.monthly))}</b>${x.billed ? '' : '<span class="s">not billed</span>'}</td>
          <td class="num">${x.renews_on ? esc(fYmd(x.renews_on, { month: 'short', day: 'numeric', year: 'numeric' })) : '<span class="faint">-</span>'}</td>
          <td class="right num">${x.outstanding ? `<b>${esc(usd(x.outstanding))}</b>${x.overdue ? ` ${pill('late', 'Overdue')}` : ''}` : '<span class="faint">$0</span>'}</td>
          <td class="right"><button class="btn btn-sm" data-sub="${x.owner_id}">${icon('edit')}Change</button></td></tr>`).join('') || `<tr><td colspan="8">${emptyState('No owners yet', 'briefcase')}</td></tr>`}</tbody></table></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Invoices</h3><div class="sub">Due 15 days after issue</div></div>
        <div class="chips">${[['open', 'Unpaid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['void', 'Void'], ['all', 'All']].map(([k, l]) => `<button class="chip" data-inv="${k}" aria-pressed="${k === invFilter}">${l}</button>`).join('')}</div></div>
        <div class="table-wrap">${invs.length ? invoiceTable(invs) : emptyState(d.invoices.length ? 'No invoices match' : 'No invoices yet', 'card', d.invoices.length ? '' : `Select "Create this month's invoices" to bill every active owner.`)}</div></div>`;
    revenueChart(el, '#bl-chart', '#bl-toggle', d.revenue);
    $('#bl-gen').onclick = async () => { try { const r = await api('POST', '/api/billing/invoices/generate'); toast(r.created ? `${r.created} invoice${r.created > 1 ? 's' : ''} created` : 'Every active owner already has an invoice for this month'); draw(); } catch (e) { toast(e.message, 'error'); } };
    bindExport('bl-export', () => ({ name: 'owner_invoices', title: 'Owner invoices', headers: ['Invoice', 'Owner', 'Company', 'Plan', 'Hotels', 'Price per hotel', 'Period start', 'Period end', 'Amount', 'Status', 'Issued', 'Due', 'Paid on', 'Method', 'Reference'],
      rows: d.invoices.map((i) => [i.number, i.owner_name, i.company, i.plan_name, i.hotels, i.price_per_hotel, i.period_start, i.period_end, i.amount, i.overdue ? 'overdue' : i.status, i.issued_on, i.due_on, i.paid_on || '', i.method, i.reference]) }));
    $$('[data-inv]', el).forEach((c) => c.addEventListener('click', () => { invFilter = c.dataset.inv; draw(); }));
    $$('[data-plan]', el).forEach((b) => b.addEventListener('click', () => {
      const p = d.plans.find((x) => x.id === Number(b.dataset.plan));
      openModal({ title: `Edit ${p.name} plan`, sub: 'Price changes apply to invoices created from now on.',
        body: `<div class="form-grid"><div class="field"><label for="pl-price">Price per hotel / month (USD)</label><input class="input" id="pl-price" name="price" type="number" min="0" step="1" value="${p.price_monthly}" required></div>
          <div class="field"><label for="pl-max">Staff limit per hotel</label><input class="input" id="pl-max" name="max" type="number" min="1" value="${p.max_staff ?? ''}" placeholder="Unlimited"></div>
          <div class="field full"><label for="pl-desc">Description</label><input class="input" id="pl-desc" name="desc" maxlength="200" value="${esc(p.description)}"></div></div>`,
        onSubmit: async (f, close) => { await api('PUT', `/api/billing/plans/${p.id}`, { price_monthly: val(f, 'price'), max_staff: val(f, 'max'), description: val(f, 'desc') }); close(); toast('Plan updated'); draw(); } });
    }));
    $$('[data-sub]', el).forEach((b) => b.addEventListener('click', () => ownerSubModal(d.subscriptions.find((s) => s.owner_id === Number(b.dataset.sub)), d.plans, draw)));
    bindInvoiceActions(el, d.invoices, d.today, draw);
    setMeters(el);
  };
  await draw();
}

/* ============================================================ system health & backups (super admin) */
const fBytes = (n) => { if (!n) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024))); return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`; };
const fUptime = (s) => { const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
async function viewSystem(el) {
  const draw = async () => {
    const d = await api('GET', '/api/admin/health');
    const tz = S.settings.timezone;
    const st = { healthy: ['on_duty', 'All systems healthy', 'The application is running and the database answered its health check.'],
      degraded: ['on_break', 'Running with recent errors', 'The database is fine, but the server reported errors in the last hour or the last backup failed. See below.'],
      error: ['late', 'Database problem', 'The database did not answer its health check. Check the database service, then try again.'] }[d.status];
    const kv = (k, v) => `<div class="kv-row"><span>${k}</span><b>${v}</b></div>`;
    el.innerHTML = `
      ${pageHead({ title: 'System Health & Backups', sub: 'Application status, database health, storage, errors and backup copies.',
      actions: `<button class="btn" id="sy-refresh">${icon('refresh')}<span>Refresh</span></button><button class="btn btn-primary" id="sy-backup">${icon('database')}<span>Back up now</span></button>` })}
      <div class="health-banner ${d.status}">${pill(st[0], st[1])}<span class="grow">${st[2]}</span><span class="faint">Checked ${esc(fTime(new Date(), tz))}</span></div>
      <div class="tiles">
        ${tile('Uptime', fUptime(d.app.uptime_s), `Since ${fDateTime(d.app.started_at, tz)}`, 'good', 'activity')}
        ${tile('Database size', fBytes(d.database.size), `Health check ${d.database.integrity === 'ok' ? 'passed' : 'FAILED'} in ${d.database.check_ms} ms`, d.database.integrity === 'ok' ? null : 'critical', 'database')}
        ${tile('Backups', d.backups.length, d.storage.error ? 'Last backup check failed' : `${fBytes(d.storage.backups_size)} in ${esc(d.storage.location)}`, d.storage.error ? 'warning' : null, 'archive')}
        ${tile('Active sessions', d.security.active_sessions, `${d.security.failed_24h} failed sign-ins in 24h · ${d.security.locked_now} locked now`, d.security.locked_now ? 'warning' : null, 'lock')}
      </div>
      <div class="grid-2 even">
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('server', 'h-ic')}Application</h3></div></div><div class="card-pad kv-list">
          ${kv('Status', esc(st[1]))}${kv('Node.js', esc(d.app.node))}${kv('Platform', esc(d.app.platform))}${kv('Memory in use', `${fBytes(d.app.memory_rss)} <span class="faint">(heap ${fBytes(d.app.heap_used)})</span>`)}
          ${kv('Requests since start', d.app.requests.toLocaleString())}${kv('Started', esc(fDateTime(d.app.started_at, tz)))}</div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('database', 'h-ic')}Database</h3></div></div><div class="card-pad kv-list">
          ${kv('Health check', d.database.integrity === 'ok' ? pill('on_duty', 'OK') : pill('late', esc(d.database.integrity)))}${kv('Engine', esc(d.database.engine))}
          ${kv('Database size', fBytes(d.database.size))}${kv('Backup storage', esc(d.storage.location))}</div>
          <div class="table-wrap"><table class="table compact"><thead><tr><th>Table</th><th class="right">Rows</th></tr></thead><tbody>${d.database.tables.map((t) => `<tr><td><code>${esc(t.name)}</code></td><td class="right num">${t.rows.toLocaleString()}</td></tr>`).join('')}</tbody></table></div></div>
      </div>
      <div class="grid-2 even">
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('archive', 'h-ic')}Backups</h3><div class="sub">Automatic copies are made by the scheduled job (all from the last 2 days, then one a day for 30 days) · ${fBytes(d.storage.backups_size)} in total</div></div>
          <button class="btn btn-sm" data-backup="">${icon('download')}Download a fresh copy</button></div>
          ${d.backups.length ? `<div class="table-wrap"><table class="table compact"><thead><tr><th>Backup</th><th>Type</th><th class="right">Size</th><th></th></tr></thead><tbody>${d.backups.slice(0, 30).map((b) => `<tr><td><span class="n2">${esc(fDateTime(b.created_at, tz))}</span><span class="s mono-sm">${esc(b.name)}</span></td>
            <td>${esc(b.kind)}</td><td class="right num">${fBytes(b.size)}</td><td class="right"><button class="btn btn-sm btn-ghost" data-backup="${esc(b.name)}">${icon('download')}Download</button></td></tr>`).join('')}</tbody></table></div>`
    : emptyState('No backups yet', 'archive', 'Select "Back up now" to make the first one.')}
          ${d.storage.error ? `<p class="hint card-pad">${icon('alert')} Backup storage problem: ${esc(d.storage.error)}</p>` : ''}<p class="hint card-pad">${icon('alert')} Backups are encrypted with the site's secret key. Download one now and then and keep it somewhere else, and keep the secret key in a password manager: a backup cannot be opened without it.</p></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('alert', 'h-ic')}Recent errors</h3><div class="sub">The latest server errors (the newest 200 are kept)</div></div>${d.errors.length ? pill('late', `${d.errors.length}`) : pill('on_duty', 'None')}</div>
          ${d.errors.length ? `<ul class="feed">${d.errors.map((e) => `<li><span class="ic out">${icon('alert')}</span><div class="grow"><div class="what"><code>${esc(e.where)}</code></div><div class="when">${esc(fDateTime(e.at, tz))} · ${esc(e.message)}</div></div></li>`).join('')}</ul>` : emptyState('No errors', 'check', 'The server has not reported any errors.')}
          <div class="card-head"><h3>Security measures</h3></div>
          <ul class="sec-list pad">${[['lock', 'Passwords hashed with scrypt and a per-user salt'], ['key', `Sign-in sessions expire after ${S.settings.session_hours} hours`], ['shield', 'Managers see only their own property; employees only their own records'],
    ['alert', 'Sign-in locks for 15 minutes after 5 failed attempts for a username, or 40 from one address'], ['clock', 'Punch times come from the server clock, not the device'], ['pin', 'Punch-in and punch-out only during the shift and at the hotel; the position itself is not stored'], ['history', 'Every change and correction is recorded in the audit logs']]
    .map(([i, t]) => `<li>${icon(i)}<span>${esc(t)}</span></li>`).join('')}</ul></div>
      </div>`;
    $('#sy-refresh').onclick = () => draw().then(() => toast('Health refreshed'));
    $$('[data-backup]', el).forEach((b) => b.addEventListener('click', () => passwordModal({ title: 'Download a backup', submit: 'Download',
      sub: 'It holds the data of every hotel, so your password is needed again.', onSubmit: async (body) => { await downloadBackup(b.dataset.backup, body); toast('Backup downloaded'); if (!b.dataset.backup) await draw(); } })));
    $('#sy-backup').onclick = async () => { try { const r = await api('POST', '/api/admin/backups'); toast(`Backup saved: ${r.name}`); draw(); } catch (e) { toast(e.message, 'error'); } };
  };
  await draw();
}

/* ============================================================ employee portal */
// What a signed-in employee sees: only their own attendance, shifts, leave, documents and messages.
/** The signed-in person's photo, or their initials. */
const meAvatar = (size = '') => staffAvatar({ id: S.me.staff_id, name: S.me.name, has_photo: S.me.has_photo, photo_at: S.me.photo_at }, size);
const fMonthDay = (ymd) => fYmd(ymd, { month: 'short', day: 'numeric' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Saves a backup file; name '' makes a fresh one first. */
async function downloadBackup(name, body) {
  const res = await fetch('/api/admin/backups/download', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, name }) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `The download failed (${res.status})`);
  const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob());
  a.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || name || 'shiftdesk-backup.json.gz.enc';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function viewEmployeeHome(el) {
  const tz = S.me.timezone;
  let d; let loadedAt;
  const workedNow = () => (d.staff.shift?.workedMs || 0) + (d.staff.status === 'on_duty' ? Date.now() - loadedAt : 0);
  const actions = () => {
    const s = d.staff;
    const btn = (type, text) => `<button class="btn btn-lg ${EVENT[type].btn}" data-self="${type}">${icon(EVENT[type].icon)}${text}</button>`;
    if (s.status === 'off' && d.onLeaveToday) return `<div class="banner info">${icon('plane')}<span>You're on approved <b>${esc(d.onLeaveToday.type.toLowerCase())} leave</b> today. Enjoy your time off.</span></div>`;
    if (s.status === 'off') return checkInAction(s, btn('in', 'Punch in'));
    return (s.status === 'on_duty' ? btn('break_start', 'Take a break') : btn('break_end', 'End break')) + btn('out', 'Punch out');
  };
  const statusLine = () => {
    const s = d.staff;
    if (s.status === 'off') return s.last_at ? `Last activity ${esc(fDate(s.last_at, tz))}, ${esc(fTime(s.last_at, tz))}` : 'Nothing recorded yet';
    return `Punched in at ${esc(fTime(s.in_at, tz))}${s.in_property_id && s.in_property_id !== s.property_id ? ` at ${esc(s.in_property_name)}` : ''} · worked <b class="num" id="eh-worked"></b>`;
  };
  const docNote = () => {
    const x = d.documents; if (!x.missing && !x.rejected) return '';
    return `<div class="banner warn">${icon('note')}<span class="grow"><b>${x.rejected ? `${plural(x.rejected, 'document')} to upload again` : `${plural(x.missing, 'required document')} missing`}</b> · your manager needs ${x.rejected || x.missing > 1 ? 'them' : 'it'} for your record.</span><a class="btn btn-sm" href="#/documents">Open documents</a></div>`;
  };
  const draw = async () => {
    d = await api('GET', '/api/me/today'); loadedAt = Date.now();
    const s = d.staff; const next = d.nextShift;
    el.innerHTML = `
      ${pageHead({ eyebrow: esc(fDateLong(new Date(), tz)), title: `${greeting(tz)}, ${esc(firstName(S.me.name))}`, sub: `<b>${esc(s.position || 'Team member')}</b> at ${esc(S.me.property_name)}${s.department ? ` · ${esc(s.department)}` : ''}` })}
      ${docNote()}
      <div class="clock-hero">
        <div class="card hero-time"><div class="day" id="eh-day"></div><div class="big num" id="eh-time"></div>
          <div class="meta"><span>${icon('building')} ${esc(S.me.property_name)}</span><span>${icon('clock')} ${esc(tzShort(tz))}</span></div></div>
        <div class="card my-card"><div class="row">${meAvatar('lg')}<div class="grow"><h3>${esc(STATUS[s.status])}</h3><div class="hint">${statusLine()}</div></div>${pill(s.status)}</div>
          ${s.status === 'on_break' ? `<div class="break-live">${icon('coffee')}<span class="grow"><b>${esc(s.last_reason || 'Break')}</b> since ${esc(fTime(s.last_at, tz))} · ${breakInfo(s).limit} min allowed</span><span id="eh-break"></span></div>` : ''}
          <div class="actions">${actions()}</div></div>
      </div>
      <div class="tiles tiles-emp">
        ${tile("Today's shift", d.onLeaveToday ? 'On leave' : d.worksToday ? fShiftShort(s.shift_start, s.shift_end) : 'Day off', d.worksToday && s.split_start ? `and ${fShiftShort(s.split_start, s.split_end)}` : `You work ${daysLabel(s.work_days).replace('Every', 'every')}`, null, 'clock')}
        ${tile('Next shift', next ? (next.date === d.today ? 'Today' : next.date === addDays(d.today, 1) ? 'Tomorrow' : fYmd(next.date, { weekday: 'long' })) : '—', next ? `${fShiftShort(next.start, next.end)} · ${fMonthDay(next.date)}` : 'No shifts in the next two weeks', null, 'calendar')}
        ${tile('This week', fHours(d.weekHours), `${plural(d.weekShifts, 'shift')} since Monday, breaks not counted`, null, 'timer')}
        ${tile('Leave', d.leave.length ? fRange(d.leave[0].start_date, d.leave[0].end_date).replace(/, \d{4}$/, '') : 'None booked', d.leave.length ? `${d.leave[0].type} · ${d.leave[0].status === 'pending' ? 'waiting for your manager' : 'approved'}` : 'Apply under Leave', null, 'plane')}
      </div>
      <div class="grid-2 even">
        <div class="card"><div class="card-head"><div class="grow"><h3>Today</h3><div class="sub">Every time recorded for you today</div></div>${can('history_view') ? '<a class="btn btn-ghost btn-sm" href="#/attendance">All attendance</a>' : ''}</div>
          ${d.events.length ? `<ol class="timeline">${d.events.map((e) => `<li class="${e.type}"><span class="tl-dot">${icon(EVENT[e.type].icon)}</span><div><b>${esc(EVENT[e.type].label)}</b>${e.reason_type ? ` · ${esc(e.reason_type)}` : ''} <span class="num muted">${esc(fTime(e.at, tz))}</span>
            ${e.late_minutes ? pill('late', `${e.late_minutes}m late`) : ''}${e.note ? `<div class="s">“${esc(e.note)}”</div>` : ''}</div></li>`).join('')}</ol>` : emptyState('Nothing recorded yet today', 'clock')}</div>
        <div class="card"><div class="card-head"><div class="grow"><h3>${icon('bell', 'h-ic')}Notifications</h3></div><span data-note-count="emp"></span><a class="btn btn-ghost btn-sm" href="#/notifications">See all</a></div>
          <div data-note-panel="emp" data-limit="5"></div></div>
      </div>
      <div class="card"><div class="card-head"><div class="grow"><h3>${icon('check', 'h-ic')}My tasks</h3><div class="sub">${d.tasks.length ? `${plural(d.tasks.length, 'task')} to do` : 'From your manager'}</div></div><a class="btn btn-ghost btn-sm" href="#/tasks">All tasks</a></div>
        ${d.tasks.length ? `<div>${d.tasks.slice(0, 5).map(myTask).join('')}</div>` : emptyState('No open tasks', 'check')}</div>`;
    bindMyTasks(el, d.tasks, draw);
    $$('[data-self]', el).forEach((b) => b.addEventListener('click', () => selfPunchModal(b.dataset.self, d, async () => { await draw(); pollNotifications(); })));
    renderNotePanels(); tick();
  };
  const tick = () => {
    const t = $('#eh-time'); if (!t) return;
    const now = new Date(); const [time, half] = fTimeSec(now, tz).split(/\s/);
    t.innerHTML = `${esc(time)}<small>${esc(half || '')}</small>`; $('#eh-day').textContent = fDay(now, tz);
    if ($('#eh-worked')) $('#eh-worked').textContent = fDur(workedNow());
    if ($('#eh-break')) { const b = breakInfo(d.staff); $('#eh-break').innerHTML = pill(b.cls, b.text); }
  };
  await draw();
  every(1000, tick);
  // the manager may have recorded something in the meantime
  every(30000, () => { if (!$('.modal-backdrop') && !document.hidden) draw().catch(() => {}); });
}

function selfPunchModal(type, d, done) {
  const ev = EVENT[type]; const tz = S.me.timezone; const isBreak = type === 'break_start';
  const reasons = S.meta.breakReasons; const limits = S.settings.break_limits || {};
  let reason = reasons[0]; let loc;
  const worked = type === 'out' ? `<p class="hint">After punching out you can punch in again at your next shift.</p>` : '';
  openModal({
    title: ev.title, sub: `${esc(S.me.position || 'Team member')} · ${esc(S.me.property_name)}`,
    body: `<div class="stamp">${meAvatar('lg')}<div><div class="t" id="sp-time"></div><div class="d">${esc(fDateLong(new Date(), tz))} · ${esc(tzShort(tz))}</div></div></div>
      ${locationBox(type, d.staff)}
      ${type === 'in' && d.workplaces.length > 1 ? `<div class="field"><label for="sp-prop">Where are you working today?</label><select class="select" id="sp-prop" name="property_id">${d.workplaces.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}
      ${isBreak ? `<div class="field"><span class="label">Reason</span><div class="chips" role="radiogroup" aria-label="Reason">${reasons.map((r, i) => `<button type="button" class="chip" role="radio" aria-checked="${i === 0}" aria-pressed="${i === 0}" data-reason="${esc(r)}">${esc(r)} <span class="count">${limits[r] ?? 15}m</span></button>`).join('')}</div></div>` : ''}
      <div class="field"><label for="sp-note" id="sp-label">${isBreak ? 'Details' : 'Note'} (optional)</label><textarea class="textarea" id="sp-note" name="note" maxlength="300" placeholder="${{ in: 'e.g. Bus was delayed', out: 'e.g. Handed over to the evening shift', break_start: 'e.g. Lunch in the staff room', break_end: '' }[type]}"></textarea></div>${worked}`,
    submit: `${icon(ev.icon)}Confirm ${ev.title.toLowerCase()}`, submitClass: ev.btn,
    onOpen: (f) => {
      loc = locationCheck(f, d.workplaces.length > 1 ? 'at the hotel where you work today' : within(d.staff, S.me.property_name));
      const t = () => { $('#sp-time', f).textContent = fTimeSec(new Date(), tz); };
      t(); const iv = setInterval(() => (document.body.contains(f) ? t() : clearInterval(iv)), 1000);
      $$('[data-reason]', f).forEach((c) => c.addEventListener('click', () => {
        reason = c.dataset.reason;
        $$('[data-reason]', f).forEach((x) => { x.setAttribute('aria-checked', String(x === c)); x.setAttribute('aria-pressed', String(x === c)); });
        $('#sp-label', f).textContent = S.meta.noteRequired.includes(reason) ? 'Details (required)' : 'Details (optional)';
      }));
      setTimeout(() => $('[data-submit]', f)?.focus(), 40); // one tap to confirm, without opening the phone's keyboard
    },
    onSubmit: async (f, close) => {
      const location = await loc.get(); let r;
      try { r = await api('POST', '/api/me/punch', { type, note: val(f, 'note'), reason_type: isBreak ? reason : undefined, property_id: val(f, 'property_id') || undefined, location }); } catch (e) { loc.again(); throw e; }
      close(); toast(`${ev.label} at ${fTime(r.at, tz)}${r.late_minutes ? ` · ${r.late_minutes} min late` : ''}`); await done();
    },
  });
}

/* ---------- tasks: the manager assigns them, the employee marks them done ---------- */
const taskDue = (t) => (t.status === 'overdue' ? pill('late', `Overdue · ${fYmd(t.due_date)}`) : t.due_date ? `<span class="pill">${icon('calendar', 'pill-ic')}Due ${esc(fYmd(t.due_date))}</span>` : '');
const myTask = (t) => `<div class="task ${t.status}"><button type="button" class="t-check" data-task="${t.id}" aria-pressed="${t.status === 'done'}" aria-label="${t.status === 'done' ? 'Open again' : 'Mark done'}: ${esc(t.title)}" title="${t.status === 'done' ? 'Open again' : 'Mark done'}">${icon('check')}</button>
  <div class="grow"><div class="t-title">${esc(t.title)}</div>${t.details ? `<p class="t-text">${esc(t.details)}</p>` : ''}
    <p class="t-text">${t.status === 'done' ? `Done ${esc(timeAgo(t.done_at).toLowerCase())}${t.done_note ? ` · “${esc(t.done_note)}”` : ''}` : `From ${esc(t.created_by_name || 'your manager')}, ${esc(timeAgo(t.created_at).toLowerCase())}`}</p></div>
  <div class="row wrap row-end">${t.priority === 'high' && t.status !== 'done' ? pill('on_break', 'Important') : ''}${t.status === 'done' ? '' : taskDue(t)}</div></div>`;
function bindMyTasks(el, tasks, done) {
  $$('[data-task]', el).forEach((b) => b.addEventListener('click', () => {
    const t = tasks.find((x) => x.id === Number(b.dataset.task));
    if (t.status === 'done') { api('POST', `/api/me/tasks/${t.id}`, { done: false }).then(done).catch((e) => toast(e.message, 'error')); return; }
    openModal({
      title: 'Mark task as done', sub: esc(t.title), submit: `${icon('check')}Done`, submitClass: 'btn-in',
      body: '<div class="field"><label for="tk-note">Note for your manager (optional)</label><input class="input" id="tk-note" name="note" maxlength="300" placeholder="e.g. All rooms on floor 2 finished"></div>',
      onSubmit: async (f, close) => { await api('POST', `/api/me/tasks/${t.id}`, { done: true, note: val(f, 'note') }); close(); toast('Task done. Your manager can see it.'); pollNotifications(); await done(); },
    });
  }));
}
async function viewMyTasks(el) {
  const draw = async () => {
    const list = await api('GET', '/api/me/tasks'); const open = list.filter((t) => t.status !== 'done'); const done = list.filter((t) => t.status === 'done');
    el.innerHTML = `${pageHead({ title: 'My tasks', sub: 'Work your manager gave you. Tick a task when it is done.' })}
      <div class="card"><div class="card-head"><div class="grow"><h3>To do</h3><div class="sub">${open.length ? plural(open.length, 'task') : 'Nothing open'}</div></div></div>${open.length ? open.map(myTask).join('') : emptyState('No open tasks', 'check', 'New tasks appear here and in your notifications.')}</div>
      ${done.length ? `<div class="card card-gap"><div class="card-head"><h3>Done</h3></div>${done.map(myTask).join('')}</div>` : ''}`;
    bindMyTasks(el, list, draw);
  };
  await draw();
}
/** Manager: every task at the hotel. */
async function viewTasks(el) {
  let filter = 'open';
  const draw = async () => {
    const list = await api('GET', '/api/tasks'); const manage = can('tasks_manage');
    const is = { open: (t) => t.status !== 'done', overdue: (t) => t.status === 'overdue', done: (t) => t.status === 'done' };
    const shown = list.filter(is[filter]);
    el.innerHTML = `${pageHead({ title: 'Tasks', sub: 'Give work to your employees and see when it is done. They are notified straight away.', actions: manage ? `<button class="btn btn-primary" id="tk-new">${icon('plus')}<span>Assign task</span></button>` : '' })}
      <div class="toolbar"><div class="chips">${[['open', 'Open'], ['overdue', 'Overdue'], ['done', 'Done']].map(([k, l]) => `<button class="chip" data-f="${k}" aria-pressed="${k === filter}">${l}<span class="count">${list.filter(is[k]).length}</span></button>`).join('')}</div></div>
      <div class="card"><div class="table-wrap">${shown.length ? `<table class="table"><thead><tr><th>Task</th><th>Employee</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>
        ${shown.map((t) => `<tr><td><b>${esc(t.title)}</b>${t.priority === 'high' ? ` ${pill('on_break', 'Important')}` : ''}${t.details ? `<div class="hint">${esc(t.details)}</div>` : ''}</td>
          <td><a class="n" href="#/staff/${t.staff_id}">${esc(t.staff_name)}</a><div class="hint">${esc(t.position || '')}</div></td><td>${t.due_date ? esc(fYmd(t.due_date)) : '<span class="faint">-</span>'}</td>
          <td>${t.status === 'done' ? `${pill('on_duty', 'Done')}<div class="hint">${esc(timeAgo(t.done_at))}${t.done_note ? ` · “${esc(t.done_note)}”` : ''}</div>` : t.status === 'overdue' ? pill('late', 'Overdue') : '<span class="pill">Open</span>'}</td>
          <td class="right">${manage ? `<div class="row row-end">${t.status === 'done' ? '' : `<button class="btn btn-sm btn-ghost" data-edit="${t.id}" aria-label="Edit ${esc(t.title)}">${icon('edit')}</button>`}<button class="btn btn-sm btn-ghost" data-del="${t.id}" aria-label="Delete ${esc(t.title)}">${icon('trash')}</button></div>` : ''}</td></tr>`).join('')}</tbody></table>`
      : emptyState({ open: 'No open tasks', overdue: 'Nothing is overdue', done: 'No finished tasks in the last 60 days' }[filter], 'check', filter === 'open' && manage ? 'Select "Assign task" to give someone work.' : '')}</div></div>`;
    const find = (id) => list.find((t) => t.id === Number(id));
    $$('[data-f]', el).forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; draw(); }));
    $('#tk-new')?.addEventListener('click', () => taskModal(null, draw));
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => taskModal(find(b.dataset.edit), draw)));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => { const t = find(b.dataset.del); confirmModal('Delete this task?', `“${t.title}” for ${t.staff_name}.${t.status === 'done' ? '' : ' They are told it was cancelled.'}`, 'Delete', async () => { await api('DELETE', `/api/tasks/${t.id}`); toast('Task deleted'); await draw(); }); }));
  };
  await draw();
  every(30000, () => { if (!$('.modal-backdrop') && !document.hidden) draw().catch(() => {}); });
}
async function taskModal(t, done) {
  const team = t ? [] : (await api('GET', `/api/staff${qs({ property_id: S.me.property_id })}`)).filter((s) => s.account_role === 'employee' && s.account_active && !s.assigned_from);
  if (!t && !team.length) { toast('None of your employees has a sign-in yet. Create one on their staff page first.', 'error'); return; }
  openModal({
    title: t ? 'Edit task' : 'Assign task', sub: t ? `For ${esc(t.staff_name)}` : 'Each person gets their own copy to mark as done.',
    body: `<div class="form-grid"><div class="field full"><label for="tk-title">Task *</label><input class="input" id="tk-title" name="title" maxlength="120" required value="${esc(t?.title)}" placeholder="e.g. Deep-clean rooms 201 to 210"></div>
      <div class="field full"><label for="tk-details">Details</label><textarea class="textarea" id="tk-details" name="details" maxlength="1000" placeholder="Optional">${esc(t?.details)}</textarea></div>
      <div class="field"><label for="tk-due">Due date</label><input class="input" type="date" id="tk-due" name="due_date" value="${esc(t?.due_date)}"></div>
      <div class="field"><label for="tk-pr">Priority</label><select class="select" id="tk-pr" name="priority"><option value="normal">Normal</option><option value="high" ${t?.priority === 'high' ? 'selected' : ''}>Important</option></select></div>
      ${t ? '' : `<div class="field full"><span class="label">Who *</span><div class="pick-list">${team.map((s) => `<label class="check"><input type="checkbox" name="who" value="${s.id}"> ${esc(s.name)} <span class="faint">${esc(s.position || '')}</span></label>`).join('')}</div></div>`}</div>`,
    submit: t ? 'Save changes' : 'Assign task',
    onSubmit: async (f, close) => {
      const body = { title: val(f, 'title'), details: val(f, 'details'), due_date: val(f, 'due_date'), priority: val(f, 'priority') };
      if (!body.title) throw new Error('Describe the task');
      if (!t) { body.staff_ids = $$('input[name=who]:checked', f).map((c) => Number(c.value)); if (!body.staff_ids.length) throw new Error('Choose at least one person'); }
      await api(t ? 'PUT' : 'POST', t ? `/api/tasks/${t.id}` : '/api/tasks', body);
      close(); toast(t ? 'Task saved' : `Task given to ${body.staff_ids.length === 1 ? firstName(team.find((s) => s.id === body.staff_ids[0]).name) : `${body.staff_ids.length} people`}`); await done();
    },
  });
}

async function viewMyAttendance(el) {
  let days = 30;
  const draw = async () => {
    const d = await api('GET', `/api/me/history?days=${days}`);
    const s = d.staff; const tz = s.timezone; const st = d.stats;
    el.innerHTML = `
      ${pageHead({ title: 'My attendance', sub: 'Your hours, punctuality and every shift you worked. Is a time wrong? Ask your manager to correct it.' })}
      <div class="row wrap range-row"><div class="seg" role="group" aria-label="Period">${[7, 14, 30, 90].map((n) => `<button class="seg-btn" data-days="${n}" aria-pressed="${n === days}">${n} days</button>`).join('')}</div>
        <span class="grow hint">${esc(fMonthDay(d.from))} – ${esc(fYmd(d.to, { month: 'short', day: 'numeric', year: 'numeric' }))}</span>${exportButtons('ma-exp')}</div>
      <div class="tiles">
        ${tile('Hours worked', fHours(st.hours), `${plural(st.daysWorked, 'day')} · avg ${fHours(st.avgShift)} per shift`, null, 'timer')}
        ${tile('On-time rate', st.onTimeRate == null ? '—' : `${st.onTimeRate}%`, st.late ? `${plural(st.late, 'late arrival')} · ${st.lateMinutes} min total` : 'No late arrivals', null, 'check')}
        ${tile('Absences', st.absences, `of ${st.scheduledDays} scheduled days${st.leaveDays ? ` · ${st.leaveDays} on leave` : ''}`, st.absences ? 'critical' : null, st.absences ? null : 'calendar')}
        ${tile('Breaks', st.breaks, `${fHours(st.breakHours)} in total`, null, 'coffee')}
      </div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Hours per day</h3><div class="sub">Scheduled days with no hours are absences</div></div></div><div class="chart-box" id="ma-chart"></div></div>
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Shift history</h3><div class="sub">Punch-in, punch-out and breaks for every shift</div></div></div><div class="table-wrap">${historyTable(d, s, tz)}</div></div>`;
    profileChart($('#ma-chart', el), d, days);
    bindExport('ma-exp', () => historyExport(s.name, d, tz));
    $$('[data-days]', el).forEach((b) => b.addEventListener('click', () => { days = Number(b.dataset.days); S.observers.forEach((o) => o.disconnect()); S.observers = []; draw().catch((e) => toast(e.message, 'error')); }));
  };
  await draw();
}

async function viewMyShifts(el) {
  let week = '';
  const draw = async () => {
    const d = await api('GET', `/api/me/schedule${qs({ week })}`); week = d.start;
    const r = d.rows[0];
    const line = (x) => {
      const on = x.scheduled && x.leave?.status !== 'approved';
      const text = x.leave?.status === 'approved' ? `<b>${esc(x.leave.type)} leave</b>` : x.scheduled ? `<b>${esc(fSchedule(r, false))}</b>` : '<span class="faint">Day off</span>';
      const right = x.leave ? leavePill(x.leave.status) : x.hours ? `<span class="num">${fHours(x.hours)} worked</span>${x.late ? pill('late', `${x.late}m late`) : ''}` : on && x.date < d.today ? pill('late', 'Absent') : x.date === d.today ? '<span class="pill brand">Today</span>' : '';
      return `<li class="shift-day ${x.date === d.today ? 'is-today' : ''}"><span class="sd-date"><b>${esc(fYmd(x.date, { weekday: 'short' }))}</b><span>${esc(fMonthDay(x.date))}</span></span><span class="grow">${text}</span><span class="row wrap sd-right">${right}</span></li>`;
    };
    const shifts = r.days.filter((x) => x.scheduled && x.leave?.status !== 'approved').length;
    el.innerHTML = `
      ${pageHead({ title: 'My shifts', sub: 'Your weekly schedule, set by your manager.' })}
      <div class="toolbar"><div class="seg"><button class="seg-btn" id="ms-prev" aria-label="Previous week">${icon('back')}</button><button class="seg-btn" id="ms-now">This week</button><button class="seg-btn" id="ms-next" aria-label="Next week">${icon('chevron')}</button></div>
        <b>${esc(fRange(d.start, d.end))}</b><div class="grow"></div><span class="hint">${plural(shifts, 'shift')}</span></div>
      <div class="card"><ul class="shift-days">${r.days.map(line).join('')}</ul></div>`;
    $('#ms-prev').onclick = () => { week = addDays(week, -7); draw(); };
    $('#ms-next').onclick = () => { week = addDays(week, 7); draw(); };
    $('#ms-now').onclick = () => { week = ''; draw(); };
  };
  await draw();
}

async function viewMyLeave(el) {
  const draw = async () => {
    const all = await api('GET', '/api/me/leave');
    const year = ymdIn(new Date(), homeTz()).slice(0, 4);
    const daysOf = (st) => all.filter((l) => l.status === st && l.start_date.startsWith(year)).reduce((a, l) => a + dayCount(l.start_date, l.end_date), 0);
    const waiting = all.filter((l) => l.status === 'pending').length;
    el.innerHTML = `
      ${pageHead({ title: 'My leave', sub: 'Apply for time off. Your manager approves or rejects it, and you get a notification.', actions: can('leave_apply') ? `<button class="btn btn-primary" id="ml-new">${icon('plus')}<span>Apply for leave</span></button>` : '' })}
      ${can('leave_apply') ? '' : `<div class="banner info">${icon('plane')}<span>Ask your manager to record leave for you. Applying here is switched off at your hotel.</span></div>`}
      <div class="tiles tiles-3">
        ${tile('Waiting', waiting, waiting ? 'Your manager has not decided yet' : 'Nothing waiting', null, 'timer')}
        ${tile(`Approved in ${year}`, plural(daysOf('approved'), 'day'), 'All kinds of leave together', null, 'check')}
        ${tile(`Rejected in ${year}`, plural(daysOf('rejected'), 'day'), 'The reason is shown below', null, 'x')}
      </div>
      <div class="card"><div class="card-head"><h3>My applications</h3></div><div class="table-wrap">${all.length ? `<table class="table"><thead><tr><th>Dates</th><th>Type</th><th class="right">Days</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
        ${all.map((l) => `<tr><td><span class="n2">${esc(fRange(l.start_date, l.end_date))}</span></td><td>${esc(l.type)}</td><td class="right num">${dayCount(l.start_date, l.end_date)}</td>
          <td class="notes-cell">${esc(l.reason) || '<span class="faint">-</span>'}${l.decision_note ? `<div class="s">Manager: “${esc(l.decision_note)}”</div>` : ''}</td>
          <td>${leavePill(l.status)}<span class="s">${l.status === 'pending' ? `sent ${esc(timeAgo(l.created_at).toLowerCase())}` : l.decided_by_name ? `by ${esc(l.decided_by_name)}` : ''}</span></td>
          <td class="right">${l.status === 'pending' ? `<button class="btn btn-sm btn-ghost" data-cancel="${l.id}">Cancel request</button>` : ''}</td></tr>`).join('')}</tbody></table>` : emptyState('No leave yet', 'plane', can('leave_apply') ? 'Select "Apply for leave" to send your first application.' : '')}</div></div>`;
    $('#ml-new')?.addEventListener('click', () => applyLeaveModal(draw));
    $$('[data-cancel]', el).forEach((b) => b.addEventListener('click', () => confirmModal('Cancel this request?', 'Your manager will no longer see it as waiting.', 'Cancel request', async () => { await api('POST', `/api/me/leave/${b.dataset.cancel}/cancel`); toast('Request cancelled'); await draw(); })));
  };
  await draw();
}
function applyLeaveModal(done) {
  const today = ymdIn(new Date(), homeTz());
  openModal({
    title: 'Apply for leave', sub: 'Your manager sees this straight away.',
    body: `<div class="form-grid">
      <div class="field full"><label for="al-type">Type of leave</label><select class="select" id="al-type" name="type">${S.meta.leaveTypes.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label for="al-from">First day</label><input class="input" type="date" id="al-from" name="start_date" value="${addDays(today, 1)}" min="${addDays(today, -7)}" required></div>
      <div class="field"><label for="al-to">Last day</label><input class="input" type="date" id="al-to" name="end_date" value="${addDays(today, 1)}" min="${addDays(today, -7)}" required></div>
      <p class="hint full" id="al-days">1 day</p>
      <div class="field full"><label for="al-reason">Reason</label><textarea class="textarea" id="al-reason" name="reason" maxlength="500" required placeholder="e.g. Family wedding out of state"></textarea></div></div>`,
    submit: `${icon('plane')}Send to manager`,
    onOpen: (f) => {
      const sync = () => { const a = f.elements.start_date; const b = f.elements.end_date; if (b.value < a.value) b.value = a.value; $('#al-days', f).textContent = a.value && b.value ? plural(dayCount(a.value, b.value), 'day') : ''; };
      f.elements.start_date.addEventListener('change', sync); f.elements.end_date.addEventListener('change', sync);
    },
    onSubmit: async (f, close) => {
      await api('POST', '/api/me/leave', { type: val(f, 'type'), start_date: val(f, 'start_date'), end_date: val(f, 'end_date'), reason: val(f, 'reason') });
      close(); toast('Leave application sent to your manager'); await done();
    },
  });
}

/* ---------- documents: shared by the employee's page and the manager's staff page ---------- */
const docPill = (st) => ({ pending: pill('on_break', 'Waiting for check'), approved: pill('on_duty', 'Approved'), rejected: pill('late', 'Upload again') }[st] || '');
const docType = (key) => S.meta.documentTypes.find((t) => t.key === key) || { key, label: key };
const docExpiry = (doc) => {
  if (!doc.expires_on) return ''; const today = ymdIn(new Date(), homeTz()); const text = fYmd(doc.expires_on, { month: 'short', day: 'numeric', year: 'numeric' });
  return doc.expires_on < today ? ` · <span class="warn-text">expired ${esc(text)}</span>` : doc.expires_on <= addDays(today, 30) ? ` · <span class="warn-text">expires ${esc(text)}</span>` : ` · expires ${esc(text)}`;
};
const docOpenBtn = (doc) => (doc.mime === 'application/pdf'
  ? `<a class="btn btn-sm" href="/api/documents/${doc.id}/file" download="${esc(doc.file_name)}">${icon('download')}Download</a>`
  : `<button class="btn btn-sm" type="button" data-doc-view="${doc.id}" data-name="${esc(doc.file_name)}">${icon('eye')}View</button>`);
function bindDocView(root) {
  $$('[data-doc-view]', root).forEach((b) => b.addEventListener('click', () => openModal({
    title: b.dataset.name, wide: true, submit: '', cancel: 'Close',
    body: `<img class="doc-preview" src="/api/documents/${b.dataset.docView}/file" alt="${esc(b.dataset.name)}"><p><a class="btn btn-sm" href="/api/documents/${b.dataset.docView}/file" download="${esc(b.dataset.name)}">${icon('download')}Download</a></p>`,
  })));
}
async function viewMyDocuments(el) {
  const draw = async () => {
    const { documents } = await api('GET', '/api/me/documents');
    const required = S.meta.documentTypes.filter((t) => t.required);
    const have = required.filter((t) => documents.some((x) => x.type === t.key && x.status !== 'rejected')).length;
    const item = (t, doc) => `<li class="doc-item"><span class="dl-ic">${icon(doc ? 'note' : 'plus')}</span>
      <div class="grow"><b>${esc(t.label)}</b>${doc ? `<div class="s">${esc(doc.file_name)} · ${esc(fBytes(doc.size))} · uploaded ${esc(fDate(doc.created_at, homeTz()))}${docExpiry(doc)}</div>${doc.review_note ? `<div class="s ${doc.status === 'rejected' ? 'warn-text' : ''}">Manager: “${esc(doc.review_note)}”</div>` : ''}` : `<div class="s">${esc(t.hint)}</div>`}</div>
      ${doc ? docPill(doc.status) : t.required ? pill('late', 'Missing') : ''}
      <div class="row wrap doc-actions">${doc ? docOpenBtn(doc) : ''}${!doc || !t.multiple ? `<button class="btn btn-sm ${doc && doc.status !== 'rejected' ? '' : 'btn-primary'}" data-upload="${t.key}">${doc ? 'Replace' : 'Upload'}</button>` : ''}
        ${doc && doc.status !== 'approved' ? `<button class="btn btn-sm btn-ghost btn-icon" data-del="${doc.id}" aria-label="Delete ${esc(doc.file_name)}">${icon('trash')}</button>` : ''}</div></li>`;
    const extra = S.meta.documentTypes.filter((t) => !t.required);
    const extraItems = extra.flatMap((t) => documents.filter((x) => x.type === t.key).map((x) => item(t, x)));
    el.innerHTML = `
      ${pageHead({ title: 'My documents', sub: 'PDF, JPEG or PNG, up to 3 MB each. Only you and your hotel manager can open them.', actions: `<button class="btn btn-primary" id="md-new">${icon('plus')}<span>Upload document</span></button>` })}
      <div class="card"><div class="card-head"><div class="grow"><h3>Required documents</h3><div class="sub">${have} of ${required.length} handed in</div></div><span class="meter doc-meter"><span class="meter-fill" data-w="${Math.round((have / required.length) * 100)}"></span></span></div>
        <ul class="doc-list">${required.map((t) => item(t, documents.find((x) => x.type === t.key))).join('')}</ul></div>
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Certificates and other documents</h3><div class="sub">Add as many as you need</div></div></div>
        ${extraItems.length ? `<ul class="doc-list">${extraItems.join('')}</ul>` : emptyState('None added', 'note', 'For example a food handler card or a first aid certificate.')}</div>`;
    setMeters(el); bindDocView(el);
    $('#md-new').onclick = () => uploadDocumentModal(null, documents, draw);
    $$('[data-upload]', el).forEach((b) => b.addEventListener('click', () => uploadDocumentModal(b.dataset.upload, documents, draw)));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => confirmModal('Delete this document?', 'The file is removed for you and your manager.', 'Delete', async () => { await api('DELETE', `/api/me/documents/${b.dataset.del}`); toast('Document deleted'); await draw(); pollNotifications(); })));
  };
  await draw();
}
/** Reads a chosen file as a data: URL. Large photos (phone cameras) are made smaller so they fit the limit. */
function readDocumentFile(file) {
  const read = () => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('That file could not be read')); r.readAsDataURL(file); });
  const isImage = /^image\/(jpeg|png|webp)$/.test(file.type);
  if (!isImage && file.type !== 'application/pdf') return Promise.reject(new Error('Choose a PDF, JPEG or PNG file'));
  if (!isImage || (file.size <= 1_500_000 && file.type !== 'image/webp')) {
    return file.size > S.meta.maxDocumentBytes ? Promise.reject(new Error('This file is too large. The limit is 3 MB.')) : read();
  }
  if (file.size > 25 * 1024 * 1024) return Promise.reject(new Error('That picture is too large (max 25 MB)'));
  return read().then((url) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('That picture could not be read'));
    img.onload = () => {
      const k = Math.min(1, 2200 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.src = url;
  }));
}
function uploadDocumentModal(type, documents, done) {
  const types = S.meta.documentTypes;
  const first = type || (types.find((t) => t.required && !documents.some((x) => x.type === t.key)) || types.find((t) => t.multiple)).key;
  openModal({
    title: type ? `Upload: ${docType(type).label}` : 'Upload a document', sub: 'Your manager checks it and you get a notification.',
    body: `<div class="field ${type ? 'hidden' : ''}"><label for="du-type">Kind of document</label><select class="select" id="du-type" name="type">${types.map((t) => `<option value="${t.key}" ${t.key === first ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
      <div class="field"><label for="du-file">File</label><input class="input file-input" type="file" id="du-file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" required><span class="hint" id="du-hint"></span></div>
      <div class="field" id="du-exp-wrap"><label for="du-exp">Expiry date (if it has one)</label><input class="input" type="date" id="du-exp" name="expires_on" min="${ymdIn(new Date(), homeTz())}"></div>
      <p class="hint hidden" id="du-replace">${icon('refresh')} This replaces the one you uploaded before, and your manager checks the new one.</p>`,
    submit: 'Upload',
    onOpen: (f) => {
      const sync = () => { const t = docType(f.elements.type.value); $('#du-hint', f).textContent = `${t.hint}. A clear photo is fine.`; $('#du-exp-wrap', f).classList.toggle('hidden', !t.expires);
        $('#du-replace', f).classList.toggle('hidden', t.multiple || !documents.some((x) => x.type === t.key)); };
      f.elements.type.addEventListener('change', sync); sync();
    },
    onSubmit: async (f, close) => {
      const file = f.elements.file.files[0]; if (!file) throw new Error('Choose a file first');
      const t = docType(f.elements.type.value);
      await api('POST', '/api/me/documents', { type: t.key, data: await readDocumentFile(file), file_name: file.name, expires_on: t.expires ? val(f, 'expires_on') : '' });
      close(); toast('Document uploaded'); await done(); pollNotifications();
    },
  });
}

async function viewMyNotifications(el) {
  const draw = async () => {
    const { alerts, messages } = await api('GET', '/api/me/notifications');
    const unread = messages.filter((m) => !m.read);
    const row = (n) => `<li class="note-item ${n.severity} ${n.read ? 'is-read' : ''}"><span class="note-ic">${icon(NOTE_ICON[n.type] || 'bell')}</span>
      <a class="note-body" href="${esc(n.link || '#/notifications')}" ${n.id.startsWith('n:') ? `data-open-note="${esc(n.id)}"` : ''}><span class="note-title">${esc(n.title)}</span>${n.message ? `<span class="note-msg">${esc(n.message)}</span>` : ''}<span class="note-meta">${esc(timeAgo(n.at))}</span></a>
      ${n.read === false ? `<button class="btn btn-ghost btn-sm" data-read="${esc(n.id)}">Mark as read</button>` : ''}</li>`;
    el.innerHTML = `
      ${pageHead({ title: 'Notifications', sub: 'What needs your attention, and messages about your leave, documents, shifts and attendance.', actions: unread.length ? `<button class="btn" id="mn-all">${icon('check')}<span>Mark all as read</span></button>` : '' })}
      ${alerts.length ? `<div class="card"><div class="card-head"><div class="grow"><h3>Needs attention</h3><div class="sub">These disappear by themselves once done</div></div></div><ul class="note-list">${alerts.map(row).join('')}</ul></div>` : ''}
      <div class="card ${alerts.length ? 'card-gap' : ''}"><div class="card-head"><div class="grow"><h3>Messages</h3><div class="sub">${unread.length ? `${unread.length} unread` : 'All read'}</div></div></div>
        ${messages.length ? `<ul class="note-list">${messages.map(row).join('')}</ul>` : emptyState('No messages yet', 'bell', 'You hear here when your manager decides on leave, checks a document or changes your shift.')}</div>`;
    const read = async (ids) => { try { await markRead(ids); await draw(); } catch (e) { toast(e.message, 'error'); } };
    $('#mn-all')?.addEventListener('click', () => read(unread.map((m) => m.id)));
    $$('[data-read]', el).forEach((b) => b.addEventListener('click', () => read([b.dataset.read])));
    $$('[data-open-note]', el).forEach((a) => a.addEventListener('click', () => { markRead([a.dataset.openNote]).catch(() => {}); }));
  };
  await draw();
}

/* ---------- employee profile: photo, contact details and emergency contact (part of My Profile) ---------- */
function employeeProfileCards(d) {
  const me = S.me; const none = '<span class="faint">Not provided</span>';
  const row = (ic, k, v) => `<div class="dl-row"><span class="dl-ic">${icon(ic)}</span><div><dt>${k}</dt><dd>${v}</dd></div></div>`;
  const mgr = S.props[0]?.managers; const desk = S.props[0]?.phone;
  return `<div class="card profile-card"><div class="pc-head">${meAvatar('xl')}<div class="grow"><h3>${esc(me.name)}</h3><span class="role-chip employee">${esc(d.position || 'Employee')}</span>
        <div class="row wrap photo-btns"><label class="btn btn-sm" for="ep-photo">${icon('user')}${me.has_photo ? 'Change photo' : 'Add photo'}</label><input class="sr-only" type="file" id="ep-photo" accept="image/jpeg,image/png,image/webp">
          ${me.has_photo ? `<button class="btn btn-sm btn-ghost" id="ep-photo-rm">${icon('trash')}Remove</button>` : ''}</div></div></div>
      <dl class="dl">
        ${row('key', 'Username (for signing in)', `<code class="mono-sm">${esc(me.username)}</code> <button class="btn btn-sm btn-ghost" data-copy="${esc(me.username)}">${icon('copy')}Copy</button>`)}
        ${row('id', 'Employee ID', esc(empId(d.id)))}
        ${row('building', 'Hotel', `${d.workplaces.map((w) => esc(w.name)).join('<br>')}${d.department ? `<br><span class="faint">${esc(d.department)} department</span>` : ''}`)}
        ${row('clock', 'Schedule', `${esc(fSchedule(d, false))}<br><span class="faint">${esc(daysLabel(d.work_days))}</span>`)}
        ${row('calendar', 'Employment', `${empStatusPill(d.employment_status)}${d.hire_date ? ` <span class="faint">since ${esc(fYmd(d.hire_date, { month: 'long', day: 'numeric', year: 'numeric' }))}</span>` : ''}`)}
        ${row('user', 'Your manager', `${esc(mgr || '-')}${desk ? `<br><a href="tel:${esc(desk.replace(/[^\d+]/g, ''))}">${esc(desk)}</a> <span class="faint">(front desk)</span>` : ''}`)}
      </dl><div class="card-pad row wrap"><button class="btn" id="mp-pw">${icon('key')}Change password</button><a class="btn" href="#/documents">${icon('note')}My documents</a></div></div>
    <div class="card"><div class="card-head"><div class="grow"><h3>${icon('phone', 'h-ic')}Contact details</h3><div class="sub">Your manager uses these to reach you</div></div><button class="btn btn-sm" id="ep-edit">${icon('edit')}Edit</button></div>
      <dl class="dl">${row('phone', 'Phone', d.phone ? esc(d.phone) : none)}${row('mail', 'Email', d.email ? esc(d.email) : none)}${row('pin', 'Home address', d.address ? esc(d.address) : none)}
        ${row('heart', 'Emergency contact', d.emergency_name || d.emergency_phone ? `${esc(d.emergency_name)}${d.emergency_phone ? `<br>${esc(d.emergency_phone)}` : ''}` : none)}</dl></div>`;
}
function bindEmployeeProfile(el, d) {
  const savePhoto = async (data) => { try { S.me = (await api('PUT', '/api/me/photo', { data })).user; toast(data ? 'Photo saved' : 'Photo removed'); router(); } catch (e) { toast(e.message, 'error'); } };
  $('#ep-photo', el).addEventListener('change', async (e) => { const file = e.target.files[0]; if (!file) return; try { await savePhoto(await resizePhoto(file)); } catch (err) { toast(err.message, 'error'); } });
  $('#ep-photo-rm', el)?.addEventListener('click', () => confirmModal('Remove your photo?', 'Your initials are shown instead.', 'Remove', () => savePhoto(null)));
  $('#ep-edit', el).onclick = () => openModal({
    title: 'Edit contact details', sub: 'Name, job title and schedule are kept by your manager.',
    body: `<div class="form-grid"><div class="field"><label for="ec-phone">Phone *</label><input class="input" id="ec-phone" name="phone" type="tel" maxlength="25" autocomplete="tel" required value="${esc(d.phone)}" placeholder="(305) 555-0123"></div>
      <div class="field"><label for="ec-email">Email</label><input class="input" id="ec-email" name="email" type="email" maxlength="120" autocomplete="email" value="${esc(d.email)}"></div>
      <div class="field full"><label for="ec-addr">Home address</label><input class="input" id="ec-addr" name="address" maxlength="160" autocomplete="street-address" value="${esc(d.address)}"></div></div>
      <div class="form-section">Emergency contact</div>
      <div class="form-grid"><div class="field"><label for="ec-en">Name and relation</label><input class="input" id="ec-en" name="emergency_name" maxlength="100" value="${esc(d.emergency_name)}" placeholder="Maria Lopez (Mother)"></div>
      <div class="field"><label for="ec-ep">Phone</label><input class="input" id="ec-ep" name="emergency_phone" type="tel" maxlength="25" value="${esc(d.emergency_phone)}"></div></div>`,
    onSubmit: async (f, close) => {
      const r = await api('PUT', '/api/me/details', Object.fromEntries(['phone', 'email', 'address', 'emergency_name', 'emergency_phone'].map((k) => [k, val(f, k)])));
      S.me = r.user; close(); toast('Contact details saved'); router();
    },
  });
}

/* ---------- manager: an employee's sign-in and documents, on their staff page ---------- */
function accountCard(s) {
  const has = s.account_role === 'employee';
  return `<div class="card"><div class="card-head"><div class="grow"><h3>${icon('key', 'h-ic')}Employee sign-in</h3><div class="sub">${has ? 'For their own attendance, leave and documents' : 'No sign-in yet'}</div></div>${has ? (s.account_active ? pill('on_duty', 'On') : '<span class="pill inactive">Off</span>') : ''}</div>
    <div class="card-pad sec-stack">${has ? `<div><code class="mono-sm">${esc(s.username)}</code><p class="hint">Last signed in: ${esc(timeAgo(s.account_last_login).toLowerCase())} · 2-step verification ${s.account_2fa ? 'on' : 'off'}</p></div>
      <div class="row wrap"><button class="btn btn-sm" data-acc="reset">${icon('key')}Reset password</button>${s.account_2fa ? `<button class="btn btn-sm" data-acc="2fa">${icon('phone')}Reset 2-step</button>` : ''}
        <button class="btn btn-sm ${s.account_active ? 'btn-ghost' : ''}" data-acc="toggle">${s.account_active ? 'Turn access off' : 'Turn access on'}</button></div>`
    : s.active ? `<p class="hint">With a sign-in, ${esc(firstName(s.name))} can punch in and out, see their hours, apply for leave and hand in documents.</p><div><button class="btn btn-primary btn-sm" data-acc="create">${icon('plus')}Create sign-in</button></div>` : '<p class="hint">Make this person active first.</p>'}</div></div>`;
}
function bindAccountCard(root, s, done) {
  const url = `/api/staff/${s.id}/account`;
  const password = (title, sub, submit, send) => openModal({
    title, sub, submit,
    body: `<div class="field"><label for="ac-pw">Temporary password</label><div class="input-group"><input class="input num" id="ac-pw" name="password" value="${esc(genPassword())}" required><button type="button" class="btn" id="ac-gen">${icon('refresh')}New</button></div>
      <span class="hint">They choose their own password when they first sign in.</span></div>`,
    onOpen: (f) => { $('#ac-gen', f).onclick = () => { f.elements.password.value = genPassword(); }; },
    onSubmit: async (f, close) => { const pw = f.elements.password.value; const username = await send(pw); close(); await done(); credentialsModal(s.name, username, pw); },
  });
  $$('[data-acc]', root).forEach((b) => b.addEventListener('click', () => {
    const name = firstName(s.name);
    if (b.dataset.acc === 'create') password(`Sign-in for ${s.name}`, `Username: <code>${esc(usernamePreview(s.name, 'employee', s.property_name))}</code> (a number is added if it is taken)`, 'Create sign-in', async (pw) => (await api('POST', url, { password: pw })).username);
    if (b.dataset.acc === 'reset') password(`Reset password - ${s.name}`, 'They are signed out everywhere.', 'Reset password', async (pw) => { await api('PUT', url, { password: pw }); return s.username; });
    if (b.dataset.acc === '2fa') confirmModal('Reset 2-step verification?', `Only do this if ${name} lost or changed their phone and you are sure it is them. They can then sign in with just their password and set it up again.`, 'Reset 2-step', async () => { await api('PUT', url, { reset_2fa: true }); toast('2-step verification reset'); await done(); });
    if (b.dataset.acc === 'toggle') {
      if (!s.account_active) api('PUT', url, { active: true }).then(() => { toast(`${name} can sign in again`); return done(); }).catch((e) => toast(e.message, 'error'));
      else confirmModal('Turn access off?', `${name} is signed out now and cannot sign in. Their staff record and history stay.`, 'Turn access off', async () => { await api('PUT', url, { active: false }); toast('Access turned off'); await done(); });
    }
  }));
}
async function staffDocuments(box, s) {
  const draw = async () => {
    const { documents, missing } = await api('GET', `/api/staff/${s.id}/documents`);
    box.innerHTML = `<div class="card-head"><div class="grow"><h3>${icon('note', 'h-ic')}Documents</h3><div class="sub">${missing.length ? `Missing: ${esc(missing.map((k) => docType(k).label).join(', '))}` : 'All required documents handed in'}</div></div></div>
      ${documents.length ? `<ul class="doc-list compact">${documents.map((x) => `<li class="doc-item"><div class="grow"><b>${esc(docType(x.type).label)}</b><div class="s">${esc(fDate(x.created_at, s.timezone))}${docExpiry(x)}</div>${x.review_note ? `<div class="s">“${esc(x.review_note)}”</div>` : ''}</div>${docPill(x.status)}
        <div class="row wrap doc-actions">${docOpenBtn(x)}${x.status !== 'approved' ? `<button class="btn btn-sm btn-in" data-doc-ok="${x.id}">${icon('check')}Approve</button>` : ''}${x.status !== 'rejected' ? `<button class="btn btn-sm btn-ghost" data-doc-no="${x.id}">Reject</button>` : ''}</div></li>`).join('')}</ul>`
    : emptyState('Nothing handed in yet', 'note', s.account_role === 'employee' ? 'They upload documents under My documents.' : 'Create a sign-in so they can upload documents.')}`;
    bindDocView(box);
    const review = async (id, body) => { await api('POST', `/api/documents/${id}/review`, body); toast(body.decision === 'approved' ? 'Document approved' : 'Document rejected'); await draw(); pollNotifications(); };
    $$('[data-doc-ok]', box).forEach((b) => b.addEventListener('click', () => review(b.dataset.docOk, { decision: 'approved' }).catch((e) => toast(e.message, 'error'))));
    $$('[data-doc-no]', box).forEach((b) => b.addEventListener('click', () => openModal({
      title: 'Reject document', submit: 'Reject', submitClass: 'btn-danger',
      body: `<div class="field"><label for="dr-note">What is wrong with it? ${esc(firstName(s.name))} sees this.</label><textarea class="textarea" id="dr-note" name="note" maxlength="300" required placeholder="e.g. The photo is blurred, please take a new one"></textarea></div>`,
      onSubmit: async (f, close) => { await review(b.dataset.docNo, { decision: 'rejected', note: val(f, 'note') }); close(); },
    })));
  };
  try { await draw(); } catch (e) { box.innerHTML = emptyState(e.message, 'alert'); }
}

/* ============================================================ responsive tables */
// On small screens tables render as stacked cards; each cell shows its column
// name via data-label, copied here from the table's <th> elements.
function labelTables(root = document) {
  $$('table.table', root).forEach((t) => {
    const heads = $$('thead th', t).map((th) => th.textContent.trim());
    $$('tbody tr', t).forEach((tr) => [...tr.children].forEach((td, i) => {
      if (td.hasAttribute('data-label')) return;
      td.setAttribute('data-label', heads[i] || '');
      if (i > 0 && heads[i] && td.childNodes.length > 1) {
        const v = document.createElement('div');
        v.className = 'td-v';
        v.append(...td.childNodes);
        td.append(v);
      }
    }));
  });
}
new MutationObserver(() => { labelTables(); setMeters(); }).observe(document.getElementById('app'), { childList: true, subtree: true });

/* ============================================================ boot */
router();

/* ============================================================ payroll */
// Manager: their employees' pay. Owner: their managers' pay, and everything at their hotels. Super admin: view only.
// Employee and manager: "My pay" (rates, this month so far, statements to check with a review request, salary slips, bank account).
const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0);
const hrsOf = (min) => `${(Math.round(((min || 0) / 60) * 100) / 100).toLocaleString('en-US')} h`;
// Pay periods: 2026-11 (a month), 2026-11-H1 / -H2 (1st-15th, 16th-end), 2026-11-01w (a week), 2026-11-01b (two weeks).
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = MONTHS_LONG.map((m) => m.slice(0, 3));
function periodRange(p) {
  const s = String(p || ''); const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); const two = (n) => String(n).padStart(2, '0');
  let m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) return { monthly: true, first: `${s}-01`, last: `${s}-${two(dim(+m[1], +m[2]))}` };
  m = /^((\d{4})-(\d{2}))-H([12])$/.exec(s);
  if (m) return { first: `${m[1]}-${m[4] === '1' ? '01' : '16'}`, last: `${m[1]}-${m[4] === '1' ? '15' : two(dim(+m[2], +m[3]))}` };
  m = /^(\d{4}-\d{2}-\d{2})([wb])$/.exec(s);
  if (m) { const d = new Date(`${m[1]}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + (m[2] === 'w' ? 6 : 13)); return { first: m[1], last: d.toISOString().slice(0, 10) }; }
  return null;
}
/** A month or pay period in words: "November 2026", "Nov 1 – 15, 2026", "Oct 26 – Nov 8, 2026". */
function monthText(p) {
  const r = periodRange(p);
  if (!r) return String(p || '');
  const [y1, m1, d1] = r.first.split('-').map(Number); const [y2, m2, d2] = r.last.split('-').map(Number);
  if (r.monthly) return `${MONTHS_LONG[m1 - 1]} ${y1}`;
  if (y1 !== y2) return `${MONTHS_SHORT[m1 - 1]} ${d1}, ${y1} – ${MONTHS_SHORT[m2 - 1]} ${d2}, ${y2}`;
  if (m1 !== m2) return `${MONTHS_SHORT[m1 - 1]} ${d1} – ${MONTHS_SHORT[m2 - 1]} ${d2}, ${y1}`;
  return `${MONTHS_SHORT[m1 - 1]} ${d1} – ${d2}, ${y1}`;
}
const monthOf = (d = new Date()) => ymdIn(d, homeTz()).slice(0, 7);
const prevMonth = (p) => { const [y, m] = p.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const GROUP_LABEL = { employee: 'Employees', manager: 'Managers' };
const RUN_PILL = { draft: () => pill('', 'Draft'), review: () => pill('on_break', 'In review'), approved: () => pill('on_duty', 'Authorized') };
const runPill = (r) => (r.status === 'approved' && r.paid_at ? pill('on_duty', 'Paid') : RUN_PILL[r.status]?.() ?? '');
const PAYOUT_PILL = { awaiting_authorization: ['on_break', 'Waiting for authorization'], processing: ['on_break', 'On its way'], processed: ['on_duty', 'Paid'],
  failed: ['late', 'Failed'], reversed: ['late', 'Returned by bank'], cancelled: ['inactive', 'Cancelled'] };
const payoutPill = (st, scheduled) => (st === 'processing' && scheduled ? pill('on_break', `Scheduled for ${fYmd(scheduled)}`) : st ? pill(...(PAYOUT_PILL[st] || ['', st])) : '<span class="faint">-</span>');
const REVIEW_PILL = { none: ['', 'No request yet'], requested: ['on_break', 'Review requested'], approved: ['on_duty', 'Approved'], returned: ['late', 'Returned for correction'] };
const reviewPill = (s) => (s.status === 'draft' ? pill('', 'Draft') : s.open_question && s.review !== 'returned' ? pill('late', 'Question to answer') : pill(...(REVIEW_PILL[s.review] || ['', s.review])));
const ACCOUNT_PILL = { verified: ['on_duty', 'Ready'], verifying: ['on_break', 'Being checked'], unverified: ['on_break', 'Not finished'], failed: ['late', 'Failed check'] };
const accountPill = (a) => (a?.needs_owner && a.status === 'verified' ? pill('on_break', 'Waiting for the owner') : a ? pill(...(ACCOUNT_PILL[a.status || a] || ['', a.status || a])) : pill('late', 'No account'));
const ITEM_KINDS = { earning: [['allowance', 'Allowance'], ['bonus', 'Bonus'], ['incentive', 'Incentive'], ['other_earning', 'Other earning']],
  deduction: [['advance', 'Advance repayment'], ['tax', 'Tax withholding'], ['benefit', 'Benefit (e.g. insurance)'], ['other_deduction', 'Other deduction']] };
/** Worked on a day without an hourly rate: never approved in bulk. */
const noRate = (s) => s.warnings.some((w) => w.code === 'no_rate');
const peopleText = (n) => (n === 1 ? '1 person' : `${n} people`);
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const RUN_STATUS_TEXT = { draft: 'draft', review: 'in review', approved: 'authorized' };
/** A state's pay frequency rule, as a warning box. */
const scheduleWarning = (x, what = '') => (x ? `<div class="note-box">${icon('alert')}<div><b>${esc(x.state_name || x.state)} asks for ${esc(x.required_text.toLowerCase())} pay${what ? ` for ${what}` : ''}</b>
  <div class="hint">${esc(x.note || '')} Source: ${esc(x.source || 'US Department of Labor')}. Check current state law.</div></div></div>` : '');
/** Links to the files attached to a dispute. */
const fileLinks = (files) => (files?.length ? `<div class="file-links">${files.map((f) => `<a href="/api/payroll/dispute-files/${f.id}" title="Download ${esc(f.name)}">${icon('note')}<span>${esc(f.name)}</span></a>`).join('')}</div>` : '');
/** Reads a chosen file as a data: URL (PDF, JPEG or PNG up to the document limit). */
function readUploadFile(file) {
  if (!file) return Promise.resolve(null);
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) return Promise.reject(new Error('Choose a PDF, JPEG or PNG file'));
  if (file.size > S.meta.maxDocumentBytes) return Promise.reject(new Error('This file is too large. The limit is 3 MB.'));
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve({ name: file.name, data: r.result }); r.onerror = () => reject(new Error('That file could not be read')); r.readAsDataURL(file); });
}

/** Asks for the password (and the 2-step code, when it is on) before money moves or pay details change. */
function passwordModal({ title, sub, submit, danger = false, extra = '', onSubmit }) {
  openModal({ title, sub, submit, submitClass: danger ? 'btn-danger' : 'btn-primary',
    body: `${extra}<div class="form-grid"><div class="field full"><label for="pw-pass">Your password *</label><input class="input" type="password" id="pw-pass" name="password" autocomplete="current-password" required></div>
      ${S.me.two_factor ? '<div class="field full"><label for="pw-code">Code from your authenticator app *</label><input class="input" id="pw-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></div>' : ''}</div>`,
    onSubmit: async (f, close) => {
      const body = { password: f.elements.password.value, code: val(f, 'code') };
      if (!body.password) throw new Error('Enter your password');
      await onSubmit(body, f); close();
    } });
}
const testModeNote = (cfg) => (cfg ? `<div class="note-box">${icon('alert')}<div><b>Test mode: ${esc(cfg.label)}</b><div class="hint">${cfg.ready ? 'No real money moves.' : esc(cfg.problem)}${cfg.taxes ? ' Taxes are estimates: do not use them to pay real people.' : ' This provider does not calculate taxes: enter tax lines by hand.'}${cfg.provider === 'demo' ? ' Demo bank accounts: ending 9999 fails the bank check, 0000 makes a payment fail, 1111 makes it bounce back.' : ''}</div></div></div>` : '');

/** Form W-4 details in a few words, and the form to change them. d: { tax_profile, filing, in_nyc }. */
const taxText = (t) => (t ? `${esc(t.filing_text)}${t.exempt ? ' · exempt from federal income tax' : ''}${t.two_jobs ? ' · two jobs or spouse works' : ''}${t.dependents ? ` · ${money(t.dependents)} dependents credit` : ''}${t.extra ? ` · ${money(t.extra)} extra each pay period` : ''}${t.nyc_resident ? ' · lives in New York City' : ''}` : 'Not given yet: federal tax is withheld as single');
function taxModal({ title, sub, d, url, done }) {
  const t = d.tax_profile || {};
  const amount = (name, label, v) => `<div class="field"><label for="tx-${name}">${label}</label><input class="input" id="tx-${name}" name="${name}" type="number" min="0" step="0.01" inputmode="decimal" value="${v || ''}" placeholder="0.00"></div>`;
  const check = (name, label, on) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}> ${label}</label>`;
  openModal({ title, sub, submit: 'Save tax details',
    body: `<div class="form-grid"><div class="field full"><label for="tx-status">Step 1c: filing status *</label><select class="select" id="tx-status" name="filing_status">${Object.entries(d.filing).map(([k, l]) => `<option value="${k}" ${t.filing_status === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <div class="field full">${check('two_jobs', 'Step 2c: two jobs in total, or married filing jointly and the spouse also works', t.two_jobs)}</div>
      ${amount('dependents', 'Step 3: dependents and credits ($ a year)', t.dependents)}${amount('other_income', 'Step 4a: other income ($ a year)', t.other_income)}
      ${amount('deductions', 'Step 4b: deductions ($ a year)', t.deductions)}${amount('extra', 'Step 4c: extra withholding ($ each pay period)', t.extra)}
      <div class="field full">${check('exempt', 'Exempt from federal income tax withholding', t.exempt)}${d.in_nyc ? check('nyc_resident', 'Lives in New York City (city income tax)', t.nyc_resident) : ''}</div></div>
      <p class="hint">Copy these from the signed Form W-4. Never enter a Social Security number here. Used from the next calculation.</p>`,
    onSubmit: async (f, close) => {
      const e = f.elements;
      await api('PUT', url, { filing_status: e.filing_status.value, two_jobs: e.two_jobs.checked, exempt: e.exempt.checked, nyc_resident: !!e.nyc_resident?.checked, dependents: e.dependents.value, other_income: e.other_income.value, deductions: e.deductions.value, extra: e.extra.value });
      close(); toast('Tax details saved'); await done();
    } });
}

// ---------------------------------------------------------------- the payroll page (owner and manager)
async function viewPayroll(el) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  let tab = params.get('tab') || sessionStorage.getItem('sd-pay-tab') || 'runs';
  let pid = isOwner() ? Number(S.prop || S.props[0]?.id) : S.me.property_id;
  if (isOwner() && !S.props.some((p) => p.id === pid)) pid = S.props[0]?.id;
  const tabs = [['runs', 'Pay runs'], ['people', 'People & rates'], ['payments', 'Payments'], ['report', 'Reports'], ['rules', 'Pay rules']];
  const draw = async () => {
    el.innerHTML = `${pageHead({ title: 'Payroll', sub: isOwner() ? "Your managers' pay, and everything about pay at your hotels. All amounts in US dollars." : "Your employees' pay: rates, payroll for each pay period, payments and pay rules. All amounts in US dollars.",
      actions: isOwner() && S.props.length > 1 ? `<select class="select" id="pr-prop" aria-label="Hotel">${propertyOptions(pid, { all: false })}</select>` : '' })}
      <div class="toolbar"><div class="seg" role="tablist" aria-label="Payroll">${tabs.map(([k, l]) => `<button class="seg-btn" role="tab" data-tab="${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div></div>
      <div id="pr-body">${skeleton()}</div>`;
    $('#pr-prop')?.addEventListener('change', (e) => { pid = Number(e.target.value); S.prop = String(pid); localStorage.setItem('sd-prop', S.prop); draw(); });
    $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; sessionStorage.setItem('sd-pay-tab', tab); clearTimers(false); draw(); }));
    const body = $('#pr-body', el);
    try {
      if (tab === 'runs') await payrollRunsTab(body, pid);
      else if (tab === 'people') await payrollPeopleTab(body, pid);
      else if (tab === 'payments') await payrollPaymentsTab(body, pid);
      else if (tab === 'report') await payrollReportTab(body, pid);
      else await payrollRulesTab(body, pid);
    } catch (e) { body.innerHTML = `<div class="card">${emptyState(e.message, 'alert')}</div>`; }
  };
  await draw();
}

async function payrollRunsTab(box, pid) {
  const groups = isOwner() ? ['manager', 'employee'] : ['employee'];
  const pick = {}; // the pay period chosen for each group
  const draw = async () => {
    const [all, ...lists] = await Promise.all([api('GET', `/api/payroll/runs${qs({ property_id: pid })}`), ...groups.map((g) => api('GET', `/api/payroll/periods${qs({ property_id: pid, grp: g })}`))]);
    const card = (g, i) => {
      const P = lists[i]; const sc = P.schedule;
      if (!P.periods.some((x) => x.period === pick[g])) pick[g] = (P.periods.find((x) => x.ended) || P.periods[0])?.period;
      const sel = P.periods.find((x) => x.period === pick[g]);
      const r = all.find((x) => x.grp === g && x.period === pick[g] && x.part === 1);
      const later = all.filter((x) => x.grp === g && x.period === pick[g] && x.part > 1);
      const mine = g === 'manager' || !isOwner();
      return `<div class="card pay-run-card"><div class="card-head"><div class="grow"><h3>${GROUP_LABEL[g]}</h3><div class="sub">Paid ${esc(sc.frequency_text.toLowerCase())} · ${mine ? 'you run this payroll' : 'run by the hotel manager; you can also run it'}</div></div>${r ? runPill(r) : pill('', 'Not started')}</div>
        ${scheduleWarning(sc.problem)}
        <div class="field"><label class="label" for="pr-per-${g}">Pay period</label><select class="select" id="pr-per-${g}" data-period="${g}">${P.periods.map((x) => `<option value="${esc(x.period)}" ${x.period === pick[g] ? 'selected' : ''}>${esc(x.label)}${x.ended ? '' : ' (in progress)'}${x.run_status ? ` · ${RUN_STATUS_TEXT[x.run_status]}` : ''}</option>`).join('')}</select></div>
        ${r ? `<div class="kv-grid"><div><span>People</span><b>${r.people}</b></div><div><span>Gross</span><b>${money(r.gross)}</b></div><div><span>Net</span><b>${money(r.net)}</b></div>
          <div><span>Approved</span><b>${r.status === 'approved' ? r.people : r.reviewed} of ${r.people}</b></div>${r.requested && r.status === 'review' ? `<div><span>Review requests</span><b>${r.requested}</b></div>` : ''}${r.open_disputes ? `<div><span>Open questions</span><b class="text-bad">${r.open_disputes}</b></div>` : ''}
          ${r.warnings ? `<div><span>Warnings</span><b class="text-warn">${r.warnings}</b></div>` : ''}${r.payout_date ? `<div><span>Pay day</span><b>${esc(fYmd(r.payout_date))}</b></div>` : ''}
          ${r.status === 'approved' ? `<div><span>Paid</span><b>${r.paid} of ${r.people}</b></div>` : ''}</div>
          ${later.map((x) => `<p class="hint"><a href="#/payroll/${x.id}">Held back for a question</a>: ${peopleText(x.people)}, ${money(x.net)} net · ${RUN_STATUS_TEXT[x.status]}</p>`).join('')}
          <div class="row row-end"><a class="btn btn-primary" href="#/payroll/${r.id}">Open</a></div>`
        : sel ? `<p class="muted">Nothing calculated for ${esc(sel.label)} yet.${sel.ended ? '' : ' The period is still running: you can calculate it to see the pay so far.'}</p>
          <div class="row row-end"><button class="btn btn-primary" data-calc="${g}">${icon('refresh')}<span>Calculate</span></button></div>` : ''}</div>`;
    };
    box.innerHTML = `<p class="hint">Each pay period: ShiftDesk calculates it from attendance when the period ends (or choose Calculate). The staff check their statement and send a review request, you approve each one or return it for correction, then you authorize the payroll. The payments are submitted at once and paid on the pay day.</p>
      <div class="grid-2 even">${groups.map(card).join('')}</div>
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Payroll history</h3><div class="sub">Every pay period calculated at ${esc(propById(pid)?.name || 'this hotel')}</div></div></div>
        <div class="table-wrap">${all.length ? `<table class="table"><thead><tr><th>Pay period</th><th>Group</th><th>Status</th><th class="right">People</th><th class="right">Net</th><th>Pay day</th><th></th></tr></thead><tbody>
        ${all.map((r) => `<tr><td><b>${esc(r.period_label || monthText(r.period))}</b></td><td>${GROUP_LABEL[r.grp]}</td><td>${runPill(r)}${r.open_disputes ? ` ${pill('late', plural(r.open_disputes, 'open question'))}` : ''}</td><td class="right">${r.people}</td>
          <td class="right">${money(r.net)}</td><td>${r.payout_date ? esc(fYmd(r.payout_date)) : '<span class="faint">-</span>'}</td><td class="right"><a class="btn btn-sm" href="#/payroll/${r.id}">Open</a></td></tr>`).join('')}</tbody></table>`
        : emptyState('No payroll yet', 'dollar', 'Choose a pay period above and calculate it.')}</div></div>`;
    $$('[data-period]', box).forEach((s) => s.addEventListener('change', () => { pick[s.dataset.period] = s.value; draw(); }));
    $$('[data-calc]', box).forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const r = await api('POST', '/api/payroll/runs', { property_id: pid, period: pick[b.dataset.calc], grp: b.dataset.calc }); toast('Payroll calculated'); location.hash = `#/payroll/${r.id}`; }
      catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
  };
  await draw();
}

/** One pay period's payroll: steps, people, disputes and actions. */
async function viewPayrollRun(el, id) {
  const draw = async () => {
    const r = await api('GET', `/api/payroll/runs/${id}`);
    setCrumbs(isAdmin() ? [['Payroll', '#/payroll'], [`${r.property_name} · ${monthText(r.period)}`]] : [[isMulti() ? '' : S.me.property_name], ['Payroll', '#/payroll'], [`${GROUP_LABEL[r.grp]} · ${monthText(r.period)}`]]);
    const act = r.can_act; const open = r.disputes.filter((d) => d.status === 'open');
    // someone with an open question is held back when the payroll is authorized; the others don't wait for them
    const heldBack = r.status === 'review' ? r.slips.filter((s) => s.open_question) : []; const ready = r.slips.filter((s) => !heldBack.includes(s));
    const inReview = r.status === 'review'; const allApproved = inReview && ready.length > 0 && ready.every((s) => s.review === 'approved');
    const step = r.status === 'draft' ? 1 : inReview ? (allApproved ? 4 : r.requested || r.reviewed || r.returned ? 3 : 2) : r.paid_at ? 6 : 5;
    const steps = ['Calculated', 'Staff check', 'Your review', 'Authorize', 'Paid'].map((t, i) => `<li class="${step > i + 1 ? 'done' : step === i + 1 ? 'now' : ''}"><span>${i + 1}</span>${t}</li>`).join('');
    const canBulk = inReview && r.month_ended && r.slips.some((s) => ['none', 'requested'].includes(s.review) && !s.open_question && !noRate(s));
    const unrated = inReview ? ready.filter((s) => s.review !== 'approved' && noRate(s)).length : 0;
    const blockers = !inReview ? [] : [!r.month_ended && `${monthText(r.period)} has not ended yet`, heldBack.length > 0 && !ready.length && `${plural(open.length, 'open question')} to answer`, unrated && `${peopleText(unrated)} worked without an hourly rate: set it and recalculate`, ready.some((s) => s.review === 'returned') && `${plural(ready.filter((s) => s.review === 'returned').length, 'statement')} returned: correct and recalculate`,
      ready.length > 0 && !allApproved && `${ready.filter((s) => s.review !== 'approved').length} of ${ready.length} statements to approve`].filter(Boolean);
    const unpaid = r.slips.filter((s) => s.net > 0 && (!s.payout_status || ['failed', 'reversed'].includes(s.payout_status)));
    const recalc = `<button class="btn" id="run-calc">${icon('refresh')}<span>Recalculate</span></button>`;
    const actions = !act ? '' : r.status === 'draft' ? `${recalc}<button class="btn btn-primary" id="run-publish">${icon('mail')}<span>Send to staff for review</span></button>`
      : inReview ? `${recalc}${canBulk ? `<button class="btn" id="run-all">${icon('check')}<span>Approve all without questions</span></button>` : ''}<button class="btn btn-primary" id="run-authorize" ${blockers.length ? 'disabled' : ''}>${icon('lock')}<span>Authorize Payroll</span></button>`
      : unpaid.length ? `<button class="btn btn-primary" id="run-pay">${icon('card')}<span>Pay the rest</span></button>` : '';
    const total = r.slips.reduce((a, s) => ({ taxes: a.taxes + s.taxes, other: a.other + s.deductions }), { taxes: 0, other: 0 });
    el.innerHTML = `<a class="back-row" href="#/payroll">${icon('back')}Payroll</a>${pageHead({ eyebrow: esc(r.property_name), title: `${GROUP_LABEL[r.grp]} payroll · ${r.period_label}`,
      sub: `Version ${r.version}${r.calculated_at ? ` · calculated ${esc(timeAgo(r.calculated_at))}` : ''}${r.approved_at ? ` · authorized by ${esc(r.approved_by)} ${esc(timeAgo(r.approved_at))}` : ` · pay day ${esc(fYmd(r.pay_date))}`}`, actions })}
      <ol class="pay-steps">${steps}</ol>
      ${r.schedule_problem ? scheduleWarning(r.schedule_problem, GROUP_LABEL[r.grp].toLowerCase()) : ''}
      ${blockers.length ? `<div class="note-box">${icon('alert')}<div><b>Not ready to authorize</b><div class="hint">${blockers.map(esc).join(' · ')}</div></div></div>` : ''}
      ${allApproved && !blockers.length ? `<div class="note-box ok">${icon('check')}<div><b>${heldBack.length ? 'Ready to authorize for everyone without an open question' : 'Every statement is approved'}</b><div class="hint">${act ? 'Authorize the payroll to submit the payments.' : 'Waiting for the payer to authorize it.'}</div></div></div>` : ''}
      ${heldBack.length && ready.length ? `<div class="note-box">${icon('alert')}<div><b>${peopleText(heldBack.length)} with an open question</b><div class="hint">${heldBack.map((s) => esc(s.name)).join(', ')}. Answer it and approve the statement to pay ${heldBack.length === 1 ? 'this person' : 'them'} with the others. Otherwise only their pay is held back when you authorize.</div></div></div>` : ''}
      ${r.other_parts.length ? `<div class="note-box">${icon('users')}<div><b>${r.part > 1 ? 'Held back from the main payroll because of an open question' : 'Some people were held back because of an open question'}</b><div class="hint">${r.other_parts.map((x) => `<a href="#/payroll/${x.id}">${esc(x.period_label)}</a>: ${peopleText(x.people)}, ${RUN_STATUS_TEXT[x.status]}`).join(' · ')}</div></div></div>` : ''}
      ${r.status === 'approved' ? `<div class="note-box ok">${icon('check')}<div><b>${r.paid_at ? `Paid ${esc(timeAgo(r.paid_at))}` : `Pay day: ${esc(fYmd(r.payout_date, { weekday: 'long', month: 'long', day: 'numeric' }))}`}</b><div class="hint">${r.paid_at ? 'Everyone with net pay has been paid.' : `${r.paying ? `${plural(r.paying, 'payment')} submitted to ${esc(r.provider.label)}. ` : ''}${unpaid.length ? `${peopleText(unpaid.length)} without a payment: check the bank account; it is submitted once the account is ready.` : ''}`} This payroll is locked.</div></div></div>` : ''}
      <div class="tiles">${tile('Gross pay', money(r.gross), peopleText(r.people), null, 'dollar')}
        ${tile('Taxes withheld', money(total.taxes), `${money(total.other)} other deductions`, null, 'note')}
        ${tile('Net pay', money(r.net), r.status === 'approved' ? `${r.paid} paid${r.paying ? `, ${r.paying} on the way` : ''}` : 'To be paid', null, 'card')}
        ${tile('Warnings', r.warnings, r.warnings ? 'Check them before approving' : 'Attendance looks complete', r.warnings ? 'warning' : null, r.warnings ? null : 'check')}</div>
      ${r.disputes.length ? `<div class="card card-gap"><div class="card-head"><div class="grow"><h3>Questions from staff</h3><div class="sub">${open.length ? `${plural(open.length, 'question')} waiting for an answer. Fix the pay if needed (rates, items or attendance) and recalculate, then open "Review" to approve it with your answer.` : 'All answered'}</div></div></div>
        <ul class="list">${r.disputes.map((d) => `<li class="list-item"><div class="grow"><b>${esc(d.name)}</b> <span class="faint">version ${d.version} · ${esc(timeAgo(d.created_at))}</span><div>“${esc(d.message)}”</div>${fileLinks(d.files)}
          ${d.status !== 'open' ? `<div class="hint">${d.status === 'resolved' ? 'Fixed' : 'Not changed'} by ${esc(d.answered_by)}: “${esc(d.answer)}”</div>` : ''}</div>
          ${d.status === 'open' ? (act ? `<div class="row"><button class="btn btn-sm" data-answer="${d.id}">Answer only</button>${r.slips.some((s) => s.staff_id === d.staff_id) ? `<button class="btn btn-sm btn-primary" data-slip="${r.slips.find((s) => s.staff_id === d.staff_id).id}">Review</button>` : ''}</div>` : pill('late', 'Open')) : pill(d.status === 'resolved' ? 'on_duty' : '', d.status === 'resolved' ? 'Fixed' : 'Not changed')}</li>`).join('')}</ul></div>` : ''}
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Pay statements</h3><div class="sub">Hours from attendance, at each person's rates. Open one to check hours, breaks, leave, taxes and net pay.</div></div>${exportButtons('run-exp')}</div>
        <div class="table-wrap">${r.slips.length ? `<table class="table"><thead><tr><th>Person</th><th class="right">Regular</th><th class="right">Overtime</th><th class="right">Gross</th><th class="right">Taxes</th><th class="right">Other ded.</th><th class="right">Net</th><th>${r.status === 'approved' ? 'Payment' : 'Review'}</th><th></th></tr></thead><tbody>
        ${r.slips.map((s) => `<tr><td><button class="link-btn" data-slip="${s.id}"><b>${esc(s.name)}</b></button><div class="hint">${esc(s.position || '')}${s.rate ? ` · ${money(s.rate.hourly_cents / 100)}/h` : ' · no rate'}</div>
            ${s.warnings.length ? `<div class="hint text-warn">${icon('alert', 'pill-ic')} ${plural(s.warnings.length, 'warning')}</div>` : ''}</td>
          <td class="right nowrap">${hrsOf(s.totals.regular_minutes)}</td><td class="right nowrap">${hrsOf(s.totals.overtime_minutes)}</td><td class="right">${money(s.gross)}</td><td class="right">${money(s.taxes)}</td><td class="right">${money(s.deductions)}</td><td class="right"><b>${money(s.net)}</b></td>
          <td>${r.status !== 'approved' ? `${reviewPill(s)}${s.review === 'returned' && s.review_note ? `<div class="hint">“${esc(s.review_note)}”</div>` : ''}`
            : `${s.payout_status ? payoutPill(s.payout_status, s.payout_scheduled) : s.net > 0 ? (s.account_status === 'verified' ? pill('on_break', 'Not submitted yet') : accountPill(s.account_status)) : '<span class="faint">Nothing to pay</span>'}
            ${s.payout_id ? `<div class="hint">${esc(s.payout_id)}${s.payout_reference ? ` · bank ref ${esc(s.payout_reference)}` : ''}</div>` : ''}${s.payout_failure && ['failed', 'reversed'].includes(s.payout_status) ? `<div class="hint text-bad">${esc(s.payout_failure)}</div>` : ''}`}</td>
          <td class="right"><div class="row row-end">${act && inReview && r.month_ended && s.review !== 'approved' ? `<button class="btn btn-sm" data-slip="${s.id}">Review</button>` : ''}<a class="btn btn-sm btn-ghost btn-icon" href="/api/payslips/${s.id}/pdf" aria-label="PDF for ${esc(s.name)}" title="${s.payout_status === 'processed' ? 'Salary slip' : 'Pay statement'} (PDF)">${icon('download')}</a></div></td></tr>`).join('')}</tbody></table>`
        : emptyState('Nobody to pay in this pay period', 'users', 'People appear here once they have an hourly rate and worked hours, leave or pay items in the period.')}</div></div>`;
    bindExport('run-exp', () => ({ name: `payroll-${r.property_name}-${r.grp}-${r.period}`, title: `${GROUP_LABEL[r.grp]} payroll ${monthText(r.period)}`, sub: r.property_name,
      headers: ['Person', 'Position', 'Regular hours', 'Overtime hours', 'Gross', 'Taxes', 'Other deductions', 'Net', 'Review', 'Payment', 'Payment ref.', 'Bank ref.'],
      rows: r.slips.map((s) => [s.name, s.position || '', (s.totals.regular_minutes / 60).toFixed(2), (s.totals.overtime_minutes / 60).toFixed(2), s.gross.toFixed(2), s.taxes.toFixed(2), s.deductions.toFixed(2), s.net.toFixed(2), REVIEW_PILL[s.review]?.[1] || s.review, PAYOUT_PILL[s.payout_status]?.[1] || '', s.payout_id || '', s.payout_reference || '']) }));
    $$('[data-slip]', el).forEach((b) => b.addEventListener('click', () => slipModal(Number(b.dataset.slip), { onAnswer: draw })));
    $$('[data-answer]', el).forEach((b) => b.addEventListener('click', () => disputeAnswerModal(r.disputes.find((d) => d.id === Number(b.dataset.answer)), draw)));
    $('#run-calc')?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; try { await api('POST', `/api/payroll/runs/${id}/calculate`); toast(r.status === 'review' ? 'Recalculated. People whose pay changed are asked to check it again.' : 'Recalculated'); } catch (err) { toast(err.message, 'error'); } await draw(); });
    $('#run-publish')?.addEventListener('click', () => confirmModal('Send the statements to the staff?', `Each person (${r.people}) is asked to check their ${monthText(r.period)} hours, taxes and pay and to send you a payroll review request, with a question if something is wrong. You can still recalculate afterwards.`, 'Send for review',
      async () => { await api('POST', `/api/payroll/runs/${id}/publish`); toast('Sent to the staff for review'); await draw(); }, false));
    $('#run-all')?.addEventListener('click', () => { const n = r.slips.filter((s) => ['none', 'requested'].includes(s.review) && !s.open_question && !noRate(s)); const w = n.filter((s) => s.warnings.length).length; const no = n.filter((s) => s.review === 'none').length;
      confirmModal(`Approve ${plural(n.length, 'statement')}?`, `You confirm that you checked their hours, overtime, breaks, leave, taxes and net pay.${no ? ` ${no} did not send a review request yet.` : ''}${w ? ` ${w} ${w === 1 ? 'has' : 'have'} warnings.` : ''} Statements with an open question, or of people who worked without an hourly rate, are left out.`, 'Approve them',
        async () => { await api('POST', `/api/payroll/runs/${id}/review-all`); toast('Approved'); await draw(); }, false); });
    const skippedText = (x) => (x.skipped.length ? `, ${x.skipped.length} not sent: ${x.skipped.map((s) => `${s.name} (${s.reason})`).join(', ')}` : '');
    const early = r.pay_date > ymdIn(new Date(), homeTz());
    const sumOf = (k) => ready.reduce((a, s) => a + s[k], 0);
    $('#run-authorize')?.addEventListener('click', () => passwordModal({ title: 'Authorize Payroll', submit: `Authorize ${money(sumOf('net'))}`,
      sub: `${esc(r.period_label)} · ${peopleText(ready.length)} · ${money(sumOf('gross'))} gross, ${money(sumOf('taxes'))} taxes, ${money(sumOf('net'))} net. The payments are submitted to ${esc(r.provider.label)} and the payroll is locked.${heldBack.length ? ` Held back until their question is answered: ${heldBack.map((s) => esc(s.name)).join(', ')}.` : ''}`,
      extra: early ? `<div class="field"><span class="label">Pay by ACH direct deposit</span><label class="check"><input type="radio" name="when" value="payday" checked> On the pay day, ${esc(fYmd(r.pay_date))}</label><label class="check"><input type="radio" name="when" value="now"> As soon as possible</label></div>` : '',
      onSubmit: async (body, f) => { const x = await api('POST', `/api/payroll/runs/${id}/authorize`, { ...body, when: early ? f.elements.when.value : 'payday' }); toast(`Payroll authorized: ${plural(x.result.sent, 'payment')} submitted${skippedText(x.result)}${x.result.held.length ? `. Held back: ${x.result.held.join(', ')}` : ''}`, x.result.skipped.length ? 'error' : 'ok'); await draw(); } }));
    $('#run-pay')?.addEventListener('click', () => passwordModal({ title: 'Pay the rest', submit: `Pay ${money(unpaid.reduce((a, s) => a + s.net, 0))}`,
      sub: `Submits the net pay of ${peopleText(unpaid.length)} without a payment, or whose payment failed. People without a checked bank account are skipped.`,
      onSubmit: async (body) => { const x = await api('POST', `/api/payroll/runs/${id}/pay`, body); toast(`${plural(x.result.sent, 'payment')} submitted${skippedText(x.result)}`, x.result.skipped.length ? 'error' : 'ok'); await draw(); } }));
    if (r.slips.some((s) => s.payout_status === 'processing' && !s.payout_scheduled)) refreshPayouts(draw);
  };
  await draw();
}
/** While payments are on their way, asks the provider every few seconds and redraws when something changed. */
function refreshPayouts(draw) {
  clearTimers(false);
  every(5000, async () => { if (document.hidden || $('.modal-backdrop')) return; try { const x = await api('POST', '/api/payouts/refresh'); if (x.changed) { clearTimers(false); await draw(); } } catch { /* try again */ } });
}
function disputeAnswerModal(d, done) {
  openModal({ title: `Answer ${d.name}`, sub: `“${esc(d.message)}”`, submit: 'Send answer',
    body: `${d.files?.length ? `<div><span class="label">Files from ${esc(firstName(d.name))}</span>${fileLinks(d.files)}</div>` : ''}<div class="form-grid"><div class="field full"><span class="label">Outcome *</span><div class="row wrap"><label class="check"><input type="radio" name="status" value="resolved" checked> Fixed (I recalculated the pay)</label>
      <label class="check"><input type="radio" name="status" value="rejected"> Not changed</label></div></div>
      <div class="field full"><label for="da-answer">Answer *</label><textarea class="textarea" id="da-answer" name="answer" maxlength="1000" required placeholder="What you checked or changed"></textarea></div></div>`,
    onSubmit: async (f, close) => { await api('POST', `/api/payroll/disputes/${d.id}/answer`, { status: f.elements.status.value, answer: val(f, 'answer') }); close(); toast('Answer sent'); await done(); } });
}
/** The full breakdown of one statement, for the payer and for the person paid. */
async function slipModal(id, { onAnswer } = {}) {
  const s = await api('GET', `/api/payslips/${id}`);
  const d = s.data; const t = d.totals; const tz = s.hotel.timezone;
  const line = (label, amount, sub = '') => `<li><span class="grow">${esc(label)}${sub ? `<span class="hint"> ${esc(sub)}</span>` : ''}</span><b>${money(amount / 100)}</b></li>`;
  const body = `<div class="kv-grid"><div><span>Regular rate</span><b>${d.rate ? `${money(d.rate.hourly_cents / 100)}/h` : '-'}</b></div><div><span>Overtime rate</span><b>${d.rate ? `${money(d.rate.overtime_cents / 100)}/h` : '-'}</b></div>
      <div><span>Regular hours</span><b>${hrsOf(t.regular_minutes)}</b></div><div><span>Overtime hours</span><b>${hrsOf(t.overtime_minutes)}</b></div><div><span>Days worked</span><b>${t.days_worked}</b></div>
      <div><span>Breaks</span><b>${t.breaks}</b><span class="hint">${hrsOf(t.paid_break_minutes)} paid · ${hrsOf(t.unpaid_break_minutes)} unpaid</span></div>
      <div><span>Leave</span><b>${t.paid_leave_days} paid · ${t.unpaid_leave_days} unpaid</b></div></div>
    ${d.rate_changes?.length ? `<p class="hint">The rate changed on ${d.rate_changes.map((c) => esc(fYmd(c.effective_from))).join(', ')}: each day is paid at the rate in force that day.</p>` : ''}
    <div class="grid-2 even slip-cols"><div><h4>Earnings</h4><ul class="money-list">${d.earnings.map((e) => line(e.label, e.amount_cents, e.minutes != null ? hrsOf(e.minutes) : '')).join('')}<li class="total"><span class="grow">Gross</span><b>${money(s.gross)}</b></li></ul></div>
      <div><h4>Taxes and deductions</h4><ul class="money-list">${[...(d.taxes || []), ...d.deductions].map((x) => line(x.label, x.amount_cents)).join('') || '<li class="faint">None</li>'}<li class="total"><span class="grow">Total</span><b>${money(s.taxes + s.deductions)}</b></li></ul>
        ${d.tax ? `<p class="hint">${d.tax.estimate ? 'Estimated' : 'Calculated'} by ${esc(d.tax.provider)}. ${d.tax.notes.map(esc).join(' ')}</p>` : ''}</div></div>
    <div class="net-box"><span>Net pay</span><b>${money(s.net)}</b></div>
    ${d.warnings.length ? `<div class="note-box">${icon('alert')}<div><b>${plural(d.warnings.length, 'warning')}</b><ul class="hint">${d.warnings.map((w) => `<li>${w.date ? `${esc(fYmd(w.date))}: ` : ''}${esc(w.text)}</li>`).join('')}</ul></div></div>` : ''}
    <details class="day-details"><summary>Day by day (${t.days_worked} days)</summary><div class="table-wrap"><table class="table table-sm"><thead><tr><th>Day</th><th>Shifts</th><th class="right">Unpaid breaks</th><th class="right">Regular</th><th class="right">Overtime</th><th class="right">Pay</th></tr></thead><tbody>
      ${d.days.map((x) => `<tr><td>${esc(fYmd(x.date))}</td><td>${x.shifts.map((sh) => `${esc(fTime(sh.in, tz))}–${esc(fTime(sh.out, tz))}`).join(', ')}</td><td class="right">${hrsOf(x.breaks.filter((b) => !b.paid).reduce((a, b) => a + b.minutes, 0))}</td>
        <td class="right">${hrsOf(x.regular_minutes)}</td><td class="right">${hrsOf(x.overtime_minutes)}</td><td class="right">${money((x.regular_pay_cents + x.overtime_pay_cents) / 100)}</td></tr>`).join('') || '<tr><td colspan="6" class="faint">No worked shifts</td></tr>'}
      ${d.leave.map((l) => `<tr><td>${esc(fYmd(l.date))}</td><td>${esc(l.type)} leave (${l.paid ? 'paid' : 'unpaid'})</td><td></td><td class="right">${hrsOf(l.minutes)}</td><td></td><td class="right">${money(l.pay_cents / 100)}</td></tr>`).join('')}</tbody></table></div></details>
    ${s.review_note && ['approved', 'returned'].includes(s.review) ? `<div class="note-box ${s.review === 'approved' ? 'ok' : ''}">${icon(s.review === 'approved' ? 'check' : 'alert')}<div><b>${s.review === 'approved' ? 'Approved' : 'Returned for correction'} by ${esc(s.reviewed_by)}</b><div class="hint">“${esc(s.review_note)}”</div></div></div>` : ''}
    ${s.disputes.length ? `<h4>Questions</h4><ul class="list">${s.disputes.map((x) => `<li class="list-item"><div class="grow">“${esc(x.message)}” <span class="faint">${esc(timeAgo(x.created_at))}</span>${fileLinks(x.files)}
        ${x.status !== 'open' ? `<div class="hint">${x.status === 'resolved' ? 'Fixed' : 'Not changed'}${x.answered_by ? ` by ${esc(x.answered_by)}` : ''}: “${esc(x.answer)}”</div>` : ''}</div>
        <div class="row">${x.can_add_file ? `<label class="btn btn-sm">${icon('plus')}<span>Add file</span><input type="file" class="sr-only" accept="application/pdf,image/jpeg,image/png" data-add-file="${x.id}"></label>` : ''}${x.status === 'open' ? pill('late', 'Open') : pill(x.status === 'resolved' ? 'on_duty' : '', x.status === 'resolved' ? 'Fixed' : 'Not changed')}</div></li>`).join('')}</ul>` : ''}
    ${s.versions.length > 1 ? `<p class="hint">Versions: ${s.versions.map((v) => `${v.current ? '<b>' : ''}v${v.version} ${money(v.net)}${v.current ? '</b>' : ''}`).join(' · ')}</p>` : ''}
    ${s.can_ask ? `<h4>${s.can_request ? 'Payroll review request' : 'Ask a question'}</h4><p class="hint">${s.can_request ? `Checked everything? Send the request and ${isManager() ? 'the owner' : 'your manager'} reviews your pay.` : 'Found something after you sent your request? Ask here and it is looked at again.'}${s.request_until ? ` Possible until ${esc(fYmd(s.request_until))}, the day before pay day.` : ''}</p>
      <div class="field full"><label for="sl-msg">Question or something wrong${s.can_request ? ' (optional)' : ''}</label><textarea class="textarea" id="sl-msg" name="message" maxlength="1000" placeholder="e.g. I worked on Dec 20 until 6 PM but forgot to punch out"></textarea></div>
      <div class="field full"><label for="sl-file">Attach a file (optional)</label><input class="input" type="file" id="sl-file" name="file" accept="application/pdf,image/jpeg,image/png"><span class="hint">E.g. your schedule or a timesheet. PDF, JPEG or PNG, up to 3 MB. You can add more files later.</span></div>` : ''}
    ${s.request_closed && !s.can_review && s.review === 'none' ? '<p class="hint">Review requests for this pay are closed because pay day is near. Talk to your payer directly if something is wrong.</p>' : ''}
    ${s.can_review ? `<h4>Your review</h4><p class="hint">Check the hours, overtime, breaks, leave, gross pay, taxes and net pay. ${s.disputes.some((x) => x.status === 'open') ? 'Your note answers the open question.' : 'A note is needed only when you return it.'}</p>
      <div class="field full"><label for="sl-note">Note${s.disputes.some((x) => x.status === 'open') ? ' *' : ''}</label><textarea class="textarea" id="sl-note" name="note" maxlength="1000" placeholder="What you checked, or what has to be corrected"></textarea></div>` : ''}`;
  const runText = s.run_status === 'approved' ? `authorized by ${esc(s.approved_by)}${s.payout ? ` · ${s.payout.scheduled ? `payment scheduled for ${esc(fYmd(s.payout.scheduled))}` : PAYOUT_PILL[s.payout.status]?.[1] || ''}` : ` · pay day ${esc(fYmd(s.payout_date))}`}`
    : s.run_status === 'review' ? `${esc((REVIEW_PILL[s.review]?.[1] || '').toLowerCase())} · pay day ${esc(fYmd(s.pay_date))}` : 'draft';
  openModal({ title: `${d.person.name} · ${monthText(s.period)}`, wide: true,
    sub: `${esc(s.number)} · ${runText} · <a href="/api/payslips/${s.id}/pdf">Download PDF</a>`,
    body, cancel: 'Close', submit: s.can_request ? 'Send payroll review request' : s.can_ask ? 'Send question' : s.can_review ? (s.review === 'approved' ? '' : 'Approve') : '',
    onOpen: (f, close) => {
      $$('[data-add-file]', f).forEach((inp) => inp.addEventListener('change', async () => {
        const err = $('[data-error]', f);
        try { const file = await readUploadFile(inp.files[0]); if (!file) return; await api('POST', `/api/me/disputes/${inp.dataset.addFile}/files`, { file }); toast('File added'); close(); await slipModal(id, { onAnswer }); }
        catch (e) { err.textContent = e.message; err.classList.remove('hidden'); inp.value = ''; }
      }));
      if (!s.can_review) return;
      const back = document.createElement('button'); back.type = 'button'; back.className = 'btn btn-danger'; back.textContent = 'Return for correction';
      if (s.review !== 'returned') $('.modal-foot', f).prepend(back);
      back.addEventListener('click', async () => {
        const err = $('[data-error]', f); back.disabled = true;
        try { await api('POST', `/api/payroll/payslips/${s.id}/review`, { decision: 'return', note: val(f, 'note') }); close(); toast('Returned for correction. Correct the hours, rates or items, then recalculate.'); await onAnswer?.(); }
        catch (e) { err.textContent = e.message; err.classList.remove('hidden'); back.disabled = false; $('#sl-note', f).focus(); }
      });
    },
    onSubmit: async (f, close) => {
      if (s.can_review) { await api('POST', `/api/payroll/payslips/${s.id}/review`, { decision: 'approve', note: val(f, 'note') }); close(); toast(`${firstName(d.person.name)}'s payroll approved`); await onAnswer?.(); return; }
      const message = val(f, 'message'); const file = await readUploadFile(f.elements.file?.files[0]);
      if (!s.can_request && !message) throw new Error('Write your question first');
      await api('POST', `/api/me/payslips/${s.id}/review-request`, { message, ...(file ? { file } : {}) });
      close(); toast(message ? 'Question sent. You will be told the answer.' : 'Payroll review request sent'); await onAnswer?.();
    } });
}

async function payrollPeopleTab(box, pid) {
  const draw = async () => {
    const [people, cfg] = await Promise.all([api('GET', `/api/payroll/payees${qs({ property_id: pid })}`), api('GET', '/api/payroll/config')]);
    const missing = people.filter((p) => p.active && !p.rate).length;
    box.innerHTML = `${testModeNote(cfg)}
      <div class="card"><div class="card-head"><div class="grow"><h3>${isOwner() ? 'Managers and employees' : 'Employees'}</h3><div class="sub">${missing ? `${peopleText(missing)} without an hourly rate: they are not paid until you set one.` : 'Everyone has an hourly rate.'}${isOwner() ? " You set managers' rates; employees' rates are normally set by their manager." : ''}</div></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Person</th><th class="right">Regular rate</th><th class="right">Overtime rate</th><th>Since</th><th>Bank account</th><th></th></tr></thead><tbody>
      ${people.map((p) => `<tr class="${p.active ? '' : 'muted'}"><td><b>${esc(p.name)}</b>${p.payee_role === 'manager' ? ` <span class="role-chip manager">Manager</span>` : ''}<div class="hint">${esc(p.position || '')}${p.active ? '' : ' · left'}</div></td>
        <td class="right">${p.rate ? `<b>${money(p.rate.hourly)}</b>/h` : pill('late', 'Not set')}</td><td class="right">${p.rate ? `${money(p.rate.overtime)}/h` : ''}</td>
        <td>${p.rate ? esc(fYmd(p.rate.effective_from)) : ''}${p.next_rate ? `<div class="hint">${money(p.next_rate.hourly)}/h from ${esc(fYmd(p.next_rate.effective_from))}</div>` : ''}</td>
        <td>${accountPill(p.account)}${p.account?.account_last4 ? ` <span class="faint">••${esc(p.account.account_last4)}</span>` : ''}</td>
        <td class="right"><button class="btn btn-sm" data-person="${p.id}">Manage pay</button></td></tr>`).join('') || `<tr><td colspan="6">${emptyState('Nobody here yet', 'users')}</td></tr>`}</tbody></table></div></div>`;
    $$('[data-person]', box).forEach((b) => b.addEventListener('click', () => personPayModal(Number(b.dataset.person), cfg, draw)));
  };
  await draw();
}
/** Rates (with history), allowances and deductions, and the bank account of one person. */
async function personPayModal(id, cfg, done) {
  const p = await api('GET', `/api/payroll/people/${id}`);
  const name = p.person.name;
  const itemText = (i) => `${i.percent != null ? `${i.percent}% of gross` : money(i.amount)} · ${i.period_from === i.period_to ? esc(monthText(i.period_from)) : `from ${esc(monthText(i.period_from))}${i.period_to ? ` to ${esc(monthText(i.period_to))}` : ''}`}`;
  const m = openModal({ title: `Pay for ${name}`, sub: `${esc(p.person.position || '')} · ${esc(p.person.property_name)}${p.person.payee_role === 'manager' ? ' · manager (set by the owner)' : ''}`, wide: true, submit: '', cancel: 'Close',
    body: `<div class="grid-2 even"><div>
        <h4>Hourly rates</h4>
        ${p.current ? `<div class="kv-grid"><div><span>Regular</span><b>${money(p.current.hourly)}/h</b></div><div><span>Overtime</span><b>${money(p.current.overtime)}/h</b></div><div><span>Since</span><b>${esc(fYmd(p.current.effective_from))}</b></div></div>` : '<p class="muted">No rate yet: this person is not paid until one is set.</p>'}
        <div class="form-grid compact" id="pp-rate"><div class="field"><label for="pp-h">Regular ($/h) *</label><input class="input" id="pp-h" name="hourly" type="number" min="0" max="1000" step="0.01" inputmode="decimal" value="${p.current ? p.current.hourly : ''}"></div>
          <div class="field"><label for="pp-o">Overtime ($/h) *</label><input class="input" id="pp-o" name="overtime" type="number" min="0" max="1000" step="0.01" inputmode="decimal" value="${p.current ? p.current.overtime : ''}"><span class="hint">Usually 1.5 × regular</span></div>
          <div class="field"><label for="pp-from">Starts on *</label><input class="input" id="pp-from" name="effective_from" type="date" min="${esc(p.open_from || '')}" value="${esc(p.open_from && p.open_from > p.today ? p.open_from : p.today)}">${p.locked_through ? `<span class="hint">Pay up to ${esc(fYmd(p.locked_through.last))} is approved and locked.</span>` : ''}</div>
          <div class="field"><label for="pp-note">Reason</label><input class="input" id="pp-note" name="note" maxlength="200" placeholder="e.g. Yearly raise"></div>
          <div class="field full"><button type="button" class="btn btn-primary" id="pp-save-rate">Save rate</button></div></div>
        ${p.rates.length ? `<h4>Rate history</h4><ul class="list compact">${p.rates.map((r) => `<li class="list-item"><div class="grow"><b>${money(r.hourly)}/h</b> · overtime ${money(r.overtime)}/h <span class="faint">from ${esc(fYmd(r.effective_from))}${r.set_by ? ` · by ${esc(r.set_by)}` : ''}</span>${r.note ? `<div class="hint">${esc(r.note)}</div>` : ''}</div>
          ${r.effective_from > p.today ? `<button type="button" class="btn btn-sm btn-ghost btn-icon" data-del-rate="${r.id}" aria-label="Cancel this planned rate">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>` : ''}
      </div><div>
        <h4>Allowances, bonuses and deductions</h4>
        ${p.items.length ? `<ul class="list compact">${p.items.map((i) => `<li class="list-item"><div class="grow"><b>${esc(i.label)}</b> ${i.type === 'earning' ? pill('on_duty', 'Earning') : pill('late', 'Deduction')}<div class="hint">${itemText(i)}</div></div>
          <button type="button" class="btn btn-sm btn-ghost btn-icon" data-del-item="${i.id}" aria-label="Remove ${esc(i.label)}">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="muted">None.</p>'}
        <div class="form-grid compact" id="pp-item"><div class="field"><label for="pp-type">Kind *</label><select class="select" id="pp-type" name="kind">${Object.entries(ITEM_KINDS).map(([t, list]) => `<optgroup label="${t === 'earning' ? 'Adds to pay' : 'Takes from pay'}">${list.filter(([k]) => k !== 'tax' || !p.taxes_by_provider).map(([k, l]) => `<option value="${t}:${k}">${l}</option>`).join('')}</optgroup>`).join('')}</select></div>
          <div class="field"><label for="pp-label">Name *</label><input class="input" id="pp-label" name="label" maxlength="80" placeholder="e.g. Meal allowance"></div>
          <div class="field"><label for="pp-amount">Amount ($)</label><input class="input" id="pp-amount" name="amount" type="number" min="0" step="0.01" inputmode="decimal"></div>
          <div class="field" id="pp-pct-f"><label for="pp-pct">or % of gross</label><input class="input" id="pp-pct" name="percent" type="number" min="0" max="100" step="0.01" inputmode="decimal"></div>
          <div class="field full"><label for="pp-pf">From pay period *</label><select class="select" id="pp-pf" name="period_from">${p.periods.map((x) => `<option value="${esc(x.period)}" ${x.period === p.current_period ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></div>
          <div class="field full"><label for="pp-pt">Until</label><select class="select" id="pp-pt" name="period_to"><option value="=">Only that pay period (once)</option><option value="">Every pay period, no end</option>
            ${p.periods.map((x) => `<option value="${esc(x.period)}">Until ${esc(x.label)}</option>`).join('')}</select><span class="hint">Amounts are per pay period. ${esc(name.split(' ')[0])} is paid ${esc(p.frequency_text.toLowerCase())}.</span></div>
          <div class="field full"><button type="button" class="btn" id="pp-save-item">${icon('plus')}<span>Add</span></button></div></div>
        ${p.taxes_by_provider ? `<h4>Tax details (Form W-4)</h4><p>${taxText(p.tax_profile)}</p><div class="row"><button type="button" class="btn" id="pp-tax">${p.tax_profile ? 'Change tax details' : 'Add tax details'}</button></div>` : '<p class="hint">Tax lines are amounts you set; this provider does not calculate taxes.</p>'}
        <h4>Bank account</h4><div id="pp-bank"></div>
      </div></div>`,
  });
  const f = m.form; const err = $('[data-error]', f);
  const show = (e) => { err.textContent = e.message; err.classList.remove('hidden'); };
  const reopen = async () => { m.close(); await done(); await personPayModal(id, cfg, done); };
  const kind = () => f.elements.kind.value.split(':');
  const syncKind = () => { $('#pp-pct-f', f).classList.toggle('hidden', kind()[0] !== 'deduction'); };
  f.elements.kind.addEventListener('change', syncKind); syncKind();
  $('#pp-save-rate', f).addEventListener('click', async () => {
    try { await api('POST', `/api/payroll/people/${id}/rates`, { hourly: f.elements.hourly.value, overtime: f.elements.overtime.value, effective_from: f.elements.effective_from.value, note: val(f, 'note') }); toast(`Rate saved. ${firstName(name)} is told.`); await reopen(); } catch (e) { show(e); }
  });
  $('#pp-save-item', f).addEventListener('click', async () => {
    const [type, category] = kind();
    try { await api('POST', `/api/payroll/people/${id}/items`, { type, category, label: val(f, 'label'), amount: f.elements.amount.value, percent: type === 'deduction' ? f.elements.percent.value : undefined, period_from: f.elements.period_from.value, period_to: f.elements.period_to.value === '=' ? f.elements.period_from.value : f.elements.period_to.value || null }); toast('Added'); await reopen(); } catch (e) { show(e); }
  });
  $$('[data-del-rate]', f).forEach((b) => b.addEventListener('click', async () => { try { await api('DELETE', `/api/payroll/rates/${b.dataset.delRate}`); toast('Planned rate cancelled'); await reopen(); } catch (e) { show(e); } }));
  $$('[data-del-item]', f).forEach((b) => b.addEventListener('click', async () => { try { await api('DELETE', `/api/payroll/items/${b.dataset.delItem}`); toast('Removed'); await reopen(); } catch (e) { show(e); } }));
  $('#pp-tax', f)?.addEventListener('click', () => taxModal({ title: `Tax details for ${name}`, sub: `From their Form W-4. ${esc(firstName(name))} is told about the change.`, d: p, url: `/api/payroll/people/${id}/tax-profile`, done: reopen }));
  bankAccountBox($('#pp-bank', f), { account: p.account, cfg, base: `/api/payroll/payees/${id}`, who: firstName(name), onChange: reopen });
}
/** The bank account part: status, and the way to add or change it (a form for the demo provider, Stripe's pages for Stripe). */
function bankAccountBox(box, { account: a, cfg, base, who = null, onChange }) {
  const self = !who;
  box.innerHTML = `${a ? `<div class="kv-grid"><div><span>Status</span>${accountPill(a)}</div>${a.account_last4 ? `<div><span>Account</span><b>••${esc(a.account_last4)}</b></div>` : ''}${a.holder_name ? `<div><span>Holder</span><b>${esc(a.holder_name)}</b></div>` : ''}${a.bank_code ? `<div><span>Routing number</span><b>${esc(a.bank_code)}</b></div>` : ''}</div>
      ${a.needs_owner ? `<p class="hint">${isOwner() ? 'No pay goes to this account until you approve it. Check with the person that it is theirs.' : "The hotel's owner approves new and changed bank accounts before pay is sent to them."}</p>` : ''}
      ${a.status_note ? `<p class="hint">${esc(a.status_note)}</p>` : ''}${a.provider_changed ? '<p class="hint text-warn">Saved with another payment provider: enter it again.</p>' : ''}` : `<p class="muted">${self ? 'No bank account yet. Add one so your pay can be sent.' : `${esc(who)} has no bank account yet.`}</p>`}
    <div class="row wrap">${isOwner() && a?.needs_owner && a.status === 'verified' ? '<button type="button" class="btn btn-primary" data-bank="approve">Approve account</button>' : ''}${cfg.onboarding === 'hosted' ? `<button type="button" class="btn btn-primary" data-bank="connect">${a?.status === 'verified' ? (self ? 'Change bank account on Stripe' : '') : 'Set up with Stripe'}</button>`
      : `<button type="button" class="btn ${a ? '' : 'btn-primary'}" data-bank="form">${a ? 'Change bank account' : 'Add bank account'}</button>`}
      ${a && a.status !== 'verified' ? '<button type="button" class="btn" data-bank="verify">Check again</button>' : ''}</div>`;
  $$('[data-bank="connect"]', box).forEach((b) => { if (!b.textContent) b.remove(); });
  $('[data-bank="verify"]', box)?.addEventListener('click', async () => { try { const x = await api('POST', `${base}/bank-account/verify`); toast(x.status === 'verified' ? 'The account is ready' : x.status_note || 'Still being checked', x.status === 'failed' ? 'error' : 'ok'); await onChange(); } catch (e) { toast(e.message, 'error'); } });
  $('[data-bank="approve"]', box)?.addEventListener('click', () => passwordModal({ title: `Approve ${who}'s bank account`, submit: 'Approve account',
    sub: `Pay will be sent to ${esc(a.holder_name)}, account ending ${esc(a.account_last4)}. Ask ${esc(who)} in person if you are not sure it is theirs.`,
    onSubmit: async (body) => { await api('POST', `${base}/bank-account/approve`, { ...body, account_id: a.id }); toast('Bank account approved'); await onChange(); } }));
  $('[data-bank="connect"]', box)?.addEventListener('click', () => passwordModal({ title: 'Bank account on Stripe', submit: 'Continue to Stripe',
    sub: `${self ? 'You' : esc(who)} enter${self ? '' : 's'} the bank details on Stripe's secure pages. ShiftDesk never sees the account number.`,
    onSubmit: async (body) => { const x = await api('POST', `${base}/bank-account/connect`, body); window.open(x.url, '_blank', 'noopener'); toast('Stripe opened in a new tab. Come back here when you are done and select "Check again".'); await onChange(); } }));
  $('[data-bank="form"]', box)?.addEventListener('click', () => passwordModal({ title: self ? 'Your bank account' : `Bank account for ${who}`, submit: 'Save account',
    sub: `${self ? 'Your pay' : 'Pay'} goes to this account. Only the last 4 digits are kept in ShiftDesk.${self ? '' : ` ${esc(who)} is told about the change.`}`,
    extra: `<div class="form-grid"><div class="field full"><label for="ba-holder">Account holder name *</label><input class="input" id="ba-holder" name="holder_name" maxlength="80" autocomplete="off" value="${esc(a?.holder_name || '')}"></div>
      <div class="field"><label for="ba-code">Routing number *</label><input class="input" id="ba-code" name="bank_code" maxlength="9" inputmode="numeric" autocomplete="off" placeholder="9 digits"></div>
      <div class="field"><label for="ba-num">Account number *</label><input class="input" id="ba-num" name="account_number" maxlength="17" inputmode="numeric" autocomplete="off"></div></div>`,
    onSubmit: async (body, f) => {
      const x = await api('PUT', base.startsWith('/api/me') ? '/api/me/bank-account' : `${base}/bank-account`, { ...body, holder_name: val(f, 'holder_name'), bank_code: val(f, 'bank_code'), account_number: val(f, 'account_number') });
      toast(x.status === 'verified' ? 'Bank account saved and checked' : x.status === 'failed' ? `Saved, but the bank check failed: ${x.status_note}` : 'Bank account saved', x.status === 'failed' ? 'error' : 'ok'); await onChange();
    } }));
}

async function payrollPaymentsTab(box, pid) {
  const draw = async () => {
    const d = await api('GET', `/api/payouts${qs({ property_id: pid })}`);
    const list = d.payouts;
    box.innerHTML = `${testModeNote(d.config)}
      <div class="tiles">${tile('Paid', money(d.totals.paid), 'All time', null, 'check')}${tile('On the way', money(d.totals.on_the_way), 'Sent, not arrived yet', null, 'timer')}
        ${tile('Waiting', money(d.totals.waiting), 'Need authorization', null, 'lock')}${tile('Problems', d.totals.problems, d.totals.problems ? 'Failed or returned' : 'None', d.totals.problems ? 'critical' : null, d.totals.problems ? null : 'check')}</div>
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Payments</h3><div class="sub">Salaries are paid from authorized payroll. Use "One-off payment" for an extra payment outside payroll.</div></div>
        <button class="btn" id="po-new">${icon('plus')}<span>One-off payment</span></button></div>
      <div class="table-wrap">${list.length ? `<table class="table"><thead><tr><th>Reference</th><th>Person</th><th>For</th><th class="right">Amount</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((p) => `<tr><td><b>${esc(p.reference)}</b><div class="hint">${esc(timeAgo(p.created_at))}</div></td><td>${esc(p.staff_name)}<div class="hint">${p.payee_role === 'manager' ? 'Manager' : esc(p.position || 'Employee')} · ••${esc(p.account_last4)}</div></td>
        <td>${esc(monthText(p.period))}<div class="hint">${p.purpose === 'salary' ? 'Salary' : 'Extra payment'}${p.note ? ` · ${esc(p.note)}` : ''}</div></td><td class="right"><b>${money(p.amount)}</b></td>
        <td>${payoutPill(p.status, p.provider_status === 'scheduled' && p.pay_date)}${p.utr ? `<div class="hint">Bank ref ${esc(p.utr)}</div>` : ''}${p.failure_reason ? `<div class="hint text-bad">${esc(p.failure_reason)}</div>` : ''}${p.retried_as ? `<div class="hint">Sent again as ${esc(p.retried_as)}</div>` : ''}</td>
        <td class="right"><div class="row row-end">${p.can_handle && p.status === 'awaiting_authorization' ? `${p.can_authorize ? `<button class="btn btn-sm btn-primary" data-auth="${p.id}">Authorize</button>` : '<span class="hint">Waiting for the owner</span>'}<button class="btn btn-sm btn-ghost" data-cancel="${p.id}">Cancel</button>` : ''}
          ${p.can_handle && ['failed', 'reversed'].includes(p.status) && !p.retried_as ? `<button class="btn btn-sm" data-retry="${p.id}">Send again</button>` : ''}
          <button class="btn btn-sm btn-ghost btn-icon" data-log="${p.id}" aria-label="History of ${esc(p.reference)}">${icon('history')}</button></div></td></tr>`).join('')}</tbody></table>`
        : emptyState('No payments yet', 'card', 'Authorize a payroll to pay salaries.')}</div></div>`;
    const find = (x) => list.find((p) => p.id === Number(x));
    $('#po-new', box).addEventListener('click', () => oneOffPaymentModal(pid, draw));
    $$('[data-auth]', box).forEach((b) => b.addEventListener('click', () => { const p = find(b.dataset.auth); passwordModal({ title: `Authorize ${p.reference}`, submit: `Pay ${money(p.amount)}`,
      sub: `${money(p.amount)} to ${esc(p.staff_name)} (account ••${esc(p.account_last4)}) for ${esc(monthText(p.period))}.`, onSubmit: async (body) => { await api('POST', `/api/payouts/${p.id}/authorize`, body); toast('Payment sent'); await draw(); } }); }));
    $$('[data-cancel]', box).forEach((b) => b.addEventListener('click', () => confirmModal('Cancel this payment?', 'It has not been sent. Nothing is paid.', 'Cancel payment', async () => { await api('POST', `/api/payouts/${b.dataset.cancel}/cancel`); toast('Cancelled'); await draw(); })));
    $$('[data-retry]', box).forEach((b) => b.addEventListener('click', async () => { try { await api('POST', `/api/payouts/${b.dataset.retry}/retry`); toast('Prepared again: it is sent once it is authorized'); await draw(); } catch (e) { toast(e.message, 'error'); } }));
    $$('[data-log]', box).forEach((b) => b.addEventListener('click', () => payoutHistoryModal(Number(b.dataset.log))));
    if (list.some((p) => p.status === 'processing' && p.provider_status !== 'scheduled')) refreshPayouts(draw);
  };
  await draw();
}
async function payoutHistoryModal(id) {
  const p = await api('GET', `/api/payouts/${id}`);
  openModal({ title: `${p.reference} · ${money(p.amount)}`, sub: `${esc(p.staff_name)} · ${esc(monthText(p.period))}`, submit: '', cancel: 'Close',
    body: `<ul class="list compact">${p.events.map((e) => `<li class="list-item"><div class="grow"><b>${esc(PAYOUT_PILL[e.status]?.[1] || e.status)}</b> <span class="faint">${esc(fDateTime(e.at, homeTz()))}${e.by_name ? ` · ${esc(e.by_name)}` : ` · ${esc(e.source)}`}</span><div class="hint">${esc(e.detail)}</div></div></li>`).join('')}</ul>` });
}
async function oneOffPaymentModal(pid, done) {
  const people = (await api('GET', `/api/payroll/payees${qs({ property_id: pid })}`)).filter((p) => p.account?.status === 'verified' && !p.account.needs_owner);
  if (!people.length) { toast('Nobody has a bank account that is checked and approved by the owner yet. See People & rates.', 'error'); return; }
  openModal({ title: 'One-off payment', sub: isOwner() ? 'An extra payment outside the monthly payroll. It waits for your authorization before it is sent.' : 'An extra payment outside the monthly payroll. The hotel\'s owner authorizes it before it is sent.', submit: 'Prepare payment',
    body: `<div class="form-grid"><div class="field full"><label for="oo-who">Person *</label><select class="select" id="oo-who" name="staff_id">${people.map((p) => `<option value="${p.id}">${esc(p.name)} (••${esc(p.account.account_last4)})</option>`).join('')}</select></div>
      <div class="field"><label for="oo-amt">Amount ($) *</label><input class="input" id="oo-amt" name="amount" type="number" min="1" max="50000" step="0.01" inputmode="decimal" required></div>
      <div class="field"><label for="oo-m">For month *</label><input class="input" id="oo-m" name="period" type="month" max="${esc(monthOf())}" value="${esc(monthOf())}"></div>
      <div class="field full"><label for="oo-note">What is it for? *</label><input class="input" id="oo-note" name="note" maxlength="200" required placeholder="e.g. Holiday bonus"></div></div>`,
    onSubmit: async (f, close) => { await api('POST', '/api/payouts', { staff_id: Number(f.elements.staff_id.value), amount: f.elements.amount.value, period: f.elements.period.value, purpose: 'adjustment', note: val(f, 'note') }); close(); toast(isOwner() ? 'Prepared: select Authorize to send it' : 'Prepared: the owner is asked to authorize it'); await done(); } });
}

/** Authorized payroll over several months: by pay period, person and (for owners) hotel. */
async function payrollReportTab(box, pid) {
  const now = monthOf();
  const st = { from: `${now.slice(0, 4)}-01`, to: now, grp: '', all: isOwner() && S.props.length > 1 };
  const TABS = [['periods', 'By pay period'], ['people', 'By person'], ...(isOwner() ? [['hotels', 'By hotel']] : [])];
  let tab = 'periods'; let d = null;
  const several = () => st.all;
  // each view: the first columns; the money columns are the same everywhere
  const views = {
    periods: () => ({ title: 'Payroll by pay period', rows: d.periods, cols: [['Pay period', (x) => x.period_label], ...(several() ? [['Hotel', (x) => x.property_name]] : []), ...(isOwner() ? [['Group', (x) => GROUP_LABEL[x.grp]]] : []), ['Pay day', (x) => x.payout_date || ''], ['People', (x) => x.people, 1]] }),
    people: () => ({ title: 'Payroll by person', rows: d.people, cols: [['Person', (x) => x.name], ['Position', (x) => x.position || ''], ...(several() ? [['Hotel', (x) => x.property_name]] : []), ...(isOwner() ? [['Group', (x) => GROUP_LABEL[x.grp]]] : []), ['Pay periods', (x) => x.pay_periods, 1]] }),
    hotels: () => ({ title: 'Payroll by hotel', rows: d.hotels, cols: [['Hotel', (x) => x.property_name], ['Group', (x) => GROUP_LABEL[x.grp]], ['Payrolls', (x) => x.pay_periods, 1], ['People', (x) => x.people, 1]] }),
  };
  const SUMS = [['Regular hours', 'regular_minutes'], ['Overtime hours', 'overtime_minutes'], ['Gross', 'gross'], ['Taxes', 'taxes'], ['Other deductions', 'deductions'], ['Net', 'net'], ['Paid', 'paid'], ['Not paid yet', 'unpaid']];
  const isTime = (k) => k.endsWith('_minutes');
  const range = () => (st.from === st.to ? monthText(st.from) : `${monthText(st.from)} – ${monthText(st.to)}`);
  const where = () => (several() ? 'All hotels' : propById(pid)?.name || S.me.property_name);
  box.innerHTML = `<div class="filters">
      <div class="field"><label for="py-from">From</label><input class="input input-sm" type="month" id="py-from" value="${st.from}" max="${now}"></div>
      <div class="field"><label for="py-to">To</label><input class="input input-sm" type="month" id="py-to" value="${st.to}" max="${now}"></div>
      ${isOwner() ? `<div class="field"><label for="py-grp">Group</label><select class="select" id="py-grp"><option value="">Employees and managers</option><option value="employee">Employees</option><option value="manager">Managers</option></select></div>` : ''}
      ${isOwner() && S.props.length > 1 ? `<div class="field"><label for="py-hotels">Hotels</label><select class="select" id="py-hotels"><option value="all">All hotels</option><option value="one">${esc(propById(pid)?.name || 'This hotel')}</option></select></div>` : ''}
      <span class="grow"></span>${exportButtons('py-exp')}</div>
    <div class="error-box hidden" id="py-err" role="alert"></div><div id="py-body">${skeleton()}</div>`;
  const draw = () => {
    const v = views[tab](); const t = d.totals; const body = $('#py-body', box);
    body.innerHTML = `<div class="tiles">${tile('Gross pay', money(t.gross), `${peopleText(t.people)} · ${plural(t.pay_periods, 'payroll')}`, null, 'dollar')}${tile('Taxes and deductions', money(t.taxes + t.deductions), `${money(t.taxes)} taxes · ${money(t.deductions)} other`, null)}
        ${tile('Net pay', money(t.net), `${money(t.paid)} paid${t.unpaid > 0 ? ` · ${money(t.unpaid)} not paid yet` : ''}`, null, 'card')}${tile('Hours', hrsOf(t.regular_minutes + t.overtime_minutes), `${hrsOf(t.overtime_minutes)} overtime`, null, 'clock')}</div>
      ${d.pending.length ? `<div class="banner info card-gap">${icon('clock')}<span><b>${plural(d.pending.length, 'payroll')} not included:</b> not authorized yet. ${d.pending.slice(0, 6).map((r) => `<a href="#/payroll/${r.id}">${esc(r.period_label)}${several() ? `, ${esc(r.property_name)}` : ''} (${GROUP_LABEL[r.grp].toLowerCase()})</a>`).join(' · ')}${d.pending.length > 6 ? ` and ${d.pending.length - 6} more` : ''}</span></div>` : ''}
      <div class="card card-gap"><div class="card-head wrap"><div class="seg" role="tablist" aria-label="Payroll report">${TABS.map(([k, l]) => `<button class="seg-btn" role="tab" data-rep="${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div><span class="grow"></span>
        <span class="hint">Authorized payrolls only. A pay period counts in the month it starts. One-off payments are under Payments.</span></div>
        <div class="table-wrap">${v.rows.length ? `<table class="table"><thead><tr>${v.cols.map(([h, , r]) => `<th class="${r ? 'right' : ''}">${h}</th>`).join('')}${SUMS.map(([h]) => `<th class="right">${h}</th>`).join('')}</tr></thead><tbody>
        ${v.rows.map((x) => `<tr>${v.cols.map(([, f, r], i) => `<td class="${r ? 'right num' : ''}">${i ? esc(f(x)) : x.run_id ? `<a href="#/payroll/${x.run_id}"><b>${esc(f(x))}</b></a>` : `<b>${esc(f(x))}</b>`}</td>`).join('')}${SUMS.map(([, k]) => `<td class="right nowrap">${isTime(k) ? hrsOf(x[k]) : money(x[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`
        : emptyState('No authorized payroll in these months', 'dollar', 'Payrolls appear here once they are authorized.')}</div></div>`;
    $$('[data-rep]', body).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.rep; draw(); }));
  };
  const load = async () => {
    const err = $('#py-err', box); err.classList.add('hidden');
    try { d = await api('GET', `/api/payroll/report${qs({ from: st.from, to: st.to, grp: st.grp, property_id: several() ? '' : pid })}`); draw(); }
    catch (e) { d = null; $('#py-body', box).innerHTML = ''; err.textContent = e.message; err.classList.remove('hidden'); }
  };
  for (const k of ['from', 'to']) $(`#py-${k}`, box).addEventListener('change', (e) => { if (e.target.value) { st[k] = e.target.value; load(); } });
  $('#py-grp', box)?.addEventListener('change', (e) => { st.grp = e.target.value; load(); });
  $('#py-hotels', box)?.addEventListener('change', (e) => { st.all = e.target.value === 'all'; load(); });
  bindExport('py-exp', () => { if (!d) return null; const v = views[tab]();
    return { name: `payroll-report-${tab}-${st.from}-to-${st.to}`, title: v.title, sub: `${where()} · ${range()} · authorized payrolls`, headers: [...v.cols.map(([h]) => h), ...SUMS.map(([h]) => h)],
      rows: v.rows.map((x) => [...v.cols.map(([, f]) => f(x)), ...SUMS.map(([, k]) => (isTime(k) ? x[k] / 60 : x[k]).toFixed(2))]) }; });
  await load();
}

async function payrollRulesTab(box, pid) {
  const d = await api('GET', `/api/payroll/settings${qs({ property_id: pid })}`);
  const r = d.rules;
  const payday = (name, v, disabled) => `<select class="select" name="${name}" ${disabled ? 'disabled' : ''}>${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${v === i + 1 ? 'selected' : ''}>${i + 1}${['st', 'nd', 'rd'][((i + 1) % 10) - 1] && ![11, 12, 13].includes(i + 1) ? ['st', 'nd', 'rd'][((i + 1) % 10) - 1] : 'th'} of the next month</option>`).join('')}<option value="0" ${v === 0 ? 'selected' : ''}>Last day of the next month</option></select>`;
  const stateName = (c) => d.states.find((x) => x.code === c)?.name || c;
  const lag = (name, v, disabled) => `<select class="select" name="${name}" ${disabled ? 'disabled' : ''}>${Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}" ${v === i + 1 ? 'selected' : ''}>${i + 1} day${i ? 's' : ''} after the period ends</option>`).join('')}</select>`;
  const freq = (name, v, disabled) => `<select class="select" name="${name}" ${disabled ? 'disabled' : ''}>${d.frequencies.map((x) => `<option value="${x.key}" ${v === x.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`;
  const group = (g, label, disabled) => { const sc = d.schedule[g]; return `<div class="field"><label>${label} are paid</label>${freq(`${g}_frequency`, r[`${g}_frequency`], disabled)}</div>
      <div class="field" data-when="${g}:monthly"><label>Pay day</label>${payday(`${g}_payday`, r[`${g}_payday`], disabled)}</div>
      <div class="field" data-when="${g}:other"><label>Pay day</label>${lag(`${g}_pay_lag_days`, r[`${g}_pay_lag_days`], disabled)}</div>
      <div class="field full" data-warn="${g}"></div>
      <p class="hint full">${disabled ? 'Set by the owner. ' : ''}Current pay period: ${esc(sc.current_label)} (paid ${esc(fYmd(sc.current_pay_date))}). Weekends and US bank holidays move the pay day to the working day before.</p>`; };
  const checks = (name, all, on) => `<div class="pick-list">${all.map((x) => `<label class="check"><input type="checkbox" name="${name}" value="${esc(x)}" ${on.includes(x) ? 'checked' : ''}> ${esc(x)}</label>`).join('')}</div>`;
  box.innerHTML = `<form class="card" id="rules-form" novalidate><div class="card-head"><div class="grow"><h3>Pay rules for ${esc(propById(pid)?.name || S.me.property_name)}</h3><div class="sub">Used for every calculation from now on. Approved pay periods keep the rules they were calculated with.${d.updated_at ? ` Last changed by ${esc(d.updated_by)} ${esc(timeAgo(d.updated_at))}.` : ''}</div></div></div>
    <div class="form-grid">
      <div class="field full"><h4>Pay schedule</h4><p class="hint">How often people must be paid depends on the state: many states require pay at least twice a month, and some weekly. Monthly pay is not allowed for hourly staff in those states.</p></div>
      <div class="field"><label for="ru-state">State</label><select class="select" id="ru-state" name="state"><option value="">Not set</option>${d.states.map((x) => `<option value="${x.code}" ${r.state === x.code ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <span class="hint">${d.detected_state ? `From the hotel address: ${esc(stateName(d.detected_state))}.` : 'Add the state to the hotel address, or choose it here.'}</span></div>
      <div class="field" data-when="any:biweekly"><label for="ru-anchor">A two-week period starts on</label><input class="input" type="date" id="ru-anchor" name="biweekly_anchor" value="${esc(r.biweekly_anchor)}"><span class="hint">Any day in the past; moved to the start of its workweek.</span></div>
      ${group('employee', 'Employees', false)}
      ${group('manager', 'Managers', !d.can_edit_manager_payday)}
      <p class="hint full">State rules: ${esc(d.source)}. Paying more often is always allowed. Check current state law, especially for exemptions and state approvals.</p>
      <div class="field full"><h4>Hours, breaks and leave</h4></div>
      <div class="field full"><span class="label">Paid break types</span>${checks('paid_breaks', d.break_types, r.paid_breaks)}<span class="hint">Other breaks are taken off the paid hours. Attendance reports use the same rule.</span></div>
      <div class="field"><label for="ru-short">Breaks up to this many minutes are always paid</label><input class="input" id="ru-short" name="short_break_paid_minutes" type="number" min="0" max="60" value="${r.short_break_paid_minutes}"><span class="hint">US federal rule: rest breaks of 5 to 20 minutes are paid. 0 = off.</span></div>
      <div class="field"><label for="ru-week">Overtime after (hours per week)</label><input class="input" id="ru-week" name="overtime_weekly_hours" type="number" min="1" max="80" value="${r.overtime_weekly_hours}"><span class="hint">40 under the US federal rule.</span></div>
      <div class="field"><label for="ru-day">Overtime after (hours per day)</label><input class="input" id="ru-day" name="overtime_daily_hours" type="number" min="0" max="24" value="${r.overtime_daily_hours}"><span class="hint">0 = no daily limit. Some states (e.g. California) use 8.</span></div>
      <div class="field"><label for="ru-ws">The workweek starts on</label><select class="select" id="ru-ws" name="week_starts">${DAYS_LONG.map((n, i) => `<option value="${i}" ${r.week_starts === i ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field full"><span class="label">Paid leave types</span>${checks('paid_leave_types', d.leave_types, r.paid_leave_types)}<span class="hint">Approved leave of these types is paid at the regular rate. Unpaid leave is never paid.</span></div>
      <div class="field"><label for="ru-lh">Paid leave hours per day</label><input class="input" id="ru-lh" name="leave_hours_per_day" type="number" min="0" max="24" value="${r.leave_hours_per_day}"></div>
      <div class="field"><label for="ru-limit">Most a manager can authorize per person ($)</label><input class="input" id="ru-limit" name="manager_pay_limit" type="number" min="0" max="50000" value="${r.manager_pay_limit}" ${isOwner() ? '' : 'disabled'}><span class="hint">${isOwner() ? 'You authorize a payroll when someone would get more than this. You always approve new bank accounts and payments outside payroll.' : 'Set by the owner, who authorizes anything above it.'}</span></div>
    </div>${d.can_edit ? '<div class="error-box hidden" data-error role="alert"></div><div class="row row-end"><button class="btn btn-primary" type="submit">Save pay rules</button></div>' : ''}</form>`;
  const f = $('#rules-form', box);
  const RANK = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }; const FTEXT = Object.fromEntries(d.frequencies.map((x) => [x.key, x.label]));
  const sync = () => {
    const st = d.states.find((x) => x.code === f.elements.state.value);
    const fr = { employee: f.elements.employee_frequency.value, manager: f.elements.manager_frequency.value };
    for (const g of ['employee', 'manager']) {
      $$(`[data-when="${g}:monthly"]`, f).forEach((x) => x.classList.toggle('hidden', fr[g] !== 'monthly'));
      $$(`[data-when="${g}:other"]`, f).forEach((x) => x.classList.toggle('hidden', fr[g] === 'monthly'));
      const need = st ? (g === 'manager' ? st.managers : st.employees) : null;
      $(`[data-warn="${g}"]`, f).innerHTML = need && RANK[fr[g]] < RANK[need] ? scheduleWarning({ state_name: st.name, required_text: FTEXT[need], note: st.note, source: d.source }, g === 'manager' ? 'managers' : 'employees') : '';
      $(`[data-warn="${g}"]`, f).classList.toggle('hidden', !(need && RANK[fr[g]] < RANK[need]));
    }
    $$('[data-when="any:biweekly"]', f).forEach((x) => x.classList.toggle('hidden', !Object.values(fr).includes('biweekly')));
  };
  f.addEventListener('change', sync); sync();
  if (!d.can_edit) { $$('input, select', f).forEach((x) => { x.disabled = true; }); return; }
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const num = (n) => Number(f.elements[n].value);
    const body = { property_id: pid, state: f.elements.state.value, employee_frequency: f.elements.employee_frequency.value, employee_pay_lag_days: num('employee_pay_lag_days'),
      biweekly_anchor: f.elements.biweekly_anchor.value || r.biweekly_anchor, employee_payday: num('employee_payday'), short_break_paid_minutes: num('short_break_paid_minutes'), overtime_weekly_hours: num('overtime_weekly_hours'),
      overtime_daily_hours: num('overtime_daily_hours'), week_starts: num('week_starts'), leave_hours_per_day: num('leave_hours_per_day'),
      paid_breaks: $$('input[name=paid_breaks]:checked', f).map((c) => c.value), paid_leave_types: $$('input[name=paid_leave_types]:checked', f).map((c) => c.value) };
    if (d.can_edit_manager_payday) Object.assign(body, { manager_payday: num('manager_payday'), manager_frequency: f.elements.manager_frequency.value, manager_pay_lag_days: num('manager_pay_lag_days'), manager_pay_limit: num('manager_pay_limit') });
    const err = $('[data-error]', f); err.classList.add('hidden');
    try { const x = await api('PUT', '/api/payroll/settings', body); toast(x.problems?.length ? 'Pay rules saved, but the pay schedule is below the state rule' : 'Pay rules saved', x.problems?.length ? 'error' : 'ok'); await payrollRulesTab(box, pid); } catch (x) { err.textContent = x.message; err.classList.remove('hidden'); }
  });
}

// ---------------------------------------------------------------- my pay (employee and manager)
async function viewMyPay(el) {
  const draw = async () => {
    const [d, pay] = await Promise.all([api('GET', '/api/me/payroll'), api('GET', '/api/me/pay')]);
    const m = d.month; const who = d.handled_by === 'owner' ? 'the owner' : 'your manager';
    const waiting = d.statements.filter((s) => s.can_request);
    const stText = (s) => (s.payout_status ? payoutPill(s.payout_status, s.payout_scheduled) : s.run_status === 'approved' ? pill('on_break', `Authorized · pay day ${fYmd(s.payout_date)}`) : s.review === 'returned' ? pill('late', 'Being corrected') : s.open_disputes ? pill('late', 'Question sent') : pill(...REVIEW_PILL[s.review]));
    el.innerHTML = `${pageHead({ title: isManager() ? 'My pay' : 'My salary & payslips', sub: `Your pay at ${esc(d.property_name)}, in US dollars, paid ${esc(d.frequency_text.toLowerCase())}. Your rates are set by ${who}; you cannot change them.` })}
      ${waiting.length ? `<div class="note-box">${icon('alert')}<div><b>Please check your ${waiting.map((s) => esc(monthText(s.period))).join(', ')} pay</b><div class="hint">Then send your payroll review request to ${who}, with a question if something is wrong.${waiting[0].request_until ? ` Possible until ${esc(fYmd(waiting[0].request_until))}.` : ''}</div></div><button class="btn btn-primary" data-open="${waiting[0].id}">Check now</button></div>` : ''}
      <div class="tiles">${tile('Regular rate', d.current ? `${money(d.current.hourly)}/h` : 'Not set', d.current ? `Since ${fYmd(d.current.effective_from)}` : `Ask ${who}`, d.current ? null : 'warning', 'dollar')}
        ${tile('Overtime rate', d.current ? `${money(d.current.overtime)}/h` : '—', 'For overtime hours', null, 'timer')}
        ${tile('This pay period so far', money(m.gross), `${esc(m.period_label)} · ${hrsOf(m.totals.payable_minutes)} paid · about ${money(m.net)} after taxes and deductions`, null, 'chart')}
        ${tile('Estimated for the period', money(m.projected_gross), `${m.remaining_scheduled_minutes ? `If you work your ${hrsOf(m.remaining_scheduled_minutes)} of shifts left` : 'Gross, before deductions'} · paid ${esc(fYmd(d.pay_date))}`, null, 'calendar')}</div>
      ${d.upcoming.length ? `<div class="note-box ok">${icon('dollar')}<div><b>New rate from ${esc(fYmd(d.upcoming[0].effective_from))}: ${money(d.upcoming[0].hourly)}/h, overtime ${money(d.upcoming[0].overtime)}/h</b></div></div>` : ''}
      ${m.warnings.length ? `<div class="note-box">${icon('alert')}<div><b>Things that affect this pay period</b><ul class="hint">${m.warnings.map((w) => `<li>${w.date ? `${esc(fYmd(w.date))}: ` : ''}${esc(w.text)}</li>`).join('')}</ul></div></div>` : ''}
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Pay statements & salary slips</h3><div class="sub">One for each pay period, after ${who} calculates it. Your salary slip is ready when the payment arrives.</div></div></div>
        <div class="table-wrap">${d.statements.length ? `<table class="table"><thead><tr><th>Pay period</th><th class="right">Gross</th><th class="right">Taxes</th><th class="right">Deductions</th><th class="right">Net</th><th>Status</th><th></th></tr></thead><tbody>
        ${d.statements.map((s) => `<tr><td><button class="link-btn" data-open="${s.id}"><b>${esc(monthText(s.period))}</b></button><div class="hint">${esc(s.number)}</div></td><td class="right">${money(s.gross)}</td><td class="right">${money(s.taxes)}</td><td class="right">${money(s.deductions)}</td>
          <td class="right"><b>${money(s.net)}</b></td><td>${stText(s)}</td><td class="right"><div class="row row-end">${s.can_request ? `<button class="btn btn-sm btn-primary" data-open="${s.id}">Check</button>` : `<button class="btn btn-sm" data-open="${s.id}">View</button>`}
          <a class="btn btn-sm btn-ghost btn-icon" href="/api/payslips/${s.id}/pdf" aria-label="Download ${esc(monthText(s.period))} as PDF" title="${s.payout_status === 'processed' ? 'Salary slip' : 'Pay statement'} (PDF)">${icon('download')}</a></div></td></tr>`).join('')}</tbody></table>`
        : emptyState('No statements yet', 'note', `Your first statement appears after ${who} calculates a pay period.`)}</div></div>
      <div class="grid-2 even card-gap"><div class="card"><div class="card-head"><div class="grow"><h3>Bank account</h3><div class="sub">Where your pay goes</div></div></div><div id="mp-bank"></div>${testModeNote(pay.config)}</div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Payments</h3><div class="sub">Money sent to you</div></div></div>
        ${pay.payouts.length ? `<ul class="list compact">${pay.payouts.map((p) => `<li class="list-item"><div class="grow"><b>${money(p.amount)}</b> · ${esc(monthText(p.period))} <span class="faint">${esc(p.reference)}</span>
          <div class="hint">${p.completed_at ? esc(fDateTime(p.completed_at, homeTz())) : esc(timeAgo(p.created_at))} · ••${esc(p.account_last4)}${p.utr ? ` · bank ref ${esc(p.utr)}` : ''}${p.failure_reason ? ` · ${esc(p.failure_reason)}` : ''}</div></div>${payoutPill(p.status, p.provider_status === 'scheduled' && p.pay_date)}</li>`).join('')}</ul>`
        : emptyState('No payments yet', 'card')}</div></div>
      ${d.taxes_by_provider ? `<div class="card card-gap"><div class="card-head"><div class="grow"><h3>Tax details</h3><div class="sub">From your Form W-4. They decide how much federal tax is taken from your pay.</div></div><button class="btn" id="mp-tax">${d.tax_profile ? 'Change' : 'Add tax details'}</button></div><p class="card-pad">${taxText(d.tax_profile)}</p></div>` : ''}
      ${d.history.length > 1 ? `<div class="card card-gap"><div class="card-head"><div class="grow"><h3>Rate history</h3></div></div><ul class="list compact">${d.history.map((r) => `<li class="list-item"><div class="grow"><b>${money(r.hourly)}/h</b> · overtime ${money(r.overtime)}/h</div><span class="faint">from ${esc(fYmd(r.effective_from))}</span></li>`).join('')}</ul></div>` : ''}`;
    $('#mp-tax', el)?.addEventListener('click', () => taxModal({ title: 'Your tax details', sub: 'The same answers as on your Form W-4. Your payer can see them.', d, url: '/api/me/tax-profile', done: draw }));
    bankAccountBox($('#mp-bank', el), { account: pay.account, cfg: pay.config, base: '/api/me', onChange: draw });
    $$('[data-open]', el).forEach((b) => b.addEventListener('click', () => slipModal(Number(b.dataset.open), { onAnswer: draw })));
    if (pay.payouts.some((p) => p.status === 'processing' && p.provider_status !== 'scheduled')) refreshPayouts(draw);
  };
  await draw();
}

// ---------------------------------------------------------------- super admin: every hotel, view only
async function viewPayrollOverview(el) {
  let month = prevMonth(monthOf());
  const draw = async () => {
    const d = await api('GET', `/api/payroll/overview${qs({ period: month })}`);
    const t = d.totals; const p = d.payouts;
    const runCell = (list) => (list.length ? list.map((r) => `<div class="run-line"><a href="#/payroll/${r.id}">${esc(r.period_label)}</a> ${runPill(r)}<div class="hint">${peopleText(r.people)} · ${money(r.net)} net${r.open_disputes ? ` · ${plural(r.open_disputes, 'open question')}` : ''}</div></div>`).join('') : '<span class="faint">Not started</span>');
    const sum = (list, k) => list.reduce((x, r) => x + r[k], 0);
    el.innerHTML = `${pageHead({ title: 'Payroll', sub: 'Every hotel\'s payroll, payments and staff questions. View only: owners and managers run payroll.' })}
      ${testModeNote(d.config)}
      <div class="row wrap range-row"><label class="label" for="po-month">Month</label><input class="input pay-month" type="month" id="po-month" value="${esc(month)}" max="${esc(monthOf())}"><span class="grow"></span>${exportButtons('po-exp')}</div>
      <div class="tiles">${tile('Gross payroll', money(t.gross), `${t.people} people`, null, 'dollar')}${tile('Net payroll', money(t.net), `${money(t.taxes)} taxes · ${t.approved} of ${t.runs} payrolls authorized`, null, 'card')}
        ${tile('Paid', money(p.processed?.amount || 0), `${p.processing?.count || 0} on the way`, null, 'check')}${tile('Open questions', t.open_disputes, 'All months', t.open_disputes ? 'warning' : null, t.open_disputes ? null : 'check')}</div>
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Hotels</h3><div class="sub">${esc(monthText(month))}</div></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Hotel</th><th>Owner</th><th>Employees</th><th>Managers</th></tr></thead><tbody>
        ${d.hotels.map((h) => `<tr><td><b>${esc(h.name)}</b><div class="hint">${esc(h.city || '')}${h.active ? '' : ' · inactive'}</div>
          <div class="hint">Employees ${esc(h.schedule.employee.toLowerCase())} · managers ${esc(h.schedule.manager.toLowerCase())}${h.state ? '' : ' · state not set'}</div>
          ${h.schedule_problems.length ? pill('late', 'Pay schedule below state rule') : ''}</td><td>${esc(h.owner_name || '-')}</td><td>${runCell(h.employee)}</td><td>${runCell(h.manager)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="grid-2 even card-gap"><div class="card"><div class="card-head"><div class="grow"><h3>Questions about pay</h3></div></div>${d.disputes.length ? `<ul class="list compact">${d.disputes.slice(0, 15).map((x) => `<li class="list-item"><div class="grow"><b>${esc(x.name)}</b> <span class="faint">${esc(x.property_name)} · ${esc(monthText(x.period))}</span><div class="hint">“${esc(x.message)}”</div></div>${x.status === 'open' ? pill('late', 'Open') : pill('on_duty', 'Answered')}</li>`).join('')}</ul>` : emptyState('No questions', 'check')}</div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Failed payments</h3></div></div>${d.failed.length ? `<ul class="list compact">${d.failed.map((x) => `<li class="list-item"><div class="grow"><b>${esc(x.name)}</b> · ${money(x.amount)} <span class="faint">${esc(x.property_name)} · ${esc(x.reference)}</span><div class="hint">${esc(x.failure_reason || '')}</div></div>${payoutPill(x.status)}</li>`).join('')}</ul>` : emptyState('No failed payments', 'check')}</div></div>
      <div class="card card-gap"><div class="card-head"><div class="grow"><h3>Recent rate changes</h3><div class="sub">Who changed whose hourly rate</div></div></div><div class="table-wrap">${d.rate_changes.length ? `<table class="table"><thead><tr><th>Person</th><th>Hotel</th><th class="right">Regular</th><th class="right">Overtime</th><th>From</th><th>Set by</th></tr></thead><tbody>
        ${d.rate_changes.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.property_name)}</td><td class="right">${money(r.hourly)}</td><td class="right">${money(r.overtime)}</td><td>${esc(fYmd(r.effective_from))}</td><td>${esc(r.set_by || '-')} <span class="faint">${esc(ROLE_LABEL[r.set_by_role] || '')} · ${esc(timeAgo(r.set_at))}</span></td></tr>`).join('')}</tbody></table>` : emptyState('No rates set yet', 'dollar')}</div></div>`;
    $('#po-month', el).addEventListener('change', (e) => { if (e.target.value) { month = e.target.value; draw(); } });
    bindExport('po-exp', () => ({ name: `payroll-${month}`, title: `Payroll ${monthText(month)}`, sub: 'All hotels',
      headers: ['Hotel', 'Owner', 'Employees pay periods', 'Employees people', 'Employees net', 'Managers pay periods', 'Managers people', 'Managers net'],
      rows: d.hotels.map((h) => [h.name, h.owner_name || '', h.employee.map((r) => `${r.period_label} (${r.status})`).join('; ') || 'not started', sum(h.employee, 'people'), sum(h.employee, 'net').toFixed(2),
        h.manager.map((r) => `${r.period_label} (${r.status})`).join('; ') || 'not started', sum(h.manager, 'people'), sum(h.manager, 'net').toFixed(2)]) }));
  };
  await draw();
}
