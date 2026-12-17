'use strict';

const crypto = require('node:crypto');

const CHANNELS = ['whatsapp', 'telegram'];
const PLATFORM_SCOPE = 'platform';

function defaultMode(channel) {
  return channel === 'whatsapp' ? 'webhook' : 'polling';
}

function emptyConfig(channel) {
  if (channel === 'whatsapp') {
    return {
      verifyToken: '',
      accessToken: '',
      phoneNumberId: '',
      appSecret: '',
      apiVersion: 'v21.0',
      dryRun: false
    };
  }
  if (channel === 'telegram') {
    return { token: '', webhookSecret: '', dryRun: false };
  }
  throw new Error('Canal inválido');
}

function emptyPlatformConfig(channel) {
  if (channel === 'whatsapp') {
    return Object.assign(emptyConfig('whatsapp'), { publicPhone: '' });
  }
  if (channel === 'telegram') {
    return Object.assign(emptyConfig('telegram'), { botUsername: '' });
  }
  throw new Error('Canal inválido');
}

function normalizeChannel(channel) {
  return channel === 'whatsapp' || channel === 'telegram' ? channel : null;
}

function getKey(encryptionKey) {
  if (!encryptionKey) throw new Error('Falta APP_ENCRYPTION_KEY para cifrar las credenciales de canales');
  return crypto.createHash('sha256').update(String(encryptionKey)).digest();
}

function encryptConfig(encryptionKey, companyId, channel, config) {
  const key = getKey(encryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('tlapo:' + companyId + ':' + channel));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(config || emptyConfig(channel)), 'utf8'),
    cipher.final()
  ]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url')
  ].join(':');
}

function decryptConfig(encryptionKey, companyId, channel, value) {
  if (!value) return emptyConfig(channel);
  const parts = String(value).split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Formato de configuración cifrada inválido');
  const key = getKey(encryptionKey);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64url'));
  decipher.setAAD(Buffer.from('tlapo:' + companyId + ':' + channel));
  decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(parts[3], 'base64url')),
    decipher.final()
  ]).toString('utf8');
  return Object.assign(emptyConfig(channel), JSON.parse(plain));
}

function requiredKeys(channel, mode) {
  if (channel === 'whatsapp') {
    return ['verifyToken', 'appSecret', 'accessToken', 'phoneNumberId'];
  }
  if (channel === 'telegram') {
    return mode === 'webhook' ? ['token', 'webhookSecret'] : ['token'];
  }
  return [];
}

function missingEnvNames(channel, config, mode) {
  const missing = [];
  if (channel === 'whatsapp') {
    if (!config.verifyToken) missing.push('WHATSAPP_VERIFY_TOKEN');
    if (!config.appSecret) missing.push('WHATSAPP_APP_SECRET');
    if (!config.accessToken) missing.push('WHATSAPP_ACCESS_TOKEN');
    if (!config.phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
  } else if (channel === 'telegram') {
    if (!config.token) missing.push('TELEGRAM_BOT_TOKEN');
    if (mode === 'webhook' && !config.webhookSecret) missing.push('TELEGRAM_WEBHOOK_SECRET');
  }
  return missing;
}

function presence(channel, config) {
  if (channel === 'whatsapp') {
    return {
      verifyToken: !!config.verifyToken,
      appSecret: !!config.appSecret,
      accessToken: !!config.accessToken,
      phoneNumberId: !!config.phoneNumberId
    };
  }
  if (channel === 'telegram') {
    return {
      token: !!config.token,
      webhookSecret: !!config.webhookSecret
    };
  }
  return {};
}

async function readCompanyChannel(db, companyId, channel, options = {}) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  const row = await db.prepare('SELECT * FROM company_channels WHERE company_id = ? AND channel = ?').get(companyId, normalized);
  const mode = normalized === 'whatsapp' ? 'webhook' : (row && row.mode === 'webhook' ? 'webhook' : 'polling');
  let config = emptyConfig(normalized);
  let configError = null;
  if (row && row.config_encrypted) {
    try {
      config = decryptConfig(options.encryptionKey, companyId, normalized, row.config_encrypted);
    } catch (error) {
      config = emptyConfig(normalized);
      configError = error.message;
    }
  }
  return {
    channel: normalized,
    row,
    enabled: row ? !!row.enabled : true,
    mode,
    config,
    configError,
    configUpdatedAt: row ? row.config_updated_at || null : null,
    source: row && row.credential_source === 'platform' ? 'platform' : 'company'
  };
}

async function readPlatformChannel(db, channel, options = {}) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  const row = await db.prepare('SELECT * FROM platform_channels WHERE channel = ?').get(normalized);
  const mode = normalized === 'whatsapp' ? 'webhook' : (row && row.mode === 'webhook' ? 'webhook' : 'polling');
  let config = emptyPlatformConfig(normalized);
  let configError = null;
  if (row && row.config_encrypted) {
    try {
      const stored = decryptConfig(options.encryptionKey, PLATFORM_SCOPE, normalized, row.config_encrypted);
      config = Object.assign(emptyPlatformConfig(normalized), stored);
    } catch (error) {
      config = emptyPlatformConfig(normalized);
      configError = error.message;
    }
  }
  return {
    channel: normalized,
    row,
    enabled: true,
    mode,
    config,
    configError,
    configUpdatedAt: row ? row.config_updated_at || null : null,
    source: 'platform'
  };
}

async function readChannel(db, companyId, channel, options = {}) {
  const own = await readCompanyChannel(db, companyId, channel, options);
  if (own.source !== 'platform') return own;
  const shared = await readPlatformChannel(db, channel, options);
  return {
    channel: own.channel,
    row: own.row,
    enabled: own.enabled,
    mode: shared.mode,
    config: shared.config,
    configError: shared.configError,
    configUpdatedAt: shared.configUpdatedAt,
    source: 'platform'
  };
}

function buildStatus(read) {
  const missing = read.configError ? missingEnvNames(read.channel, emptyConfig(read.channel), read.mode) : missingEnvNames(read.channel, read.config, read.mode);
  const status = {
    enabled: read.enabled,
    configured: !read.configError && missing.length === 0,
    missing,
    dryRun: !!read.config.dryRun,
    mode: read.mode,
    present: presence(read.channel, read.config),
    configError: read.configError || undefined,
    source: read.source || 'company'
  };
  if (read.channel === 'telegram' && read.source === 'platform') status.botUsername = read.config.botUsername || '';
  if (read.channel === 'whatsapp' && read.source === 'platform') status.publicPhone = read.config.publicPhone || '';
  return status;
}

async function getChannelStatus(db, companyId, channel, options = {}) {
  const read = await readChannel(db, companyId, channel, options);
  return buildStatus(read);
}

async function listChannelStatuses(db, companyId, options = {}) {
  const channels = {};
  for (const channel of CHANNELS) {
    channels[channel] = await getChannelStatus(db, companyId, channel, options);
  }
  return channels;
}

async function getChannelRuntime(db, companyId, channel, options = {}) {
  const read = await readChannel(db, companyId, channel, options);
  const status = buildStatus(read);
  return Object.assign(
    {
      channel: read.channel,
      mode: read.mode,
      enabled: status.enabled,
      configured: status.configured,
      missing: status.missing,
      configError: status.configError || null,
      dryRun: status.dryRun,
      source: read.source
    },
    read.config,
    {
      send: typeof options.send === 'function' ? options.send : null
    }
  );
}

async function getChannelConfigForAdmin(db, companyId, channel, options = {}) {
  // Metadatos para el panel de plataforma; nunca devuelve secretos.
  const read = await readChannel(db, companyId, channel, options);
  const status = buildStatus(read);
  return {
    channel: read.channel,
    enabled: status.enabled,
    configured: status.configured,
    missing: status.missing,
    mode: read.mode,
    dryRun: status.dryRun,
    present: status.present,
    configUpdatedAt: read.configUpdatedAt,
    configError: status.configError || null,
    source: read.source
  };
}

async function getPlatformChannelStatus(db, channel, options = {}) {
  const read = await readPlatformChannel(db, channel, options);
  return Object.assign({ channel: read.channel }, buildStatus(read));
}

async function getPlatformChannelRuntime(db, channel, options = {}) {
  const read = await readPlatformChannel(db, channel, options);
  const status = buildStatus(read);
  return Object.assign(
    {
      channel: read.channel,
      mode: read.mode,
      enabled: status.enabled,
      configured: status.configured,
      missing: status.missing,
      configError: status.configError || null,
      dryRun: status.dryRun,
      source: 'platform'
    },
    read.config,
    {
      send: typeof options.send === 'function' ? options.send : null
    }
  );
}

async function ensureCompanyChannels(db, companyId) {
  for (const channel of CHANNELS) {
    await db.prepare(
      'INSERT INTO company_channels (company_id, channel, enabled, mode) VALUES (?,?,?,?) ON CONFLICT (company_id, channel) DO NOTHING'
    ).run(companyId, channel, 1, defaultMode(channel));
  }
}

async function setChannelEnabled(db, companyId, channel, enabled) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  await db.prepare(
    'INSERT INTO company_channels (company_id, channel, enabled, mode) VALUES (?,?,?,?) ON CONFLICT (company_id, channel) DO UPDATE SET enabled = excluded.enabled'
  ).run(companyId, normalized, enabled ? 1 : 0, defaultMode(normalized));
}

function cleanString(value, max = 4096) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

async function setChannelConfig(db, companyId, channel, patch, options = {}) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  if (!patch || typeof patch !== 'object') throw new Error('Configuración de canal inválida');
  if (!options.encryptionKey) throw new Error('Falta APP_ENCRYPTION_KEY para guardar credenciales de canales');

  const current = await readCompanyChannel(db, companyId, normalized, options);
  const next = Object.assign({}, current.config);

  if (patch.config && typeof patch.config === 'object') {
    if (normalized === 'whatsapp') {
      for (const key of ['verifyToken', 'accessToken', 'phoneNumberId', 'appSecret']) {
        if (Object.prototype.hasOwnProperty.call(patch.config, key)) next[key] = cleanString(patch.config[key]);
      }
      if (Object.prototype.hasOwnProperty.call(patch.config, 'apiVersion')) {
        const apiVersion = cleanString(patch.config.apiVersion, 16);
        if (apiVersion && !/^v\d+\.\d+$/.test(apiVersion)) throw new Error('WHATSAPP_API_VERSION inválido');
        next.apiVersion = apiVersion || 'v21.0';
      }
    } else {
      for (const key of ['token', 'webhookSecret']) {
        if (Object.prototype.hasOwnProperty.call(patch.config, key)) next[key] = cleanString(patch.config[key]);
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch.config, 'dryRun')) {
      if (typeof patch.config.dryRun !== 'boolean') throw new Error('dryRun debe ser verdadero o falso');
      next.dryRun = patch.config.dryRun;
    }
  }

  let mode = normalized === 'whatsapp' ? 'webhook' : current.mode;
  if (normalized === 'telegram' && patch.mode !== undefined) {
    if (patch.mode !== 'polling' && patch.mode !== 'webhook') throw new Error('El modo de Telegram debe ser polling o webhook');
    mode = patch.mode;
  }

  let enabled = current.enabled;
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== 'boolean') throw new Error('enabled debe ser verdadero o falso');
    enabled = patch.enabled;
  }

  const encrypted = encryptConfig(options.encryptionKey, companyId, normalized, next);
  await db.prepare(`
    INSERT INTO company_channels (company_id, channel, enabled, mode, config_encrypted, config_updated_at, updated_by)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT (company_id, channel) DO UPDATE SET
      enabled = excluded.enabled,
      mode = excluded.mode,
      config_encrypted = excluded.config_encrypted,
      config_updated_at = excluded.config_updated_at,
      updated_by = excluded.updated_by
  `).run(
    companyId, normalized, enabled ? 1 : 0, mode, encrypted, Date.now(),
    options.platformAdminId || null
  );

  return getChannelStatus(db, companyId, normalized, options);
}

async function setChannelSource(db, companyId, channel, source) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  if (source !== 'company' && source !== 'platform') {
    throw new Error('El origen del canal debe ser company o platform');
  }
  await db.prepare(`
    INSERT INTO company_channels (company_id, channel, enabled, mode, credential_source)
    VALUES (?,?,?,?,?)
    ON CONFLICT (company_id, channel) DO UPDATE SET credential_source = excluded.credential_source
  `).run(companyId, normalized, 1, defaultMode(normalized), source);
  if (source === 'company') {
    await db.prepare('DELETE FROM channel_links WHERE company_id = ? AND channel = ?').run(companyId, normalized);
  }
}

async function getChannelSource(db, companyId, channel) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  const row = await db.prepare(
    'SELECT credential_source FROM company_channels WHERE company_id = ? AND channel = ?'
  ).get(companyId, normalized);
  return row && row.credential_source === 'platform' ? 'platform' : 'company';
}

async function setPlatformChannelConfig(db, channel, patch, options = {}) {
  const normalized = normalizeChannel(channel);
  if (!normalized) throw new Error('Canal inválido');
  if (!patch || typeof patch !== 'object') throw new Error('Configuración de canal inválida');
  if (!options.encryptionKey) throw new Error('Falta APP_ENCRYPTION_KEY para guardar credenciales de canales');

  const current = await readPlatformChannel(db, normalized, options);
  const next = Object.assign({}, current.config);

  if (patch.config && typeof patch.config === 'object') {
    if (normalized === 'whatsapp') {
      for (const key of ['verifyToken', 'accessToken', 'phoneNumberId', 'appSecret', 'publicPhone']) {
        if (Object.prototype.hasOwnProperty.call(patch.config, key)) next[key] = cleanString(patch.config[key]);
      }
      if (Object.prototype.hasOwnProperty.call(patch.config, 'apiVersion')) {
        const apiVersion = cleanString(patch.config.apiVersion, 16);
        if (apiVersion && !/^v\d+\.\d+$/.test(apiVersion)) throw new Error('WHATSAPP_API_VERSION inválido');
        next.apiVersion = apiVersion || 'v21.0';
      }
    } else {
      for (const key of ['token', 'webhookSecret', 'botUsername']) {
        if (Object.prototype.hasOwnProperty.call(patch.config, key)) {
          let value = cleanString(patch.config[key]);
          if (key === 'botUsername') {
            value = value.replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '').replace(/\/$/, '');
          }
          next[key] = value;
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch.config, 'dryRun')) {
      if (typeof patch.config.dryRun !== 'boolean') throw new Error('dryRun debe ser verdadero o falso');
      next.dryRun = patch.config.dryRun;
    }
  }

  let mode = normalized === 'whatsapp' ? 'webhook' : current.mode;
  if (normalized === 'telegram' && patch.mode !== undefined) {
    if (patch.mode !== 'polling' && patch.mode !== 'webhook') throw new Error('El modo de Telegram debe ser polling o webhook');
    mode = patch.mode;
  }

  const encrypted = encryptConfig(options.encryptionKey, PLATFORM_SCOPE, normalized, next);
  await db.prepare(`
    INSERT INTO platform_channels (channel, mode, config_encrypted, config_updated_at, updated_by)
    VALUES (?,?,?,?,?)
    ON CONFLICT (channel) DO UPDATE SET
      mode = excluded.mode,
      config_encrypted = excluded.config_encrypted,
      config_updated_at = excluded.config_updated_at,
      updated_by = excluded.updated_by
  `).run(
    normalized, mode, encrypted, Date.now(),
    options.platformAdminId || null
  );

  return getPlatformChannelStatus(db, normalized, options);
}

async function listTelegramPollers(db, options = {}) {
  const rows = await db.prepare(`
    SELECT c.id AS company_id, c.slug, c.name, c.timezone, c.country, c.active,
           cc.enabled, cc.mode, cc.config_encrypted
    FROM company_channels cc
    JOIN companies c ON c.id = cc.company_id
    WHERE cc.channel = 'telegram' AND cc.mode = 'polling' AND cc.credential_source = 'company'
      AND cc.config_encrypted IS NOT NULL AND c.active = 1
    ORDER BY c.id
  `).all();
  const result = [];
  for (const row of rows) {
    let config;
    try {
      config = decryptConfig(options.encryptionKey, row.company_id, 'telegram', row.config_encrypted);
    } catch (error) {
      console.error('[telegram] no se pudo leer la configuración de la empresa ' + row.slug + ': ' + error.message);
      continue;
    }
    if (!config.token) continue;
    result.push({
      companyId: row.company_id,
      slug: row.slug,
      name: row.name,
      timezone: row.timezone,
      country: row.country,
      enabled: !!row.enabled,
      mode: 'polling',
      config: Object.assign({}, config, {
        mode: 'polling',
        send: typeof options.send === 'function' ? options.send : null
      })
    });
  }
  return result;
}

module.exports = {
  CHANNELS,
  defaultMode,
  emptyConfig,
  emptyPlatformConfig,
  encryptConfig,
  decryptConfig,
  getChannelStatus,
  listChannelStatuses,
  getChannelRuntime,
  getChannelConfigForAdmin,
  getPlatformChannelStatus,
  getPlatformChannelRuntime,
  ensureCompanyChannels,
  setChannelEnabled,
  setChannelConfig,
  setChannelSource,
  getChannelSource,
  setPlatformChannelConfig,
  listTelegramPollers
};
