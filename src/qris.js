'use strict';
/**
 * EMVCo / QRIS payload toolkit.
 *
 * Converts a merchant's STATIC QRIS (point-of-initiation = 11, payer types
 * the amount) into a DYNAMIC QRIS (point-of-initiation = 12, amount embedded
 * in tag 54) by rewriting the TLV structure and recomputing the CRC16-CCITT
 * checksum. The resulting payload is a genuine, scannable QRIS: when scanned,
 * the payment app pre-fills the exact nominal and the money is settled to the
 * account that owns the original static QRIS (bank/e-wallet acquirer account
 * encoded in merchant-account templates 26–51).
 *
 * Honesty boundary: a static QRIS has no server-to-server callback, so payment
 * confirmation CANNOT be automated from the payload alone. Confirmation must
 * come from the account owner verifying the incoming mutation (see the
 * admin manual-confirmation flow) or from a real payment-gateway provider
 * (BuatQris / http_signed adapters).
 */
const { err } = require('./util');

const MAX_AMOUNT_DIGITS = 13; // EMVCo tag 54 length limit → max Rp9.999.999.999.999 per QRIS

function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function buildTLV(id, value) {
  const v = String(value);
  return String(id).padStart(2, '0') + String(v.length).padStart(2, '0') + v;
}

function parseTLV(payload) {
  const s = String(payload || '').trim();
  const tags = [];
  let i = 0;
  while (i < s.length) {
    if (i + 4 > s.length) throw err(400, 'INVALID_QRIS', 'Payload QRIS terpotong / tidak valid.');
    const id = s.slice(i, i + 2);
    const lenStr = s.slice(i + 2, i + 4);
    if (!/^\d\d$/.test(id) || !/^\d\d$/.test(lenStr)) throw err(400, 'INVALID_QRIS', 'Struktur TLV QRIS tidak valid.');
    const len = parseInt(lenStr, 10);
    const value = s.slice(i + 4, i + 4 + len);
    if (value.length !== len) throw err(400, 'INVALID_QRIS', 'Payload QRIS terpotong / tidak valid.');
    tags.push({ id, len, value });
    i += 4 + len;
  }
  return tags;
}

function getTag(tags, id) {
  const t = tags.find((x) => x.id === id);
  return t ? t.value : null;
}

function verifyChecksum(payload) {
  const s = String(payload || '').trim();
  if (s.length < 8 || s.slice(-8, -4) !== '6304') return false;
  return crc16(s.slice(0, -4)) === s.slice(-4).toUpperCase();
}

/** Validate a static QRIS payload and return its parsed parts. Throws ApiError(400) when invalid. */
function parseStaticQris(payload) {
  // Strip only line breaks from copy/paste wrapping; spaces INSIDE values are legitimate (e.g. merchant names).
  const s = String(payload || '').replace(/[\r\n]+/g, '').trim();
  if (!s || s.length < 20) throw err(400, 'INVALID_QRIS', 'Payload QRIS kosong atau terlalu pendek.');
  if (!verifyChecksum(s)) throw err(400, 'INVALID_QRIS', 'Checksum QRIS tidak valid. Pastikan payload utuh dari QR statis asli.');
  const tags = parseTLV(s);
  if (getTag(tags, '00') !== '01') throw err(400, 'INVALID_QRIS', 'Payload bukan format EMVCo/QRIS (tag 00 harus "01").');
  const hasMerchantAccount = tags.some((t) => /^(2[6-9]|3\d|4\d|5[01])$/.test(t.id));
  if (!hasMerchantAccount) throw err(400, 'INVALID_QRIS', 'Payload tidak memiliki informasi akun merchant (tag 26–51).');
  const currency = getTag(tags, '53');
  if (currency !== null && currency !== '360') throw err(400, 'INVALID_QRIS', `Mata uang QRIS harus IDR (360), ditemukan "${currency}".`);
  return {
    payload: s,
    tags,
    merchantName: getTag(tags, '59') || '',
    merchantCity: getTag(tags, '60') || '',
    pointOfInitiation: getTag(tags, '01') || '11',
    existingAmount: getTag(tags, '54'),
  };
}

/**
 * Convert a static QRIS payload into a dynamic one with the given amount.
 * Point-of-initiation 01 → "12"; amount inserted as tag 54 (after currency
 * tag 53); stale amount/tip tags (54–57) dropped; CRC recomputed.
 */
function toDynamic(staticPayload, amount) {
  const parsed = parseStaticQris(staticPayload);
  const amt = String(amount);
  if (!/^\d+$/.test(amt) || amt === '0' || /^0+$/.test(amt)) {
    throw err(400, 'INVALID_AMOUNT', 'Nominal harus bilangan bulat rupiah > 0.');
  }
  if (amt.length > MAX_AMOUNT_DIGITS) {
    throw err(400, 'AMOUNT_TOO_LARGE', `Nominal melebihi batas QRIS EMVCo (maksimum ${MAX_AMOUNT_DIGITS} digit / Rp9.999.999.999.999 per QRIS).`);
  }
  const amountTlv = buildTLV('54', amt);
  let body = '';
  let inserted = false;
  for (const t of parsed.tags) {
    if (t.id === '63') continue; // CRC — recomputed below
    if (['54', '55', '56', '57'].includes(t.id)) continue; // stale amount/tip/customer tags
    if (t.id === '01') { body += buildTLV('01', '12'); continue; }
    body += buildTLV(t.id, t.value);
    if (t.id === '53') { body += amountTlv; inserted = true; }
  }
  if (!inserted) {
    // No currency tag: insert amount right before country tag 58 if present, else append before CRC.
    body = body.replace(/(5802ID)$/, amountTlv + '$1');
    if (!inserted && !body.includes(amountTlv)) body += amountTlv;
  }
  const withCrcField = body + '6304';
  return withCrcField + crc16(withCrcField);
}

function maskPayload(payload) {
  const s = String(payload || '');
  if (s.length <= 16) return '••••';
  return s.slice(0, 8) + '…' + s.slice(-4);
}

module.exports = { crc16, buildTLV, parseTLV, getTag, verifyChecksum, parseStaticQris, toDynamic, maskPayload, MAX_AMOUNT_DIGITS };
