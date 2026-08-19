/* Busicon API routes. All responses are entity envelopes the SPA merges into its cache. */
'use strict';
const { q, one } = require('./db');
const U = require('./util');
const L = require('./logic');
const S = require('./settings');
const rzp = require('./razorpay');
const chatbot = require('./chatbot');

const INDUSTRIES = ['D2C & E-commerce','SaaS & Tech','Export / Import','Food & Beverage','Manufacturing','Retail','Digital Marketing','Finance & Fundraising','Logistics & Supply Chain','EdTech','Fashion & Apparel','Agritech','Other'];

/* ---------- auth middleware ---------- */
let lastSweep = 0;
async function lazySweep(){
  if (Date.now() - lastSweep > 60e3){ lastSweep = Date.now(); L.sweep().catch(e => console.error('[sweep]', e.message)); }
}
function makeAuth(required, needRole){
  return async (req, res) => {
    lazySweep();
    const tok = U.verifySession(req.cookies.bsid);
    if (tok){
      const u = await one('SELECT * FROM users WHERE id = $1', [tok.uid]);
      if (u && u.status === 'active'){
        req.user = u;
        req.roles = String(u.roles || '').split(',');
        req.role = req.roles.includes(tok.role) ? tok.role : req.roles[0];
      }
    }
    if (required && !req.user) return res.json({ error: 'Not signed in' }, 401);
    if (needRole && (!req.user || !req.roles.includes(needRole))) return res.json({ error: 'Forbidden' }, 403);
  };
}
const auth = makeAuth(true);
const authAdmin = [makeAuth(true), makeAuth(true, 'admin')];
const maybeAuth = makeAuth(false);

let demoDataCache = null;
async function settingsPub(){
  const s = await S.getSettings();
  const cfg = await S.getRazorpayConfig();
  if (demoDataCache === null){
    const d = await one("SELECT id FROM users WHERE email LIKE '%@demo.busicon.app' LIMIT 1");
    demoDataCache = !!d;
  }
  return {
    feePct: s.feePct,
    razorpayConnected: !!cfg,
    razorpayMode: cfg ? (cfg.keyId.startsWith('rzp_live') ? 'live' : 'test') : null,
    escrowReleaseHours: s.escrowReleaseHours, autoCloseDays: s.autoCloseDays, slaAction: s.slaAction,
    demoData: demoDataCache
  };
}
async function meEnvelope(req){
  const uid = req.user.id;
  const me = L.pubUser(req.user, uid);
  const sellerProfile = L.pubProfile(await one('SELECT * FROM business_profiles WHERE user_id = $1', [uid]));
  const clientProfile = await one('SELECT * FROM client_profiles WHERE user_id = $1', [uid]);
  const coupons = await q('SELECT * FROM coupons WHERE user_id = $1', [uid]);
  const nc = await one('SELECT COUNT(*) AS c FROM notifications WHERE user_id = $1 AND read = FALSE', [uid]);
  const kyc = await one('SELECT * FROM kyc_records WHERE user_id = $1', [uid]);
  return {
    me, role: req.role,
    profiles: sellerProfile ? [sellerProfile] : [],
    clientProfiles: clientProfile ? [clientProfile] : [],
    coupons, kyc: kyc ? [kyc] : [],
    notifCount: Number(nc.c),
    settings: await settingsPub()
  };
}

function csvEscape(v){ const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

module.exports = function mount(app){

  /* ================= AUTH ================= */
  app.post('/api/auth/signup', async (req, res) => {
    const { name, email, password, role, businessName, industry } = req.body;
    if (!name || !String(name).trim()) return res.json({ error: 'Please enter your name' }, 400);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ''))) return res.json({ error: 'Enter a valid email address' }, 400);
    if (!password || String(password).length < 8) return res.json({ error: 'Password must be at least 8 characters' }, 400);
    if (!req.body.tos) return res.json({ error: 'Please accept the Terms of Service' }, 400);
    const exists = await one('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [String(email).trim()]);
    if (exists) return res.json({ error: 'An account with this email already exists — log in instead' }, 409);
    const roles = role === 'seller' ? 'seller' : role === 'both' ? 'seller,client' : 'client';
    const uid = U.id('u');
    const t = U.now();
    await q(
      'INSERT INTO users (id, name, email, phone, password_hash, roles, hue, status, tos_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,\'active\',$8,$8)',
      [uid, String(name).trim().slice(0, 80), String(email).trim().toLowerCase(), String(req.body.phone || '').slice(0, 15),
       U.hashPassword(password), roles, Math.floor(Math.random() * 360), t]
    );
    await q('INSERT INTO client_profiles (user_id, business_name, industry, interests) VALUES ($1,$2,$3,\'\')',
      [uid, String(businessName || '').slice(0, 120), INDUSTRIES.includes(industry) ? industry : '']);
    await L.notify(uid, 'check', 'Welcome to Busicon, ' + String(name).split(' ')[0] + '!',
      roles.includes('seller') ? 'Finish your expert profile to appear in Discovery. You keep 75% of every paid session.'
        : 'Browse verified experts, pay safely with escrow, and get real answers fast.', null);
    const startRole = roles.includes('seller') ? 'seller' : 'client';
    res.setCookie('bsid', U.signSession({ uid, role: startRole }), { maxAge: 30 * 864e2 });
    req.user = await one('SELECT * FROM users WHERE id = $1', [uid]);
    req.roles = roles.split(','); req.role = startRole;
    res.json(await meEnvelope(req));
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    const u = await one('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [String(email || '').trim()]);
    if (!u || !U.verifyPassword(password, u.password_hash)) return res.json({ error: 'Wrong email or password' }, 401);
    if (u.status !== 'active') return res.json({ error: 'This account is suspended. Contact support.' }, 403);
    const roles = String(u.roles).split(',');
    const role = roles.includes('admin') ? 'admin' : roles.includes('seller') ? 'seller' : 'client';
    res.setCookie('bsid', U.signSession({ uid: u.id, role }), { maxAge: 30 * 864e2 });
    req.user = u; req.roles = roles; req.role = role;
    res.json(await meEnvelope(req));
  });

  app.post('/api/auth/logout', async (req, res) => { res.clearCookie('bsid'); res.json({ ok: true }); });

  app.get('/api/me', maybeAuth, async (req, res) => {
    if (!req.user) return res.json({ me: null, settings: await settingsPub() });
    res.json(await meEnvelope(req));
  });

  app.post('/api/me/role', auth, async (req, res) => {
    const role = req.body.role;
    if (!req.roles.includes(role)) return res.json({ error: 'You do not have that role' }, 400);
    res.setCookie('bsid', U.signSession({ uid: req.user.id, role }), { maxAge: 30 * 864e2 });
    req.role = role;
    res.json(await meEnvelope(req));
  });

  app.put('/api/me/client-profile', auth, async (req, res) => {
    const { businessName, industry, interests } = req.body;
    /* saving a client profile also grants the client role (used by "enable client mode") */
    if (!req.roles.includes('client')){
      req.roles.push('client');
      await q('UPDATE users SET roles = $2 WHERE id = $1', [req.user.id, req.roles.join(',')]);
      req.user.roles = req.roles.join(',');
    }
    await q(
      `INSERT INTO client_profiles (user_id, business_name, industry, interests) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id) DO UPDATE SET business_name = $2, industry = $3, interests = $4`,
      [req.user.id, String(businessName || '').slice(0, 120), String(industry || '').slice(0, 60), String(interests || '').slice(0, 500)]
    );
    res.json(await meEnvelope(req));
  });

  /* ================= SELLER PROFILE ================= */
  app.post('/api/seller/onboard', auth, async (req, res) => {
    const b = req.body;
    if (!b.headline || !String(b.headline).trim()) return res.json({ error: 'Add a headline — it is your storefront' }, 400);
    if (!req.roles.includes('seller')){
      req.roles.push('seller');
      await q('UPDATE users SET roles = $2 WHERE id = $1', [req.user.id, req.roles.join(',')]);
    }
    const years = Math.max(0, Math.min(60, parseInt(b.years, 10) || 0));
    /* No upper limit on price — sellers charge whatever they want (spec §3). Floor at 0 for sanity. */
    const price = Math.max(0, parseInt(b.price, 10) || 0);
    const t = U.now();
    await q(
      `INSERT INTO business_profiles (user_id, headline, bio, industry, years, experience_tier, price, is_free_available,
        availability, requires_manual_approval, sla_hours, max_concurrent, kyc_status, languages, company, joined_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'available',$9,$10,$11,'none',$12,$13,$14)
       ON CONFLICT (user_id) DO NOTHING`,
      [req.user.id, String(b.headline).slice(0, 160), String(b.bio || '').slice(0, 2000),
       INDUSTRIES.includes(b.industry) ? b.industry : 'Other', years, years >= 5 ? 'established' : 'new',
       price, !!b.free, !!b.approval, [2, 4, 24, 72].includes(+b.sla) ? +b.sla : 24,
       Math.max(1, Math.min(20, parseInt(b.maxc, 10) || 4)),
       String(b.langs || 'English').slice(0, 200), String(b.company || '').slice(0, 120), t]
    );
    if (b.pan) await L.submitKyc(req.user.id, b.pan, b.gstin, b.upi);
    await L.notify(req.user.id, 'sparkle', 'Your expert profile is live!',
      'You appear in Discovery right away. You earn 75% of every paid session — payouts unlock after KYC.', '#/s/home');
    res.setCookie('bsid', U.signSession({ uid: req.user.id, role: 'seller' }), { maxAge: 30 * 864e2 });
    req.role = 'seller';
    res.json(await meEnvelope(req));
  });

  app.put('/api/seller/profile', makeAuth(true, 'seller'), async (req, res) => {
    const p = await one('SELECT * FROM business_profiles WHERE user_id = $1', [req.user.id]);
    if (!p) return res.json({ error: 'No expert profile yet' }, 400);
    const b = req.body;
    let years = parseInt(b.years, 10); if (isNaN(years)) years = p.years;
    years = Math.max(0, Math.min(60, years));
    /* No upper limit on price — sellers charge whatever they want (spec §3). */
    const price = Math.max(0, parseInt(b.price, 10));
    await q(
      `UPDATE business_profiles SET headline=$2, bio=$3, industry=$4, years=$5, experience_tier=$6, price=$7,
        is_free_available=$8, requires_manual_approval=$9, sla_hours=$10, max_concurrent=$11, languages=$12, company=$13
       WHERE user_id = $1`,
      [req.user.id, String(b.headline || p.headline).slice(0, 160), String(b.bio ?? p.bio).slice(0, 2000),
       INDUSTRIES.includes(b.industry) ? b.industry : p.industry, years, years >= 5 ? 'established' : 'new',
       isNaN(price) ? p.price : price, !!b.free, !!b.approval,
       [2, 4, 24, 72].includes(+b.sla) ? +b.sla : p.sla_hours,
       Math.max(1, Math.min(20, parseInt(b.maxc, 10) || p.max_concurrent)),
       String(b.langs || p.languages).slice(0, 200), String(b.company ?? p.company).slice(0, 120)]
    );
    res.json(await meEnvelope(req));
  });

  app.put('/api/seller/availability', makeAuth(true, 'seller'), async (req, res) => {
    const v = ['available', 'away', 'dnd'].includes(req.body.status) ? req.body.status : 'available';
    await q('UPDATE business_profiles SET availability = $2 WHERE user_id = $1', [req.user.id, v]);
    res.json(await meEnvelope(req));
  });

  app.post('/api/seller/kyc', makeAuth(true, 'seller'), async (req, res) => {
    const r = await L.submitKyc(req.user.id, req.body.pan, req.body.gstin, req.body.upi);
    if (!r.ok) return res.json({ error: r.error }, 400);
    res.json(await meEnvelope(req));
  });

  app.get('/api/seller/home', makeAuth(true, 'seller'), async (req, res) => {
    const uid = req.user.id;
    const chats = await q(
      "SELECT * FROM chats WHERE seller_id = $1 AND status IN ('pending_approval','awaiting_response','active') ORDER BY COALESCE(sla_deadline_at, last_msg_at) ASC", [uid]);
    const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
    const month = await one(
      "SELECT COALESCE(SUM(net),0) AS s FROM transactions WHERE seller_id = $1 AND status != 'refunded' AND created_at >= $2",
      [uid, monthStart.getTime()]);
    const firstMsgs = {};
    for (const c of chats){
      const m = await one('SELECT text FROM messages WHERE chat_id = $1 ORDER BY sent_at ASC LIMIT 1', [c.id]);
      if (m) firstMsgs[c.id] = m.text.slice(0, 120);
    }
    const pack = await L.packUsers(chats.map(c => c.client_id).concat(uid), uid);
    res.json({ chats, firstMsgs, monthNet: Number(month.s), wallet: await L.wallet(uid), capacity: await L.activeCountFor(uid), ...pack });
  });

  app.get('/api/seller/wallet', makeAuth(true, 'seller'), async (req, res) => {
    const uid = req.user.id;
    const transactions = await q('SELECT * FROM transactions WHERE seller_id = $1 ORDER BY created_at DESC LIMIT 50', [uid]);
    const payouts = await q('SELECT * FROM payouts WHERE seller_id = $1 ORDER BY requested_at DESC LIMIT 25', [uid]);
    const kyc = await one('SELECT * FROM kyc_records WHERE user_id = $1', [uid]);
    const pack = await L.packUsers(transactions.map(t => t.client_id).concat(uid), uid);
    res.json({ wallet: await L.wallet(uid), transactions, payouts, kyc: kyc ? [kyc] : [], ...pack });
  });

  app.post('/api/seller/payouts', makeAuth(true, 'seller'), async (req, res) => {
    const r = await L.requestPayout(req.user.id, req.body.amount, req.body.method || 'Bank transfer');
    if (!r.ok) return res.json({ error: r.error }, 400);
    res.json({ ok: true });
  });

  /* ================= DISCOVERY ================= */
  app.get('/api/experts', maybeAuth, async (req, res) => {
    const profiles = await q(
      `SELECT p.* FROM business_profiles p JOIN users u ON u.id = p.user_id WHERE u.status = 'active'`);
    const pack = await L.packUsers(profiles.map(p => p.user_id), req.user ? req.user.id : null);
    res.json({ profiles: profiles.map(L.pubProfile), users: pack.users, industries: INDUSTRIES });
  });

  app.get('/api/experts/:id', maybeAuth, async (req, res) => {
    const p = await one('SELECT * FROM business_profiles WHERE user_id = $1', [req.params.id]);
    const u = p && await one('SELECT id, name, roles, hue, status, created_at FROM users WHERE id = $1', [req.params.id]);
    if (!p || !u || u.status !== 'active') return res.json({ error: 'This expert is unavailable' }, 404);
    const reviews = await q(
      'SELECT * FROM reviews WHERE reviewee_id = $1 AND hidden = FALSE ORDER BY created_at DESC LIMIT 12', [req.params.id]);
    const pack = await L.packUsers([req.params.id].concat(reviews.map(r => r.reviewer_id)), req.user ? req.user.id : null);
    let viewer = null;
    if (req.user){
      const el = await L.checkEligibility(req.user.id, req.params.id);
      viewer = { canBuy: el.ok, reason: el.ok ? null : el.error, existingChatId: el.chatId || null, isSelf: req.user.id === req.params.id };
    }
    res.json({ profiles: [L.pubProfile(p)], reviews, viewer, capacity: await L.activeCountFor(req.params.id), ...pack });
  });

  /* ================= PAYMENTS ================= */
  app.post('/api/pay/checkout', auth, async (req, res) => {
    const r = await L.createCheckout(req.user.id, req.body.sellerId, req.body.coupon);
    if (!r.ok) return res.json({ error: r.error, chatId: r.chatId }, 400);
    res.json(r);
  });

  /* Simulation mode only — completes a sim_ order without a gateway. */
  app.post('/api/pay/confirm-sim', auth, async (req, res) => {
    const orderId = String(req.body.orderId || '');
    if (!orderId.startsWith('sim_')) return res.json({ error: 'Not a simulated order' }, 400);
    const po = await one('SELECT * FROM pending_orders WHERE order_id = $1 AND client_id = $2', [orderId, req.user.id]);
    if (!po) return res.json({ error: 'Unknown order' }, 404);
    const r = await L.captureOrder(orderId, { mode: 'simulated', gatewayRef: 'sim_pay_' + Date.now().toString(36) });
    if (!r.ok) return res.json({ error: r.error }, 400);
    res.json({ ok: true, chatId: r.chatId });
  });

  /* Razorpay checkout handler callback — verify signature, then capture. */
  app.post('/api/pay/verify', auth, async (req, res) => {
    const { orderId, paymentId, signature } = req.body;
    const good = await rzp.verifyCheckoutSignature(orderId, paymentId, signature);
    if (!good) return res.json({ error: 'Payment signature verification failed' }, 400);
    const r = await L.captureOrder(orderId, { mode: 'razorpay', gatewayRef: paymentId });
    if (!r.ok) return res.json({ error: r.error }, 400);
    res.json({ ok: true, chatId: r.chatId });
  });

  app.post('/api/pay/free', auth, async (req, res) => {
    const r = await L.createFreeSession(req.user.id, req.body.sellerId);
    if (!r.ok) return res.json({ error: r.error, chatId: r.chatId }, 400);
    res.json(r);
  });

  /* Razorpay webhook — server-to-server source of truth. */
  app.post('/api/razorpay/webhook', async (req, res) => {
    const sig = req.headers['x-razorpay-signature'];
    const ok = await rzp.verifyWebhookSignature(req.rawBody, sig);
    if (!ok) return res.json({ error: 'Invalid webhook signature' }, 400);
    let evt;
    try { evt = JSON.parse(req.rawBody.toString('utf8')); } catch (e){ return res.json({ error: 'Bad payload' }, 400); }
    /* dedupe */
    const evtId = req.headers['x-razorpay-event-id'] || (evt.event + ':' + (evt.created_at || Date.now()));
    const seen = await one('SELECT id FROM webhook_events WHERE id = $1', [evtId]);
    if (seen) return res.json({ ok: true, duplicate: true });
    await q('INSERT INTO webhook_events (id, event, received_at) VALUES ($1,$2,$3)', [evtId, evt.event || '?', U.now()]);

    if (evt.event === 'payment.captured'){
      const pay = evt.payload && evt.payload.payment && evt.payload.payment.entity;
      if (pay && pay.order_id){
        await L.captureOrder(pay.order_id, { mode: 'razorpay', gatewayRef: pay.id });
      }
    }
    res.json({ ok: true });
  });

  /* ================= CHATS ================= */
  app.get('/api/chats', auth, async (req, res) => {
    const uid = req.user.id;
    const chats = await q(
      'SELECT * FROM chats WHERE client_id = $1 OR seller_id = $1 ORDER BY COALESCE(last_msg_at, created_at) DESC LIMIT 60', [uid]);
    const lastMsgs = {}, unread = {};
    for (const c of chats){
      const m = await one('SELECT sender_id, text, sent_at FROM messages WHERE chat_id = $1 ORDER BY sent_at DESC LIMIT 1', [c.id]);
      if (m) lastMsgs[c.id] = m;
      const un = await one('SELECT COUNT(*) AS c FROM messages WHERE chat_id = $1 AND sender_id != $2 AND read_at IS NULL', [c.id, uid]);
      unread[c.id] = Number(un.c);
    }
    const pack = await L.packUsers(chats.flatMap(c => [c.client_id, c.seller_id]), uid);
    res.json({ chats, lastMsgs, unread, ...pack });
  });

  app.get('/api/chats/:id', auth, async (req, res) => {
    const ch = await L.getChat(req.params.id);
    if (!ch) return res.json({ error: 'Chat not found' }, 404);
    const isAdmin = req.roles.includes('admin');
    if (!isAdmin && ch.client_id !== req.user.id && ch.seller_id !== req.user.id) return res.json({ error: 'Not your chat' }, 403);
    if (!isAdmin) await q('UPDATE messages SET read_at = $3 WHERE chat_id = $1 AND sender_id != $2 AND read_at IS NULL',
      [ch.id, req.user.id, U.now()]);
    const messages = await q('SELECT * FROM messages WHERE chat_id = $1 ORDER BY sent_at ASC LIMIT 500', [ch.id]);
    const tx = ch.tx_id ? await L.getTx(ch.tx_id) : null;
    const myReview = await one('SELECT id FROM reviews WHERE chat_id = $1 AND reviewer_id = $2', [ch.id, req.user.id]);
    const pack = await L.packUsers([ch.client_id, ch.seller_id], req.user.id);
    res.json({ chats: [ch], messages, transactions: tx ? [tx] : [], myReviewed: !!myReview, ...pack });
  });

  app.get('/api/chats/:id/poll', auth, async (req, res) => {
    const ch = await L.getChat(req.params.id);
    if (!ch) return res.json({ error: 'Chat not found' }, 404);
    const isAdmin = req.roles.includes('admin');
    if (!isAdmin && ch.client_id !== req.user.id && ch.seller_id !== req.user.id) return res.json({ error: 'Not your chat' }, 403);
    const since = Number(req.query.since || 0);
    const messages = await q('SELECT * FROM messages WHERE chat_id = $1 AND sent_at > $2 ORDER BY sent_at ASC', [ch.id, since]);
    if (!isAdmin && messages.length)
      await q('UPDATE messages SET read_at = $3 WHERE chat_id = $1 AND sender_id != $2 AND read_at IS NULL', [ch.id, req.user.id, U.now()]);
    const tx = ch.tx_id ? await L.getTx(ch.tx_id) : null;
    res.json({ chats: [ch], messages, transactions: tx ? [tx] : [] });
  });

  app.post('/api/chats/:id/messages', auth, async (req, res) => {
    const r = await L.sendMessage(req.params.id, req.user.id, req.body.text);
    if (!r.ok) return res.json({ error: r.error }, 400);
    const ch = await L.getChat(req.params.id);
    res.json({ ok: true, messages: [r.message], chats: [ch], flagged: r.flagged });
  });

  app.post('/api/chats/:id/accept', auth, async (req, res) => {
    const r = await L.acceptRequest(req.params.id, req.user.id);
    res.json(r.ok ? { ok: true, chats: [await L.getChat(req.params.id)] } : { error: r.error }, r.ok ? 200 : 400);
  });
  app.post('/api/chats/:id/decline', auth, async (req, res) => {
    const r = await L.declineRequest(req.params.id, req.user.id, req.body.reason);
    res.json(r.ok ? { ok: true, chats: [await L.getChat(req.params.id)] } : { error: r.error }, r.ok ? 200 : 400);
  });
  app.post('/api/chats/:id/complete', auth, async (req, res) => {
    const r = await L.markComplete(req.params.id, req.user.id, false);
    res.json(r.ok ? { ok: true, chats: [await L.getChat(req.params.id)] } : { error: r.error }, r.ok ? 200 : 400);
  });
  app.post('/api/chats/:id/review', auth, async (req, res) => {
    const r = await L.submitReview(req.params.id, req.user.id, req.body.rating, req.body.comment);
    res.json(r.ok ? { ok: true } : { error: r.error }, r.ok ? 200 : 400);
  });
  app.post('/api/chats/:id/dispute', auth, async (req, res) => {
    if (!req.body.reason || !String(req.body.reason).trim()) return res.json({ error: 'Please describe the issue' }, 400);
    const r = await L.raiseDispute(req.params.id, req.user.id, req.body.reason);
    res.json(r.ok ? { ok: true } : { error: r.error }, r.ok ? 200 : 400);
  });
  app.post('/api/chats/:id/report', auth, async (req, res) => {
    const ch = await L.getChat(req.params.id);
    if (!ch || (ch.client_id !== req.user.id && ch.seller_id !== req.user.id)) return res.json({ error: 'Not your chat' }, 403);
    const last = await one('SELECT id FROM messages WHERE chat_id = $1 AND sender_id != $2 ORDER BY sent_at DESC LIMIT 1', [ch.id, req.user.id]);
    await q('INSERT INTO flags (id, type, ref_id, chat_id, reason, status, created_at) VALUES ($1,\'message\',$2,$3,$4,\'open\',$5)',
      [U.id('fl'), last ? last.id : null, ch.id, 'User report: ' + String(req.body.reason || 'no details').slice(0, 300), U.now()]);
    res.json({ ok: true });
  });

  /* ================= NOTIFICATIONS & INVOICES ================= */
  app.get('/api/notifications', auth, async (req, res) => {
    const notifications = await q('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40', [req.user.id]);
    res.json({ notifications });
  });
  app.post('/api/notifications/read-all', auth, async (req, res) => {
    await q('UPDATE notifications SET read = TRUE WHERE user_id = $1', [req.user.id]);
    res.json({ ok: true });
  });
  app.post('/api/notifications/:id/read', auth, async (req, res) => {
    await q('UPDATE notifications SET read = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  });

  app.get('/api/invoices/:txId', auth, async (req, res) => {
    const tx = await L.getTx(req.params.txId);
    if (!tx) return res.json({ error: 'Not found' }, 404);
    if (!req.roles.includes('admin') && tx.client_id !== req.user.id && tx.seller_id !== req.user.id)
      return res.json({ error: 'Forbidden' }, 403);
    const kyc = await one('SELECT gstin FROM kyc_records WHERE user_id = $1', [tx.seller_id]);
    const pack = await L.packUsers([tx.client_id, tx.seller_id], req.user.id);
    res.json({ transactions: [tx], sellerGstin: kyc ? kyc.gstin : '', ...pack });
  });

  /* ================= ADMIN ================= */
  app.get('/api/admin/overview', ...authAdmin, async (req, res) => {
    const t = U.now();
    const DAYMS = 864e5;
    async function sums(where, params){
      const r = await one(`SELECT COALESCE(SUM(gross),0) AS g, COALESCE(SUM(fee),0) AS f FROM transactions WHERE status != 'refunded' AND ${where}`, params);
      return { g: Number(r.g), f: Number(r.f) };
    }
    const today = await sums('created_at > $1', [t - DAYMS]);
    const week = await sums('created_at > $1', [t - 7 * DAYMS]);
    const month = await sums('created_at > $1', [t - 30 * DAYMS]);
    const all = await sums('1=1', []);
    const escrow = await one("SELECT COALESCE(SUM(gross),0) AS s FROM transactions WHERE status = 'held'");
    const refunded = await one("SELECT COALESCE(SUM(gross),0) AS s FROM transactions WHERE status = 'refunded'");
    const users = await one("SELECT COUNT(*) AS c FROM users WHERE status = 'active'");
    const sellers = await one('SELECT COUNT(*) AS c FROM business_profiles');
    const daily = await q(
      `SELECT FLOOR(($1 - created_at) / ${DAYMS}) AS age, SUM(gross) AS g, SUM(fee) AS f
       FROM transactions WHERE status != 'refunded' AND created_at > $2 GROUP BY 1`, [t, t - 30 * DAYMS]);
    const series = Array.from({ length: 30 }, () => ({ g: 0, f: 0 }));
    daily.forEach(d => { const i = 29 - Math.min(29, Math.max(0, Math.floor(Number(d.age)))); series[i] = { g: Number(d.g), f: Number(d.f) }; });
    const top = await q(
      `SELECT seller_id, SUM(net) AS v FROM transactions WHERE status != 'refunded' GROUP BY seller_id ORDER BY v DESC LIMIT 5`);
    const cats = await q(
      `SELECT p.industry AS k, SUM(tx.gross) AS v FROM transactions tx JOIN business_profiles p ON p.user_id = tx.seller_id
       WHERE tx.status != 'refunded' GROUP BY p.industry ORDER BY v DESC`);
    const pack = await L.packUsers(top.map(x => x.seller_id), req.user.id);
    res.json({
      stats: { today, week, month, all, escrow: Number(escrow.s), refunded: Number(refunded.s), users: Number(users.c), sellers: Number(sellers.c) },
      series, top: top.map(x => ({ id: x.seller_id, v: Number(x.v) })), cats: cats.map(c => ({ k: c.k, v: Number(c.v) })), ...pack
    });
  });

  app.get('/api/admin/transactions', ...authAdmin, async (req, res) => {
    let where = '1=1', params = [];
    if (['held', 'released', 'refunded'].includes(req.query.status)){ params.push(req.query.status); where += ' AND status = $' + params.length; }
    const rows = await q(`SELECT * FROM transactions WHERE ${where} ORDER BY created_at DESC LIMIT 500`, params);
    const pack = await L.packUsers(rows.flatMap(r => [r.client_id, r.seller_id]), req.user.id);
    if (req.query.format === 'csv'){
      const nameOf = id => { const u = pack.users.find(x => x.id === id); return u ? u.name : id; };
      const head = 'TxnID,Invoice,DateISO,Client,Expert,Gross,Fee25,Net75,Mode,GatewayRef,Status';
      const lines = rows.map(r => [r.id, r.invoice_no, new Date(Number(r.created_at)).toISOString(), nameOf(r.client_id), nameOf(r.seller_id), r.gross, r.fee, r.net, r.mode, r.gateway_ref, r.status].map(csvEscape).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="busicon-ledger.csv"');
      return res.send([head].concat(lines).join('\n'));
    }
    res.json({ transactions: rows, ...pack });
  });

  app.get('/api/admin/users', ...authAdmin, async (req, res) => {
    const users = await q(`SELECT ${'id, name, email, phone, roles, hue, status, created_at'} FROM users ORDER BY created_at DESC LIMIT 500`);
    const profiles = await q('SELECT * FROM business_profiles');
    res.json({
      users: users.map(u => ({ ...u, roles: String(u.roles).split(','), created_at: Number(u.created_at) })),
      profiles: profiles.map(L.pubProfile)
    });
  });

  app.post('/api/admin/users/:id/toggle', ...authAdmin, async (req, res) => {
    const field = req.body.field;
    const uid = req.params.id;
    if (field === 'suspend'){
      const u = await one('SELECT status FROM users WHERE id = $1', [uid]);
      if (!u) return res.json({ error: 'No user' }, 404);
      await q('UPDATE users SET status = $2 WHERE id = $1', [uid, u.status === 'active' ? 'suspended' : 'active']);
    } else if (['verify', 'feature', 'downrank'].includes(field)){
      const col = field === 'verify' ? 'verified' : field === 'feature' ? 'featured' : 'downranked';
      await q(`UPDATE business_profiles SET ${col} = NOT ${col} WHERE user_id = $1`, [uid]);
    } else return res.json({ error: 'Unknown field' }, 400);
    res.json({ ok: true });
  });

  app.get('/api/admin/kyc', ...authAdmin, async (req, res) => {
    const kyc = await q('SELECT * FROM kyc_records ORDER BY submitted_at DESC LIMIT 200');
    const pack = await L.packUsers(kyc.map(k => k.user_id), req.user.id);
    res.json({ kyc, ...pack });
  });
  app.post('/api/admin/kyc/:userId', ...authAdmin, async (req, res) => {
    const r = await L.adminKyc(req.params.userId, !!req.body.approve);
    res.json(r.ok ? { ok: true } : { error: r.error }, r.ok ? 200 : 400);
  });

  app.get('/api/admin/payouts', ...authAdmin, async (req, res) => {
    const payouts = await q('SELECT * FROM payouts ORDER BY requested_at DESC LIMIT 200');
    const pack = await L.packUsers(payouts.map(p => p.seller_id), req.user.id);
    const wallets = {};
    for (const p of payouts.filter(x => x.status === 'requested')) wallets[p.seller_id] = await L.wallet(p.seller_id);
    res.json({ payouts, wallets, ...pack });
  });
  app.post('/api/admin/payouts/:id', ...authAdmin, async (req, res) => {
    const r = await L.adminProcessPayout(req.params.id, !!req.body.approve);
    res.json(r.ok ? { ok: true } : { error: r.error }, r.ok ? 200 : 400);
  });

  app.get('/api/admin/disputes', ...authAdmin, async (req, res) => {
    const disputes = await q('SELECT * FROM disputes ORDER BY created_at DESC LIMIT 100');
    const chats = [];
    for (const d of disputes){ const c = await L.getChat(d.chat_id); if (c) chats.push(c); }
    const txs = [];
    for (const c of chats){ if (c.tx_id){ const tx = await L.getTx(c.tx_id); if (tx) txs.push(tx); } }
    const pack = await L.packUsers(chats.flatMap(c => [c.client_id, c.seller_id]).concat(disputes.map(d => d.raised_by)), req.user.id);
    res.json({ disputes, chats, transactions: txs, ...pack });
  });
  app.post('/api/admin/disputes/:id', ...authAdmin, async (req, res) => {
    const r = await L.resolveDispute(req.params.id, req.body.outcome === 'refund' ? 'refund' : 'release');
    res.json(r.ok ? { ok: true } : { error: r.error }, r.ok ? 200 : 400);
  });

  app.get('/api/admin/flags', ...authAdmin, async (req, res) => {
    const flags = await q('SELECT * FROM flags ORDER BY created_at DESC LIMIT 100');
    const content = {};
    for (const f of flags){
      if (f.type === 'message' && f.ref_id){
        const m = await one('SELECT text, sender_id FROM messages WHERE id = $1', [f.ref_id]);
        if (m) content[f.id] = { text: m.text, by: m.sender_id };
      } else if (f.type === 'review' && f.ref_id){
        const r = await one('SELECT rating, comment, reviewer_id FROM reviews WHERE id = $1', [f.ref_id]);
        if (r) content[f.id] = { text: r.rating + '★ — ' + (r.comment || ''), by: r.reviewer_id };
      }
    }
    const pack = await L.packUsers(Object.values(content).map(c => c.by), req.user.id);
    res.json({ flags, content, ...pack });
  });
  app.post('/api/admin/flags/:id', ...authAdmin, async (req, res) => {
    const f = await one('SELECT * FROM flags WHERE id = $1', [req.params.id]);
    if (!f) return res.json({ error: 'No flag' }, 404);
    if (req.body.action === 'dismiss'){
      await q("UPDATE flags SET status = 'dismissed' WHERE id = $1", [f.id]);
    } else {
      await q("UPDATE flags SET status = 'removed' WHERE id = $1", [f.id]);
      if (f.type === 'message' && f.ref_id)
        await q("UPDATE messages SET text = '[removed by moderator]', flagged = FALSE WHERE id = $1", [f.ref_id]);
      if (f.type === 'review' && f.ref_id)
        await q('UPDATE reviews SET hidden = TRUE WHERE id = $1', [f.ref_id]);
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/sla', ...authAdmin, async (req, res) => {
    const profiles = await q('SELECT * FROM business_profiles ORDER BY sla_miss_count DESC');
    const pack = await L.packUsers(profiles.map(p => p.user_id), req.user.id);
    res.json({ profiles: profiles.map(L.pubProfile), ...pack });
  });

  app.get('/api/admin/settings', ...authAdmin, async (req, res) => {
    const s = await S.getSettings();
    const cfg = await S.getRazorpayConfig();
    const host = (req.headers['x-forwarded-proto'] || 'https') + '://' + (req.headers['x-forwarded-host'] || req.headers.host);
    res.json({
      platform: { feePct: s.feePct, slaAction: s.slaAction, escrowReleaseHours: s.escrowReleaseHours, autoCloseDays: s.autoCloseDays, weeklyAutoPayout: s.weeklyAutoPayout },
      razorpay: cfg ? { connected: true, keyId: cfg.keyId, masked: U.maskSecret(cfg.keySecret), hasWebhookSecret: !!cfg.webhookSecret, source: cfg.source, mode: cfg.keyId.startsWith('rzp_live') ? 'live' : 'test' } : { connected: false },
      webhookUrl: host + '/api/razorpay/webhook'
    });
  });
  app.put('/api/admin/settings', ...authAdmin, async (req, res) => {
    await S.updatePlatformSettings(req.body || {});
    res.json({ ok: true });
  });
  app.post('/api/admin/razorpay', ...authAdmin, async (req, res) => {
    const { keyId, keySecret, webhookSecret } = req.body;
    if (!keyId || !/^rzp_(test|live)_/.test(String(keyId))) return res.json({ error: 'Key ID should start with rzp_test_ or rzp_live_' }, 400);
    if (!keySecret) return res.json({ error: 'Key Secret is required' }, 400);
    try {
      await rzp.ping({ keyId: String(keyId).trim(), keySecret: String(keySecret).trim() });
    } catch (err){
      return res.json({ error: 'Razorpay rejected these credentials: ' + err.message }, 400);
    }
    await S.setRazorpayKeys({ keyId, keySecret, webhookSecret });
    res.json({ ok: true });
  });
  app.post('/api/admin/razorpay/test', ...authAdmin, async (req, res) => {
    try { res.json(await rzp.ping()); }
    catch (err){ res.json({ error: err.message }, 400); }
  });
  app.del('/api/admin/razorpay', ...authAdmin, async (req, res) => {
    await S.clearRazorpayKeys();
    res.json({ ok: true });
  });

  /* ================= CHATBOT ================= */
  app.post('/api/chatbot/query', maybeAuth, async (req, res) => {
    try {
      let b = req.body || {};
      if (typeof b === 'string') {
        try { b = JSON.parse(b); } catch (e) {}
      }
      const { message, history } = b;
      const reply = await chatbot.processQuery({ user: req.user, message, history });
      res.json(reply);
    } catch (err) {
      console.error('[chatbot route error]:', err);
      res.json({ error: 'Failed to process assistant query' }, 500);
    }
  });

  app.get('/api/health', async (req, res) => res.json({ ok: true, ts: Date.now() }));

  /* Digital Asset Links — lets the Play Store TWA app open full-screen without browser chrome.
     Configure via env: ASSETLINKS_SHA256 (comma-separated SHA-256 cert fingerprints from
     Play Console → Setup → App signing) and optionally ANDROID_PACKAGE_ID. */
  app.get('/.well-known/assetlinks.json', async (req, res) => {
    const prints = String(process.env.ASSETLINKS_SHA256 || '').split(',').map(s => s.trim()).filter(Boolean);
    const pkg = process.env.ANDROID_PACKAGE_ID || 'com.busicon.app';
    if (!prints.length) return res.json({ error: 'Not configured — set the ASSETLINKS_SHA256 env var to your Play app-signing SHA-256 fingerprint(s)' }, 404);
    res.json([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints }
    }]);
  });
};
