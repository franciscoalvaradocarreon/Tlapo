'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createDatabase, ensureSchema } = require('./db');
const auth = require('./auth');
const time = require('./time');
const validators = require('./validators');
const domain = require('./domain');
const workday = require('./workday');
const shiftModel = require('./shifts');
const formalExport = require('./formal_export');
const integrity = require('./integrity');
const geo = require('./geo');
const whatsapp = require('./whatsapp');
const telegram = require('./telegram');
const channels = require('./channels');
const channelLinking = require('./channel_linking');
const sharedChannels = require('./shared_channels');
const secrets = require('./secrets');
const totp = require('./totp');
const mail = require('./mail');
const markdown = require('./markdown');
const { createLimiter } = require('./rateLimit');

const PLATFORM_LOGIN_CHALLENGE_TTL_MS = 5 * 60000;
const PLATFORM_LOGIN_CHALLENGE_MAX_ATTEMPTS = 5;
const PLATFORM_RECOVERY_CODE_COUNT = 8;
const TELEGRAM_BROADCAST_MAX_LENGTH = 3000;
const TELEGRAM_BROADCAST_CAPTION_MAX_LENGTH = 1024;
const TELEGRAM_BROADCAST_BODY_LIMIT = 8 * 1024 * 1024;
const TELEGRAM_BROADCAST_INTERVAL_MS = 35;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf'
};

  const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const RESERVED_SLUGS = new Set(['admin', 'www', 'api', 'platform', 'app', 'kiosk', 'assets', 'webhooks', 'static', 'favicon']);
const ADMIN_USERNAME_RE = /^[A-Za-z0-9._-]{3,32}$/;
const COMPANY_CACHE_TTL_MS = 30_000;

class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra || null;
  }
}

function compilePattern(pattern) {
  const source = pattern.replace(/:[A-Za-z]+/g, (token) => '(?<' + token.slice(1) + '>[^/]+)');
  return new RegExp('^' + source + '$');
}

function generatePassword() {
  const sets = [
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    'abcdefghijkmnopqrstuvwxyz',
    '23456789',
    '!@#$%+-_'
  ];
  const all = sets.join('');
  const chars = sets.map((set) => set[crypto.randomInt(set.length)]);
  while (chars.length < 20) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function normalizeHostHeader(raw) {
  let host = String(raw || '').trim().toLowerCase();
  if (!host) return '';
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end < 0) return '';
    host = host.slice(1, end);
  } else {
    host = host.replace(/:\d+$/, '');
  }
  host = host.replace(/\.$/, '');
  if (!host || /\s/.test(host)) return '';
  return host;
}

function isValidSlug(slug) {
  return typeof slug === 'string' && SLUG_RE.test(slug) && !RESERVED_SLUGS.has(slug);
}

function isValidTimezone(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch (_) {
    return false;
  }
}

function resolveConfig(options) {
  const env = process.env;
  const wa = options.whatsapp || {};
  const tg = options.telegram || {};
  const baseDomain = String(options.baseDomain ?? env.BASE_DOMAIN ?? 'localhost').trim().toLowerCase().replace(/\.$/, '');
  return {
    port: Number(options.port ?? env.PORT ?? 3000),
    host: options.host ?? env.HOST ?? '127.0.0.1',
    publicDir: options.publicDir ?? path.join(__dirname, '..', 'public'),
    databaseUrl: options.databaseUrl ?? env.DATABASE_URL ?? '',
    dbSchema: options.dbSchema ?? env.DB_SCHEMA ?? 'public',
    baseDomain: baseDomain,
    platformHost: String(options.platformHost ?? env.PLATFORM_HOST ?? '').trim().toLowerCase() || null,
    domainCheckHost: String(options.domainCheckHost ?? env.DOMAIN_CHECK_HOST ?? '').trim().toLowerCase() || null,
    platformAdminUsername: options.platformAdminUsername ?? env.PLATFORM_ADMIN_USERNAME ?? 'superadmin',
    platformAdminPassword: options.platformAdminPassword ?? env.PLATFORM_ADMIN_PASSWORD ?? null,
    encryptionKey: options.encryptionKey ?? env.APP_ENCRYPTION_KEY ?? '',
    tz: options.tz ?? env.APP_TZ ?? 'America/Mexico_City',
    country: options.country ?? env.APP_COUNTRY ?? 'MX',
    sessionAdminHours: Number(options.sessionAdminHours ?? env.SESSION_ADMIN_HOURS ?? 8),
    sessionEmployeeDays: Number(options.sessionEmployeeDays ?? env.SESSION_EMPLOYEE_DAYS ?? 30),
    sessionPlatformHours: Number(options.sessionPlatformHours ?? env.SESSION_PLATFORM_HOURS ?? 8),
    cookieSecure: options.cookieSecure ?? (env.COOKIE_SECURE === '1' ? true : env.COOKIE_SECURE === '0' ? false : 'auto'),
    trustProxy: options.trustProxy ?? env.TRUST_PROXY === '1',
    backdateDays: Number(options.backdateDays ?? env.ADMIN_BACKDATE_DAYS ?? 90),
    authMaxFailures: Number(options.authMaxFailures ?? env.AUTH_MAX_FAILURES ?? 10),
    authWindowMinutes: Number(options.authWindowMinutes ?? env.AUTH_WINDOW_MINUTES ?? 15),
    passwordResetMinutes: Number(options.passwordResetMinutes ?? env.PASSWORD_RESET_MINUTES ?? 30),
    smtpHost: String(options.smtpHost ?? env.SMTP_HOST ?? '').trim(),
    smtpPort: Number(options.smtpPort ?? env.SMTP_PORT ?? 587),
    smtpUsername: String(options.smtpUsername ?? env.SMTP_USERNAME ?? env.SMTP_USER ?? '').trim(),
    smtpPassword: String(options.smtpPassword ?? env.SMTP_PASSWORD ?? env.SMTP_PASS ?? ''),
    smtpFrom: String(options.smtpFrom ?? env.SMTP_FROM ?? env.MAIL_FROM ?? '').trim(),
    smtpSecure: options.smtpSecure ?? (env.SMTP_SECURE === '1' || env.SMTP_SECURE === 'true'),
    smtpStarttls: options.smtpStarttls ?? (env.SMTP_STARTTLS === undefined
      ? true
      : (env.SMTP_STARTTLS === '1' || env.SMTP_STARTTLS === 'true')),
    now: typeof options.now === 'function' ? options.now : () => Date.now(),
    enableTelegramPolling: options.enableTelegramPolling !== false,
    whatsappSend: typeof wa.send === 'function' ? wa.send : null,
    telegramSend: typeof tg.send === 'function' ? tg.send : null
  };
}

async function ensurePlatformAdmin(db, config) {
  const count = Number((await db.prepare('SELECT COUNT(*) AS n FROM platform_admins').get()).n);
  if (count > 0) return { created: false };
  if (!ADMIN_USERNAME_RE.test(config.platformAdminUsername)) {
    throw new Error('PLATFORM_ADMIN_USERNAME debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo)');
  }
  let password = config.platformAdminPassword;
  let generated = false;
  if (!password) {
    password = generatePassword();
    generated = true;
  }
    if (!validators.isValidPlatformPassword(password)) {
      throw new Error('PLATFORM_ADMIN_PASSWORD debe tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo');
  }
  await db.prepare(
    'INSERT INTO platform_admins (username, password_hash, created_at) VALUES (?,?,?)'
  ).run(config.platformAdminUsername, auth.hashSecret(password), Date.now());
  return { created: true, username: config.platformAdminUsername, password, generated };
}

async function createApplication(options = {}) {
  const config = resolveConfig(options);
  if (!isValidTimezone(config.tz)) throw new Error('APP_TZ no es una zona horaria válida: ' + config.tz);
  if (!Number.isFinite(config.port) || config.port < 0 || config.port > 65535) throw new Error('PORT inválido');
  if (!Number.isFinite(config.passwordResetMinutes) || config.passwordResetMinutes < 1 || config.passwordResetMinutes > 1440) {
    throw new Error('PASSWORD_RESET_MINUTES debe estar entre 1 y 1440');
  }
  if (!config.databaseUrl) throw new Error('Falta DATABASE_URL para conectar con PostgreSQL');
  if (!config.dbSchema) throw new Error('Falta DB_SCHEMA');
  if (!/^[a-z0-9.-]+$/.test(config.baseDomain) || config.baseDomain.startsWith('.') || config.baseDomain.endsWith('.')) {
    throw new Error('BASE_DOMAIN no es un dominio válido: ' + config.baseDomain);
  }
  if (!config.encryptionKey) {
    console.warn('[channels] APP_ENCRYPTION_KEY no está definido; no se podrán guardar ni leer credenciales de canales.');
  }

  const db = createDatabase({ connectionString: config.databaseUrl, schema: config.dbSchema });
  try {
    await ensureSchema(db);
    const bootstrap = await ensurePlatformAdmin(db, config);
    const publicDir = path.resolve(config.publicDir);
    let mailer = null;
    if (typeof options.sendMail === 'function') {
      mailer = { sendMail: options.sendMail };
    } else if (config.smtpHost) {
      try {
        mailer = mail.createSmtpMailer({
          host: config.smtpHost,
          port: config.smtpPort,
          username: config.smtpUsername,
          password: config.smtpPassword,
          from: config.smtpFrom || config.smtpUsername,
          secure: config.smtpSecure,
          requireTls: config.smtpStarttls
        });
      } catch (error) {
        console.error('[mail] no se pudo inicializar SMTP:', error.message);
      }
    } else {
      console.warn('[mail] SMTP_HOST no está configurado; no se enviarán correos de recuperación.');
    }
    const now = config.now;
    const limiter = createLimiter({
      windowMs: config.authWindowMinutes * 60000,
      max: config.authMaxFailures
    });
    const attemptLimiter = createLimiter({
      windowMs: config.authWindowMinutes * 60000,
      max: Math.max(30, config.authMaxFailures * 6)
    });
    const accountLimiter = createLimiter({
      windowMs: config.authWindowMinutes * 60000,
      max: Math.max(10, config.authMaxFailures * 2)
    });
    const passwordResetIpLimiter = createLimiter({
      windowMs: 15 * 60000,
      max: 20
    });
    const passwordResetEmailLimiter = createLimiter({
      windowMs: 15 * 60000,
      max: 3
    });
    const telegramBroadcastLimiter = createLimiter({
      windowMs: 60000,
      max: 5
    });
    const telegramBroadcastLocks = new Set();
    const companyCache = new Map();
    const telegramPollers = new Map();
    let platformTelegramPoller = null;
    const platformHosts = new Set([config.baseDomain, 'www.' + config.baseDomain, 'admin.' + config.baseDomain]);
    if (config.platformHost) platformHosts.add(config.platformHost);
    if (config.domainCheckHost) platformHosts.add(config.domainCheckHost);
    if (config.baseDomain === 'localhost' || config.baseDomain === '127.0.0.1') {
      platformHosts.add('localhost');
      platformHosts.add('127.0.0.1');
      platformHosts.add('::1');
    }

    function beginAuthAttempt(ip, accountKey) {
      const ipKey = 'auth-ip|' + ip;
      if (!attemptLimiter.tryAcquire(ipKey)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      if (!accountLimiter.tryAcquire('auth-account|' + accountKey)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
    }

    function clearAuthAttempt(ip, accountKey, failureKey) {
      limiter.clear(failureKey);
      attemptLimiter.clear('auth-ip|' + ip);
      accountLimiter.clear('auth-account|' + accountKey);
    }

    function currentMs() {
      return now();
    }

    function clientIp(req) {
      let ip = req.socket.remoteAddress || '';
      if (config.trustProxy) {
        const forwarded = req.headers['x-forwarded-for'];
        if (forwarded) ip = String(forwarded).split(',')[0].trim();
      }
      return ip.replace(/^::ffff:/, '');
    }

    function userAgent(req) {
      return String(req.headers['user-agent'] || '').slice(0, 300);
    }

    function isSecureRequest(req) {
      if (config.cookieSecure === true) return true;
      if (config.cookieSecure === false) return false;
      const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
      return !!req.socket.encrypted || proto === 'https';
    }

    function appendCookie(res, req, name, value, maxAgeMs) {
      res.appendHeader('Set-Cookie', auth.serializeCookie(name, value, {
        maxAge: Math.floor(maxAgeMs / 1000),
        secure: isSecureRequest(req),
        httpOnly: true,
        sameSite: 'Lax'
      }));
    }

    function clearCookie(res, req, name) {
      res.appendHeader('Set-Cookie', auth.serializeCookie(name, '', {
        maxAge: 0,
        secure: isSecureRequest(req),
        httpOnly: true,
        sameSite: 'Lax'
      }));
    }

    async function getAdmin(req) {
      if (!req.company) return null;
      const cookies = auth.parseCookies(req.headers.cookie);
      const token = cookies.rc_admin;
      const session = await auth.findSession(db, token, req.company.id);
      if (!session || session.user_type !== 'admin') return null;
      const admin = await db.prepare('SELECT id, username FROM admins WHERE company_id = ? AND id = ? AND active = 1').get(req.company.id, session.user_id);
      if (!admin) return null;
      return { admin, session, token };
    }

    async function getEmployee(req) {
      if (!req.company) return null;
      const cookies = auth.parseCookies(req.headers.cookie);
      const token = cookies.rc_employee;
      const session = await auth.findSession(db, token, req.company.id);
      if (!session || session.user_type !== 'employee') return null;
      const employee = await db.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ?').get(req.company.id, session.user_id);
      if (!employee || !employee.active) return null;
      return { employee, session, token };
    }

    async function requireAdmin(req) {
      const context = await getAdmin(req);
      if (!context) throw new HttpError(401, 'unauthorized', 'Sesión de administración no válida o expirada');
      return context;
    }

    async function requireEmployee(req) {
      const context = await getEmployee(req);
      if (!context) throw new HttpError(401, 'unauthorized', 'Sesión no válida o expirada');
      return context;
    }

    async function getPlatformAdmin(req) {
      const cookies = auth.parseCookies(req.headers.cookie);
      const token = cookies.rc_platform;
      const session = await auth.findPlatformSession(db, token);
      if (!session) return null;
      const admin = await db.prepare('SELECT id, username, active, totp_enabled FROM platform_admins WHERE id = ?').get(session.user_id);
      if (!admin || !admin.active) {
        await auth.destroyPlatformSession(db, token);
        return null;
      }
      return { admin, session, token };
    }

    async function requirePlatformAdmin(req) {
      const context = await getPlatformAdmin(req);
      if (!context) throw new HttpError(401, 'unauthorized', 'Sesión de plataforma no válida o expirada');
      return context;
    }

    async function getCompanyBySlug(slug) {
      const cached = companyCache.get(slug);
      const nowMs = currentMs();
      if (cached && cached.expiresAt > nowMs) return cached.company;
      const company = await db.prepare('SELECT * FROM companies WHERE slug = ?').get(slug);
      if (company) companyCache.set(slug, { company, expiresAt: nowMs + COMPANY_CACHE_TTL_MS });
      else companyCache.delete(slug);
      return company;
    }

    function invalidateCompanyCache() {
      companyCache.clear();
    }

    async function resolveHost(rawHost) {
      const host = normalizeHostHeader(rawHost);
      if (!host) return { type: 'unknown', host };
      if (platformHosts.has(host)) return { type: 'platform', host };
      const suffix = '.' + config.baseDomain;
      if (host.endsWith(suffix)) {
        const slug = host.slice(0, -suffix.length);
        if (!isValidSlug(slug)) return { type: 'unknown', host };
        const company = await getCompanyBySlug(slug);
        if (!company) return { type: 'unknown', host };
        return { type: 'tenant', host, slug, company };
      }
      return { type: 'unknown', host };
    }

    function encryptionOptions() {
      return { encryptionKey: config.encryptionKey };
    }

    async function tenantChannelStatuses(companyId) {
      return channels.listChannelStatuses(db, companyId, encryptionOptions());
    }

    async function tenantChannelRuntime(companyId, channel) {
      return channels.getChannelRuntime(db, companyId, channel, {
        encryptionKey: config.encryptionKey,
        send: channel === 'whatsapp' ? config.whatsappSend : config.telegramSend
      });
    }

    async function platformChannelRuntime(channel) {
      return channels.getPlatformChannelRuntime(db, channel, {
        encryptionKey: config.encryptionKey,
        send: channel === 'whatsapp' ? config.whatsappSend : config.telegramSend
      });
    }

    async function platformChannelStatuses() {
      const result = {};
      for (const channel of channels.CHANNELS) {
        result[channel] = await channels.getPlatformChannelStatus(db, channel, {
          encryptionKey: config.encryptionKey
        });
      }
      return result;
    }

    async function requireLocationEnabled(companyId) {
      return (await domain.getSetting(db, companyId, 'require_location', '0')) === '1';
    }

    async function readRaw(req, limit = 1024 * 1024) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) {
          req.destroy();
          throw new HttpError(413, 'too_large', 'La solicitud es demasiado grande');
        }
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    }

    async function readJson(req, limit = 1024 * 1024) {
      const raw = await readRaw(req, limit);
      if (!raw.length) return {};
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
        throw new HttpError(415, 'content_type', 'Se requiere Content-Type application/json');
      }
      try {
        return JSON.parse(raw.toString('utf8'));
      } catch (_) {
        throw new HttpError(400, 'bad_json', 'El cuerpo JSON no es válido');
      }
    }

    function sendJson(res, status, body, extraHeaders) {
      if (res.writableEnded) return;
      const payload = JSON.stringify(body);
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (extraHeaders) {
        for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
      }
      res.end(payload);
    }

    function sendCompanyLogo(res, dataUrl) {
      if (res.writableEnded) return null;
      const logo = validators.normalizeLogoDataUrl(dataUrl);
      if (!logo) throw new HttpError(404, 'not_found', 'Logo no encontrado');
      res.statusCode = 200;
      res.setHeader('Content-Type', logo.mime);
      res.setHeader('Content-Length', String(logo.bytes));
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.end(logo.buffer);
      return null;
    }

    function textField(value, label, opts = {}) {
      const { required = true, min = 1, max = 80 } = opts;
      const text = typeof value === 'string' ? value.trim() : '';
      if (required && text.length < min) throw new HttpError(400, 'invalid', label + ' es obligatorio');
      if (text.length > max) throw new HttpError(400, 'invalid', label + ' es demasiado largo');
      return text;
    }

    const PRIVACY_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function parseAdminEmail(value, required) {
      if (value === undefined || value === null || value === '') {
        if (required) throw new HttpError(400, 'invalid', 'El correo electrónico es obligatorio');
        return null;
      }
      if (typeof value !== 'string') throw new HttpError(400, 'invalid', 'El correo electrónico debe ser texto');
      const email = validators.normalizeEmail(value);
      if (!email) throw new HttpError(400, 'invalid', 'El correo electrónico no es válido');
      return email;
    }

    const PRIVACY_FIELDS = [
      { key: 'legalName', column: 'legal_name', label: 'La razón social', max: 200 },
      { key: 'rfc', column: 'rfc', label: 'El RFC', max: 13, rfc: true },
      { key: 'legalRepresentative', column: 'legal_representative', label: 'El representante legal o responsable de la empresa', max: 150 },
      { key: 'legalAddress', column: 'legal_address', label: 'El domicilio', max: 300 },
      { key: 'privacyContactName', column: 'privacy_contact_name', label: 'El responsable o área de privacidad', max: 150 },
      { key: 'privacyEmail', column: 'privacy_email', label: 'El correo de contacto de privacidad', max: 254, email: true },
      { key: 'arcoContact', column: 'arco_contact', label: 'El medio de contacto para derechos ARCO', max: 254, required: false }
    ];

    function escapeHtml(value) {
      return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[ch]));
    }

    function readPrivacyField(body, field) {
      if (!Object.prototype.hasOwnProperty.call(body, field.key)) return undefined;
      const raw = body[field.key];
      if (raw === null || raw === undefined) return null;
      if (typeof raw !== 'string') throw new HttpError(400, 'invalid', field.label + ' debe ser texto');
      let value = raw.replace(/\s+/g, ' ').trim();
      if (value.length > field.max) throw new HttpError(400, 'invalid', field.label + ' excede el máximo de ' + field.max + ' caracteres');
      if (field.email && value && !PRIVACY_EMAIL_RE.test(value)) {
        throw new HttpError(400, 'invalid', field.label + ' no es un correo electrónico válido');
      }
      if (field.rfc && value) {
        value = value.toUpperCase();
        if (!/^[A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3}$/.test(value)) {
          throw new HttpError(400, 'invalid', field.label + ' no tiene un formato válido');
        }
      }
      return value || null;
    }

    function privacyForCreate(body) {
      const values = {};
      for (const field of PRIVACY_FIELDS) {
        const value = readPrivacyField(body, field);
        if (field.required !== false && !value) throw new HttpError(400, 'invalid', field.label + ' debe completarse');
        values[field.column] = value;
      }
      return values;
    }

    function parseBrandColor(value) {
      if (value === null || value === undefined || value === '') return null;
      if (typeof value !== 'string') throw new HttpError(400, 'invalid_color', 'El color de marca debe ser un valor hexadecimal');
      const normalized = value.trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(normalized)) {
        throw new HttpError(400, 'invalid_color', 'El color de marca debe tener el formato #RRGGBB');
      }
      return normalized;
    }

    function renderPrivacyNotice(html, company) {
      const replacements = [
        ['[Razón social]', company.legal_name],
        ['[domicilio fiscal o del centro de trabajo]', company.legal_address],
        ['[nombre o área]', company.privacy_contact_name],
        ['[correo electrónico]', company.privacy_email],
        ['[correo o medio de contacto]', company.arco_contact || company.privacy_email]
      ];
      let output = html;
      for (const [token, rawValue] of replacements) {
        const value = String(rawValue || '').trim();
        if (!value) continue;
        output = output.split('<span class="placeholder">' + token + '</span>').join(escapeHtml(value));
      }
      return output;
    }

    function optionalPhone(value, existingPhone, country) {
      if (value === undefined) return existingPhone === undefined ? null : existingPhone;
      if (value === null || value === '') return null;
      const normalized = validators.normalizePhone(value, country || 'MX');
      if (!normalized) throw new HttpError(400, 'invalid', 'El teléfono no es válido');
      return normalized;
    }

    function parseId(value) {
      const n = Number(value);
      return Number.isInteger(n) && n > 0 ? n : null;
    }

    function parseLocationInput(body) {
      if (!body || typeof body !== 'object') return null;
      const hasLat = body.lat !== undefined && body.lat !== null && body.lat !== '';
      const hasLon = body.lon !== undefined && body.lon !== null && body.lon !== '';
      if (!hasLat && !hasLon) return null;
      if (!hasLat || !hasLon) throw new HttpError(400, 'invalid_location', 'La ubicación está incompleta');
      const lat = Number(body.lat);
      const lon = Number(body.lon);
      if (!geo.isValidCoordinate(lat, lon)) {
        throw new HttpError(400, 'invalid_location', 'La ubicación no es válida');
      }
      let accuracy = null;
      if (body.accuracy !== undefined && body.accuracy !== null && body.accuracy !== '') {
        accuracy = Number(body.accuracy);
        if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000) {
          throw new HttpError(400, 'invalid_location', 'La precisión de la ubicación no es válida');
        }
      }
      return { lat: lat, lon: lon, accuracy: accuracy };
    }

    function siteView(row) {
      if (!row) return null;
      return {
        id: row.id,
        name: row.name,
        address: row.address || '',
        lat: row.lat,
        lon: row.lon,
        radiusM: row.radius_m,
        active: !!row.active,
        workdayPolicy: workday.parseStoredPolicy(row.workday_policy),
        createdAt: row.created_at,
        updatedAt: row.updated_at
      };
    }

    async function adminEmployeeView(companyId, id) {
      const row = await db.prepare(
          'SELECT e.id, e.code, e.name, e.role, e.phone, e.site_id, e.workday_policy, e.active, e.created_at, e.deactivated_at, (SELECT name FROM sites s WHERE s.company_id = e.company_id AND s.id = e.site_id) AS site_name, EXISTS(SELECT 1 FROM telegram_links t WHERE t.company_id = e.company_id AND t.employee_id = e.id) AS telegram_linked, EXISTS(SELECT 1 FROM channel_links l WHERE l.company_id = e.company_id AND l.employee_id = e.id AND l.active = 1) AS channel_linked FROM employees e WHERE e.company_id = ? AND e.id = ?'
      ).get(companyId, id);
      return domain.adminEmployee(row);
    }

    function serializePunch(p) {
      return {
        id: p.id,
        employeeId: p.employee_id,
        kind: p.kind,
        at: p.at,
        source: p.source,
        status: p.status,
        note: p.note || null,
        alternative: !!p.alternative,
        alternativeEvidence: p.alternative_evidence || null,
        alternativeResponsible: p.alternative_responsible || null,
        regularized: !!p.regularized,
        regularizedAt: p.regularized_at || null,
        regularizedBy: p.regularized_by || null,
        regularizationNote: p.regularization_note || null,
        alternativeStatus: !p.alternative ? 'not_applicable' : (p.regularized ? 'regularized' : 'pending'),
        voidReason: p.void_reason || null,
        createdAt: p.created_at,
        voidedAt: p.voided_at || null
      };
    }

    function sourceLabel(source) {
      return { kiosk: 'Kiosco', web: 'Web', whatsapp: 'WhatsApp', telegram: 'Telegram', admin: 'Administración' }[source] || source;
    }

    function breakKindLabel(kind) {
      return { break: 'Pausa', meal: 'Comida', rest: 'Descanso' }[kind] || kind;
    }

    function csvField(value) {
      let text = value === null || value === undefined ? '' : String(value);
      if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
      return /[;"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    function safeEqual(a, b) {
      const left = Buffer.from(String(a));
      const right = Buffer.from(String(b));
      return left.length === right.length && crypto.timingSafeEqual(left, right);
    }

    async function writePlatformAudit(entry) {
      await db.prepare(
        'INSERT INTO platform_audit (at, actor_id, actor_label, action, company_id, details, ip) VALUES (?,?,?,?,?,?,?)'
      ).run(
        entry.at || currentMs(),
        entry.actorId === undefined ? null : entry.actorId,
        entry.actorLabel || null,
        entry.action,
        entry.companyId === undefined ? null : entry.companyId,
        entry.details === undefined || entry.details === null ? null : JSON.stringify(entry.details),
        entry.ip || null
      );
    }

    function platformTotpAad(adminId) {
      return 'tlapo:platform_totp:' + adminId;
    }

    async function verifyPlatformSecondFactor(admin, rawCode) {
      const code = String(rawCode || '').trim();
      if (!code) return false;
      if (/^\d{6}$/.test(code)) {
        if (!admin.totp_enabled || !admin.totp_secret) return false;
        try {
          const secret = secrets.decryptString(
            config.encryptionKey,
            admin.totp_secret,
            platformTotpAad(admin.id)
          );
          return totp.verifyTotp(secret, code, currentMs());
        } catch (_) {
          return false;
        }
      }
      const normalized = totp.normalizeRecoveryCode(code);
      if (!normalized) return false;
      const result = await db.prepare(
        'UPDATE platform_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL'
      ).run(currentMs(), admin.id, totp.hashRecoveryCode(normalized));
      return result.changes > 0;
    }

    async function issuePlatformSession(req, res, admin, details) {
      const ip = clientIp(req);
      const ttlMs = config.sessionPlatformHours * 3600000;
      const token = await auth.createPlatformSession(db, {
        userId: admin.id,
        ttlMs,
        ip,
        userAgent: userAgent(req)
      });
      appendCookie(res, req, 'rc_platform', token, ttlMs);
      await writePlatformAudit({
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'platform.login',
        details: details || undefined,
        ip,
        at: currentMs()
      });
      return {
        status: 200,
        body: {
          role: 'platform',
          admin: { id: admin.id, username: admin.username },
          baseDomain: config.baseDomain,
          now: currentMs()
        }
      };
    }

    const COMPANY_SELECT = `
      SELECT c.*,
        (SELECT username FROM admins a WHERE a.company_id = c.id ORDER BY a.active DESC, a.id ASC LIMIT 1) AS primary_admin_username,
        (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id) AS employee_count,
        (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND e.active = 1) AS active_employee_count,
        (SELECT COUNT(*) FROM punches p WHERE p.company_id = c.id) AS punch_count
      FROM companies c
    `;

    async function getPlatformCompanyRow(id) {
      return db.prepare(COMPANY_SELECT + ' WHERE c.id = ?').get(id);
    }

    async function listPlatformCompanyRows() {
      return db.prepare(COMPANY_SELECT + ' ORDER BY LOWER(c.name) ASC, c.id ASC').all();
    }

    function platformCompanyView(row, statuses) {
      return {
        id: row.id,
        name: row.name,
        shortName: row.short_name || '',
        hasLogo: !!row.logo_data,
        brandColor: row.brand_color || '',
        legalName: row.legal_name || '',
        rfc: row.rfc || '',
        legalRepresentative: row.legal_representative || '',
        legalAddress: row.legal_address || '',
        privacyContactName: row.privacy_contact_name || '',
        privacyEmail: row.privacy_email || '',
        arcoContact: row.arco_contact || '',
        slug: row.slug,
        active: !!row.active,
        timezone: row.timezone,
        country: row.country,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        adminUsername: row.primary_admin_username || null,
        counts: {
          employees: row.employee_count,
          activeEmployees: row.active_employee_count,
          punches: row.punch_count
        },
        channels: statuses
      };
    }

    function legalCompanyView(row) {
      return {
        name: row.name || '',
        legalName: row.legal_name || '',
        rfc: row.rfc || '',
        legalAddress: row.legal_address || '',
        legalRepresentative: row.legal_representative || ''
      };
    }

    async function platformCompanyResponse(id) {
      const row = await getPlatformCompanyRow(id);
      if (!row) return null;
      return platformCompanyView(row, await tenantChannelStatuses(id));
    }

    function stopTelegramPoller(companyId) {
      const existing = telegramPollers.get(companyId);
      if (!existing) return Promise.resolve();
      telegramPollers.delete(companyId);
      return existing.stop().catch(() => {});
    }

    async function startTelegramPoller(company, runtime) {
      if (!config.enableTelegramPolling) return;
      if (!company || !company.active) return;
      if (!runtime || runtime.source !== 'company' || runtime.mode !== 'polling' || !runtime.token) return;
      const poller = telegram.startPolling({
        config: runtime,
        db,
        companyId: company.id,
        tz: company.timezone,
        country: company.country,
        now: currentMs
      });
      if (poller) telegramPollers.set(company.id, poller);
    }

    async function restartTelegramPoller(companyId) {
      await stopTelegramPoller(companyId);
      if (!config.enableTelegramPolling) return;
      const company = await db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
      if (!company || !company.active) return;
      const runtime = await tenantChannelRuntime(company.id, 'telegram');
      await startTelegramPoller(company, runtime);
    }

    function stopPlatformTelegramPoller() {
      if (!platformTelegramPoller) return Promise.resolve();
      const existing = platformTelegramPoller;
      platformTelegramPoller = null;
      return existing.stop().catch(() => {});
    }

    async function startPlatformTelegramPoller() {
      if (!config.enableTelegramPolling) return;
      const runtime = await channels.getPlatformChannelRuntime(db, 'telegram', {
        encryptionKey: config.encryptionKey,
        send: config.telegramSend
      });
      if (!runtime || !runtime.configured || runtime.mode !== 'polling' || !runtime.token) return;
      const poller = telegram.startPolling({
        config: runtime,
        db,
        now: currentMs,
        handleUpdate: (update) => sharedChannels.handleSharedTelegramUpdate(db, update, { now: currentMs() })
      });
      if (poller) platformTelegramPoller = poller;
    }

    async function restartPlatformTelegramPoller() {
      await stopPlatformTelegramPoller();
      await startPlatformTelegramPoller();
    }

    async function startConfiguredTelegramPollers() {
      if (!config.enableTelegramPolling) return;
      const items = await channels.listTelegramPollers(db, {
        encryptionKey: config.encryptionKey,
        send: config.telegramSend
      });
      for (const item of items) {
        if (!item.config || !item.config.token) continue;
        const poller = telegram.startPolling({
          config: item.config,
          db,
          companyId: item.companyId,
          tz: item.timezone,
          country: item.country,
          now: currentMs
        });
        if (poller) telegramPollers.set(item.companyId, poller);
      }
      await startPlatformTelegramPoller();
    }

    async function stopAllTelegramPollers() {
      const ids = Array.from(telegramPollers.keys());
      await Promise.all([
        ...ids.map((id) => stopTelegramPoller(id)),
        stopPlatformTelegramPoller()
      ]);
    }

    /* ---------- handlers: auth ---------- */

    async function loginEmployee(req, res, body) {
      const company = req.company;
      const code = validators.normalizeCode(body.code);
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
      if (!code || !validators.isValidPin(pin)) {
        throw new HttpError(400, 'invalid', 'Código o PIN con formato inválido');
      }
      const ip = clientIp(req);
      const key = 'employee|' + company.slug + '|' + ip + '|' + code;
      if (limiter.isBlocked(key)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      beginAuthAttempt(ip, 'employee|' + company.slug + '|' + code);
      const employee = await db.prepare('SELECT * FROM employees WHERE company_id = ? AND code = ?').get(company.id, code);
      let valid = false;
      if (employee && employee.active) valid = await auth.verifySecretAsync(pin, employee.pin_hash);
      else await auth.verifyDummyAsync(pin);
      if (!valid) {
        limiter.recordFailure(key);
        await domain.writeAudit(db, {
          companyId: company.id,
          actorType: 'system',
          action: 'auth.login.failed',
          entity: 'employee',
          entityId: employee ? employee.id : code,
          details: { role: 'employee', code },
          ip,
          at: currentMs()
        });
        throw new HttpError(401, 'invalid_credentials', 'Código o PIN incorrectos');
      }
      clearAuthAttempt(ip, 'employee|' + company.slug + '|' + code, key);
      const ttlMs = config.sessionEmployeeDays * 86400000;
      const token = await auth.createSession(db, {
        userType: 'employee',
        userId: employee.id,
        companyId: company.id,
        ttlMs,
        ip,
        userAgent: userAgent(req)
      });
      appendCookie(res, req, 'rc_employee', token, ttlMs);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'employee',
        actorId: employee.id,
        actorLabel: employee.name,
        action: 'auth.login',
        entity: 'employee',
        entityId: employee.id,
        details: { role: 'employee', code: employee.code },
        ip,
        at: currentMs()
      });
      return { status: 200, body: { role: 'employee', employee: domain.publicEmployee(employee), tz: company.timezone, company: { id: company.id, slug: company.slug, name: company.name } } };
    }

    async function loginAdmin(req, res, body) {
      const company = req.company;
      const username = textField(body.username, 'El usuario', { max: 64 });
      const password = typeof body.password === 'string' ? body.password : '';
      if (!password) throw new HttpError(400, 'invalid', 'La contraseña es obligatoria');
      const ip = clientIp(req);
      const key = 'admin|' + company.slug + '|' + ip + '|' + username.toLowerCase();
      if (limiter.isBlocked(key)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      beginAuthAttempt(ip, 'admin|' + company.slug + '|' + username.toLowerCase());
      const admin = await db.prepare('SELECT * FROM admins WHERE company_id = ? AND username = ?').get(company.id, username);
      let valid = false;
      if (admin) valid = await auth.verifySecretAsync(password, admin.password_hash);
      else await auth.verifyDummyAsync(password);
      if (!valid || (admin && !admin.active)) {
        limiter.recordFailure(key);
        await domain.writeAudit(db, {
          companyId: company.id,
          actorType: 'system',
          action: 'auth.login.failed',
          entity: 'admin',
          entityId: admin ? admin.id : username,
          details: { role: 'admin', username, inactive: !!(admin && !admin.active) },
          ip,
          at: currentMs()
        });
        throw new HttpError(401, 'invalid_credentials', 'Usuario o contraseña incorrectos');
      }
      clearAuthAttempt(ip, 'admin|' + company.slug + '|' + username.toLowerCase(), key);
      const ttlMs = config.sessionAdminHours * 3600000;
      const token = await auth.createSession(db, {
        userType: 'admin',
        userId: admin.id,
        companyId: company.id,
        ttlMs,
        ip,
        userAgent: userAgent(req)
      });
      appendCookie(res, req, 'rc_admin', token, ttlMs);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'auth.login',
        entity: 'admin',
        entityId: admin.id,
        details: { role: 'admin' },
        ip,
        at: currentMs()
      });
      return { status: 200, body: { role: 'admin', admin: { id: admin.id, username: admin.username }, tz: company.timezone, company: { id: company.id, slug: company.slug, name: company.name } } };
    }

    async function logout(req, res) {
      const company = req.company;
      const ip = clientIp(req);
      const cookies = auth.parseCookies(req.headers.cookie);
      const adminCtx = await getAdmin(req);
      const employeeCtx = await getEmployee(req);
      if (adminCtx) {
        await auth.destroySession(db, adminCtx.token);
        await domain.writeAudit(db, {
          companyId: company.id,
          actorType: 'admin',
          actorId: adminCtx.admin.id,
          actorLabel: adminCtx.admin.username,
          action: 'auth.logout',
          entity: 'admin',
          entityId: adminCtx.admin.id,
          ip,
          at: currentMs()
        });
      }
      if (employeeCtx) {
        await auth.destroySession(db, employeeCtx.token);
        await domain.writeAudit(db, {
          companyId: company.id,
          actorType: 'employee',
          actorId: employeeCtx.employee.id,
          actorLabel: employeeCtx.employee.name,
          action: 'auth.logout',
          entity: 'employee',
          entityId: employeeCtx.employee.id,
          ip,
          at: currentMs()
        });
      }
      if (cookies.rc_admin) clearCookie(res, req, 'rc_admin');
      if (cookies.rc_employee) clearCookie(res, req, 'rc_employee');
      return { status: 200, body: { ok: true } };
    }

    /* ---------- handlers: employee ---------- */

    async function employeeOverview(req) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const nowMs = currentMs();
      const weekStart = time.weekStartKey(nowMs, company.timezone);
      const overview = await domain.buildEmployeeOverview(db, {
        companyId: company.id,
        employee,
        weekStart,
        tz: company.timezone,
        now: nowMs
      });
      return {
        status: 200,
        body: Object.assign({}, overview, { requireLocation: await requireLocationEnabled(company.id) })
      };
    }

    async function employeeChannels(req) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const statuses = await tenantChannelStatuses(company.id);
      const result = {};
      for (const channel of channels.CHANNELS) {
        const status = statuses[channel] || {};
        let linked = false;
        let active = false;
        if (status.source === 'platform') {
          const link = await channelLinking.listEmployeeLinks(db, {
            companyId: company.id,
            employeeId: employee.id,
            channel: channel
          });
          linked = !!link;
          active = !!(link && link.active);
        } else if (channel === 'telegram') {
          linked = !!(await db.prepare(
            'SELECT chat_id FROM telegram_links WHERE company_id = ? AND employee_id = ?'
          ).get(company.id, employee.id));
          active = linked;
        } else if (channel === 'whatsapp') {
          linked = !!employee.phone;
        }
        result[channel] = {
          source: status.source || 'company',
          enabled: !!status.enabled,
          configured: !!status.configured,
          mode: status.mode,
          linked: linked,
          active: active,
          handle: channel === 'telegram' ? (status.botUsername || '') : (status.publicPhone || '')
        };
      }
      return { status: 200, body: { channels: result } };
    }

    async function employeeCreateChannelLink(req, params) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const channelName = params.channel;
      if (channelName !== 'whatsapp' && channelName !== 'telegram') {
        throw new HttpError(400, 'invalid', 'El canal debe ser whatsapp o telegram');
      }
      const status = await channels.getChannelStatus(db, company.id, channelName, {
        encryptionKey: config.encryptionKey
      });
      if (status.source !== 'platform') {
        throw new HttpError(400, 'not_shared', 'El canal de tu empresa no usa la cuenta compartida de Tlapo');
      }
      if (!status.enabled) {
        throw new HttpError(409, 'channel_inactive', 'El canal está desactivado');
      }
      if (!status.configured) {
        throw new HttpError(409, 'channel_not_configured', 'El canal compartido aún no está configurado');
      }
      const issued = await channelLinking.issueToken(db, {
        channel: channelName,
        companyId: company.id,
        employeeId: employee.id,
        now: currentMs()
      });
      const handle = channelName === 'telegram' ? (status.botUsername || '') : (status.publicPhone || '');
      let deepLink = null;
      if (channelName === 'telegram' && handle) {
        deepLink = 'https://t.me/' + encodeURIComponent(handle) + '?start=' + encodeURIComponent(issued.token);
      } else if (channelName === 'whatsapp' && handle) {
        const phone = String(handle).replace(/\D/g, '');
        if (phone) deepLink = 'https://wa.me/' + phone + '?text=' + encodeURIComponent('VINCULAR ' + issued.token);
      }
      return {
        status: 200,
        body: {
          channel: channelName,
          token: issued.token,
          expiresAt: issued.expiresAt,
          deepLink: deepLink,
          handle: handle
        }
      };
    }

    async function employeePunch(req, body) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const nowMs = currentMs();
      const location = parseLocationInput(body || {});
      const noteValue = body && typeof body.note === 'string' ? body.note.trim() : '';
      if (noteValue.length > 300) throw new HttpError(400, 'invalid', 'La nota es demasiado larga');
      const note = noteValue ? noteValue : null;
      if (await requireLocationEnabled(company.id) && !location) {
        throw new HttpError(
          422,
          'location_required',
          'Activa tu ubicación para marcar. La ubicación se registra solo al marcar.'
        );
      }
      const classified = location ? await geo.classifyLocation(db, company.id, location.lat, location.lon) : null;
      const result = await domain.registerPunch(db, {
        companyId: company.id,
        employeeId: employee.id,
        kind: 'auto',
        source: 'web',
        note,
        locationKind: classified ? classified.kind : 'unknown',
        locationLabel: classified ? classified.label : null,
        locationSiteId: classified ? classified.siteId : null,
        lat: location ? location.lat : null,
        lon: location ? location.lon : null,
        accuracyM: location ? location.accuracy : null,
        ip: clientIp(req),
        device: userAgent(req),
        now: nowMs
      });
      if (!result.ok) {
        throw new HttpError(409, result.error || 'conflict', result.message || 'No se pudo registrar la marca');
      }
      return {
        status: 200,
        body: {
          ok: true,
          punch: {
            id: result.punch.id,
            kind: result.punch.kind,
            at: result.punch.at,
            locationKind: result.punch.location_kind || 'unknown',
            locationLabel: result.punch.location_label || null
          },
          nextKind: result.nextKind
        }
      };
    }

    async function employeeReport(req, url) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const nowMs = currentMs();
      const weekParam = url.searchParams.get('week');
      const weekStart = weekParam ? time.normalizeWeekStart(weekParam) : time.weekStartKey(nowMs, company.timezone);
      if (!weekStart) throw new HttpError(400, 'bad_week', 'La semana no es válida');
      const report = await domain.buildWeekReport(db, {
        companyId: company.id,
        employeeId: employee.id,
        weekStart,
        tz: company.timezone,
        now: nowMs
      });
      return { status: 200, body: Object.assign({}, report, { company: legalCompanyView(company) }) };
    }

    async function employeeAcceptReport(req, body) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const weekStart = time.normalizeWeekStart(String(body.week || ''));
      if (!weekStart) throw new HttpError(400, 'bad_week', 'La semana no es válida');
      const result = await domain.acceptReport(db, {
        companyId: company.id,
        employeeId: employee.id,
        weekStart,
        hash: body.hash,
        method: 'web',
        ip: clientIp(req),
        userAgent: userAgent(req),
        tz: company.timezone,
        now: currentMs()
      });
      if (!result.ok) {
        if (result.error === 'stale') {
          throw new HttpError(409, 'stale', result.message, { report: result.report });
        }
        const status = result.error === 'not_found' ? 404 : 400;
        throw new HttpError(status, result.error || 'error', result.message || 'No se pudo aceptar el reporte');
      }
      return { status: 200, body: { ok: true, already: !!result.already, acceptance: result.acceptance } };
    }

    /* ---------- guideline versions and acknowledgments ---------- */

    function guidelineContentHash(versionLabel, title, content) {
      return crypto.createHash('sha256').update(JSON.stringify({ versionLabel, title, body: content }), 'utf8').digest('hex');
    }

    function guidelineVersionView(row) {
      return {
        id: row.id,
        versionLabel: row.version_label,
        title: row.title,
        body: row.body,
        contentHash: row.content_hash,
        status: row.status,
        approvedBy: row.approved_by || null,
        approvalReference: row.approval_reference || null,
        approvedAt: row.approved_at || null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        publishedAt: row.published_at || null,
        retiredAt: row.retired_at || null
      };
    }

    function guidelineAcceptanceView(row) {
      return {
        id: row.id,
        employeeId: row.employee_id,
        versionId: row.version_id,
        versionLabel: row.version_label,
        versionTitle: row.version_title || null,
        versionStatus: row.version_status || null,
        contentHash: row.content_hash,
        acceptedAt: row.accepted_at,
        ip: row.ip || null,
        userAgent: row.user_agent || null,
        method: row.method
      };
    }

    function guidelineFields(body, existing) {
      const source = existing || {};
      const versionLabel = body.versionLabel !== undefined
        ? textField(body.versionLabel, 'La versión de los lineamientos', { max: 30 })
        : source.version_label;
      const title = body.title !== undefined
        ? textField(body.title, 'El título de los lineamientos', { max: 140 })
        : source.title;
      const content = body.body !== undefined
        ? textField(body.body, 'El texto de los lineamientos', { max: 50000, min: 20 })
        : source.body;
      if (!versionLabel || !title || !content) throw new HttpError(400, 'invalid', 'Completa la versión, el título y el texto de los lineamientos');
      return { versionLabel, title, content };
    }

    async function guidelineVersionById(companyId, id) {
      const row = await db.prepare('SELECT * FROM guideline_versions WHERE company_id = ? AND id = ?').get(companyId, id);
      return row ? guidelineVersionView(row) : null;
    }

    async function currentGuidelineVersion(companyId) {
      return db.prepare(
        "SELECT * FROM guideline_versions WHERE company_id = ? AND status = 'published' ORDER BY published_at DESC, id DESC LIMIT 1"
      ).get(companyId);
    }

    async function employeeGuidelines(req) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const current = await currentGuidelineVersion(company.id);
      const acceptanceRows = await db.prepare(
        'SELECT * FROM guideline_acceptances WHERE company_id = ? AND employee_id = ? ORDER BY accepted_at DESC, id DESC'
      ).all(company.id, employee.id);
      const history = acceptanceRows.map(guidelineAcceptanceView);
      const accepted = current ? history.find((item) => item.versionId === current.id) || null : null;
      return {
        status: 200,
        body: {
          current: current ? guidelineVersionView(current) : null,
          accepted,
          needsAcceptance: !!(current && !accepted),
          history,
          privacyUrl: '/privacidad.html'
        }
      };
    }

    async function employeeAcceptGuideline(req, body) {
      const company = req.company;
      const { employee } = await requireEmployee(req);
      const versionId = parseId(body && body.versionId);
      const hash = body && typeof body.hash === 'string' ? body.hash.trim() : '';
      if (!versionId || !hash) throw new HttpError(400, 'invalid', 'La versión de los lineamientos no es válida');
      const version = await db.prepare('SELECT * FROM guideline_versions WHERE company_id = ? AND id = ?').get(company.id, versionId);
      if (!version) throw new HttpError(404, 'not_found', 'Versión de lineamientos no encontrada');
      if (version.status !== 'published' || version.content_hash !== hash) {
        throw new HttpError(409, 'stale', 'Los lineamientos cambiaron. Revisa la versión vigente y vuelve a aceptar');
      }
      const existing = await db.prepare(
        'SELECT * FROM guideline_acceptances WHERE company_id = ? AND employee_id = ? AND version_id = ?'
      ).get(company.id, employee.id, version.id);
      if (existing) {
        return { status: 200, body: { ok: true, already: true, acceptance: guidelineAcceptanceView(existing) } };
      }
      const nowMs = currentMs();
      try {
        await db.prepare(
          'INSERT INTO guideline_acceptances (company_id, employee_id, version_id, version_label, content_hash, accepted_at, ip, user_agent, method) VALUES (?,?,?,?,?,?,?,?,?)'
        ).run(company.id, employee.id, version.id, version.version_label, version.content_hash, nowMs, clientIp(req), userAgent(req), 'web');
      } catch (error) {
        if (!error || error.code !== '23505') throw error;
        const raced = await db.prepare(
          'SELECT * FROM guideline_acceptances WHERE company_id = ? AND employee_id = ? AND version_id = ?'
        ).get(company.id, employee.id, version.id);
        if (raced) return { status: 200, body: { ok: true, already: true, acceptance: guidelineAcceptanceView(raced) } };
        throw error;
      }
      const inserted = await db.prepare(
        'SELECT * FROM guideline_acceptances WHERE company_id = ? AND employee_id = ? AND version_id = ?'
      ).get(company.id, employee.id, version.id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'employee',
        actorId: employee.id,
        actorLabel: employee.name,
        action: 'guideline.accepted',
        entity: 'guideline_acceptance',
        entityId: String(inserted.id),
        details: { versionId: version.id, versionLabel: version.version_label, contentHash: version.content_hash },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 200, body: { ok: true, already: false, acceptance: guidelineAcceptanceView(inserted) } };
    }

    async function adminManual(req) {
      await requireAdmin(req);
      const source = await fsp.readFile(path.join(publicDir, 'assets', 'admin-manual.md'), 'utf8');
      return { status: 200, body: { html: markdown.renderMarkdown(source) } };
    }

    async function employeeManual(req) {
      await requireEmployee(req);
      const source = await fsp.readFile(path.join(publicDir, 'assets', 'employee-manual.md'), 'utf8');
      return { status: 200, body: { html: markdown.renderMarkdown(source) } };
    }

    async function adminGuidelines(req) {
      const company = req.company;
      await requireAdmin(req);
      const versionRows = await db.prepare(
        "SELECT * FROM guideline_versions WHERE company_id = ? ORDER BY CASE status WHEN 'draft' THEN 0 WHEN 'published' THEN 1 ELSE 2 END, COALESCE(published_at, updated_at) DESC, id DESC"
      ).all(company.id);
      const current = versionRows.find((row) => row.status === 'published') || null;
      const acceptanceRows = await db.prepare(`
        SELECT a.*, v.title AS version_title, v.status AS version_status
        FROM guideline_acceptances a
        JOIN guideline_versions v ON v.id = a.version_id AND v.company_id = a.company_id
        WHERE a.company_id = ?
        ORDER BY a.accepted_at DESC, a.id DESC
      `).all(company.id);
      const acceptances = acceptanceRows.map(guidelineAcceptanceView);
      const byEmployee = new Map();
      for (const acceptance of acceptances) {
        const list = byEmployee.get(acceptance.employeeId) || [];
        list.push(acceptance);
        byEmployee.set(acceptance.employeeId, list);
      }
      const employees = await db.prepare(
        'SELECT id, code, name, role, active FROM employees WHERE company_id = ? ORDER BY active DESC, LOWER(name) ASC, id ASC'
      ).all(company.id);
      const employeeStatuses = employees.map((employee) => {
        const history = byEmployee.get(employee.id) || [];
        const currentAcceptance = current ? history.find((item) => item.versionId === current.id) || null : null;
        const lastAcceptance = history[0] || null;
        let status = 'no_version';
        if (current) status = currentAcceptance ? 'accepted' : lastAcceptance ? 'outdated' : 'pending';
        return {
          id: employee.id,
          code: employee.code,
          name: employee.name,
          role: employee.role || '',
          active: !!employee.active,
          status,
          currentAcceptance,
          lastAcceptance
        };
      });
      const active = employeeStatuses.filter((employee) => employee.active);
      return {
        status: 200,
        body: {
          versions: versionRows.map(guidelineVersionView),
          current: current ? guidelineVersionView(current) : null,
          employees: employeeStatuses,
          summary: {
            activeEmployees: active.length,
            accepted: active.filter((employee) => employee.status === 'accepted').length,
            outdated: active.filter((employee) => employee.status === 'outdated').length,
            pending: active.filter((employee) => employee.status === 'pending').length
          }
        }
      };
    }

    async function adminCreateGuideline(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const fields = guidelineFields(body || {});
      if (await db.prepare(
        'SELECT id FROM guideline_versions WHERE company_id = ? AND lower(version_label) = lower(?)'
      ).get(company.id, fields.versionLabel)) {
        throw new HttpError(409, 'duplicate', 'Ya existe una versión con esa etiqueta');
      }
      const nowMs = currentMs();
      let id;
      try {
        const inserted = await db.prepare(
          'INSERT INTO guideline_versions (company_id, version_label, title, body, content_hash, status, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id'
        ).run(company.id, fields.versionLabel, fields.title, fields.content, guidelineContentHash(fields.versionLabel, fields.title, fields.content), 'draft', adminCtx.admin.id, nowMs, adminCtx.admin.id, nowMs);
        id = inserted.lastInsertRowid;
      } catch (error) {
        if (error && error.code === '23505') throw new HttpError(409, 'duplicate', 'Ya existe una versión con esa etiqueta');
        throw error;
      }
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'guideline.version.created',
        entity: 'guideline_version',
        entityId: String(id),
        details: { versionLabel: fields.versionLabel, title: fields.title, status: 'draft' },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 201, body: { version: await guidelineVersionById(company.id, id) } };
    }

    async function adminUpdateGuideline(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de lineamientos inválido');
      const existing = await db.prepare('SELECT * FROM guideline_versions WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!existing) throw new HttpError(404, 'not_found', 'Versión de lineamientos no encontrada');
      if (existing.status !== 'draft') {
        throw new HttpError(409, 'immutable', 'Una versión publicada o histórica no se puede editar; crea una nueva versión');
      }
      const fields = guidelineFields(body || {}, existing);
      if (await db.prepare(
        'SELECT id FROM guideline_versions WHERE company_id = ? AND lower(version_label) = lower(?) AND id <> ?'
      ).get(company.id, fields.versionLabel, id)) {
        throw new HttpError(409, 'duplicate', 'Ya existe una versión con esa etiqueta');
      }
      const nowMs = currentMs();
      try {
        await db.prepare(
          'UPDATE guideline_versions SET version_label = ?, title = ?, body = ?, content_hash = ?, updated_by = ?, updated_at = ? WHERE company_id = ? AND id = ?'
        ).run(fields.versionLabel, fields.title, fields.content, guidelineContentHash(fields.versionLabel, fields.title, fields.content), adminCtx.admin.id, nowMs, company.id, id);
      } catch (error) {
        if (error && error.code === '23505') throw new HttpError(409, 'duplicate', 'Ya existe una versión con esa etiqueta');
        throw error;
      }
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'guideline.version.updated',
        entity: 'guideline_version',
        entityId: String(id),
        details: { versionLabel: fields.versionLabel, title: fields.title, previousVersionLabel: existing.version_label, previousTitle: existing.title },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 200, body: { version: await guidelineVersionById(company.id, id) } };
    }

    async function adminDeleteGuideline(req, params) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de lineamientos inválido');
      const existing = await db.prepare('SELECT * FROM guideline_versions WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!existing) throw new HttpError(404, 'not_found', 'Versión de lineamientos no encontrada');
      if (existing.status !== 'draft') {
        throw new HttpError(409, 'immutable', 'Una versión publicada o histórica no se puede eliminar');
      }
      await db.prepare('DELETE FROM guideline_versions WHERE company_id = ? AND id = ?').run(company.id, id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'guideline.version.deleted',
        entity: 'guideline_version',
        entityId: String(id),
        details: { versionLabel: existing.version_label, title: existing.title },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    async function adminPublishGuideline(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de lineamientos inválido');
      const existing = await db.prepare('SELECT * FROM guideline_versions WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!existing) throw new HttpError(404, 'not_found', 'Versión de lineamientos no encontrada');
      if (existing.status !== 'draft') throw new HttpError(409, 'immutable', 'Solo una versión en borrador puede publicarse');
      if (!body || body.legalApprovalConfirmed !== true) {
        throw new HttpError(400, 'invalid', 'Confirma que el área laboral revisó y aprobó este texto antes de publicar');
      }
      const approvedBy = textField(body.approvedBy, 'La persona o área que aprobó los lineamientos', { max: 140 });
      const approvalReference = textField(body.approvalReference, 'La referencia de aprobación', { max: 240 });
      const nowMs = currentMs();
      let previous = null;
      await db.tx(async (tx) => {
        previous = await tx.prepare("SELECT id, version_label FROM guideline_versions WHERE company_id = ? AND status = 'published'").get(company.id) || null;
        await tx.prepare("UPDATE guideline_versions SET status = 'retired', retired_at = ?, updated_by = ?, updated_at = ? WHERE company_id = ? AND status = 'published'")
          .run(nowMs, adminCtx.admin.id, nowMs, company.id);
        await tx.prepare(
          "UPDATE guideline_versions SET status = 'published', approved_by = ?, approval_reference = ?, approved_at = ?, published_by = ?, published_at = ?, updated_by = ?, updated_at = ? WHERE company_id = ? AND id = ?"
        ).run(approvedBy, approvalReference, nowMs, adminCtx.admin.id, nowMs, adminCtx.admin.id, nowMs, company.id, id);
        await domain.writeAudit(tx, {
          companyId: company.id,
          actorType: 'admin',
          actorId: adminCtx.admin.id,
          actorLabel: adminCtx.admin.username,
          action: 'guideline.version.published',
          entity: 'guideline_version',
          entityId: String(id),
          details: {
            versionLabel: existing.version_label,
            title: existing.title,
            previousVersionId: previous ? previous.id : null,
            previousVersionLabel: previous ? previous.version_label : null,
            approvedBy,
            approvalReference
          },
          ip: clientIp(req),
          at: nowMs
        });
      });
      return { status: 200, body: { version: await guidelineVersionById(company.id, id) } };
    }

    async function adminGuidelineAcceptancesExport(req, res) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const nowMs = currentMs();
      const current = await currentGuidelineVersion(company.id);
      const rows = await db.prepare(`
        SELECT a.*, e.code AS employee_code, e.name AS employee_name, e.role AS employee_role, e.active AS employee_active,
          v.title AS version_title, v.status AS version_status, v.approved_by, v.approval_reference, v.approved_at
        FROM guideline_acceptances a
        JOIN employees e ON e.id = a.employee_id AND e.company_id = a.company_id
        JOIN guideline_versions v ON v.id = a.version_id AND v.company_id = a.company_id
        WHERE a.company_id = ?
        ORDER BY a.accepted_at DESC, a.id DESC
      `).all(company.id);
      const lines = [[
        'ID de acuse', 'Código', 'Empleado', 'Puesto', 'Activo', 'Versión aceptada', 'Título',
        'Fecha de aceptación', 'Método', 'IP', 'Agente', 'Hash del texto', 'Estado de la versión',
        'Aprobó', 'Referencia de aprobación', 'Fecha de aprobación', 'Versión vigente'
      ].join(';')];
      for (const row of rows) {
        lines.push([
          row.id,
          row.employee_code,
          row.employee_name,
          row.employee_role || '',
          row.employee_active ? 'Sí' : 'No',
          row.version_label,
          row.version_title || '',
          new Date(row.accepted_at).toISOString(),
          row.method,
          row.ip || '',
          row.user_agent || '',
          row.content_hash,
          row.version_status,
          row.approved_by || '',
          row.approval_reference || '',
          row.approved_at ? new Date(row.approved_at).toISOString() : '',
          current && row.version_id === current.id ? 'Sí' : 'No'
        ].map(csvField).join(';'));
      }
      const csv = '\uFEFF' + lines.join('\r\n');
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'export.csv',
        entity: 'export',
        entityId: 'guideline_acceptances',
        details: { type: 'guideline_acceptances', acceptances: rows.length },
        ip: clientIp(req),
        at: nowMs
      });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="tlapo_acuses_lineamientos_' + new Date(nowMs).toISOString().slice(0, 10) + '.csv"');
      res.setHeader('Cache-Control', 'no-store');
      res.end(csv);
      return null;
    }

    /* ---------- formal journey exports ---------- */

    function formalJourneyView(pair, tz) {
      return {
        dateKey: pair.dateKey,
        inAt: pair.inAt,
        outAt: pair.outAt,
        inLocal: time.isoLocal(pair.inAt, tz),
        outLocal: pair.outAt ? time.isoLocal(pair.outAt, tz) : null,
        inTime: pair.inTime,
        outTime: pair.outTime,
        outDateKey: pair.outAt ? time.dateKey(pair.outAt, tz) : null,
        open: !!pair.open,
        scheduledDay: !!pair.scheduledDay,
        grossMs: pair.grossMs,
        breakMs: pair.breakMs,
        workedMs: pair.workedMs,
        ordinaryMs: pair.ordinaryMs,
        overtimeMs: pair.overtimeMs,
        overtimeDoubleMs: pair.overtimeDoubleMs,
        overtimeTripleMs: pair.overtimeTripleMs,
        inPunchId: pair.inId,
        outPunchId: pair.outId,
        inSource: pair.sourceIn,
        outSource: pair.sourceOut,
        inAlternative: !!pair.inAlternative,
        inAlternativeRegularized: !!pair.inAlternativeRegularized,
        outAlternative: !!pair.outAlternative,
        outAlternativeRegularized: !!pair.outAlternativeRegularized,
        shift: pair.shiftId ? {
          id: pair.shiftId,
          name: pair.shiftName,
          startTime: pair.shiftStartTime,
          endTime: pair.shiftEndTime,
          workdays: pair.shiftWorkdays,
          dailyOrdinaryMinutes: pair.shiftDailyOrdinaryMinutes,
          effectiveFromMonth: pair.shiftEffectiveFromMonth
        } : null
      };
    }

    function formalPunchView(punch) {
      return {
        id: punch.id,
        kind: punch.kind,
        at: punch.at,
        dateKey: punch.dateKey,
        time: punch.time,
        source: punch.source,
        status: punch.status,
        note: punch.note || null,
        alternative: !!punch.alternative,
        alternativeEvidence: punch.alternativeEvidence || null,
        alternativeResponsible: punch.alternativeResponsible || null,
        regularized: !!punch.regularized,
        regularizedAt: punch.regularizedAt || null,
        regularizedBy: punch.regularizedBy || null,
        regularizationNote: punch.regularizationNote || null,
        voidReason: punch.voidReason || null,
        voidedAt: punch.voidedAt || null,
        createdAt: punch.createdAt || null,
        device: punch.device || null,
        locationKind: punch.locationKind || 'unknown',
        locationLabel: punch.locationLabel || null,
        siteName: punch.siteName || null
      };
    }

    function formalSummaryFromJourneys(journeys) {
      const summary = {
        journeyCount: journeys.length,
        openCount: 0,
        daysWorked: 0,
        grossMs: 0,
        breakMs: 0,
        workedMs: 0,
        ordinaryMs: 0,
        overtimeMs: 0,
        overtimeDoubleMs: 0,
        overtimeTripleMs: 0
      };
      const days = new Set();
      for (const journey of journeys) {
        if (journey.open) summary.openCount += 1;
        summary.grossMs += journey.grossMs;
        summary.breakMs += journey.breakMs;
        summary.workedMs += journey.workedMs;
        summary.ordinaryMs += journey.ordinaryMs;
        summary.overtimeMs += journey.overtimeMs;
        summary.overtimeDoubleMs += journey.overtimeDoubleMs;
        summary.overtimeTripleMs += journey.overtimeTripleMs;
        if (journey.workedMs > 0) days.add(journey.dateKey);
      }
      summary.daysWorked = days.size;
      return summary;
    }

    function formalAggregateSummary(employees) {
      const summary = {
        employeeCount: employees.length,
        journeyCount: 0,
        openCount: 0,
        grossMs: 0,
        breakMs: 0,
        workedMs: 0,
        ordinaryMs: 0,
        overtimeMs: 0,
        overtimeDoubleMs: 0,
        overtimeTripleMs: 0
      };
      for (const employee of employees) {
        const s = employee.summary;
        summary.journeyCount += s.journeyCount;
        summary.openCount += s.openCount;
        summary.grossMs += s.grossMs;
        summary.breakMs += s.breakMs;
        summary.workedMs += s.workedMs;
        summary.ordinaryMs += s.ordinaryMs;
        summary.overtimeMs += s.overtimeMs;
        summary.overtimeDoubleMs += s.overtimeDoubleMs;
        summary.overtimeTripleMs += s.overtimeTripleMs;
      }
      return summary;
    }

    async function buildFormalExportDocument(options) {
      const { company, employees, period, nowMs, generatedBy } = options;
      const tz = company.timezone;
      const startDate = period.startDate;
      const endDate = period.endDate;
      const periodStartMs = time.dateKeyToUtcMs(startDate, tz);
      const periodEndExclusiveMs = time.dateKeyToUtcMs(time.addDateKey(endDate, 1), tz);
      const weekStarts = [];
      let cursor = time.normalizeWeekStart(startDate);
      while (cursor <= endDate) {
        weekStarts.push(cursor);
        cursor = time.addDateKey(cursor, 7);
      }
      const weeklyData = [];
      for (const weekStart of weekStarts) {
        weeklyData.push({
          weekStart,
          data: await domain.buildAdminWeek(db, {
            companyId: company.id,
            weekStart,
            tz,
            now: nowMs
          })
        });
      }
      const sortedEmployees = employees.slice().sort(function (a, b) {
        return String(a.code).localeCompare(String(b.code), 'es', { numeric: true }) || (a.id - b.id);
      });
      const employeeDocuments = [];
      for (const employee of sortedEmployees) {
        const journeys = [];
        const breaksById = new Map();
        const incidentsById = new Map();
        const punchesById = new Map();
        const weeklyReports = [];
        const warnings = [];
        let workdayPolicy = null;
        let workdayPolicySource = null;
        for (const week of weeklyData) {
          const report = (week.data.employees || []).find(function (item) {
            return Number(item.employee.id) === Number(employee.id);
          });
          if (!report) continue;
          if (!workdayPolicy) {
            workdayPolicy = report.workdayPolicy;
            workdayPolicySource = report.workdayPolicySource;
          }
          for (const pair of report.pairs || []) {
            if (pair.dateKey >= startDate && pair.dateKey <= endDate) {
              journeys.push(formalJourneyView(pair, tz));
            }
          }
          for (const item of report.breaks || []) {
            if (item.endAt > periodStartMs && item.startAt < periodEndExclusiveMs) {
              breaksById.set(item.id, item);
            }
          }
          for (const item of report.incidents || []) {
            if (item.dateKey <= endDate && (item.endDateKey || item.dateKey) >= startDate) {
              incidentsById.set(item.id, item);
            }
          }
          for (const item of week.data.punches || []) {
            if (Number(item.employeeId) === Number(employee.id) && item.dateKey >= startDate && item.dateKey <= endDate) {
              punchesById.set(item.id, formalPunchView(item));
            }
          }
          weeklyReports.push({
            weekStart: report.weekStart,
            weekEnd: report.weekEnd,
            reportHash: report.hash,
            totalMs: report.totalMs,
            acceptance: report.acceptance ? {
              acceptedAt: report.acceptance.acceptedAt,
              hash: report.acceptance.hash,
              matches: report.acceptance.matches,
              method: report.acceptance.method
            } : null
          });
          for (const warning of report.warnings || []) {
            warnings.push(Object.assign({ weekStart: week.weekStart }, warning));
          }
        }
        journeys.sort(function (a, b) { return (a.inAt - b.inAt) || String(a.inPunchId).localeCompare(String(b.inPunchId)); });
        const breaks = Array.from(breaksById.values()).sort(function (a, b) { return (a.startAt - b.startAt) || (a.id - b.id); });
        const incidents = Array.from(incidentsById.values()).sort(function (a, b) {
          return String(a.dateKey).localeCompare(String(b.dateKey)) || (a.id - b.id);
        });
        const punches = Array.from(punchesById.values()).sort(function (a, b) { return (a.at - b.at) || (a.id - b.id); });
        const corrections = punches.filter(function (item) {
          return item.source === 'admin' || item.alternative || item.regularized;
        });
        const voidedPunches = punches.filter(function (item) { return item.status !== 'active'; });
        const acceptances = weeklyReports.filter(function (item) { return !!item.acceptance; }).map(function (item) {
          return Object.assign({
            weekStart: item.weekStart,
            weekEnd: item.weekEnd
          }, item.acceptance);
        });
        employeeDocuments.push({
          id: employee.id,
          code: employee.code,
          name: employee.name,
          role: employee.role || '',
          active: !!employee.active,
          workdayPolicy: workdayPolicy,
          workdayPolicySource: workdayPolicySource,
          summary: formalSummaryFromJourneys(journeys),
          journeys: journeys,
          breaks: breaks,
          incidents: incidents,
          punches: punches,
          corrections: corrections,
          voidedPunches: voidedPunches,
          acceptances: acceptances,
          weeklyReports: weeklyReports,
          warnings: warnings
        });
      }
      const document = {
        format: formalExport.FORMAT_ID,
        formatVersion: formalExport.FORMAT_VERSION,
        generatedAt: nowMs,
        generatedAtLocal: time.isoLocal(nowMs, tz),
        timezone: tz,
        generatedBy: generatedBy,
        period: period,
        company: legalCompanyView(company),
        summary: formalAggregateSummary(employeeDocuments),
        employees: employeeDocuments
      };
      return formalExport.withIntegrity(document);
    }

    async function sendFormalExport(req, res, url, actor) {
      const company = req.company;
      const nowMs = currentMs();
      const tz = company.timezone;
      const formatParam = String(url.searchParams.get('format') || 'json').toLowerCase();
      if (['pdf', 'json', 'csv'].indexOf(formatParam) < 0) {
        throw new HttpError(400, 'invalid', 'El formato debe ser pdf, json o csv');
      }
      const periodParam = String(url.searchParams.get('period') || 'week').toLowerCase();
      if (['week', 'fortnight', 'month'].indexOf(periodParam) < 0) {
        throw new HttpError(400, 'invalid', 'El periodo debe ser week, fortnight o month');
      }
      const referenceDate = url.searchParams.get('date') || time.dateKey(nowMs, tz);
      if (!time.isValidDateKey(referenceDate)) throw new HttpError(400, 'invalid', 'La fecha de referencia no es válida');
      const period = formalExport.resolvePeriod(periodParam, referenceDate);
      if (!period) throw new HttpError(400, 'invalid', 'No se pudo resolver el periodo');
      let employees;
      if (actor.employee) {
        const requested = url.searchParams.get('employeeId');
        if (requested && Number(requested) !== Number(actor.employee.id)) {
          throw new HttpError(403, 'forbidden', 'No puedes exportar registros de otra persona');
        }
        employees = [actor.employee];
      } else {
        const employeeParam = url.searchParams.get('employeeId');
        if (employeeParam) {
          const employeeId = parseId(employeeParam);
          if (!employeeId) throw new HttpError(400, 'invalid', 'Id de empleado inválido');
          const employee = await db.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ?').get(company.id, employeeId);
          if (!employee) throw new HttpError(404, 'not_found', 'Empleado no encontrado');
          employees = [employee];
        } else {
          employees = await db.prepare(
            'SELECT * FROM employees WHERE company_id = ? AND active = 1 ORDER BY LOWER(name) ASC, id ASC'
          ).all(company.id);
          if (!employees.length) throw new HttpError(400, 'no_employees', 'No hay empleados activos para exportar');
        }
      }
      const document = await buildFormalExportDocument({
        company,
        employees,
        period,
        nowMs,
        generatedBy: { role: actor.role, id: actor.id, label: actor.label }
      });
      const singleCode = employees.length === 1 ? String(employees[0].code || 'empleado').replace(/[^A-Za-z0-9_-]/g, '') : 'todos';
      const filename = 'tlapo_expediente_' + period.type + '_' + period.startDate + '_' + period.endDate + '_' +
        (singleCode || 'empleado') + '.' + formatParam;
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: actor.role,
        actorId: actor.id,
        actorLabel: actor.label,
        action: 'export.formal',
        entity: 'export',
        entityId: 'formal:' + period.type + ':' + period.startDate + ':' + period.endDate,
        details: {
          format: formatParam,
          period: period.type,
          startDate: period.startDate,
          endDate: period.endDate,
          referenceDate: referenceDate,
          employeeId: employees.length === 1 ? employees[0].id : null,
          employeeCode: employees.length === 1 ? employees[0].code : null,
          employeeCount: employees.length,
          employeeIds: employees.map(function (employee) { return employee.id; }),
          hash: document.integrity.hash,
          formatVersion: document.formatVersion
        },
        ip: clientIp(req),
        at: nowMs
      });
      res.statusCode = 200;
      res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Tlapo-Expediente-Hash', document.integrity.hash);
      res.setHeader('X-Tlapo-Expediente-Version', document.formatVersion);
      if (formatParam === 'json') {
        const body = JSON.stringify(document, null, 2) + '\n';
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        res.end(body);
      } else if (formatParam === 'pdf') {
        const buffer = formalExport.renderPdf(document);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Length', String(buffer.length));
        res.end(buffer);
      } else {
        const csv = formalExport.renderCsv(document);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Length', String(Buffer.byteLength(csv, 'utf8')));
        res.end(csv);
      }
      return null;
    }

    async function adminFormalExport(req, res, url) {
      const adminCtx = await requireAdmin(req);
      return sendFormalExport(req, res, url, {
        role: 'admin',
        id: adminCtx.admin.id,
        label: adminCtx.admin.username,
        employee: null
      });
    }

    async function employeeFormalExport(req, res, url) {
      const { employee } = await requireEmployee(req);
      return sendFormalExport(req, res, url, {
        role: 'employee',
        id: employee.id,
        label: employee.name,
        employee
      });
    }

    async function employeeChangePin(req, body) {
      const company = req.company;
      const employeeCtx = await requireEmployee(req);
      const { employee } = employeeCtx;
      const currentPin = typeof body.currentPin === 'string' ? body.currentPin.trim() : '';
      const newPin = typeof body.newPin === 'string' ? body.newPin.trim() : '';
      if (!validators.isValidPin(currentPin) || !validators.isValidPin(newPin)) {
        throw new HttpError(400, 'invalid', 'El PIN debe tener de 4 a 8 dígitos');
      }
      const ip = clientIp(req);
      const key = 'pinchange|' + company.slug + '|' + employee.id + '|' + ip;
      if (limiter.isBlocked(key)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      if (!(await auth.verifySecretAsync(currentPin, employee.pin_hash))) {
        limiter.recordFailure(key);
        throw new HttpError(401, 'invalid_credentials', 'El PIN actual no es correcto');
      }
      limiter.clear(key);
      await db.prepare('UPDATE employees SET pin_hash = ? WHERE company_id = ? AND id = ?').run(auth.hashSecret(newPin), company.id, employee.id);
      await auth.destroySessionsForUser(db, {
        companyId: company.id,
        userType: 'employee',
        userId: employee.id,
        exceptTokenHash: employeeCtx.session.token_hash
      });
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'employee',
        actorId: employee.id,
        actorLabel: employee.name,
        action: 'employee.pin_changed',
        entity: 'employee',
        entityId: employee.id,
        details: { selfService: true },
        ip,
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    /* ---------- handlers: kiosk ---------- */

    async function kioskBranding(req) {
      const company = req.company;
      return {
        status: 200,
        body: {
          name: company.name,
          shortName: company.short_name || company.name,
          logoUrl: companyLogoPath(company),
          brandColor: company.brand_color || null
        }
      };
    }

    function companyLogoPath(company) {
      return company.logo_data
        ? '/api/company/logo?v=' + encodeURIComponent(String(company.updated_at || 0))
        : null;
    }

    async function kioskPunch(req, body) {
      const company = req.company;
      const code = validators.normalizeCode(body.code);
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
      if (!code || !validators.isValidPin(pin)) {
        throw new HttpError(400, 'invalid', 'Código o PIN con formato inválido');
      }
      const ip = clientIp(req);
      const key = 'kiosk|' + company.slug + '|' + ip + '|' + code;
      if (limiter.isBlocked(key)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      beginAuthAttempt(ip, 'employee|' + company.slug + '|' + code);
      const employee = await db.prepare('SELECT * FROM employees WHERE company_id = ? AND code = ?').get(company.id, code);
      let valid = false;
      if (employee && employee.active) valid = await auth.verifySecretAsync(pin, employee.pin_hash);
      else await auth.verifyDummyAsync(pin);
      if (!valid) {
        limiter.recordFailure(key);
        await domain.writeAudit(db, {
          companyId: company.id,
          actorType: 'system',
          action: 'auth.kiosk_failed',
          entity: 'employee',
          entityId: employee ? employee.id : code,
          details: { code },
          ip,
          at: currentMs()
        });
        throw new HttpError(401, 'invalid_credentials', 'Código o PIN incorrectos');
      }
      clearAuthAttempt(ip, 'employee|' + company.slug + '|' + code, key);
      const nowMs = currentMs();
      const result = await domain.registerPunch(db, {
        companyId: company.id,
        employeeId: employee.id,
        kind: 'auto',
        source: 'kiosk',
        locationKind: 'kiosk',
        locationLabel: 'Kiosco',
        ip,
        device: userAgent(req),
        now: nowMs
      });
      if (!result.ok) {
        throw new HttpError(409, result.error || 'conflict', result.message || 'No se pudo registrar la marca');
      }
      return {
        status: 200,
        body: {
          ok: true,
          employee: domain.publicEmployee(employee),
          punch: {
            id: result.punch.id,
            kind: result.punch.kind,
            at: result.punch.at,
            time: time.timeLabel(result.punch.at, company.timezone),
            dateKey: time.dateKey(result.punch.at, company.timezone),
            locationKind: result.punch.location_kind || 'unknown',
            locationLabel: result.punch.location_label || null
          },
          nextKind: result.nextKind,
          tz: company.timezone
        }
      };
    }

    /* ---------- handlers: admin ---------- */

    async function adminWeek(req, url) {
      const company = req.company;
      await requireAdmin(req);
      const nowMs = currentMs();
      const weekParam = url.searchParams.get('week');
      const weekStart = weekParam ? time.normalizeWeekStart(weekParam) : time.weekStartKey(nowMs, company.timezone);
      if (!weekStart) throw new HttpError(400, 'bad_week', 'La semana no es válida');
      const data = await domain.buildAdminWeek(db, {
        companyId: company.id,
        weekStart,
        tz: company.timezone,
        now: nowMs
      });
      return {
        status: 200,
        body: Object.assign({}, data, {
          currentWeekStart: time.weekStartKey(nowMs, company.timezone),
          company: legalCompanyView(company)
        })
      };
    }

    async function adminEmployees(req) {
      const company = req.company;
      await requireAdmin(req);
      const rows = await db.prepare(
          'SELECT e.id, e.code, e.name, e.role, e.phone, e.site_id, e.workday_policy, e.active, e.created_at, e.deactivated_at, (SELECT name FROM sites s WHERE s.company_id = e.company_id AND s.id = e.site_id) AS site_name, EXISTS(SELECT 1 FROM telegram_links t WHERE t.company_id = e.company_id AND t.employee_id = e.id) AS telegram_linked, EXISTS(SELECT 1 FROM channel_links l WHERE l.company_id = e.company_id AND l.employee_id = e.id AND l.active = 1) AS channel_linked FROM employees e WHERE e.company_id = ? ORDER BY e.active DESC, LOWER(e.name) ASC, e.id ASC'
      ).all(company.id);
      return { status: 200, body: { employees: rows.map(domain.adminEmployee) } };
    }

    async function adminSites(req) {
      const company = req.company;
      await requireAdmin(req);
      const rows = await db.prepare(
        'SELECT * FROM sites WHERE company_id = ? ORDER BY active DESC, LOWER(name) ASC, id ASC'
      ).all(company.id);
      return {
        status: 200,
        body: { sites: rows.map(siteView), requireLocation: await requireLocationEnabled(company.id) }
      };
    }

      async function tenantCompanyLogo(req, res) {
        const company = req.company;
        return sendCompanyLogo(res, company.logo_data);
      }

    async function adminChannels(req) {
      const company = req.company;
      await requireAdmin(req);
      return { status: 200, body: { channels: await tenantChannelStatuses(company.id) } };
    }

    async function adminUpdateChannel(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const channel = body.channel === 'telegram' || body.channel === 'whatsapp' ? body.channel : null;
      if (!channel) throw new HttpError(400, 'invalid', 'El canal debe ser whatsapp o telegram');
      if (typeof body.enabled !== 'boolean') {
        throw new HttpError(400, 'invalid', 'El estado del canal debe ser verdadero o falso');
      }
      const runtimeBefore = await tenantChannelRuntime(company.id, channel);
      await channels.setChannelEnabled(db, company.id, channel, body.enabled);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'channel.updated',
        entity: 'settings',
        details: { channel, enabled: body.enabled, previousEnabled: !!(runtimeBefore && runtimeBefore.enabled) },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { channels: await tenantChannelStatuses(company.id) } };
    }

    async function adminCreateSite(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const name = textField(body.name, 'El nombre', { max: 80 });
      const address = textField(body.address, 'El domicilio del centro de trabajo', { max: 300 });
      const lat = Number(body.lat);
      const lon = Number(body.lon);
      const radiusM = Number(body.radiusM);
      if (!geo.isValidCoordinate(lat, lon)) {
        throw new HttpError(400, 'invalid_location', 'La latitud o la longitud no son válidas');
      }
      if (!Number.isFinite(radiusM) || radiusM < 1 || radiusM > 50000) {
        throw new HttpError(400, 'invalid', 'El radio debe estar entre 1 y 50,000 metros');
      }
      const active = body.active === false ? 0 : 1;
      const nowMs = currentMs();
      const insert = await db.prepare(
        'INSERT INTO sites (company_id, name, address, lat, lon, radius_m, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id'
      ).run(company.id, name, address, lat, lon, radiusM, active, nowMs, nowMs);
      const id = insert.lastInsertRowid;
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'site.created',
        entity: 'site',
        entityId: id,
        details: { name, address, lat, lon, radiusM, active: !!active },
        ip: clientIp(req),
        at: nowMs
      });
      return {
        status: 201,
        body: { site: siteView(await db.prepare('SELECT * FROM sites WHERE company_id = ? AND id = ?').get(company.id, id)) }
      };
    }

    async function adminUpdateSite(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de ubicación inválido');
      const row = await db.prepare('SELECT * FROM sites WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Ubicación no encontrada');

      const updates = [];
      const paramsList = [];
      const changes = {};
      const previousValues = {};

      if (Object.prototype.hasOwnProperty.call(body, 'name')) {
        const name = textField(body.name, 'El nombre', { max: 80 });
        previousValues.name = row.name;
        updates.push('name = ?'); paramsList.push(name); changes.name = name;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'address')) {
        const address = textField(body.address, 'El domicilio del centro de trabajo', { max: 300 });
        previousValues.address = row.address || '';
        updates.push('address = ?'); paramsList.push(address); changes.address = address;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'lat') || Object.prototype.hasOwnProperty.call(body, 'lon')) {
        const lat = Number(body.lat !== undefined ? body.lat : row.lat);
        const lon = Number(body.lon !== undefined ? body.lon : row.lon);
        if (!geo.isValidCoordinate(lat, lon)) {
          throw new HttpError(400, 'invalid_location', 'La latitud o la longitud no son válidas');
        }
        previousValues.lat = row.lat;
        previousValues.lon = row.lon;
        updates.push('lat = ?', 'lon = ?'); paramsList.push(lat, lon); changes.lat = lat; changes.lon = lon;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'radiusM')) {
        const radiusM = Number(body.radiusM);
        if (!Number.isFinite(radiusM) || radiusM < 1 || radiusM > 50000) {
          throw new HttpError(400, 'invalid', 'El radio debe estar entre 1 y 50,000 metros');
        }
        previousValues.radiusM = row.radius_m;
        updates.push('radius_m = ?'); paramsList.push(radiusM); changes.radiusM = radiusM;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'active')) {
        if (typeof body.active !== 'boolean') throw new HttpError(400, 'invalid', 'El estado debe ser verdadero o falso');
        previousValues.active = !!row.active;
        updates.push('active = ?'); paramsList.push(body.active ? 1 : 0); changes.active = body.active;
      }
      if (!updates.length) return { status: 200, body: { site: siteView(row) } };

      updates.push('updated_at = ?');
      paramsList.push(currentMs(), company.id, id);
      await db.prepare('UPDATE sites SET ' + updates.join(', ') + ' WHERE company_id = ? AND id = ?').run(...paramsList);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'site.updated',
        entity: 'site',
        entityId: id,
        details: Object.assign({}, changes, { previousValues }),
        ip: clientIp(req),
        at: currentMs()
      });
      return {
        status: 200,
        body: { site: siteView(await db.prepare('SELECT * FROM sites WHERE company_id = ? AND id = ?').get(company.id, id)) }
      };
    }

    async function adminUpdateSettings(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      if (typeof body.requireLocation !== 'boolean') {
        throw new HttpError(400, 'invalid', 'requireLocation debe ser verdadero o falso');
      }
      const previousRequireLocation = (await domain.getSetting(db, company.id, 'require_location', '0')) === '1';
      await domain.setSetting(db, company.id, 'require_location', body.requireLocation ? '1' : '0');
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'settings.updated',
        entity: 'settings',
        details: { requireLocation: body.requireLocation, previousRequireLocation },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { requireLocation: body.requireLocation } };
    }

    const DEFAULT_INCIDENT_TYPE_NAMES = ['Vacaciones', 'Incapacidad', 'Permiso', 'Comisión', 'Falta justificada'];

    function incidentTypeView(row) {
      return {
        id: row.id,
        name: row.name,
        active: !!row.active,
        createdAt: row.created_at
      };
    }

    async function ensureIncidentTypes(companyId, at = currentMs()) {
      const existing = await db.prepare('SELECT lower(name) AS name FROM incident_types WHERE company_id = ?').all(companyId);
      const names = new Set(existing.map((row) => row.name));
      for (const name of DEFAULT_INCIDENT_TYPE_NAMES) {
        if (names.has(name.toLowerCase())) continue;
        await db.prepare(
          'INSERT INTO incident_types (company_id, name, active, created_at) VALUES (?,?,1,?) ON CONFLICT DO NOTHING'
        ).run(companyId, name, at);
      }
    }

    async function adminGetWorkdayConfig(req) {
      const company = req.company;
      await requireAdmin(req);
      const raw = await domain.getSetting(db, company.id, 'workday_policy', null);
      const resolved = workday.resolvePolicy({ company: raw });
      return {
        status: 200,
        body: {
          defaults: workday.DEFAULT_POLICY,
          companyPolicy: workday.parseStoredPolicy(raw),
          companyEffective: resolved.policy
        }
      };
    }

    async function adminUpdateWorkdayPolicy(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const scope = body.scope;
      if (scope !== 'company' && scope !== 'site' && scope !== 'employee') {
        throw new HttpError(400, 'invalid', 'El ámbito de la jornada debe ser empresa, centro o empleado');
      }
      if (!Object.prototype.hasOwnProperty.call(body, 'policy')) {
        throw new HttpError(400, 'invalid', 'Falta la configuración de jornada');
      }
      let targetId = null;
      let previousPolicy = null;
      let targetRow = null;
      if (scope === 'company') {
        previousPolicy = workday.parseStoredPolicy(await domain.getSetting(db, company.id, 'workday_policy', null));
      } else {
        targetId = parseId(body.id);
        if (!targetId) throw new HttpError(400, 'invalid', 'Id de destino inválido');
        targetRow = scope === 'site'
          ? await db.prepare('SELECT id, workday_policy FROM sites WHERE company_id = ? AND id = ?').get(company.id, targetId)
          : await db.prepare('SELECT id, workday_policy FROM employees WHERE company_id = ? AND id = ?').get(company.id, targetId);
        if (!targetRow) throw new HttpError(404, 'not_found', scope === 'site' ? 'Centro de trabajo no encontrado' : 'Empleado no encontrado');
        previousPolicy = workday.parseStoredPolicy(targetRow.workday_policy);
      }

      let nextPolicy = null;
      if (body.policy !== null) {
        const normalized = workday.normalizePolicy(body.policy);
        if (!normalized.ok) throw new HttpError(400, 'invalid', normalized.error);
        nextPolicy = normalized.policy;
      }
      const serialized = nextPolicy ? JSON.stringify(nextPolicy) : null;

      if (scope === 'company') {
        if (serialized) await domain.setSetting(db, company.id, 'workday_policy', serialized);
        else await db.prepare("DELETE FROM settings WHERE company_id = ? AND key = 'workday_policy'").run(company.id);
      } else if (scope === 'site') {
        await db.prepare('UPDATE sites SET workday_policy = ?, updated_at = ? WHERE company_id = ? AND id = ?')
          .run(serialized, currentMs(), company.id, targetId);
      } else {
        await db.prepare('UPDATE employees SET workday_policy = ? WHERE company_id = ? AND id = ?')
          .run(serialized, company.id, targetId);
      }

      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'workday.policy.updated',
        entity: 'workday_policy',
        entityId: scope + ':' + (targetId || 'company'),
        details: { scope, targetId, policy: nextPolicy, previousPolicy },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { ok: true, scope, id: targetId, policy: nextPolicy } };
    }

    async function adminCreateBreak(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const employeeId = parseId(body.employeeId);
      if (!employeeId) throw new HttpError(400, 'invalid', 'Selecciona un empleado');
      const employee = await db.prepare('SELECT id, code, name FROM employees WHERE company_id = ? AND id = ?').get(company.id, employeeId);
      if (!employee) throw new HttpError(404, 'not_found', 'Empleado no encontrado');
      const dateKeyValue = String(body.date || '');
      if (!time.isValidDateKey(dateKeyValue)) throw new HttpError(400, 'invalid', 'La fecha del descanso no es válida');
      let startAt = time.dateTimeToMs(dateKeyValue, String(body.startTime || ''), company.timezone);
      let endAt = time.dateTimeToMs(dateKeyValue, String(body.endTime || ''), company.timezone);
      if (startAt === null || endAt === null) throw new HttpError(400, 'invalid', 'Las horas del descanso no son válidas');
      if (endAt === startAt) throw new HttpError(400, 'invalid', 'La hora de fin debe ser distinta a la de inicio');
      if (endAt < startAt) {
        endAt = time.dateTimeToMs(time.addDateKey(dateKeyValue, 1), String(body.endTime), company.timezone);
      }
      if (endAt === null || endAt <= startAt) throw new HttpError(400, 'invalid', 'La hora de fin debe ser posterior a la de inicio');
      const kind = body.kind === undefined || body.kind === null || body.kind === '' ? 'meal' : body.kind;
      if (kind !== 'break' && kind !== 'meal' && kind !== 'rest') {
        throw new HttpError(400, 'invalid', 'El tipo de descanso no es válido');
      }
      let note = null;
      if (body.note !== undefined && body.note !== null && body.note !== '') {
        if (typeof body.note !== 'string') throw new HttpError(400, 'invalid', 'La nota del descanso debe ser texto');
        note = body.note.replace(/\s+/g, ' ').trim();
        if (note.length > 200) throw new HttpError(400, 'invalid', 'La nota del descanso excede 200 caracteres');
        note = note || null;
      }

      const punches = await domain.activePunches(db, company.id, employeeId);
      const pairs = domain.pairPunches(punches);
      const nowMs = currentMs();
      const overlaps = pairs.some((pair) => {
        const pairEnd = pair.out ? pair.out.at : nowMs;
        return startAt < pairEnd && endAt > pair.in.at;
      });
      if (!overlaps) {
        throw new HttpError(400, 'invalid', 'El descanso debe estar dentro de una jornada registrada');
      }

      const insert = await db.prepare(
        'INSERT INTO workday_breaks (company_id, employee_id, start_at, end_at, kind, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?) RETURNING id'
      ).run(company.id, employeeId, startAt, endAt, kind, note, adminCtx.admin.id, nowMs);
      const row = await db.prepare('SELECT * FROM workday_breaks WHERE company_id = ? AND id = ?').get(company.id, insert.lastInsertRowid);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'break.created',
        entity: 'break',
        entityId: row.id,
        details: {
          employeeId,
          employeeCode: employee.code,
          dateKey: dateKeyValue,
          startAt,
          endAt,
          minutes: Math.round((endAt - startAt) / 60000),
          kind,
          note
        },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 201, body: { break: domain.breakView(row, company.timezone) } };
    }

    async function adminDeleteBreak(req, params) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de descanso inválido');
      const row = await db.prepare('SELECT * FROM workday_breaks WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Descanso no encontrado');
      await db.prepare('DELETE FROM workday_breaks WHERE company_id = ? AND id = ?').run(company.id, id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'break.deleted',
        entity: 'break',
        entityId: id,
        details: {
          employeeId: row.employee_id,
          startAt: row.start_at,
          endAt: row.end_at,
          kind: row.kind,
          note: row.note || null
        },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    async function adminIncidentTypes(req) {
      const company = req.company;
      await requireAdmin(req);
      await ensureIncidentTypes(company.id);
      const rows = await db.prepare('SELECT * FROM incident_types WHERE company_id = ? AND active = 1 ORDER BY id ASC').all(company.id);
      return { status: 200, body: { types: rows.map(incidentTypeView) } };
    }

    async function adminCreateIncident(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const employeeId = parseId(body.employeeId);
      if (!employeeId) throw new HttpError(400, 'invalid', 'Selecciona un empleado');
      const employee = await db.prepare('SELECT id, code, name FROM employees WHERE company_id = ? AND id = ?').get(company.id, employeeId);
      if (!employee) throw new HttpError(404, 'not_found', 'Empleado no encontrado');
      const startDateRaw = body.startDate !== undefined && body.startDate !== null && body.startDate !== ''
        ? body.startDate
        : body.date;
      const endDateRaw = body.endDate !== undefined && body.endDate !== null && body.endDate !== ''
        ? body.endDate
        : startDateRaw;
      const startDateKey = String(startDateRaw || '');
      const endDateKey = String(endDateRaw || '');
      if (!time.isValidDateKey(startDateKey)) throw new HttpError(400, 'invalid', 'La fecha inicial de la incidencia no es válida');
      if (!time.isValidDateKey(endDateKey)) throw new HttpError(400, 'invalid', 'La fecha final de la incidencia no es válida');
      if (endDateKey < startDateKey) throw new HttpError(400, 'invalid', 'La fecha final no puede ser anterior a la fecha inicial');
      const reason = textField(body.reason, 'El motivo', { min: 3, max: 300 });
      const evidence = textField(body.evidence, 'La evidencia', { min: 3, max: 300 });
      await ensureIncidentTypes(company.id);

      let typeRow = null;
      if (body.typeId !== undefined && body.typeId !== null && body.typeId !== '') {
        const typeId = parseId(body.typeId);
        if (!typeId) throw new HttpError(400, 'invalid', 'Tipo de incidencia inválido');
        typeRow = await db.prepare('SELECT * FROM incident_types WHERE company_id = ? AND id = ?').get(company.id, typeId);
        if (!typeRow) throw new HttpError(400, 'invalid', 'El tipo de incidencia no existe');
      } else {
        const typeName = textField(body.typeName, 'El tipo de incidencia', { min: 2, max: 80 });
        typeRow = await db.prepare(
          'SELECT * FROM incident_types WHERE company_id = ? AND lower(name) = lower(?)'
        ).get(company.id, typeName);
        if (!typeRow) {
          const insertedType = await db.prepare(
            'INSERT INTO incident_types (company_id, name, active, created_at) VALUES (?,?,1,?) RETURNING id'
          ).run(company.id, typeName, currentMs());
          typeRow = await db.prepare('SELECT * FROM incident_types WHERE company_id = ? AND id = ?').get(company.id, insertedType.lastInsertRowid);
        }
      }

      const nowMs = currentMs();
      const insert = await db.prepare(
        'INSERT INTO incidents (company_id, employee_id, date_key, end_date_key, type_id, reason, evidence, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id'
      ).run(company.id, employeeId, startDateKey, endDateKey, typeRow.id, reason, evidence, adminCtx.admin.id, nowMs);
      const row = await db.prepare(`
        SELECT i.*, t.name AS type_name, a.username AS created_by_username
        FROM incidents i
        JOIN incident_types t ON t.id = i.type_id AND t.company_id = i.company_id
        LEFT JOIN admins a ON a.id = i.created_by AND a.company_id = i.company_id
        WHERE i.company_id = ? AND i.id = ?
      `).get(company.id, insert.lastInsertRowid);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'incident.created',
        entity: 'incident',
        entityId: row.id,
        details: {
          employeeId,
          employeeCode: employee.code,
          dateKey: startDateKey,
          startDateKey,
          endDateKey,
          typeId: row.type_id,
          typeName: row.type_name,
          reason,
          evidence
        },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 201, body: { incident: domain.incidentView(row) } };
    }

    async function adminDeleteIncident(req, params) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de incidencia inválido');
      const row = await db.prepare(`
        SELECT i.*, t.name AS type_name
        FROM incidents i
        JOIN incident_types t ON t.id = i.type_id AND t.company_id = i.company_id
        WHERE i.company_id = ? AND i.id = ?
      `).get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Incidencia no encontrada');
      await db.prepare('DELETE FROM incidents WHERE company_id = ? AND id = ?').run(company.id, id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'incident.deleted',
        entity: 'incident',
        entityId: id,
        details: {
          employeeId: row.employee_id,
          dateKey: row.date_key,
          startDateKey: row.date_key,
          endDateKey: row.end_date_key || row.date_key,
          typeId: row.type_id,
          typeName: row.type_name,
          reason: row.reason,
          evidence: row.evidence
        },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    async function adminShifts(req) {
      const company = req.company;
      await requireAdmin(req);
      const shiftRows = await db.prepare(
        'SELECT * FROM shifts WHERE company_id = ? ORDER BY active DESC, sort_order ASC, id ASC'
      ).all(company.id);
      const rotationRows = await db.prepare(`
        SELECT r.*, e.code AS employee_code, e.name AS employee_name
        FROM shift_rotations r
        JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
        WHERE r.company_id = ?
        ORDER BY LOWER(e.name) ASC, r.effective_from_month DESC, r.id DESC
      `).all(company.id);
      return {
        status: 200,
        body: {
          shifts: shiftRows.map(shiftModel.shiftView),
          rotations: rotationRows.map(shiftModel.rotationView)
        }
      };
    }

    async function adminCreateShift(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const normalized = shiftModel.normalizeShift(body);
      if (!normalized.ok) throw new HttpError(400, 'invalid', normalized.error);
      const shift = normalized.shift;
      if (await db.prepare('SELECT id FROM shifts WHERE company_id = ? AND lower(name) = lower(?)').get(company.id, shift.name)) {
        throw new HttpError(409, 'duplicate', 'Ya existe un turno con ese nombre');
      }
      const nowMs = currentMs();
      const insert = await db.prepare(
        'INSERT INTO shifts (company_id, name, start_time, end_time, workdays, daily_ordinary_minutes, sort_order, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id'
      ).run(company.id, shift.name, shift.startTime, shift.endTime, JSON.stringify(shift.workdays),
        shift.dailyOrdinaryMinutes, shift.sortOrder, shift.active ? 1 : 0, nowMs, nowMs);
      const row = await db.prepare('SELECT * FROM shifts WHERE company_id = ? AND id = ?').get(company.id, insert.lastInsertRowid);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'shift.created',
        entity: 'shift',
        entityId: row.id,
        details: {
          name: shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          workdays: shift.workdays,
          dailyOrdinaryMinutes: shift.dailyOrdinaryMinutes,
          sortOrder: shift.sortOrder,
          active: shift.active
        },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 201, body: { shift: shiftModel.shiftView(row) } };
    }

    async function adminUpdateShift(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de turno inválido');
      const row = await db.prepare('SELECT * FROM shifts WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Turno no encontrado');
      const input = {
        name: Object.prototype.hasOwnProperty.call(body, 'name') ? body.name : row.name,
        startTime: Object.prototype.hasOwnProperty.call(body, 'startTime') ? body.startTime : row.start_time,
        endTime: Object.prototype.hasOwnProperty.call(body, 'endTime') ? body.endTime : row.end_time,
        workdays: Object.prototype.hasOwnProperty.call(body, 'workdays') ? body.workdays : shiftModel.parseWorkdays(row.workdays),
        dailyOrdinaryMinutes: Object.prototype.hasOwnProperty.call(body, 'dailyOrdinaryMinutes') ? body.dailyOrdinaryMinutes : row.daily_ordinary_minutes,
        sortOrder: Object.prototype.hasOwnProperty.call(body, 'sortOrder') ? body.sortOrder : row.sort_order,
        active: Object.prototype.hasOwnProperty.call(body, 'active') ? body.active : !!row.active
      };
      const normalized = shiftModel.normalizeShift(input);
      if (!normalized.ok) throw new HttpError(400, 'invalid', normalized.error);
      const shift = normalized.shift;
      if (await db.prepare(
        'SELECT id FROM shifts WHERE company_id = ? AND lower(name) = lower(?) AND id <> ?'
      ).get(company.id, shift.name, id)) {
        throw new HttpError(409, 'duplicate', 'Ya existe un turno con ese nombre');
      }
      const nowMs = currentMs();
      await db.prepare(
        'UPDATE shifts SET name = ?, start_time = ?, end_time = ?, workdays = ?, daily_ordinary_minutes = ?, sort_order = ?, active = ?, updated_at = ? WHERE company_id = ? AND id = ?'
      ).run(shift.name, shift.startTime, shift.endTime, JSON.stringify(shift.workdays),
        shift.dailyOrdinaryMinutes, shift.sortOrder, shift.active ? 1 : 0, nowMs, company.id, id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'shift.updated',
        entity: 'shift',
        entityId: id,
        details: {
          name: shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          workdays: shift.workdays,
          dailyOrdinaryMinutes: shift.dailyOrdinaryMinutes,
          sortOrder: shift.sortOrder,
          active: shift.active,
          previous: {
            name: row.name,
            startTime: row.start_time,
            endTime: row.end_time,
            workdays: shiftModel.parseWorkdays(row.workdays),
            dailyOrdinaryMinutes: row.daily_ordinary_minutes,
            sortOrder: row.sort_order,
            active: !!row.active
          }
        },
        ip: clientIp(req),
        at: nowMs
      });
      const updated = await db.prepare('SELECT * FROM shifts WHERE company_id = ? AND id = ?').get(company.id, id);
      return { status: 200, body: { shift: shiftModel.shiftView(updated) } };
    }

    async function adminDeleteShift(req, params) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de turno inválido');
      const row = await db.prepare('SELECT * FROM shifts WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Turno no encontrado');
      await db.prepare('DELETE FROM shifts WHERE company_id = ? AND id = ?').run(company.id, id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'shift.deleted',
        entity: 'shift',
        entityId: id,
        details: {
          name: row.name,
          startTime: row.start_time,
          endTime: row.end_time,
          workdays: shiftModel.parseWorkdays(row.workdays),
          dailyOrdinaryMinutes: row.daily_ordinary_minutes,
          sortOrder: row.sort_order
        },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    async function adminSaveShiftRotation(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const employeeId = parseId(body.employeeId);
      if (!employeeId) throw new HttpError(400, 'invalid', 'Selecciona un empleado');
      const employee = await db.prepare('SELECT id, code, name FROM employees WHERE company_id = ? AND id = ?').get(company.id, employeeId);
      if (!employee) throw new HttpError(404, 'not_found', 'Empleado no encontrado');
      const effectiveFromMonth = shiftModel.normalizeEffectiveMonth(body.effectiveFromMonth);
      if (!effectiveFromMonth) throw new HttpError(400, 'invalid', 'El mes de vigencia de la rotación no es válido');
      const startShiftId = parseId(body.startShiftId);
      if (!startShiftId) throw new HttpError(400, 'invalid', 'Selecciona el turno inicial');
      const activeShifts = await db.prepare(
        'SELECT * FROM shifts WHERE company_id = ? AND active = 1 ORDER BY sort_order ASC, id ASC'
      ).all(company.id);
      if (!activeShifts.length) throw new HttpError(400, 'invalid', 'Crea al menos un turno activo antes de asignar una rotación');
      const pattern = shiftModel.buildPattern(activeShifts, startShiftId);
      if (!pattern) throw new HttpError(400, 'invalid', 'El turno inicial no está activo');
      const nowMs = currentMs();
      const existing = await db.prepare(
        'SELECT id FROM shift_rotations WHERE company_id = ? AND employee_id = ? AND effective_from_month = ?'
      ).get(company.id, employeeId, effectiveFromMonth);
      let rotationId;
      if (existing) {
        await db.prepare(
          'UPDATE shift_rotations SET pattern = ?, created_by = ?, created_at = ? WHERE company_id = ? AND id = ?'
        ).run(JSON.stringify(pattern), adminCtx.admin.id, nowMs, company.id, existing.id);
        rotationId = existing.id;
      } else {
        const insert = await db.prepare(
          'INSERT INTO shift_rotations (company_id, employee_id, effective_from_month, pattern, created_by, created_at) VALUES (?,?,?,?,?,?) RETURNING id'
        ).run(company.id, employeeId, effectiveFromMonth, JSON.stringify(pattern), adminCtx.admin.id, nowMs);
        rotationId = insert.lastInsertRowid;
      }
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: existing ? 'shift.rotation.updated' : 'shift.rotation.created',
        entity: 'shift_rotation',
        entityId: rotationId,
        details: {
          employeeId,
          employeeCode: employee.code,
          effectiveFromMonth,
          pattern: pattern.map((item) => ({
            shiftId: item.shiftId,
            name: item.name,
            startTime: item.startTime,
            endTime: item.endTime,
            workdays: item.workdays,
            dailyOrdinaryMinutes: item.dailyOrdinaryMinutes
          }))
        },
        ip: clientIp(req),
        at: nowMs
      });
      const row = await db.prepare(`
        SELECT r.*, e.code AS employee_code, e.name AS employee_name
        FROM shift_rotations r
        JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
        WHERE r.company_id = ? AND r.id = ?
      `).get(company.id, rotationId);
      return { status: 200, body: { rotation: shiftModel.rotationView(row), created: !existing } };
    }

    async function adminDeleteShiftRotation(req, params) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de rotación inválido');
      const row = await db.prepare(`
        SELECT r.*, e.code AS employee_code, e.name AS employee_name
        FROM shift_rotations r
        JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
        WHERE r.company_id = ? AND r.id = ?
      `).get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Rotación no encontrada');
      await db.prepare('DELETE FROM shift_rotations WHERE company_id = ? AND id = ?').run(company.id, id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'shift.rotation.deleted',
        entity: 'shift_rotation',
        entityId: id,
        details: {
          employeeId: row.employee_id,
          employeeCode: row.employee_code,
          effectiveFromMonth: row.effective_from_month,
          pattern: shiftModel.parsePattern(row.pattern)
        },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    async function employeeSiteId(value, companyId) {
      if (value === null || value === undefined || value === '') return null;
      const id = parseId(value);
      if (!id) throw new HttpError(400, 'invalid', 'El centro de trabajo no es válido');
      const site = await db.prepare('SELECT id FROM sites WHERE company_id = ? AND id = ?').get(companyId, id);
      if (!site) throw new HttpError(400, 'invalid', 'El centro de trabajo no pertenece a la empresa');
      return id;
    }

    async function adminCreateEmployee(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const code = validators.normalizeCode(body.code);
      if (!code) throw new HttpError(400, 'invalid', 'El código debe tener de 1 a 8 dígitos');
      const name = textField(body.name, 'El nombre legal', { max: 80 });
      const role = textField(body.role, 'El puesto o área', { max: 80 });
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
      if (!validators.isValidPin(pin)) throw new HttpError(400, 'invalid', 'El PIN debe tener de 4 a 8 dígitos');
      const phone = optionalPhone(body.phone, null, company.country);
      const siteId = await employeeSiteId(body.siteId, company.id);

      if (await db.prepare('SELECT id FROM employees WHERE company_id = ? AND code = ?').get(company.id, code)) {
        throw new HttpError(409, 'duplicate_code', 'Ya existe un empleado con ese código');
      }
      if (phone && await db.prepare('SELECT id FROM employees WHERE company_id = ? AND phone = ?').get(company.id, phone)) {
        throw new HttpError(409, 'duplicate_phone', 'Ese teléfono ya está registrado para otro empleado');
      }

      const nowMs = currentMs();
      const insert = await db.prepare(
        'INSERT INTO employees (company_id, code, name, role, phone, site_id, pin_hash, active, created_at) VALUES (?,?,?,?,?,?,?,1,?) RETURNING id'
      ).run(company.id, code, name, role, phone, siteId, auth.hashSecret(pin), nowMs);
      const id = insert.lastInsertRowid;
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'employee.created',
        entity: 'employee',
        entityId: id,
        details: { code, name, role, siteId, hasPhone: !!phone },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 201, body: { employee: await adminEmployeeView(company.id, id) } };
    }

    async function adminUpdateEmployee(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de empleado inválido');
      const row = await db.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Empleado no encontrado');

      const updates = [];
      const paramsList = [];
      const auditChanges = {};
      const previousValues = {};
      let phoneChanged = false;

      if (Object.prototype.hasOwnProperty.call(body, 'name')) {
        const name = textField(body.name, 'El nombre legal', { max: 80 });
        previousValues.name = row.name;
        updates.push('name = ?'); paramsList.push(name); auditChanges.name = name;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'role')) {
        const role = textField(body.role, 'El puesto o área', { max: 80 });
        previousValues.role = row.role || '';
        updates.push('role = ?'); paramsList.push(role); auditChanges.role = role;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'phone')) {
        const phone = optionalPhone(body.phone, row.phone, company.country);
        phoneChanged = phone !== (row.phone || null);
        if (phone) {
          const dup = await db.prepare('SELECT id FROM employees WHERE company_id = ? AND phone = ? AND id <> ?').get(company.id, phone, id);
          if (dup) throw new HttpError(409, 'duplicate_phone', 'Ese teléfono ya está registrado para otro empleado');
        }
        previousValues.phone = row.phone || '';
        updates.push('phone = ?'); paramsList.push(phone); auditChanges.phone = phone || '';
      }
      if (Object.prototype.hasOwnProperty.call(body, 'siteId')) {
        const siteId = await employeeSiteId(body.siteId, company.id);
        previousValues.siteId = row.site_id || null;
        updates.push('site_id = ?'); paramsList.push(siteId); auditChanges.siteId = siteId;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'pin')) {
        const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
        if (!validators.isValidPin(pin)) throw new HttpError(400, 'invalid', 'El PIN debe tener de 4 a 8 dígitos');
        updates.push('pin_hash = ?'); paramsList.push(auth.hashSecret(pin)); auditChanges.pinReset = true;
      }
      let activeChanged = false;
      if (Object.prototype.hasOwnProperty.call(body, 'active')) {
        if (typeof body.active !== 'boolean') throw new HttpError(400, 'invalid', 'El estado debe ser verdadero o falso');
        previousValues.active = !!row.active;
        activeChanged = body.active !== !!row.active;
        updates.push('active = ?'); paramsList.push(body.active ? 1 : 0);
        if (body.active && !row.active) {
          updates.push('deactivated_at = ?'); paramsList.push(null);
        } else if (!body.active && row.active) {
          updates.push('deactivated_at = ?'); paramsList.push(currentMs());
        }
        auditChanges.active = body.active;
      }

      if (!updates.length) return { status: 200, body: { employee: await adminEmployeeView(company.id, id) } };

      paramsList.push(company.id, id);
      await db.prepare('UPDATE employees SET ' + updates.join(', ') + ' WHERE company_id = ? AND id = ?').run(...paramsList);
      if (auditChanges.pinReset || activeChanged) {
        await auth.destroySessionsForUser(db, {
          companyId: company.id,
          userType: 'employee',
          userId: id
        });
        auditChanges.sessionsRevoked = true;
      }
      if (auditChanges.pinReset || activeChanged || phoneChanged) {
        auditChanges.channelsRevoked = await channelLinking.revokeEmployeeLinks(db, {
          companyId: company.id,
          employeeId: id
        });
      }
      auditChanges.previousValues = previousValues;
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'employee.updated',
        entity: 'employee',
        entityId: id,
        details: auditChanges,
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { employee: await adminEmployeeView(company.id, id) } };
    }

    async function adminRevokeEmployeeLinks(req, params) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de empleado inválido');
      const employee = await db.prepare(
        'SELECT id, code, name FROM employees WHERE company_id = ? AND id = ?'
      ).get(company.id, id);
      if (!employee) throw new HttpError(404, 'not_found', 'Empleado no encontrado');
      const revoked = await channelLinking.revokeEmployeeLinks(db, {
        companyId: company.id,
        employeeId: id
      });
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'employee.channels_revoked',
        entity: 'employee',
        entityId: id,
        details: Object.assign({ manual: true }, revoked),
        ip: clientIp(req),
        at: currentMs()
      });
      return {
        status: 200,
        body: {
          revoked: revoked,
          employee: await adminEmployeeView(company.id, id)
        }
      };
    }

    async function adminCreateManualPunch(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const employeeId = parseId(body.employeeId);
      if (!employeeId) throw new HttpError(400, 'invalid', 'Selecciona un empleado');
      if (body.kind !== 'in' && body.kind !== 'out') throw new HttpError(400, 'invalid', 'Selecciona entrada o salida');
      const at = time.dateTimeToMs(String(body.date || ''), String(body.time || ''), company.timezone);
      if (at === null) throw new HttpError(400, 'invalid', 'La fecha o la hora no son válidas');
      const reason = textField(body.reason, 'El motivo', { min: 3, max: 300 });
      let alternative = false;
      if (body.alternative !== undefined) {
        if (typeof body.alternative !== 'boolean') {
          throw new HttpError(400, 'invalid', 'El indicador de registro alternativo debe ser verdadero o falso');
        }
        alternative = body.alternative;
      }
      let evidence = null;
      let responsible = null;
      if (alternative) {
        evidence = textField(body.evidence, 'La evidencia', { min: 3, max: 300 });
        responsible = textField(body.responsible, 'El responsable de la captura', { min: 3, max: 150 });
      }
      const result = await domain.insertManualPunch(db, {
        companyId: company.id,
        employeeId,
        kind: body.kind,
        at,
        note: reason,
        alternative,
        evidence,
        responsible,
        adminId: adminCtx.admin.id,
        ip: clientIp(req),
        now: currentMs(),
        backdateDays: config.backdateDays
      });
      if (!result.ok) {
        const status = result.error === 'not_found' ? 404 : (result.error === 'sequence' || result.error === 'duplicate_time') ? 409 : 400;
        throw new HttpError(status, result.error || 'error', result.message || 'No se pudo agregar el registro');
      }
      return { status: 201, body: { ok: true, punch: serializePunch(result.punch) } };
    }

    async function adminVoidPunch(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de marca inválido');
      const reason = textField(body.reason, 'El motivo', { min: 3, max: 300 });
      const result = await domain.voidPunch(db, {
        companyId: company.id,
        punchId: id,
        reason,
        adminId: adminCtx.admin.id,
        ip: clientIp(req),
        now: currentMs()
      });
      if (!result.ok) {
        const status = result.error === 'not_found' ? 404 : result.error === 'missing_reason' ? 400 : 409;
        throw new HttpError(status, result.error || 'error', result.message || 'No se pudo anular la marca');
      }
      return { status: 200, body: { ok: true, punch: serializePunch(result.punch) } };
    }

    async function adminRegularizeAlternativePunch(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de marca inválido');
      const note = textField(body.note, 'La nota de regularización', { min: 3, max: 300 });
      const result = await domain.regularizeAlternativePunch(db, {
        companyId: company.id,
        punchId: id,
        note,
        adminId: adminCtx.admin.id,
        ip: clientIp(req),
        now: currentMs()
      });
      if (!result.ok) {
        const status = result.error === 'not_found' ? 404 : result.error === 'missing_note' ? 400 : 409;
        throw new HttpError(status, result.error || 'error', result.message || 'No se pudo regularizar el registro');
      }
      const regularizingAdmin = await db.prepare(
        'SELECT username FROM admins WHERE company_id = ? AND id = ?'
      ).get(company.id, result.regularization.adminId);
      const punch = serializePunch(Object.assign({}, result.punch, {
        regularized: true,
        regularized_at: result.regularization.regularizedAt,
        regularized_by: regularizingAdmin ? regularizingAdmin.username : adminCtx.admin.username,
        regularization_note: result.regularization.note
      }));
      return {
        status: 200,
        body: { ok: true, already: result.already, punch, regularization: result.regularization }
      };
    }

    async function adminAudit(req, url) {
      const company = req.company;
      await requireAdmin(req);
      let limit = Number(url.searchParams.get('limit') || 200);
      if (!Number.isInteger(limit) || limit < 1) limit = 200;
      limit = Math.min(limit, 500);
      const rows = await db.prepare('SELECT * FROM audit_log WHERE company_id = ? ORDER BY at DESC, id DESC LIMIT ?').all(company.id, limit);
      return {
        status: 200,
        body: {
          entries: rows.map((row) => {
            let details = null;
            if (row.details) {
              try { details = JSON.parse(row.details); } catch (_) { details = row.details; }
            }
            return {
              id: row.id,
              at: row.at,
              actorType: row.actor_type,
              actorId: row.actor_id,
              actorLabel: row.actor_label,
              action: row.action,
              entity: row.entity,
              entityId: row.entity_id,
              details,
              ip: row.ip
            };
          })
        }
      };
    }

    async function adminIntegrity(req) {
      const company = req.company;
      await requireAdmin(req);
      const result = await integrity.verifyCompanyAudit(db, company.id);
      return {
        status: 200,
        body: {
          ok: result.ok,
          entries: result.entries,
          head: result.head,
          problems: result.problems,
          totalProblems: result.totalProblems,
          checkedAt: currentMs()
        }
      };
    }

    async function adminVerifyReportIntegrity(req, body) {
      const company = req.company;
      await requireAdmin(req);
      const employeeId = parseId(body && body.employeeId);
      if (!employeeId) throw new HttpError(400, 'invalid', 'Id de empleado inválido');
      const weekStart = time.normalizeWeekStart(body && body.week);
      if (!weekStart) throw new HttpError(400, 'bad_week', 'La semana no es válida');
      const hash = body && typeof body.hash === 'string' ? body.hash.trim().toLowerCase() : '';
      if (!/^[0-9a-f]{64}$/.test(hash)) {
        throw new HttpError(400, 'invalid_hash', 'El hash del reporte debe tener 64 caracteres hexadecimales');
      }
      const employee = await db.prepare(
        'SELECT id FROM employees WHERE company_id = ? AND id = ?'
      ).get(company.id, employeeId);
      if (!employee) throw new HttpError(404, 'not_found', 'Empleado no encontrado');
      const report = await domain.buildWeekReport(db, {
        companyId: company.id,
        employeeId: employeeId,
        weekStart: weekStart,
        tz: company.timezone,
        now: currentMs()
      });
      return {
        status: 200,
        body: {
          ok: report.hash === hash,
          matches: report.hash === hash,
          employee: report.employee,
          weekStart: report.weekStart,
          weekEnd: report.weekEnd,
          hash: report.hash,
          providedHash: hash,
          acceptance: report.acceptance
        }
      };
    }

    const EMPLOYEE_GROUP_SELECT = `
      SELECT g.id, g.name, g.created_at, g.updated_at,
        COUNT(m.employee_id)::int AS member_count,
        COUNT(*) FILTER (WHERE e.active = 1)::int AS active_member_count,
        COUNT(*) FILTER (WHERE e.active = 1 AND EXISTS (
          SELECT 1 FROM telegram_links tl
          WHERE tl.company_id = e.company_id AND tl.employee_id = e.id
        ))::int AS telegram_recipients
      FROM employee_groups g
      LEFT JOIN employee_group_members m ON m.group_id = g.id AND m.company_id = g.company_id
      LEFT JOIN employees e ON e.id = m.employee_id AND e.company_id = m.company_id
    `;

    function employeeGroupView(row, memberIds) {
      return {
        id: row.id,
        name: row.name,
        memberIds: memberIds,
        memberCount: row.member_count,
        activeMemberCount: row.active_member_count,
        telegramRecipients: row.telegram_recipients,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      };
    }

    async function employeeGroupViewFor(companyId, id) {
      const row = await db.prepare(
        EMPLOYEE_GROUP_SELECT + ' WHERE g.company_id = ? AND g.id = ? GROUP BY g.id'
      ).get(companyId, id);
      if (!row) return null;
      const members = await db.prepare(
        'SELECT employee_id FROM employee_group_members WHERE company_id = ? AND group_id = ? ORDER BY employee_id ASC'
      ).all(companyId, id);
      return employeeGroupView(row, members.map((item) => item.employee_id));
    }

    async function normalizeGroupMemberIds(value, companyId) {
      if (value === undefined) return undefined;
      if (value === null) return [];
      if (!Array.isArray(value)) throw new HttpError(400, 'invalid', 'Los empleados del grupo deben ser una lista');
      const ids = [];
      for (const raw of value) {
        const id = parseId(raw);
        if (!id) throw new HttpError(400, 'invalid', 'Uno de los empleados del grupo no es válido');
        if (!ids.includes(id)) ids.push(id);
      }
      for (const id of ids) {
        const employee = await db.prepare('SELECT id FROM employees WHERE company_id = ? AND id = ?').get(companyId, id);
        if (!employee) throw new HttpError(400, 'invalid', 'Uno de los empleados del grupo no pertenece a la empresa');
      }
      return ids;
    }

    function validateEmployeeGroupName(raw) {
      const name = textField(raw, 'El nombre del grupo', { max: 80 });
      if (name.toLowerCase() === 'todos') {
        throw new HttpError(400, 'invalid', 'El nombre Todos está reservado para el envío a todos los empleados');
      }
      return name;
    }

    async function adminEmployeeGroups(req) {
      const company = req.company;
      await requireAdmin(req);
      const rows = await db.prepare(
        EMPLOYEE_GROUP_SELECT + ' WHERE g.company_id = ? GROUP BY g.id ORDER BY LOWER(g.name) ASC, g.id ASC'
      ).all(company.id);
      const memberRows = await db.prepare(
        'SELECT group_id, employee_id FROM employee_group_members WHERE company_id = ? ORDER BY employee_id ASC'
      ).all(company.id);
      const membersByGroup = new Map();
      for (const row of memberRows) {
        const list = membersByGroup.get(row.group_id) || [];
        list.push(row.employee_id);
        membersByGroup.set(row.group_id, list);
      }
      return {
        status: 200,
        body: {
          groups: rows.map((row) => employeeGroupView(row, membersByGroup.get(row.id) || []))
        }
      };
    }

    async function adminCreateEmployeeGroup(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const name = validateEmployeeGroupName(body.name);
      const memberIds = await normalizeGroupMemberIds(body.employeeIds === undefined ? [] : body.employeeIds, company.id);
      if (await db.prepare(
        'SELECT id FROM employee_groups WHERE company_id = ? AND lower(name) = lower(?)'
      ).get(company.id, name)) {
        throw new HttpError(409, 'duplicate', 'Ya existe un grupo con ese nombre');
      }
      const nowMs = currentMs();
      let groupId;
      try {
        groupId = await db.tx(async (tx) => {
          const inserted = await tx.prepare(
            'INSERT INTO employee_groups (company_id, name, created_at, updated_at) VALUES (?,?,?,?) RETURNING id'
          ).run(company.id, name, nowMs, nowMs);
          const id = inserted.lastInsertRowid;
          for (const employeeId of memberIds) {
            await tx.prepare(
              'INSERT INTO employee_group_members (company_id, group_id, employee_id) VALUES (?,?,?)'
            ).run(company.id, id, employeeId);
          }
          await domain.writeAudit(tx, {
            companyId: company.id,
            actorType: 'admin',
            actorId: adminCtx.admin.id,
            actorLabel: adminCtx.admin.username,
            action: 'employee_group.created',
            entity: 'employee_group',
            entityId: id,
            details: { name, memberIds },
            ip: clientIp(req),
            at: nowMs
          });
          return id;
        });
      } catch (error) {
        if (error && error.code === '23505') throw new HttpError(409, 'duplicate', 'Ya existe un grupo con ese nombre');
        throw error;
      }
      return { status: 201, body: { group: await employeeGroupViewFor(company.id, groupId) } };
    }

    async function adminUpdateEmployeeGroup(req, params, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de grupo inválido');
      const existing = await db.prepare('SELECT * FROM employee_groups WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!existing) throw new HttpError(404, 'not_found', 'Grupo de empleados no encontrado');
      let name = existing.name;
      if (Object.prototype.hasOwnProperty.call(body, 'name')) name = validateEmployeeGroupName(body.name);
      const memberIds = await normalizeGroupMemberIds(body.employeeIds, company.id);
      if (name.toLowerCase() !== existing.name.toLowerCase() || name !== existing.name) {
        if (await db.prepare(
          'SELECT id FROM employee_groups WHERE company_id = ? AND lower(name) = lower(?) AND id <> ?'
        ).get(company.id, name, id)) {
          throw new HttpError(409, 'duplicate', 'Ya existe un grupo con ese nombre');
        }
      }
      const previousMembers = await db.prepare(
        'SELECT employee_id FROM employee_group_members WHERE company_id = ? AND group_id = ? ORDER BY employee_id ASC'
      ).all(company.id, id);
      const previousMemberIds = previousMembers.map((row) => row.employee_id);
      const nowMs = currentMs();
      if (name === existing.name && memberIds === undefined) {
        return { status: 200, body: { group: await employeeGroupViewFor(company.id, id) } };
      }
      try {
        await db.tx(async (tx) => {
          await tx.prepare('UPDATE employee_groups SET name = ?, updated_at = ? WHERE company_id = ? AND id = ?')
            .run(name, nowMs, company.id, id);
          if (memberIds !== undefined) {
            await tx.prepare('DELETE FROM employee_group_members WHERE company_id = ? AND group_id = ?').run(company.id, id);
            for (const employeeId of memberIds) {
              await tx.prepare(
                'INSERT INTO employee_group_members (company_id, group_id, employee_id) VALUES (?,?,?)'
              ).run(company.id, id, employeeId);
            }
          }
          await domain.writeAudit(tx, {
            companyId: company.id,
            actorType: 'admin',
            actorId: adminCtx.admin.id,
            actorLabel: adminCtx.admin.username,
            action: 'employee_group.updated',
            entity: 'employee_group',
            entityId: id,
            details: {
              name,
              memberIds: memberIds === undefined ? previousMemberIds : memberIds,
              previousName: existing.name,
              previousMemberIds
            },
            ip: clientIp(req),
            at: nowMs
          });
        });
      } catch (error) {
        if (error && error.code === '23505') throw new HttpError(409, 'duplicate', 'Ya existe un grupo con ese nombre');
        throw error;
      }
      return { status: 200, body: { group: await employeeGroupViewFor(company.id, id) } };
    }

    async function adminDeleteEmployeeGroup(req, params) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de grupo inválido');
      const row = await db.prepare('SELECT * FROM employee_groups WHERE company_id = ? AND id = ?').get(company.id, id);
      if (!row) throw new HttpError(404, 'not_found', 'Grupo de empleados no encontrado');
      const memberRows = await db.prepare(
        'SELECT employee_id FROM employee_group_members WHERE company_id = ? AND group_id = ? ORDER BY employee_id ASC'
      ).all(company.id, id);
      await db.prepare('DELETE FROM employee_groups WHERE company_id = ? AND id = ?').run(company.id, id);
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'employee_group.deleted',
        entity: 'employee_group',
        entityId: id,
        details: { name: row.name, memberIds: memberRows.map((item) => item.employee_id) },
        ip: clientIp(req),
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    async function adminTelegramAudience(req, url) {
      const company = req.company;
      await requireAdmin(req);
      const runtime = await tenantChannelRuntime(company.id, 'telegram');
      let group = null;
      const groupParam = url.searchParams.get('groupId');
      if (groupParam) {
        const groupId = parseId(groupParam);
        if (!groupId) throw new HttpError(400, 'invalid', 'Grupo de empleados inválido');
        group = await db.prepare('SELECT id, name FROM employee_groups WHERE company_id = ? AND id = ?').get(company.id, groupId);
        if (!group) throw new HttpError(404, 'not_found', 'Grupo de empleados no encontrado');
      }
      const counts = group
        ? await db.prepare(`
            SELECT
              COUNT(*) FILTER (WHERE e.active = 1)::int AS active_employees,
              COUNT(*) FILTER (WHERE e.active = 1 AND EXISTS (
                SELECT 1 FROM telegram_links tl
                WHERE tl.company_id = e.company_id AND tl.employee_id = e.id
              ))::int AS recipients
            FROM employee_group_members m
            JOIN employees e ON e.id = m.employee_id AND e.company_id = m.company_id
            WHERE m.company_id = ? AND m.group_id = ?
          `).get(company.id, group.id)
        : await db.prepare(`
            SELECT
              COUNT(*) FILTER (WHERE active = 1)::int AS active_employees,
              COUNT(*) FILTER (WHERE active = 1 AND EXISTS (
                SELECT 1 FROM telegram_links tl
                WHERE tl.company_id = employees.company_id AND tl.employee_id = employees.id
              ))::int AS recipients
            FROM employees
            WHERE company_id = ?
          `).get(company.id);
      return {
        status: 200,
        body: {
          channel: {
            configured: !!(runtime && runtime.configured),
            enabled: !!(runtime && runtime.enabled),
            mode: runtime && runtime.mode ? runtime.mode : null,
            source: runtime && runtime.source ? runtime.source : 'company',
            dryRun: !!(runtime && runtime.dryRun),
            missing: runtime && Array.isArray(runtime.missing) ? runtime.missing : []
          },
          activeEmployees: counts ? counts.active_employees : 0,
          recipients: counts ? counts.recipients : 0,
          group: group ? { id: group.id, name: group.name } : null
        }
      };
    }

    async function adminSendTelegramBroadcast(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const message = body && typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) throw new HttpError(400, 'invalid', 'Escribe el mensaje del comunicado');
      const rawImage = body && typeof body.imageDataUrl === 'string' && body.imageDataUrl ? body.imageDataUrl : null;
      let image = null;
      if (rawImage) {
        image = validators.normalizeImageDataUrl(rawImage, validators.MAX_MESSAGE_IMAGE_BYTES);
        if (!image) {
          throw new HttpError(400, 'invalid_image', 'La imagen adjunta debe ser JPG, PNG o WebP y no exceder 5 MB');
        }
      }
      const maxLength = image ? TELEGRAM_BROADCAST_CAPTION_MAX_LENGTH : TELEGRAM_BROADCAST_MAX_LENGTH;
      if (message.length > maxLength) {
        throw new HttpError(400, 'invalid', image
          ? 'El mensaje con imagen no puede exceder ' + TELEGRAM_BROADCAST_CAPTION_MAX_LENGTH + ' caracteres'
          : 'El mensaje no puede exceder ' + TELEGRAM_BROADCAST_MAX_LENGTH + ' caracteres');
      }
      let group = null;
      if (body && body.groupId !== undefined && body.groupId !== null && body.groupId !== '') {
        const groupId = parseId(body.groupId);
        if (!groupId) throw new HttpError(400, 'invalid', 'Grupo de empleados inválido');
        group = await db.prepare('SELECT id, name FROM employee_groups WHERE company_id = ? AND id = ?').get(company.id, groupId);
        if (!group) throw new HttpError(404, 'not_found', 'Grupo de empleados no encontrado');
      }
      if (!telegramBroadcastLimiter.tryAcquire('telegram-broadcast|' + company.id)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados comunicados. Espera un momento antes de enviar otro');
      }
      if (telegramBroadcastLocks.has(company.id)) {
        throw new HttpError(409, 'busy', 'Ya hay un comunicado enviándose; espera a que termine');
      }
      const runtime = await tenantChannelRuntime(company.id, 'telegram');
      if (!runtime.configured) {
        throw new HttpError(409, 'telegram_not_configured', 'El canal de Telegram no está configurado');
      }
      if (!runtime.enabled) {
        throw new HttpError(409, 'telegram_disabled', 'El canal de Telegram está desactivado');
      }
      if (runtime.dryRun) {
        throw new HttpError(409, 'telegram_dry_run', 'El canal de Telegram está en modo de prueba; desactívalo para enviar comunicados');
      }
      const recipients = group
        ? await db.prepare(`
            SELECT e.id, e.code, e.name, tl.chat_id
            FROM telegram_links tl
            JOIN employees e ON e.id = tl.employee_id AND e.company_id = tl.company_id
            JOIN employee_group_members gm ON gm.company_id = tl.company_id AND gm.employee_id = e.id AND gm.group_id = ?
            WHERE tl.company_id = ? AND e.active = 1
            ORDER BY e.id
          `).all(group.id, company.id)
        : await db.prepare(`
            SELECT e.id, e.code, e.name, tl.chat_id
            FROM telegram_links tl
            JOIN employees e ON e.id = tl.employee_id AND e.company_id = tl.company_id
            WHERE tl.company_id = ? AND e.active = 1
            ORDER BY e.id
          `).all(company.id);
      if (!recipients.length) {
        throw new HttpError(409, 'no_recipients', group
          ? 'No hay empleados activos con Telegram vinculado en el grupo ' + group.name
          : 'No hay empleados activos con Telegram vinculado');
      }
      const photo = image
        ? {
          buffer: image.buffer,
          mime: image.mime,
          name: 'comunicado.' + (image.mime === 'image/png' ? 'png' : image.mime === 'image/webp' ? 'webp' : 'jpg')
        }
        : null;
      telegramBroadcastLocks.add(company.id);
      let sent = 0;
      const failures = [];
      try {
        for (let i = 0; i < recipients.length; i += 1) {
          const recipient = recipients[i];
          try {
            await telegram.sendTelegramReply(runtime, { chatId: recipient.chat_id, text: message, photo });
            sent += 1;
          } catch (error) {
            failures.push({
              employeeId: recipient.id,
              code: recipient.code,
              name: recipient.name,
              error: error.message
            });
          }
          if (i < recipients.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, TELEGRAM_BROADCAST_INTERVAL_MS));
          }
        }
      } finally {
        telegramBroadcastLocks.delete(company.id);
      }
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'telegram.broadcast',
        entity: 'telegram_broadcast',
        entityId: null,
        details: {
          total: recipients.length,
          sent,
          failed: failures.length,
          messageLength: message.length,
          withImage: !!image,
          imageBytes: image ? image.bytes : 0,
          groupId: group ? group.id : null,
          groupName: group ? group.name : null
        },
        ip: clientIp(req),
        at: currentMs()
      });
      return {
        status: 200,
        body: {
          ok: true,
          total: recipients.length,
          sent,
          failed: failures.length,
          failures: failures.slice(0, 20),
          group: group ? { id: group.id, name: group.name } : null
        }
      };
    }

    async function adminChangePassword(req, body) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const existing = await db.prepare('SELECT password_hash FROM admins WHERE company_id = ? AND id = ?').get(company.id, adminCtx.admin.id);
      const ip = clientIp(req);
      const key = 'passchange|' + company.slug + '|' + adminCtx.admin.id + '|' + ip;
      if (limiter.isBlocked(key)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      if (!existing || !(await auth.verifySecretAsync(currentPassword, existing.password_hash))) {
        limiter.recordFailure(key);
        throw new HttpError(401, 'invalid_credentials', 'La contraseña actual no es correcta');
      }
      limiter.clear(key);
      if (!validators.isValidPassword(newPassword)) {
        throw new HttpError(400, 'invalid', 'La nueva contraseña debe tener al menos 10 caracteres');
      }
      if (newPassword === currentPassword) {
        throw new HttpError(400, 'invalid', 'La nueva contraseña debe ser diferente');
      }
      await db.prepare('UPDATE admins SET password_hash = ? WHERE company_id = ? AND id = ?').run(auth.hashSecret(newPassword), company.id, adminCtx.admin.id);
      await db.prepare('DELETE FROM admin_password_reset_tokens WHERE company_id = ? AND admin_id = ?').run(company.id, adminCtx.admin.id);
      await auth.destroySessionsForUser(db, {
        companyId: company.id,
        userType: 'admin',
        userId: adminCtx.admin.id,
        exceptTokenHash: adminCtx.session.token_hash
      });
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'admin.password_changed',
        entity: 'admin',
        entityId: adminCtx.admin.id,
        ip,
        at: currentMs()
      });
      return { status: 200, body: { ok: true } };
    }

    function adminPasswordResetUrl(req, company, token) {
      const scheme = isSecureRequest(req) ? 'https' : 'http';
      return scheme + '://' + company.slug + '.' + config.baseDomain +
        '/password-reset.html?token=' + encodeURIComponent(token);
    }

    async function requestAdminPasswordReset(req, body) {
      const company = req.company;
      const email = parseAdminEmail(body && typeof body === 'object' ? body.email : undefined, true);
      const ip = clientIp(req);
      if (!passwordResetIpLimiter.tryAcquire('forgot-ip|' + ip)) {
        throw new HttpError(429, 'rate_limited', 'Demasiadas solicitudes. Intenta de nuevo más tarde');
      }
      if (!passwordResetEmailLimiter.tryAcquire('forgot-email|' + company.id + '|' + email)) {
        throw new HttpError(429, 'rate_limited', 'Demasiadas solicitudes. Intenta de nuevo más tarde');
      }
      const generic = {
        ok: true,
        message: 'Si el correo corresponde a un administrador activo, recibirás un enlace para restablecer la contraseña.'
      };
      if (!mailer) {
        throw new HttpError(503, 'mail_unavailable', 'La recuperación por correo no está disponible en este momento');
      }
      const admin = await db.prepare(
        'SELECT id, username, email FROM admins WHERE company_id = ? AND lower(email) = ? AND active = 1'
      ).get(company.id, email);
      if (!admin) return { status: 200, body: generic };
      const nowMs = currentMs();
      const token = auth.randomToken(32);
      const tokenHash = auth.hashToken(token);
      const expiresAt = nowMs + config.passwordResetMinutes * 60000;
      await db.tx(async (tx) => {
        await tx.prepare('DELETE FROM admin_password_reset_tokens WHERE company_id = ? AND admin_id = ?').run(company.id, admin.id);
        await tx.prepare(
          'INSERT INTO admin_password_reset_tokens (token_hash, company_id, admin_id, created_at, expires_at, requested_ip) VALUES (?,?,?,?,?,?)'
        ).run(tokenHash, company.id, admin.id, nowMs, expiresAt, ip);
      });
      const message = mail.buildPasswordResetEmail({
        companyName: company.name,
        username: admin.username,
        url: adminPasswordResetUrl(req, company, token),
        expiresMinutes: config.passwordResetMinutes
      });
      try {
        await mailer.sendMail(Object.assign({ to: admin.email }, message));
      } catch (error) {
        await db.prepare('DELETE FROM admin_password_reset_tokens WHERE company_id = ? AND token_hash = ?').run(company.id, tokenHash);
        console.error('[password-reset] no se pudo enviar el correo:', error.message);
        return { status: 200, body: generic };
      }
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'system',
        action: 'admin.password_reset_requested',
        entity: 'admin',
        entityId: admin.id,
        details: { username: admin.username },
        ip,
        at: nowMs
      });
      return { status: 200, body: generic };
    }

    async function resetAdminPasswordWithToken(req, body) {
      const company = req.company;
      const token = body && typeof body.token === 'string' ? body.token.trim() : '';
      const password = body && typeof body.password === 'string' ? body.password : '';
      if (!token) throw new HttpError(400, 'invalid_token', 'El enlace no es válido o ya expiró');
      if (!validators.isValidPassword(password)) {
        throw new HttpError(400, 'invalid', 'La nueva contraseña debe tener al menos 10 caracteres');
      }
      const ip = clientIp(req);
      if (!passwordResetIpLimiter.tryAcquire('reset-ip|' + ip)) {
        throw new HttpError(429, 'rate_limited', 'Demasiadas solicitudes. Intenta de nuevo más tarde');
      }
      const nowMs = currentMs();
      const tokenHash = auth.hashToken(token);
      const admin = await db.tx(async (tx) => {
        const consumed = await tx.prepare(
          'DELETE FROM admin_password_reset_tokens WHERE token_hash = ? AND company_id = ? AND expires_at > ? RETURNING admin_id'
        ).get(tokenHash, company.id, nowMs);
        if (!consumed) return null;
        const target = await tx.prepare(
          'SELECT id, username, active FROM admins WHERE company_id = ? AND id = ?'
        ).get(company.id, consumed.admin_id);
        if (!target || !target.active) return null;
        await tx.prepare('DELETE FROM admin_password_reset_tokens WHERE company_id = ? AND admin_id = ?').run(company.id, target.id);
        await tx.prepare('UPDATE admins SET password_hash = ? WHERE company_id = ? AND id = ?').run(auth.hashSecret(password), company.id, target.id);
        await auth.destroySessionsForUser(tx, {
          companyId: company.id,
          userType: 'admin',
          userId: target.id
        });
        return target;
      });
      if (!admin) throw new HttpError(400, 'invalid_token', 'El enlace no es válido o ya expiró');
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'admin.password_reset',
        entity: 'admin',
        entityId: admin.id,
        details: { via: 'email' },
        ip,
        at: nowMs
      });
      return { status: 200, body: { ok: true } };
    }

    async function adminExport(req, res, url) {
      const company = req.company;
      const adminCtx = await requireAdmin(req);
      const nowMs = currentMs();
      const weekParam = url.searchParams.get('week');
      const weekStart = weekParam ? time.normalizeWeekStart(weekParam) : time.weekStartKey(nowMs, company.timezone);
      if (!weekStart) throw new HttpError(400, 'bad_week', 'La semana no es válida');
      const requestedType = url.searchParams.get('type');
      const type = ['summary', 'punches', 'breaks', 'incidents'].includes(requestedType) ? requestedType : 'punches';
      let employeeFilter = null;
      const empParam = url.searchParams.get('employeeId');
      if (empParam) {
        employeeFilter = parseId(empParam);
        if (!employeeFilter) throw new HttpError(400, 'invalid', 'Id de empleado inválido');
      }
      const data = await domain.buildAdminWeek(db, {
        companyId: company.id,
        weekStart,
        tz: company.timezone,
        now: nowMs
      });
      const lines = [];
      let filename;

      const externalByEmployee = new Map();
      const unknownByEmployee = new Map();
      const sitesByEmployee = new Map();
      const alternativeByEmployee = new Map();
      for (const p of data.punches) {
        if (p.alternative) {
          const alt = alternativeByEmployee.get(p.employeeId) || { total: 0, pending: 0, regularized: 0 };
          alt.total += 1;
          if (p.regularized) alt.regularized += 1;
          else if (p.status === 'active') alt.pending += 1;
          alternativeByEmployee.set(p.employeeId, alt);
        }
        if (p.status === 'active' && p.siteName) {
          const label = p.siteName + (p.siteAddress ? ' — ' + p.siteAddress : '');
          const labels = sitesByEmployee.get(p.employeeId) || new Set();
          labels.add(label);
          sitesByEmployee.set(p.employeeId, labels);
        }
        if (p.status !== 'active') continue;
        if (p.locationKind === 'external') {
          externalByEmployee.set(p.employeeId, (externalByEmployee.get(p.employeeId) || 0) + 1);
        }
        if (p.locationKind === 'unknown') {
          unknownByEmployee.set(p.employeeId, (unknownByEmployee.get(p.employeeId) || 0) + 1);
        }
      }
      const pairByPunchId = new Map();
      for (const report of data.employees) {
        for (const pair of report.pairs) {
          if (pair.inId) pairByPunchId.set(pair.inId, pair);
          if (pair.outId) pairByPunchId.set(pair.outId, pair);
        }
      }
      const incidentsByEmployeeDate = new Map();
      for (const incident of data.incidents) {
        const endDateKey = incident.endDateKey || incident.dateKey;
        for (let keyDate = incident.dateKey; keyDate <= endDateKey; keyDate = time.addDateKey(keyDate, 1)) {
          const key = incident.employeeId + '|' + keyDate;
          const names = incidentsByEmployeeDate.get(key) || [];
          names.push(incident.typeName);
          incidentsByEmployeeDate.set(key, names);
        }
      }

      if (type === 'summary') {
        lines.push(['Semana inicio', 'Semana fin', 'Código', 'Empleado', 'Horas', 'Días con registro', 'Marcas exteriores', 'Marcas sin ubicación', 'Jornada abierta', 'Aceptación', 'Fecha de aceptación', 'Hash del reporte', 'Razón social', 'RFC', 'Domicilio de la empresa', 'Representante legal', 'Puesto o área', 'Centros de trabajo', 'Registros alternativos', 'Alternativos pendientes', 'Alternativos regularizados', 'Horas ordinarias', 'Horas extraordinarias', 'Extra dobles', 'Extra triples', 'Descanso (h)', 'Incidencias', 'Días no laborables', 'Turnos'].join(';'));
        const reports = data.employees.filter((r) => (r.pairs.length > 0 || r.incidents.length > 0) && (!employeeFilter || r.employee.id === employeeFilter));
        for (const report of reports) {
          const acc = report.acceptance;
          const alt = alternativeByEmployee.get(report.employee.id) || { total: 0, pending: 0, regularized: 0 };
          lines.push([
            report.weekStart,
            report.weekEnd,
            report.employee.code,
            report.employee.name,
            (report.totalMs / 3600000).toFixed(2),
            String(report.workedDays),
            String(externalByEmployee.get(report.employee.id) || 0),
            String(unknownByEmployee.get(report.employee.id) || 0),
            report.open ? time.isoLocal(report.open.at, company.timezone) : '',
            !acc ? 'Pendiente' : acc.matches ? 'Aceptado' : 'No vigente',
            acc ? time.isoLocal(acc.acceptedAt, company.timezone) : '',
            report.hash,
            company.legal_name || '',
            company.rfc || '',
            company.legal_address || '',
            company.legal_representative || '',
            report.employee.role || '',
            Array.from(sitesByEmployee.get(report.employee.id) || []).sort().join(' | '),
            String(alt.total),
            String(alt.pending),
            String(alt.regularized),
            (report.summary.ordinaryMs / 3600000).toFixed(2),
            (report.summary.overtimeMs / 3600000).toFixed(2),
            (report.summary.overtimeDoubleMs / 3600000).toFixed(2),
            (report.summary.overtimeTripleMs / 3600000).toFixed(2),
            (report.summary.breakMs / 3600000).toFixed(2),
            String(report.incidents.length),
            String(new Set(report.pairs.filter((pair) => pair.scheduledDay === false).map((pair) => pair.dateKey)).size),
            Array.from(new Set(report.pairs.map((pair) => pair.shiftName).filter(Boolean))).sort().join(' | ')
          ].map(csvField).join(';'));
        }
        filename = 'tlapo_resumen_' + weekStart + '_' + time.addDateKey(weekStart, 6) + '.csv';
      } else if (type === 'punches') {
        lines.push(['Fecha', 'Hora', 'Código', 'Empleado', 'Tipo', 'Estado', 'Origen', 'Ubicación', 'Latitud', 'Longitud', 'Precisión (m)', 'Registrado', 'Nota/Motivo', 'ID', 'Razón social', 'RFC', 'Domicilio de la empresa', 'Representante legal', 'Puesto o área', 'Centro de trabajo', 'Domicilio del centro', 'Registro alternativo', 'Estado de regularización', 'Evidencia', 'Responsable de la captura', 'Regularizado por', 'Fecha de regularización', 'Nota de regularización', 'Jornada laborable', 'Ordinarias (h)', 'Extra dobles (h)', 'Extra triples (h)', 'Descanso (min)', 'Incidencia(s)', 'Turno', 'Horario del turno'].join(';'));
        const punches = data.punches.filter((p) => !employeeFilter || p.employeeId === employeeFilter);
        for (const p of punches) {
          const pairForPunch = pairByPunchId.get(p.id) || null;
          const incidentsForPunch = incidentsByEmployeeDate.get(p.employeeId + '|' + p.dateKey) || [];
          lines.push([
            p.dateKey,
            p.time,
            p.employeeCode,
            p.employeeName,
            p.kind === 'in' ? 'Entrada' : 'Salida',
            p.status === 'voided' ? 'Anulada' : 'Activa',
            p.alternative ? 'Registro alternativo' : sourceLabel(p.source),
            geo.locationFullLabel(p.locationKind, p.locationLabel),
            p.lat === null || p.lat === undefined ? '' : p.lat,
            p.lon === null || p.lon === undefined ? '' : p.lon,
            p.accuracyM === null || p.accuracyM === undefined ? '' : p.accuracyM,
            time.isoLocal(p.createdAt, company.timezone),
            p.note || p.voidReason || '',
            String(p.id),
            company.legal_name || '',
            company.rfc || '',
            company.legal_address || '',
            company.legal_representative || '',
            p.employeeRole || '',
            p.siteName || '',
            p.siteAddress || '',
            p.alternative ? 'Sí' : 'No',
            !p.alternative ? 'No aplica' : (p.regularized ? 'Regularizado' : 'Pendiente'),
            p.alternativeEvidence || '',
            p.alternativeResponsible || '',
            p.regularizedBy || '',
            p.regularizedAt ? time.isoLocal(p.regularizedAt, company.timezone) : '',
            p.regularizationNote || '',
            pairForPunch ? (pairForPunch.scheduledDay ? 'Sí' : 'No') : '',
            pairForPunch && !pairForPunch.open ? (pairForPunch.ordinaryMs / 3600000).toFixed(2) : '',
            pairForPunch && !pairForPunch.open ? (pairForPunch.overtimeDoubleMs / 3600000).toFixed(2) : '',
            pairForPunch && !pairForPunch.open ? (pairForPunch.overtimeTripleMs / 3600000).toFixed(2) : '',
            pairForPunch ? String(Math.round(pairForPunch.breakMs / 60000)) : '',
            incidentsForPunch.join(' | '),
            pairForPunch && pairForPunch.shiftName ? pairForPunch.shiftName : '',
            pairForPunch && pairForPunch.shiftStartTime ? pairForPunch.shiftStartTime + '–' + pairForPunch.shiftEndTime : ''
          ].map(csvField).join(';'));
        }
        filename = 'tlapo_marcas_' + weekStart + '_' + time.addDateKey(weekStart, 6) + '.csv';
      } else if (type === 'breaks') {
        lines.push(['Fecha', 'Inicio', 'Fin', 'Fecha fin', 'Código', 'Empleado', 'Tipo', 'Minutos', 'Nota', 'ID'].join(';'));
        const breaks = data.breaks.filter((item) => !employeeFilter || item.employeeId === employeeFilter);
        for (const item of breaks) {
          lines.push([
            item.dateKey,
            item.startTime,
            item.endTime,
            item.endDateKey,
            item.employeeCode,
            item.employeeName,
            breakKindLabel(item.kind),
            String(item.minutes),
            item.note || '',
            String(item.id)
          ].map(csvField).join(';'));
        }
        filename = 'tlapo_descansos_' + weekStart + '_' + time.addDateKey(weekStart, 6) + '.csv';
      } else if (type === 'incidents') {
        lines.push(['Fecha inicio', 'Fecha fin', 'Código', 'Empleado', 'Tipo', 'Motivo', 'Evidencia', 'Registrado por', 'Registrado', 'ID'].join(';'));
        const incidents = data.incidents.filter((item) => !employeeFilter || item.employeeId === employeeFilter);
        for (const item of incidents) {
          lines.push([
            item.dateKey,
            item.endDateKey || item.dateKey,
            item.employeeCode,
            item.employeeName,
            item.typeName,
            item.reason,
            item.evidence,
            item.createdByUsername || '',
            item.createdAt ? time.isoLocal(item.createdAt, company.timezone) : '',
            String(item.id)
          ].map(csvField).join(';'));
        }
        filename = 'tlapo_incidencias_' + weekStart + '_' + time.addDateKey(weekStart, 6) + '.csv';
      }

      const csv = '\uFEFF' + lines.join('\r\n');
      await domain.writeAudit(db, {
        companyId: company.id,
        actorType: 'admin',
        actorId: adminCtx.admin.id,
        actorLabel: adminCtx.admin.username,
        action: 'export.csv',
        entity: 'export',
        entityId: type + ':' + weekStart,
        details: { type, weekStart, employeeFilter },
        ip: clientIp(req),
        at: nowMs
      });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
      res.setHeader('Cache-Control', 'no-store');
      res.end(csv);
      return null;
    }

    /* ---------- handlers: channels ---------- */

    async function whatsappVerify(req, res, url) {
      const company = req.company;
      const runtime = await tenantChannelRuntime(company.id, 'whatsapp');
      if (runtime.source === 'platform') {
        throw new HttpError(503, 'not_configured', 'WhatsApp usa la cuenta compartida de Tlapo; configura el webhook en la plataforma');
      }
      if (!runtime.verifyToken) throw new HttpError(503, 'not_configured', 'WhatsApp no está configurado');
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');
      if (mode !== 'subscribe' || !token || !safeEqual(token, runtime.verifyToken)) {
        throw new HttpError(403, 'forbidden', 'Verificación de WhatsApp rechazada');
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(String(challenge || ''));
      return null;
    }

    async function whatsappWebhook(req, res) {
      const company = req.company;
      const runtime = await tenantChannelRuntime(company.id, 'whatsapp');
      if (runtime.source === 'platform') {
        throw new HttpError(503, 'not_configured', 'WhatsApp usa la cuenta compartida de Tlapo; configura el webhook en la plataforma');
      }
      if (!runtime.appSecret) {
        throw new HttpError(503, 'not_configured', 'Falta configurar el App Secret de WhatsApp');
      }
      const raw = await readRaw(req, 1024 * 1024);
      const signature = req.headers['x-hub-signature-256'];
      if (!whatsapp.verifySignature(raw, signature, runtime.appSecret)) {
        throw new HttpError(403, 'invalid_signature', 'Firma de webhook inválida');
      }
      let payload;
      try {
        payload = JSON.parse(raw.toString('utf8'));
      } catch (_) {
        throw new HttpError(400, 'bad_json', 'El cuerpo del webhook no es JSON válido');
      }
      if (!runtime.enabled) {
        const incoming = whatsapp.extractMessages(payload);
        for (const item of incoming) {
          try {
            await whatsapp.sendWhatsappMessage(
              runtime,
              item.from,
              'El canal de WhatsApp está desactivado. Usa la app de Tlapo, el kiosco o el otro canal de mensajería si está activo.'
            );
          } catch (error) {
            console.error('[whatsapp] fallo enviando aviso de canal inactivo:', error.message);
          }
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ ok: true }));
        return null;
      }
      const replies = await whatsapp.processWhatsappPayload(db, payload, {
        companyId: company.id,
        tz: company.timezone,
        country: company.country,
        now: currentMs()
      });
      for (const item of replies) {
        try {
          await whatsapp.sendWhatsappMessage(runtime, item.to, item.reply);
        } catch (error) {
          console.error('[whatsapp] fallo enviando respuesta:', error.message);
        }
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: true }));
      return null;
    }

    async function telegramWebhook(req, res) {
      const company = req.company;
      const runtime = await tenantChannelRuntime(company.id, 'telegram');
      if (runtime.source === 'platform') {
        throw new HttpError(503, 'not_configured', 'Telegram usa el bot compartido de Tlapo; configura el webhook en la plataforma');
      }
      if (!runtime.token) throw new HttpError(503, 'not_configured', 'Telegram no está configurado');
      if (runtime.mode !== 'webhook') {
        throw new HttpError(503, 'not_configured', 'Telegram está configurado en modo polling');
      }
      if (!runtime.webhookSecret) {
        throw new HttpError(503, 'not_configured', 'Falta configurar el secreto del webhook de Telegram');
      }
      const secret = req.headers['x-telegram-bot-api-secret-token'];
      if (!secret || !safeEqual(String(secret), runtime.webhookSecret)) {
        throw new HttpError(403, 'forbidden', 'Secreto de webhook de Telegram inválido');
      }
      const raw = await readRaw(req, 1024 * 1024);
      let update;
      try {
        update = JSON.parse(raw.toString('utf8'));
      } catch (_) {
        throw new HttpError(400, 'bad_json', 'El cuerpo del webhook no es JSON válido');
      }
      const outcome = await telegram.processTelegramUpdate(db, update, {
        companyId: company.id,
        tz: company.timezone,
        country: company.country,
        now: currentMs()
      });
      if (outcome.replies && outcome.replies.length) {
        await telegram.sendTelegramReplies(runtime, outcome.replies);
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: true }));
      return null;
    }

    async function platformWhatsappVerify(req, res, url) {
      const runtime = await platformChannelRuntime('whatsapp');
      if (runtime.source !== 'platform' || !runtime.verifyToken) {
        throw new HttpError(503, 'not_configured', 'WhatsApp compartido no está configurado');
      }
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');
      if (mode !== 'subscribe' || !token || !safeEqual(token, runtime.verifyToken)) {
        throw new HttpError(403, 'forbidden', 'Verificación de WhatsApp rechazada');
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(String(challenge || ''));
      return null;
    }

    async function platformWhatsappWebhook(req, res) {
      const runtime = await platformChannelRuntime('whatsapp');
      if (!runtime.appSecret) {
        throw new HttpError(503, 'not_configured', 'Falta configurar el App Secret de WhatsApp compartido');
      }
      const raw = await readRaw(req, 1024 * 1024);
      const signature = req.headers['x-hub-signature-256'];
      if (!whatsapp.verifySignature(raw, signature, runtime.appSecret)) {
        throw new HttpError(403, 'invalid_signature', 'Firma de webhook inválida');
      }
      let payload;
      try {
        payload = JSON.parse(raw.toString('utf8'));
      } catch (_) {
        throw new HttpError(400, 'bad_json', 'El cuerpo del webhook no es JSON válido');
      }
      const replies = await sharedChannels.processSharedWhatsappPayload(db, payload, {
        now: currentMs()
      });
      for (const item of replies) {
        try {
          await whatsapp.sendWhatsappMessage(runtime, item.to, item.reply);
        } catch (error) {
          console.error('[whatsapp] fallo enviando respuesta compartida:', error.message);
        }
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: true }));
      return null;
    }

    async function platformTelegramWebhook(req, res) {
      const runtime = await platformChannelRuntime('telegram');
      if (!runtime.token) throw new HttpError(503, 'not_configured', 'Telegram compartido no está configurado');
      if (runtime.mode !== 'webhook') {
        throw new HttpError(503, 'not_configured', 'Telegram compartido está configurado en modo polling');
      }
      if (!runtime.webhookSecret) {
        throw new HttpError(503, 'not_configured', 'Falta configurar el secreto del webhook de Telegram compartido');
      }
      const secret = req.headers['x-telegram-bot-api-secret-token'];
      if (!secret || !safeEqual(String(secret), runtime.webhookSecret)) {
        throw new HttpError(403, 'forbidden', 'Secreto de webhook de Telegram inválido');
      }
      const raw = await readRaw(req, 1024 * 1024);
      let update;
      try {
        update = JSON.parse(raw.toString('utf8'));
      } catch (_) {
        throw new HttpError(400, 'bad_json', 'El cuerpo del webhook no es JSON válido');
      }
      const outcome = await sharedChannels.handleSharedTelegramUpdate(db, update, {
        now: currentMs()
      });
      if (outcome.replies && outcome.replies.length) {
        await telegram.sendTelegramReplies(runtime, outcome.replies);
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: true }));
      return null;
    }

    /* ---------- handlers: platform ---------- */

    async function platformLogin(req, res, body) {
      const username = textField(body.username, 'El usuario', { max: 64 });
      const password = typeof body.password === 'string' ? body.password : '';
      if (!password) throw new HttpError(400, 'invalid', 'La contraseña es obligatoria');
      const ip = clientIp(req);
      const key = 'platform|' + ip + '|' + username.toLowerCase();
      if (limiter.isBlocked(key)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      beginAuthAttempt(ip, 'platform|' + username.toLowerCase());
      const admin = await db.prepare('SELECT * FROM platform_admins WHERE username = ?').get(username);
      let valid = false;
      if (admin) valid = await auth.verifySecretAsync(password, admin.password_hash);
      else await auth.verifyDummyAsync(password);
      if (!valid || (admin && !admin.active)) {
        limiter.recordFailure(key);
        await writePlatformAudit({
          actorLabel: username,
          action: 'platform.login.failed',
          details: { username, inactive: !!(admin && !admin.active) },
          ip,
          at: currentMs()
        });
        throw new HttpError(401, 'invalid_credentials', 'Usuario o contraseña incorrectos');
      }
      clearAuthAttempt(ip, 'platform|' + username.toLowerCase(), key);
      if (admin.totp_enabled) {
        if (!admin.totp_secret) {
          throw new HttpError(500, 'server_config', 'La cuenta tiene 2FA activo sin secreto válido; restablece con el script de plataforma');
        }
        const challenge = await auth.createPlatformLoginChallenge(db, {
          userId: admin.id,
          ttlMs: PLATFORM_LOGIN_CHALLENGE_TTL_MS,
          ip,
          userAgent: userAgent(req)
        });
        await writePlatformAudit({
          actorLabel: admin.username,
          action: 'platform.login.2fa_challenge',
          details: { username: admin.username },
          ip,
          at: currentMs()
        });
        return {
          status: 200,
          body: {
            twoFactorRequired: true,
            challenge: challenge.token,
            expiresAt: challenge.expiresAt
          }
        };
      }
      return issuePlatformSession(req, res, admin);
    }

    async function platformVerifyTwoFactorLogin(req, res, body) {
      const challengeToken = typeof body.challenge === 'string' ? body.challenge.trim() : '';
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!challengeToken || !code) {
        throw new HttpError(400, 'invalid', 'El código de verificación es obligatorio');
      }
      const ip = clientIp(req);
      const challenge = await auth.findPlatformLoginChallenge(db, challengeToken);
      if (!challenge || challenge.attempts >= PLATFORM_LOGIN_CHALLENGE_MAX_ATTEMPTS) {
        if (challenge) await auth.destroyPlatformLoginChallenge(db, challengeToken);
        throw new HttpError(401, 'invalid_credentials', 'El código de verificación no es válido');
      }
      const admin = await db.prepare('SELECT * FROM platform_admins WHERE id = ?').get(challenge.user_id);
      if (!admin || !admin.active) {
        await auth.destroyPlatformLoginChallenge(db, challengeToken);
        throw new HttpError(401, 'invalid_credentials', 'El código de verificación no es válido');
      }
      const ipKey = 'platform2fa-ip|' + ip;
      const userKey = 'platform2fa-user|' + admin.id;
      if (limiter.isBlocked(ipKey) || limiter.isBlocked(userKey)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      if (!(await verifyPlatformSecondFactor(admin, code))) {
        const attempts = await auth.incrementPlatformLoginChallengeAttempts(db, challenge.token_hash);
        if (attempts >= PLATFORM_LOGIN_CHALLENGE_MAX_ATTEMPTS) {
          await auth.destroyPlatformLoginChallenge(db, challengeToken);
        }
        limiter.recordFailure(ipKey);
        limiter.recordFailure(userKey);
        await writePlatformAudit({
          actorId: admin.id,
          actorLabel: admin.username,
          action: 'platform.login.2fa_failed',
          details: { username: admin.username },
          ip,
          at: currentMs()
        });
        throw new HttpError(401, 'invalid_credentials', 'El código de verificación no es válido');
      }
      limiter.clear(ipKey);
      limiter.clear(userKey);
      await auth.destroyPlatformLoginChallenge(db, challengeToken);
      return issuePlatformSession(req, res, admin, { twoFactor: true });
    }

    async function platformLogout(req, res) {
      const cookies = auth.parseCookies(req.headers.cookie);
      const context = await getPlatformAdmin(req);
      if (context) {
        await auth.destroyPlatformSession(db, context.token);
        await writePlatformAudit({
          actorId: context.admin.id,
          actorLabel: context.admin.username,
          action: 'platform.logout',
          ip: clientIp(req),
          at: currentMs()
        });
      }
      if (cookies.rc_platform) clearCookie(res, req, 'rc_platform');
      return { status: 200, body: { ok: true } };
    }

    async function platformMe(req) {
      const context = await requirePlatformAdmin(req);
      return {
        status: 200,
        body: {
          admin: { id: context.admin.id, username: context.admin.username },
          twoFactorEnabled: !!context.admin.totp_enabled,
          baseDomain: config.baseDomain,
          platformHost: config.platformHost || config.baseDomain,
          defaultTimezone: config.tz,
          defaultCountry: config.country,
          now: currentMs()
        }
      };
    }

    async function platformSetupTwoFactor(req) {
      const context = await requirePlatformAdmin(req);
      const admin = await db.prepare('SELECT id, username, totp_enabled FROM platform_admins WHERE id = ?').get(context.admin.id);
      if (!admin) throw new HttpError(404, 'not_found', 'Superadministrador no encontrado');
      if (admin.totp_enabled) throw new HttpError(409, 'already_enabled', 'La autenticación de dos factores ya está activa');
      if (!config.encryptionKey) {
        throw new HttpError(500, 'server_config', 'Falta configurar APP_ENCRYPTION_KEY en el servidor');
      }
      const secret = totp.generateSecret();
      await db.prepare('UPDATE platform_admins SET totp_secret = ?, totp_enabled = 0 WHERE id = ?').run(
        secrets.encryptString(config.encryptionKey, secret, platformTotpAad(admin.id)),
        admin.id
      );
      await writePlatformAudit({
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'platform_admin.2fa_setup_started',
        details: { userId: admin.id },
        ip: clientIp(req),
        at: currentMs()
      });
      return {
        status: 200,
        body: {
          secret,
          otpAuthUrl: totp.keyUri('Tlapo', admin.username, secret)
        }
      };
    }

    async function platformEnableTwoFactor(req, body) {
      const context = await requirePlatformAdmin(req);
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!code) throw new HttpError(400, 'invalid', 'Escribe el código de verificación');
      const admin = await db.prepare('SELECT * FROM platform_admins WHERE id = ?').get(context.admin.id);
      if (!admin) throw new HttpError(404, 'not_found', 'Superadministrador no encontrado');
      if (admin.totp_enabled) throw new HttpError(409, 'already_enabled', 'La autenticación de dos factores ya está activa');
      if (!admin.totp_secret) throw new HttpError(400, 'setup_required', 'Inicia la configuración de 2FA');
      let valid = false;
      try {
        const secret = secrets.decryptString(config.encryptionKey, admin.totp_secret, platformTotpAad(admin.id));
        valid = totp.verifyTotp(secret, code, currentMs());
      } catch (_) {
        valid = false;
      }
      if (!valid) throw new HttpError(401, 'invalid_code', 'El código de verificación no es correcto');
      const recoveryCodes = totp.generateRecoveryCodes(PLATFORM_RECOVERY_CODE_COUNT);
      const nowMs = currentMs();
      await db.tx(async (tx) => {
        await tx.prepare('UPDATE platform_admins SET totp_enabled = 1 WHERE id = ?').run(admin.id);
        await tx.prepare('DELETE FROM platform_recovery_codes WHERE user_id = ?').run(admin.id);
        for (const recovery of recoveryCodes) {
          await tx.prepare(
            'INSERT INTO platform_recovery_codes (user_id, code_hash, created_at) VALUES (?,?,?)'
          ).run(admin.id, totp.hashRecoveryCode(recovery), nowMs);
        }
      });
      await auth.destroyPlatformSessionsForUser(db, admin.id, context.session.token_hash);
      await auth.destroyPlatformLoginChallengesForUser(db, admin.id);
      await writePlatformAudit({
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'platform_admin.2fa_enabled',
        details: { userId: admin.id },
        ip: clientIp(req),
        at: nowMs
      });
      return { status: 200, body: { twoFactorEnabled: true, recoveryCodes } };
    }

    async function platformDisableTwoFactor(req, body) {
      const context = await requirePlatformAdmin(req);
      const password = typeof body.password === 'string' ? body.password : '';
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!password || !code) throw new HttpError(400, 'invalid', 'Indica tu contraseña y el código de verificación');
      const admin = await db.prepare('SELECT * FROM platform_admins WHERE id = ?').get(context.admin.id);
      if (!admin) throw new HttpError(404, 'not_found', 'Superadministrador no encontrado');
      if (!admin.totp_enabled) throw new HttpError(400, 'not_enabled', 'La autenticación de dos factores no está activa');
      const ip = clientIp(req);
      const failKey = 'platform2fa-disable|' + ip + '|' + admin.id;
      if (limiter.isBlocked(failKey)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta de nuevo más tarde');
      }
      if (!(await auth.verifySecretAsync(password, admin.password_hash))) {
        limiter.recordFailure(failKey);
        throw new HttpError(401, 'invalid_credentials', 'La contraseña actual no es correcta');
      }
      if (!(await verifyPlatformSecondFactor(admin, code))) {
        limiter.recordFailure(failKey);
        throw new HttpError(401, 'invalid_credentials', 'El código de verificación no es válido');
      }
      limiter.clear(failKey);
      const nowMs = currentMs();
      await db.tx(async (tx) => {
        await tx.prepare('UPDATE platform_admins SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(admin.id);
        await tx.prepare('DELETE FROM platform_recovery_codes WHERE user_id = ?').run(admin.id);
        await tx.prepare('DELETE FROM platform_login_challenges WHERE user_id = ?').run(admin.id);
      });
      await auth.destroyPlatformSessionsForUser(db, admin.id, context.session.token_hash);
      await writePlatformAudit({
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'platform_admin.2fa_disabled',
        details: { userId: admin.id },
        ip,
        at: nowMs
      });
      return { status: 200, body: { twoFactorEnabled: false } };
    }

    async function platformListOwnSessions(req) {
      const context = await requirePlatformAdmin(req);
      const rows = await db.prepare(
        'SELECT token_hash, created_at, expires_at, ip, user_agent FROM platform_sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC, token_hash ASC LIMIT 20'
      ).all(context.admin.id, currentMs());
      return {
        status: 200,
        body: {
          sessions: rows.map((row) => ({
            createdAt: row.created_at,
            expiresAt: row.expires_at,
            ip: row.ip || '',
            userAgent: row.user_agent || '',
            current: row.token_hash === context.session.token_hash
          }))
        }
      };
    }

    async function platformLogoutAll(req, res) {
      const cookies = auth.parseCookies(req.headers.cookie);
      const context = await getPlatformAdmin(req);
      if (context) {
        await auth.destroyPlatformSessionsForUser(db, context.admin.id);
        await auth.destroyPlatformLoginChallengesForUser(db, context.admin.id);
        await writePlatformAudit({
          actorId: context.admin.id,
          actorLabel: context.admin.username,
          action: 'platform.logout_all',
          ip: clientIp(req),
          at: currentMs()
        });
      }
      if (cookies.rc_platform) clearCookie(res, req, 'rc_platform');
      return { status: 200, body: { ok: true } };
    }

    function platformAdminView(row) {
      return {
        id: row.id,
        username: row.username,
        active: !!row.active,
        twoFactorEnabled: !!row.totp_enabled,
        createdAt: row.created_at
      };
    }

    async function platformListAdmins(req) {
      await requirePlatformAdmin(req);
      const rows = await db.prepare(
        'SELECT id, username, active, totp_enabled, created_at FROM platform_admins ORDER BY id ASC'
      ).all();
      return {
        status: 200,
        body: {
          admins: rows.map(platformAdminView)
        }
      };
    }

    async function platformAuditList(req, url) {
      await requirePlatformAdmin(req);
      let limit = Number(url.searchParams.get('limit') || 100);
      if (!Number.isFinite(limit)) limit = 100;
      limit = Math.max(1, Math.min(200, Math.floor(limit)));
      const rows = await db.prepare(`
        SELECT pa.id, pa.at, pa.actor_label, pa.action, pa.details, pa.ip,
               c.name AS company_name, c.slug AS company_slug
        FROM platform_audit pa
        LEFT JOIN companies c ON c.id = pa.company_id
        ORDER BY pa.at DESC, pa.id DESC
        LIMIT ?
      `).all(limit);
      return {
        status: 200,
        body: {
          events: rows.map((row) => ({
            id: row.id,
            at: row.at,
            actor: row.actor_label || '',
            action: row.action,
            company: row.company_name || '',
            companySlug: row.company_slug || '',
            details: row.details || '',
            ip: row.ip || ''
          }))
        }
      };
    }

    async function platformCreateAdmin(req, body) {
      const context = await requirePlatformAdmin(req);
      const username = textField(body.username, 'El usuario', { max: 32 });
      if (!ADMIN_USERNAME_RE.test(username)) {
        throw new HttpError(400, 'invalid', 'El usuario debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo)');
      }
      let password = typeof body.password === 'string' ? body.password : '';
      const generated = !password;
      if (!password) password = generatePassword();
      if (!validators.isValidPlatformPassword(password)) {
        throw new HttpError(400, 'invalid', 'La contraseña debe tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo');
      }
      const nowMs = currentMs();
      let created;
      try {
        const inserted = await db.prepare(
          'INSERT INTO platform_admins (username, password_hash, created_at) VALUES (?,?,?) RETURNING id'
        ).run(username, auth.hashSecret(password), nowMs);
        created = { id: inserted.lastInsertRowid, username, active: true, twoFactorEnabled: false, createdAt: nowMs };
      } catch (error) {
        if (error && error.code === '23505') {
          throw new HttpError(409, 'duplicate', 'Ya existe un superadministrador con ese usuario');
        }
        throw error;
      }
      await writePlatformAudit({
        actorId: context.admin.id,
        actorLabel: context.admin.username,
        action: 'platform_admin.created',
        details: { username },
        ip: clientIp(req),
        at: nowMs
      });
      return {
        status: 201,
        body: {
          admin: created,
          generatedPassword: generated ? password : null
        }
      };
    }

    async function platformManual(req) {
      await requirePlatformAdmin(req);
      const source = await fsp.readFile(path.join(publicDir, 'assets', 'platform-manual.md'), 'utf8');
      return { status: 200, body: { html: markdown.renderMarkdown(source) } };
    }

    async function platformUpdateAdmin(req, params, body) {
      const platformCtx = await requirePlatformAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de superadministrador inválido');
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'invalid', 'El cuerpo debe ser un objeto');
      }

      const hasUsername = Object.prototype.hasOwnProperty.call(body, 'username');
      const hasPassword = Object.prototype.hasOwnProperty.call(body, 'password');
      const hasActive = Object.prototype.hasOwnProperty.call(body, 'active');
      if (!hasUsername && !hasPassword && !hasActive) {
        throw new HttpError(400, 'invalid', 'Indica qué deseas cambiar');
      }

      let username = null;
      if (hasUsername) {
        username = textField(body.username, 'El usuario', { max: 32 });
        if (!ADMIN_USERNAME_RE.test(username)) {
          throw new HttpError(400, 'invalid', 'El usuario debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo)');
        }
      }

      let password = null;
      let generated = false;
      if (hasPassword) {
        if (typeof body.password !== 'string') {
          throw new HttpError(400, 'invalid', 'La contraseña debe ser texto');
        }
        password = body.password;
        if (!password) {
          password = generatePassword();
          generated = true;
        }
        if (!validators.isValidPlatformPassword(password)) {
          throw new HttpError(400, 'invalid', 'La contraseña debe tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo');
        }
      }

      if (hasActive && typeof body.active !== 'boolean') {
        throw new HttpError(400, 'invalid', 'El estado debe ser verdadero o falso');
      }

      const result = await db.tx(async (tx) => {
        await tx.query("SELECT pg_advisory_xact_lock(hashtext('tlapo_platform_admins'))");
        const target = await tx.prepare(
          'SELECT id, username, active, totp_enabled, created_at FROM platform_admins WHERE id = ?'
        ).get(id);
        if (!target) throw new HttpError(404, 'not_found', 'Superadministrador no encontrado');

        const updates = [];
        const values = [];
        const events = [];
        const nextActive = hasActive ? (body.active ? 1 : 0) : target.active;

        if (hasUsername && username !== target.username) {
          updates.push('username = ?');
          values.push(username);
          events.push({
            action: 'platform_admin.updated',
            details: { targetId: target.id, previousUsername: target.username, username }
          });
        }
        if (hasPassword) {
          updates.push('password_hash = ?');
          values.push(auth.hashSecret(password));
          events.push({
            action: 'platform_admin.password_changed',
            details: { targetId: target.id, username: target.username, generated }
          });
        }
        if (hasActive && nextActive !== target.active) {
          if (!nextActive) {
            if (target.id === platformCtx.admin.id) {
              throw new HttpError(409, 'cannot_deactivate_self', 'No puedes desactivar tu propia cuenta');
            }
            const activeCount = Number(
              (await tx.prepare('SELECT COUNT(*) AS n FROM platform_admins WHERE active = 1').get()).n
            );
            if (activeCount <= 1) {
              throw new HttpError(409, 'last_admin', 'Debe quedar al menos un superadministrador activo');
            }
          }
          updates.push('active = ?');
          values.push(nextActive);
          events.push({
            action: nextActive ? 'platform_admin.reactivated' : 'platform_admin.deactivated',
            details: { targetId: target.id, username: target.username }
          });
        }

        if (!updates.length) {
          return {
            admin: platformAdminView(target),
            generatedPassword: null,
            events: []
          };
        }

        try {
          await tx.prepare(
            'UPDATE platform_admins SET ' + updates.join(', ') + ' WHERE id = ?'
          ).run(...values, id);
        } catch (error) {
          if (error && error.code === '23505') {
            throw new HttpError(409, 'duplicate', 'Ya existe un superadministrador con ese usuario');
          }
          throw error;
        }

        if (nextActive === 0) {
          await auth.destroyPlatformSessionsForUser(tx, id);
          await auth.destroyPlatformLoginChallengesForUser(tx, id);
        } else if (hasPassword) {
          const keepTokenHash = target.id === platformCtx.admin.id ? platformCtx.session.token_hash : null;
          await auth.destroyPlatformSessionsForUser(tx, id, keepTokenHash);
          await auth.destroyPlatformLoginChallengesForUser(tx, id);
        }

        const updated = await tx.prepare(
          'SELECT id, username, active, totp_enabled, created_at FROM platform_admins WHERE id = ?'
        ).get(id);
        return {
          admin: platformAdminView(updated),
          generatedPassword: generated ? password : null,
          events
        };
      });

      for (const event of result.events) {
        await writePlatformAudit({
          actorId: platformCtx.admin.id,
          actorLabel: platformCtx.admin.username,
          action: event.action,
          details: event.details,
          ip: clientIp(req),
          at: currentMs()
        });
      }

      return {
        status: 200,
        body: {
          admin: result.admin,
          generatedPassword: result.generatedPassword || null
        }
      };
    }

    function platformCompanyAdminView(row) {
      return {
        id: row.id,
        companyId: row.company_id,
        username: row.username,
        email: row.email || null,
        active: !!row.active,
        createdAt: row.created_at
      };
    }

    async function platformCompanyForAdmins(companyId) {
      const company = await db.prepare(
        'SELECT id, slug, name, active FROM companies WHERE id = ?'
      ).get(companyId);
      if (!company) throw new HttpError(404, 'not_found', 'Empresa no encontrada');
      return company;
    }

    async function platformListCompanyAdmins(req, params) {
      await requirePlatformAdmin(req);
      const companyId = parseId(params.id);
      if (!companyId) throw new HttpError(400, 'invalid', 'Id de empresa inválido');
      const company = await platformCompanyForAdmins(companyId);
      const rows = await db.prepare(
        'SELECT id, company_id, username, email, active, created_at FROM admins WHERE company_id = ? ORDER BY active DESC, id ASC'
      ).all(companyId);
      return {
        status: 200,
        body: {
          company: {
            id: company.id,
            slug: company.slug,
            name: company.name,
            active: !!company.active
          },
          admins: rows.map(platformCompanyAdminView)
        }
      };
    }

    async function platformCreateCompanyAdmin(req, params, body) {
      const context = await requirePlatformAdmin(req);
      const companyId = parseId(params.id);
      if (!companyId) throw new HttpError(400, 'invalid', 'Id de empresa inválido');
      const company = await platformCompanyForAdmins(companyId);
      const username = textField(body.username, 'El usuario', { max: 32 });
      if (!ADMIN_USERNAME_RE.test(username)) {
        throw new HttpError(400, 'invalid', 'El usuario debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo)');
      }
      const email = parseAdminEmail(body.email, false);
      let password = typeof body.password === 'string' ? body.password : '';
      const generated = !password;
      if (!password) password = generatePassword();
      if (!validators.isValidPassword(password)) {
        throw new HttpError(400, 'invalid', 'La contraseña debe tener al menos 10 caracteres');
      }
      const nowMs = currentMs();
      let created;
      try {
        const inserted = await db.prepare(
          'INSERT INTO admins (company_id, username, email, password_hash, created_at) VALUES (?,?,?,?,?) RETURNING id, company_id, username, email, active, created_at'
        ).run(companyId, username, email, auth.hashSecret(password), nowMs);
        created = platformCompanyAdminView(inserted.rows[0]);
      } catch (error) {
        if (error && error.code === '23505') {
          if (error.constraint === 'idx_admins_company_email') {
            throw new HttpError(409, 'duplicate', 'Ese correo ya está registrado para otro administrador de la empresa');
          }
          throw new HttpError(409, 'duplicate', 'Ya existe un administrador con ese usuario en la empresa');
        }
        throw error;
      }
      await writePlatformAudit({
        actorId: context.admin.id,
        actorLabel: context.admin.username,
        action: 'company_admin.created',
        companyId,
        details: { targetId: created.id, username, email, generated },
        ip: clientIp(req),
        at: nowMs
      });
      return {
        status: 201,
        body: {
          admin: created,
          company: { id: company.id, slug: company.slug, name: company.name },
          generatedPassword: generated ? password : null
        }
      };
    }

    async function platformUpdateCompanyAdmin(req, params, body) {
      const context = await requirePlatformAdmin(req);
      const companyId = parseId(params.id);
      const adminId = parseId(params.adminId);
      if (!companyId || !adminId) throw new HttpError(400, 'invalid', 'Administrador inválido');
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'invalid', 'El cuerpo debe ser un objeto');
      }
      const hasPassword = Object.prototype.hasOwnProperty.call(body, 'password');
      const hasActive = Object.prototype.hasOwnProperty.call(body, 'active');
      const hasEmail = Object.prototype.hasOwnProperty.call(body, 'email');
      if (!hasPassword && !hasActive && !hasEmail) {
        throw new HttpError(400, 'invalid', 'Indica qué deseas cambiar');
      }
      let password = null;
      let generated = false;
      if (hasPassword) {
        if (typeof body.password !== 'string') {
          throw new HttpError(400, 'invalid', 'La contraseña debe ser texto');
        }
        password = body.password;
        if (!password) {
          password = generatePassword();
          generated = true;
        }
        if (!validators.isValidPassword(password)) {
          throw new HttpError(400, 'invalid', 'La contraseña debe tener al menos 10 caracteres');
        }
      }
      if (hasActive && typeof body.active !== 'boolean') {
        throw new HttpError(400, 'invalid', 'El estado debe ser verdadero o falso');
      }
      const email = hasEmail ? parseAdminEmail(body.email, false) : null;
      await platformCompanyForAdmins(companyId);
      const result = await db.tx(async (tx) => {
        await tx.query("SELECT pg_advisory_xact_lock(hashtext('tlapo_company_admins'))");
        const target = await tx.prepare(
          'SELECT id, company_id, username, email, active, created_at FROM admins WHERE id = ? AND company_id = ?'
        ).get(adminId, companyId);
        if (!target) throw new HttpError(404, 'not_found', 'Administrador de empresa no encontrado');
        const updates = [];
        const values = [];
        const events = [];
        const nextActive = hasActive ? (body.active ? 1 : 0) : target.active;
        if (hasPassword) {
          updates.push('password_hash = ?');
          values.push(auth.hashSecret(password));
          events.push({
            action: 'company_admin.password_changed',
            details: { targetId: target.id, username: target.username, generated }
          });
        }
        const emailChanged = hasEmail && (email || null) !== (target.email || null);
        if (emailChanged) {
          updates.push('email = ?');
          values.push(email);
          events.push({
            action: 'company_admin.email_changed',
            details: { targetId: target.id, username: target.username, email }
          });
        }
        if (hasActive && nextActive !== target.active) {
          if (!nextActive) {
            const activeCount = Number(
              (await tx.prepare('SELECT COUNT(*) AS n FROM admins WHERE company_id = ? AND active = 1').get(companyId)).n
            );
            if (activeCount <= 1) {
              throw new HttpError(409, 'last_admin', 'La empresa debe conservar al menos un administrador activo');
            }
          }
          updates.push('active = ?');
          values.push(nextActive);
          events.push({
            action: nextActive ? 'company_admin.reactivated' : 'company_admin.deactivated',
            details: { targetId: target.id, username: target.username }
          });
        }
        if (!updates.length) {
          return { admin: platformCompanyAdminView(target), generatedPassword: null, events: [] };
        }
        try {
          await tx.prepare(
            'UPDATE admins SET ' + updates.join(', ') + ' WHERE id = ? AND company_id = ?'
          ).run(...values, target.id, companyId);
        } catch (error) {
          if (error && error.code === '23505' && error.constraint === 'idx_admins_company_email') {
            throw new HttpError(409, 'duplicate', 'Ese correo ya está registrado para otro administrador de la empresa');
          }
          throw error;
        }
        if (hasPassword || nextActive === 0 || emailChanged) {
          await tx.prepare('DELETE FROM admin_password_reset_tokens WHERE company_id = ? AND admin_id = ?').run(companyId, target.id);
        }
        if (hasPassword || nextActive === 0) {
          await auth.destroySessionsForUser(tx, {
            companyId,
            userType: 'admin',
            userId: target.id
          });
        }
        const updated = await tx.prepare(
          'SELECT id, company_id, username, email, active, created_at FROM admins WHERE id = ? AND company_id = ?'
        ).get(target.id, companyId);
        return {
          admin: platformCompanyAdminView(updated),
          generatedPassword: generated ? password : null,
          events
        };
      });
      for (const event of result.events) {
        await writePlatformAudit({
          actorId: context.admin.id,
          actorLabel: context.admin.username,
          action: event.action,
          companyId,
          details: event.details,
          ip: clientIp(req),
          at: currentMs()
        });
      }
      return {
        status: 200,
        body: {
          admin: result.admin,
          generatedPassword: result.generatedPassword || null
        }
      };
    }

    async function platformDomainCheck(req, url) {
      if (!config.domainCheckHost || normalizeHostHeader(req.headers.host) !== config.domainCheckHost) {
        throw new HttpError(404, 'not_found', 'Ruta no encontrada');
      }
      const domain = normalizeHostHeader(url.searchParams.get('domain') || '');
      const suffix = '.' + config.baseDomain;
      if (!domain.endsWith(suffix)) {
        throw new HttpError(404, 'not_found', 'Dominio no encontrado');
      }
      const slug = domain.slice(0, -suffix.length);
      if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) {
        throw new HttpError(404, 'not_found', 'Dominio no encontrado');
      }
      const company = await db.prepare('SELECT id FROM companies WHERE slug = ?').get(slug);
      if (!company) throw new HttpError(404, 'not_found', 'Dominio no encontrado');
      return { status: 200, body: { ok: true } };
    }

    async function platformListCompanies(req) {
      await requirePlatformAdmin(req);
      const rows = await listPlatformCompanyRows();
      const companies = [];
      for (const row of rows) {
        companies.push(platformCompanyView(row, await tenantChannelStatuses(row.id)));
      }
      return { status: 200, body: { companies } };
    }

    async function platformCreateCompany(req, body) {
      const platformCtx = await requirePlatformAdmin(req);
      const name = textField(body.name, 'El nombre de la empresa', { max: 100 });
      const slug = textField(body.slug, 'El identificador', { max: 30 }).toLowerCase();
      if (!SLUG_RE.test(slug)) {
        throw new HttpError(400, 'invalid_slug', 'El identificador debe usar letras minúsculas, números y guiones, sin empezar ni terminar con guion');
      }
      if (RESERVED_SLUGS.has(slug)) {
        throw new HttpError(400, 'reserved_slug', 'Ese identificador está reservado');
      }
      const timezone = body.timezone === undefined || body.timezone === null || body.timezone === ''
        ? config.tz
        : textField(body.timezone, 'La zona horaria', { max: 64 });
      if (!isValidTimezone(timezone)) throw new HttpError(400, 'invalid_timezone', 'La zona horaria no es válida');
      const countryRaw = body.country === undefined || body.country === null || body.country === ''
        ? config.country
        : String(body.country).trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(countryRaw)) throw new HttpError(400, 'invalid_country', 'El país debe ser un código de dos letras');
      const adminUsername = body.adminUsername === undefined
        ? 'admin'
        : textField(body.adminUsername, 'El usuario administrador', { max: 32 });
      if (!ADMIN_USERNAME_RE.test(adminUsername)) {
        throw new HttpError(400, 'invalid', 'El usuario administrador debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo)');
      }
      const adminEmail = parseAdminEmail(body.adminEmail, false);
      let adminPassword = typeof body.adminPassword === 'string' ? body.adminPassword : '';
      const generated = !adminPassword;
      if (!adminPassword) adminPassword = generatePassword();
      if (!validators.isValidPassword(adminPassword)) {
        throw new HttpError(400, 'invalid', 'La contraseña del administrador debe tener al menos 10 caracteres');
      }
      if (await db.prepare('SELECT id FROM companies WHERE slug = ?').get(slug)) {
        throw new HttpError(409, 'duplicate_slug', 'Ya existe una empresa con ese identificador');
      }
      const privacy = privacyForCreate(body);
      const brandColor = body.brandColor === undefined ? null : parseBrandColor(body.brandColor);
      const nowMs = currentMs();
      let created;
      try {
        created = await db.tx(async (tx) => {
          const inserted = await tx.prepare(
            'INSERT INTO companies (slug, name, active, timezone, country, brand_color, legal_name, rfc, legal_representative, legal_address, privacy_contact_name, privacy_email, arco_contact, created_at, updated_at) VALUES (?,?,1,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id'
          ).run(slug, name, timezone, countryRaw, brandColor, privacy.legal_name, privacy.rfc, privacy.legal_representative, privacy.legal_address, privacy.privacy_contact_name, privacy.privacy_email, privacy.arco_contact, nowMs, nowMs);
          const companyId = inserted.lastInsertRowid;
          await channels.ensureCompanyChannels(tx, companyId);
          await tx.prepare("INSERT INTO settings (company_id, key, value) VALUES (?, 'require_location', '0')").run(companyId);
          const adminInserted = await tx.prepare(
            'INSERT INTO admins (company_id, username, email, password_hash, created_at) VALUES (?,?,?,?,?) RETURNING id'
          ).run(companyId, adminUsername, adminEmail, auth.hashSecret(adminPassword), nowMs);
          return { companyId, adminId: adminInserted.lastInsertRowid };
        });
      } catch (error) {
        if (error && error.code === '23505') {
          throw new HttpError(409, 'duplicate', 'Ya existe un registro con esos datos');
        }
        throw error;
      }
      invalidateCompanyCache();
      await writePlatformAudit({
        actorId: platformCtx.admin.id,
        actorLabel: platformCtx.admin.username,
        action: 'company.created',
        companyId: created.companyId,
        details: { slug, name, timezone, country: countryRaw, brandColor, adminUsername, adminEmail },
        ip: clientIp(req),
        at: nowMs
      });
      return {
        status: 201,
        body: {
          company: await platformCompanyResponse(created.companyId),
          admin: { username: adminUsername, email: adminEmail },
          generatedPassword: generated ? adminPassword : null
        }
      };
    }

    async function platformUpdateCompany(req, params, body) {
      const platformCtx = await requirePlatformAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de empresa inválido');
      const row = await db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
      if (!row) throw new HttpError(404, 'not_found', 'Empresa no encontrada');

      const updates = [];
      const values = [];
      const changes = {};
      let needsPollerRestart = false;
      let activeChanged = false;

      if (Object.prototype.hasOwnProperty.call(body, 'name')) {
        const name = textField(body.name, 'El nombre de la empresa', { max: 100 });
        updates.push('name = ?'); values.push(name); changes.name = name;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'active')) {
        if (typeof body.active !== 'boolean') throw new HttpError(400, 'invalid', 'El estado debe ser verdadero o falso');
        activeChanged = body.active !== !!row.active;
        updates.push('active = ?'); values.push(body.active ? 1 : 0); changes.active = body.active;
        needsPollerRestart = true;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'timezone')) {
        const timezone = textField(body.timezone, 'La zona horaria', { max: 64 });
        if (!isValidTimezone(timezone)) throw new HttpError(400, 'invalid_timezone', 'La zona horaria no es válida');
        updates.push('timezone = ?'); values.push(timezone); changes.timezone = timezone;
        needsPollerRestart = true;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'country')) {
        const country = String(body.country || '').trim().toUpperCase();
        if (!/^[A-Z]{2}$/.test(country)) throw new HttpError(400, 'invalid_country', 'El país debe ser un código de dos letras');
        updates.push('country = ?'); values.push(country); changes.country = country;
        needsPollerRestart = true;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'shortName')) {
        const rawShortName = body.shortName === null || body.shortName === undefined ? '' : body.shortName;
        if (typeof rawShortName !== 'string') throw new HttpError(400, 'invalid', 'El nombre corto debe ser texto');
        const shortName = rawShortName.replace(/\s+/g, ' ').trim();
        if (shortName.length > 32) {
          throw new HttpError(400, 'invalid', 'El nombre corto debe tener como máximo 32 caracteres');
        }
        updates.push('short_name = ?');
        values.push(shortName || null);
        changes.shortName = shortName || null;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'logo')) {
        let logo = null;
        if (body.logo !== null && body.logo !== '') {
          if (typeof body.logo !== 'string') throw new HttpError(400, 'invalid_logo', 'El logo no es válido');
          const parsedLogo = validators.normalizeLogoDataUrl(body.logo);
          if (!parsedLogo) {
            throw new HttpError(400, 'invalid_logo', 'El logo debe ser PNG, JPG o WebP de máximo 512 KB');
          }
          logo = parsedLogo.dataUrl;
        }
        updates.push('logo_data = ?');
        values.push(logo);
        changes.logo = logo ? 'updated' : 'removed';
      }
      if (Object.prototype.hasOwnProperty.call(body, 'brandColor')) {
        const brandColor = parseBrandColor(body.brandColor);
        updates.push('brand_color = ?');
        values.push(brandColor);
        changes.brandColor = brandColor;
      }
      for (const field of PRIVACY_FIELDS) {
        const value = readPrivacyField(body, field);
        if (value === undefined) continue;
        updates.push(field.column + ' = ?');
        values.push(value);
        changes[field.key] = value;
      }
      if (!updates.length) return { status: 200, body: { company: await platformCompanyResponse(id) } };
      updates.push('updated_at = ?');
      values.push(currentMs(), id);
      await db.prepare('UPDATE companies SET ' + updates.join(', ') + ' WHERE id = ?').run(...values);
      if (activeChanged) {
        await auth.destroyCompanySessions(db, id);
        changes.sessionsRevoked = true;
      }
      invalidateCompanyCache();
      await writePlatformAudit({
        actorId: platformCtx.admin.id,
        actorLabel: platformCtx.admin.username,
        action: 'company.updated',
        companyId: id,
        details: changes,
        ip: clientIp(req),
        at: currentMs()
      });
      if (needsPollerRestart) await restartTelegramPoller(id);
      return { status: 200, body: { company: await platformCompanyResponse(id) } };
    }

    async function platformGetSharedChannels(req) {
      await requirePlatformAdmin(req);
      return {
        status: 200,
        body: {
          channels: await platformChannelStatuses()
        }
      };
    }

    async function platformUpdateSharedChannel(req, params, body) {
      const platformCtx = await requirePlatformAdmin(req);
      if (params.channel !== 'whatsapp' && params.channel !== 'telegram') {
        throw new HttpError(400, 'invalid', 'El canal debe ser whatsapp o telegram');
      }
      const patch = {};
      if (Object.prototype.hasOwnProperty.call(body, 'mode')) patch.mode = body.mode;
      if (Object.prototype.hasOwnProperty.call(body, 'config')) {
        if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) {
          throw new HttpError(400, 'invalid', 'La configuración del canal debe ser un objeto');
        }
        patch.config = body.config;
      }
      if (!Object.keys(patch).length) throw new HttpError(400, 'invalid', 'No hay cambios para el canal');

      try {
        await channels.setPlatformChannelConfig(db, params.channel, patch, {
          encryptionKey: config.encryptionKey,
          platformAdminId: platformCtx.admin.id
        });
      } catch (error) {
        if (error && /APP_ENCRYPTION_KEY/.test(String(error.message || ''))) {
          throw new HttpError(500, 'server_config', 'Falta configurar APP_ENCRYPTION_KEY en el servidor');
        }
        throw new HttpError(400, 'invalid', error.message || 'No se pudo guardar el canal compartido');
      }
      if (params.channel === 'telegram') await restartPlatformTelegramPoller();
      await writePlatformAudit({
        actorId: platformCtx.admin.id,
        actorLabel: platformCtx.admin.username,
        action: 'platform.channel.updated',
        details: {
          channel: params.channel,
          mode: patch.mode,
          fields: patch.config ? Object.keys(patch.config) : []
        },
        ip: clientIp(req),
        at: currentMs()
      });
      return {
        status: 200,
        body: {
          channels: await platformChannelStatuses()
        }
      };
    }

    async function platformGetChannels(req, params) {
      await requirePlatformAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de empresa inválido');
      const row = await db.prepare('SELECT id, slug, name, active FROM companies WHERE id = ?').get(id);
      if (!row) throw new HttpError(404, 'not_found', 'Empresa no encontrada');
      return {
        status: 200,
        body: {
          company: { id: row.id, slug: row.slug, name: row.name, active: !!row.active },
          channels: await tenantChannelStatuses(id)
        }
      };
    }

    async function platformCompanyLogo(req, res, params) {
      await requirePlatformAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de empresa inválido');
      const row = await db.prepare('SELECT id, logo_data FROM companies WHERE id = ?').get(id);
      if (!row) throw new HttpError(404, 'not_found', 'Empresa no encontrada');
      return sendCompanyLogo(res, row.logo_data);
    }

    async function platformUpdateChannel(req, params, body) {
      const platformCtx = await requirePlatformAdmin(req);
      const id = parseId(params.id);
      if (!id) throw new HttpError(400, 'invalid', 'Id de empresa inválido');
      if (params.channel !== 'whatsapp' && params.channel !== 'telegram') {
        throw new HttpError(400, 'invalid', 'El canal debe ser whatsapp o telegram');
      }
      const company = await db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
      if (!company) throw new HttpError(404, 'not_found', 'Empresa no encontrada');

      const hasSource = Object.prototype.hasOwnProperty.call(body, 'source');
      let source = null;
      if (hasSource) {
        if (body.source !== 'company' && body.source !== 'platform') {
          throw new HttpError(400, 'invalid', 'El origen del canal debe ser company o platform');
        }
        source = body.source;
      }
      const patch = {};
      if (Object.prototype.hasOwnProperty.call(body, 'mode')) patch.mode = body.mode;
      if (Object.prototype.hasOwnProperty.call(body, 'enabled')) patch.enabled = body.enabled;
      if (Object.prototype.hasOwnProperty.call(body, 'config')) {
        if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) {
          throw new HttpError(400, 'invalid', 'La configuración del canal debe ser un objeto');
        }
        patch.config = body.config;
      }
      if (!Object.keys(patch).length && !hasSource) throw new HttpError(400, 'invalid', 'No hay cambios para el canal');

      try {
        if (Object.keys(patch).length) {
          await channels.setChannelConfig(db, id, params.channel, patch, {
            encryptionKey: config.encryptionKey,
            platformAdminId: platformCtx.admin.id
          });
        }
        if (hasSource) {
          await channels.setChannelSource(db, id, params.channel, source);
        }
      } catch (error) {
        if (error && /APP_ENCRYPTION_KEY/.test(String(error.message || ''))) {
          throw new HttpError(500, 'server_config', 'Falta configurar APP_ENCRYPTION_KEY en el servidor');
        }
        throw new HttpError(400, 'invalid', error.message || 'No se pudo guardar el canal');
      }
      if (params.channel === 'telegram') await restartTelegramPoller(id);
      await writePlatformAudit({
        actorId: platformCtx.admin.id,
        actorLabel: platformCtx.admin.username,
        action: 'company.channel.updated',
        companyId: id,
        details: {
          channel: params.channel,
          mode: patch.mode,
          enabled: patch.enabled,
          source: hasSource ? source : undefined,
          fields: patch.config ? Object.keys(patch.config) : []
        },
        ip: clientIp(req),
        at: currentMs()
      });
      return {
        status: 200,
        body: {
          company: { id: company.id, slug: company.slug, name: company.name },
          channels: await tenantChannelStatuses(id)
        }
      };
    }

    /* ---------- routes ---------- */

    const routes = [
      { method: 'GET', pattern: compilePattern('/api/health'), scope: 'any', handler: async () => ({ status: 200, body: { ok: true, now: currentMs() } }) },
      { method: 'GET', pattern: compilePattern('/api/time'), scope: 'any', handler: async (ctx) => ({ status: 200, body: { now: currentMs(), tz: ctx.company ? ctx.company.timezone : config.tz } }) },
      { method: 'GET', pattern: compilePattern('/api/auth/me'), scope: 'tenant', handler: async (ctx) => {
        const adminCtx = await getAdmin(ctx.req);
        const employeeCtx = await getEmployee(ctx.req);
        const company = {
          id: ctx.company.id,
          slug: ctx.company.slug,
          name: ctx.company.name,
          shortName: ctx.company.short_name || ctx.company.name,
          logoUrl: companyLogoPath(ctx.company),
          brandColor: ctx.company.brand_color || null
        };
        return {
          status: 200,
          body: {
            admin: adminCtx ? { id: adminCtx.admin.id, username: adminCtx.admin.username } : null,
            employee: employeeCtx ? domain.publicEmployee(employeeCtx.employee) : null,
            tz: ctx.company.timezone,
            now: currentMs(),
            company
          }
        };
      } },
      { method: 'GET', pattern: compilePattern('/api/company/logo'), scope: 'tenant', handler: async (ctx) => tenantCompanyLogo(ctx.req, ctx.res) },
      { method: 'POST', pattern: compilePattern('/api/auth/login'), scope: 'tenant', handler: async (ctx) => {
        const body = await readJson(ctx.req);
        if (body.role === 'admin') return loginAdmin(ctx.req, ctx.res, body);
        return loginEmployee(ctx.req, ctx.res, body);
      } },
      { method: 'POST', pattern: compilePattern('/api/auth/logout'), scope: 'tenant', handler: async (ctx) => logout(ctx.req, ctx.res) },
      { method: 'POST', pattern: compilePattern('/api/auth/password/forgot'), scope: 'tenant', handler: async (ctx) => requestAdminPasswordReset(ctx.req, await readJson(ctx.req)) },
      { method: 'POST', pattern: compilePattern('/api/auth/password/reset'), scope: 'tenant', handler: async (ctx) => resetAdminPasswordWithToken(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/me/overview'), scope: 'tenant', handler: async (ctx) => employeeOverview(ctx.req) },
      { method: 'GET', pattern: compilePattern('/api/me/channels'), scope: 'tenant', handler: async (ctx) => employeeChannels(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/me/channels/:channel/link'), scope: 'tenant', handler: async (ctx) => employeeCreateChannelLink(ctx.req, ctx.params) },
      { method: 'POST', pattern: compilePattern('/api/me/punch'), scope: 'tenant', handler: async (ctx) => employeePunch(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/me/report'), scope: 'tenant', handler: async (ctx) => employeeReport(ctx.req, ctx.url) },
      { method: 'POST', pattern: compilePattern('/api/me/report/accept'), scope: 'tenant', handler: async (ctx) => employeeAcceptReport(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/me/guidelines'), scope: 'tenant', handler: async (ctx) => employeeGuidelines(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/me/guidelines/accept'), scope: 'tenant', handler: async (ctx) => employeeAcceptGuideline(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/me/manual'), scope: 'tenant', handler: async (ctx) => employeeManual(ctx.req) },
      { method: 'GET', pattern: compilePattern('/api/me/export/formal'), scope: 'tenant', handler: async (ctx) => employeeFormalExport(ctx.req, ctx.res, ctx.url) },
      { method: 'POST', pattern: compilePattern('/api/me/pin'), scope: 'tenant', handler: async (ctx) => employeeChangePin(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/kiosk/branding'), scope: 'tenant', handler: async (ctx) => kioskBranding(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/kiosk/punch'), scope: 'tenant', handler: async (ctx) => kioskPunch(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/admin/week'), scope: 'tenant', handler: async (ctx) => adminWeek(ctx.req, ctx.url) },
      { method: 'GET', pattern: compilePattern('/api/admin/employees'), scope: 'tenant', handler: async (ctx) => adminEmployees(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/admin/employees'), scope: 'tenant', handler: async (ctx) => adminCreateEmployee(ctx.req, await readJson(ctx.req)) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/employees/:id'), scope: 'tenant', handler: async (ctx) => adminUpdateEmployee(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'POST', pattern: compilePattern('/api/admin/employees/:id/revoke-links'), scope: 'tenant', handler: async (ctx) => adminRevokeEmployeeLinks(ctx.req, ctx.params) },
      { method: 'GET', pattern: compilePattern('/api/admin/guidelines'), scope: 'tenant', handler: async (ctx) => adminGuidelines(ctx.req) },
      { method: 'GET', pattern: compilePattern('/api/admin/manual'), scope: 'tenant', handler: async (ctx) => adminManual(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/admin/guidelines'), scope: 'tenant', handler: async (ctx) => adminCreateGuideline(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/admin/guidelines/acceptances.csv'), scope: 'tenant', handler: async (ctx) => adminGuidelineAcceptancesExport(ctx.req, ctx.res) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/guidelines/:id'), scope: 'tenant', handler: async (ctx) => adminUpdateGuideline(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'DELETE', pattern: compilePattern('/api/admin/guidelines/:id'), scope: 'tenant', handler: async (ctx) => adminDeleteGuideline(ctx.req, ctx.params) },
      { method: 'POST', pattern: compilePattern('/api/admin/guidelines/:id/publish'), scope: 'tenant', handler: async (ctx) => adminPublishGuideline(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'POST', pattern: compilePattern('/api/admin/punches'), scope: 'tenant', handler: async (ctx) => adminCreateManualPunch(ctx.req, await readJson(ctx.req)) },
      { method: 'POST', pattern: compilePattern('/api/admin/punches/:id/void'), scope: 'tenant', handler: async (ctx) => adminVoidPunch(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'POST', pattern: compilePattern('/api/admin/punches/:id/regularize'), scope: 'tenant', handler: async (ctx) => adminRegularizeAlternativePunch(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/admin/audit'), scope: 'tenant', handler: async (ctx) => adminAudit(ctx.req, ctx.url) },
      { method: 'GET', pattern: compilePattern('/api/admin/integrity'), scope: 'tenant', handler: async (ctx) => adminIntegrity(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/admin/integrity/report'), scope: 'tenant', handler: async (ctx) => adminVerifyReportIntegrity(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/admin/sites'), scope: 'tenant', handler: async (ctx) => adminSites(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/admin/sites'), scope: 'tenant', handler: async (ctx) => adminCreateSite(ctx.req, await readJson(ctx.req)) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/sites/:id'), scope: 'tenant', handler: async (ctx) => adminUpdateSite(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/settings'), scope: 'tenant', handler: async (ctx) => adminUpdateSettings(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/admin/workday-policy'), scope: 'tenant', handler: async (ctx) => adminGetWorkdayConfig(ctx.req) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/workday-policy'), scope: 'tenant', handler: async (ctx) => adminUpdateWorkdayPolicy(ctx.req, await readJson(ctx.req)) },
      { method: 'POST', pattern: compilePattern('/api/admin/breaks'), scope: 'tenant', handler: async (ctx) => adminCreateBreak(ctx.req, await readJson(ctx.req)) },
      { method: 'DELETE', pattern: compilePattern('/api/admin/breaks/:id'), scope: 'tenant', handler: async (ctx) => adminDeleteBreak(ctx.req, ctx.params) },
      { method: 'GET', pattern: compilePattern('/api/admin/incident-types'), scope: 'tenant', handler: async (ctx) => adminIncidentTypes(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/admin/incidents'), scope: 'tenant', handler: async (ctx) => adminCreateIncident(ctx.req, await readJson(ctx.req)) },
      { method: 'DELETE', pattern: compilePattern('/api/admin/incidents/:id'), scope: 'tenant', handler: async (ctx) => adminDeleteIncident(ctx.req, ctx.params) },
      { method: 'GET', pattern: compilePattern('/api/admin/shifts'), scope: 'tenant', handler: async (ctx) => adminShifts(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/admin/shifts'), scope: 'tenant', handler: async (ctx) => adminCreateShift(ctx.req, await readJson(ctx.req)) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/shifts/:id'), scope: 'tenant', handler: async (ctx) => adminUpdateShift(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'DELETE', pattern: compilePattern('/api/admin/shifts/:id'), scope: 'tenant', handler: async (ctx) => adminDeleteShift(ctx.req, ctx.params) },
      { method: 'POST', pattern: compilePattern('/api/admin/shift-rotations'), scope: 'tenant', handler: async (ctx) => adminSaveShiftRotation(ctx.req, await readJson(ctx.req)) },
      { method: 'DELETE', pattern: compilePattern('/api/admin/shift-rotations/:id'), scope: 'tenant', handler: async (ctx) => adminDeleteShiftRotation(ctx.req, ctx.params) },
      { method: 'GET', pattern: compilePattern('/api/admin/employee-groups'), scope: 'tenant', handler: async (ctx) => adminEmployeeGroups(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/admin/employee-groups'), scope: 'tenant', handler: async (ctx) => adminCreateEmployeeGroup(ctx.req, await readJson(ctx.req)) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/employee-groups/:id'), scope: 'tenant', handler: async (ctx) => adminUpdateEmployeeGroup(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'DELETE', pattern: compilePattern('/api/admin/employee-groups/:id'), scope: 'tenant', handler: async (ctx) => adminDeleteEmployeeGroup(ctx.req, ctx.params) },
      { method: 'GET', pattern: compilePattern('/api/admin/channels'), scope: 'tenant', handler: async (ctx) => adminChannels(ctx.req) },
      { method: 'PATCH', pattern: compilePattern('/api/admin/channels'), scope: 'tenant', handler: async (ctx) => adminUpdateChannel(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/admin/telegram/audience'), scope: 'tenant', handler: async (ctx) => adminTelegramAudience(ctx.req, ctx.url) },
      { method: 'POST', pattern: compilePattern('/api/admin/telegram/broadcast'), scope: 'tenant', handler: async (ctx) => adminSendTelegramBroadcast(ctx.req, await readJson(ctx.req, TELEGRAM_BROADCAST_BODY_LIMIT)) },
      { method: 'POST', pattern: compilePattern('/api/admin/password'), scope: 'tenant', handler: async (ctx) => adminChangePassword(ctx.req, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/admin/export'), scope: 'tenant', handler: async (ctx) => adminExport(ctx.req, ctx.res, ctx.url) },
      { method: 'GET', pattern: compilePattern('/api/admin/export/formal'), scope: 'tenant', handler: async (ctx) => adminFormalExport(ctx.req, ctx.res, ctx.url) },
      { method: 'GET', pattern: compilePattern('/webhooks/whatsapp'), scope: 'tenant', handler: async (ctx) => whatsappVerify(ctx.req, ctx.res, ctx.url) },
      { method: 'POST', pattern: compilePattern('/webhooks/whatsapp'), scope: 'tenant', handler: async (ctx) => whatsappWebhook(ctx.req, ctx.res) },
      { method: 'POST', pattern: compilePattern('/webhooks/telegram'), scope: 'tenant', handler: async (ctx) => telegramWebhook(ctx.req, ctx.res) },
      { method: 'GET', pattern: compilePattern('/webhooks/whatsapp'), scope: 'platform', handler: async (ctx) => platformWhatsappVerify(ctx.req, ctx.res, ctx.url) },
      { method: 'POST', pattern: compilePattern('/webhooks/whatsapp'), scope: 'platform', handler: async (ctx) => platformWhatsappWebhook(ctx.req, ctx.res) },
      { method: 'POST', pattern: compilePattern('/webhooks/telegram'), scope: 'platform', handler: async (ctx) => platformTelegramWebhook(ctx.req, ctx.res) },
        { method: 'GET', pattern: compilePattern('/api/platform/auth/me'), scope: 'platform', handler: async (ctx) => platformMe(ctx.req) },
        { method: 'POST', pattern: compilePattern('/api/platform/auth/login'), scope: 'platform', handler: async (ctx) => platformLogin(ctx.req, ctx.res, await readJson(ctx.req)) },
        { method: 'POST', pattern: compilePattern('/api/platform/auth/login/2fa'), scope: 'platform', handler: async (ctx) => platformVerifyTwoFactorLogin(ctx.req, ctx.res, await readJson(ctx.req)) },
        { method: 'POST', pattern: compilePattern('/api/platform/auth/logout'), scope: 'platform', handler: async (ctx) => platformLogout(ctx.req, ctx.res) },
        { method: 'POST', pattern: compilePattern('/api/platform/auth/logout-all'), scope: 'platform', handler: async (ctx) => platformLogoutAll(ctx.req, ctx.res) },
        { method: 'GET', pattern: compilePattern('/api/platform/auth/sessions'), scope: 'platform', handler: async (ctx) => platformListOwnSessions(ctx.req) },
        { method: 'POST', pattern: compilePattern('/api/platform/auth/2fa/setup'), scope: 'platform', handler: async (ctx) => platformSetupTwoFactor(ctx.req) },
        { method: 'POST', pattern: compilePattern('/api/platform/auth/2fa/enable'), scope: 'platform', handler: async (ctx) => platformEnableTwoFactor(ctx.req, await readJson(ctx.req)) },
        { method: 'POST', pattern: compilePattern('/api/platform/auth/2fa/disable'), scope: 'platform', handler: async (ctx) => platformDisableTwoFactor(ctx.req, await readJson(ctx.req)) },
        { method: 'GET', pattern: compilePattern('/api/platform/domain-check'), scope: 'platform', handler: async (ctx) => platformDomainCheck(ctx.req, ctx.url) },
        { method: 'GET', pattern: compilePattern('/api/platform/admins'), scope: 'platform', handler: async (ctx) => platformListAdmins(ctx.req) },
        { method: 'GET', pattern: compilePattern('/api/platform/audit'), scope: 'platform', handler: async (ctx) => platformAuditList(ctx.req, ctx.url) },
        { method: 'GET', pattern: compilePattern('/api/platform/manual'), scope: 'platform', handler: async (ctx) => platformManual(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/platform/admins'), scope: 'platform', handler: async (ctx) => platformCreateAdmin(ctx.req, await readJson(ctx.req)) },
      { method: 'PATCH', pattern: compilePattern('/api/platform/admins/:id'), scope: 'platform', handler: async (ctx) => platformUpdateAdmin(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/platform/channels'), scope: 'platform', handler: async (ctx) => platformGetSharedChannels(ctx.req) },
      { method: 'PATCH', pattern: compilePattern('/api/platform/channels/:channel'), scope: 'platform', handler: async (ctx) => platformUpdateSharedChannel(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/platform/companies'), scope: 'platform', handler: async (ctx) => platformListCompanies(ctx.req) },
      { method: 'POST', pattern: compilePattern('/api/platform/companies'), scope: 'platform', handler: async (ctx) => platformCreateCompany(ctx.req, await readJson(ctx.req)) },
      { method: 'PATCH', pattern: compilePattern('/api/platform/companies/:id'), scope: 'platform', handler: async (ctx) => platformUpdateCompany(ctx.req, ctx.params, await readJson(ctx.req)) },
      { method: 'GET', pattern: compilePattern('/api/platform/companies/:id/logo'), scope: 'platform', handler: async (ctx) => platformCompanyLogo(ctx.req, ctx.res, ctx.params) },
        { method: 'GET', pattern: compilePattern('/api/platform/companies/:id/channels'), scope: 'platform', handler: async (ctx) => platformGetChannels(ctx.req, ctx.params) },
        { method: 'PATCH', pattern: compilePattern('/api/platform/companies/:id/channels/:channel'), scope: 'platform', handler: async (ctx) => platformUpdateChannel(ctx.req, ctx.params, await readJson(ctx.req)) },
        { method: 'GET', pattern: compilePattern('/api/platform/companies/:id/admins'), scope: 'platform', handler: async (ctx) => platformListCompanyAdmins(ctx.req, ctx.params) },
        { method: 'POST', pattern: compilePattern('/api/platform/companies/:id/admins'), scope: 'platform', handler: async (ctx) => platformCreateCompanyAdmin(ctx.req, ctx.params, await readJson(ctx.req)) },
        { method: 'PATCH', pattern: compilePattern('/api/platform/companies/:id/admins/:adminId'), scope: 'platform', handler: async (ctx) => platformUpdateCompanyAdmin(ctx.req, ctx.params, await readJson(ctx.req)) }
    ];

    /* ---------- static ---------- */

    async function serveStatic(req, res, url) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.setHeader('Allow', 'GET, HEAD');
        res.end('Método no permitido');
        return;
      }
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch (_) {
        res.statusCode = 400;
        res.end('Solicitud inválida');
        return;
      }
      if (pathname === '/') pathname = '/index.html';
      if (pathname.endsWith('/')) pathname += 'index.html';
      const relative = pathname.replace(/^\/+/, '');
      let filePath = path.resolve(publicDir, relative);
      if (!(filePath === publicDir || filePath.startsWith(publicDir + path.sep))) {
        res.statusCode = 403;
        res.end('Acceso denegado');
        return;
      }
        if (!path.extname(filePath)) {
          const htmlPath = filePath + '.html';
          try {
            await fsp.access(htmlPath, fs.constants.R_OK);
            filePath = htmlPath;
          } catch (_) { /* mantener */ }
        }
        if (req.company) {
          const relativeFile = path.relative(publicDir, filePath).split(path.sep).join('/');
          if (relativeFile === 'platform.html' || relativeFile.startsWith('assets/platform')) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end('No encontrado');
            return;
          }
        }
        let data;
      try {
        data = await fsp.readFile(filePath);
      } catch (error) {
        if (error && (error.code === 'ENOENT' || error.code === 'EISDIR')) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('No encontrado');
        } else {
          console.error('[static] error:', error.message);
          res.statusCode = 500;
          res.end('Error interno');
        }
        return;
      }
      if (req.company && filePath === path.join(publicDir, 'privacidad.html')) {
        data = Buffer.from(renderPrivacyNotice(data.toString('utf8'), req.company), 'utf8');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-cache');
      if (filePath === path.join(publicDir, 'sw.js')) {
        res.setHeader('Service-Worker-Allowed', '/');
      }
      res.setHeader('Content-Length', data.length);
      if (req.method === 'HEAD') res.end();
      else res.end(data);
    }

    function platformStaticAllowed(pathname) {
      return pathname === '/platform.html' ||
        pathname === '/privacidad.html' ||
        pathname === '/favicon.ico' ||
        pathname.startsWith('/assets/');
    }

    /* ---------- http server ---------- */

    const server = http.createServer(async (req, res) => {
      for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(key, value);
      let url;
      try {
        url = new URL(req.url, 'http://localhost');
      } catch (_) {
        res.statusCode = 400;
        res.end('Solicitud inválida');
        return;
      }
      const pathname = url.pathname;
      const apiLike = pathname.startsWith('/api/') || pathname.startsWith('/webhooks/');

      try {
        const hostInfo = await resolveHost(req.headers.host);
        if (hostInfo.type === 'unknown') {
          if (apiLike) throw new HttpError(404, 'unknown_host', 'Dominio no reconocido');
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Dominio no reconocido');
          return;
        }
        req.isPlatform = hostInfo.type === 'platform';
        req.company = hostInfo.type === 'tenant' ? hostInfo.company : null;
        if (req.company && !req.company.active) {
          if (apiLike) throw new HttpError(403, 'company_inactive', 'Esta empresa está inactiva');
          res.statusCode = 403;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Esta empresa está inactiva');
          return;
        }

        if (!apiLike) {
          if (req.isPlatform) {
            if (pathname === '/') {
              const platformUrl = new URL('/platform.html' + url.search, 'http://localhost');
              await serveStatic(req, res, platformUrl);
              return;
            }
            if (!platformStaticAllowed(pathname)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
              res.end('No encontrado');
              return;
            }
            await serveStatic(req, res, url);
            return;
          }
          if (pathname === '/platform.html' || pathname.startsWith('/assets/platform')) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end('No encontrado');
            return;
          }
          try {
            await serveStatic(req, res, url);
          } catch (error) {
            console.error('[static] error inesperado:', error);
            if (!res.headersSent) { res.statusCode = 500; res.end('Error interno'); }
          }
          return;
        }

        if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          const marker = req.headers['x-requested-with'];
          if (marker !== 'reloj-checador') {
            throw new HttpError(403, 'csrf', 'Solicitud no permitida');
          }
        }

        const ctx = {
          req,
          res,
          url,
          params: {},
          ip: clientIp(req),
          userAgent: userAgent(req),
          company: req.company,
          isPlatform: req.isPlatform
        };

        let matched = false;
        for (const route of routes) {
          if (route.method !== req.method) continue;
          const scope = route.scope || 'tenant';
          if (scope === 'tenant' && req.isPlatform) continue;
          if (scope === 'platform' && !req.isPlatform) continue;
          const match = route.pattern.exec(pathname);
          if (!match) continue;
          matched = true;
          ctx.params = match.groups || {};
          const outcome = await db.runWithContext(
            req.isPlatform ? { platform: true } : { platform: false, companyId: req.company ? req.company.id : null },
            () => route.handler(ctx)
          );
          if (outcome) sendJson(res, outcome.status || 200, outcome.body, outcome.headers);
          break;
        }
        if (!matched) {
          throw new HttpError(404, 'not_found', 'Ruta no encontrada');
        }
      } catch (error) {
        if (res.writableEnded) return;
        if (error instanceof HttpError) {
          if (apiLike) {
            sendJson(res, error.status, Object.assign({}, error.extra || {}, {
              error: error.message,
              code: error.code
            }));
          } else {
            res.statusCode = error.status;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end(error.message);
          }
        } else {
          console.error('[api] error no controlado:', error);
          if (apiLike) {
            sendJson(res, 500, { error: 'Error interno del servidor', code: 'internal' });
          } else {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end('Error interno');
          }
        }
      }
    });

    /* ---------- startup / shutdown ---------- */

    const cleanupTimer = setInterval(() => {
      auth.cleanupSessions(db).catch((error) => console.error('[sessions] error de limpieza:', error.message));
      channelLinking.cleanupExpiredTokens(db).catch((error) => console.error('[canales] error de limpieza de códigos:', error.message));
      db.prepare('DELETE FROM admin_password_reset_tokens WHERE expires_at <= ?').run(currentMs())
        .catch((error) => console.error('[password-reset] error de limpieza:', error.message));
      limiter.prune(Date.now());
      attemptLimiter.prune(Date.now());
      accountLimiter.prune(Date.now());
      passwordResetIpLimiter.prune(Date.now());
      passwordResetEmailLimiter.prune(Date.now());
      telegramBroadcastLimiter.prune(Date.now());
    }, 3600000);
    if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

    try {
      await startConfiguredTelegramPollers();
    } catch (error) {
      console.error('[telegram] no se pudieron iniciar los pollers:', error.message);
    }

    async function close() {
      clearInterval(cleanupTimer);
      await stopAllTelegramPollers();
      if (mailer && typeof mailer.close === 'function') mailer.close();
      await new Promise((resolve) => {
        try {
          if (server.listening && typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          if (server.listening) server.close(() => resolve());
          else resolve();
        } catch (_) {
          resolve();
        }
      });
      try {
        await db.close();
      } catch (error) {
        console.error('[db] error al cerrar:', error.message);
      }
    }

    return { server, db, config, bootstrap, close };
  } catch (error) {
    try { await db.close(); } catch (_) { /* ignore */ }
    throw error;
  }
}

module.exports = { createApplication, resolveConfig, ensurePlatformAdmin, HttpError };
