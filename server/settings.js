/* Platform settings — stored as JSON in the settings table.
   Razorpay secrets are AES-256-GCM encrypted at rest. */
'use strict';
const { q, one } = require('./db');
const { encryptSecret, decryptSecret } = require('./util');

const DEFAULTS = {
  feePct: 25,                 // platform commission — core business model
  slaAction: 'refund',        // refund | extend (one 24h extension, then refund)
  escrowReleaseHours: 48,     // auto-release after seller's first reply
  autoCloseDays: 7,           // inactivity auto-close
  weeklyAutoPayout: false
};

let cache = null;

async function getSettings(){
  if (cache) return cache;
  const rows = await q('SELECT key, value FROM settings');
  const map = {};
  rows.forEach(r => { try { map[r.key] = JSON.parse(r.value); } catch (e){} });
  cache = { ...DEFAULTS, ...(map.platform || {}) };
  cache._razorpay = map.razorpay || null;   // { keyId, keySecretEnc, webhookSecretEnc }
  return cache;
}

async function setSetting(key, obj){
  const val = JSON.stringify(obj);
  await q(
    'INSERT INTO settings (key, value) VALUES ($1, $2) ' +
    'ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [key, val]
  );
  cache = null;
}

async function updatePlatformSettings(patch){
  const s = await getSettings();
  const next = {
    feePct: 25, // fixed by business model
    slaAction: patch.slaAction === 'extend' ? 'extend' : 'refund',
    escrowReleaseHours: clampInt(patch.escrowReleaseHours, 12, 168, s.escrowReleaseHours),
    autoCloseDays: clampInt(patch.autoCloseDays, 1, 30, s.autoCloseDays),
    weeklyAutoPayout: !!patch.weeklyAutoPayout
  };
  await setSetting('platform', next);
  return getSettings();
}

/* ---------- Razorpay credential handling ---------- */
async function setRazorpayKeys({ keyId, keySecret, webhookSecret }){
  await setSetting('razorpay', {
    keyId: String(keyId || '').trim(),
    keySecretEnc: encryptSecret(String(keySecret || '').trim()),
    webhookSecretEnc: webhookSecret ? encryptSecret(String(webhookSecret).trim()) : null,
    connectedAt: Date.now()
  });
}
async function clearRazorpayKeys(){
  await setSetting('razorpay', null);
}
async function getRazorpayConfig(){
  /* env vars override DB (useful for host-level secret management) */
  if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET){
    return {
      keyId: process.env.RAZORPAY_KEY_ID,
      keySecret: process.env.RAZORPAY_KEY_SECRET,
      webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || null,
      source: 'env'
    };
  }
  const s = await getSettings();
  const rz = s._razorpay;
  if (!rz || !rz.keyId || !rz.keySecretEnc) return null;
  return {
    keyId: rz.keyId,
    keySecret: decryptSecret(rz.keySecretEnc),
    webhookSecret: rz.webhookSecretEnc ? decryptSecret(rz.webhookSecretEnc) : null,
    source: 'db',
    connectedAt: rz.connectedAt
  };
}

function clampInt(v, min, max, dflt){
  const n = parseInt(v, 10);
  if (isNaN(n)) return dflt;
  return Math.max(min, Math.min(max, n));
}

module.exports = { getSettings, updatePlatformSettings, setRazorpayKeys, clearRazorpayKeys, getRazorpayConfig, invalidate: () => { cache = null; } };
