# Putting ShiftDesk live on Vercel + Supabase

Follow these steps in order. Steps 1–4 happen on your own computer. Steps 5–8 happen in the Vercel website.
Never paste a password, connection string or secret key into chat, an issue or a commit. Those values go only in
your local `.env` file (which git ignores) and in Vercel's Environment Variables.

**How it fits together**
- **Vercel** serves the web page (`public/`) and runs the API as one function (`api/index.js`).
- **Supabase PostgreSQL** holds all the data, including sessions, sign-in locks and 2-step sign-in tickets, so every
  Vercel instance sees the same state.
- **Supabase Storage** (a private bucket) holds the backups and the employees' documents, which are encrypted before they are stored.
- **The scheduled job** `/api/cron/maintenance` cleans up expired data and makes the automatic backups. Vercel calls it once a day.
  An optional GitHub Action can call it every hour.

---

## 1. Finish the Supabase set-up (about 5 minutes)

1. **Get the two connection strings.** Open your project, select **Connect** at the top, and copy:
   - **Transaction pooler** (port **6543**). This becomes `DATABASE_URL`.
   - **Session pooler** (port **5432**). This becomes `DATABASE_URL_DIRECT`.

   Replace `[YOUR-PASSWORD]` in both with your database password. If the password contains `@ : / ? # % &` or a
   space, write those characters URL-encoded (for example `@` becomes `%40`). It is simpler to reset the password to
   letters and digits only under **Project Settings > Database**.
2. **Get the secret key.** Go to **Project Settings > API Keys** and copy the **secret** key (`sb_secret_...`).
   On older projects, use the `service_role` key instead. It becomes `SUPABASE_SERVICE_ROLE_KEY`.
   You don't need the publishable/anon key. The browser never talks to Supabase directly.
3. **Create the backup bucket.** Go to **Storage > New bucket**:
   - Name: `backups`
   - **Public bucket: OFF** (private)
   - Select **Create**.
4. **Note your project's region** (it is shown under **Project Settings > General**). You need it in step 6.

## 2. Create your local `.env` file

In the `shiftdesk` folder, copy `.env.example` to `.env` and fill it in:

```powershell
Copy-Item .env.example .env
notepad .env
```

| Variable | Value |
|---|---|
| `DATABASE_URL` | The Transaction pooler string (port 6543). |
| `DATABASE_URL_DIRECT` | The Session pooler string (port 5432). |
| `SHIFTDESK_SECRET_KEY_HEX` | The 64 characters in `data\secret.key`. Run `Get-Content data\secret.key` to see them. |
| `SUPABASE_URL` | `https://egufrrcbdpamznukisef.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | The secret key from step 1.2. |
| `SUPABASE_BACKUP_BUCKET` | `backups` |
| `CRON_SECRET` | A new random value. Run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and paste the output. |

`SHIFTDESK_SECRET_KEY_HEX` **must** be the existing key from `data\secret.key`, not a new one. The 2-step secrets of
existing users are encrypted with it. Keep a copy of it in your password manager.

## 3. Create the tables and copy your existing data into Supabase

```powershell
npm install
npm run db:migrate -- --no-seed
npm run db:import-sqlite
```

- `db:migrate -- --no-seed` creates the empty tables. `--no-seed` stops it from adding the demo data.
- `db:import-sqlite` copies everything from `data\shiftdesk.db` (it works on a copy and never changes the file):
  1. It checks the SQLite file and checks that the secret key can read the 2-step secrets.
  2. It copies every table, keeping every id.
  3. It compares the row counts.

  Expect it to end with **"Import complete: … every count matches"**. If it stops with an error, nothing has been
  half-imported. Fix what it says and run it again.

If you'd rather start from a clean demo instead of your current data, run `npm run db:migrate` (without `--no-seed`)
on the empty database, and skip `db:import-sqlite`.

## 4. Check it locally against Supabase

```powershell
npm start
```

Open http://localhost:3000. Sign in with your usual accounts, then check:
- Today's attendance, reports and leave look the same as before.
- **System Health & Backups** shows "PostgreSQL" and the backup storage `Supabase Storage, bucket "backups"`.
- **Back up now** works, and the file appears in Supabase under **Storage > backups**.

Then stop the server with **Ctrl+C**.

Also run `npm test`. It uses its own embedded database, not Supabase, and should report **107 pass**.

## 5. Push the code and create the Vercel project

1. Commit and push the changes to GitHub. Check that `git status` does **not** list `.env` or anything in `data/`.
   Both are in `.gitignore`.
2. On vercel.com, select **Add New > Project** and import the `ShiftDesk-Employee-Punch-In-Out-System` repository.
3. On the configuration screen:
   - **Framework Preset:** Other.
   - **Root Directory:** leave it as it is (the repository root).
   - Leave the build, output and install settings alone. `vercel.json` sets them.

## 6. Add the environment variables (before the first deploy)

Still on that screen, open **Environment Variables**. Add these with the same values as your `.env`:
- `DATABASE_URL` (the **6543** one)
- `SHIFTDESK_SECRET_KEY_HEX`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_BACKUP_BUCKET`
- `CRON_SECRET`

You do **not** need `DATABASE_URL_DIRECT` on Vercel. It is only for the scripts you run locally.

**Match the region.** Find your Supabase region in this table and use its Vercel region:

| Supabase region | Vercel region |
|---|---|
| South Asia (Mumbai) `ap-south-1` | `bom1` |
| Southeast Asia (Singapore) `ap-southeast-1` | `sin1` |
| US East (N. Virginia) `us-east-1` | `iad1` |
| West EU (Ireland) `eu-west-1` | `dub1` |
| Central EU (Frankfurt) `eu-central-1` | `fra1` |

If the Vercel region isn't `iad1`, change `"regions": ["iad1"]` in `vercel.json`, then commit and push. A function far
from its database makes every page slow.

## 7. Deploy

Select **Deploy**. The build step checks the settings first. If a variable is missing or malformed, the build stops
with a message that names it. Add the variable, then select **Redeploy**.

## 8. Check the live site

Open the `https://….vercel.app` address and check each item:

- [ ] The sign-in page loads, and you can sign in as the super admin, an owner and a manager.
- [ ] At the hotel and during their shift, an employee can punch in, start and end a break, and punch out on their own dashboard. The manager sees it under **Live attendance**. A second punch-in for the same shift is refused.
- [ ] Reports, leave, corrections and the audit log open.
- [ ] Someone with 2-step verification can sign in with their authenticator code. This proves the secret key is right.
- [ ] Five wrong passwords lock that username for 15 minutes.
- [ ] **System Health & Backups**: status healthy, engine PostgreSQL, **Back up now** works, and **Download** works.
- [ ] Open `https://<your-site>/server.js` and `https://<your-site>/.env`. Both must show the app's page, **not** code.
- [ ] In Vercel, **Settings > Cron Jobs** lists `/api/cron/maintenance`. Select **Run** once, and a new automatic backup appears.

When everything passes, keep `data\shiftdesk.db` and `data\secret.key` somewhere safe for a few weeks as a fallback,
then stop running the old local server.

## 9. Optional: hourly backups

Vercel's free (Hobby) plan runs the scheduled job **once a day**. The repository includes a GitHub Action
(`.github/workflows/hourly-backup.yml`) that calls the same job every hour. To turn it on, go to
**GitHub > the repository > Settings > Secrets and variables > Actions** and add:
- `SHIFTDESK_URL`: your site address, for example `https://shiftdesk.vercel.app` (no slash at the end)
- `CRON_SECRET`: the same value as in Vercel

Until both are set, the action just skips. On the Vercel **Pro** plan you can change `"schedule"` in `vercel.json` to
`"0 * * * *"` instead. Vercel's Hobby plan is meant for non-commercial use, so a business running ShiftDesk for real
should use Pro.

---

## Day-to-day

- **Previewing a change:** push a branch other than `main`. Vercel builds it at its own address (**Deployments**) and the live site stays as it is. The preview uses
  the same database as the live site if the variables are enabled for **Preview**.
- **Deploying a change:** push to GitHub and Vercel deploys it automatically. If the change adds tables or columns, run
  `npm run db:migrate` locally first. It only adds what is missing and never deletes data.
- **Hotel locations:** punch-in only works near the hotel. The owner sets each position under **My Hotels > the hotel > Edit hotel** (stand at the hotel and
  select **Use my current location**, or paste it from a map). Until then, nobody at that hotel can punch in or out. The demo hotels already have one.
- **Sample data (optional):** `npm run demo:data` makes a backup, then adds a sign-in for every employee, plus sample attendance, leave,
  documents, shift messages and announcements. It only adds, but it writes to the database in your `.env`, and there is no undo command other than restoring that
  backup. Don't run it once real attendance is being recorded. Every account is listed in `data\all-logins.csv`: keep it private.
  `npm run demo:passwords <password>` then gives every employee who hasn't chosen their own password the same demo password.
- **Restoring a backup:** in Supabase, go to **Storage > backups**, then run
  `npm run db:restore -- <backup name> --replace` on your computer. It saves a copy of the current data first.
  Backups are encrypted: the `SHIFTDESK_SECRET_KEY_HEX` in your `.env` must be the one the site uses.
- **Supabase's own backups:** paid Supabase plans also keep daily database backups (see **Database > Backups**).
  ShiftDesk's backups are in addition to those.
- **Changing the database password:** update `DATABASE_URL` in Vercel and in `.env`, then redeploy.
- **Never change `SHIFTDESK_SECRET_KEY_HEX`.** If you do, everyone who uses 2-step verification needs a reset and the
  employees' documents can no longer be opened.

## If something goes wrong

| What you see | What to do |
|---|---|
| Build fails with "Missing environment variables" | Add the variables it names in Vercel, then select **Redeploy**. |
| "The database is not set up yet" | Run `npm run db:migrate` locally with the Supabase `.env`. |
| "The database cannot be reached right now" | Check `DATABASE_URL` (the port must be 6543, and the password must be URL-encoded). Also check that the Supabase project isn't paused. Free projects pause after a week with no activity. |
| 2-step codes are always "wrong" | `SHIFTDESK_SECRET_KEY_HEX` doesn't match `data\secret.key`. Fix the value and redeploy. |
| Health page shows a backup storage problem | Check that the `backups` bucket exists and is private. Also check that `SUPABASE_SERVICE_ROLE_KEY` is the **secret** key, not the publishable one. |
| Everything is slow | Make the Vercel region match the Supabase region (step 6). |
