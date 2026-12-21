// npm run db:restore -- <backup>             loads a backup into an EMPTY database
// npm run db:restore -- <backup> --replace   replaces everything in the database with the backup
// <backup> is a backup file (.json.gz.enc, or an older .json.gz) on this computer, or the name of a stored backup (as listed under System health).
// Backups are encrypted: SHIFTDESK_SECRET_KEY_HEX must be the key of the site that made them.
// With --replace a backup of the current data is made first, and the swap happens in one transaction.
import fs from 'node:fs';
if (process.env.DATABASE_URL_DIRECT) process.env.DATABASE_URL = process.env.DATABASE_URL_DIRECT;
const { applySchema, closeDb, clearSettingsCache } = await import('../src/db.js');
const { decompress, importData, readBackup, makeBackup, NAME_RE } = await import('../src/backup.js');

const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const replace = process.argv.includes('--replace');
try {
  if (!arg) throw new Error('Name the backup: npm run db:restore -- <backup file or backup name> [--replace]');
  const buf = fs.existsSync(arg) ? fs.readFileSync(arg) : NAME_RE.test(arg) ? await readBackup(arg) : null;
  if (!buf) throw new Error(`${arg} is neither a file nor a stored backup name`);
  const data = decompress(buf);
  console.log(`Backup from ${data.created_at}.`);
  await applySchema();
  if (replace) { const { name } = await makeBackup('before-restore'); console.log(`Current data saved first as ${name}.`); }
  const counts = await importData(data, { replace });
  clearSettingsCache();
  console.log(`Restored ${Object.values(counts).reduce((a, b) => a + b, 0)} rows.`);
} catch (e) {
  console.error(`Restore failed: ${e.message}`); process.exitCode = 1;
} finally { await closeDb(); }
