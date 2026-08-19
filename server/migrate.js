/* Run schema + bootstrap the first admin account. Idempotent — safe on every boot. */
'use strict';
const { migrate, one, q } = require('./db');
const U = require('./util');

async function run(){
  await migrate();

  /* bootstrap admin */
  const email = (process.env.ADMIN_EMAIL || 'admin@busicon.app').toLowerCase();
  const existing = await one("SELECT id FROM users WHERE roles LIKE '%admin%' LIMIT 1");
  if (!existing){
    const password = process.env.ADMIN_PASSWORD || 'change-me-' + Math.random().toString(36).slice(2, 8);
    await q(
      'INSERT INTO users (id, name, email, phone, password_hash, roles, hue, status, tos_at, created_at) VALUES ($1,$2,$3,\'\',$4,\'admin\',230,\'active\',$5,$5)',
      [U.id('u'), 'Busicon Admin', email, U.hashPassword(password), U.now()]
    );
    console.log('[migrate] Admin account created → ' + email +
      (process.env.ADMIN_PASSWORD ? ' (password from ADMIN_PASSWORD env)' : ' / password: ' + password + '  ← SAVE THIS & CHANGE IT'));
  }
  console.log('[migrate] schema ready');
}

if (require.main === module) run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
module.exports = { run };
