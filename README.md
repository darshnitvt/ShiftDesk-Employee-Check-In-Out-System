# ShiftDesk — Workforce Control for Hotels & Motels

ShiftDesk tracks attendance across a group of hotels and motels. It has three roles, each with a clear scope:

| Role | Scope |
|---|---|
| **Super Admin** (owner) | Controls the platform and the registered properties: properties, managers, all employees, reports, announcements, audit logs, roles & permissions, platform settings, billing and system health. |
| **Hotel Manager** | Runs daily operations at their own hotel: attendance, shifts, breaks, leave, departments and staff. |
| **Employee** | Uses ShiftDesk for themselves: their attendance, shifts, break requests and leave applications. A manager records their check-in and check-out. |

## Getting started

Requires **Node.js 22.13+** (it uses Node's built-in SQLite). There are **no npm dependencies** to install.

```bash
npm start                # http://localhost:3000
npm run reset-database   # back up the current database to data/backups/, then start from scratch
```

Use a different port with `PORT=4000 npm start` (PowerShell: `$env:PORT=4000; npm start`).

### Usernames

Everyone signs in with a **username**, not an email address. ShiftDesk builds it from the person's first name and,
for managers and employees, their property:

| Role | Username format | Example |
|---|---|---|
| Super Admin | `firstname_admin@shiftdesk` | `alex_admin@shiftdesk` |
| Hotel Manager | `firstname_manager_hotelname@shiftdesk` | `olivia_manager_seasidegrandhotel@shiftdesk` |
| Employee | `firstname_employee_hotelname@shiftdesk` | `chloe_employee_seasidegrandhotel@shiftdesk` |

- If two people at the same property share a first name, the second one gets a number: `olivia2_manager_…`.
- Usernames update automatically when a person's name or their property's name changes; the new username is shown
  in the app straight away.
- Email addresses are now contact details only.

**Upgrading an existing database:** the first start after updating backs up the database
(`data/shiftdesk-before-upgrade-*.db`), then gives every existing account a username in this format. Passwords and
2-step verification settings are kept. The new usernames are printed in the terminal at startup and listed under **Managers**.

### First sign-in

A new install creates eight US properties, each with a manager, staff, departments, two employee sign-ins and 30 days
of attendance history, so every screen has data from the first sign-in.

| Account | Username | Initial password |
|---|---|---|
| Super Admin | `alex_admin@shiftdesk` | `Admin@123` |
| Hotel Managers | e.g. `olivia_manager_seasidegrandhotel@shiftdesk` | `Manager@123` |
| Employees | e.g. `chloe_employee_seasidegrandhotel@shiftdesk` | `Employee@123` |

> **Change these passwords straight away.** Until you do, ShiftDesk shows a warning banner, and the owner's
> dashboard lists every account that still uses its initial password.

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

To give any other staff member a sign-in, open their profile and select **Give sign-in access**.

## Features

### Super Admin panel

| Module | What it does |
|---|---|
| **Dashboard** | Platform figures (properties, managers, employees, sign-ins, monthly subscriptions), live attendance, a health card per property, alerts and recent platform activity. |
| **Properties / Hotels** | Register, edit, activate and deactivate properties, and monitor each one. Deactivating a property signs out its users and blocks their sign-in. New properties get default departments and a 30-day trial. |
| **Managers** | Create manager accounts, assign their property, reset passwords and 2-step verification, turn access on or off, and see their activity. |
| **All Employees** | Every employee across all properties, filterable by property, department and status, with full profiles. |
| **Reports & Analytics** | Platform reports (property registrations, workforce statistics, platform activity) plus hours & payroll, with CSV export. |
| **Notifications & Announcements** | Send announcements to all properties or selected ones, and see live alerts. |
| **Audit Logs** | Admin activity, account changes, security events, properties, attendance, billing and system changes. |
| **Roles & Permissions** | Choose what managers and employees are allowed to do. |
| **Platform Settings** | Branding, regional defaults, security policies (require 2-step for managers or admins, session length), attendance rules and break allowances. |
| **Subscriptions & Billing** | Plans, each property's subscription, invoices and payment status. ShiftDesk keeps the records; it does not charge cards. |
| **System Health & Backups** | Application status, database integrity and size, disk space, recent errors, and backups (automatic daily copies, newest 14 kept, plus manual backup and download). |
| **My Profile** | Profile details, password, 2-step verification and recent sign-in activity. |

Hourly rates and pay figures are visible **only to the Super Admin**.

### Hotel Manager
- **Dashboard** with live alerts: breaks ending or overdue, no-shows, missed check-outs, approaching overtime,
  and waiting break requests and leave applications.
- **Time clock**: check staff in and out and record breaks. Every punch uses the server clock.
- **One check-in per shift**: once someone has checked in and out, their shift is complete and they cannot check in again until their next scheduled shift. Overnight shifts count as the day they started.
- **Breaks**: approve or decline employees' break requests. A request that isn't answered within 60 minutes expires.
- **Shifts**: the weekly roster by department; change anyone's shift times and working days.
- **Leave**: approve or reject leave applications, or record leave directly. Approved leave shows on the roster and
  stops absence alerts for those days.
- **Departments**: create, rename and remove departments and see who is working in each.
- **My Profile**: managers must add a contact number.
- **Staff profiles**: role and department at the property, sign-in access, contact details, schedule, leave, hours,
  on-time rate, chart and full attendance history.
- **Attendance logs** with corrections that need a reason (the original time is kept), and **reports**.

### Employee portal
- **My day**: today's status, request a break (and end it early), today's shift and hours this week. Employees cannot check themselves in or out; their manager records both.
- **My shifts**, **My leave** (apply and cancel) and **My attendance** history.

**Everyone:** light and dark themes, a notification bell, US time zones (each property shows its own local time),
keyboard accessible and fully responsive from 320px phones to wide desktops.

## 2-step verification (Google Authenticator)

With 2-step verification on, signing in needs the password **and** a 6-digit code from an authenticator app on the
person's phone. Someone who learns another person's password still cannot sign in as them.
It works with Google Authenticator, Microsoft Authenticator, Authy, 1Password and any other app that supports TOTP codes.

**To turn it on (My Profile → 2-step verification)**, for Super Admins and managers:
1. Install Google Authenticator from Google Play or the App Store.
2. Switch on **2-step verification for my account**.
3. In the app tap **+** → **Scan a QR code** and scan the code ShiftDesk shows. If scanning isn't possible, use **Enter a setup key** with the key shown instead.
4. Type the 6-digit code from the app and select **Turn on**.

**Policies (Platform Settings → Security policies):**
- **Require 2-step verification for managers**: any manager who hasn't set it up is taken through setup at their
  next sign-in and can't use ShiftDesk until it's done.
- **Require 2-step verification for admins**: the same for Super Admin accounts. You must have it on for your own
  account before you can require it.
- **Reset 2-step** (Managers, or an employee's profile) helps someone who lost or replaced their phone. Confirm you're
  really talking to that person first.

How it's protected:
- Codes are checked by the server (RFC 6238, 30-second steps, one step of clock drift allowed), and a used code can't be reused.
- 5 wrong codes end that sign-in attempt and lock sign-in for 15 minutes.
- The QR code is drawn in the browser, so the secret is never sent to a third-party service.
- Turning it off needs the password and a current code.
- Every event (turned on, turned off, reset, failed code) goes to the audit log.

## Deploying

- Serve it over **HTTPS** behind a reverse proxy (nginx, Caddy, IIS), and set `NODE_ENV=production` to add the `Secure` flag to the session cookie.
- Set `SHIFTDESK_DATA_DIR` to keep the database outside the app folder, e.g. `SHIFTDESK_DATA_DIR=/var/lib/shiftdesk`.
- **Back up regularly**:
  - ShiftDesk makes an automatic copy every day (newest 14 kept). **System Health & Backups** makes and downloads copies on demand.
  - `npm run reset-database` always saves a copy to `data/backups/` before it wipes anything.
- Run it under a process manager, such as systemd, pm2 or a Windows service, so it restarts automatically.

## Security
- **Passwords:**
  - Hashed with **scrypt** and a per-user salt.
  - A temporary password must be changed at first sign-in.
  - Accounts still on their initial password are flagged.
- **Sessions:** random tokens, stored hashed, in **HttpOnly, SameSite=Strict** cookies that expire after 8 hours (adjustable in Platform Settings).
- **Access control:**
  - Every API route checks the user's role, permissions and property: managers can't reach another property, and employees see only their own records.
  - Pay data is removed from every response a manager receives.
- **2-step verification:** optional, or required by the owner for every manager, using an authenticator app (see above).
- **Sign-in lockout:** 5 failed attempts (wrong passwords or wrong codes) lock that account and IP address for 15 minutes.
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
src/totp.js        authenticator-app codes for 2-step verification (RFC 6238)
public/index.html  app shell
public/css/app.css design tokens (light + dark), components, responsive layout
public/js/app.js   front-end views (vanilla JS, no build step)
public/js/qr.js    QR code generator for the authenticator setup (no third-party service)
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
