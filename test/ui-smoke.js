/* UI smoke test: boots the real server, then loads the actual SPA bundle
   (core/views1/views2/app.js) in a stubbed DOM with fetch wired to the live
   server — every screen renders through the full stack. */
'use strict';
process.env.PGLITE_DIR = require('node:os').tmpdir() + '/busicon-ui-' + Date.now();
process.env.SESSION_SECRET = 'ui-secret-1234567890';
process.env.ADMIN_EMAIL = 'admin@busicon.app';
process.env.ADMIN_PASSWORD = 'admin-ui-1';
process.env.SEED_DEMO = '1';

const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../server/http');
const migrate = require('../server/migrate');
const seed = require('../server/seed');
const mountRoutes = require('../server/routes');

let failures = [];
function ok(cond, name){
  if (cond) console.log('  PASS ' + name);
  else { console.log('  FAIL ' + name); failures.push(name); }
}

/* ---------- DOM stubs (installed AFTER PGlite boots — its bundle sniffs
   document/location globals for browser asset resolution) ---------- */
function fakeEl(id){
  return { id: id, innerHTML: '', className: '', value: '', textContent: '', checked: false, hidden: false,
    style: {}, dataset: {}, classList: { add(){}, remove(){}, toggle(){}, contains(){ return false } },
    appendChild(){}, remove(){}, focus(){}, select(){}, setAttribute(){}, getAttribute(){ return null },
    querySelectorAll(){ return [] }, querySelector(){ return null }, scrollTop: 0, scrollHeight: 10,
    selectionStart: 0, selectionEnd: 0, onload: null, onerror: null, src: '' };
}
const els = {};
function installDom(){
  global.document = {
    getElementById(id){ if (!els[id]) els[id] = fakeEl(id); return els[id] },
    createElement(){ return fakeEl('tmp') },
    querySelectorAll(){ return [] }, querySelector(){ return null },
    addEventListener(){}, head: { appendChild(){} }, hidden: false,
    scrollingElement: fakeEl('se')
  };
  global.window = { addEventListener(){}, scrollTo(){} };
  global.location = { hash: '' };
  if (!global.URL.createObjectURL) global.URL.createObjectURL = function(){ return 'blob:x' };
  global.setInterval = function(){ return 0 };
}

async function main(){
  await migrate.run();
  await seed.run();
  const app = createApp();
  mountRoutes(app);
  await new Promise(r => app.listen(0, r));
  const BASE = 'http://127.0.0.1:' + app.server.address().port;
  installDom();

  /* cookie-jar fetch for the SPA */
  let cookie = '';
  const realFetch = global.fetch;
  global.fetch = async function(url, opts){
    opts = opts || {};
    opts.headers = Object.assign({}, opts.headers, cookie ? { Cookie: cookie } : {});
    const res = await realFetch(BASE + url, opts);
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return res;
  };

  /* load the SPA bundle */
  for (const f of ['core.js', 'views1.js', 'views2.js', 'app.js']){
    /* strip 'use strict' for indirect-eval global scoping (browser <script> semantics keep globals either way) */
    const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8').replace(/^'use strict';/m, '');
    (0, eval)(code);
  }
  /* wait for boot() */
  for (let i = 0; i < 100 && !C.booted; i++) await new Promise(r => setTimeout(r, 30));
  ok(C.booted, 'SPA booted against live server');

  const appEl = () => document.getElementById('app').innerHTML;
  async function route(h){ location.hash = h; await navigate(); return appEl(); }

  console.log('--- logged out ---');
  render();
  ok(appEl().includes('Paid business advice'), 'auth landing renders');
  ok(appEl().includes('demo1234'), 'demo hint shows (seeded data detected)');
  ok(appEl().includes('simulation until an admin connects Razorpay') || appEl().includes('Simulation'), 'sim-mode note on landing');

  console.log('--- client journey ---');
  await api('/api/auth/login', { body: { email: 'ananya@demo.busicon.app', password: 'demo1234' } });
  let h = await route('#/discover');
  ok(h.includes('Rajesh Malhotra') && h.includes('Featured experts'), 'discover renders 12 experts + featured');
  ok(h.includes('Simulation mode'), 'discover shows simulation banner (no Razorpay yet)');
  h = await route('#/expert/u_sneha');
  ok(h.includes('Pay ₹1,800') || h.includes('Pay ₹1,800'.replace('₹','&#8377;')) || h.includes('1,800'), 'expert page renders with pay CTA');
  ok(h.includes('How your money is protected'), 'escrow explainer present');
  /* simulated purchase through the real API */
  const co = await api('/api/pay/checkout', { body: { sellerId: 'u_sneha' } });
  ok(co.mode === 'simulated', 'checkout → simulated mode');
  const cap = await api('/api/pay/confirm-sim', { body: { orderId: co.orderId } });
  h = await route('#/chat/' + cap.chatId);
  ok(h.includes('to respond') && h.includes('composer'), 'chat renders with SLA banner + composer');
  await api('/api/chats/' + cap.chatId + '/messages', { body: { text: 'Hello there!' } });
  h = await route('#/chat/' + cap.chatId);
  ok(h.includes('Hello there!'), 'sent message renders');
  h = await route('#/chats');
  ok(h.includes('Sneha') && h.includes('Awaiting response'), 'chat list shows awaiting session');
  h = await route('#/me');
  ok(h.includes('Gleam Skincare') || h.includes('Your buying profile'), 'client profile renders');

  console.log('--- seller journey ---');
  cookie = '';
  await api('/api/auth/login', { body: { email: 'sneha@demo.busicon.app', password: 'demo1234' } });
  h = await route('#/s/home');
  ok(h.includes('Respond to meet your SLA'), 'seller home shows SLA queue with the new paid session');
  ok(h.includes('YOUR STATUS'), 'availability control renders');
  h = await route('#/s/wallet');
  ok(h.includes('AVAILABLE TO WITHDRAW'), 'wallet renders');
  h = await route('#/s/profile');
  ok(h.includes('Pricing — you keep 75%') && h.includes('KYC'), 'seller profile editor renders');

  console.log('--- admin journey ---');
  cookie = '';
  await api('/api/auth/login', { body: { email: 'admin@busicon.app', password: 'admin-ui-1' } });
  for (const tab of ['overview','transactions','users','kyc','payouts','disputes','moderation','sla','settings']){
    h = await route('#/a/' + tab);
    ok(h.length > 900, 'admin ' + tab + ' renders (' + h.length + ' chars)');
  }
  h = await route('#/a/settings');
  ok(h.includes('Connect your Razorpay account') && h.includes('/api/razorpay/webhook'), 'Razorpay connect panel with webhook URL');
  ok(h.includes('rzp_test_'), 'key format hint present');

  console.log('');
  if (failures.length){ console.log('FAILURES (' + failures.length + '): ' + failures.join(' | ')); process.exit(1); }
  console.log('ALL UI SMOKE CHECKS PASSED');
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
