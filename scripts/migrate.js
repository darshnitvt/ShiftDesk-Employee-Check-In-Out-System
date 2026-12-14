// npm run db:migrate             creates or updates the tables; a new, empty database also gets the demo data
// npm run db:migrate -- --no-seed  tables only (use this before importing your existing data)
// Uses DATABASE_URL_DIRECT when set (a direct or session connection), otherwise DATABASE_URL.
if (process.env.DATABASE_URL_DIRECT) process.env.DATABASE_URL = process.env.DATABASE_URL_DIRECT;
const { setupDatabase, closeDb, db } = await import('../src/db.js');

const seed = !process.argv.includes('--no-seed');
try {
  const fresh = await setupDatabase({ seed });
  const users = (await db.prepare('SELECT COUNT(*) AS c FROM users').get()).c;
  console.log('Database tables are up to date.');
  if (fresh) {
    console.log('A new database: the starting data and demo accounts were created.');
    console.log('  Super admin:        alex_admin@shiftdesk / Admin@123');
    console.log('  Owners:             <firstname>_owner@shiftdesk / Owner@123  (richard_owner, priya_owner, michael_owner)');
    console.log('  Property managers:  <firstname>_manager_<property>@shiftdesk / Manager@123');
    console.log('Sign in and change these passwords straight away.');
  } else if (!users) {
    console.log('The database is empty. Next: npm run db:import-sqlite (to bring in your existing data).');
  }
} catch (e) {
  console.error(`Migration failed: ${e.message}`);
  process.exitCode = 1;
} finally { await closeDb(); }
