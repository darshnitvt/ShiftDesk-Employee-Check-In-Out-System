# ShiftDesk — Staff Attendance for Hotels & Motels

A multi-property check-in / check-out system. A **Super Admin** runs the whole group;
each **Property Manager** records attendance (their own and their staff's) for one hotel or motel.

## Run it

Requires **Node.js 22.13+** (built-in SQLite). There are **no npm dependencies** to install.

```bash
npm start          # http://localhost:3000
npm run reset      # wipe the database and regenerate 14 days of demo data
```

> Run `npm run reset` just before a demo so "today" has fresh activity.
> Use a different port with `PORT=4000 npm start` (PowerShell: `$env:PORT=4000; npm start`).

| Role | Email | Password |
|---|---|---|
| Super admin | admin@demo.com | Admin@123 |
| Manager – Seaside Grand Hotel (Miami) | manager.seaside@demo.com | Manager@123 |
| Manager – Pinewood Motor Inn (Austin) | manager.pinewood@demo.com | Manager@123 |
| Manager – Royal Palm Residency (Ahmedabad) | manager.royalpalm@demo.com | Manager@123 |

## Features

**Super admin**
- Group dashboard: on duty / on break / late today / hours, 7-day hours chart, per-property live table
- Properties: create and edit hotels and motels, each with its own time zone
- User accounts: create managers (auto-added to that property's staff), edit or disable them, reset passwords
- Can record attendance and view logs and reports for any property
- Audit log of every sign-in, change, punch and correction
- Settings: company name, late grace period

**Property manager**
- Time clock: live clock in the property's time zone, **Check in / Break / End break / Check out**
  - Every punch stores the **day, date and time** (from the server clock, so the device can't fake it)
  - Break requires a reason (Lunch, Short break, Emergency, Personal, Other) plus a free-text note,
    which is required for Emergency and Other
  - Optional note on check-in and check-out (e.g. "bus delayed")
- "My attendance" card: managers record their own check-in and check-out too
- Staff management with scheduled shifts (overnight shifts supported); late arrivals are flagged automatically
- Attendance logs with filters, **corrections that require a reason** (the original time is kept), and CSV export
- Reports: hours, days, breaks and lateness per person, with CSV export and print

**Everyone:** light and dark theme, keyboard accessible, and fully responsive:

| Screen | Layout |
|---|---|
| Wide desktop (≥1600px) | Full sidebar, content centred at 1600px |
| Laptop / desktop | Full sidebar, 4-up stat tiles |
| Tablet landscape (861–1100px) | Collapsed icon-rail sidebar |
| Tablet portrait (≤860px) | Slide-out drawer menu, single-column panels |
| Phone (≤640px) | Bottom tab bar, tables become stacked cards, dialogs open as bottom sheets |
| Small phone (≤380px) | Single-column filters, stacked action buttons |

Touch devices get 44px tap targets. Inputs use 16px text, so iOS doesn't zoom in. Notch and home-bar
safe areas are respected. Verified with no horizontal overflow on every page at 320, 390, 768, 1024, 1366 and 1920px.

## Security (demo-grade, but done properly)
- Passwords hashed with **scrypt** + per-user salt; temporary passwords force a change at first login
- Random session tokens (stored hashed) in **HttpOnly, SameSite=Strict** cookies, with an 8-hour expiry
- Role checks + property scoping on **every** API route (a manager cannot touch another property)
- Login lockout: 5 failed attempts locks that account and IP for 15 minutes
- Strict **Content-Security-Policy**, X-Frame-Options DENY, nosniff, no-referrer
- JSON-only, same-origin check on writes (CSRF defence); request size limit
- Parameterised SQL everywhere; all output HTML-escaped; CSV export guards against formula injection
- Full audit trail

For production: serve over HTTPS behind a reverse proxy, set `NODE_ENV=production` (adds the `Secure` cookie flag),
and move to PostgreSQL.

## Project layout
```
server.js          HTTP server, router, auth, all API endpoints
src/db.js          SQLite schema, password hashing, demo seed
src/time.js        time-zone maths, late detection, shift/hours calculation
public/index.html  SPA shell
public/css/app.css design tokens (light + dark) and components
public/js/app.js   front-end views (vanilla JS, no build step)
data/              SQLite database (created on first run)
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
