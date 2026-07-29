/* Busicon business logic — the marketplace state machine.
   Every rule from the spec lives here: 25/75 split, escrow states,
   SLA auto-refund (real Razorpay refunds), manual approval, capacity,
   anti-disintermediation detection, reviews, payouts, KYC, disputes. */
'use strict';
const { q, one } = require('./db');
const { id, now, HOUR, DAY } = require('./util');
const { getSettings } = require('./settings');
const rzp = require('./razorpay');

/* =============== small helpers =============== */

const USER_COLS = 'id, name, email, phone, roles, hue, status, tos_at, created_at';

function pubUser(u, viewerId){
  if (!u) return null;
  const out = {
    id: u.id, name: u.name, roles: String(u.roles || '').split(',').filter(Boolean),
    hue: u.hue, status: u.status, created_at: Number(u.created_at || 0)
  };
  if (viewerId && u.id === viewerId){ out.email = u.email; out.phone = u.phone; out.tos_at = Number(u.tos_at || 0); }
  return out;
}
function pubProfile(p){
  if (!p) return null;
  return { ...p, languages: String(p.languages || '').split(',').map(s => s.trim()).filter(Boolean) };
}

async function getUser(uid){ return one(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [uid]); }
async function getProfile(uid){ return one('SELECT * FROM business_profiles WHERE user_id = $1', [uid]); }
async function getChat(chatId){ return one('SELECT * FROM chats WHERE id = $1', [chatId]); }
async function getTx(txId){ return one('SELECT * FROM transactions WHERE id = $1', [txId]); }

/* Build an entity envelope (users + profiles + client profiles) for a set of user ids. */
async function packUsers(ids, viewerId){
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return { users: [], profiles: [], clientProfiles: [] };
  const ph = uniq.map((_, i) => '$' + (i + 1)).join(',');
  const users = await q(`SELECT ${USER_COLS} FROM users WHERE id IN (${ph})`, uniq);
  const profiles = await q(`SELECT * FROM business_profiles WHERE user_id IN (${ph})`, uniq);
  const clientProfiles = await q(`SELECT * FROM client_profiles WHERE user_id IN (${ph})`, uniq);
  return {
    users: users.map(u => pubUser(u, viewerId)),
    profiles: profiles.map(pubProfile),
    clientProfiles
  };
}

async function notify(userId, icon, title, body, link){
  await q(
    'INSERT INTO notifications (id, user_id, icon, title, body, link, created_at, read) VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE)',
    [id('n'), userId, icon, title, body || '', link || null, now()]
  );
}
async function notifyAdmins(icon, title, body, link){
  const admins = await q("SELECT id FROM users WHERE roles LIKE '%admin%'");
  for (const a of admins) await notify(a.id, icon, title, body, link);
}

/* Anti-disintermediation: soft-detect contact details (warn, don't block). */
function detectContact(text){
  const t = String(text || '');
  if (/(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/.test(t.replace(/[.,]/g, ' '))) return true;
  if (/\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i.test(t)) return true;
  if (/(wa\.me|whatsapp|t\.me|telegram|call me|insta(gram)?\s|@[a-z0-9_]{3,})/i.test(t)) return true;
  return false;
}

function slaLabel(h){
  return h <= 2 ? 'within 2 hours' : h <= 4 ? 'within 4 hours' : h <= 24 ? 'within 24 hours'
    : 'within ' + Math.round(h / 24) + ' days';
}
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');

async function nextInvoiceNo(){
  const r = await one('SELECT COUNT(*) AS c FROM transactions');
  const seq = 1000 + Number(r.c) + 1;
  return 'INV-' + new Date().getFullYear() + '-' + seq;
}

async function activeCountFor(sellerId){
  const r = await one(
    "SELECT COUNT(*) AS c FROM chats WHERE seller_id = $1 AND status IN ('pending_approval','awaiting_response','active')",
    [sellerId]
  );
  return Number(r.c);
}

/* =============== checkout & payment capture =============== */

/* Validate that a client may start a session with a seller right now. */
async function checkEligibility(clientId, sellerId){
  if (clientId === sellerId) return { ok: false, error: 'You cannot book a session with yourself' };
  const su = await getUser(sellerId);
  const p = await getProfile(sellerId);
  if (!su || !p || su.status !== 'active') return { ok: false, error: 'This expert is unavailable' };
  if (p.availability === 'dnd') return { ok: false, error: 'This expert is not accepting new sessions right now' };
  if ((await activeCountFor(sellerId)) >= p.max_concurrent) return { ok: false, error: 'This expert is at capacity — check back soon' };
  const existing = await one(
    "SELECT id FROM chats WHERE client_id = $1 AND seller_id = $2 AND status IN ('pending_approval','awaiting_response','active')",
    [clientId, sellerId]
  );
  if (existing) return { ok: false, error: 'You already have an ongoing session with this expert', chatId: existing.id };
  return { ok: true, profile: p, seller: su };
}

/* Create a checkout: Razorpay order when connected, else simulated order. */
async function createCheckout(clientId, sellerId, couponCode){
  const el = await checkEligibility(clientId, sellerId);
  if (!el.ok) return el;
  const p = el.profile;
  if (p.price <= 0) return { ok: false, error: 'This expert only offers free sessions — use Start Free Chat' };

  let discount = 0, couponId = null, coupon = null;
  if (couponCode){
    coupon = await one(
      'SELECT * FROM coupons WHERE user_id = $1 AND used = FALSE AND UPPER(code) = UPPER($2)',
      [clientId, String(couponCode).trim()]
    );
    if (!coupon) return { ok: false, error: 'Invalid or already-used code' };
    discount = Math.round(p.price * coupon.pct / 100);
    couponId = coupon.id;
  }
  const payable = p.price - discount;
  const configured = await rzp.isConfigured();

  if (configured){
    const { order, keyId } = await rzp.createOrder({
      amountRupees: payable,
      receipt: 'bsn_' + Date.now().toString(36),
      notes: { seller_id: sellerId, client_id: clientId, platform: 'busicon' }
    });
    await q(
      'INSERT INTO pending_orders (order_id, client_id, seller_id, gross, list_price, discount, coupon_id, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,\'created\',$8)',
      [order.id, clientId, sellerId, payable, p.price, discount, couponId, now()]
    );
    return { ok: true, mode: 'razorpay', orderId: order.id, keyId, amount: payable, discount, listPrice: p.price };
  }

  /* Simulation mode — Razorpay not connected yet. Clearly labeled in UI. */
  const orderId = 'sim_' + id('ord').slice(4);
  await q(
    'INSERT INTO pending_orders (order_id, client_id, seller_id, gross, list_price, discount, coupon_id, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,\'created\',$8)',
    [orderId, clientId, sellerId, payable, p.price, discount, couponId, now()]
  );
  return { ok: true, mode: 'simulated', orderId, amount: payable, discount, listPrice: p.price };
}

/* Turn a paid order into transaction + chat. Idempotent per order. */
async function captureOrder(orderId, payment){
  const po = await one('SELECT * FROM pending_orders WHERE order_id = $1', [orderId]);
  if (!po) return { ok: false, error: 'Unknown order' };
  if (po.status === 'paid'){
    const tx = await one('SELECT * FROM transactions WHERE rzp_order_id = $1', [orderId]);
    return { ok: true, chatId: tx ? tx.chat_id : null, already: true };
  }
  const settings = await getSettings();
  const p = await getProfile(po.seller_id);
  const seller = await getUser(po.seller_id);
  const client = await getUser(po.client_id);
  const gross = po.gross;
  const fee = Math.round(gross * settings.feePct / 100);
  const t = now();

  const txId = id('txn');
  const chatId = id('ch');
  const status = p.requires_manual_approval ? 'pending_approval' : 'awaiting_response';

  await q(
    `INSERT INTO transactions (id, chat_id, client_id, seller_id, gross, discount, fee, net, gateway_ref, rzp_order_id, mode, status, invoice_no, coupon, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'held',$12,$13,$14)`,
    [txId, chatId, po.client_id, po.seller_id, gross, po.discount, fee, gross - fee,
     payment.gatewayRef, orderId, payment.mode, await nextInvoiceNo(),
     po.coupon_id ? 'REPEAT' : null, t]
  );
  await q(
    `INSERT INTO chats (id, tx_id, client_id, seller_id, status, price, is_free, sla_deadline_at, created_at, last_msg_at)
     VALUES ($1,$2,$3,$4,$5,$6,FALSE,$7,$8,$8)`,
    [chatId, txId, po.client_id, po.seller_id, status, gross, t + p.sla_hours * HOUR, t]
  );
  await q("UPDATE pending_orders SET status = 'paid' WHERE order_id = $1", [orderId]);
  if (po.coupon_id) await q('UPDATE coupons SET used = TRUE WHERE id = $1', [po.coupon_id]);

  await notify(po.client_id, 'pay', 'Payment successful',
    inr(gross) + ' paid for a session with ' + seller.name + '. Held safely in escrow until the session completes.',
    '#/chat/' + chatId);
  if (status === 'pending_approval')
    await notify(po.seller_id, 'alert', 'New session request from ' + client.name,
      inr(gross) + ' · Accept or decline. Auto-refund if no action ' + slaLabel(p.sla_hours) + '.', '#/chat/' + chatId);
  else
    await notify(po.seller_id, 'alert', 'New paid session from ' + client.name,
      inr(gross) + ' · Respond ' + slaLabel(p.sla_hours) + ' to meet your SLA.', '#/chat/' + chatId);

  return { ok: true, chatId };
}

async function createFreeSession(clientId, sellerId){
  const el = await checkEligibility(clientId, sellerId);
  if (!el.ok) return el;
  const p = el.profile;
  if (!p.is_free_available && p.price > 0) return { ok: false, error: 'This expert does not offer free sessions' };
  const t = now();
  const chatId = id('ch');
  const status = p.requires_manual_approval ? 'pending_approval' : 'awaiting_response';
  await q(
    `INSERT INTO chats (id, tx_id, client_id, seller_id, status, price, is_free, sla_deadline_at, created_at, last_msg_at)
     VALUES ($1,NULL,$2,$3,$4,0,TRUE,$5,$6,$6)`,
    [chatId, clientId, sellerId, status, t + p.sla_hours * HOUR, t]
  );
  const client = await getUser(clientId), seller = await getUser(sellerId);
  await notify(sellerId, 'msg', 'New free session from ' + client.name, 'They used your free-session option. Reply when you are ready.', '#/chat/' + chatId);
  await notify(clientId, 'chat', 'Free session started with ' + seller.name, 'They usually respond ' + slaLabel(p.sla_hours) + '.', '#/chat/' + chatId);
  return { ok: true, chatId };
}

/* =============== escrow: release & refund =============== */

async function releaseTx(tx, how){
  if (!tx || tx.status !== 'held') return { ok: true, skipped: true };
  await q('UPDATE transactions SET status = \'released\', released_at = $2 WHERE id = $1 AND status = \'held\'', [tx.id, now()]);
  await notify(tx.seller_id, 'pay', inr(tx.net) + ' added to your available balance',
    how === 'auto' ? 'Escrow auto-released after your first response window.' : 'Session completed — escrow released.',
    '#/s/wallet');
  return { ok: true };
}

/* Refund — REAL Razorpay refund for razorpay-mode transactions. */
async function refundTx(tx, reason){
  if (!tx || tx.status !== 'held') return { ok: true, skipped: true };
  if (tx.mode === 'razorpay' && tx.gateway_ref){
    try {
      const refund = await rzp.refundPayment(tx.gateway_ref, tx.gross, { reason: reason.slice(0, 60) });
      await q('UPDATE transactions SET status = \'refunded\', refunded_at = $2, refund_reason = $3, rzp_refund_id = $4 WHERE id = $1',
        [tx.id, now(), reason, refund.id || null]);
    } catch (err){
      /* Leave held; sweep will retry. Alert admins once. */
      if (tx.refund_reason !== 'refund_retrying'){
        await q('UPDATE transactions SET refund_reason = \'refund_retrying\' WHERE id = $1', [tx.id]);
        await notifyAdmins('alert', 'Razorpay refund failed — will retry',
          tx.id + ' (' + inr(tx.gross) + '): ' + err.message, '#/a/transactions');
      }
      return { ok: false, error: err.message };
    }
  } else {
    await q('UPDATE transactions SET status = \'refunded\', refunded_at = $2, refund_reason = $3 WHERE id = $1',
      [tx.id, now(), reason]);
  }
  await notify(tx.client_id, 'pay', inr(tx.gross) + ' refunded',
    reason + '. Refund issued to your original payment method' + (tx.mode === 'razorpay' ? ' (5-7 working days per your bank)' : '') + '.',
    '#/chats');
  return { ok: true };
}

/* =============== chat =============== */

async function sendMessage(chatId, senderId, text){
  const ch = await getChat(chatId);
  if (!ch) return { ok: false, error: 'Chat not found' };
  if (senderId !== ch.client_id && senderId !== ch.seller_id) return { ok: false, error: 'Not your chat' };
  if (['awaiting_response', 'active'].indexOf(ch.status) < 0) return { ok: false, error: 'This conversation is not open for messages' };
  const clean = String(text || '').slice(0, 4000).trim();
  if (!clean) return { ok: false, error: 'Empty message' };

  const t = now();
  const flagged = detectContact(clean);
  const mid = id('m');
  await q('INSERT INTO messages (id, chat_id, sender_id, text, sent_at, flagged) VALUES ($1,$2,$3,$4,$5,$6)',
    [mid, chatId, senderId, clean, t, flagged]);
  await q('UPDATE chats SET last_msg_at = $2 WHERE id = $1', [chatId, t]);
  if (flagged) await q('INSERT INTO flags (id, type, ref_id, chat_id, reason, status, created_at) VALUES ($1,\'message\',$2,$3,$4,\'open\',$5)',
    [id('fl'), mid, chatId, 'Possible contact details shared', t]);

  const settings = await getSettings();
  /* seller's first reply → session becomes active, escrow release timer starts */
  if (senderId === ch.seller_id && ch.status === 'awaiting_response'){
    await q('UPDATE chats SET status = \'active\', first_reply_at = $2, escrow_release_at = $3 WHERE id = $1',
      [chatId, t, t + settings.escrowReleaseHours * HOUR]);
    const seller = await getUser(ch.seller_id);
    await notify(ch.client_id, 'msg', seller.name + ' has responded',
      'Your session is now active. Escrow releases automatically in ' + settings.escrowReleaseHours + 'h unless you complete or dispute it first.',
      '#/chat/' + chatId);
  } else {
    const other = senderId === ch.client_id ? ch.seller_id : ch.client_id;
    const su = await getUser(senderId);
    await notify(other, 'msg', 'New message from ' + su.name, clean.slice(0, 80), '#/chat/' + chatId);
  }
  const msg = await one('SELECT * FROM messages WHERE id = $1', [mid]);
  return { ok: true, message: msg, flagged };
}

async function acceptRequest(chatId, sellerId){
  const ch = await getChat(chatId);
  if (!ch || ch.seller_id !== sellerId || ch.status !== 'pending_approval') return { ok: false, error: 'Nothing to accept' };
  const p = await getProfile(sellerId);
  await q('UPDATE chats SET status = \'awaiting_response\', sla_deadline_at = $2 WHERE id = $1',
    [chatId, now() + p.sla_hours * HOUR]);
  const seller = await getUser(sellerId);
  await notify(ch.client_id, 'check', seller.name + ' accepted your request',
    'Chat unlocked. They will respond ' + slaLabel(p.sla_hours) + '.', '#/chat/' + chatId);
  return { ok: true };
}

async function declineRequest(chatId, sellerId, reason){
  const ch = await getChat(chatId);
  if (!ch || ch.seller_id !== sellerId || ch.status !== 'pending_approval') return { ok: false, error: 'Nothing to decline' };
  const tx = ch.tx_id ? await getTx(ch.tx_id) : null;
  if (tx){
    const r = await refundTx(tx, 'Request declined by expert — full refund');
    if (!r.ok) return { ok: false, error: 'Refund failed: ' + r.error + '. Try again shortly.' };
  }
  await q('UPDATE chats SET status = \'declined\', decline_reason = $2 WHERE id = $1',
    [chatId, String(reason || 'Expert declined the request').slice(0, 200)]);
  const seller = await getUser(sellerId);
  await notify(ch.client_id, 'alert', seller.name + ' declined your request',
    (tx ? 'Your payment of ' + inr(tx.gross) + ' has been fully refunded.' : 'No payment was taken.'), '#/chats');
  return { ok: true };
}

async function markComplete(chatId, byUserId, auto){
  const ch = await getChat(chatId);
  if (!ch) return { ok: false, error: 'Chat not found' };
  if (!auto && byUserId !== ch.client_id && byUserId !== ch.seller_id) return { ok: false, error: 'Not your chat' };
  if (['active', 'awaiting_response'].indexOf(ch.status) < 0) return { ok: false, error: 'Session is not open' };
  const t = now();
  const by = auto ? 'auto' : (byUserId === ch.client_id ? 'client' : 'seller');
  await q('UPDATE chats SET status = \'completed\', completed_at = $2, completed_by = $3 WHERE id = $1', [chatId, t, by]);
  const tx = ch.tx_id ? await getTx(ch.tx_id) : null;
  if (tx) await releaseTx(tx, 'complete');
  await q('UPDATE business_profiles SET total_sessions = total_sessions + 1 WHERE user_id = $1', [ch.seller_id]);
  const seller = await getUser(ch.seller_id), client = await getUser(ch.client_id);
  await notify(ch.client_id, 'star', 'Session with ' + seller.name + ' completed',
    'How was it? Leave a rating to help other founders.', '#/chat/' + chatId);
  await notify(ch.seller_id, 'star', 'Session with ' + client.name + ' completed',
    (tx ? inr(tx.net) + ' released to your wallet. ' : '') + 'Rate your client too.', '#/chat/' + chatId);
  /* repeat-client reward (paid sessions only, one unused at a time) */
  if (tx && !ch.is_free){
    const existing = await one('SELECT id FROM coupons WHERE user_id = $1 AND used = FALSE', [ch.client_id]);
    if (!existing){
      await q('INSERT INTO coupons (id, user_id, code, pct, used, note) VALUES ($1,$2,\'REPEAT10\',10,FALSE,$3)',
        [id('cp'), ch.client_id, 'Repeat-client reward — valid on any expert, in-app only']);
      await notify(ch.client_id, 'gift', 'You earned a repeat-client reward',
        'Code REPEAT10 — 10% off your next session with any expert. In-app only.', '#/me');
    }
  }
  return { ok: true };
}

async function submitReview(chatId, reviewerId, rating, comment){
  const ch = await getChat(chatId);
  if (!ch) return { ok: false, error: 'Chat not found' };
  if (reviewerId !== ch.client_id && reviewerId !== ch.seller_id) return { ok: false, error: 'Not your chat' };
  if (ch.status !== 'completed') return { ok: false, error: 'You can review after the session completes' };
  const dup = await one('SELECT id FROM reviews WHERE chat_id = $1 AND reviewer_id = $2', [chatId, reviewerId]);
  if (dup) return { ok: false, error: 'You already reviewed this session' };
  const r = Math.max(1, Math.min(5, parseInt(rating, 10) || 0));
  const revieweeId = reviewerId === ch.client_id ? ch.seller_id : ch.client_id;
  await q('INSERT INTO reviews (id, chat_id, reviewer_id, reviewee_id, rating, comment, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [id('rv'), chatId, reviewerId, revieweeId, r, String(comment || '').slice(0, 1000), now()]);
  const p = await getProfile(revieweeId);
  if (p){
    const avg = Math.round(((p.rating_avg * p.rating_count) + r) / (p.rating_count + 1) * 10) / 10;
    await q('UPDATE business_profiles SET rating_avg = $2, rating_count = rating_count + 1 WHERE user_id = $1', [revieweeId, avg]);
  }
  const ru = await getUser(reviewerId);
  await notify(revieweeId, 'star', ru.name + ' left you a ' + r + '-star review', comment ? '"' + String(comment).slice(0, 70) + '"' : '', null);
  return { ok: true };
}

/* =============== disputes =============== */

async function raiseDispute(chatId, byUserId, reason){
  const ch = await getChat(chatId);
  if (!ch) return { ok: false, error: 'Chat not found' };
  if (byUserId !== ch.client_id && byUserId !== ch.seller_id) return { ok: false, error: 'Not your chat' };
  const open = await one("SELECT id FROM disputes WHERE chat_id = $1 AND status = 'open'", [chatId]);
  if (open) return { ok: false, error: 'A dispute is already open on this session' };
  await q('INSERT INTO disputes (id, chat_id, raised_by, reason, status, created_at) VALUES ($1,$2,$3,$4,\'open\',$5)',
    [id('dsp'), chatId, byUserId, String(reason).slice(0, 1000), now()]);
  const other = byUserId === ch.client_id ? ch.seller_id : ch.client_id;
  await notify(other, 'alert', 'A dispute was raised on your session',
    'Busicon support will review the chat and resolve it fairly. Funds stay in escrow meanwhile.', '#/chat/' + chatId);
  await notifyAdmins('scale', 'New dispute opened', String(reason).slice(0, 100), '#/a/disputes');
  return { ok: true };
}

async function resolveDispute(dispId, outcome){
  const d = await one('SELECT * FROM disputes WHERE id = $1', [dispId]);
  if (!d || d.status !== 'open') return { ok: false, error: 'Dispute not open' };
  const ch = await getChat(d.chat_id);
  const tx = ch && ch.tx_id ? await getTx(ch.tx_id) : null;
  if (outcome === 'refund'){
    if (tx && tx.status === 'held'){
      const r = await refundTx(tx, 'Dispute resolved in favour of client');
      if (!r.ok) return { ok: false, error: 'Refund failed: ' + r.error };
    }
    if (ch && ['active', 'awaiting_response', 'pending_approval'].indexOf(ch.status) >= 0)
      await q('UPDATE chats SET status = \'refunded\', refund_reason = \'Dispute resolved — refund issued\' WHERE id = $1', [ch.id]);
    await q('UPDATE disputes SET status = \'refunded\', resolved_at = $2 WHERE id = $1', [dispId, now()]);
  } else {
    if (tx && tx.status === 'held') await releaseTx(tx, 'complete');
    if (ch && ch.status === 'active'){
      await q('UPDATE chats SET status = \'completed\', completed_at = $2, completed_by = \'admin\' WHERE id = $1', [ch.id, now()]);
      await q('UPDATE business_profiles SET total_sessions = total_sessions + 1 WHERE user_id = $1', [ch.seller_id]);
    }
    await q('UPDATE disputes SET status = \'released\', resolved_at = $2 WHERE id = $1', [dispId, now()]);
  }
  return { ok: true };
}

/* =============== wallet & payouts =============== */

async function wallet(sellerId){
  const rows = await q('SELECT status, SUM(net) AS s FROM transactions WHERE seller_id = $1 GROUP BY status', [sellerId]);
  let pending = 0, released = 0;
  rows.forEach(r => { if (r.status === 'held') pending = Number(r.s); if (r.status === 'released') released = Number(r.s); });
  const po = await one("SELECT COALESCE(SUM(amount),0) AS s FROM payouts WHERE seller_id = $1 AND status != 'rejected'", [sellerId]);
  const out = Number(po.s);
  return { pending, available: Math.max(0, released - out), lifetime: released + pending, paidOut: out };
}

async function requestPayout(sellerId, amount, method){
  const p = await getProfile(sellerId);
  if (!p || p.kyc_status !== 'verified') return { ok: false, error: 'Complete KYC verification before requesting payouts' };
  const w = await wallet(sellerId);
  const amt = Math.floor(Number(amount));
  if (!amt || amt < 100) return { ok: false, error: 'Minimum payout is ₹100' };
  if (amt > w.available) return { ok: false, error: 'Amount exceeds available balance' };
  await q('INSERT INTO payouts (id, seller_id, amount, method, status, requested_at) VALUES ($1,$2,$3,$4,\'requested\',$5)',
    [id('po'), sellerId, amt, String(method).slice(0, 120), now()]);
  await notify(sellerId, 'pay', 'Payout request submitted', inr(amt) + ' → ' + method + '. Typically processed within 1 business day.', '#/s/wallet');
  await notifyAdmins('bank', 'New payout request', inr(amt), '#/a/payouts');
  return { ok: true };
}

async function adminProcessPayout(payoutId, approve){
  const po = await one('SELECT * FROM payouts WHERE id = $1', [payoutId]);
  if (!po || po.status !== 'requested') return { ok: false, error: 'Payout not pending' };
  if (approve){
    const ref = 'UTR' + Date.now().toString().slice(-10);
    await q('UPDATE payouts SET status = \'paid\', processed_at = $2, bank_ref = $3 WHERE id = $1', [payoutId, now(), ref]);
    await notify(po.seller_id, 'pay', 'Payout processed', inr(po.amount) + ' sent · ' + ref, '#/s/wallet');
  } else {
    await q('UPDATE payouts SET status = \'rejected\', processed_at = $2 WHERE id = $1', [payoutId, now()]);
    await notify(po.seller_id, 'alert', 'Payout rejected', inr(po.amount) + ' returned to your available balance. Contact support for details.', '#/s/wallet');
  }
  return { ok: true };
}

/* =============== KYC =============== */

async function submitKyc(userId, pan, gstin, upi){
  const PAN = String(pan || '').toUpperCase().trim();
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(PAN)) return { ok: false, error: 'PAN format looks invalid (expected ABCDE1234F)' };
  await q(
    `INSERT INTO kyc_records (user_id, pan, gstin, upi, status, submitted_at) VALUES ($1,$2,$3,$4,'pending',$5)
     ON CONFLICT (user_id) DO UPDATE SET pan = $2, gstin = $3, upi = $4, status = 'pending', submitted_at = $5`,
    [userId, PAN, String(gstin || '').trim(), String(upi || '').trim(), now()]
  );
  await q("UPDATE business_profiles SET kyc_status = 'pending' WHERE user_id = $1", [userId]);
  await notify(userId, 'idcard', 'KYC submitted for verification', 'Payouts unlock once the team verifies your details (usually < 24h).', '#/s/wallet');
  await notifyAdmins('idcard', 'New KYC submission', 'PAN ' + PAN, '#/a/kyc');
  return { ok: true };
}

async function adminKyc(userId, approve){
  const rec = await one('SELECT * FROM kyc_records WHERE user_id = $1', [userId]);
  if (!rec) return { ok: false, error: 'No KYC record' };
  const status = approve ? 'verified' : 'rejected';
  await q('UPDATE kyc_records SET status = $2 WHERE user_id = $1', [userId, status]);
  await q('UPDATE business_profiles SET kyc_status = $2 WHERE user_id = $1', [userId, status]);
  await notify(userId, 'idcard', approve ? 'KYC verified ✓' : 'KYC could not be verified',
    approve ? 'You can now request payouts to your bank/UPI.' : 'Please re-check your PAN and bank details and resubmit.', '#/s/wallet');
  return { ok: true };
}

/* =============== background sweep: SLA, escrow, auto-close =============== */

async function sweep(){
  const t = now();
  const settings = await getSettings();
  let changed = 0;

  /* 1) SLA expiry on awaiting/pending — extend once (if configured) or refund */
  const overdue = await q(
    "SELECT * FROM chats WHERE status IN ('awaiting_response','pending_approval') AND sla_deadline_at IS NOT NULL AND sla_deadline_at < $1",
    [t]
  );
  for (const ch of overdue){
    if (settings.slaAction === 'extend' && !ch.sla_extended){
      await q('UPDATE chats SET sla_extended = TRUE, sla_deadline_at = $2 WHERE id = $1', [ch.id, t + 24 * HOUR]);
      const seller = await getUser(ch.seller_id);
      await notify(ch.client_id, 'clock', 'Response window extended',
        seller.name + ' missed their SLA — we extended it 24h. If they still do not reply, you get an automatic full refund.', '#/chat/' + ch.id);
      await notify(ch.seller_id, 'alert', 'You missed your response SLA',
        'One 24h extension granted. Reply now or the session auto-refunds.', '#/chat/' + ch.id);
      changed++;
      continue;
    }
    const tx = ch.tx_id ? await getTx(ch.tx_id) : null;
    if (tx && tx.status === 'held'){
      const r = await refundTx(tx, 'SLA missed — auto-refund');
      if (!r.ok) continue;                       /* refund API failed — retry next sweep */
      await q('UPDATE chats SET status = \'refunded\', refund_reason = \'SLA missed — auto-refund\' WHERE id = $1', [ch.id]);
    } else {
      await q('UPDATE chats SET status = \'closed\', refund_reason = \'Expired — no response within SLA\' WHERE id = $1', [ch.id]);
    }
    await q('UPDATE business_profiles SET sla_miss_count = sla_miss_count + 1 WHERE user_id = $1', [ch.seller_id]);
    const client = await getUser(ch.client_id);
    const p = await getProfile(ch.seller_id);
    await notify(ch.seller_id, 'alert', 'Session auto-' + (tx ? 'refunded' : 'closed') + ' — SLA missed',
      'You did not respond to ' + client.name + ' ' + slaLabel(p ? p.sla_hours : 24) + '. This affects your SLA score.', '#/chats');
    changed++;
  }

  /* 2) escrow auto-release N hours after first reply */
  const releasable = await q(
    "SELECT * FROM chats WHERE status = 'active' AND escrow_release_at IS NOT NULL AND escrow_release_at < $1", [t]);
  for (const ch of releasable){
    const tx = ch.tx_id ? await getTx(ch.tx_id) : null;
    if (tx && tx.status === 'held') await releaseTx(tx, 'auto');
    await q('UPDATE chats SET escrow_release_at = NULL WHERE id = $1', [ch.id]);
    changed++;
  }

  /* 3) auto-close inactive active sessions */
  const stale = await q(
    "SELECT * FROM chats WHERE status = 'active' AND last_msg_at IS NOT NULL AND last_msg_at < $1",
    [t - settings.autoCloseDays * DAY]);
  for (const ch of stale){
    await markComplete(ch.id, null, true);
    changed++;
  }
  return changed;
}

module.exports = {
  pubUser, pubProfile, packUsers, getUser, getProfile, getChat, getTx,
  notify, notifyAdmins, detectContact, slaLabel, inr, activeCountFor,
  checkEligibility, createCheckout, captureOrder, createFreeSession,
  releaseTx, refundTx, sendMessage, acceptRequest, declineRequest,
  markComplete, submitReview, raiseDispute, resolveDispute,
  wallet, requestPayout, adminProcessPayout, submitKyc, adminKyc, sweep
};
