/* Busicon end-to-end test: boots the real server (embedded PGlite) and drives
   every core flow over HTTP — auth, onboarding, checkout (simulated), escrow,
   SLA auto-refund sweep, payouts, KYC, disputes, moderation, admin, and the
   Razorpay webhook signature path. Run: npm test */
'use strict';
process.env.PGLITE_DIR = require('node:os').tmpdir() + '/busicon-test-' + Date.now();
process.env.SESSION_SECRET = 'test-secret-1234567890';
process.env.ADMIN_EMAIL = 'admin@busicon.app';
process.env.ADMIN_PASSWORD = 'admin-test-1';
process.env.SEED_DEMO = '1';

const crypto = require('node:crypto');
const { createApp } = require('../server/http');
const migrate = require('../server/migrate');
const seed = require('../server/seed');
const mountRoutes = require('../server/routes');
const L = require('../server/logic');
const { q, one } = require('../server/db');

let BASE = '';
const jars = {};   // name -> cookie
let failures = [];
function ok(cond, name){
  if (cond) console.log('  PASS ' + name);
  else { console.log('  FAIL ' + name); failures.push(name); }
}
async function http(as, method, path, body, raw){
  const res = await fetch(BASE + path, {
    method,
    headers: Object.assign(
      body && !raw ? { 'Content-Type': 'application/json' } : raw ? raw.headers : {},
      jars[as] ? { Cookie: jars[as] } : {}
    ),
    body: raw ? raw.body : body ? JSON.stringify(body) : undefined
  });
  const setc = res.headers.get('set-cookie');
  if (setc && as){ jars[as] = setc.split(';')[0]; }
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch (e){}
  return { status: res.status, json, text, ct: res.headers.get('content-type') };
}
const get = (as, p) => http(as, 'GET', p);
const post = (as, p, b) => http(as, 'POST', p, b);
const put = (as, p, b) => http(as, 'PUT', p, b);

async function main(){
  await migrate.run();
  await seed.run();
  const app = createApp();
  mountRoutes(app);
  await new Promise(r => app.listen(0, r));
  BASE = 'http://127.0.0.1:' + app.server.address().port;
  console.log('server on ' + BASE + '\n');

  /* ---------- basics ---------- */
  console.log('--- basics ---');
  let r = await get(null, '/api/health');
  ok(r.status === 200 && r.json.ok, 'health');
  r = await get(null, '/api/me');
  ok(r.json.me === null && r.json.settings && r.json.settings.demoData === true && r.json.settings.razorpayConnected === false, 'anon /me: settings + demoData, razorpay off');
  r = await get(null, '/api/experts');
  ok(r.json.profiles.length === 12, 'discovery lists 12 seeded experts');

  /* ---------- auth ---------- */
  console.log('--- auth ---');
  r = await post('c1', '/api/auth/signup', { name: 'Test Client', email: 'client@test.in', password: 'password1', role: 'client', businessName: 'TestCo', industry: 'Retail', tos: true });
  ok(r.status === 200 && r.json.me && r.json.me.email === 'client@test.in', 'client signup + session cookie');
  r = await post(null, '/api/auth/signup', { name: 'X', email: 'client@test.in', password: 'password1', role: 'client', tos: true });
  ok(r.status === 409, 'duplicate email rejected');
  r = await post(null, '/api/auth/signup', { name: 'X', email: 'weak@test.in', password: 'short', role: 'client', tos: true });
  ok(r.status === 400, 'weak password rejected');
  r = await post('sneha', '/api/auth/login', { email: 'sneha@demo.busicon.app', password: 'demo1234' });
  ok(r.status === 200 && r.json.role === 'seller', 'seeded seller login (role seller)');
  r = await post('admin', '/api/auth/login', { email: 'admin@busicon.app', password: 'admin-test-1' });
  ok(r.status === 200 && r.json.role === 'admin', 'admin login');
  r = await post(null, '/api/auth/login', { email: 'sneha@demo.busicon.app', password: 'wrong' });
  ok(r.status === 401, 'wrong password rejected');

  /* ---------- seller onboarding ---------- */
  console.log('--- seller onboarding ---');
  r = await post('s2', '/api/auth/signup', { name: 'New Expert', email: 'expert@test.in', password: 'password1', role: 'both', businessName: 'ExpertCo', industry: 'SaaS & Tech', tos: true });
  ok(r.status === 200, 'seller signup');
  r = await post('s2', '/api/seller/onboard', { headline: 'I know things about SaaS', years: 7, bio: 'Bio', price: 1500, free: true, sla: 4, maxc: 3, approval: false, langs: 'English' });
  ok(r.status === 200 && r.json.profiles[0].experience_tier === 'established', 'onboard creates profile (established tier)');
  r = await get(null, '/api/experts');
  ok(r.json.profiles.length === 13, 'new expert appears in discovery');

  /* ---------- simulated checkout (Razorpay not connected) ---------- */
  console.log('--- payment: simulation mode ---');
  r = await post('c1', '/api/pay/checkout', { sellerId: 'u_sneha' });
  ok(r.json.mode === 'simulated' && String(r.json.orderId).startsWith('sim_') && r.json.amount === 1800, 'checkout returns simulated order');
  const ord1 = r.json.orderId;
  r = await post('c1', '/api/pay/confirm-sim', { orderId: ord1 });
  ok(r.status === 200 && r.json.chatId, 'sim payment captured → chat created');
  const chat1 = r.json.chatId;
  let ch = await one('SELECT * FROM chats WHERE id = $1', [chat1]);
  let tx = await one('SELECT * FROM transactions WHERE chat_id = $1', [chat1]);
  ok(ch.status === 'awaiting_response' && tx.status === 'held', 'chat awaiting + escrow held');
  ok(tx.gross === 1800 && tx.fee === 450 && tx.net === 1350, '25/75 split: 1800 → 450 fee / 1350 net');
  r = await post('c1', '/api/pay/confirm-sim', { orderId: ord1 });
  ok(r.json.chatId === chat1, 'capture is idempotent per order');
  r = await post('c1', '/api/pay/checkout', { sellerId: 'u_sneha' });
  ok(r.status === 400 && /ongoing/.test(r.json.error), 'double-booking same expert blocked');

  /* ---------- chat + first-reply escrow timer ---------- */
  console.log('--- chat & escrow ---');
  r = await post('c1', '/api/chats/' + chat1 + '/messages', { text: 'Hi! My CAC doubled, help.' });
  ok(r.status === 200, 'client message');
  r = await post('sneha', '/api/chats/' + chat1 + '/messages', { text: 'On it — share your funnel numbers.' });
  ok(r.status === 200, 'seller reply');
  ch = await one('SELECT * FROM chats WHERE id = $1', [chat1]);
  ok(ch.status === 'active' && ch.first_reply_at && ch.escrow_release_at, 'first reply → active + escrow release timer');
  r = await get('c1', '/api/chats/' + chat1);
  ok(r.json.messages.length === 2, 'transcript readable by client');
  r = await get('sneha', '/api/chats/' + chat1 + '/poll?since=0');
  ok(r.json.messages.length === 2, 'poll returns messages');
  const wBefore = (await L.wallet('u_sneha')).available;
  r = await post('c1', '/api/chats/' + chat1 + '/complete', {});
  tx = await one('SELECT * FROM transactions WHERE chat_id = $1', [chat1]);
  ok(r.status === 200 && tx.status === 'released', 'complete → escrow released');
  ok((await L.wallet('u_sneha')).available === wBefore + 1350, 'seller wallet credited 1350');
  r = await post('c1', '/api/chats/' + chat1 + '/review', { rating: 5, comment: 'Sharp, fast, worth it.' });
  ok(r.status === 200, 'review submitted');
  const sp = await one('SELECT * FROM business_profiles WHERE user_id = $1', ['u_sneha']);
  ok(sp.rating_count === 1 && sp.rating_avg === 5, 'rating aggregates update');
  r = await get('c1', '/api/me');
  ok(r.json.coupons.some(c => c.code === 'REPEAT10' && !c.used), 'repeat-client coupon granted');

  /* ---------- coupon on next purchase ---------- */
  r = await post('c1', '/api/pay/checkout', { sellerId: 'u_kavita', coupon: 'REPEAT10' });
  ok(r.json.amount === 1800 && r.json.discount === 200, 'REPEAT10 → 10% off 2000');
  const ord2 = r.json.orderId;
  await post('c1', '/api/pay/confirm-sim', { orderId: ord2 });
  r = await get('c1', '/api/me');
  ok(!r.json.coupons.some(c => c.code === 'REPEAT10' && !c.used), 'coupon consumed');

  /* ---------- manual approval + decline refund ---------- */
  console.log('--- manual approval ---');
  r = await post('c1', '/api/pay/checkout', { sellerId: 'u_arjun' });
  const ord3 = r.json.orderId;
  r = await post('c1', '/api/pay/confirm-sim', { orderId: ord3 });
  const chat3 = r.json.chatId;
  ch = await one('SELECT * FROM chats WHERE id = $1', [chat3]);
  ok(ch.status === 'pending_approval', 'approval seller → pending_approval');
  await post('arjun', '/api/auth/login', { email: 'arjun@demo.busicon.app', password: 'demo1234' });
  r = await post('arjun', '/api/chats/' + chat3 + '/decline', { reason: 'Outside my lane' });
  tx = await one('SELECT * FROM transactions WHERE chat_id = $1', [chat3]);
  ok(r.status === 200 && tx.status === 'refunded', 'decline → simulated refund');

  /* ---------- SLA sweep auto-refund ---------- */
  console.log('--- SLA sweep ---');
  r = await post('c1', '/api/pay/checkout', { sellerId: 'u_priya' });
  await post('c1', '/api/pay/confirm-sim', { orderId: r.json.orderId });
  const chat4 = (await one("SELECT id FROM chats WHERE seller_id = 'u_priya' AND client_id = (SELECT id FROM users WHERE email = 'client@test.in')")).id;
  await q('UPDATE chats SET sla_deadline_at = $2 WHERE id = $1', [chat4, Date.now() - 60e3]);
  await L.sweep();
  ch = await one('SELECT * FROM chats WHERE id = $1', [chat4]);
  tx = await one('SELECT * FROM transactions WHERE chat_id = $1', [chat4]);
  const pp = await one("SELECT sla_miss_count FROM business_profiles WHERE user_id = 'u_priya'");
  ok(ch.status === 'refunded' && tx.status === 'refunded' && pp.sla_miss_count === 1, 'SLA miss → auto-refund + miss count');

  /* ---------- escrow auto-release sweep ---------- */
  r = await post('c1', '/api/pay/checkout', { sellerId: 'u_rohan' });
  await post('c1', '/api/pay/confirm-sim', { orderId: r.json.orderId });
  const chat5 = (await one("SELECT id FROM chats WHERE seller_id = 'u_rohan' ORDER BY created_at DESC LIMIT 1")).id;
  await post('rohan', '/api/auth/login', { email: 'rohan@demo.busicon.app', password: 'demo1234' });
  await post('rohan', '/api/chats/' + chat5 + '/messages', { text: 'Here is the plan.' });
  await q('UPDATE chats SET escrow_release_at = $2 WHERE id = $1', [chat5, Date.now() - 1000]);
  await L.sweep();
  tx = await one('SELECT * FROM transactions WHERE chat_id = $1', [chat5]);
  ok(tx.status === 'released', 'escrow auto-release after window');

  /* ---------- anti-disintermediation ---------- */
  console.log('--- moderation ---');
  r = await post('rohan', '/api/chats/' + chat5 + '/messages', { text: 'call me at 9811122233 instead' });
  ok(r.json.flagged === true, 'contact detail flagged');
  r = await get('admin', '/api/admin/flags');
  ok(r.json.flags.some(f => f.status === 'open' && f.chat_id === chat5), 'flag lands in admin moderation');

  /* ---------- payouts + KYC gating ---------- */
  console.log('--- payouts & KYC ---');
  r = await post('s2', '/api/seller/payouts', { amount: 500, method: 'UPI test' });
  ok(r.status === 400 && /KYC/.test(r.json.error), 'payout blocked without KYC');
  r = await post('s2', '/api/seller/kyc', { pan: 'ABCDE1234F', gstin: '', upi: 'x@upi' });
  ok(r.status === 200, 'KYC submitted');
  r = await post('admin', '/api/admin/kyc/' + (await one("SELECT id FROM users WHERE email = 'expert@test.in'")).id, { approve: true });
  ok(r.status === 200, 'admin approves KYC');
  r = await post('sneha', '/api/seller/payouts', { amount: 1000, method: 'UPI · sneha@okhdfcbank' });
  ok(r.status === 200, 'verified seller requests payout');
  r = await get('admin', '/api/admin/payouts');
  const po = r.json.payouts.find(p => p.status === 'requested');
  ok(!!po, 'payout in admin queue');
  r = await post('admin', '/api/admin/payouts/' + po.id, { approve: true });
  const poRow = await one('SELECT * FROM payouts WHERE id = $1', [po.id]);
  ok(r.status === 200 && poRow.status === 'paid' && poRow.bank_ref, 'payout approved with reference');

  /* ---------- disputes ---------- */
  console.log('--- disputes ---');
  r = await post('c1', '/api/pay/checkout', { sellerId: 'u_meera' });
  await post('c1', '/api/pay/confirm-sim', { orderId: r.json.orderId });
  const chat6 = (await one("SELECT id FROM chats WHERE seller_id = 'u_meera' ORDER BY created_at DESC LIMIT 1")).id;
  r = await post('c1', '/api/chats/' + chat6 + '/dispute', { reason: 'No useful response' });
  ok(r.status === 200, 'dispute raised');
  r = await get('admin', '/api/admin/disputes');
  const dsp = r.json.disputes.find(d => d.status === 'open' && d.chat_id === chat6);
  ok(!!dsp, 'dispute in admin queue');
  r = await post('admin', '/api/admin/disputes/' + dsp.id, { outcome: 'refund' });
  tx = await one('SELECT * FROM transactions WHERE chat_id = $1', [chat6]);
  ok(r.status === 200 && tx.status === 'refunded', 'dispute resolved → refund');

  /* ---------- admin surface ---------- */
  console.log('--- admin ---');
  for (const ep of ['overview','transactions','users','kyc','payouts','disputes','flags','sla','settings']){
    r = await get('admin', '/api/admin/' + ep);
    ok(r.status === 200, 'admin ' + ep + ' 200');
  }
  r = await get('c1', '/api/admin/overview');
  ok(r.status === 403, 'non-admin blocked from admin API');
  r = await get('admin', '/api/admin/transactions?format=csv');
  ok(r.status === 200 && /TxnID,Invoice/.test(r.text) && /text\/csv/.test(r.ct), 'CSV export');
  r = await put('admin', '/api/admin/settings', { slaAction: 'extend', escrowReleaseHours: 72, autoCloseDays: 5, weeklyAutoPayout: true });
  ok(r.status === 200, 'settings saved');
  r = await get('admin', '/api/admin/settings');
  ok(r.json.platform.escrowReleaseHours === 72 && r.json.platform.slaAction === 'extend' && r.json.razorpay.connected === false, 'settings persisted; razorpay disconnected');
  ok(/\/api\/razorpay\/webhook$/.test(r.json.webhookUrl), 'webhook url advertised');
  r = await post('admin', '/api/admin/razorpay', { keyId: 'rzp_test_fakefakefake', keySecret: 'nope' });
  ok(r.status === 400 && r.json.error, 'bad Razorpay keys rejected by validation');

  /* ---------- webhook signature path (env-config Razorpay) ---------- */
  console.log('--- razorpay webhook ---');
  process.env.RAZORPAY_KEY_ID = 'rzp_test_ABC123';
  process.env.RAZORPAY_KEY_SECRET = 'shhh-key-secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
  const clientId = (await one("SELECT id FROM users WHERE email = 'client@test.in'")).id;
  await q("INSERT INTO pending_orders (order_id, client_id, seller_id, gross, list_price, discount, status, created_at) VALUES ('order_WHX1', $1, 'u_farooq', 1000, 1000, 0, 'created', $2)", [clientId, Date.now()]);
  const evtBody = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_WH123', order_id: 'order_WHX1' } } } });
  const sig = crypto.createHmac('sha256', 'whsec-test').update(evtBody).digest('hex');
  r = await http(null, 'POST', '/api/razorpay/webhook', null, { body: evtBody, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': sig, 'X-Razorpay-Event-Id': 'evt_1' } });
  ok(r.status === 200 && r.json.ok, 'webhook accepted with valid signature');
  tx = await one("SELECT * FROM transactions WHERE rzp_order_id = 'order_WHX1'");
  ok(tx && tx.mode === 'razorpay' && tx.gateway_ref === 'pay_WH123' && tx.status === 'held', 'webhook capture → razorpay-mode escrow tx');
  r = await http(null, 'POST', '/api/razorpay/webhook', null, { body: evtBody, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': sig, 'X-Razorpay-Event-Id': 'evt_1' } });
  ok(r.json.duplicate === true, 'webhook dedupe');
  r = await http(null, 'POST', '/api/razorpay/webhook', null, { body: evtBody, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': 'bad' } });
  ok(r.status === 400, 'webhook bad signature rejected');
  /* checkout signature verify */
  const goodSig = crypto.createHmac('sha256', 'shhh-key-secret').update('order_A|pay_B').digest('hex');
  const rz = require('../server/razorpay');
  ok(await rz.verifyCheckoutSignature('order_A', 'pay_B', goodSig) === true, 'checkout signature verify (valid)');
  ok(await rz.verifyCheckoutSignature('order_A', 'pay_B', 'tampered') === false, 'checkout signature verify (tampered)');
  delete process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_SECRET; delete process.env.RAZORPAY_WEBHOOK_SECRET;

  /* ---------- suspension ---------- */
  console.log('--- suspension ---');
  const meeraId = 'u_meera';
  await post('admin', '/api/admin/users/' + meeraId + '/toggle', { field: 'suspend' });
  r = await get(null, '/api/experts');
  ok(!r.json.profiles.some(p => p.user_id === meeraId), 'suspended seller hidden from discovery');
  r = await post(null, '/api/auth/login', { email: 'meera@demo.busicon.app', password: 'demo1234' });
  ok(r.status === 403, 'suspended user cannot log in');

  /* ---------- chatbot ---------- */
  console.log('--- chatbot ---');
  r = await post(null, '/api/chatbot/query', { message: 'how does escrow work?' });
  ok(r.status === 200 && r.json.text && r.json.text.includes('Escrow Protection'), 'chatbot FAQ query');
  r = await post(null, '/api/chatbot/query', { message: 'find SaaS experts' });
  ok(r.status === 200 && Array.isArray(r.json.cards) && r.json.cards.length > 0, 'chatbot expert search query');
  r = await post(null, '/api/chatbot/query', { message: '' });
  ok(r.status === 200 && r.json.text && Array.isArray(r.json.suggestions), 'chatbot empty default query');

  console.log('');
  if (failures.length){ console.log('FAILURES (' + failures.length + '): ' + failures.join(' | ')); process.exit(1); }
  console.log('ALL ' + 'E2E CHECKS PASSED');
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
