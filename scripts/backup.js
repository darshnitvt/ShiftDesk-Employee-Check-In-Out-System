// npm run db:backup [-- path/to/save.json.gz.enc]
// Makes a backup now and stores it with the others (Supabase Storage, or data/backups on a computer).
// With a path, a copy is also written there.
import fs from 'node:fs';
const { closeDb } = await import('../src/db.js');
const { makeBackup, storageLabel } = await import('../src/backup.js');
try {
  const { name, size, buf } = await makeBackup('manual');
  console.log(`Backup ${name} (${Math.round(size / 1024)} KB) saved to ${storageLabel()}.`);
  const out = process.argv[2];
  if (out) { fs.writeFileSync(out, buf); console.log(`A copy was written to ${out}.`); }
} catch (e) {
  console.error(`Backup failed: ${e.message}`); process.exitCode = 1;
} finally { await closeDb(); }
