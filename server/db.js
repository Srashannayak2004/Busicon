/* Busicon DB adapter.
   - With DATABASE_URL: real PostgreSQL via `postgres` (porsager, zero-dep).
   - Without: embedded PGlite (real Postgres compiled to WASM) persisted to ./data/pg —
     zero-setup local dev with the exact same SQL.
   Exposes: q(text, params) -> rows[], one(text, params) -> row|null, migrate(). */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

let _q = null;
let mode = 'unset';

async function init(){
  if (_q) return;
  const url = process.env.DATABASE_URL;
  if (url){
    const postgres = require('postgres');
    /* TLS only for dotted public hostnames; private-network hosts (e.g. Render
       internal "dpg-xxxx-a") and localhost speak plain TCP. */
    let host = '';
    try { host = new URL(url).hostname; } catch (e){}
    const useTls = host.includes('.') && !/^(localhost|127\.0\.0\.1)$/.test(host);
    console.log('[db] connecting to postgres host "' + host + '" (tls: ' + useTls + ')…');
    const sql = postgres(url, {
      max: 10,
      ssl: useTls ? { rejectUnauthorized: false } : false,
      connect_timeout: 15,
      onnotice: () => {}
    });
    _q = async (text, params = []) => {
      const rows = await sql.unsafe(text, params);
      return Array.from(rows);
    };
    mode = 'postgres';
  } else {
    const { PGlite } = require('@electric-sql/pglite');
    const dir = process.env.PGLITE_DIR || path.join(process.cwd(), 'data', 'pg');
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    const lite = new PGlite(dir);
    await lite.waitReady;
    _q = async (text, params = []) => {
      const res = await lite.query(text, params);
      return res.rows || [];
    };
    mode = 'pglite';
  }
  console.log('[db] connected (' + mode + ')');
}

async function q(text, params){
  if (!_q) await init();
  return _q(text, params);
}
async function one(text, params){
  const rows = await q(text, params);
  return rows[0] || null;
}

async function migrate(){
  await init();
  const ddl = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
    .split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  /* split on ; at line ends — schema contains no functions/triggers */
  const stmts = ddl.split(/;\s*\n/).map(s => s.trim()).filter(Boolean);
  for (const s of stmts) await q(s);
}

module.exports = { init, q, one, migrate, dbMode: () => mode };
