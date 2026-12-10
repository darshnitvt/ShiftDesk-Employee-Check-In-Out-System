// ShiftDesk front-end - vanilla JS single-page app (no build step).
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
  in: { label: 'Checked in', icon: 'login', title: 'Check in', btn: 'btn-in' },
  out: { label: 'Checked out', icon: 'logout', title: 'Check out', btn: 'btn-out' },
  break_start: { label: 'Break started', icon: 'coffee', title: 'Start a break', btn: 'btn-break' },
  break_end: { label: 'Break ended', icon: 'play', title: 'End break', btn: 'btn-primary' },
};
const pill = (status, label) => `<span class="pill ${status}"><span class="dot"></span>${esc(label ?? STATUS[status] ?? status)}</span>`;

/* ============================================================ state + api */
const S = {
  me: null, settings: null, meta: null, props: [],
  prop: localStorage.getItem('sd-prop') || '',
  timers: [], observers: [], crumbs: [],
};
const isAdmin = () => S.me?.role === 'superadmin';
const homeTz = () => (isAdmin() ? S.settings.timezone : S.me.timezone);

async function api(method, url, body) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
  let res;
  try { res = await fetch(url, opts); } catch { throw Object.assign(new Error('Cannot reach the server. Check your connection.'), { status: 0 }); }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status });
    if (res.status === 401 && S.me && !url.includes('/auth/login')) { S.me = null; toast('Your session has ended. Please sign in again.', 'error'); viewLogin(); }
    throw err;
  }
  return data;
}

function every(ms, fn) { S.timers.push(setInterval(fn, ms)); }
function clearTimers() { S.timers.forEach(clearInterval); S.timers = []; S.observers.forEach((o) => o.disconnect()); S.observers = []; }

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
  try { localStorage.setItem('sd-theme', theme); } catch { /* ignore */ }
  $$('[data-theme-toggle]').forEach((b) => { b.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon'); b.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`); });
}
const curTheme = () => document.documentElement.getAttribute('data-theme');
const themeBtn = (cls = 'btn btn-ghost btn-icon') => `<button class="${cls}" type="button" data-theme-toggle aria-label="Toggle theme">${icon(curTheme() === 'dark' ? 'sun' : 'moon')}</button>`;
document.addEventListener('click', (e) => { if (e.target.closest('[data-theme-toggle]')) setTheme(curTheme() === 'dark' ? 'light' : 'dark'); });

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
  setTimeout(() => ($('input:not([type=hidden]):not([type=checkbox]):not([disabled]), select, textarea', form) || $('[data-submit]', form))?.focus(), 30);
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
const N = { list: [], loaded: false, toasted: new Set(), dismissed: new Set(JSON.parse(localStorage.getItem('sd-dismissed') || '[]')) };
const NOTE_ICON = { break_overdue: 'coffee', break_ending: 'coffee', missing_checkout: 'logout', not_checked_in: 'clock', overtime: 'timer', overtime_soon: 'timer',
  late: 'alert', security: 'lock', no_manager: 'building', announcement: 'megaphone' };
const visibleNotes = (pid) => N.list.filter((n) => !N.dismissed.has(n.id) && (!pid || n.property_id === Number(pid)));
function saveDismissed() { localStorage.setItem('sd-dismissed', JSON.stringify([...N.dismissed])); }

async function pollNotifications() {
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
  const href = n.staff_id ? `#/staff/${n.staff_id}` : n.link || '';
  return `<li class="note-item ${n.severity}">
    <span class="note-ic">${icon(NOTE_ICON[n.type] || 'bell')}</span>
    <${href ? `a href="${href}"` : 'div'} class="note-body">
      <span class="note-title">${esc(n.title)}</span>
      <span class="note-msg">${esc(n.message)}</span>
      <span class="note-meta">${isAdmin() && n.property_name ? `${esc(n.property_name)} · ` : ''}${n.author ? `From ${esc(n.author)} · ` : ''}${esc(timeAgo(n.at))}</span>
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
  if (panel) panel.innerHTML = list.length ? list.map(noteItem).join('') : `<li>${emptyState("You're all caught up", 'check', 'Alerts about breaks, late arrivals and missed check-outs appear here.')}</li>`;
}
function renderNotePanels() {
  $$('[data-note-panel]').forEach((p) => {
    const list = visibleNotes(p.dataset.property || '');
    const limit = Number(p.dataset.limit || 6);
    const count = $(`[data-note-count="${p.dataset.notePanel}"]`);
    if (count) count.innerHTML = list.length ? pill(list.some((n) => n.severity === 'critical') ? 'late' : list.some((n) => n.severity === 'warning') ? 'on_break' : 'brand', `${list.length} active`) : pill('on_duty', 'All clear');
    p.innerHTML = list.length ? `<ul class="note-list">${list.slice(0, limit).map(noteItem).join('')}</ul>${list.length > limit ? `<button class="btn btn-ghost btn-sm more-notes" data-open-bell>View all ${list.length} alerts</button>` : ''}`
      : emptyState('All clear', 'check', 'No breaks running over, no missed check-ins.');
  });
}
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-dismiss]');
  if (d) { e.preventDefault(); e.stopPropagation(); N.dismissed.add(d.dataset.dismiss); saveDismissed(); renderBell(); renderNotePanels(); return; }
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
const ROUTES = {
  dashboard: { title: () => (isAdmin() ? 'Overview' : 'Dashboard'), icon: 'dashboard', render: (el) => (isAdmin() ? viewOverview(el) : viewPropertyDashboard(el, S.me.property_id)) },
  clock: { title: 'Time clock', icon: 'clock', manager: true, render: viewClock },
  staff: { title: () => (isAdmin() ? 'Staff directory' : 'Staff'), icon: 'users', render: viewStaff, detail: viewProfile },
  logs: { title: 'Attendance logs', icon: 'list', render: viewLogs },
  reports: { title: () => (isAdmin() ? 'Reports & payroll' : 'Reports'), icon: 'chart', render: viewReports },
  properties: { title: 'Properties', icon: 'building', admin: true, render: viewProperties, detail: viewPropertyDashboard },
  users: { title: 'Managers', icon: 'shield', admin: true, render: viewUsers },
  announcements: { title: 'Announcements', icon: 'megaphone', admin: true, render: viewAnnouncements },
  audit: { title: 'Audit log', icon: 'history', admin: true, render: viewAudit },
  settings: { title: 'Settings', icon: 'settings', admin: true, render: viewSettings },
};
const routeTitle = (k) => (typeof ROUTES[k].title === 'function' ? ROUTES[k].title() : ROUTES[k].title);

async function loadSession() {
  try {
    const d = await api('GET', '/api/me');
    S.me = d.user; S.settings = d.settings;
    [S.props, S.meta] = await Promise.all([api('GET', '/api/properties'), api('GET', '/api/meta')]);
    return true;
  } catch { return false; }
}

async function router() {
  clearTimers();
  $('#modal-root').innerHTML = '';
  if (!S.me && !(await loadSession())) return viewLogin();
  const [name, idPart] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  const r = ROUTES[name];
  if (!r || (r.admin && !isAdmin()) || (r.manager && isAdmin()) || (idPart && !r.detail)) { location.replace('#/dashboard'); return; }
  S.crumbs = isAdmin() ? [[routeTitle(name)]] : [[S.me.property_name], [routeTitle(name)]];
  renderShell(name);
  const content = $('#content');
  content.innerHTML = skeleton();
  window.scrollTo(0, 0);
  try {
    if (idPart) await r.detail(content, Number(idPart)); else await r.render(content);
    content.classList.remove('enter'); void content.offsetWidth; content.classList.add('enter');
  } catch (err) {
    if (err.status === 401) return;
    content.innerHTML = `<div class="card">${emptyState(err.message, 'alert')}</div>`;
  }
  renderCrumbs(); setMeters(content); renderBell(); renderNotePanels();
  if (S.me.must_change_password) changePasswordModal(true);
}
window.addEventListener('hashchange', router);

/* ============================================================ shell */
function navGroups() {
  if (!isAdmin()) return [[null, ['dashboard', 'clock', 'staff', 'logs', 'reports']]];
  return [[null, ['dashboard']], ['Manage', ['properties', 'users', 'staff', 'announcements']], ['Insights', ['logs', 'reports']], ['System', ['audit', 'settings']]];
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
  const bottom = isAdmin() ? [['dashboard', 'Overview'], ['properties', 'Properties'], ['staff', 'Staff'], ['reports', 'Reports']] : [['dashboard', 'Home'], ['clock', 'Clock'], ['staff', 'Staff'], ['logs', 'Logs']];
  $('#app').className = '';
  $('#app').innerHTML = `
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/dashboard"><span class="brand-mark">${icon('clock')}</span>
        <span class="brand-text"><span class="brand-name">ShiftDesk</span><span class="brand-sub">${esc(S.settings.company_name)}</span></span></a>
      <nav class="nav" aria-label="Main">${navHtml}</nav>
      <div class="sidebar-foot">
        ${isAdmin()
    ? `<div class="side-card"><span class="side-ic">${icon('shield')}</span><span class="side-text"><b>Owner access</b><span>${S.props.length} properties</span></span></div>`
    : `<div class="side-card"><span class="side-ic">${icon('building')}</span><span class="side-text"><b>${esc(S.me.property_name)}</b><span>${esc(S.me.property_city || '')}</span></span></div>`}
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
          <button class="user-btn" id="user-btn" aria-haspopup="true" aria-controls="user-dropdown" aria-expanded="false" aria-label="Account menu">${avatar(S.me.name, 'sm')}<span class="user-name">${esc(firstName(S.me.name))}</span></button>
          <div class="dropdown user-dropdown hidden" id="user-dropdown">
            <div class="dd-user">${avatar(S.me.name)}<div><b>${esc(S.me.name)}</b><span>${esc(S.me.email)}</span><span class="role-tag">${isAdmin() ? 'Owner · Super admin' : `Manager · ${esc(S.me.property_name)}`}</span></div></div>
            <button class="dd-item" id="btn-profile">${icon('user')}My profile</button>
            <button class="dd-item" id="btn-pw">${icon('key')}Change password</button>
            <div class="dd-sep"></div>
            <button class="dd-item danger" id="btn-logout">${icon('logout')}Sign out</button>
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
  $('#btn-logout').onclick = async () => { try { await api('POST', '/api/auth/logout'); } catch { /* ignore */ } S.me = null; N.list = []; N.loaded = false; location.hash = '#/login'; viewLogin(); };
  $('#btn-pw').onclick = () => { closeDropdowns(); changePasswordModal(false); };
  $('#banner-pw')?.addEventListener('click', () => changePasswordModal(false));
  $('#btn-profile').onclick = () => { closeDropdowns(); myProfileModal(); };
  $('#dismiss-all').onclick = (e) => { e.stopPropagation(); visibleNotes().forEach((n) => N.dismissed.add(n.id)); saveDismissed(); renderBell(); renderNotePanels(); };
  pollNotifications(); every(30000, pollNotifications);
}

function myProfileModal() {
  openModal({
    title: 'My profile', sub: 'Your name and the email address you sign in with.',
    body: `<div class="field"><label for="mp-name">Full name</label><input class="input" id="mp-name" name="name" value="${esc(S.me.name)}" maxlength="80" required autocomplete="name"></div>
      <div class="field"><label for="mp-email">Email (used to sign in)</label><input class="input" id="mp-email" name="email" type="email" value="${esc(S.me.email)}" maxlength="120" required autocomplete="email"></div>`,
    submit: 'Save profile',
    onSubmit: async (f, close) => {
      const d = await api('PUT', '/api/me', { name: val(f, 'name'), email: val(f, 'email') });
      S.me = d.user; close(); toast('Profile updated'); router();
    },
  });
}

function changePasswordModal(forced) {
  openModal({
    title: forced ? 'Set a new password' : 'Change password',
    sub: forced ? 'Your password was set by the owner. Choose your own to continue.' : 'Other devices signed in to this account will be signed out.',
    dismissable: !forced, submit: 'Update password',
    body: `<div class="field"><label for="pw-cur">Current password</label><input class="input" id="pw-cur" name="current" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pw-new">New password</label><input class="input" id="pw-new" name="next" type="password" autocomplete="new-password" minlength="8" required>
      <span class="hint">At least 8 characters, with a letter and a number.</span></div>
      <div class="field"><label for="pw-new2">Confirm new password</label><input class="input" id="pw-new2" name="next2" type="password" autocomplete="new-password" required></div>`,
    onSubmit: async (f, close) => {
      if (f.elements.next.value !== f.elements.next2.value) throw new Error('The new passwords do not match');
      await api('POST', '/api/me/password', { current: f.elements.current.value, next: f.elements.next.value });
      S.me.must_change_password = false; S.me.default_password = false;
      close(); toast('Password updated'); router();
    },
  });
}

/* ============================================================ login */
function viewLogin() {
  clearTimers();
  $('#modal-root').innerHTML = '';
  if (location.hash !== '#/login') history.replaceState(null, '', '#/login');
  $('#app').className = '';
  $('#app').innerHTML = `
  <div class="login">
    <section class="login-art">
      <div class="ring"></div><div class="ring ring-2"></div>
      <div class="row"><span class="brand-mark">${icon('clock')}</span><b class="login-brand">ShiftDesk</b></div>
      <div>
        <h2>Every shift,<br>accounted for.</h2>
        <p>Attendance for every hotel and motel in your group - check-ins, breaks and hours, each in its property's own time zone.</p>
        <ul>
          <li>${icon('check')}One-tap check in, break and check out</li>
          <li>${icon('check')}Alerts when breaks run over or someone misses a shift</li>
          <li>${icon('check')}Late arrivals and overtime flagged automatically</li>
          <li>${icon('check')}Payroll-ready hours and labor cost reports</li>
        </ul>
      </div>
      <small class="login-foot">© ${new Date().getFullYear()} ShiftDesk</small>
    </section>
    <section class="login-form-wrap">
      <div class="theme-float">${themeBtn()}</div>
      <form class="login-form" id="login-form" novalidate>
        <span class="brand-mark lg">${icon('clock')}</span>
        <div><h1>Sign in</h1><p class="muted">Welcome back. Sign in to manage attendance.</p></div>
        <div class="field"><label for="l-email">Email</label><input class="input input-lg" id="l-email" name="email" type="email" autocomplete="username" placeholder="you@company.com" required></div>
        <div class="field"><label for="l-pw">Password</label>
          <div class="input-group"><input class="input input-lg" id="l-pw" name="password" type="password" autocomplete="current-password" required>
          <button class="btn btn-ghost btn-icon" type="button" id="l-show" aria-label="Show password">${icon('eye')}</button></div></div>
        <div class="error-box hidden" id="l-err" role="alert"></div>
        <button class="btn btn-primary btn-lg" type="submit" id="l-submit">Sign in ${icon('login')}</button>
        <p class="hint center">Forgot your password? Contact your administrator to reset it.</p>
      </form>
    </section>
  </div>`;
  const f = $('#login-form');
  $('#l-show').onclick = () => { const show = f.password.type === 'password'; f.password.type = show ? 'text' : 'password'; $('#l-show').setAttribute('aria-label', show ? 'Hide password' : 'Show password'); };
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#l-err'); err.classList.add('hidden');
    const btn = $('#l-submit'); btn.disabled = true;
    try {
      await api('POST', '/api/auth/login', { email: f.email.value, password: f.password.value });
      await loadSession();
      N.toasted.clear(); N.loaded = false;
      if (location.hash === '#/dashboard') router(); else location.hash = '#/dashboard';
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); } finally { btn.disabled = false; }
  });
  setTimeout(() => f.email.focus(), 30);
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
    <div class="when">${esc(fDate(e.at, e.timezone))}, ${esc(fTime(e.at, e.timezone))}${isAdmin() ? ` · ${esc(e.property_name)}` : ''}${e.note ? ` · “${esc(e.note)}”` : ''}</div></div></li>`;
}
/** Live break status against the allowance for its reason. */
function breakInfo(s) {
  const limit = S.settings.break_limits?.[s.last_reason] ?? 15;
  const left = limit - (Date.now() - Date.parse(s.last_at)) / 60000;
  if (left <= 0) return { cls: 'late', text: `Overdue ${fDur(-left * 60000)}`, limit };
  if (left <= 5) return { cls: 'on_break', text: `${Math.ceil(left)} min left`, limit };
  return { cls: 'brand', text: `${Math.ceil(left)} min left`, limit };
}
function notesCard(key, pid, title = 'Notifications', sub = 'Breaks, late arrivals and missed check-ins') {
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
  const d = await api('GET', '/api/overview');
  const tz = S.settings.timezone; const t = d.totals;
  S.props = await api('GET', '/api/properties');
  el.innerHTML = `
    ${pageHead({ eyebrow: esc(fDateLong(new Date(), tz)), title: `${greeting(tz)}, ${esc(firstName(S.me.name))}`,
    sub: `${t.properties} properties · ${t.staff} active staff · <b>${t.onDuty + t.onBreak}</b> working right now`,
    actions: `<button class="btn" id="ov-ann">${icon('megaphone')}<span>Announcement</span></button><button class="btn" id="ov-mgr">${icon('plus')}<span>Manager</span></button><button class="btn btn-primary" id="ov-prop">${icon('plus')}<span>Property</span></button>` })}
    <div class="tiles">
      ${tile('Working right now', t.onDuty + t.onBreak, `${t.onBreak} on break · ${t.staff} active staff`, 'good')}
      ${tile('Attendance today', t.attendance == null ? '—' : `${t.attendance}%`, t.scheduled ? `${t.present} of ${t.scheduled} scheduled have checked in` : 'No shifts have started yet', null, 'check')}
      ${tile('Late arrivals today', t.lateToday, t.notIn ? `${t.notIn} still not checked in` : 'Everyone scheduled is in', 'critical')}
      ${tile('Labor cost today', usd(t.laborToday), `${usd(t.laborWeek)} over the last 7 days`, null, 'dollar')}
    </div>
    <div class="section-title"><h3>Your properties</h3><a href="#/properties" class="link">Manage properties ${icon('chevron')}</a></div>
    <div class="prop-overview">${d.properties.map(propOverviewCard).join('') || `<div class="card">${emptyState('No properties yet', 'building', 'Add your first hotel or motel to get started.')}</div>`}</div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Hours worked</h3><div class="sub">All properties · last 7 days · ${fHours(t.hoursWeek)} total</div></div>${viewToggle('ov-toggle')}</div><div class="chart-box" id="ov-chart"></div></div>
      ${notesCard('ov', '', 'Needs your attention', 'Across every property, most urgent first')}
    </div>
    <div class="grid-2 even">
      <div class="card"><div class="card-head"><div class="grow"><h3>Labor cost by property</h3><div class="sub">Last 7 days · recorded hours × hourly rates</div></div></div>
        <div class="hbars">${laborBars(d.properties)}</div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Manager activity</h3><div class="sub">Are managers using ShiftDesk every day?</div></div><a class="btn btn-ghost btn-sm" href="#/users">All managers</a></div>
        <div class="table-wrap"><table class="table compact"><thead><tr><th>Manager</th><th>Last sign-in</th><th class="right">Punches (24h)</th></tr></thead><tbody>
        ${d.managers.filter((m) => m.active).map((m) => `<tr><td><div class="cell-person">${avatar(m.name, 'sm')}<div><div class="n">${esc(m.name)}</div><div class="s">${esc(m.property_name)}</div></div></div></td>
          <td>${esc(timeAgo(m.last_login))}${m.default_password ? ` ${pill('on_break', 'Initial password')}` : ''}</td><td class="right num">${m.punches_24h || '<span class="faint">0</span>'}</td></tr>`).join('')}</tbody></table></div></div>
    </div>`;
  chartWithTable(el, '#ov-chart', '#ov-toggle', weekChartData(d.chart), { format: fHours, noun: 'hours worked', legend: weekLegend }, ['Day', 'Hours worked']);
  N.list = d.notifications; renderNotePanels(); renderBell();
  $('#ov-prop').onclick = () => propertyModal(null, () => router());
  $('#ov-mgr').onclick = () => userModal(null, () => router());
  $('#ov-ann').onclick = () => announcementModal(() => router());
  every(60000, () => { if (!$('.modal-backdrop') && !$('.dropdown:not(.hidden)')) router(); });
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
      <div><span class="k">Labor today</span><span class="v num">${esc(usd(p.laborToday))}</span></div></div>
    <div class="po-foot">${mgr ? `${avatar(mgr.name, 'xs')}<span class="grow"><b>${esc(mgr.name)}</b> <span class="faint">· ${esc(timeAgo(mgr.last_login))}</span></span>` : `<span class="grow warn-text">${icon('alert')} No manager assigned</span>`}${status}</div>
  </a>`;
}
function laborBars(props) {
  const max = Math.max(...props.map((p) => p.laborWeek), 1);
  return [...props].sort((a, b) => b.laborWeek - a.laborWeek).map((p) => `<a class="hbar" href="#/properties/${p.id}"><span class="hbar-label">${esc(p.name)}</span>
    <span class="meter wide"><span class="meter-fill" data-w="${(p.laborWeek / max) * 100}"></span></span><span class="hbar-val num">${esc(usd(p.laborWeek))}</span></a>`).join('');
}

/* ============================================================ property dashboard */
async function viewPropertyDashboard(el, pid) {
  const d = await api('GET', `/api/dashboard${qs({ property_id: pid })}`);
  const p = d.property; const tz = p.timezone; const k = d.kpis;
  if (isAdmin()) setCrumbs([['Overview', '#/dashboard'], ['Properties', '#/properties'], [p.name]]);
  el.innerHTML = `
    ${isAdmin() ? `<a class="back-row" href="#/dashboard">${icon('back')}Overview</a>` : ''}
    ${pageHead({ eyebrow: `${esc(fDateLong(new Date(), tz))} · ${esc(fTime(new Date(), tz))} ${esc(tzShort(tz))}`,
    title: isAdmin() ? esc(p.name) : `${greeting(tz)}, ${esc(firstName(S.me.name))}`,
    sub: `${esc(p.type)} · ${esc(p.city)}${isAdmin() ? '' : ' · here is your property today'}`,
    actions: isAdmin() ? `<a class="btn" href="#/staff" id="pd-staff">${icon('users')}<span>Staff</span></a><a class="btn" href="#/reports" id="pd-rep">${icon('chart')}<span>Reports</span></a>`
      : `<a class="btn" href="#/staff">${icon('users')}<span>Staff</span></a><a class="btn btn-primary" href="#/clock">${icon('clock')}<span>Open time clock</span></a>` })}
    ${d.announcements.map((a) => `<div class="banner ${a.priority === 'high' ? 'warn' : 'info'}">${icon('megaphone')}<span><b>${esc(a.title)}</b>${a.body ? ` — ${esc(a.body)}` : ''}<span class="faint"> · ${esc(a.author || 'Owner')}, ${esc(timeAgo(a.created_at))}</span></span></div>`).join('')}
    <div class="tiles">
      ${tile('Working right now', k.onDuty + k.onBreak, `${k.onBreak} on break · ${k.staff} active staff`, 'good')}
      ${tile('Checked in today', k.scheduled ? `${k.present}/${k.scheduled}` : '—', k.scheduled ? 'Scheduled shifts that have started' : 'No shifts have started yet', null, 'check')}
      ${tile('Not checked in yet', k.notIn, k.notIn ? d.missing.slice(0, 2).map((m) => firstName(m.name)).join(', ') + (k.notIn > 2 ? ` +${k.notIn - 2}` : '') : 'Everyone scheduled is in', 'warning')}
      ${tile('Late arrivals today', k.lateToday, `Grace period ${S.settings.grace_minutes} min · ${fHours(k.hoursToday)} worked`, 'critical')}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Working right now</h3><div class="sub">Live status · break time counts down against its allowance</div></div>${isAdmin() ? '' : `<a class="btn btn-ghost btn-sm" href="#/clock">Time clock</a>`}</div>
        <ul class="people">${d.working.map((s) => workingRow(s, tz)).join('') || `<li>${emptyState('Nobody is on shift right now', 'users')}</li>`}</ul>
        ${d.missing.length ? `<div class="subhead">Not checked in yet</div><ul class="people">${d.missing.map((m) => `<li><a class="person" href="#/staff/${m.id}">${avatar(m.name, 'sm')}<span class="grow"><span class="n">${esc(m.name)}</span><span class="s">${esc(m.position)}</span></span>
          ${pill('late', `Due ${fTime(m.start, tz)}`)}</a></li>`).join('')}</ul>` : ''}</div>
      ${notesCard('pd', pid, 'Notifications', 'Breaks ending, overdue breaks, missed check-ins')}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><div class="grow"><h3>Hours worked</h3><div class="sub">Last 7 days</div></div>${viewToggle('pd-toggle')}</div><div class="chart-box" id="pd-chart"></div></div>
      <div class="card"><div class="card-head"><div class="grow"><h3>Recent activity</h3><div class="sub">Latest check-ins, breaks and check-outs</div></div><a class="btn btn-ghost btn-sm" href="#/logs">View all</a></div>
        ${d.recent.length ? `<ul class="feed">${d.recent.slice(0, 8).map(feedItem).join('')}</ul>` : emptyState('No activity yet', 'clock')}</div>
    </div>`;
  chartWithTable(el, '#pd-chart', '#pd-toggle', weekChartData(d.chart), { format: fHours, noun: 'hours worked', legend: weekLegend }, ['Day', 'Hours worked']);
  if (isAdmin()) $$('#pd-staff, #pd-rep', el).forEach((a) => a.addEventListener('click', () => { S.prop = String(pid); localStorage.setItem('sd-prop', S.prop); }));
  renderNotePanels();
  every(30000, () => { if (!$('.modal-backdrop') && !$('.dropdown:not(.hidden)')) router(); });
}
function workingRow(s, tz) {
  let right;
  if (s.status === 'on_break') { const b = breakInfo(s); right = `<span class="row-right"><span class="s">${esc(s.last_reason || 'Break')} since ${esc(fTime(s.last_at, tz))}</span>${pill(b.cls, b.text)}</span>`; }
  else right = `<span class="row-right"><span class="s">In since ${esc(fTime(s.in_at, tz))} · ${esc(fDur(s.shift?.workedMs || 0))}</span>${s.shift?.stale ? pill('late', 'No check-out') : pill('on_duty')}</span>`;
  return `<li><a class="person" href="#/staff/${s.id}">${avatar(s.name, 'sm')}<span class="grow"><span class="n">${esc(s.name)}</span><span class="s">${esc(s.position)}</span></span>${right}</a></li>`;
}

/* ============================================================ time clock (managers) */
async function viewClock(el) {
  const pid = S.me.property_id;
  const tz = S.me.timezone;
  let board = []; let filter = 'all'; let search = ''; let fetchedAt = new Date();
  el.innerHTML = `
    ${pageHead({ title: 'Time clock', sub: 'Record check-ins, breaks and check-outs. The time is taken from the server clock when you confirm.' })}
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
    if (s.status === 'off') return b('in', 'Check in');
    if (s.status === 'on_duty') return b('break_start', 'Break') + b('out', 'Check out');
    return b('break_end', 'End break') + b('out', 'Check out');
  };
  const infoFor = (s) => {
    if (s.status === 'off') return `<div><div class="k">Last activity</div><div class="v">${s.last_at ? `${esc(fDate(s.last_at, tz))}, ${esc(fTime(s.last_at, tz))}` : '-'}</div></div>
        <div><div class="k">Shift</div><div class="v">${esc(fShift(s.shift_start, s.shift_end))}</div></div>`;
    return `<div><div class="k">Checked in</div><div class="v">${esc(fTime(s.in_at, tz))}${s.in_late ? ` ${pill('late', `${s.in_late}m late`)}` : ''}</div></div>
      <div><div class="k">Worked so far</div><div class="v">${esc(fDur(s.shift?.workedMs || 0))}</div></div>
      <div><div class="k">Breaks</div><div class="v">${s.shift?.breaks || 0} · ${esc(fDur(s.shift?.breakMs || 0))}</div></div>
      <div><div class="k">Shift</div><div class="v">${esc(fShift(s.shift_start, s.shift_end))}</div></div>`;
  };
  const noteFor = (s) => {
    if (s.shift?.stale) return `<div class="note warn">${icon('alert')} <b>Missing check-out?</b> Checked in ${esc(fDur(Date.now() - Date.parse(s.in_at)))} ago.</div>`;
    if (s.status === 'on_break') {
      const b = breakInfo(s);
      return `<div class="note ${b.cls === 'late' ? 'danger' : ''}"><div class="row"><b>${esc(s.last_reason || 'Break')}</b><span class="grow faint">since ${esc(fTime(s.last_at, tz))} · ${b.limit} min allowed</span>${pill(b.cls, b.text)}</div>${s.last_note ? `<div>“${esc(s.last_note)}”</div>` : ''}</div>`;
    }
    return '';
  };
  const card = (s) => `<div class="card staff-card ${s.status}">
      <div class="top"><a href="#/staff/${s.id}" class="who-link">${avatar(s.name)}<span class="who"><span class="n">${esc(s.name)}</span><span class="p">${esc(s.position || 'Staff')}</span></span></a>${pill(s.status)}</div>
      <div class="info">${infoFor(s)}</div>${noteFor(s)}<div class="actions">${actionsFor(s)}</div></div>`;
  const draw = () => {
    const mine = board.find((s) => s.id === S.me.staff_id);
    $('#my-card').innerHTML = mine ? `<div class="row">${avatar(mine.name, 'lg')}<div class="grow"><div class="eyebrow">My attendance</div><h3>${esc(mine.name)}</h3><div class="hint">${esc(mine.position)} · ${esc(fShift(mine.shift_start, mine.shift_end))}</div></div>${pill(mine.status)}</div>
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
  every(30000, () => { if (!$('.modal-backdrop')) load().catch(() => {}); });
}

function punchModal(s, type, tz, done) {
  const ev = EVENT[type];
  const reasons = S.meta.breakReasons;
  const limits = S.settings.break_limits || {};
  const placeholders = { in: 'Optional - e.g. "Arrived late, bus delayed"', out: 'Optional - e.g. "Left early, approved"', break_end: 'Optional note', break_start: 'e.g. "Lunch in staff room" or "Family emergency - back in 30 min"' };
  const body = `
    <div class="stamp">${avatar(s.name, 'lg')}<div><div class="t" id="pm-time"></div><div class="d" id="pm-date"></div></div></div>
    ${type === 'break_start' ? `<div class="field"><span class="label">Reason for break</span><div class="chips" id="pm-reasons" role="radiogroup" aria-label="Reason for break">
      ${reasons.map((r, i) => `<button type="button" class="chip" role="radio" aria-checked="${i === 0}" aria-pressed="${i === 0}" data-reason="${esc(r)}">${esc(r)} <span class="count">${limits[r] ?? 15}m</span></button>`).join('')}</div></div>` : ''}
    <div class="field"><label for="pm-note" id="pm-note-label">${type === 'break_start' ? 'Details' : 'Note'}</label>
      <textarea class="textarea" id="pm-note" name="note" maxlength="300" placeholder="${esc(placeholders[type])}"></textarea>
      <span class="hint" id="pm-hint">${type === 'in' ? `Scheduled shift ${esc(fShift(s.shift_start, s.shift_end))}. Arriving more than ${S.settings.grace_minutes} min after the start is marked late.`
    : type === 'break_start' ? 'You will be alerted 5 minutes before the break allowance ends, and again if it runs over.' : 'Visible to managers and in attendance logs.'}</span></div>`;
  let reason = reasons[0];
  openModal({
    title: `${ev.title} - ${s.name}`, sub: `${esc(s.position || 'Staff')} · ${esc(s.property_name || S.me.property_name || '')}`,
    body, submit: `${icon(ev.icon)}Confirm ${ev.title.toLowerCase()}`, submitClass: ev.btn,
    onOpen: (form) => {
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
      const r = await api('POST', `/api/staff/${s.id}/punch`, { type, note, reason_type: type === 'break_start' ? reason : undefined });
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
  let pid = isAdmin() ? S.prop : '';
  let search = ''; let showInactive = false; let status = ''; let rows = [];
  el.innerHTML = `
    ${pageHead({ title: isAdmin() ? 'Staff directory' : 'Staff', sub: 'Select anyone to see their profile, contact details, attendance history and hours.',
    actions: `<button class="btn btn-primary" id="add-staff">${icon('plus')}<span>Add staff member</span></button>` })}
    <div class="filters">
      ${isAdmin() ? `<div class="field"><label for="st-prop">Property</label><select class="select select-sm" id="st-prop">${propertyOptions(pid)}</select></div>` : ''}
      <div class="field grow"><label for="st-search">Search</label><input class="input input-sm" id="st-search" placeholder="Name, position, phone or email"></div>
      <div class="field"><label for="st-status">Status now</label><select class="select select-sm" id="st-status"><option value="">Everyone</option><option value="on_duty">On duty</option><option value="on_break">On break</option><option value="off">Off duty</option></select></div>
      <label class="check"><input type="checkbox" id="st-inactive"> Show inactive</label>
    </div>
    <div class="card"><div class="card-head"><h3 id="st-count">Staff</h3></div><div class="table-wrap" id="st-table"></div></div>`;
  const load = async () => { rows = await api('GET', `/api/staff${qs({ property_id: pid, include_inactive: 1 })}`); draw(); };
  const draw = () => {
    const q = search.toLowerCase();
    const list = rows.filter((r) => (showInactive || r.active) && (!status || r.status === status) && (!q || `${r.name} ${r.position} ${r.phone} ${r.email}`.toLowerCase().includes(q)));
    $('#st-count').textContent = `${list.length} ${list.length === 1 ? 'person' : 'people'}`;
    $('#st-table').innerHTML = list.length ? `<table class="table clickable-rows"><thead><tr><th>Employee</th>${isAdmin() ? '<th>Property</th>' : ''}<th>Schedule</th><th>Phone</th><th>Now</th>${isAdmin() ? '<th class="right">Rate</th>' : ''}<th></th></tr></thead><tbody>
      ${list.map((r) => { const bi = r.status === 'on_break' ? breakInfo(r) : null; return `<tr data-href="#/staff/${r.id}"><td><a class="cell-person" href="#/staff/${r.id}">${avatar(r.name)}<span><span class="n">${esc(r.name)}${r.active ? '' : ' <span class="pill inactive">Inactive</span>'}</span><span class="s">${esc(r.position || '-')}${r.user_id ? ' · Manager' : ''}</span></span></a></td>
        ${isAdmin() ? `<td>${esc(r.property_name)}</td>` : ''}
        <td><span class="n2">${esc(fShift(r.shift_start, r.shift_end))}</span><span class="s">${esc(daysLabel(r.work_days))}</span></td>
        <td class="num">${r.phone ? `<a class="tel" href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a>` : '<span class="faint">-</span>'}</td>
        <td>${bi ? pill(bi.cls === 'late' ? 'late' : 'on_break', bi.cls === 'late' ? 'Break overdue' : 'On break') : pill(r.status)}</td>
        ${isAdmin() ? `<td class="right num">${r.hourly_rate ? `${esc(usd(r.hourly_rate))}/h` : '<span class="faint">-</span>'}</td>` : ''}
        <td class="right chev">${icon('chevron')}</td></tr>`; }).join('')}</tbody></table>`
      : emptyState('No staff found', 'users', 'Try a different search or filter.');
  };
  $('#st-prop')?.addEventListener('change', (e) => { pid = e.target.value; S.prop = pid; localStorage.setItem('sd-prop', pid); load(); });
  $('#st-search').addEventListener('input', (e) => { search = e.target.value; draw(); });
  $('#st-status').addEventListener('change', (e) => { status = e.target.value; draw(); });
  $('#st-inactive').addEventListener('change', (e) => { showInactive = e.target.checked; draw(); });
  $('#add-staff').onclick = () => staffModal(null, pid, load);
  el.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-href]'); if (tr) location.hash = tr.dataset.href;
  });
  await load();
}

function staffModal(s, pid, done) {
  const linked = !!s?.user_id;
  const days = new Set(String(s?.work_days ?? '1,2,3,4,5').split(',').filter(Boolean));
  openModal({
    title: s ? `Edit ${s.name}` : 'Add staff member', wide: true,
    sub: linked ? 'This person has a manager login - their name, email and status are managed under Managers.' : 'Fields marked * are required.',
    body: `<div class="form-section">Job &amp; schedule</div>
      <div class="form-grid">
      <div class="field"><label for="sf-name">Full name *</label><input class="input" id="sf-name" name="name" value="${esc(s?.name)}" ${linked ? 'disabled' : ''} required maxlength="80" autocomplete="off"></div>
      <div class="field"><label for="sf-pos">Position</label><input class="input" id="sf-pos" name="position" list="positions" value="${esc(s?.position)}" maxlength="60"><datalist id="positions">${POSITIONS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div>
      ${isAdmin() ? `<div class="field"><label for="sf-prop">Property *</label><select class="select" id="sf-prop" name="property_id" ${linked ? 'disabled' : ''}>${propertyOptions(s?.property_id || pid || S.props[0]?.id, { all: false })}</select></div>` : ''}
      <div class="field"><label for="sf-hire">Hire date</label><input class="input" id="sf-hire" name="hire_date" type="date" value="${esc(s?.hire_date || '')}"></div>
      <div class="field"><label for="sf-start">Shift starts *</label><input class="input" id="sf-start" name="shift_start" type="time" value="${esc(s?.shift_start || '09:00')}" required></div>
      <div class="field"><label for="sf-end">Shift ends *</label><input class="input" id="sf-end" name="shift_end" type="time" value="${esc(s?.shift_end || '17:00')}" required></div>
      <div class="field full"><span class="label">Working days *</span><div class="day-picker" role="group" aria-label="Working days">
        ${ORDER.map((d) => `<label><input type="checkbox" name="wd" value="${d}" ${days.has(String(d)) ? 'checked' : ''}><span>${DAY_SHORT[d]}</span></label>`).join('')}</div>
        <span class="hint">Used for "not checked in" alerts and absence tracking. Overnight shifts (e.g. 11 PM – 7 AM) are fine.</span></div>
      ${isAdmin() ? `<div class="field"><label for="sf-rate">Hourly rate (USD)</label><input class="input" id="sf-rate" name="hourly_rate" type="number" min="0" max="1000" step="0.25" value="${esc(s?.hourly_rate ?? '')}"><span class="hint">Only visible to you - used for labor cost.</span></div>` : ''}
      </div>
      <div class="form-section">Contact</div>
      <div class="form-grid">
      <div class="field"><label for="sf-phone">Phone</label><input class="input" id="sf-phone" name="phone" type="tel" value="${esc(s?.phone)}" maxlength="40" placeholder="(555) 555-0100"></div>
      <div class="field"><label for="sf-email">Email</label><input class="input" id="sf-email" name="email" type="email" value="${esc(s?.email)}" ${linked ? 'disabled' : ''} maxlength="120"></div>
      <div class="field full"><label for="sf-addr">Home address</label><input class="input" id="sf-addr" name="address" value="${esc(s?.address)}" maxlength="160"></div>
      <div class="field"><label for="sf-ename">Emergency contact</label><input class="input" id="sf-ename" name="emergency_name" value="${esc(s?.emergency_name)}" maxlength="100" placeholder="Name (relationship)"></div>
      <div class="field"><label for="sf-ephone">Emergency phone</label><input class="input" id="sf-ephone" name="emergency_phone" type="tel" value="${esc(s?.emergency_phone)}" maxlength="40"></div>
      <div class="field full"><label for="sf-notes">Notes</label><textarea class="textarea" id="sf-notes" name="notes" maxlength="1000" placeholder="Certifications, languages spoken, availability…">${esc(s?.notes)}</textarea></div>
      ${s && !linked ? `<label class="check full"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Active - inactive staff are hidden from the time clock</label>` : ''}
      </div>`,
    submit: s ? 'Save changes' : 'Add staff member',
    onSubmit: async (f, close) => {
      const wd = $$('input[name=wd]:checked', f).map((c) => c.value).sort().join(',');
      const body = { name: val(f, 'name') || s?.name, position: val(f, 'position'), phone: val(f, 'phone'), email: val(f, 'email') || s?.email || '',
        shift_start: val(f, 'shift_start'), shift_end: val(f, 'shift_end'), work_days: wd, hire_date: val(f, 'hire_date'),
        emergency_name: val(f, 'emergency_name'), emergency_phone: val(f, 'emergency_phone'), address: val(f, 'address'), notes: val(f, 'notes'),
        property_id: val(f, 'property_id') || s?.property_id };
      if (f.elements.hourly_rate) body.hourly_rate = val(f, 'hourly_rate');
      if (f.elements.active) body.active = f.elements.active.checked;
      if (!wd) throw new Error('Choose at least one working day');
      if (s) await api('PUT', `/api/staff/${s.id}`, body); else await api('POST', '/api/staff', body);
      close(); toast(s ? 'Profile updated' : `${body.name} added`); await done();
    },
  });
}

/* ============================================================ employee profile */
async function viewProfile(el, id) {
  let days = 30;
  const render = async () => {
    const d = await api('GET', `/api/staff/${id}?days=${days}`);
    const s = d.staff; const tz = s.timezone; const st = d.stats;
    setCrumbs(isAdmin() ? [['Staff directory', '#/staff'], [s.name]] : [[S.me.property_name], ['Staff', '#/staff'], [s.name]]);
    const tel = (n) => (n ? `tel:${n.replace(/[^\d+]/g, '')}` : '');
    const canPunch = !isAdmin() && s.active;
    const actionsFor = () => {
      if (!canPunch) return '';
      const b = (type, text) => `<button class="btn ${EVENT[type].btn}" data-punch="${type}">${icon(EVENT[type].icon)}${text}</button>`;
      return s.status === 'off' ? b('in', 'Check in') : s.status === 'on_duty' ? b('break_start', 'Break') + b('out', 'Check out') : b('break_end', 'End break') + b('out', 'Check out');
    };
    const live = s.status === 'on_break' ? (() => { const b = breakInfo(s); return `${esc(s.last_reason || 'Break')} since ${esc(fTime(s.last_at, tz))} ${pill(b.cls, b.text)}`; })()
      : s.status === 'on_duty' ? `Checked in at ${esc(fTime(s.in_at, tz))} · worked ${esc(fDur(s.shift?.workedMs || 0))}`
        : s.last_at ? `Last seen ${esc(fDate(s.last_at, tz))}, ${esc(fTime(s.last_at, tz))}` : 'No attendance recorded yet';
    const dl = (ic, k, v) => `<div class="dl-row"><span class="dl-ic">${icon(ic)}</span><div><dt>${k}</dt><dd>${v}</dd></div></div>`;
    const missingOut = (h) => h.open && Date.now() - Date.parse(h.start) > (shiftMins(s) + S.settings.missing_checkout_minutes) * 60000;
    const histStatus = (h) => (h.absent ? pill('late', 'Absent') : missingOut(h) ? pill('late', 'No check-out') : h.open ? pill('on_duty', 'In progress')
      : h.late ? pill('on_break', `Late ${h.late}m`) : pill('on_duty', 'On time'));
    el.innerHTML = `
      <a class="back-row" href="#/staff">${icon('back')}${isAdmin() ? 'Staff directory' : 'All staff'}</a>
      <div class="card profile-hero">
        ${avatar(s.name, 'xl')}
        <div class="grow ph-main">
          <div class="row wrap"><h2>${esc(s.name)}</h2>${pill(s.status)}${s.user_id ? '<span class="pill brand">Manager</span>' : ''}${s.active ? '' : '<span class="pill inactive">Inactive</span>'}</div>
          <div class="ph-sub">${esc(s.position || 'Staff')} · ${esc(s.property_name)}${s.hire_date ? ` · ${esc(tenure(s.hire_date))} with the team` : ''}</div>
          <div class="ph-live">${live}</div>
        </div>
        <div class="ph-actions">
          ${s.phone ? `<a class="btn" href="${esc(tel(s.phone))}">${icon('phone')}<span>Call</span></a>` : ''}
          ${s.email ? `<a class="btn" href="mailto:${esc(s.email)}">${icon('mail')}<span>Email</span></a>` : ''}
          <button class="btn" id="pf-edit">${icon('edit')}<span>Edit</span></button>
          ${actionsFor()}
        </div>
      </div>
      <div class="profile-grid">
        <aside class="profile-side">
          <div class="card"><div class="card-head"><h3>Contact &amp; details</h3></div><dl class="dl">
            ${dl('phone', 'Phone', s.phone ? `<a href="${esc(tel(s.phone))}">${esc(s.phone)}</a>` : '<span class="faint">Not provided</span>')}
            ${dl('mail', 'Email', s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : '<span class="faint">Not provided</span>')}
            ${dl('pin', 'Home address', s.address ? esc(s.address) : '<span class="faint">Not provided</span>')}
            ${dl('heart', 'Emergency contact', s.emergency_name || s.emergency_phone ? `${esc(s.emergency_name || '')}${s.emergency_phone ? `<br><a href="${esc(tel(s.emergency_phone))}">${esc(s.emergency_phone)}</a>` : ''}` : '<span class="faint">Not provided</span>')}
            ${dl('clock', 'Schedule', `${esc(fShift(s.shift_start, s.shift_end))}<br><span class="faint">${esc(daysLabel(s.work_days))}</span>`)}
            ${dl('calendar', 'Hired', s.hire_date ? `${esc(fYmd(s.hire_date, { month: 'long', day: 'numeric', year: 'numeric' }))}<br><span class="faint">${esc(tenure(s.hire_date))}</span>` : '<span class="faint">Not recorded</span>')}
            ${isAdmin() ? dl('dollar', 'Hourly rate', s.hourly_rate ? `${esc(usd(s.hourly_rate))} / hour` : '<span class="faint">Not set</span>') : ''}
            ${dl('id', 'Employee ID', `#${String(s.id).padStart(4, '0')} · ${d.lifetime.shifts} shifts recorded`)}
            ${s.notes ? dl('note', 'Notes', esc(s.notes)) : ''}
          </dl></div>
          <div class="card"><div class="card-head"><div class="grow"><h3>Today</h3><div class="sub">${esc(fDateLong(new Date(), tz))}</div></div></div>
            ${d.today.length ? `<ol class="timeline">${d.today.map((e) => `<li class="${e.type}"><span class="tl-dot">${icon(EVENT[e.type].icon)}</span><div><b>${esc(EVENT[e.type].label)}</b>${e.reason_type ? ` · ${esc(e.reason_type)}` : ''} <span class="num muted">${esc(fTime(e.at, tz))}</span>
              ${e.late_minutes ? pill('late', `${e.late_minutes}m late`) : ''}${e.note ? `<div class="s">“${esc(e.note)}”</div>` : ''}<div class="s faint">by ${esc(e.recorded_by_name || 'System')}</div></div></li>`).join('')}</ol>`
    : emptyState('No activity today', 'clock')}</div>
        </aside>
        <section class="profile-main">
          <div class="row wrap range-row"><div class="seg" role="group" aria-label="Period">${[7, 14, 30, 90].map((n) => `<button class="seg-btn" data-days="${n}" aria-pressed="${n === days}">${n} days</button>`).join('')}</div>
            <span class="grow hint">${esc(fYmd(d.from, { month: 'short', day: 'numeric' }))} – ${esc(fYmd(d.to, { month: 'short', day: 'numeric', year: 'numeric' }))}</span>
            <button class="btn btn-sm" id="pf-export">${icon('download')}Export</button></div>
          <div class="tiles">
            ${tile('Hours worked', fHours(st.hours), `${st.daysWorked} days · avg ${fHours(st.avgShift)} per shift${st.earnings != null ? ` · ${usd(st.earnings)}` : ''}`, null, 'timer')}
            ${tile('On-time rate', st.onTimeRate == null ? '—' : `${st.onTimeRate}%`, st.late ? `${st.late} late arrival${st.late > 1 ? 's' : ''} · ${st.lateMinutes} min total` : 'No late arrivals', null, 'check')}
            ${tile('Absences', st.absences, `of ${st.scheduledDays} scheduled days`, st.absences ? 'critical' : null, st.absences ? null : 'calendar')}
            ${tile('Breaks', st.breaks, `${fHours(st.breakHours)} in total`, null, 'coffee')}
          </div>
          <div class="card"><div class="card-head"><div class="grow"><h3>Hours per day</h3><div class="sub">Scheduled days with no hours are absences</div></div></div><div class="chart-box" id="pf-chart"></div></div>
          <div class="card"><div class="card-head"><div class="grow"><h3>Attendance history</h3><div class="sub">Every shift in this period with check-in, check-out and breaks</div></div></div>
            <div class="table-wrap">${d.history.length ? `<table class="table"><thead><tr><th>Date</th><th>Check in</th><th>Check out</th><th class="right">Worked</th><th class="right">Breaks</th><th>Status</th><th>Notes</th></tr></thead><tbody>
            ${d.history.map((h) => `<tr><td><span class="n2">${esc(fYmd(h.date))}</span></td>
              <td class="num">${h.absent ? '<span class="faint">-</span>' : esc(fTime(h.start, tz))}</td>
              <td class="num">${h.absent || !h.end ? '<span class="faint">-</span>' : esc(fTime(h.end, tz))}</td>
              <td class="right num">${h.absent ? '-' : esc(fDur(h.workedMs))}</td>
              <td class="right num">${h.absent ? '-' : `${h.breaks} · ${esc(fDur(h.breakMs))}`}</td>
              <td>${histStatus(h)}</td>
              <td class="notes-cell">${h.absent ? '<span class="faint">Scheduled, no check-in</span>' : esc([h.inNote, ...(h.reasons || []), h.outNote].filter(Boolean).join(' · ')) || '<span class="faint">-</span>'}</td></tr>`).join('')}
            </tbody></table>` : emptyState('No shifts in this period', 'calendar')}</div></div>
        </section>
      </div>`;
    barChart($('#pf-chart', el), d.chart.map((c) => ({ label: fYmd(c.date, days > 14 ? { month: 'numeric', day: 'numeric' } : { weekday: 'short' }), full: fYmd(c.date, { weekday: 'long', month: 'short', day: 'numeric' }),
      value: c.hours, extra: c.scheduled ? (c.hours ? 'Scheduled' : c.date === d.to ? 'Scheduled today' : 'Scheduled - absent') : 'Day off' })), { format: fHours, noun: 'worked', height: 200 });
    $$('[data-days]', el).forEach((b) => b.addEventListener('click', () => { days = Number(b.dataset.days); S.observers.forEach((o) => o.disconnect()); S.observers = []; render(); }));
    $('#pf-edit').onclick = () => staffModal(s, s.property_id, render);
    $$('[data-punch]', el).forEach((b) => b.addEventListener('click', () => punchModal(s, b.dataset.punch, tz, render)));
    $('#pf-export').onclick = () => downloadCsv(`${s.name.replace(/\W+/g, '_')}_${d.from}_to_${d.to}.csv`,
      ['Date', 'Check in', 'Check out', 'Worked (h)', 'Breaks', 'Break time (h)', 'Late (min)', 'Status', 'Notes'],
      d.history.map((h) => [h.date, h.absent ? '' : fTime(h.start, tz), h.end ? fTime(h.end, tz) : '', h.absent ? 0 : Math.round(h.workedMs / 360000) / 10,
        h.breaks || 0, h.absent ? 0 : Math.round(h.breakMs / 360000) / 10, h.late || '', h.absent ? 'Absent' : h.open ? 'Open' : h.late ? 'Late' : 'On time',
        [h.inNote, ...(h.reasons || []), h.outNote].filter(Boolean).join(' | ')]));
    setMeters(el);
  };
  await render();
}

/* ============================================================ logs */
async function viewLogs(el) {
  const today = ymdIn(new Date(), homeTz());
  const st = { property_id: isAdmin() ? S.prop : '', staff_id: '', from: addDays(today, -6), to: today, type: '', late: '' };
  let rows = [];
  el.innerHTML = `
    ${pageHead({ title: 'Attendance logs', sub: 'Every punch with day, date and time. Corrections keep the original time and are written to the audit log.',
    actions: `<button class="btn" id="lg-export">${icon('download')}<span>Export CSV</span></button>` })}
    <div class="filters">
      ${isAdmin() ? `<div class="field"><label for="lg-prop">Property</label><select class="select select-sm" id="lg-prop" data-k="property_id">${propertyOptions(st.property_id)}</select></div>` : ''}
      <div class="field"><label for="lg-staff">Staff</label><select class="select select-sm" id="lg-staff" data-k="staff_id"></select></div>
      <div class="field"><label for="lg-from">From</label><input class="input input-sm" type="date" id="lg-from" data-k="from" value="${st.from}"></div>
      <div class="field"><label for="lg-to">To</label><input class="input input-sm" type="date" id="lg-to" data-k="to" value="${st.to}"></div>
      <div class="field"><label for="lg-type">Action</label><select class="select select-sm" id="lg-type" data-k="type"><option value="">All actions</option>${Object.entries(EVENT).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="lg-late" data-k="late"> Late arrivals only</label>
    </div>
    <div class="card"><div class="card-head"><h3 id="lg-count">Entries</h3></div><div class="table-wrap" id="lg-table"></div></div>`;
  const loadStaff = async () => {
    const staff = await api('GET', `/api/staff${qs({ property_id: st.property_id, include_inactive: 1 })}`);
    $('#lg-staff').innerHTML = `<option value="">All staff</option>${staff.map((s) => `<option value="${s.id}">${esc(s.name)}${isAdmin() && !st.property_id ? ` - ${esc(s.property_name)}` : ''}</option>`).join('')}`;
  };
  const load = async () => {
    rows = await api('GET', `/api/events${qs(st)}`);
    $('#lg-count').textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? 'entry' : 'entries'}${rows.length >= 1000 ? ' (showing first 1,000)' : ''}`;
    $('#lg-table').innerHTML = rows.length ? `<table class="table"><thead><tr><th>Day &amp; date</th><th>Time</th><th>Staff</th>${isAdmin() ? '<th>Property</th>' : ''}<th>Action</th><th>Reason / note</th><th>Recorded by</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(fYmd(r.local_date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</td>
        <td class="num">${esc(fTime(r.at, r.timezone))}${r.edited_at ? `<div class="edited" title="${esc(`Originally ${fDateTime(r.original_at, r.timezone)} - changed by ${r.edited_by_name}: ${r.edit_reason}`)}">Edited</div>` : ''}</td>
        <td><a class="n" href="#/staff/${r.staff_id}">${esc(r.staff_name)}</a><div class="hint">${esc(r.position)}</div></td>${isAdmin() ? `<td>${esc(r.property_name)}</td>` : ''}
        <td><span class="row ev-${r.type}">${icon(EVENT[r.type].icon)}${esc(EVENT[r.type].label)}</span></td>
        <td>${r.reason_type ? `<b>${esc(r.reason_type)}</b> ` : ''}${r.note ? esc(r.note) : r.reason_type ? '' : '<span class="faint">-</span>'}${r.late_minutes ? ` ${pill('late', `${r.late_minutes}m late`)}` : ''}</td>
        <td class="muted">${esc(r.recorded_by_name || 'System')}</td>
        <td class="right"><button class="btn btn-sm btn-ghost" data-fix="${r.id}">${icon('edit')}Correct</button></td></tr>`).join('')}</tbody></table>`
      : emptyState('No entries for these filters', 'list', 'Widen the date range or clear a filter.');
  };
  $$('[data-k]', el).forEach((inp) => inp.addEventListener('change', async () => {
    st[inp.dataset.k] = inp.type === 'checkbox' ? (inp.checked ? '1' : '') : inp.value;
    if (inp.dataset.k === 'property_id') { st.staff_id = ''; S.prop = inp.value; localStorage.setItem('sd-prop', inp.value); await loadStaff(); }
    load().catch((e) => toast(e.message, 'error'));
  }));
  $('#lg-export').onclick = () => downloadCsv(`attendance_${st.from}_to_${st.to}.csv`,
    ['Date', 'Day', 'Time', 'Staff', 'Position', 'Property', 'Action', 'Break reason', 'Note', 'Late (min)', 'Recorded by', 'Edited', 'Edit reason'],
    rows.map((r) => [r.local_date, fYmd(r.local_date, { weekday: 'long' }), fTime(r.at, r.timezone), r.staff_name, r.position, r.property_name, EVENT[r.type].label,
      r.reason_type || '', r.note, r.late_minutes || '', r.recorded_by_name || '', r.edited_at ? 'Yes' : '', r.edit_reason || '']));
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-fix]'); if (b) correctModal(rows.find((r) => r.id === Number(b.dataset.fix)), load); });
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
      <div class="field full"><label for="cf-reason">Reason for correction (required)</label><input class="input" id="cf-reason" name="edit_reason" maxlength="200" placeholder="e.g. Forgot to check out - confirmed with the shift supervisor" required></div>
      <p class="hint full">${icon('lock')} The original time is kept, and this change is written to the audit log with your name.</p></div>`,
    submit: 'Save correction',
    onSubmit: async (f, close) => {
      await api('PATCH', `/api/events/${r.id}`, { date: val(f, 'date'), time: val(f, 'time'), note: val(f, 'note'), edit_reason: val(f, 'edit_reason') });
      close(); toast('Entry corrected'); pollNotifications(); await done();
    },
  });
}

/* ============================================================ reports */
async function viewReports(el) {
  const today = ymdIn(new Date(), homeTz());
  const st = { property_id: isAdmin() ? S.prop : '', from: addDays(today, -6), to: today };
  let data = null;
  const ranges = { today: [0, 0], week: [-6, 0], fortnight: [-13, 0], month: [-29, 0] };
  el.innerHTML = `
    ${pageHead({ title: isAdmin() ? 'Reports & payroll' : 'Reports', sub: isAdmin() ? 'Hours, breaks, punctuality and labor cost per person - ready for payroll.' : 'Hours, breaks and punctuality per person - ready for payroll.',
    actions: `<button class="btn" id="rp-print">${icon('printer')}<span>Print</span></button><button class="btn btn-primary" id="rp-export">${icon('download')}<span>Export CSV</span></button>` })}
    <div class="filters">
      ${isAdmin() ? `<div class="field"><label for="rp-prop">Property</label><select class="select select-sm" id="rp-prop" data-k="property_id">${propertyOptions(st.property_id)}</select></div>` : ''}
      <div class="field"><label for="rp-from">From</label><input class="input input-sm" type="date" id="rp-from" data-k="from" value="${st.from}"></div>
      <div class="field"><label for="rp-to">To</label><input class="input input-sm" type="date" id="rp-to" data-k="to" value="${st.to}"></div>
      <div class="chips" role="group" aria-label="Quick ranges">${Object.entries({ today: 'Today', week: '7 days', fortnight: '14 days', month: '30 days' }).map(([k, v]) => `<button class="chip" data-range="${k}" aria-pressed="${k === 'week'}">${v}</button>`).join('')}</div>
    </div>
    <div class="tiles" id="rp-tiles"></div>
    <div class="card"><div class="table-wrap" id="rp-table"></div></div>`;
  const load = async () => {
    data = await api('GET', `/api/reports${qs(st)}`);
    const rows = data.rows;
    const total = rows.reduce((a, r) => a + r.hours, 0);
    const shifts = rows.reduce((a, r) => a + r.days, 0);
    const late = rows.reduce((a, r) => a + r.late, 0);
    const cost = rows.reduce((a, r) => a + (r.cost || 0), 0);
    $('#rp-tiles').innerHTML = [
      tile('Total hours worked', fHours(total), `${fYmd(data.from)} – ${fYmd(data.to)}`, null, 'timer'),
      isAdmin() ? tile('Labor cost', usd(cost), total ? `${usd(cost / total)} average per hour` : 'No hours recorded', null, 'dollar') : tile('Days worked', shifts.toLocaleString(), `${rows.filter((r) => r.days).length} people worked`, null, 'users'),
      tile('Average shift', shifts ? fHours(total / shifts) : '—', 'Excluding breaks', null, 'clock'),
      tile('Late arrivals', late, `Break time ${fHours(rows.reduce((a, r) => a + r.breakHours, 0))}`, 'critical'),
    ].join('');
    const max = Math.max(...rows.map((r) => r.hours), 1);
    $('#rp-table').innerHTML = rows.length ? `<table class="table"><thead><tr><th>Staff</th>${isAdmin() ? '<th>Property</th>' : ''}<th class="right">Days</th><th>Hours worked</th><th class="right">Avg / day</th><th class="right">Breaks</th><th class="right">Late</th>${isAdmin() ? '<th class="right">Rate</th><th class="right">Cost</th>' : ''}</tr></thead><tbody>
      ${rows.map((r) => `<tr><td><a class="cell-person" href="#/staff/${r.id}">${avatar(r.name)}<span><span class="n">${esc(r.name)}</span><span class="s">${esc(r.position)}</span></span></a></td>
        ${isAdmin() ? `<td>${esc(r.property_name)}</td>` : ''}<td class="right num">${r.days}</td>
        <td><div class="row"><span class="num hrs">${fHours(r.hours)}</span><span class="meter"><span class="meter-fill" data-w="${(r.hours / max) * 100}"></span></span></div></td>
        <td class="right num">${r.days ? fHours(r.hours / r.days) : '-'}</td><td class="right num">${r.breaks} · ${fHours(r.breakHours)}</td>
        <td class="right">${r.late ? pill('late', `${r.late}× · ${r.lateMinutes}m`) : '<span class="faint">0</span>'}</td>
        ${isAdmin() ? `<td class="right num">${r.hourly_rate ? esc(usd(r.hourly_rate)) : '<span class="faint">-</span>'}</td><td class="right num"><b>${esc(usd(r.cost || 0))}</b></td>` : ''}</tr>`).join('')}</tbody></table>`
      : emptyState('No attendance in this range', 'chart');
    setMeters(el);
  };
  $$('[data-k]', el).forEach((inp) => inp.addEventListener('change', () => {
    st[inp.dataset.k] = inp.value;
    if (inp.dataset.k === 'property_id') { S.prop = inp.value; localStorage.setItem('sd-prop', inp.value); }
    $$('[data-range]', el).forEach((c) => c.setAttribute('aria-pressed', 'false'));
    load().catch((e) => toast(e.message, 'error'));
  }));
  $$('[data-range]', el).forEach((c) => c.addEventListener('click', () => {
    const [a, b] = ranges[c.dataset.range]; st.from = addDays(today, a); st.to = addDays(today, b);
    $('#rp-from').value = st.from; $('#rp-to').value = st.to;
    $$('[data-range]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    load().catch((e) => toast(e.message, 'error'));
  }));
  $('#rp-print').onclick = () => window.print();
  $('#rp-export').onclick = () => downloadCsv(`hours_report_${st.from}_to_${st.to}.csv`,
    ['Staff', 'Position', 'Property', 'Days worked', 'Hours worked', 'Avg hours/day', 'Breaks', 'Break hours', 'Late arrivals', 'Late minutes', ...(isAdmin() ? ['Hourly rate', 'Labor cost'] : [])],
    data.rows.map((r) => [r.name, r.position, r.property_name, r.days, r.hours, r.days ? Math.round((r.hours / r.days) * 10) / 10 : '', r.breaks, r.breakHours, r.late, r.lateMinutes,
      ...(isAdmin() ? [r.hourly_rate || '', r.cost || 0] : [])]));
  await load();
}

/* ============================================================ properties */
async function viewProperties(el) {
  const draw = async () => {
    S.props = await api('GET', '/api/properties');
    el.innerHTML = `
      ${pageHead({ title: 'Properties', sub: 'Every hotel and motel in your group. Each one runs on its own local time zone.',
    actions: `<button class="btn btn-primary" id="add-prop">${icon('plus')}<span>Add property</span></button>` })}
      <div class="prop-grid">${S.props.map((p) => `<div class="card prop-card">
        <div class="head"><span class="prop-icon">${icon('building')}</span><div class="grow"><h3>${esc(p.name)}</h3><div class="hint">${esc(p.type)} · ${esc(p.city || '-')}</div></div>${p.active ? '' : '<span class="pill inactive">Inactive</span>'}</div>
        <div class="prop-stats"><div><div class="k">Staff</div><div class="v num">${p.staff_count}</div></div><div><div class="k">Local time</div><div class="v num">${esc(fTime(new Date(), p.timezone))}</div></div><div><div class="k">Time zone</div><div class="v">${esc(tzShort(p.timezone))}</div></div></div>
        <div class="hint row">${icon('user')}<span>${p.managers ? `Manager: <b>${esc(p.managers)}</b>` : '<span class="warn-text">No manager assigned</span>'}</span></div>
        <div class="hint row">${icon('pin')}<span>${esc(p.address || '-')}${p.phone ? ` · ${esc(p.phone)}` : ''}</span></div>
        <div class="row"><a class="btn btn-sm btn-primary" href="#/properties/${p.id}">Open dashboard</a><button class="btn btn-sm" data-edit="${p.id}">${icon('edit')}Edit</button></div>
      </div>`).join('') || `<div class="card">${emptyState('No properties yet', 'building', 'Add your first hotel or motel.')}</div>`}</div>`;
    $('#add-prop').onclick = () => propertyModal(null, draw);
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => propertyModal(propById(b.dataset.edit), draw)));
  };
  await draw();
}

function propertyModal(p, done) {
  openModal({
    title: p ? `Edit ${p.name}` : 'Add property', wide: true,
    body: `<div class="form-grid">
      <div class="field full"><label for="pf-name">Property name *</label><input class="input" id="pf-name" name="name" value="${esc(p?.name)}" maxlength="80" required></div>
      <div class="field"><label for="pf-type">Type</label><select class="select" id="pf-type" name="type">${S.meta.propertyTypes.map((t) => `<option ${t === (p?.type || 'Hotel') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label for="pf-tz">Time zone</label><select class="select" id="pf-tz" name="timezone">${tzOptions(p?.timezone || S.settings.timezone)}</select></div>
      <div class="field full"><label for="pf-addr">Street address</label><input class="input" id="pf-addr" name="address" value="${esc(p?.address)}" maxlength="160"></div>
      <div class="field"><label for="pf-city">City, State</label><input class="input" id="pf-city" name="city" value="${esc(p?.city)}" maxlength="80" placeholder="Austin, TX"></div>
      <div class="field"><label for="pf-phone">Front desk phone</label><input class="input" id="pf-phone" name="phone" value="${esc(p?.phone)}" maxlength="40"></div>
      ${p ? `<label class="check full"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Active</label>` : ''}</div>`,
    submit: p ? 'Save changes' : 'Add property',
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name'), type: val(f, 'type'), timezone: val(f, 'timezone'), address: val(f, 'address'), city: val(f, 'city'), phone: val(f, 'phone') };
      if (f.elements.active) body.active = f.elements.active.checked;
      if (p) await api('PUT', `/api/properties/${p.id}`, body); else await api('POST', '/api/properties', body);
      S.props = await api('GET', '/api/properties');
      close(); toast(p ? 'Property updated' : 'Property added - now create a manager account for it'); await done();
    },
  });
}

/* ============================================================ managers (users) */
const genPassword = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz'; const d = '23456789'; const s = '@#$%!';
  const r = (set) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  return [r(a), r(a), r(a), r(a), r(a), r(a), r(d), r(d), r(s), r(a.slice(0, 24))].join('');
};

async function viewUsers(el) {
  const draw = async () => {
    const users = await api('GET', '/api/users');
    const initial = users.filter((u) => u.default_password && u.active).length;
    el.innerHTML = `
      ${pageHead({ title: 'Managers', sub: 'Only you can create sign-in accounts. Each manager runs one property and is added to its staff list automatically.',
    actions: `<button class="btn btn-primary" id="add-user">${icon('plus')}<span>Create manager</span></button>` })}
      ${initial ? `<div class="banner warn">${icon('lock')}<span><b>${initial} account${initial > 1 ? 's are' : ' is'} still using the initial password.</b> Use "Reset password" to give each person their own temporary password.</span></div>` : ''}
      <div class="card"><div class="table-wrap"><table class="table"><thead><tr><th>Account</th><th>Role &amp; property</th><th>Last sign-in</th><th class="right">Punches (24h)</th><th>Status</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr><td><div class="cell-person">${avatar(u.name)}<div><div class="n">${esc(u.name)}${u.id === S.me.id ? ' <span class="faint">(you)</span>' : ''}</div><div class="s">${esc(u.email)}</div></div></div></td>
        <td>${u.role === 'superadmin' ? '<span class="pill brand">Owner · Super admin</span>' : `<span class="n2">${esc(u.property_name || '-')}</span><span class="s">${esc(u.property_city || '')}</span>`}</td>
        <td class="muted">${esc(timeAgo(u.last_login))}</td><td class="right num">${u.role === 'manager' ? (u.punches_24h || '<span class="faint">0</span>') : '<span class="faint">-</span>'}</td>
        <td>${!u.active ? '<span class="pill inactive">Disabled</span>' : u.default_password ? pill('on_break', 'Initial password') : pill('on_duty', 'Active')}</td>
        <td class="right"><div class="row row-end"><button class="btn btn-sm" data-edit="${u.id}">${icon('edit')}Edit</button><button class="btn btn-sm btn-ghost" data-reset="${u.id}">${icon('key')}Reset password</button></div></td></tr>`).join('')}
      </tbody></table></div></div>`;
    $('#add-user').onclick = () => userModal(null, draw);
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => userModal(users.find((u) => u.id === Number(b.dataset.edit)), draw)));
    $$('[data-reset]', el).forEach((b) => b.addEventListener('click', () => resetModal(users.find((u) => u.id === Number(b.dataset.reset)), draw)));
  };
  await draw();
}

function userModal(u, done) {
  const pw = genPassword();
  openModal({
    title: u ? `Edit ${u.name}` : 'Create manager account', wide: true,
    body: `<div class="form-grid">
      <div class="field"><label for="uf-name">Full name *</label><input class="input" id="uf-name" name="name" value="${esc(u?.name)}" maxlength="80" required></div>
      <div class="field"><label for="uf-email">Email (used to sign in) *</label><input class="input" id="uf-email" name="email" type="email" value="${esc(u?.email)}" maxlength="120" required></div>
      <div class="field"><label for="uf-role">Role</label><select class="select" id="uf-role" name="role"><option value="manager" ${u?.role !== 'superadmin' ? 'selected' : ''}>Property manager</option><option value="superadmin" ${u?.role === 'superadmin' ? 'selected' : ''}>Super admin (full access)</option></select></div>
      <div class="field" id="uf-prop-wrap"><label for="uf-prop">Property *</label><select class="select" id="uf-prop" name="property_id">${propertyOptions(u?.property_id, { all: false })}</select></div>
      ${u ? `<label class="check full"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Account active - disabling signs the person out immediately</label>` : `
      <div class="field"><label for="uf-phone">Phone</label><input class="input" id="uf-phone" name="phone" type="tel" maxlength="40"></div><div></div>
      <div class="field"><label for="uf-start">Shift starts</label><input class="input" type="time" id="uf-start" name="shift_start" value="08:00"></div>
      <div class="field"><label for="uf-end">Shift ends</label><input class="input" type="time" id="uf-end" name="shift_end" value="17:00"></div>
      <div class="field full"><label for="uf-pw">Temporary password</label><div class="input-group"><input class="input num" id="uf-pw" name="password" value="${esc(pw)}" required><button type="button" class="btn" id="uf-gen">${icon('refresh')}New</button></div>
        <span class="hint">Share it privately. They will be asked to choose their own password the first time they sign in.</span></div>`}</div>`,
    submit: u ? 'Save changes' : 'Create account',
    onOpen: (f) => {
      const sync = () => { $('#uf-prop-wrap', f).classList.toggle('hidden', f.elements.role.value !== 'manager'); };
      f.elements.role.addEventListener('change', sync); sync();
      $('#uf-gen', f)?.addEventListener('click', () => { f.elements.password.value = genPassword(); });
    },
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name'), email: val(f, 'email'), role: val(f, 'role'), property_id: val(f, 'property_id') };
      if (u) { body.active = f.elements.active.checked; await api('PUT', `/api/users/${u.id}`, body); }
      else { Object.assign(body, { password: f.elements.password.value, phone: val(f, 'phone'), shift_start: val(f, 'shift_start'), shift_end: val(f, 'shift_end'), must_change_password: true }); await api('POST', '/api/users', body); }
      close(); toast(u ? 'Account updated' : `Account created for ${body.email}`);
      S.props = await api('GET', '/api/properties');
      await done();
    },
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

/* ============================================================ announcements */
async function viewAnnouncements(el) {
  const draw = async () => {
    const list = await api('GET', '/api/announcements?all=1');
    el.innerHTML = `
      ${pageHead({ title: 'Announcements', sub: 'Messages to your managers. They appear on their dashboard and in their notifications.',
    actions: `<button class="btn btn-primary" id="add-ann">${icon('megaphone')}<span>New announcement</span></button>` })}
      <div class="ann-list">${list.map((a) => `<div class="card ann ${a.active ? '' : 'archived'}">
        <span class="ann-ic ${a.priority}">${icon('megaphone')}</span>
        <div class="grow"><div class="row wrap"><h3>${esc(a.title)}</h3>${a.priority === 'high' ? pill('on_break', 'Important') : ''}${a.active ? '' : '<span class="pill inactive">Archived</span>'}</div>
          ${a.body ? `<p>${esc(a.body)}</p>` : ''}
          <div class="hint row">${icon('building')}<span>${esc(a.property_name || 'All properties')} · posted ${esc(timeAgo(a.created_at))}${a.author ? ` by ${esc(a.author)}` : ''}</span></div></div>
        <div class="ann-actions"><button class="btn btn-sm" data-toggle="${a.id}" data-active="${a.active ? 1 : 0}">${icon('archive')}${a.active ? 'Archive' : 'Restore'}</button>
          <button class="btn btn-sm btn-ghost" data-del="${a.id}" aria-label="Delete">${icon('trash')}</button></div></div>`).join('')
        || `<div class="card">${emptyState('No announcements yet', 'megaphone', 'Post a message and every manager sees it on their dashboard.')}</div>`}</div>`;
    $('#add-ann').onclick = () => announcementModal(draw);
    $$('[data-toggle]', el).forEach((b) => b.addEventListener('click', async () => { await api('PUT', `/api/announcements/${b.dataset.toggle}`, { active: b.dataset.active !== '1' }); toast(b.dataset.active === '1' ? 'Announcement archived' : 'Announcement restored'); draw(); }));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => confirmModal('Delete announcement?', 'Managers will no longer see it. This cannot be undone.', 'Delete', async () => { await api('DELETE', `/api/announcements/${b.dataset.del}`); toast('Announcement deleted'); draw(); })));
  };
  await draw();
}
function announcementModal(done) {
  openModal({
    title: 'New announcement', sub: 'Managers see this on their dashboard and in notifications until you archive it.',
    body: `<div class="field"><label for="an-title">Title *</label><input class="input" id="an-title" name="title" maxlength="120" required placeholder="e.g. New uniform policy from Monday"></div>
      <div class="field"><label for="an-body">Message</label><textarea class="textarea" id="an-body" name="body" maxlength="1000"></textarea></div>
      <div class="form-grid"><div class="field"><label for="an-prop">Send to</label><select class="select" id="an-prop" name="property_id">${propertyOptions('', { allLabel: 'All properties' })}</select></div>
      <div class="field"><label for="an-pri">Priority</label><select class="select" id="an-pri" name="priority"><option value="normal">Normal</option><option value="high">Important</option></select></div></div>`,
    submit: `${icon('megaphone')}Post announcement`,
    onSubmit: async (f, close) => { await api('POST', '/api/announcements', { title: val(f, 'title'), body: val(f, 'body'), property_id: val(f, 'property_id'), priority: val(f, 'priority') }); close(); toast('Announcement posted'); await done(); },
  });
}

/* ============================================================ audit */
async function viewAudit(el) {
  const rows = await api('GET', '/api/audit');
  let q = '';
  el.innerHTML = `
    ${pageHead({ title: 'Audit log', sub: 'Sign-ins, account changes, punches and corrections - the latest 500 events.', actions: `<button class="btn" id="au-export">${icon('download')}<span>Export CSV</span></button>` })}
    <div class="filters"><div class="field grow"><label for="au-q">Search</label><input class="input input-sm" id="au-q" placeholder="Person, action or detail"></div></div>
    <div class="card"><div class="table-wrap" id="au-table"></div></div>`;
  const draw = () => {
    const list = rows.filter((r) => !q || `${r.user_name} ${r.email} ${r.action} ${r.details}`.toLowerCase().includes(q));
    $('#au-table').innerHTML = list.length ? `<table class="table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td class="num muted">${esc(fDateTime(r.at, S.settings.timezone))}</td><td>${esc(r.user_name || 'System')}</td><td><code>${esc(r.action)}</code></td><td>${esc(r.details)}</td></tr>`).join('')}</tbody></table>`
      : emptyState('Nothing matches', 'history');
  };
  $('#au-q').addEventListener('input', (e) => { q = e.target.value.toLowerCase(); draw(); });
  $('#au-export').onclick = () => downloadCsv('audit_log.csv', ['When (UTC)', 'User', 'Email', 'Action', 'Details', 'IP'], rows.map((r) => [r.at, r.user_name || 'System', r.email || '', r.action, r.details, r.ip]));
  draw();
}

/* ============================================================ settings */
async function viewSettings(el) {
  const s = await api('GET', '/api/settings');
  const num = (name, label, value, min, max, hint, suffix = 'min') => `<div class="field"><label for="s-${name.replace(/\W/g, '')}">${esc(label)}</label><div class="input-suffix"><input class="input" id="s-${name.replace(/\W/g, '')}" name="${esc(name)}" type="number" min="${min}" max="${max}" value="${value}" required><span>${suffix}</span></div>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  el.innerHTML = `
    ${pageHead({ title: 'Settings', sub: 'Rules that apply to every property in your group.' })}
    <form id="set-form" novalidate>
      <div class="settings-grid">
        <div class="card"><div class="card-head"><div class="grow"><h3>Organization</h3><div class="sub">Shown in the sidebar and used for your own dashboards</div></div></div><div class="card-pad form-grid">
          <div class="field full"><label for="s-co">Company / group name</label><input class="input" id="s-co" name="company_name" value="${esc(s.company_name)}" maxlength="80" required></div>
          <div class="field full"><label for="s-tz">Your home time zone</label><select class="select" id="s-tz" name="timezone">${tzOptions(s.timezone)}</select><span class="hint">Your overview, the audit log and date filters use this zone. Each property keeps its own.</span></div>
        </div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Attendance rules</h3><div class="sub">When people count as late, and when you get alerted</div></div></div><div class="card-pad form-grid">
          ${num('grace_minutes', 'Late grace period', s.grace_minutes, 0, 120, 'Check-ins later than this after shift start are marked late.')}
          ${num('overtime_hours', 'Overtime alert after', s.overtime_hours, 4, 16, 'Alert when a single shift runs longer than this.', 'hours')}
          ${num('no_show_minutes', '"Not checked in" alert after', s.no_show_minutes, 5, 240, 'Minutes after a scheduled shift starts.')}
          ${num('missing_checkout_minutes', '"No check-out" alert after', s.missing_checkout_minutes, 5, 480, 'Minutes after a scheduled shift ends.')}
        </div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Break allowances</h3><div class="sub">Managers are alerted 5 minutes before a break ends and when it runs over</div></div></div><div class="card-pad form-grid">
          ${S.meta.breakReasons.map((r) => num(`break_${r}`, r, s.break_limits[r] ?? 15, 5, 120, '')).join('')}
        </div></div>
        <div class="card"><div class="card-head"><div class="grow"><h3>Data &amp; backups</h3><div class="sub">Keep a copy of everything somewhere safe</div></div></div><div class="card-pad">
          <p class="muted">Download a complete copy of the database: properties, accounts, staff and every punch. Keep it somewhere safe, off this server.</p>
          <a class="btn" href="/api/admin/backup" download>${icon('database')}Download backup</a>
          <ul class="sec-list">${[['lock', 'Passwords hashed with scrypt and a per-user salt'], ['key', 'Sign-in sessions expire after 8 hours'], ['shield', 'Managers can only see their own property; pay rates are visible only to you'],
    ['alert', 'Sign-in locks for 15 minutes after 5 failed attempts'], ['clock', 'Punch times come from the server clock, not the device'], ['history', 'Every change and correction is recorded in the audit log']]
    .map(([i, t]) => `<li>${icon(i)}<span>${esc(t)}</span></li>`).join('')}</ul>
        </div></div>
      </div>
      <div class="save-bar"><div class="error-box hidden grow" id="s-err" role="alert"></div><button class="btn btn-primary" type="submit">${icon('check')}Save settings</button></div>
    </form>`;
  $('#set-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const err = $('#s-err'); err.classList.add('hidden');
    try {
      const n = (k) => Number(val(f, k));
      const r = await api('PUT', '/api/settings', { company_name: val(f, 'company_name'), timezone: val(f, 'timezone'), grace_minutes: n('grace_minutes'),
        overtime_hours: n('overtime_hours'), no_show_minutes: n('no_show_minutes'), missing_checkout_minutes: n('missing_checkout_minutes'),
        break_limits: Object.fromEntries(S.meta.breakReasons.map((r2) => [r2, n(`break_${r2}`)])) });
      S.settings = r.settings || r;
      toast('Settings saved'); router();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  });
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
