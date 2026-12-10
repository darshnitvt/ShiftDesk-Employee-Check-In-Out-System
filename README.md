# ShiftDesk — Staff Attendance for Hotels & Motels

ShiftDesk tracks attendance across a group of hotels and motels. The **owner (super admin)** runs the whole group:
properties, manager accounts, pay rates, reports and settings. Each **property manager** records check-ins, breaks and
check-outs for their own property, including their own.

## Getting started

Requires **Node.js 22.13+** (it uses Node's built-in SQLite). There are **no npm dependencies** to install.

```bash
npm start                # http://localhost:3000
npm run reset-database   # back up the current database to data/backups/, then start from scratch
```

Use a different port with `PORT=4000 npm start` (PowerShell: `$env:PORT=4000; npm start`).

### First sign-in

A new install creates eight US properties, a manager for each, their staff, and 30 days of attendance history,
so every screen has data from the first sign-in.

| Account | Email | Initial password |
|---|---|---|
| Owner (super admin) | `admin@shiftdesk.local` | `Admin@123` |
| Managers | `<first name>@shiftdesk.local`, e.g. `olivia@shiftdesk.local` | `Manager@123` |

> **Change these passwords straight away.** Until you do, ShiftDesk shows a warning banner, and the owner's
> overview lists every account that still uses its initial password. Under **Managers → Reset password**, the owner
> can give each manager their own temporary password, which the manager must change at first sign-in.

| Property | City | Time zone | Manager |
|---|---|---|---|
| Seaside Grand Hotel | Miami, FL | Eastern | Olivia Bennett |
| Liberty Square Hotel | New York, NY | Eastern | James Wilson |
| Pinewood Motor Inn | Austin, TX | Central | Marcus Reed |
| Lakeshore Lodge | Chicago, IL | Central | David Thompson |
| Rocky Ridge Inn | Denver, CO | Mountain | Emily Carter |
| Desert Bloom Motel | Phoenix, AZ | Arizona (no DST) | Carlos Rivera |
| Golden Gate Suites | San Francisco, CA | Pacific | Hannah Lee |
| Palm Coast Motel | San Diego, CA | Pacific | Sophia Martinez |

Rename, edit or deactivate any of these to match your own group, under **Properties** and **Managers**.

## Features

**Owner (super admin)**
- **Overview**: who is working right now, today's attendance rate, late arrivals and labor cost across the group,
  plus a health card for every property, showing its local time, attendance, alerts and manager
- **Needs your attention**: missed check-outs, no-shows, overdue breaks, accounts still using their initial password,
  and properties without a manager
- **Labor cost by property** for the last 7 days, calculated from recorded hours × hourly rates
- **Manager activity**: last sign-in and punches in the last 24 hours, to see whether each property is using ShiftDesk
- Properties, manager accounts, the staff directory and **announcements** to managers (to all properties or one)
- **Reports & payroll**: hours, breaks, lateness, hourly rate and cost per person, with CSV export
- Hourly rates and pay figures are visible **only to the owner**
- Settings: home time zone, late grace period, alert thresholds, break allowances per reason, and a one-click **database backup**
- Audit log of every sign-in, change, punch and correction

**Property manager**
- **Dashboard** with live notifications:
  - a break ends within 5 minutes
  - a break is overdue
  - someone hasn't checked in after their shift started
  - someone is still checked in after their shift ended
  - someone is approaching overtime
- **Time clock**:
  - Check in, Break, End break and Check out. Every punch stores the day, date and time from the server clock.
  - Each break needs a reason (Lunch, Short break, Emergency, Personal or Other) and can carry a note. The note is required for Emergency and Other.
  - Running breaks count down against their allowance.
- **Employee profiles**: select anyone to see their:
  - phone (tap to call), email, address and emergency contact
  - schedule and hire date
  - hours, on-time rate, absences and breaks over 7, 14, 30 or 90 days
  - hours-per-day chart and full attendance history, with CSV export
- Attendance logs, with corrections that require a reason (the original time is kept), and reports

**Everyone:** light and dark themes, a notification bell, US time zones by default (each property shows its own local
time), keyboard accessible, and fully responsive from 320px phones to wide desktops.

## Deploying

- Serve it over **HTTPS** behind a reverse proxy (nginx, Caddy, IIS), and set `NODE_ENV=production` to add the `Secure` flag to the session cookie.
- Set `SHIFTDESK_DATA_DIR` to keep the database outside the app folder, e.g. `SHIFTDESK_DATA_DIR=/var/lib/shiftdesk`.
- **Back up regularly**:
  - Owner → Settings → *Download backup* gives a consistent copy of the whole database.
  - `npm run reset-database` always saves a copy to `data/backups/` before it wipes anything.
- Run it under a process manager, such as systemd, pm2 or a Windows service, so it restarts automatically.

## Security
- **Passwords:**
  - Hashed with **scrypt** and a per-user salt.
  - A temporary password must be changed at first sign-in.
  - Accounts still on their initial password are flagged.
- **Sessions:** random tokens, stored hashed, in **HttpOnly, SameSite=Strict** cookies that expire after 8 hours.
- **Access control:**
  - Every API route checks the user's role and property, so a manager can't reach another property.
  - Pay data is removed from every response a manager receives.
- **Sign-in lockout:** 5 failed attempts lock that account and IP address for 15 minutes.
- **Browser protections:**
  - A strict **Content-Security-Policy**, `X-Frame-Options: DENY`, `nosniff` and `no-referrer`.
  - Writes must be JSON from the same origin, as a CSRF defence.
  - Request size is limited.
- **Data handling:**
  - Every SQL query is parameterised.
  - All output is HTML-escaped.
  - CSV exports guard against formula injection.
- **Audit trail:** every change is recorded.

## Project layout
```
server.js          HTTP server, router, auth, API endpoints, notification engine
src/db.js          SQLite schema, migrations, settings, password hashing, initial data
src/time.js        time-zone maths, schedules, late detection, shift/hours calculation
public/index.html  app shell
public/css/app.css design tokens (light + dark), components, responsive layout
public/js/app.js   front-end views (vanilla JS, no build step)
data/              SQLite database and backups (created on first run)
```

## Typography: Manrope

One typeface across the entire app: **Manrope** (variable, weights 200–800). It is self-hosted in
`public/fonts/`, so it works offline and satisfies the strict Content-Security-Policy, with no Google Fonts request.
It is licensed under the SIL Open Font License 1.1 (`public/fonts/OFL-Manrope.txt`).

| Weight | Usage |
|---|---|
| 400 Regular | Descriptions, labels |
| 500 Medium | Navigation, table content, form labels |
| 600 Semibold | Card headings, buttons |
| 700 Bold | Page titles, statistics |
| 800 ExtraBold | Live clock, login headline |

Tabular figures (`tnum`) are used where numbers must line up or tick in place: tables, clocks, durations and stats.
Prose keeps proportional figures, because Manrope's tabular "1" is very wide and makes "10 min" read as "1 0 min".

## Colour palette — "Harbor Teal & Brass"

| Token | Light | Dark | Use |
|---|---|---|---|
| Background | `#F4F6F8` | `#0A0F14` | App canvas |
| Surface | `#FFFFFF` | `#111920` | Cards, sidebar |
| Surface 2 | `#F0F3F6` | `#17212A` | Table headers, inputs, hover |
| Border | `#E1E7ED` | `#22303C` | Dividers |
| Text | `#0F1B2A` | `#E6EDF3` | Primary text |
| Text 2 | `#4A5B6E` | `#9DAEBE` | Secondary text |
| **Brand (teal)** | `#0F766E` | `#2DB8A9` | Primary buttons, active nav |
| Brand soft | `#E3F2F0` | `rgba(45,184,169,.14)` | Selected states |
| **Accent (brass)** | `#B7791F` | `#E0A84E` | Hospitality warmth, highlights |
| Chart series / today | `#008C7E` / `#B7791F` | `#14998B` / `#CC8F33` | Validated for contrast + colour-blind safety |
| Status: good | `#0AAC23` | `#0AAC23` | On duty, check in |
| Status: warning | `#FBB315` | `#FBB315` | On break |
| Status: critical | `#DC3C3D` | `#DC3C3D` | Late, check out |

Status colours always appear with a dot or icon **and** a text label, never colour alone.
