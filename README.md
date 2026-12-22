# ShiftDesk — Workforce Control for Hotels & Motels

ShiftDesk tracks attendance across hotels and motels and turns it into payroll. It has four roles. Each role has its own panel, and each level
only sees the level directly below it:

| Role | Scope |
|---|---|
| **Super Admin** | Runs the platform: creates **owners**, sees each owner's hotels, subscription and invoices, bills owners, sends announcements to owners and reads what owners did. **Never sees staff records or attendance**: those belong to the owner. The one exception is a view-only payroll overview. |
| **Owner** | Owns one or more hotels. Sees each hotel and who manages it, follows each manager's hours and attendance, approves corrections to a manager's own times, sees a simple list of employees (names and roles only) and can share an employee with another of their hotels, sets the rules and permissions for their hotels and sends announcements to their managers. Runs the managers' payroll and can also handle the employees'. No billing. |
| **Hotel Manager** | Runs daily operations at their own hotel: attendance, shifts, breaks, leave, departments, staff and the employees' payroll. Reads the owner's announcements and hotel rules, and has their own attendance and audit log. |
| **Employee** | Sees and records only their own work: punches in and out, takes breaks, follows their hours and shifts, applies for leave, checks their pay and gets their salary slips, and keeps their contact details, photo and documents up to date. |

An employee needs a sign-in, which their manager creates on the staff page. Managers can still record everything for
people without one.

## Getting started

Requires **Node.js 22.13+** and a **PostgreSQL** database (Supabase in production). Settings go in a `.env` file:
copy `.env.example` to `.env` and fill it in (`.env` is never committed).

```bash
npm install
npm run db:migrate          # create the tables; on an empty database also adds the demo data (--no-seed to skip)
npm start                   # http://localhost:3000
npm run db:backup           # save a backup (Supabase Storage, or data/backups/ locally)
npm run db:restore -- <file or backup name> [--replace]   # put a backup back (--replace saves the current data first)
npm run db:import-sqlite    # one-off: copy the old data/shiftdesk.db into PostgreSQL
npm run demo:data           # add sample data for all users and list every account (backs up first, only adds)
```

**Going live on Vercel:** follow [docs/DEPLOY_VERCEL.md](docs/DEPLOY_VERCEL.md) step by step.

Use a different port with `PORT=4000 npm start` (PowerShell: `$env:PORT=4000; npm start`).

### Usernames

Everyone signs in with a **username**, not an email address. ShiftDesk builds it from the person's first name and,
for managers and employees, their property:

| Role | Username format | Example |
|---|---|---|
| Super Admin | `firstname_admin@shiftdesk` | `alex_admin@shiftdesk` |
| Owner | `firstname_owner@shiftdesk` | `richard_owner@shiftdesk` |
| Hotel Manager | `firstname_manager_hotelname@shiftdesk` | `olivia_manager_seasidegrandhotel@shiftdesk` |
| Employee | `firstname_employee_hotelname@shiftdesk` | `ethan_employee_seasidegrandhotel@shiftdesk` |

- If two people at the same property share a first name, the second one gets a number: `olivia2_manager_…`.
- Usernames update automatically when a person's name or their property's name changes; the new username is shown
  in the app straight away.
- Email addresses are now contact details only.

**Upgrading an existing database:** the first start after updating backs up the database
(`data/shiftdesk-before-upgrade-*.db`), then gives every existing account a username in this format. Passwords and
2-step verification settings are kept. The new usernames are printed in the terminal at startup and listed under **Managers**.

### First sign-in

A new install creates three owners and eight US properties, each with a manager, staff, departments, job titles
and 30 days of attendance history, so every screen has data from the first sign-in.

| Account | Username | Initial password |
|---|---|---|
| Super Admin | `alex_admin@shiftdesk` | `Admin@123` |
| Owners | `richard_owner@shiftdesk`, `priya_owner@shiftdesk`, `michael_owner@shiftdesk` | `Owner@123` |
| Hotel Managers | e.g. `olivia_manager_seasidegrandhotel@shiftdesk` | `Manager@123` |

Employees have no shared password. A manager creates each sign-in (**Staff → the person → Employee sign-in**), or
`npm run demo:data` creates one for everyone and lists every account with its role and password in
`data/all-logins.csv`. To give all employees one shared demo password, run `npm run demo:passwords <password>`; it skips anyone who already chose
their own. Keep that file private and delete it when you are done. Everyone chooses their own password at first sign-in.

> **These passwords are public.** Each account must choose its own at first sign-in, before anything else works. For a demo on your own
> computer, `SHIFTDESK_DEMO_PASSWORDS=1` lets accounts keep them (with a warning banner); it is ignored in production.
> The owner's dashboard lists every account that still uses its initial password.

| Property | City | Time zone | Owner | Manager |
|---|---|---|---|---|
| Seaside Grand Hotel | Miami, FL | Eastern | Richard Hayes (Horizon Hospitality Group) | Olivia Bennett |
| Liberty Square Hotel | New York, NY | Eastern | Richard Hayes (Horizon Hospitality Group) | James Wilson |
| Golden Gate Suites | San Francisco, CA | Pacific | Richard Hayes (Horizon Hospitality Group) | Hannah Lee |
| Pinewood Motor Inn | Austin, TX | Central | Priya Shah (Sunbelt Motels LLC) | Marcus Reed |
| Desert Bloom Motel | Phoenix, AZ | Arizona (no DST) | Priya Shah (Sunbelt Motels LLC) | Carlos Rivera |
| Palm Coast Motel | San Diego, CA | Pacific | Priya Shah (Sunbelt Motels LLC) | Sophia Martinez |
| Lakeshore Lodge | Chicago, IL | Central | Michael Grant (Mountain & Lake Lodging) | David Thompson |
| Rocky Ridge Inn | Denver, CO | Mountain | Michael Grant (Mountain & Lake Lodging) | Emily Carter |

**Upgrading an existing database** keeps all its data. If it has the demo hotels, the demo owners, subscriptions,
invoices, announcements and audit history are added automatically the first time the new version starts. Otherwise
create owners under **Owners** and tick their hotels, or run `npm run db:migrate` on an empty database to start again with the full demo.

## Features

### Super Admin panel

| Module | What it does |
|---|---|
| **Dashboard** | Owners (each as a card with their hotels, plan and status), money collected and outstanding, a 6-month chart of payments, alerts (initial passwords, overdue invoices, hotels without an owner) and recent owner activity. |
| **Owners** | Every owner. Create an owner with their company and contact details and tick the hotels they own. **Select an owner** to see their details, hotels, subscription, invoices and recent activity: add or edit a hotel, change the subscription, record a payment, reset the owner's password or 2-step verification, or disable the owner (which signs out everyone at their hotels). |
| **Reports & Analytics** | About owners only: hotels and managers per owner, plans, hotel registrations, money collected, subscriptions by status and owner sign-ins, with CSV, Excel and PDF export. |
| **Payroll** | View only: every hotel's pay runs for a month, totals, open questions about pay, failed payments and recent rate changes, with CSV, Excel and PDF export. |
| **Notifications & Announcements** | Send announcements to all owners or chosen owners, and see live platform alerts. |
| **Audit Logs** | What owners did: sign-ins, hotel changes, announcements and account changes. |
| **Roles & Permissions** | Read-only: what each role does, and the default permissions a new owner starts with. Each owner changes them for their own hotels. |
| **Platform Settings** | Branding, the platform time zone and security policies (require 2-step for owners, managers, employees or super admins; session length). |
| **Subscriptions & Billing** | One subscription per owner, priced **per hotel per month** (3 active hotels on the $99 plan = $297). Plans, owner subscriptions, monthly invoices and payments. ShiftDesk keeps the records; it does not charge cards. |
| **System Health & Backups** | Application status, database health and size, recent errors, and backups (automatic copies from the scheduled job: all from the last 2 days, then one a day for 30 days; plus manual backup and download). |
| **My Profile** | Profile details, password, 2-step verification and recent sign-in activity. |

The server enforces this split: the Super Admin's account is refused by every hotel endpoint (staff, attendance,
shifts, breaks, leave, departments, reports). Payroll can be viewed but not changed.

### Owner panel
- **Dashboard**: all of the owner's hotels today: attendance, late arrivals, hours worked today and this week, alerts about managers and manager activity.
- **My Hotels**: each hotel on its own. Open a hotel to see who manages it (working now, hours today and this week, on-time rate), today's figures, departments, a 7-day hours chart and a simple employee list.
- **Managers**: every manager with their hotel, whether they are working now, and hours today, this week and over 30 days. Select a manager for their punch-ins, punch-outs, hours chart and full history. Create manager accounts, edit them, reset passwords and 2-step verification.
  **Set shift** and **Notify shift** give a manager their working hours and tell them about it.
- **Hotel location**: under **My Hotels → Edit hotel**, the position and the permitted distance for punch-in and punch-out.
- **Payroll**: the managers' pay, and everything about pay at their hotels (see [Payroll](#payroll)).
- **All Employees**: names, job titles, departments, hotels and employment status. Contact details and attendance stay with the manager.
  **Share** lets someone also work at another of the owner's hotels: they can punch in there too, but only their own manager can edit them.
- **Manager attendance**: which manager worked at which hotel, when they punched in and out, breaks and hours, with CSV, Excel and PDF export.
  **Correction requests** from managers about their own times are approved or rejected here.
- **Reports & Analytics**: hotel comparison, hours, punctuality, workforce by department and role, and usage.
- **Notifications & Announcements**: an inbox of messages from the platform, and announcements sent to the managers of all or chosen hotels.
- **Audit Logs**: what the managers at their hotels did, with the hotel for each entry.
- **Settings**: attendance rules (late grace, overtime, alerts), break allowances, which breaks are paid (the same setting as in each hotel's pay rules), what managers may do (including whether they may edit the hotel's phone and address) and what employees may do (apply for leave, see their history), for all of the owner's hotels.
- Owners don't run daily operations (they can't punch people in or approve leave) and have no billing. An owner can never see another owner's hotels, managers or employees; the server checks this on every request.

### Hotel Manager
- **Dashboard** with live alerts: breaks ending or overdue, no-shows, missed punch-outs, approaching overtime,
  emergency/medical breaks to review and leave waiting for a decision.
- **Live attendance**: who is on duty, on break or off now (view only). Employees record their own punch-ins, breaks and punch-outs; the manager records only their own. Every punch uses the server clock.
- **Tasks**: give work to one or more employees with a due date and priority, and see when it is done. They are notified.
- **One punch-in per shift**: once someone has punched in and out, their shift is complete and they cannot punch in again until their next scheduled shift. Overnight shifts count as the day they started.
- **Only during the shift, only at the hotel**: punch-in opens 15 minutes before the allotted shift and closes when it ends. Punch-in and punch-out need the device's GPS position
  within the hotel's permitted radius (200 m by default). This applies to employees and to the manager's own attendance. Only the distance is stored.
- **Breaks**: who is on break now, the break log with allowances (whether each break counts as work time, from the pay rules), and emergency/medical breaks to mark as reviewed.
- **Shifts**: the weekly roster by department; change anyone's shift times, working days and department. **Split shifts** (two parts in one day, e.g. 7–11 AM and 4–8 PM) are supported.
  Employees are notified of every change, and **Notify team** sends everyone (or one person) their shift with an optional message. The manager's own shift is set by the owner.
- **Leave** (Annual, Sick, Casual, Emergency, Unpaid, Other): record leave as approved or waiting for a decision, then approve or reject. Approved leave shows on the roster and
  stops absence alerts for those days.
- **Departments**: create, rename and remove departments, manage each department's **job titles**, and see who is working in each.
- **My Profile**: managers must add a contact number.
- **Staff**: a table with photo, employee ID, department and job title, hotel, employment status (Active, Probation,
  Seasonal, Suspended, Inactive), shift and contact details, with CSV, Excel and PDF export.
- **Staff profiles**: photo, role and department, employment status, contact details, schedule, leave, hours,
  on-time rate, chart and full attendance history.
- **Employee sign-in** (on the staff page): create it, reset the password or 2-step verification, or turn access off.
- **Documents** (on the staff page): open what the employee uploaded, then approve it or reject it with a reason.
- **Attendance logs** with corrections that need a reason (the original time is kept). A manager can't correct their own entries: they **ask the owner**, who approves or rejects.
- **Reports**: today, this week, this month or the last 30 days, by employee (hours worked, counted hours, overtime, breaks, late and early, absences, leave), by department, by day, breaks and leave. Every report exports to CSV, Excel or PDF.
- **Payroll**: the employees' rates, pay runs, payments and pay rules (see [Payroll](#payroll)). **My pay** shows the manager's own pay, which the owner handles.
- **My attendance**: the manager's own punch-ins, punch-outs, hours and history.
- **My audit log**: everything the manager did.
- **Announcements** (read-only) from the owner, and **Hotel settings**: the hotel's details and the rules the owner set (read-only).

### Employee
- **Dashboard**: punch in, take a break, end it and punch out, with today's shift, the next shift, hours this week and the latest notifications. The rules: server time only, one punch-in per shift, only during the allotted shift and only at the hotel.
- **My attendance**: hours, on-time rate, absences, a chart and every shift over 7 to 90 days, with CSV, Excel and PDF export. Only a manager can correct a time.
- **My tasks**: work from the manager, with due dates. Tick a task when it is done, with an optional note.
- **My shifts**: the weekly schedule.
- **My leave**: apply, follow the decision, or cancel an application.
- **My salary & payslips**: hourly rates, an estimate for the current pay period, pay statements and salary slips (PDF), the bank account, payments and Form W-4 tax details.
- **My documents**: required documents (photo ID, Form I-9, Form W-4, signed employment agreement) plus certificates and others. PDF, JPEG or PNG, up to 3 MB each.
  Only the employee and their own manager can open them. The list is `DOCUMENT_TYPES` in `src/documents.js`.
- **Notifications**: leave decisions, document checks, shift changes, corrected times, missing documents and everything about pay.
- **My Profile**: photo, contact details, emergency contact, password and 2-step verification.

**Everyone:** a light or dark theme that follows the device (the theme button changes it for the open tab), a notification bell, US time zones (each property shows its own local time),
keyboard accessible and fully responsive from 320px phones to wide desktops.

## Payroll

> **Test mode.** Payments are simulated and taxes are estimates. Don't pay real people with it until a payroll provider is connected.

The hotel manager runs the employees' payroll; the owner runs the managers'. All amounts are in US dollars. Each pay period goes through five steps:

1. **Calculated.** After the pay period ends, the daily job calculates it from attendance: regular and overtime hours at the rates in force each day, paid and
   unpaid breaks, paid leave, allowances, bonuses and deductions. A manager can also calculate it by hand, and recalculate until it is authorized.
2. **Staff check.** Each person sees their hours, gross pay, taxes, deductions and net pay, and sends a **Payroll Review Request**, with a question and a file if something is
   wrong. Requests close the day before pay day, unless the payroll was ready too late for that. Anyone who hasn't answered after two days is reminded once.
3. **Your review.** The manager approves each statement or returns it for correction with a reason. **Approve all without questions** leaves out open questions,
   returned statements and people who worked without an hourly rate. If someone's figures change in a recalculation, they check them again.
4. **Authorize Payroll.** Needs the payer's password and every statement approved. Someone with an open question is held back on their own and doesn't delay the others: they move to a separate
   "held back" payroll for the same period, which is authorized and paid once the question is answered. Authorizing locks the payroll and submits the payments, scheduled for pay day.
5. **Paid.** When the payment arrives, the salary slip is ready, the person is notified, and the payment and bank references stay in the history. The slip keeps the hotel, manager and approver details from the day it was authorized. Failed payments can be sent again with **Pay the rest**.

**The owner's approval.** So that nobody can invent an employee and pay them alone, a hotel's owner (with their password):
- approves every new or changed bank account of an employee, whoever entered it, before pay goes to it (**People & rates → Manage pay**). Accounts saved before this rule existed stay usable;
- authorizes payments made outside payroll. A manager can prepare them, and can send a failed payroll payment again;
- authorizes a payroll in which someone would get more than the hotel's limit (**Pay rules**, $5,000 per person unless the owner changes it).

What waits for the owner shows in their notifications. A hotel without an owner cannot pay new accounts.

- **People & rates**: regular and overtime hourly rates with a start date and history, allowances, bonuses and deductions, tax details and the bank account.
- **Reports**: authorized payroll over up to 24 months by pay period, by person and, for owners, by hotel (one or all): hours, gross, taxes, deductions, net and what is paid, with CSV, Excel and PDF export.
- **Pay rules** per hotel: weekly, every two weeks, twice a month or monthly for each group; pay day; overtime limits; paid breaks and paid leave.
  Attendance reports use the same paid breaks. The first schedule follows the hotel's state, and a schedule less frequent than the state allows shows a warning. Check current state law: the built-in rules are a guide.
- **Taxes**: federal income tax (using Form W-4 choices), Social Security, Medicare, state income tax and New York City tax. Not included: other local taxes, state programs such as
  California SDI and New York PFL, and pre-tax benefits. State tax uses the single filer's brackets for everyone.
- **Never stored**: Social Security numbers, and full bank account numbers (only the last 4 digits, with the routing number).

**Payment provider** (`src/payouts.js`), chosen with environment variables:

| Variable | Meaning |
|---|---|
| `PAYOUT_PROVIDER` | `demo` (default): built in, no account needed, nothing leaves ShiftDesk. `stripe`: Stripe Connect with **test keys only**; taxes are then entered by hand and payments wait for pay day. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | For `stripe`. Live keys are refused. Webhook address: `/api/webhooks/stripe`. |
| `PAYROLL_WEBHOOK_SECRET` | Optional, for `demo`: turns on the signed webhook at `/api/webhooks/payroll`. Without it, payment status is checked by the app and the daily job. |

Demo bank accounts: use any valid US routing number. An account number ending in `9999` fails the bank check, `0000` makes the payment fail, and `1111` makes it bounce back.

## 2-step verification (Google Authenticator)

With 2-step verification on, signing in needs the password **and** a 6-digit code from an authenticator app on the
person's phone. Someone who learns another person's password still cannot sign in as them.
It works with Google Authenticator, Microsoft Authenticator, Authy, 1Password and any other app that supports TOTP codes.

**To turn it on (My Profile → 2-step verification)**, for every role:
1. Install Google Authenticator from Google Play or the App Store.
2. Switch on **2-step verification for my account**.
3. In the app tap **+** → **Scan a QR code** and scan the code ShiftDesk shows. If scanning isn't possible, use **Enter a setup key** with the key shown instead.
4. Type the 6-digit code from the app and select **Turn on**.

**Policies (Platform Settings → Security policies):**
- **Require 2-step verification for owners**, **for managers** and **for employees** (off at first): anyone in that role who hasn't set it up is taken through setup at their
  next sign-in and can't use ShiftDesk until it's done.
- **Require 2-step verification for admins**: the same for Super Admin accounts. You must have it on for your own
  account before you can require it.
- **Reset 2-step** (an owner's page for the Super Admin, Managers for an owner, or the staff page for a manager) helps someone who lost or replaced their phone. Confirm you're
  really talking to that person first.

How it's protected:
- Codes are checked by the server (RFC 6238, 30-second steps, one step of clock drift allowed), and a used code can't be reused.
- 5 wrong codes end that sign-in attempt and lock sign-in for 15 minutes.
- The QR code is drawn in the browser, so the secret is never sent to a third-party service.
- Turning it on gives **10 recovery codes** (format `XXXX-XXXX`). Each works once instead of a phone code. My Profile shows how many are left and makes a new set.
- Turning it off needs the password and a current code.
- The authenticator secrets are stored **encrypted** (AES-256-GCM).
- Every event (turned on, turned off, reset, failed code) goes to the audit log.

## Deploying

**Vercel + Supabase (recommended):** see [docs/DEPLOY_VERCEL.md](docs/DEPLOY_VERCEL.md). On Vercel the web page is served from `public/`,
the API runs as one function (`api/index.js`), sessions, sign-in locks and 2-step tickets live in the database, and a scheduled job
(`/api/cron/maintenance`, protected by `CRON_SECRET`) makes the automatic backups into a private Supabase Storage bucket and does the daily payroll work.

**When an update changes the database:** run `npm run db:backup`, then `npm run db:migrate`, **before** the new version goes live.

**Your own server:**
- Serve it over **HTTPS** behind a reverse proxy (nginx, Caddy, IIS), and set `NODE_ENV=production` to add the `Secure` flag to the session cookie.
- Behind a reverse proxy, also set `TRUST_PROXY=1` and have the proxy send `X-Forwarded-For` (nginx:
  `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`). Otherwise every visitor looks like the proxy's
  address: the sign-in lock would lock everyone out together and the audit log would show only the proxy's IP.
  Don't set it without a proxy, or visitors could fake their address.
- The server runs the clean-up and backup job itself every hour (set `SHIFTDESK_NO_MAINTENANCE=1` to turn that off).
- **Back up regularly**:
  - **System Health & Backups** makes and downloads copies on demand; `npm run db:backup` does the same from the command line.
  - `npm run db:restore -- <file> --replace` saves the current data first, then puts the backup in place.
  - **Keep the secret key safe** (`SHIFTDESK_SECRET_KEY_HEX`, or `data/secret.key` in development). It decrypts **the backups**, the 2-step secrets and the employee documents.
    Without it, no encrypted backup can be restored. It is not inside the backups: keep a copy in a password manager. Older, unencrypted `.json.gz` backups can still be restored.
  - Backups hold the list of employee documents, not the files. The files are in the private storage bucket (`documents/`), or `data/documents` locally.
- Run it under a process manager, such as systemd, pm2 or a Windows service, so it restarts automatically.

## Security
- **Passwords:**
  - Hashed with **scrypt** and a per-user salt.
  - A temporary password must be changed at first sign-in.
  - Accounts still on a published demo password must change it before anything else works.
- **Sessions:** random tokens, stored hashed, in **HttpOnly, SameSite=Strict** cookies that expire after 8 hours (adjustable in Platform Settings).
  **My Profile → Where you're signed in** lists each device and can sign out one or all others. HSTS is sent when served over HTTPS.
- **Access control:**
  - Every API route checks the user's role, permissions and property: managers can't reach another property, and owners can't reach another owner's hotels. Employees reach only their own record.
  - Pay is visible only to the person, their hotel's manager (employees only), the hotel's owner, and the Super Admin (view only).
- **2-step verification:** optional, or required by the owner for every manager, using an authenticator app (see above).
- **Sign-in lockout:** 5 failed attempts within 15 minutes (wrong passwords or wrong codes) lock sign-in for that username from that address for 15 minutes.
  40 failed attempts from one address, whatever the usernames, lock that address. Each try is counted before it is checked, so sending many at once doesn't help.
  Old failures stop counting after 15 minutes, and the server clears the record of them automatically.
- **Re-entering your password:** needed for money, bank accounts, backup downloads, recovery codes, turning 2-step off and changing the password. They share one lock: 15 minutes after 5 wrong tries.
- **Forced password change:** after an owner or admin sets someone's password, the server refuses every request except changing it (or signing out) until they choose their own.
- **Browser protections:**
  - A strict **Content-Security-Policy**, `X-Frame-Options: DENY`, `nosniff` and `no-referrer`.
  - Writes must be JSON from the same origin, as a CSRF defence.
  - Request size is limited.
- **Data handling:**
  - Every SQL query is parameterised.
  - Dates must be real calendar dates (31 February is refused).
  - Only files inside `public/` are served.
  - All output is HTML-escaped.
  - CSV exports guard against formula injection.
- **Employee documents:** checked by their content (not the file name), encrypted (AES-256-GCM) before they are stored, and opened only through the server by the employee or their manager.
- **Payroll:** authorizing, paying and changing a bank account need the password again. An authorized payroll is locked. Provider webhooks must be signed, and each event is handled once.
- **Two people for risky payments:** the owner approves employees' bank accounts, payments outside payroll and pay above the limit (see Payroll).
- **Backups:** encrypted (AES-256-GCM) with the secret key, and downloaded only with the password.
- **Database:**
  - The connection is encrypted and the server's certificate is checked: Supabase's certificate is built in (`src/supabase-ca.js`), `DATABASE_CA` replaces it, and other servers need a public certificate or `?sslmode=no-verify` in the address.
  - Row level security is on for every table, so Supabase's public Data API shows nothing.
- **Audit trail:** every change is recorded. The database refuses to change or remove entries; only restoring a backup replaces them.

## Project layout
```
server.js          HTTP server, router, auth, API endpoints, notification engine
src/db.js          PostgreSQL connection, transactions, settings, password hashing, initial data
src/supabase-ca.js Supabase's public certificate, to check the database connection
src/schema.sql     the database tables (applied by npm run db:migrate; safe to run again)
src/documents.js   employee documents: types, checks, encryption and storage
src/payroll.js     pay calculation: pay periods, state pay schedules, overtime, breaks, leave
src/payroll-tax.js tax estimates for the demo payroll provider
src/payouts.js     payment providers (demo, Stripe test mode) and their webhooks
src/payslip-pdf.js pay statement and salary slip PDF
src/backup.js      backups: export / import, Supabase Storage or a local folder
api/index.js       Vercel entry point (the whole API is one function)
scripts/           db:migrate, db:import-sqlite, db:backup, db:restore, demo:data, and the Vercel build check
src/time.js        time-zone maths, schedules, late detection, shift/hours calculation
src/totp.js        authenticator-app codes for 2-step verification (RFC 6238)
public/index.html  app shell
public/css/app.css design tokens (light + dark), components, responsive layout
public/js/app.js   front-end views (vanilla JS, no build step)
public/js/qr.js    QR code generator for the authenticator setup (no third-party service)
data/              development only: local backups and secret.key (never committed)
tests/             unit tests (time maths, 2-step codes), payroll and payment tests, and an end-to-end smoke test
docs/              system flow and documentation, VERCEL_MIGRATION_PLAN.md, DEPLOY_VERCEL.md
```

## Tests

The tests use Node's built-in test runner and an embedded PostgreSQL (PGlite), so no database server or Supabase account is needed.

```bash
npm test            # everything (a few minutes)
npm run test:unit   # time-zone, shift and 2-step code maths only
npm run test:smoke  # end-to-end: starts a private server with a fresh demo database
```

The smoke test signs in as every role and goes through every module over the API: sign-in and lockout, role separation,
owners and billing, backups, managers, staff, departments, shifts, punch-in, tasks, breaks, leave, corrections, shared
employees, reports, the audit log and 2-step verification. `tests/serverless.test.js` checks the serverless behaviour: two server instances sharing one database (sessions, lockout, 2-step
tickets), the scheduled job, backup and restore, and importing an old SQLite file. `tests/employee.test.js` covers the employee panel and the sample-data script. `tests/security.test.js` tries what an attacker would: password guessing, broken addresses, demo passwords, backups and direct database access. `tests/payroll.test.js` and `tests/payouts.test.js` cover a full month of payroll, taxes,
reviews, authorization, webhooks and failed payments. Tests never touch your own database. Run `npm test`
before every commit.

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
| Status: good | `#0AAC23` | `#0AAC23` | On duty, punch in |
| Status: warning | `#FBB315` | `#FBB315` | On break |
| Status: critical | `#DC3C3D` | `#DC3C3D` | Late, punch out |

Status colours always appear with a dot or icon **and** a text label, never colour alone.
