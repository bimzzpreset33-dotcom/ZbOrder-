'use strict';
const crypto = require('crypto');

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const err = (status, code, message) => new ApiError(status, code, message);

const newId = (prefix = '') => prefix + crypto.randomUUID();
const nowISO = () => new Date().toISOString();
const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('hex');
const shortRandom = (n = 8) => crypto.randomBytes(n).toString('hex');

function newTransactionId() {
  const ts = Date.now().toString(36).toUpperCase();
  return `ZBP-${ts}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

function requireFields(body, fields) {
  for (const f of fields) {
    const v = body ? body[f] : undefined;
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
      throw err(400, 'VALIDATION_ERROR', `Field wajib diisi: ${f}`);
    }
  }
}

function toIntAmount(v, field = 'amount') {
  // Money is integer rupiah — never floats.
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n)) {
    throw err(400, 'VALIDATION_ERROR', `${field} harus berupa bilangan bulat (rupiah).`);
  }
  return n;
}

function pagination(query) {
  const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(query.limit || '50', 10) || 50));
  return { page, limit, offset: (page - 1) * limit };
}
function paginate(list, query) {
  const { page, limit, offset } = pagination(query);
  const total = list.length;
  return { items: list.slice(offset, offset + limit), page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function parseList(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

module.exports = { ApiError, err, newId, nowISO, randomToken, shortRandom, newTransactionId, isEmail, requireFields, toIntAmount, pagination, paginate, escapeHtml, parseList };
