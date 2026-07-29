/* Razorpay REST client — no SDK, plain fetch + node:crypto.
   All amounts here are PAISE (rupees × 100). Docs: https://razorpay.com/docs/api/ */
'use strict';
const { hmacSha256Hex, safeEqualHex } = require('./util');
const { getRazorpayConfig } = require('./settings');

const BASE = 'https://api.razorpay.com/v1';

async function rzpFetch(cfg, method, path, body){
  const auth = Buffer.from(cfg.keyId + ':' + cfg.keySecret).toString('base64');
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Authorization': 'Basic ' + auth,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e){}
  if (!res.ok){
    const msg = (json && json.error && json.error.description) || ('Razorpay API error ' + res.status);
    const err = new Error(msg);
    err.status = res.status;
    err.rzp = json;
    throw err;
  }
  return json;
}

/* Is a Razorpay account connected & usable? */
async function isConfigured(){
  const cfg = await getRazorpayConfig();
  return !!(cfg && cfg.keyId && cfg.keySecret);
}

/* Validate credentials with a harmless authenticated call. */
async function ping(cfg){
  cfg = cfg || await getRazorpayConfig();
  if (!cfg) throw new Error('Razorpay is not configured');
  await rzpFetch(cfg, 'GET', '/payments?count=1');
  return { ok: true, keyId: cfg.keyId, mode: cfg.keyId.startsWith('rzp_live') ? 'live' : 'test' };
}

/* Create an order for checkout. amountRupees: integer INR. */
async function createOrder({ amountRupees, receipt, notes }){
  const cfg = await getRazorpayConfig();
  if (!cfg) throw new Error('Razorpay is not configured');
  const order = await rzpFetch(cfg, 'POST', '/orders', {
    amount: Math.round(amountRupees * 100),
    currency: 'INR',
    receipt: String(receipt || '').slice(0, 40),
    notes: notes || {}
  });
  return { order, keyId: cfg.keyId };
}

/* Full or partial refund of a captured payment. */
async function refundPayment(paymentId, amountRupees, notes){
  const cfg = await getRazorpayConfig();
  if (!cfg) throw new Error('Razorpay is not configured');
  const body = { speed: 'normal', notes: notes || {} };
  if (amountRupees != null) body.amount = Math.round(amountRupees * 100);
  return rzpFetch(cfg, 'POST', '/payments/' + encodeURIComponent(paymentId) + '/refund', body);
}

async function fetchPayment(paymentId){
  const cfg = await getRazorpayConfig();
  if (!cfg) throw new Error('Razorpay is not configured');
  return rzpFetch(cfg, 'GET', '/payments/' + encodeURIComponent(paymentId));
}

/* Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret) */
async function verifyCheckoutSignature(orderId, paymentId, signature){
  const cfg = await getRazorpayConfig();
  if (!cfg) return false;
  const expect = hmacSha256Hex(cfg.keySecret, orderId + '|' + paymentId);
  return safeEqualHex(expect, signature);
}

/* Webhook signature: HMAC_SHA256(raw_body, webhook_secret) in X-Razorpay-Signature */
async function verifyWebhookSignature(rawBody, signature){
  const cfg = await getRazorpayConfig();
  if (!cfg || !cfg.webhookSecret) return false;
  const expect = hmacSha256Hex(cfg.webhookSecret, rawBody);
  return safeEqualHex(expect, signature);
}

module.exports = { isConfigured, ping, createOrder, refundPayment, fetchPayment, verifyCheckoutSignature, verifyWebhookSignature };
