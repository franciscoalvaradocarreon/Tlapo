'use strict';

const crypto = require('node:crypto');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(secret), salt, KEY_LENGTH, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

function verifySecret(secret, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    const derived = crypto.scryptSync(String(secret), salt, expected.length, { N, r, p });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

function deriveSecretAsync(secret, salt, keyLength, N, r, p) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(secret), salt, keyLength, { N, r, p }, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

async function verifySecretAsync(secret, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    const derived = await deriveSecretAsync(secret, salt, expected.length, N, r, p);
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

const DUMMY_HASH = hashSecret('reloj-checador-dummy-secret');

function verifyDummy(secret) {
  verifySecret(secret, DUMMY_HASH);
  return false;
}

async function verifyDummyAsync(secret) {
  await verifySecretAsync(secret, DUMMY_HASH);
  return false;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

async function createSession(db, { userType, userId, companyId, ttlMs, ip, userAgent }) {
  const token = randomToken(32);
  const now = Date.now();
  await db.prepare(
    'INSERT INTO sessions (token_hash, company_id, user_type, user_id, created_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?,?,?)'
  ).run(hashToken(token), companyId, userType, userId, now, now + ttlMs, ip || null, userAgent || null);
  return token;
}

async function findSession(db, token, companyId) {
  if (!token) return null;
  const row = await db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND company_id = ?').get(hashToken(token), companyId);
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash);
    return null;
  }
  return row;
}

async function destroySession(db, token) {
  if (!token) return;
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

async function cleanupSessions(db) {
  const now = Date.now();
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  await db.prepare('DELETE FROM platform_sessions WHERE expires_at <= ?').run(now);
  await db.prepare('DELETE FROM platform_login_challenges WHERE expires_at <= ?').run(now);
}

async function createPlatformSession(db, { userId, ttlMs, ip, userAgent }) {
  const token = randomToken(32);
  const now = Date.now();
  await db.prepare(
    'INSERT INTO platform_sessions (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?)'
  ).run(hashToken(token), userId, now, now + ttlMs, ip || null, userAgent || null);
  return token;
}

async function findPlatformSession(db, token) {
  if (!token) return null;
  const row = await db.prepare('SELECT * FROM platform_sessions WHERE token_hash = ?').get(hashToken(token));
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    await db.prepare('DELETE FROM platform_sessions WHERE token_hash = ?').run(row.token_hash);
    return null;
  }
  return row;
}

async function destroyPlatformSession(db, token) {
  if (!token) return;
  await db.prepare('DELETE FROM platform_sessions WHERE token_hash = ?').run(hashToken(token));
}

async function createPlatformLoginChallenge(db, { userId, ttlMs, ip, userAgent }) {
  const token = randomToken(32);
  const now = Date.now();
  const expiresAt = now + (ttlMs || 5 * 60000);
  await db.prepare(
    'INSERT INTO platform_login_challenges (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?)'
  ).run(hashToken(token), userId, now, expiresAt, ip || null, userAgent || null);
  return { token, expiresAt };
}

async function findPlatformLoginChallenge(db, token) {
  if (!token) return null;
  const row = await db.prepare('SELECT * FROM platform_login_challenges WHERE token_hash = ?').get(hashToken(token));
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    await db.prepare('DELETE FROM platform_login_challenges WHERE token_hash = ?').run(row.token_hash);
    return null;
  }
  return row;
}

async function destroyPlatformLoginChallenge(db, token) {
  if (!token) return;
  await db.prepare('DELETE FROM platform_login_challenges WHERE token_hash = ?').run(hashToken(token));
}

async function incrementPlatformLoginChallengeAttempts(db, tokenHash) {
  const result = await db.prepare(
    'UPDATE platform_login_challenges SET attempts = attempts + 1 WHERE token_hash = ? RETURNING attempts'
  ).run(tokenHash);
  return result.rows && result.rows[0] ? Number(result.rows[0].attempts) : 0;
}

async function destroyPlatformLoginChallengesForUser(db, userId) {
  if (!userId) return;
  await db.prepare('DELETE FROM platform_login_challenges WHERE user_id = ?').run(userId);
}

async function destroyPlatformSessionsForUser(db, userId, exceptTokenHash) {
  if (!userId) return;
  if (exceptTokenHash) {
    await db.prepare('DELETE FROM platform_sessions WHERE user_id = ? AND token_hash <> ?').run(userId, exceptTokenHash);
  } else {
    await db.prepare('DELETE FROM platform_sessions WHERE user_id = ?').run(userId);
  }
}

async function destroySessionsForUser(db, { companyId, userType, userId, exceptTokenHash }) {
  if (!companyId || !userType || !userId) return;
  if (exceptTokenHash) {
    await db.prepare(
      'DELETE FROM sessions WHERE company_id = ? AND user_type = ? AND user_id = ? AND token_hash <> ?'
    ).run(companyId, userType, userId, exceptTokenHash);
  } else {
    await db.prepare(
      'DELETE FROM sessions WHERE company_id = ? AND user_type = ? AND user_id = ?'
    ).run(companyId, userType, userId);
  }
}

async function destroyCompanySessions(db, companyId) {
  if (!companyId) return;
  await db.prepare('DELETE FROM sessions WHERE company_id = ?').run(companyId);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const chunk of header.split(';')) {
    const idx = chunk.indexOf('=');
    if (idx < 0) continue;
    const name = chunk.slice(0, idx).trim();
    let value = chunk.slice(idx + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (!name) continue;
    try { out[name] = decodeURIComponent(value); } catch (_) { out[name] = value; }
  }
  return out;
}

function serializeCookie(name, value, opts = {}) {
  let cookie = `${name}=${encodeURIComponent(value)}; Path=${opts.path || '/'}`;
  if (opts.maxAge !== undefined) cookie += `; Max-Age=${Math.floor(opts.maxAge)}`;
  if (opts.httpOnly !== false) cookie += '; HttpOnly';
  cookie += `; SameSite=${opts.sameSite || 'Lax'}`;
  if (opts.secure) cookie += '; Secure';
  return cookie;
}

module.exports = {
  hashSecret,
  verifySecret,
  verifyDummy,
  verifySecretAsync,
  verifyDummyAsync,
  hashToken,
  sha256Hex,
  randomToken,
  createSession,
  findSession,
  destroySession,
  cleanupSessions,
  createPlatformSession,
  findPlatformSession,
  destroyPlatformSession,
  createPlatformLoginChallenge,
  findPlatformLoginChallenge,
  destroyPlatformLoginChallenge,
  incrementPlatformLoginChallengeAttempts,
  destroyPlatformLoginChallengesForUser,
  destroyPlatformSessionsForUser,
  destroySessionsForUser,
  destroyCompanySessions,
  parseCookies,
  serializeCookie
};
