'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/* ---------- password hashing (scrypt) ---------- */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(password, stored) {
  try {
    const [scheme, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(String(password), salt, expected.length, { N: 16384, r: 8, p: 1 });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}

/* ---------- generic hashing / HMAC ---------- */
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function hmacHex(secret, payload) {
  return crypto.createHmac('sha256', String(secret)).update(String(payload)).digest('hex');
}
function safeEqualHex(a, b) {
  try {
    const ba = Buffer.from(String(a), 'hex');
    const bb = Buffer.from(String(b), 'hex');
    return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
  } catch { return false; }
}

/* ---------- encryption at rest for provider credentials (AES-256-GCM) ---------- */
let _key = null;
function encryptionKey(dataDir) {
  if (_key) return _key;
  const env = process.env.ZBpay_ENCRYPTION_KEY || '';
  if (env) {
    let buf = null;
    if (/^[0-9a-fA-F]{64}$/.test(env)) buf = Buffer.from(env, 'hex');
    else { try { buf = Buffer.from(env, 'base64'); } catch {} }
    if (buf && buf.length === 32) { _key = buf; return _key; }
    throw new Error('ZBpay_ENCRYPTION_KEY harus 32 byte (64 hex chars atau base64).');
  }
  const dir = dataDir || process.env.ZBpay_DATA_DIR || './data';
  fs.mkdirSync(dir, { recursive: true });
  const keyFile = path.join(dir, '.master.key');
  if (fs.existsSync(keyFile)) {
    _key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
  } else {
    _key = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, _key.toString('hex'), { mode: 0o600 });
  }
  return _key;
}
function encryptText(plaintext, dataDir) {
  if (plaintext === undefined || plaintext === null || plaintext === '') return '';
  const key = encryptionKey(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}
function decryptText(enc, dataDir) {
  if (!enc) return '';
  try {
    const [v, ivB64, tagB64, ctB64] = String(enc).split(':');
    if (v !== 'v1') return '';
    const key = encryptionKey(dataDir);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}

/* ---------- TOTP (RFC 6238, SHA-1) for admin MFA ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const bytes = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch); if (idx < 0) continue;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(bytes);
}
function totpSecret() { return base32Encode(crypto.randomBytes(20)); }
function totpCode(secretBase32, counter) {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}
function totpVerify(secretBase32, code, windowSteps = 1) {
  if (!/^\d{6}$/.test(String(code))) return false;
  const counter = Math.floor(Date.now() / 1000 / 30);
  for (let i = -windowSteps; i <= windowSteps; i++) {
    if (totpCode(secretBase32, counter + i) === String(code)) return true;
  }
  return false;
}
function otpauthUrl(secret, account, issuer = 'ZbPay') {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

/* ---------- in-memory fixed-window rate limiter ---------- */
const buckets = new Map();
function rateLimitCheck(key, limit, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.start >= windowMs) {
    buckets.set(key, { start: now, count: 1 });
    return { ok: true, remaining: limit - 1 };
  }
  b.count++;
  if (b.count > limit) return { ok: false, remaining: 0, retryAfterMs: windowMs - (now - b.start) };
  return { ok: true, remaining: limit - b.count };
}

module.exports = { hashPassword, verifyPassword, sha256, hmacHex, safeEqualHex, encryptText, decryptText, encryptionKey, totpSecret, totpCode, totpVerify, otpauthUrl, rateLimitCheck };
