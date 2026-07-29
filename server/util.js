/* Busicon utilities — ids, time, password hashing (scrypt), session tokens (HMAC),
   secret encryption (AES-256-GCM). Zero dependencies. */
'use strict';
const crypto = require('node:crypto');

const SESSION_SECRET = process.env.SESSION_SECRET || 'busicon-dev-secret-change-me';
if (process.env.NODE_ENV === 'production' && SESSION_SECRET === 'busicon-dev-secret-change-me'){
  console.warn('[warn] SESSION_SECRET is not set — set a long random value in production!');
}

const now = () => Date.now();

/* ---------- ids ---------- */
function id(prefix){
  return prefix + '_' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

/* ---------- passwords: scrypt (stdlib, memory-hard) ---------- */
function hashPassword(pw){
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(pw, stored){
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(String(pw), salt, 64);
  const ref = Buffer.from(hash, 'hex');
  return test.length === ref.length && crypto.timingSafeEqual(test, ref);
}

/* ---------- session tokens: value.exp.hmac ---------- */
function signSession(payload, days = 30){
  const exp = Date.now() + days * 864e5;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function verifySession(token){
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (e){ return null; }
}

/* ---------- secret storage: AES-256-GCM keyed off SESSION_SECRET ---------- */
const encKey = crypto.createHash('sha256').update('busicon-enc:' + SESSION_SECRET).digest();
function encryptSecret(plain){
  if (plain == null) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
}
function decryptSecret(enc){
  if (!enc) return null;
  try {
    const buf = Buffer.from(enc, 'base64');
    const iv = buf.subarray(0, 12), tag = buf.subarray(12, 28), ct = buf.subarray(28);
    const d = crypto.createDecipheriv('aes-256-gcm', encKey, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
  } catch (e){ return null; }
}

/* ---------- misc ---------- */
function hmacSha256Hex(secret, data){
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}
function safeEqualHex(a, b){
  const A = Buffer.from(String(a) || '', 'utf8'), B = Buffer.from(String(b) || '', 'utf8');
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}
function maskSecret(s){
  if (!s) return '';
  return s.length <= 8 ? '••••' : s.slice(0, 4) + '••••••••' + s.slice(-4);
}
const HOUR = 3600e3, DAY = 24 * HOUR;

module.exports = {
  id, now, HOUR, DAY,
  hashPassword, verifyPassword,
  signSession, verifySession,
  encryptSecret, decryptSecret,
  hmacSha256Hex, safeEqualHex, maskSecret
};
