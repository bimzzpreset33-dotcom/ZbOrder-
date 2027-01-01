'use strict';
const { newId, nowISO, randomToken, err, isEmail, requireFields } = require('../util');
const sec = require('../security');
const domain = require('../domain');

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12h

function setSessionCookie(res, token) {
  const secure = process.env.ZBpay_COOKIE_SECURE === '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `zbpay_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'zbpay_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}
function createSession(store, user, req) {
  const token = randomToken(32);
  const session = {
    id: newId('ses_'), tokenHash: sec.sha256(token), userId: user.id, type: 'session',
    csrfToken: randomToken(16), ip: req.headers['x-forwarded-for']?.split(',')[0]?.trim() || '',
    userAgent: (req.headers['user-agent'] || '').slice(0, 200),
    createdAt: nowISO(), expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  };
  store.insert('sessions', session);
  return { token, session };
}
function mePayload(store, ctx) {
  const u = ctx.user;
  return {
    user: { id: u.id, email: u.email, name: u.name, role: u.role, mfaEnabled: !!u.mfaEnabled, mustChangePassword: !!u.mustChangePassword, status: u.status, createdAt: u.createdAt },
    merchant: ctx.merchant ? {
      id: ctx.merchant.id, businessName: ctx.merchant.businessName, status: ctx.merchant.status,
      verificationStatus: ctx.merchant.verificationStatus, productionStatus: ctx.merchant.productionStatus,
      category: ctx.merchant.category || '',
    } : null,
    csrfToken: ctx.session ? ctx.session.csrfToken : null,
  };
}

module.exports = function register(route) {
  route('POST', '/api/auth/register', { auth: 'none' }, async (ctx) => {
    const { store, body } = ctx;
    const rl = sec.rateLimitCheck('register:' + ctx.ip, 10, 60000);
    if (!rl.ok) throw err(429, 'RATE_LIMITED', 'Terlalu banyak percobaan registrasi. Coba lagi nanti.');
    requireFields(body, ['email', 'password', 'businessName']);
    const email = String(body.email).trim().toLowerCase();
    if (!isEmail(email)) throw err(400, 'VALIDATION_ERROR', 'Format email tidak valid.');
    if (String(body.password).length < 8) throw err(400, 'VALIDATION_ERROR', 'Password minimal 8 karakter.');
    if (store.findOne('users', (u) => u.email === email)) throw err(409, 'EMAIL_TAKEN', 'Email sudah terdaftar. Silakan login.');
    const user = store.insert('users', {
      id: newId('usr_'), email, name: String(body.name || body.businessName).slice(0, 80),
      passwordHash: sec.hashPassword(body.password), role: 'merchant', status: 'active',
      mfaEnabled: false, mfaSecretEnc: '', mustChangePassword: false, createdAt: nowISO(), lastLoginAt: null,
    });
    const merchant = store.insert('merchants', {
      id: newId('mer_'), userId: user.id, businessName: String(body.businessName).slice(0, 120),
      legalName: String(body.legalName || body.businessName).slice(0, 120), email,
      phone: String(body.phone || '').slice(0, 30), category: String(body.category || '').slice(0, 60),
      website: String(body.website || '').slice(0, 200), address: String(body.address || '').slice(0, 300),
      status: 'PENDING', verificationStatus: 'PENDING',
      productionStatus: 'NOT_REQUESTED', productionReason: '', productionDecidedBy: null, productionRequestedAt: null,
      perTxnLimit: 0, dailyLimit: 0, createdAt: nowISO(),
    });
    domain.ensureAccount(store, `merchant:${merchant.id}:available`, `Merchant ${merchant.businessName} available`, 'merchant', merchant.id);
    domain.ensureAccount(store, `merchant:${merchant.id}:paidout`, `Merchant ${merchant.businessName} paidout`, 'merchant', merchant.id);
    domain.notifyAdmins(store, { type: 'merchant.registered', title: 'Merchant baru terdaftar', message: `${merchant.businessName} (${email}) menunggu verifikasi administrator.` });
    const { token, session } = createSession(store, user, ctx.req);
    setSessionCookie(ctx.res, token);
    ctx.session = session; ctx.user = user; ctx.merchant = merchant;
    ctx.ok(mePayload(store, ctx), 201);
  });

  route('POST', '/api/auth/login', { auth: 'none' }, async (ctx) => {
    const { store, body } = ctx;
    const rl = sec.rateLimitCheck('login:' + ctx.ip, 15, 60000);
    if (!rl.ok) throw err(429, 'RATE_LIMITED', 'Terlalu banyak percobaan login. Coba lagi nanti.');
    requireFields(body, ['email', 'password']);
    const email = String(body.email).trim().toLowerCase();
    const user = store.findOne('users', (u) => u.email === email);
    if (!user || user.status !== 'active' || !sec.verifyPassword(body.password, user.passwordHash)) {
      throw err(401, 'INVALID_CREDENTIALS', 'Email atau password salah.');
    }
    // MFA challenge
    if (user.mfaEnabled) {
      if (!body.mfaToken || !body.mfaCode) {
        const challenge = randomToken(24);
        store.insert('sessions', {
          id: newId('ses_'), tokenHash: sec.sha256(challenge), userId: user.id, type: 'mfa_challenge',
          csrfToken: '', ip: ctx.ip, userAgent: '', createdAt: nowISO(),
          expiresAt: new Date(Date.now() + 5 * 60000).toISOString(),
        });
        ctx.ok({ mfaRequired: true, mfaToken: challenge });
        return;
      }
      const ch = store.findOne('sessions', (s) => s.tokenHash === sec.sha256(body.mfaToken) && s.type === 'mfa_challenge' && s.userId === user.id);
      if (!ch || ch.expiresAt < nowISO()) throw err(401, 'MFA_CHALLENGE_EXPIRED', 'Sesi MFA kedaluwarsa. Login kembali.');
      const secret = sec.decryptText(user.mfaSecretEnc, store.dir);
      if (!sec.totpVerify(secret, String(body.mfaCode))) throw err(401, 'MFA_INVALID_CODE', 'Kode MFA salah.');
      store.remove('sessions', ch.id);
    }
    store.update('users', user.id, { lastLoginAt: nowISO() });
    if (user.role === 'admin') domain.audit(store, { actorUserId: user.id, actorEmail: user.email, action: 'admin.login', target: user.id, ip: ctx.ip });
    const { token, session } = createSession(store, user, ctx.req);
    setSessionCookie(ctx.res, token);
    ctx.session = session; ctx.user = user;
    ctx.merchant = store.findOne('merchants', (m) => m.userId === user.id);
    ctx.ok(mePayload(store, ctx));
  });

  route('POST', '/api/auth/logout', { auth: 'session' }, async (ctx) => {
    if (ctx.session) ctx.store.remove('sessions', ctx.session.id);
    clearSessionCookie(ctx.res);
    ctx.ok({ loggedOut: true });
  });

  route('GET', '/api/auth/me', { auth: 'session' }, async (ctx) => ctx.ok(mePayload(ctx.store, ctx)));

  route('POST', '/api/auth/change-password', { auth: 'session' }, async (ctx) => {
    requireFields(ctx.body, ['currentPassword', 'newPassword']);
    if (String(ctx.body.newPassword).length < 8) throw err(400, 'VALIDATION_ERROR', 'Password baru minimal 8 karakter.');
    if (!sec.verifyPassword(ctx.body.currentPassword, ctx.user.passwordHash)) throw err(401, 'INVALID_CREDENTIALS', 'Password saat ini salah.');
    ctx.store.update('users', ctx.user.id, { passwordHash: sec.hashPassword(ctx.body.newPassword), mustChangePassword: false });
    // revoke other sessions
    for (const s of ctx.store.find('sessions', (x) => x.userId === ctx.user.id && x.id !== ctx.session.id)) ctx.store.remove('sessions', s.id);
    ctx.ok({ changed: true });
  });

  route('POST', '/api/auth/password-reset/request', { auth: 'none' }, async (ctx) => {
    const { store, body } = ctx;
    requireFields(body, ['email']);
    const user = store.findOne('users', (u) => u.email === String(body.email).trim().toLowerCase());
    if (user) {
      const token = randomToken(24);
      store.insert('password_resets', {
        id: newId('rst_'), userId: user.id, tokenHash: sec.sha256(token),
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(), usedAt: null, createdAt: nowISO(),
      });
      // Production: send via configured SMTP/email provider. Dev fallback logs the link server-side only.
      const resetUrl = `${domain.baseUrl(store)}/reset-password?token=${token}`;
      console.log(`[zbpay] Password reset untuk ${user.email}: ${resetUrl}`);
      domain.notify(store, { userId: user.id, type: 'security.password_reset_requested', title: 'Permintaan reset password', message: 'Sebuah tautan reset password dibuat untuk akun Anda. Jika bukan Anda, abaikan email ini.' });
    }
    // Always generic response (no account enumeration)
    ctx.ok({ sent: true, message: 'Jika email terdaftar, tautan reset telah dibuat dan dikirim melalui kanal email terkonfigurasi server.' });
  });

  route('POST', '/api/auth/password-reset/confirm', { auth: 'none' }, async (ctx) => {
    const { store, body } = ctx;
    requireFields(body, ['token', 'newPassword']);
    if (String(body.newPassword).length < 8) throw err(400, 'VALIDATION_ERROR', 'Password baru minimal 8 karakter.');
    const rec = store.findOne('password_resets', (r) => r.tokenHash === sec.sha256(body.token) && !r.usedAt);
    if (!rec || rec.expiresAt < nowISO()) throw err(400, 'TOKEN_INVALID', 'Token reset tidak valid atau kedaluwarsa.');
    store.update('password_resets', rec.id, { usedAt: nowISO() });
    store.update('users', rec.userId, { passwordHash: sec.hashPassword(body.newPassword), mustChangePassword: false });
    for (const s of store.find('sessions', (x) => x.userId === rec.userId)) store.remove('sessions', s.id);
    ctx.ok({ reset: true });
  });

  /* ----- MFA (TOTP) management ----- */
  route('POST', '/api/auth/mfa/setup', { auth: 'session' }, async (ctx) => {
    const secret = sec.totpSecret();
    // stash pending secret on user until confirmed
    ctx.store.update('users', ctx.user.id, { mfaPendingSecretEnc: sec.encryptText(secret, ctx.store.dir) });
    ctx.ok({ secret, otpauthUrl: sec.otpauthUrl(secret, ctx.user.email) });
  });
  route('POST', '/api/auth/mfa/enable', { auth: 'session' }, async (ctx) => {
    requireFields(ctx.body, ['code']);
    const pending = sec.decryptText(ctx.user.mfaPendingSecretEnc, ctx.store.dir);
    if (!pending) throw err(400, 'MFA_NOT_SETUP', 'Lakukan setup MFA terlebih dahulu.');
    if (!sec.totpVerify(pending, String(ctx.body.code))) throw err(401, 'MFA_INVALID_CODE', 'Kode salah.');
    ctx.store.update('users', ctx.user.id, { mfaEnabled: true, mfaSecretEnc: sec.encryptText(pending, ctx.store.dir), mfaPendingSecretEnc: '' });
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'security.mfa_enabled', ip: ctx.ip });
    ctx.ok({ enabled: true });
  });
  route('POST', '/api/auth/mfa/disable', { auth: 'session' }, async (ctx) => {
    requireFields(ctx.body, ['code', 'password']);
    if (!sec.verifyPassword(ctx.body.password, ctx.user.passwordHash)) throw err(401, 'INVALID_CREDENTIALS', 'Password salah.');
    const secret = sec.decryptText(ctx.user.mfaSecretEnc, ctx.store.dir);
    if (!ctx.user.mfaEnabled || !sec.totpVerify(secret, String(ctx.body.code))) throw err(401, 'MFA_INVALID_CODE', 'Kode MFA salah.');
    ctx.store.update('users', ctx.user.id, { mfaEnabled: false, mfaSecretEnc: '', mfaPendingSecretEnc: '' });
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'security.mfa_disabled', ip: ctx.ip });
    ctx.ok({ enabled: false });
  });

  /* ----- sessions (security page) ----- */
  route('GET', '/api/auth/sessions', { auth: 'session' }, async (ctx) => {
    const list = ctx.store.find('sessions', (s) => s.userId === ctx.user.id && s.type === 'session')
      .map((s) => ({ id: s.id, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, expiresAt: s.expiresAt, current: s.id === ctx.session.id }));
    ctx.ok(list);
  });
  route('DELETE', '/api/auth/sessions/:id', { auth: 'session' }, async (ctx) => {
    const s = ctx.store.byId('sessions', ctx.params.id);
    if (!s || s.userId !== ctx.user.id) throw err(404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    ctx.store.remove('sessions', s.id);
    ctx.ok({ revoked: true });
  });
};
