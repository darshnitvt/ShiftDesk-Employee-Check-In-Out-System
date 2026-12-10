// ShiftDesk front-end - vanilla JS single-page app (no build step).
// All user-supplied text is escaped with esc() before it touches innerHTML.

/* ============================================================ utilities */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null) p.set(k, v); const s = p.toString(); return s ? `?${s}` : ''; };
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const firstName = (n) => String(n || '').split(' ')[0];

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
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
};
const icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/* ---------- dates (always shown in the property's own time zone) ---------- */
const fmtCache = new Map();
const dtf = (tz, opts) => {
  const k = `${tz}|${JSON.stringify(opts)}`;
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, ...opts }));
  return fmtCache.get(k);
};
const fTime = (iso, tz) => dtf(tz, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const fTimeSec = (d, tz) => dtf(tz, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(d);
const fDate = (iso, tz) => dtf(tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
const fDateLong = (d, tz) => dtf(tz, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
const fDay = (d, tz) => dtf(tz, { weekday: 'long' }).format(d);
const fYmd = (ymd, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => dtf('UTC', opts).format(new Date(`${ymd}T12:00:00Z`));
const fDateTime = (iso, tz) => dtf(tz, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const ymdIn = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const hmIn = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const addDays = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const t12 = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const fShift = (a, b) => `${t12(a)} – ${t12(b)}`;
const fDur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); const h = Math.floor(m / 60); return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };
const fHours = (h) => `${(Math.round(h * 10) / 10).toLocaleString('en-US')}h`;
const tzLabel = (tz) => (tz || '').replace(/_/g, ' ').split('/').pop().replace(/^Calcutta$/, 'Kolkata');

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
  clockProp: localStorage.getItem('sd-clock-prop') || '',
  timers: [], observers: [],
};
const isAdmin = () => S.me?.role === 'superadmin';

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
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, 3800);
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem('sd-theme', theme); } catch { /* ignore */ }
  $$('[data-theme-toggle]').forEach((b) => { b.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon'); b.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`); });
  document.dispatchEvent(new Event('themechange'));
}
const curTheme = () => document.documentElement.getAttribute('data-theme');
const themeBtn = (cls = 'btn btn-ghost btn-icon') => `<button class="${cls}" type="button" data-theme-toggle aria-label="Toggle theme">${icon(curTheme() === 'dark' ? 'sun' : 'moon')}</button>`;
document.addEventListener('click', (e) => { if (e.target.closest('[data-theme-toggle]')) setTheme(curTheme() === 'dark' ? 'light' : 'dark'); });

/**
 * Modal with a form. onSubmit(form) may throw - the message is shown inline.
 */
function openModal({ title, sub = '', body, submit = 'Save', submitClass = 'btn-primary', wide = false, onSubmit, onOpen, cancel = 'Cancel', dismissable = true }) {
  const root = $('#modal-root');
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<form class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="m-title" novalidate>
      <div class="modal-head"><div class="grow"><h3 id="m-title">${esc(title)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>
        ${dismissable ? `<button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Close">${icon('x')}</button>` : ''}</div>
      <div class="modal-body">${body}<div class="error-box hidden" data-error></div></div>
      <div class="modal-foot">${dismissable && cancel ? `<button type="button" class="btn" data-close>${esc(cancel)}</button>` : ''}
        ${submit ? `<button type="submit" class="btn ${submitClass}" data-submit>${submit}</button>` : ''}</div>
    </form>`;
  const prevFocus = document.activeElement;
  root.append(back);
  const form = $('form', back);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); prevFocus?.focus?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable) close(); };
  document.addEventListener('keydown', onKey);
  if (dismissable) back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  $$('[data-close]', back).forEach((b) => b.addEventListener('click', close));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('[data-submit]', form); const errBox = $('[data-error]', form);
    errBox.classList.add('hidden');
    btn.disabled = true;
    try { await onSubmit?.(form, close); } catch (err) { errBox.textContent = err.message; errBox.classList.remove('hidden'); } finally { btn.disabled = false; }
  });
  onOpen?.(form, close);
  setTimeout(() => ($('input:not([type=hidden]):not([disabled]), select, textarea', form) || $('[data-submit]', form))?.focus(), 30);
  return { form, close };
}
const val = (form, name) => form.elements[name]?.value?.trim?.() ?? '';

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
const propById = (id) => S.props.find((p) => p.id === Number(id));
const emptyState = (msg, ic = 'search') => `<div class="empty">${icon(ic)}<div>${esc(msg)}</div></div>`;

/* ============================================================ router */
const ROUTES = {
  dashboard: { title: 'Dashboard', icon: 'dashboard', render: viewDashboard },
  clock: { title: 'Time clock', icon: 'clock', render: viewClock },
  staff: { title: 'Staff', icon: 'users', render: viewStaff },
  logs: { title: 'Attendance logs', icon: 'list', render: viewLogs },
  reports: { title: 'Reports', icon: 'chart', render: viewReports },
  properties: { title: 'Properties', icon: 'building', admin: true, render: viewProperties },
  users: { title: 'User accounts', icon: 'shield', admin: true, render: viewUsers },
  audit: { title: 'Audit log', icon: 'history', admin: true, render: viewAudit },
  settings: { title: 'Settings', icon: 'settings', admin: true, render: viewSettings },
};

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
  const name = location.hash.replace(/^#\/?/, '').split('?')[0];
  const r = ROUTES[name];
  if (!r || (r.admin && !isAdmin())) { location.replace('#/dashboard'); if (name === 'dashboard') return; return; }
  renderShell(name);
  const content = $('#content');
  content.innerHTML = '<div class="boot boot-sm"><div class="spinner"></div></div>';
  try { await r.render(content); } catch (err) {
    if (err.status === 401) return;
    content.innerHTML = `<div class="card">${emptyState(err.message, 'alert')}</div>`;
  }
  if (S.me.must_change_password) changePasswordModal(true);
}
window.addEventListener('hashchange', router);

/* ============================================================ shell */
function renderShell(active) {
  const nav = (keys) => keys.map((k) => `<a href="#/${k}" title="${ROUTES[k].title}" class="${k === active ? 'active' : ''}" ${k === active ? 'aria-current="page"' : ''}>${icon(ROUTES[k].icon)}<span>${ROUTES[k].title}</span></a>`).join('');
  const tz = S.me.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  $('#app').className = '';
  $('#app').innerHTML = `
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <div class="brand"><div class="brand-mark">${icon('clock')}</div>
        <div><div class="brand-name">ShiftDesk</div><div class="brand-sub" title="${esc(S.settings.company_name)}">${esc(S.settings.company_name)}</div></div></div>
      <nav class="nav" aria-label="Main">
        <div class="nav-label">Workspace</div>
        ${nav(['dashboard', 'clock', 'staff', 'logs', 'reports'])}
        ${isAdmin() ? `<div class="nav-label">Administration</div>${nav(['properties', 'users', 'audit', 'settings'])}` : ''}
      </nav>
      <div class="sidebar-foot">
        <div class="user-chip"><div class="avatar ${isAdmin() ? 'accent' : ''}">${esc(initials(S.me.name))}</div>
          <div class="meta"><div class="name">${esc(S.me.name)}</div><div class="role">${isAdmin() ? 'Super admin' : `Manager · ${esc(S.me.property_name || '')}`}</div></div></div>
        <div class="row foot-actions">
          <button class="btn btn-ghost btn-sm grow" id="btn-pw" title="Change password">${icon('key')}<span>Password</span></button>
          <button class="btn btn-ghost btn-sm grow" id="btn-logout" title="Sign out">${icon('logout')}<span>Sign out</span></button>
        </div>
      </div>
    </aside>
    <div class="scrim" id="scrim"></div>
    <div class="main">
      <header class="topbar">
        <button class="btn btn-ghost btn-icon menu-btn" id="btn-menu" aria-label="Open menu">${icon('menu')}</button>
        <div class="grow"><h1>${ROUTES[active].title}</h1><div class="crumb">${esc(isAdmin() ? `${S.settings.company_name} · ${S.props.length} properties` : S.me.property_name || '')}</div></div>
        <div class="clock-chip" title="${esc(tz)}">${icon('clock')}<span id="top-clock">${fTime(new Date(), tz)}</span><span class="tz faint">${esc(tzLabel(tz))}</span></div>
        ${themeBtn()}
      </header>
      <main class="content" id="content"></main>
    </div>
    <nav class="bottom-nav" aria-label="Quick navigation">
      ${[['dashboard', 'Home'], ['clock', 'Clock'], ['staff', 'Staff'], ['logs', 'Logs']].map(([k, l]) => `<a href="#/${k}" class="${k === active ? 'active' : ''}" ${k === active ? 'aria-current="page"' : ''}>${icon(ROUTES[k].icon)}<span>${l}</span></a>`).join('')}
      <button type="button" id="btn-more" aria-label="More options">${icon('menu')}<span>More</span></button>
    </nav>
  </div>`;
  every(1000, () => { const c = $('#top-clock'); if (c) c.textContent = fTime(new Date(), tz); });
  const sb = $('#sidebar'); const scrim = $('#scrim');
  const toggle = (open) => { sb.classList.toggle('open', open); scrim.classList.toggle('open', open); };
  $('#btn-menu').onclick = () => toggle(true);
  $('#btn-more').onclick = () => toggle(true);
  document.onkeydown = (e) => { if (e.key === 'Escape' && sb.classList.contains('open')) toggle(false); };
  scrim.onclick = () => toggle(false);
  $$('.nav a').forEach((a) => a.addEventListener('click', () => toggle(false)));
  $('#btn-logout').onclick = async () => { try { await api('POST', '/api/auth/logout'); } catch { /* ignore */ } S.me = null; location.hash = '#/login'; viewLogin(); };
  $('#btn-pw').onclick = () => changePasswordModal(false);
}

function changePasswordModal(forced) {
  openModal({
    title: forced ? 'Set a new password' : 'Change password',
    sub: forced ? 'Your password was reset by an administrator. Choose a new one to continue.' : 'Signing out of your other sessions afterwards.',
    dismissable: !forced, submit: 'Update password',
    body: `<div class="field"><label for="pw-cur">Current password</label><input class="input" id="pw-cur" name="current" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pw-new">New password</label><input class="input" id="pw-new" name="next" type="password" autocomplete="new-password" minlength="8" required>
      <span class="hint">At least 8 characters, with a letter and a number.</span></div>
      <div class="field"><label for="pw-new2">Confirm new password</label><input class="input" id="pw-new2" name="next2" type="password" autocomplete="new-password" required></div>`,
    onSubmit: async (f, close) => {
      if (f.elements.next.value !== f.elements.next2.value) throw new Error('The new passwords do not match');
      await api('POST', '/api/me/password', { current: f.elements.current.value, next: f.elements.next.value });
      S.me.must_change_password = false;
      close(); toast('Password updated');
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
      <div class="ring"></div>
      <div class="row"><div class="brand-mark">${icon('clock')}</div><b>ShiftDesk</b></div>
      <div>
        <h2>Every shift, accounted for.</h2>
        <p>One attendance system for all of your hotels and motels - check-ins, breaks and hours, in each property's own time zone.</p>
        <ul>
          <li>${icon('check')}One-tap check in, break and check out</li>
          <li>${icon('check')}Break reasons recorded for every pause</li>
          <li>${icon('check')}Late arrivals flagged automatically</li>
          <li>${icon('check')}Reports and CSV export for payroll</li>
        </ul>
      </div>
      <small class="faint">Demo build · data resets with <code>npm run reset</code></small>
    </section>
    <section class="login-form-wrap">
      <div class="theme-float">${themeBtn()}</div>
      <form class="login-form" id="login-form" novalidate>
        <div class="brand-mark">${icon('clock')}</div>
        <div><h1>Welcome back</h1><p class="muted">Sign in to manage attendance.</p></div>
        <div class="field"><label for="l-email">Email</label><input class="input" id="l-email" name="email" type="email" autocomplete="username" required></div>
        <div class="field"><label for="l-pw">Password</label>
          <div class="row"><input class="input grow" id="l-pw" name="password" type="password" autocomplete="current-password" required>
          <button class="btn btn-icon" type="button" id="l-show" aria-label="Show password">${icon('eye')}</button></div></div>
        <div class="error-box hidden" id="l-err"></div>
        <button class="btn btn-primary btn-lg" type="submit" id="l-submit">${icon('login')}Sign in</button>
        <div class="demo-box">
          <div class="label">Demo accounts - click to fill</div>
          <div class="row wrap">
            <button type="button" class="btn btn-sm" data-demo="admin@demo.com|Admin@123">Super admin</button>
            <button type="button" class="btn btn-sm" data-demo="manager.seaside@demo.com|Manager@123">Manager · Seaside</button>
            <button type="button" class="btn btn-sm" data-demo="manager.royalpalm@demo.com|Manager@123">Manager · Royal Palm</button>
          </div>
        </div>
      </form>
    </section>
  </div>`;
  const f = $('#login-form');
  $$('[data-demo]').forEach((b) => b.addEventListener('click', () => { const [e, p] = b.dataset.demo.split('|'); f.email.value = e; f.password.value = p; $('#l-submit').focus(); }));
  $('#l-show').onclick = () => { f.password.type = f.password.type === 'password' ? 'text' : 'password'; };
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#l-err'); err.classList.add('hidden');
    const btn = $('#l-submit'); btn.disabled = true;
    try {
      await api('POST', '/api/auth/login', { email: f.email.value, password: f.password.value });
      await loadSession();
      if (location.hash === '#/dashboard') router(); else location.hash = '#/dashboard';
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); } finally { btn.disabled = false; }
  });
  setTimeout(() => f.email.focus(), 30);
}

/* ============================================================ dashboard */
function greeting(tz) {
  const h = Number(hmIn(new Date(), tz).slice(0, 2));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

async function viewDashboard(el) {
  const pid = isAdmin() ? S.prop : '';
  const d = await api('GET', `/api/dashboard${qs({ property_id: pid })}`);
  const tz = S.me.timezone || propById(pid)?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const k = d.kpis;
  const breakNames = d.onBreakNow.slice(0, 2).map((b) => firstName(b.name)).join(', ');
  el.innerHTML = `
    <div class="section-head">
      <div class="grow"><h2>${greeting(tz)}, ${esc(firstName(S.me.name))}</h2><p>${esc(fDateLong(new Date(), tz))} · here is how ${isAdmin() && !pid ? 'your properties are' : 'your property is'} running today.</p></div>
      ${isAdmin() ? `<select class="select select-sm" id="dash-prop" aria-label="Property">${propertyOptions(pid)}</select>` : ''}
      <a class="btn btn-primary" href="#/clock">${icon('clock')}Open time clock</a>
    </div>
    <div class="tiles">
      ${tile('On duty now', k.onDuty, `of ${k.staff} active staff`, 'good')}
      ${tile('On break', k.onBreak, k.onBreak ? `${breakNames}${k.onBreak > 2 ? ` +${k.onBreak - 2}` : ''}` : 'Nobody is on break', 'warning')}
      ${tile('Late check-ins today', k.lateToday, `Grace period ${S.settings.grace_minutes} min`, 'critical')}
      ${tile('Hours logged today', fHours(k.hoursToday), isAdmin() && !pid ? `Shifts started today · ${k.properties} properties` : 'Shifts started today', null, 'timer')}
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-head"><div class="grow"><h3>Hours worked</h3><div class="sub">Last 7 days · ${esc(pid ? propById(pid)?.name : isAdmin() ? 'all properties' : S.me.property_name)}</div></div>
          <div class="chips" role="group" aria-label="View as"><button class="chip btn-sm" aria-pressed="true" data-view="chart">${icon('chart')}Chart</button><button class="chip btn-sm" aria-pressed="false" data-view="table">${icon('table')}Table</button></div></div>
        <div class="chart-box" id="hours-chart"></div>
      </div>
      <div class="card">
        <div class="card-head"><div class="grow"><h3>Recent activity</h3><div class="sub">Latest check-ins, breaks and check-outs</div></div><a class="btn btn-ghost btn-sm" href="#/logs">View all</a></div>
        ${d.recent.length ? `<ul class="feed">${d.recent.slice(0, 8).map(feedItem).join('')}</ul>` : emptyState('No activity yet', 'clock')}
      </div>
    </div>
    <div class="grid-2">
      ${isAdmin() && !pid ? propertyTable(d.properties) : onBreakCard(d.onBreakNow)}
      ${isAdmin() && !pid ? onBreakCard(d.onBreakNow) : quickLinksCard()}
    </div>`;

  const chartData = d.chart.map((c, i) => ({ label: i === d.chart.length - 1 ? 'Today' : fYmd(c.date, { weekday: 'short' }), full: fYmd(c.date, { weekday: 'long', day: 'numeric', month: 'short' }), value: c.hours, highlight: i === d.chart.length - 1 }));
  const box = $('#hours-chart');
  const showChart = () => barChart(box, chartData, { format: (v) => fHours(v), noun: 'hours worked' });
  const showTable = () => { box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>Day</th><th class="right">Hours worked</th></tr></thead><tbody>${chartData.map((c) => `<tr><td>${esc(c.full)}</td><td class="right num">${fHours(c.value)}</td></tr>`).join('')}</tbody></table></div>`; };
  showChart();
  $$('[data-view]', el).forEach((b) => b.addEventListener('click', () => {
    $$('[data-view]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    S.observers.forEach((o) => o.disconnect()); S.observers = []; (b.dataset.view === 'chart' ? showChart : showTable)();
  }));
  $('#dash-prop')?.addEventListener('change', (e) => { S.prop = e.target.value; localStorage.setItem('sd-prop', S.prop); router(); });
  $$('[data-prop-link]', el).forEach((r) => r.addEventListener('click', () => { S.prop = r.dataset.propLink; localStorage.setItem('sd-prop', S.prop); router(); }));
  every(60000, () => { if (location.hash === '#/dashboard' && !$('.modal-backdrop')) router(); });
}

function tile(label, value, sub, dot, ic) {
  return `<div class="card tile"><div class="t-label">${dot ? `<span class="dot dot-${dot}"></span>` : ''}<span>${esc(label)}</span>${ic ? `<span class="tile-icon">${icon(ic)}</span>` : ''}</div>
    <div class="t-value">${esc(value)}</div><div class="t-sub">${esc(sub)}</div></div>`;
}

function feedItem(e) {
  const ev = EVENT[e.type];
  const detail = e.type === 'break_start' && e.reason_type ? ` · ${e.reason_type}` : '';
  return `<li><div class="ic ${e.type}">${icon(ev.icon)}</div><div class="grow"><div class="what"><b>${esc(e.staff_name)}</b> ${esc(ev.label.toLowerCase())}${esc(detail)}
    ${e.late_minutes ? ` ${pill('late', `${e.late_minutes}m late`)}` : ''}</div>
    <div class="when">${esc(fDate(e.at, e.timezone))}, ${esc(fTime(e.at, e.timezone))}${isAdmin() ? ` · ${esc(e.property_name)}` : ''}${e.note ? ` · “${esc(e.note)}”` : ''}</div></div></li>`;
}

function propertyTable(rows) {
  return `<div class="card"><div class="card-head"><div class="grow"><h3>Properties today</h3><div class="sub">Live status in each property's local time · click a row to focus</div></div></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Property</th><th class="right">On duty</th><th class="right">On break</th><th class="right">Late</th><th class="right">Hours today</th></tr></thead><tbody>
    ${rows.map((p) => `<tr data-prop-link="${p.id}" class="clickable"><td><div class="cell-person"><div class="prop-icon">${icon('building')}</div><div><div class="n">${esc(p.name)}</div><div class="s">${esc(p.type)} · ${esc(p.city)} · ${esc(fTime(new Date(), p.timezone))} local</div></div></div></td>
      <td class="right num">${p.onDuty}<span class="faint"> / ${p.staff}</span></td><td class="right num">${p.onBreak}</td>
      <td class="right">${p.lateToday ? pill('late', String(p.lateToday)) : '<span class="faint">0</span>'}</td><td class="right num">${fHours(p.hoursToday)}</td></tr>`).join('')}
    </tbody></table></div></div>`;
}

function onBreakCard(list) {
  return `<div class="card"><div class="card-head"><div class="grow"><h3>On break right now</h3><div class="sub">With the reason the manager recorded</div></div>${pill('on_break', `${list.length} on break`)}</div>
    ${list.length ? `<ul class="feed">${list.map((b) => `<li><div class="ic break_start">${icon('coffee')}</div><div class="grow"><div class="what"><b>${esc(b.name)}</b> · ${esc(b.reason || 'Break')}</div>
      <div class="when">Since ${esc(fTime(b.at, b.timezone))} (${esc(fDur(Date.now() - Date.parse(b.at)))})${isAdmin() ? ` · ${esc(b.property_name)}` : ''}${b.note ? ` · “${esc(b.note)}”` : ''}</div></div></li>`).join('')}</ul>`
      : emptyState('Everyone on shift is working', 'check')}</div>`;
}

function quickLinksCard() {
  return `<div class="card"><div class="card-head"><div class="grow"><h3>Quick actions</h3><div class="sub">Common tasks for your property</div></div></div>
    <div class="card-pad"><div class="chips">
      <a class="btn" href="#/clock">${icon('clock')}Time clock</a><a class="btn" href="#/staff">${icon('plus')}Add staff</a>
      <a class="btn" href="#/logs">${icon('list')}Fix an entry</a><a class="btn" href="#/reports">${icon('download')}Export report</a></div></div></div>`;
}

/* ---------- bar chart (single series, hover tooltip, keyboard focusable) ---------- */
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw || 1)); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function barChart(box, data, { format = String, noun = '' } = {}) {
  const draw = () => {
    const W = Math.max(240, box.clientWidth - (box.clientWidth < 500 ? 24 : 40)); const H = 240;
    const m = { t: 14, r: 6, b: 30, l: 44 };
    const iw = W - m.l - m.r; const ih = H - m.t - m.b;
    const step = niceStep(Math.max(...data.map((d) => d.value), 1) / 4);
    const max = Math.max(step * 4, Math.ceil(Math.max(...data.map((d) => d.value)) / step) * step);
    const y = (v) => m.t + ih - (v / max) * ih;
    const band = iw / data.length; const bw = Math.min(46, band * 0.58);
    let g = '';
    for (let v = 0; v <= max + 1e-9; v += step) {
      g += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis-text num" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${esc(format(v))}</text>`;
    }
    let bars = '';
    data.forEach((d, i) => {
      const cx = m.l + band * i + band / 2; const x = cx - bw / 2; const top = y(d.value); const h = m.t + ih - top;
      const r = Math.min(4, h);
      const path = h > 0 ? `M${x},${m.t + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${m.t + ih} Z` : '';
      bars += `<rect class="col-hover hidden" data-col="${i}" x="${m.l + band * i + 2}" y="${m.t}" width="${band - 4}" height="${ih}" rx="6"/>
        <path class="bar ${d.highlight ? 'today' : ''}" data-bar="${i}" d="${path}"/>
        <text class="axis-text" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>
        <rect class="hit" data-hit="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ih}" tabindex="0" aria-label="${esc(`${d.full}: ${format(d.value)} ${noun}`)}"/>`;
    });
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart of ${esc(noun)}">${g}<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>${bars}</svg>
      <div class="tooltip hidden" role="tooltip"></div>
      <div class="legend"><span><i class="sw-brand"></i>Previous days</span><span><i class="sw-accent"></i>Today (so far)</span></div>`;
    const tip = $('.tooltip', box);
    const show = (i) => {
      const d = data[i]; const cx = m.l + band * i + band / 2;
      $$('.col-hover', box).forEach((c) => c.classList.toggle('hidden', c.dataset.col !== String(i)));
      tip.innerHTML = `${esc(d.full)}<br><b>${esc(format(d.value))}</b> ${esc(noun)}`;
      tip.classList.remove('hidden');
      const padL = parseFloat(getComputedStyle(box).paddingLeft) || 0; const padT = parseFloat(getComputedStyle(box).paddingTop) || 0;
      tip.style.left = `${Math.min(Math.max(padL + cx, 70), box.clientWidth - 70)}px`; tip.style.top = `${padT + y(d.value) - 8}px`;
    };
    const hide = () => { tip.classList.add('hidden'); $$('.col-hover', box).forEach((c) => c.classList.add('hidden')); };
    $$('[data-hit]', box).forEach((h) => {
      const i = Number(h.dataset.hit);
      h.addEventListener('mouseenter', () => show(i)); h.addEventListener('focus', () => show(i));
      h.addEventListener('mouseleave', hide); h.addEventListener('blur', hide);
    });
  };
  draw();
  const ro = new ResizeObserver(() => draw());
  ro.observe(box); S.observers.push(ro);
}

/* ============================================================ time clock */
async function viewClock(el) {
  let pid = S.me.property_id;
  if (isAdmin()) {
    pid = Number(S.clockProp) || Number(S.prop) || S.props[0]?.id;
    if (!pid) { el.innerHTML = `<div class="card">${emptyState('Create a property first', 'building')}</div>`; return; }
  }
  const prop = propById(pid);
  const tz = prop?.timezone || S.me.timezone;
  let board = []; let filter = 'all'; let search = ''; let fetchedAt = new Date();

  el.innerHTML = `
    <div class="section-head">
      <div class="grow"><h2>Time clock</h2><p>Record check-ins, breaks and check-outs. The time is taken from the server when you confirm.</p></div>
      ${isAdmin() ? `<select class="select select-sm" id="clock-prop" aria-label="Property">${propertyOptions(pid, { all: false })}</select>` : ''}
    </div>
    <div class="clock-hero">
      <div class="card hero-time">
        <div class="day" id="hc-day"></div>
        <div class="big num" id="hc-time"></div>
        <div class="meta"><span id="hc-date"></span><span>${icon('building')} ${esc(prop?.name)}</span><span>${esc(tz.replace(/_/g, ' '))}</span></div>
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
    const now = new Date();
    const parts = fTimeSec(now, tz).split(' ');
    $('#hc-time').innerHTML = `${esc(parts[0])}<small>${esc(parts[1] || '')}</small>`;
    $('#hc-day').textContent = fDay(now, tz);
    $('#hc-date').textContent = dtf(tz, { day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  };
  tick(); every(1000, tick);

  const load = async () => {
    board = await api('GET', `/api/staff${qs({ property_id: pid })}`);
    fetchedAt = new Date();
    draw();
  };
  const actionsFor = (s) => {
    const b = (type, text, extra = '') => `<button class="btn ${EVENT[type].btn} ${extra}" data-punch="${type}" data-id="${s.id}">${icon(EVENT[type].icon)}${text}</button>`;
    if (s.status === 'off') return b('in', 'Check in');
    if (s.status === 'on_duty') return b('break_start', 'Break') + b('out', 'Check out');
    return b('break_end', 'End break') + b('out', 'Check out');
  };
  const infoFor = (s) => {
    if (s.status === 'off') {
      return `<div><div class="k">Last activity</div><div class="v">${s.last_at ? `${esc(fDate(s.last_at, tz))}, ${esc(fTime(s.last_at, tz))}` : '-'}</div></div>
        <div><div class="k">Shift</div><div class="v">${esc(fShift(s.shift_start, s.shift_end))}</div></div>`;
    }
    return `<div><div class="k">Checked in</div><div class="v">${esc(fTime(s.in_at, tz))}${s.in_late ? ` ${pill('late', `${s.in_late}m late`)}` : ''}</div></div>
      <div><div class="k">Worked so far</div><div class="v">${esc(fDur(s.shift?.workedMs || 0))}</div></div>
      <div><div class="k">Breaks</div><div class="v">${s.shift?.breaks || 0} · ${esc(fDur(s.shift?.breakMs || 0))}</div></div>
      <div><div class="k">Shift</div><div class="v">${esc(fShift(s.shift_start, s.shift_end))}</div></div>`;
  };
  const noteFor = (s) => {
    if (s.shift?.stale) return `<div class="note">${icon('alert')} <b>Missing check-out?</b> Checked in ${esc(fDur(Date.now() - Date.parse(s.in_at)))} ago.</div>`;
    if (s.status === 'on_break') return `<div class="note"><b>${esc(s.last_reason || 'Break')}</b> since ${esc(fTime(s.last_at, tz))} (${esc(fDur(Date.now() - Date.parse(s.last_at)))})${s.last_note ? ` - “${esc(s.last_note)}”` : ''}</div>`;
    return '';
  };
  const card = (s) => `<div class="card staff-card ${s.status}">
      <div class="top"><div class="avatar">${esc(initials(s.name))}</div><div class="who"><div class="n">${esc(s.name)}</div><div class="p">${esc(s.position || 'Staff')}</div></div>${pill(s.status)}</div>
      <div class="info">${infoFor(s)}</div>${noteFor(s)}<div class="actions">${actionsFor(s)}</div></div>`;

  const draw = () => {
    const mine = board.find((s) => s.id === S.me.staff_id);
    const my = $('#my-card');
    if (mine) {
      my.innerHTML = `<div class="row"><div class="avatar lg">${esc(initials(mine.name))}</div><div class="grow"><div class="label">My attendance</div><h3>${esc(mine.name)}</h3><div class="hint">${esc(mine.position)} · ${esc(fShift(mine.shift_start, mine.shift_end))}</div></div>${pill(mine.status)}</div>
        <div class="staff-card plain"><div class="info">${infoFor(mine)}</div>${noteFor(mine)}</div>
        <div class="actions">${actionsFor(mine).replaceAll('class="btn ', 'class="btn btn-lg ')}</div>`;
    } else {
      const c = (st) => board.filter((s) => s.status === st).length;
      my.innerHTML = `<div class="label">${esc(prop?.name)} right now</div>
        <div class="prop-stats"><div><div class="k">On duty</div><div class="v num">${c('on_duty')}</div></div><div><div class="k">On break</div><div class="v num">${c('on_break')}</div></div><div><div class="k">Off duty</div><div class="v num">${c('off')}</div></div></div>
        <p class="hint">As a super admin you can record attendance for any property. Managers record their own attendance from this screen too.</p>`;
    }
    const others = board.filter((s) => s.id !== S.me.staff_id);
    const counts = { all: others.length, on_duty: 0, on_break: 0, off: 0 };
    others.forEach((s) => counts[s.status]++);
    $('#clock-filters').innerHTML = ['all', 'on_duty', 'on_break', 'off'].map((k) => `<button class="chip" data-f="${k}" aria-pressed="${filter === k}">${k === 'all' ? 'All' : STATUS[k]}<span class="count">${counts[k]}</span></button>`).join('');
    const q = search.toLowerCase();
    const list = others.filter((s) => (filter === 'all' || s.status === filter) && (!q || `${s.name} ${s.position}`.toLowerCase().includes(q)));
    $('#staff-grid').innerHTML = list.length ? list.map(card).join('') : `<div class="card">${emptyState(others.length ? 'No staff match this filter' : 'No staff yet - add them on the Staff page', 'users')}</div>`;
    $('#clock-updated').textContent = `Updated ${fTime(fetchedAt, tz)}`;
  };

  el.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]'); if (f) { filter = f.dataset.f; draw(); return; }
    const p = e.target.closest('[data-punch]');
    if (p) { const s = board.find((x) => x.id === Number(p.dataset.id)); if (s) punchModal(s, p.dataset.punch, tz, load); }
  });
  $('#clock-search').addEventListener('input', (e) => { search = e.target.value; draw(); });
  $('#clock-refresh').onclick = () => load().then(() => toast('Board refreshed'));
  $('#clock-prop')?.addEventListener('change', (e) => { S.clockProp = e.target.value; localStorage.setItem('sd-clock-prop', S.clockProp); router(); });
  await load();
  every(30000, () => { if (!$('.modal-backdrop')) load().catch(() => {}); });
}

function punchModal(s, type, tz, done) {
  const ev = EVENT[type];
  const reasons = S.meta.breakReasons;
  const placeholders = { in: 'Optional - e.g. "Arrived late, bus delayed"', out: 'Optional - e.g. "Left early, approved by manager"', break_end: 'Optional note', break_start: 'e.g. "Lunch in staff canteen" or "Family emergency - back in 30 min"' };
  const body = `
    <div class="stamp"><div class="avatar lg">${esc(initials(s.name))}</div><div><div class="t" id="pm-time"></div><div class="d" id="pm-date"></div></div></div>
    ${type === 'break_start' ? `<div class="field"><span class="label">Reason for break</span><div class="chips" id="pm-reasons" role="radiogroup" aria-label="Reason for break">
      ${reasons.map((r, i) => `<button type="button" class="chip" role="radio" aria-checked="${i === 0}" aria-pressed="${i === 0}" data-reason="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>` : ''}
    <div class="field"><label for="pm-note" id="pm-note-label">${type === 'break_start' ? 'Details' : 'Note'}</label>
      <textarea class="textarea" id="pm-note" name="note" maxlength="300" placeholder="${esc(placeholders[type])}"></textarea>
      <span class="hint" id="pm-hint">${type === 'in' ? `Scheduled shift ${esc(fShift(s.shift_start, s.shift_end))}. Arrivals more than ${S.settings.grace_minutes} min after shift start are marked late.` : 'Visible to managers and in attendance logs.'}</span></div>`;
  let reason = reasons[0];
  openModal({
    title: `${ev.title} - ${s.name}`, sub: `${esc(s.position || 'Staff')} · ${esc(propById(s.property_id)?.name || '')}`,
    body, submit: `${icon(ev.icon)}Confirm ${ev.title.toLowerCase()}`, submitClass: ev.btn,
    onOpen: (form) => {
      const tick = () => { const n = new Date(); const t = $('#pm-time', form); if (!t) return; t.textContent = fTimeSec(n, tz); $('#pm-date', form).textContent = `${fDateLong(n, tz)} · ${tzLabel(tz)}`; };
      tick(); const iv = setInterval(() => { if (!document.body.contains(form)) clearInterval(iv); else tick(); }, 1000);
      const syncReq = () => { const reqd = S.meta.noteRequired.includes(reason); $('#pm-note-label', form).textContent = reqd ? 'Details (required)' : 'Details (optional)'; };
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
      await done();
    },
  });
}

/* ============================================================ staff */
const POSITIONS = ['Front Desk Agent', 'Front Office Executive', 'Housekeeping', 'Housekeeping Supervisor', 'Maintenance', 'Night Auditor', 'Concierge', 'Guest Relations', 'Security', 'F&B Associate', 'Chef', 'Laundry', 'Valet'];

async function viewStaff(el) {
  let pid = isAdmin() ? S.prop : '';
  let search = ''; let showInactive = false; let rows = [];
  el.innerHTML = `
    <div class="section-head"><div class="grow"><h2>Staff</h2><p>Everyone whose attendance is recorded. Managers are listed here and also have a login.</p></div>
      <button class="btn btn-primary" id="add-staff">${icon('plus')}Add staff member</button></div>
    <div class="filters">
      ${isAdmin() ? `<div class="field"><label for="st-prop">Property</label><select class="select select-sm" id="st-prop">${propertyOptions(pid)}</select></div>` : ''}
      <div class="field grow"><label for="st-search">Search</label><input class="input input-sm" id="st-search" placeholder="Name, position, phone"></div>
      <label class="check"><input type="checkbox" id="st-inactive"> Show inactive</label>
    </div>
    <div class="card"><div class="table-wrap" id="st-table"></div></div>`;
  const load = async () => { rows = await api('GET', `/api/staff${qs({ property_id: pid, include_inactive: 1 })}`); draw(); };
  const draw = () => {
    const q = search.toLowerCase();
    const list = rows.filter((r) => (showInactive || r.active) && (!q || `${r.name} ${r.position} ${r.phone} ${r.email}`.toLowerCase().includes(q)));
    $('#st-table').innerHTML = list.length ? `<table class="table"><thead><tr><th>Name</th><th>Position</th>${isAdmin() ? '<th>Property</th>' : ''}<th>Shift</th><th>Phone</th><th>Now</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr><td><div class="cell-person"><div class="avatar">${esc(initials(r.name))}</div><div><div class="n">${esc(r.name)}</div><div class="s">${esc(r.email || '-')}</div></div></div></td>
        <td>${esc(r.position || '-')}${r.user_id ? ` <span class="pill brand">Login</span>` : ''}</td>${isAdmin() ? `<td>${esc(r.property_name)}</td>` : ''}
        <td class="num">${esc(fShift(r.shift_start, r.shift_end))}</td><td class="num">${esc(r.phone || '-')}</td><td>${pill(r.status)}</td>
        <td>${r.active ? '<span class="pill">Active</span>' : '<span class="pill inactive">Inactive</span>'}</td>
        <td class="right"><button class="btn btn-sm" data-edit="${r.id}">${icon('edit')}Edit</button></td></tr>`).join('')}</tbody></table>`
      : emptyState('No staff found', 'users');
  };
  $('#st-prop')?.addEventListener('change', (e) => { pid = e.target.value; load(); });
  $('#st-search').addEventListener('input', (e) => { search = e.target.value; draw(); });
  $('#st-inactive').addEventListener('change', (e) => { showInactive = e.target.checked; draw(); });
  $('#add-staff').onclick = () => staffModal(null, pid, load);
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-edit]'); if (b) staffModal(rows.find((r) => r.id === Number(b.dataset.edit)), pid, load); });
  await load();
}

function staffModal(s, pid, done) {
  const linked = !!s?.user_id;
  openModal({
    title: s ? `Edit ${s.name}` : 'Add staff member',
    sub: linked ? 'This person has a manager login - name, email and status are managed under User accounts.' : '',
    body: `<div class="form-grid">
      <div class="field full"><label for="sf-name">Full name</label><input class="input" id="sf-name" name="name" value="${esc(s?.name)}" ${linked ? 'disabled' : ''} required maxlength="80"></div>
      <div class="field"><label for="sf-pos">Position</label><input class="input" id="sf-pos" name="position" list="positions" value="${esc(s?.position)}" maxlength="60"><datalist id="positions">${POSITIONS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div>
      ${isAdmin() ? `<div class="field"><label for="sf-prop">Property</label><select class="select" id="sf-prop" name="property_id" ${linked ? 'disabled' : ''}>${propertyOptions(s?.property_id || pid || S.props[0]?.id, { all: false })}</select></div>` : '<div></div>'}
      <div class="field"><label for="sf-phone">Phone</label><input class="input" id="sf-phone" name="phone" type="tel" value="${esc(s?.phone)}" maxlength="40"></div>
      <div class="field"><label for="sf-email">Email</label><input class="input" id="sf-email" name="email" type="email" value="${esc(s?.email)}" ${linked ? 'disabled' : ''} maxlength="120"></div>
      <div class="field"><label for="sf-start">Shift starts</label><input class="input" id="sf-start" name="shift_start" type="time" value="${esc(s?.shift_start || '09:00')}" required></div>
      <div class="field"><label for="sf-end">Shift ends</label><input class="input" id="sf-end" name="shift_end" type="time" value="${esc(s?.shift_end || '17:00')}" required></div>
      ${s && !linked ? `<label class="check full"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Active (inactive staff are hidden from the time clock)</label>` : ''}
      <p class="hint full">Overnight shifts are fine - e.g. 11:00 PM to 7:00 AM.</p></div>`,
    submit: s ? 'Save changes' : 'Add staff member',
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name') || s?.name, position: val(f, 'position'), phone: val(f, 'phone'), email: val(f, 'email') || s?.email || '',
        shift_start: val(f, 'shift_start'), shift_end: val(f, 'shift_end'), property_id: val(f, 'property_id') || s?.property_id };
      if (f.elements.active) body.active = f.elements.active.checked;
      if (s) await api('PUT', `/api/staff/${s.id}`, body); else await api('POST', '/api/staff', body);
      close(); toast(s ? 'Staff member updated' : `${body.name} added`); await done();
    },
  });
}

/* ============================================================ logs */
async function viewLogs(el) {
  const today = ymdIn(new Date(), S.me.timezone);
  const st = { property_id: isAdmin() ? S.prop : '', staff_id: '', from: addDays(today, -6), to: today, type: '', late: '' };
  let rows = []; let staff = [];
  el.innerHTML = `
    <div class="section-head"><div class="grow"><h2>Attendance logs</h2><p>Every punch with day, date and time. Corrections are kept in the audit trail.</p></div>
      <button class="btn" id="lg-export">${icon('download')}Export CSV</button></div>
    <div class="filters">
      ${isAdmin() ? `<div class="field"><label for="lg-prop">Property</label><select class="select select-sm" id="lg-prop" data-k="property_id">${propertyOptions(st.property_id)}</select></div>` : ''}
      <div class="field"><label for="lg-staff">Staff</label><select class="select select-sm" id="lg-staff" data-k="staff_id"></select></div>
      <div class="field"><label for="lg-from">From</label><input class="input input-sm" type="date" id="lg-from" data-k="from" value="${st.from}"></div>
      <div class="field"><label for="lg-to">To</label><input class="input input-sm" type="date" id="lg-to" data-k="to" value="${st.to}"></div>
      <div class="field"><label for="lg-type">Action</label><select class="select select-sm" id="lg-type" data-k="type"><option value="">All actions</option>${Object.entries(EVENT).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="lg-late" data-k="late"> Late arrivals only</label>
    </div>
    <div class="card"><div class="card-head"><div class="grow"><h3 id="lg-count">Entries</h3></div></div><div class="table-wrap" id="lg-table"></div></div>`;
  const loadStaff = async () => {
    staff = await api('GET', `/api/staff${qs({ property_id: st.property_id, include_inactive: 1 })}`);
    $('#lg-staff').innerHTML = `<option value="">All staff</option>${staff.map((s) => `<option value="${s.id}">${esc(s.name)}${isAdmin() && !st.property_id ? ` - ${esc(s.property_name)}` : ''}</option>`).join('')}`;
  };
  const load = async () => {
    rows = await api('GET', `/api/events${qs(st)}`);
    $('#lg-count').textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? 'entry' : 'entries'}${rows.length >= 1000 ? ' (first 1,000)' : ''}`;
    $('#lg-table').innerHTML = rows.length ? `<table class="table"><thead><tr><th>Day &amp; date</th><th>Time</th><th>Staff</th>${isAdmin() ? '<th>Property</th>' : ''}<th>Action</th><th>Reason / note</th><th>Recorded by</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(fYmd(r.local_date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</td>
        <td class="num">${esc(fTime(r.at, r.timezone))}${r.edited_at ? `<div class="edited" title="${esc(`Originally ${fDateTime(r.original_at, r.timezone)} - changed by ${r.edited_by_name}: ${r.edit_reason}`)}">Edited</div>` : ''}</td>
        <td><div class="n">${esc(r.staff_name)}</div><div class="hint">${esc(r.position)}</div></td>${isAdmin() ? `<td>${esc(r.property_name)}</td>` : ''}
        <td><span class="row">${icon(EVENT[r.type].icon)}${esc(EVENT[r.type].label)}</span></td>
        <td>${r.reason_type ? `<b>${esc(r.reason_type)}</b> ` : ''}${r.note ? esc(r.note) : r.reason_type ? '' : '<span class="faint">-</span>'}${r.late_minutes ? ` ${pill('late', `${r.late_minutes}m late`)}` : ''}</td>
        <td class="muted">${esc(r.recorded_by_name || 'System')}</td>
        <td class="right"><button class="btn btn-sm btn-ghost" data-fix="${r.id}" aria-label="Correct entry">${icon('edit')}Correct</button></td></tr>`).join('')}</tbody></table>`
      : emptyState('No entries for these filters', 'list');
  };
  $$('[data-k]', el).forEach((inp) => inp.addEventListener('change', async () => {
    st[inp.dataset.k] = inp.type === 'checkbox' ? (inp.checked ? '1' : '') : inp.value;
    if (inp.dataset.k === 'property_id') { st.staff_id = ''; await loadStaff(); }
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
      <div class="field"><label for="cf-time">Time (${esc(tzLabel(r.timezone))})</label><input class="input" type="time" id="cf-time" name="time" value="${hmIn(d, r.timezone)}" required></div>
      <div class="field full"><label for="cf-note">Note</label><input class="input" id="cf-note" name="note" value="${esc(r.note)}" maxlength="300"></div>
      <div class="field full"><label for="cf-reason">Reason for correction (required)</label><input class="input" id="cf-reason" name="edit_reason" maxlength="200" placeholder="e.g. Forgot to check out - confirmed with CCTV" required></div>
      <p class="hint full">${icon('lock')} The original time is kept, and the change is written to the audit log with your name.</p></div>`,
    submit: 'Save correction',
    onSubmit: async (f, close) => {
      await api('PATCH', `/api/events/${r.id}`, { date: val(f, 'date'), time: val(f, 'time'), note: val(f, 'note'), edit_reason: val(f, 'edit_reason') });
      close(); toast('Entry corrected'); await done();
    },
  });
}

/* ============================================================ reports */
async function viewReports(el) {
  const today = ymdIn(new Date(), S.me.timezone);
  const st = { property_id: isAdmin() ? S.prop : '', from: addDays(today, -6), to: today };
  let data = null;
  const ranges = { today: [0, 0], week: [-6, 0], fortnight: [-13, 0], month: [-29, 0] };
  el.innerHTML = `
    <div class="section-head"><div class="grow"><h2>Reports</h2><p>Hours, breaks and punctuality per person - ready for payroll.</p></div>
      <button class="btn" id="rp-print">${icon('printer')}Print</button><button class="btn btn-primary" id="rp-export">${icon('download')}Export CSV</button></div>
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
    const brk = rows.reduce((a, r) => a + r.breakHours, 0);
    $('#rp-tiles').innerHTML = [
      tile('Total hours worked', fHours(total), `${fYmd(data.from)} – ${fYmd(data.to)}`, null, 'timer'),
      tile('Days worked', shifts.toLocaleString(), `${rows.filter((r) => r.days).length} people worked`, null, 'users'),
      tile('Average shift', shifts ? fHours(total / shifts) : '-', 'Excluding breaks', null, 'clock'),
      tile('Late arrivals', late, `Break time ${fHours(brk)}`, 'critical'),
    ].join('');
    const max = Math.max(...rows.map((r) => r.hours), 1);
    $('#rp-table').innerHTML = rows.length ? `<table class="table"><thead><tr><th>Staff</th>${isAdmin() ? '<th>Property</th>' : ''}<th class="right">Days</th><th>Hours worked</th><th class="right">Avg / day</th><th class="right">Breaks</th><th class="right">Late</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><div class="cell-person"><div class="avatar">${esc(initials(r.name))}</div><div><div class="n">${esc(r.name)}</div><div class="s">${esc(r.position)}</div></div></div></td>
        ${isAdmin() ? `<td>${esc(r.property_name)}</td>` : ''}<td class="right num">${r.days}</td>
        <td><div class="row"><span class="num">${fHours(r.hours)}</span><span class="meter"><span class="meter-fill" data-w="${(r.hours / max) * 100}"></span></span></div></td>
        <td class="right num">${r.days ? fHours(r.hours / r.days) : '-'}</td><td class="right num">${r.breaks} · ${fHours(r.breakHours)}</td>
        <td class="right">${r.late ? pill('late', `${r.late}× · ${r.lateMinutes}m`) : '<span class="faint">0</span>'}</td></tr>`).join('')}</tbody></table>`
      : emptyState('No attendance in this range', 'chart');
    $$('.meter-fill', el).forEach((m) => { m.style.width = `${m.dataset.w}%`; });
  };
  $$('[data-k]', el).forEach((inp) => inp.addEventListener('change', () => { st[inp.dataset.k] = inp.value; $$('[data-range]', el).forEach((c) => c.setAttribute('aria-pressed', 'false')); load().catch((e) => toast(e.message, 'error')); }));
  $$('[data-range]', el).forEach((c) => c.addEventListener('click', () => {
    const [a, b] = ranges[c.dataset.range]; st.from = addDays(today, a); st.to = addDays(today, b);
    $('#rp-from').value = st.from; $('#rp-to').value = st.to;
    $$('[data-range]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    load().catch((e) => toast(e.message, 'error'));
  }));
  $('#rp-print').onclick = () => window.print();
  $('#rp-export').onclick = () => downloadCsv(`hours_report_${st.from}_to_${st.to}.csv`,
    ['Staff', 'Position', 'Property', 'Days worked', 'Hours worked', 'Avg hours/day', 'Breaks', 'Break hours', 'Late arrivals', 'Late minutes'],
    data.rows.map((r) => [r.name, r.position, r.property_name, r.days, r.hours, r.days ? Math.round((r.hours / r.days) * 10) / 10 : '', r.breaks, r.breakHours, r.late, r.lateMinutes]));
  await load();
}

/* ============================================================ properties */
async function viewProperties(el) {
  const draw = async () => {
    S.props = await api('GET', '/api/properties');
    el.innerHTML = `
      <div class="section-head"><div class="grow"><h2>Properties</h2><p>Hotels and motels in your group. Each runs on its own local time zone.</p></div>
        <button class="btn btn-primary" id="add-prop">${icon('plus')}Add property</button></div>
      <div class="prop-grid">${S.props.map((p) => `<div class="card prop-card">
        <div class="head"><div class="prop-icon">${icon('building')}</div><div class="grow"><h3>${esc(p.name)}</h3><div class="hint">${esc(p.type)} · ${esc(p.city || '-')}</div></div>${p.active ? '' : '<span class="pill inactive">Inactive</span>'}</div>
        <div class="prop-stats"><div><div class="k">Staff</div><div class="v num">${p.staff_count}</div></div><div><div class="k">Local time</div><div class="v num">${esc(fTime(new Date(), p.timezone))}</div></div><div><div class="k">Zone</div><div class="v">${esc(tzLabel(p.timezone))}</div></div></div>
        <div class="hint">${icon('users')} Manager: ${esc(p.managers || 'Not assigned')}</div>
        <div class="hint">${esc(p.address || '')}${p.phone ? ` · ${esc(p.phone)}` : ''}</div>
        <div class="row"><button class="btn btn-sm" data-edit="${p.id}">${icon('edit')}Edit</button><a class="btn btn-sm btn-ghost" href="#/clock" data-clock="${p.id}">${icon('clock')}Time clock</a></div>
      </div>`).join('') || `<div class="card">${emptyState('No properties yet', 'building')}</div>`}</div>`;
    $('#add-prop').onclick = () => propertyModal(null, draw);
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => propertyModal(propById(b.dataset.edit), draw)));
    $$('[data-clock]', el).forEach((a) => a.addEventListener('click', () => { S.clockProp = a.dataset.clock; localStorage.setItem('sd-clock-prop', S.clockProp); }));
  };
  await draw();
}

function propertyModal(p, done) {
  let zones = ['UTC'];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { /* old browser */ }
  const tz = p?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  openModal({
    title: p ? `Edit ${p.name}` : 'Add property', wide: true,
    body: `<div class="form-grid">
      <div class="field full"><label for="pf-name">Property name</label><input class="input" id="pf-name" name="name" value="${esc(p?.name)}" maxlength="80" required></div>
      <div class="field"><label for="pf-type">Type</label><select class="select" id="pf-type" name="type">${S.meta.propertyTypes.map((t) => `<option ${t === (p?.type || 'Hotel') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label for="pf-tz">Time zone</label><select class="select" id="pf-tz" name="timezone">${zones.map((z) => `<option ${z === tz ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select></div>
      <div class="field full"><label for="pf-addr">Address</label><input class="input" id="pf-addr" name="address" value="${esc(p?.address)}" maxlength="160"></div>
      <div class="field"><label for="pf-city">City</label><input class="input" id="pf-city" name="city" value="${esc(p?.city)}" maxlength="80"></div>
      <div class="field"><label for="pf-phone">Phone</label><input class="input" id="pf-phone" name="phone" value="${esc(p?.phone)}" maxlength="40"></div>
      ${p ? `<label class="check full"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Active</label>` : ''}</div>`,
    submit: p ? 'Save changes' : 'Add property',
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name'), type: val(f, 'type'), timezone: val(f, 'timezone'), address: val(f, 'address'), city: val(f, 'city'), phone: val(f, 'phone') };
      if (f.elements.active) body.active = f.elements.active.checked;
      if (p) await api('PUT', `/api/properties/${p.id}`, body); else await api('POST', '/api/properties', body);
      close(); toast(p ? 'Property updated' : 'Property added - now create a manager account for it'); await done();
    },
  });
}

/* ============================================================ users */
const genPassword = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz'; const d = '23456789'; const s = '@#$%!';
  const r = (set) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  return [r(a), r(a), r(a), r(a), r(a), r(a), r(d), r(d), r(s), r(a.slice(0, 24))].join('');
};

async function viewUsers(el) {
  const draw = async () => {
    const users = await api('GET', '/api/users');
    el.innerHTML = `
      <div class="section-head"><div class="grow"><h2>User accounts</h2><p>Only super admins can create logins. Each manager is tied to one property and is added to its staff list automatically.</p></div>
        <button class="btn btn-primary" id="add-user">${icon('plus')}Create account</button></div>
      <div class="card"><div class="table-wrap"><table class="table"><thead><tr><th>User</th><th>Role</th><th>Property</th><th>Last sign-in</th><th>Status</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr><td><div class="cell-person"><div class="avatar ${u.role === 'superadmin' ? 'accent' : ''}">${esc(initials(u.name))}</div><div><div class="n">${esc(u.name)}${u.id === S.me.id ? ' <span class="faint">(you)</span>' : ''}</div><div class="s">${esc(u.email)}</div></div></div></td>
        <td>${u.role === 'superadmin' ? '<span class="pill brand">Super admin</span>' : '<span class="pill">Manager</span>'}</td><td>${esc(u.property_name || '-')}</td>
        <td class="muted">${u.last_login ? esc(fDateTime(u.last_login)) : 'Never'}</td><td>${u.active ? pill('on_duty', 'Active') : '<span class="pill inactive">Disabled</span>'}</td>
        <td class="right"><div class="row row-end"><button class="btn btn-sm" data-edit="${u.id}">${icon('edit')}Edit</button><button class="btn btn-sm btn-ghost" data-reset="${u.id}">${icon('key')}Reset password</button></div></td></tr>`).join('')}
      </tbody></table></div></div>`;
    $('#add-user').onclick = () => userModal(null, draw);
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => userModal(users.find((u) => u.id === Number(b.dataset.edit)), draw)));
    $$('[data-reset]', el).forEach((b) => b.addEventListener('click', () => resetModal(users.find((u) => u.id === Number(b.dataset.reset)))));
  };
  await draw();
}

function userModal(u, done) {
  const pw = genPassword();
  openModal({
    title: u ? `Edit ${u.name}` : 'Create account', wide: true,
    body: `<div class="form-grid">
      <div class="field"><label for="uf-name">Full name</label><input class="input" id="uf-name" name="name" value="${esc(u?.name)}" maxlength="80" required></div>
      <div class="field"><label for="uf-email">Email (used to sign in)</label><input class="input" id="uf-email" name="email" type="email" value="${esc(u?.email)}" maxlength="120" required></div>
      <div class="field"><label for="uf-role">Role</label><select class="select" id="uf-role" name="role"><option value="manager" ${u?.role !== 'superadmin' ? 'selected' : ''}>Property manager</option><option value="superadmin" ${u?.role === 'superadmin' ? 'selected' : ''}>Super admin</option></select></div>
      <div class="field" id="uf-prop-wrap"><label for="uf-prop">Property</label><select class="select" id="uf-prop" name="property_id">${propertyOptions(u?.property_id, { all: false })}</select></div>
      ${u ? `<label class="check full"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Account active (disabling signs the user out immediately)</label>` : `
      <div class="field"><label for="uf-start">Manager shift starts</label><input class="input" type="time" id="uf-start" name="shift_start" value="09:00"></div>
      <div class="field"><label for="uf-end">Manager shift ends</label><input class="input" type="time" id="uf-end" name="shift_end" value="17:00"></div>
      <div class="field full"><label for="uf-pw">Temporary password</label><div class="row"><input class="input grow num" id="uf-pw" name="password" value="${esc(pw)}" required><button type="button" class="btn" id="uf-gen">${icon('refresh')}Generate</button></div>
        <span class="hint">Share this securely. The user is asked to change it on first sign-in.</span></div>`}</div>`,
    submit: u ? 'Save changes' : 'Create account',
    onOpen: (f) => {
      const sync = () => { $('#uf-prop-wrap', f).classList.toggle('hidden', f.elements.role.value !== 'manager'); };
      f.elements.role.addEventListener('change', sync); sync();
      $('#uf-gen', f)?.addEventListener('click', () => { f.elements.password.value = genPassword(); });
    },
    onSubmit: async (f, close) => {
      const body = { name: val(f, 'name'), email: val(f, 'email'), role: val(f, 'role'), property_id: val(f, 'property_id') };
      if (u) { body.active = f.elements.active.checked; await api('PUT', `/api/users/${u.id}`, body); }
      else { Object.assign(body, { password: f.elements.password.value, shift_start: val(f, 'shift_start'), shift_end: val(f, 'shift_end'), must_change_password: true }); await api('POST', '/api/users', body); }
      close(); toast(u ? 'Account updated' : `Account created for ${body.email}`);
      S.props = await api('GET', '/api/properties');
      await done();
    },
  });
}

function resetModal(u) {
  openModal({
    title: `Reset password - ${u.name}`, sub: 'The user is signed out everywhere and must choose a new password at next sign-in.',
    body: `<div class="field"><label for="rp-pw">New temporary password</label><div class="row"><input class="input grow num" id="rp-pw" name="password" value="${esc(genPassword())}" required><button type="button" class="btn" id="rp-gen">${icon('refresh')}Generate</button></div></div>`,
    submit: 'Reset password',
    onOpen: (f) => { $('#rp-gen', f).onclick = () => { f.elements.password.value = genPassword(); }; },
    onSubmit: async (f, close) => { await api('POST', `/api/users/${u.id}/reset-password`, { password: f.elements.password.value }); close(); toast('Password reset'); },
  });
}

/* ============================================================ audit */
async function viewAudit(el) {
  const rows = await api('GET', '/api/audit');
  let q = '';
  el.innerHTML = `
    <div class="section-head"><div class="grow"><h2>Audit log</h2><p>Sign-ins, account changes, punches and corrections - the latest 300 events.</p></div>
      <button class="btn" id="au-export">${icon('download')}Export CSV</button></div>
    <div class="filters"><div class="field grow"><label for="au-q">Search</label><input class="input input-sm" id="au-q" placeholder="User, action or detail"></div></div>
    <div class="card"><div class="table-wrap" id="au-table"></div></div>`;
  const draw = () => {
    const list = rows.filter((r) => !q || `${r.user_name} ${r.email} ${r.action} ${r.details}`.toLowerCase().includes(q));
    $('#au-table').innerHTML = list.length ? `<table class="table"><thead><tr><th>When</th><th>User</th><th>Action</th><th>Details</th><th>IP</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td class="num muted">${esc(fDateTime(r.at))}</td><td>${esc(r.user_name || 'System')}</td><td><code>${esc(r.action)}</code></td><td>${esc(r.details)}</td><td class="faint num">${esc(r.ip)}</td></tr>`).join('')}</tbody></table>`
      : emptyState('Nothing matches', 'history');
  };
  $('#au-q').addEventListener('input', (e) => { q = e.target.value.toLowerCase(); draw(); });
  $('#au-export').onclick = () => downloadCsv('audit_log.csv', ['When (UTC)', 'User', 'Email', 'Action', 'Details', 'IP'], rows.map((r) => [r.at, r.user_name || 'System', r.email || '', r.action, r.details, r.ip]));
  draw();
}

/* ============================================================ settings */
async function viewSettings(el) {
  const s = await api('GET', '/api/settings');
  el.innerHTML = `
    <div class="section-head"><div class="grow"><h2>Settings</h2><p>Organisation-wide rules applied to every property.</p></div></div>
    <div class="grid-2">
      <form class="card" id="set-form" novalidate>
        <div class="card-head"><h3>General</h3></div>
        <div class="card-pad"><div class="form-grid">
          <div class="field full"><label for="s-co">Company / group name</label><input class="input" id="s-co" name="company_name" value="${esc(s.company_name)}" maxlength="80" required></div>
          <div class="field"><label for="s-grace">Late grace period (minutes)</label><input class="input" id="s-grace" name="grace_minutes" type="number" min="0" max="120" value="${s.grace_minutes}" required>
            <span class="hint">Check-ins later than shift start + grace are marked late.</span></div>
          <div class="error-box hidden full" id="s-err"></div>
          <div class="full"><button class="btn btn-primary" type="submit">${icon('check')}Save settings</button></div></div></div>
      </form>
      <div class="card"><div class="card-head"><h3>Security in this build</h3></div><ul class="feed">
        ${[['lock', 'Passwords hashed with scrypt and a per-user salt'], ['key', 'HttpOnly, SameSite=Strict session cookies that expire after 8 hours'],
          ['shield', 'Role checks and property scoping on every API request'], ['alert', 'Sign-in locks for 15 minutes after 5 failed attempts'],
          ['clock', 'Punch times come from the server clock, not the device'], ['history', 'Every change and correction is written to the audit log'],
          ['check', 'Strict Content-Security-Policy, parameterised SQL, escaped output']]
          .map(([i, t]) => `<li><div class="ic in">${icon(i)}</div><div class="what">${esc(t)}</div></li>`).join('')}</ul></div>
    </div>`;
  $('#set-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const err = $('#s-err'); err.classList.add('hidden');
    try {
      S.settings = await api('PUT', '/api/settings', { company_name: val(f, 'company_name'), grace_minutes: Number(val(f, 'grace_minutes')) });
      toast('Settings saved'); renderShell('settings'); await viewSettings($('#content'));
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
      // keep multi-part cell content together when the row becomes a card
      if (i > 0 && heads[i] && td.childNodes.length > 1) {
        const v = document.createElement('div');
        v.className = 'td-v';
        v.append(...td.childNodes);
        td.append(v);
      }
    }));
  });
}
new MutationObserver(() => labelTables()).observe(document.getElementById('app'), { childList: true, subtree: true });

/* ============================================================ boot */
router();
