// Vercel build step. There is nothing to compile: the web page in public/ is served as it is, and api/index.js runs the API.
// This only checks the settings, so a deployment with a missing variable fails here with a clear message instead of at sign-in.
const required = ['DATABASE_URL', 'SHIFTDESK_SECRET_KEY_HEX', 'CRON_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
const missing = required.filter((k) => !process.env[k]);
if (process.env.VERCEL && missing.length) {
  console.error(`Missing environment variables in Vercel: ${missing.join(', ')}\nAdd them under Project Settings > Environment Variables (see docs/DEPLOY_VERCEL.md), then redeploy.`);
  process.exit(1);
}
if (process.env.SHIFTDESK_SECRET_KEY_HEX && !/^[0-9a-fA-F]{64}$/.test(process.env.SHIFTDESK_SECRET_KEY_HEX.trim())) {
  console.error('SHIFTDESK_SECRET_KEY_HEX must be exactly 64 hex characters (the contents of data/secret.key).');
  process.exit(1);
}
if (process.env.DATABASE_URL && !/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL)) {
  console.error('DATABASE_URL must start with postgresql:// (copy the "Transaction pooler" string from Supabase > Connect).');
  process.exit(1);
}
console.log('Settings checked. Static files: public/. API: api/index.js.');
