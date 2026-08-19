/* Busicon server entrypoint.
   Boot order: env → migrate (idempotent) → seed (first run only) → routes → scheduler → listen. */
'use strict';
const path = require('node:path');
const fs = require('node:fs');

/* tiny .env loader (no dependency) */
(function loadEnv(){
  const p = path.join(process.cwd(), '.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')){
    const m = /^\s*([\w.]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();

const { createApp } = require('./http');
const migrate = require('./migrate');
const seed = require('./seed');
const mountRoutes = require('./routes');
const { sweep } = require('./logic');
const { ensureIcons } = require('./icons');

const PORT = parseInt(process.env.PORT || '3000', 10);

async function main(){
  ensureIcons(path.join(__dirname, '..', 'public', 'icons'));
  await migrate.run();
  await seed.run();

  const app = createApp();
  mountRoutes(app);
  app.static(path.join(__dirname, '..', 'public'));

  /* background engine: SLA auto-refunds, escrow auto-release, inactivity auto-close */
  setInterval(() => sweep().catch(e => console.error('[sweep]', e.message)), 60e3);
  sweep().catch(() => {});

  app.listen(PORT, () => {
    console.log('');
    console.log('  ┌────────────────────────────────────────────────┐');
    console.log('  │  Busicon is running → http://localhost:' + String(PORT).padEnd(7) + ' │');
    console.log('  └────────────────────────────────────────────────┘');
    console.log('  DB: ' + (process.env.DATABASE_URL ? 'PostgreSQL (DATABASE_URL)' : 'embedded PGlite at ./data/pg (dev)'));
    console.log('  Razorpay: configure in Admin → Settings (or RAZORPAY_* env vars)');
    console.log('');
  });
}

main().catch(err => { console.error('Fatal boot error:', err); process.exit(1); });
