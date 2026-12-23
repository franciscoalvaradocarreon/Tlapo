'use strict';

const crypto = require('node:crypto');

const TOKEN_TTL_MS = 10 * 60 * 1000;

function normalizeChannel(channel) {
  return channel === 'whatsapp' || channel === 'telegram' ? channel : null;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function generateToken() {
  return crypto.randomBytes(24).toString('base64url');
}

async function issueToken(db, options) {
  const { channel, companyId, employeeId, now = Date.now(), ttlMs = TOKEN_TTL_MS } = options || {};
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  if (!companyId || !employeeId) throw new Error('Empleado inválido');
  const token = generateToken();
  const expiresAt = now + ttlMs;
  await db.tx(async (tx) => {
    await tx.prepare(
      'DELETE FROM channel_link_tokens WHERE channel = ? AND company_id = ? AND employee_id = ? AND used_at IS NULL'
    ).run(normalized, companyId, employeeId);
    await tx.prepare(
      'INSERT INTO channel_link_tokens (token_hash, channel, company_id, employee_id, created_at, expires_at) VALUES (?,?,?,?,?,?)'
    ).run(hashToken(token), normalized, companyId, employeeId, now, expiresAt);
  });
  return { token, expiresAt };
}

async function consumeToken(db, options) {
  const { channel, token, externalId, now = Date.now() } = options || {};
  const normalized = normalizeChannel(channel);
  if (!normalized) return { ok: false, error: 'invalid_channel' };
  if (!token || !externalId) return { ok: false, error: 'invalid' };
  const tokenHash = hashToken(token);
  const result = await db.tx(async (tx) => {
    const row = await tx.prepare(`
      SELECT t.*, e.name AS employee_name, e.active AS employee_active,
             c.name AS company_name, c.slug, c.timezone, c.country, c.active AS company_active,
             cc.credential_source, cc.enabled AS channel_enabled
      FROM channel_link_tokens t
      JOIN employees e ON e.company_id = t.company_id AND e.id = t.employee_id
      JOIN companies c ON c.id = t.company_id
      LEFT JOIN company_channels cc ON cc.company_id = t.company_id AND cc.channel = t.channel
      WHERE t.token_hash = ? AND t.channel = ?
    `).get(tokenHash, normalized);
    if (!row) return { ok: false, error: 'invalid_token' };
    if (row.used_at) return { ok: false, error: 'used' };
    if (row.expires_at <= now) return { ok: false, error: 'expired' };
    if (!row.employee_active) return { ok: false, error: 'employee_inactive' };
    if (!row.company_active) return { ok: false, error: 'company_inactive' };
    if (row.credential_source !== 'platform') return { ok: false, error: 'channel_not_shared' };

    const marked = await tx.prepare(
      'UPDATE channel_link_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?'
    ).run(now, tokenHash, now);
    if (!marked.changes) return { ok: false, error: 'used' };

    if (normalized === 'telegram') {
      await tx.prepare(
        'DELETE FROM telegram_links WHERE company_id = ? AND (chat_id = ? OR employee_id = ?)'
      ).run(row.company_id, externalId, row.employee_id);
      await tx.prepare(
        'INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)'
      ).run(row.company_id, externalId, row.employee_id, now);
    }

    await tx.prepare(
      'UPDATE channel_links SET active = 0 WHERE channel = ? AND external_id = ?'
    ).run(normalized, externalId);
    await tx.prepare(`
      INSERT INTO channel_links (channel, external_id, company_id, employee_id, active, linked_at, last_used_at)
      VALUES (?,?,?,?,1,?,?)
      ON CONFLICT (channel, external_id, company_id) DO UPDATE SET
        employee_id = excluded.employee_id,
        active = 1,
        linked_at = excluded.linked_at,
        last_used_at = excluded.last_used_at
    `).run(normalized, externalId, row.company_id, row.employee_id, now, now);

    return {
      ok: true,
      companyId: row.company_id,
      employeeId: row.employee_id,
      employeeName: row.employee_name,
      companyName: row.company_name,
      companySlug: row.slug,
      timezone: row.timezone,
      country: row.country,
      channelEnabled: row.channel_enabled === null ? true : !!row.channel_enabled
    };
  });
  return result;
}

async function getActiveContext(db, channel, externalId) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  return db.prepare(`
    SELECT l.channel, l.external_id, l.company_id, l.employee_id, l.active, l.linked_at,
           c.name AS company_name, c.slug, c.timezone, c.country, c.active AS company_active,
           e.name AS employee_name, e.active AS employee_active,
           cc.credential_source, cc.enabled AS channel_enabled
    FROM channel_links l
    JOIN companies c ON c.id = l.company_id
    JOIN employees e ON e.company_id = l.company_id AND e.id = l.employee_id
    LEFT JOIN company_channels cc ON cc.company_id = l.company_id AND cc.channel = l.channel
    WHERE l.channel = ? AND l.external_id = ? AND l.active = 1
  `).get(normalized, externalId);
}

async function listEmployeeLinks(db, options) {
  const { companyId, employeeId, channel } = options || {};
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  const row = await db.prepare(
    'SELECT * FROM channel_links WHERE company_id = ? AND employee_id = ? AND channel = ? ORDER BY active DESC, linked_at DESC LIMIT 1'
  ).get(companyId, employeeId, normalized);
  return row || null;
}

async function cleanupExpiredTokens(db, now = Date.now()) {
  await db.prepare('DELETE FROM channel_link_tokens WHERE expires_at < ?').run(now);
}

async function revokeEmployeeLinks(db, options) {
  const { companyId, employeeId } = options || {};
  if (!companyId || !employeeId) throw new Error('Empleado inválido');
  return db.tx(async (tx) => {
    const tokens = await tx.prepare(
      'DELETE FROM channel_link_tokens WHERE company_id = ? AND employee_id = ? RETURNING token_hash'
    ).all(companyId, employeeId);
    const channelLinks = await tx.prepare(
      'DELETE FROM channel_links WHERE company_id = ? AND employee_id = ? RETURNING channel'
    ).all(companyId, employeeId);
    const telegramLinks = await tx.prepare(
      'DELETE FROM telegram_links WHERE company_id = ? AND employee_id = ? RETURNING chat_id'
    ).all(companyId, employeeId);
    return {
      channelLinks: channelLinks.length,
      telegramLinks: telegramLinks.length,
      tokens: tokens.length
    };
  });
}

module.exports = {
  TOKEN_TTL_MS,
  hashToken,
  generateToken,
  issueToken,
  consumeToken,
  getActiveContext,
  listEmployeeLinks,
  cleanupExpiredTokens,
  revokeEmployeeLinks
};
