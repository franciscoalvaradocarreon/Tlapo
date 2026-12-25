'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { Client } = require('pg');

const { createApplication } = require('../src/app');
const time = require('../src/time');

const BASE_DOMAIN = 'tlapo.test';
const PLATFORM_USERNAME = 'rootplatform';
const PLATFORM_PASSWORD = 'PruebaPlataforma-7K3m!';
const ENCRYPTION_KEY = 'test-encryption-key';
const DEFAULT_TZ = 'America/Mexico_City';
const DEFAULT_COUNTRY = 'MX';
// Reloj fijo: miércoles 11 de marzo de 2026, 12:00 en America/Mexico_City.
const FIXED_NOW = Date.parse('2026-03-11T12:00:00-06:00');

const COMPANY_ADMIN = 'admin';
const COMPANY_ADMIN_PASSWORD = 'EmpresaDemo2026!';
const EMPLOYEE = {
  code: '101',
  name: 'Ana Rivera',
  role: 'Producción',
  phone: '5512345678',
  pin: '1234'
};

const WHATSAPP_VERIFY_TOKEN = 'verify-token';
const WHATSAPP_APP_SECRET = 'test-secret';
const WHATSAPP_ACCESS_TOKEN = 'wa-access-secret-token';
const WHATSAPP_PHONE_NUMBER_ID = '1234567890';
const TELEGRAM_BOT_TOKEN = 'telegram-bot-token-123';
const TELEGRAM_WEBHOOK_SECRET = 'tg-secret';

function tenantHost(slug) {
  return slug + '.' + BASE_DOMAIN;
}

function makeClient(port, defaultHost) {
  const jars = new Map();

  function jarFor(host) {
    let jar = jars.get(host);
    if (!jar) {
      jar = new Map();
      jars.set(host, jar);
    }
    return jar;
  }

  return {
    defaultHost: defaultHost,

    async request(method, pathname, body, options) {
      const opts = options || {};
      const host = opts.host || defaultHost;
      const headers = Object.assign({ Host: host }, opts.headers || {});
      if (!opts.omitMarker && !['GET', 'HEAD', 'OPTIONS'].includes(String(method).toUpperCase())) {
        headers['X-Requested-With'] = 'reloj-checador';
      }

      const jar = jarFor(host);
      if (!headers.Cookie) {
        const cookieHeader = Array.from(jar.entries())
          .map(([name, value]) => name + '=' + value)
          .join('; ');
        if (cookieHeader) headers.Cookie = cookieHeader;
      }

      let payload;
      if (body !== undefined) {
        if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
        payload = Buffer.from(JSON.stringify(body), 'utf8');
      } else if (opts.rawBody !== undefined) {
        payload = Buffer.isBuffer(opts.rawBody)
          ? opts.rawBody
          : Buffer.from(String(opts.rawBody), 'utf8');
        if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
      }
      if (payload !== undefined) headers['Content-Length'] = payload.length;

      const response = await new Promise((resolve, reject) => {
        const req = http.request({
          host: '127.0.0.1',
          port: port,
          method: method,
          path: pathname,
          headers: headers,
          agent: false
        }, (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            const buffer = Buffer.concat(chunks);
            resolve({
              res: res,
              raw: buffer.toString('utf8'),
              buffer: buffer
            });
          });
        });
        req.on('error', reject);
        req.setTimeout(20000, () => req.destroy(new Error('Timeout de la petición HTTP de prueba')));
        if (payload !== undefined) req.write(payload);
        req.end();
      });

      const res = response.res;
      const header = res.headers['set-cookie'];
      const setCookies = Array.isArray(header) ? header : (header ? [header] : []);
      for (const cookie of setCookies) {
        const pair = cookie.split(';')[0];
        const index = pair.indexOf('=');
        if (index < 0) continue;
        const name = pair.slice(0, index).trim();
        const value = pair.slice(index + 1).trim();
        if (/max-age=0/i.test(cookie)) jar.delete(name);
        else jar.set(name, value);
      }

      const raw = response.raw;
      let data = null;
      if (raw) {
        try {
          data = JSON.parse(raw);
        } catch (_) {
          data = raw;
        }
      }

      return {
        status: res.statusCode,
        data: data,
        text: raw,
        buffer: response.buffer,
        headers: res.headers,
        setCookies: setCookies
      };
    },

    get(pathname, options) {
      return this.request('GET', pathname, undefined, options);
    },
    post(pathname, body, options) {
      return this.request('POST', pathname, body, options);
    },
    patch(pathname, body, options) {
      return this.request('PATCH', pathname, body, options);
    },
    getCookie(name, host) {
      const jar = jars.get(host || defaultHost);
      return jar ? jar.get(name) : undefined;
    }
  };
}

async function startApp(overrides) {
  const opts = overrides || {};
  const databaseUrl = process.env.TEST_DATABASE_URL;
  assert.ok(databaseUrl, 'TEST_DATABASE_URL no está definido; ejecuta npm test con el .env del proyecto');

  // Esquema temporal único por prueba: nunca se usa la base real ni DATABASE_URL.
  const schema = 't_' + crypto.randomBytes(6).toString('hex');
  const adminClient = new Client({ connectionString: databaseUrl });
  await adminClient.connect();
  await adminClient.query('CREATE SCHEMA "' + schema + '"');

  const clock = {
    now: FIXED_NOW,
    advance(ms) {
      this.now += ms;
    }
  };
  const whatsappSent = [];
  const telegramSent = [];
  const sentEmails = [];

  const appOptions = Object.assign({
    port: 0,
    host: '127.0.0.1',
    databaseUrl: databaseUrl,
    dbSchema: schema,
    baseDomain: BASE_DOMAIN,
    platformAdminUsername: PLATFORM_USERNAME,
    platformAdminPassword: PLATFORM_PASSWORD,
    encryptionKey: ENCRYPTION_KEY,
    tz: DEFAULT_TZ,
    country: DEFAULT_COUNTRY,
    enableTelegramPolling: false,
    cookieSecure: false,
    now: () => clock.now
  }, opts);
  if (typeof appOptions.sendMail !== 'function') {
    appOptions.sendMail = async (message) => {
      sentEmails.push(message);
      return { accepted: [message.to], rejected: [] };
    };
  }
  appOptions.whatsapp = Object.assign({
    send: async (to, text) => {
      whatsappSent.push({ to: to, text: text });
      return { ok: true };
    }
  }, opts.whatsapp || {});
  appOptions.telegram = Object.assign({
    send: async (reply) => {
      telegramSent.push(reply);
      return { ok: true };
    }
  }, opts.telegram || {});

  let app = null;
  try {
    app = await createApplication(appOptions);
    await new Promise((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(0, '127.0.0.1', resolve);
    });
  } catch (error) {
    try {
      if (app) await app.close();
      else await adminClient.query('DROP SCHEMA "' + schema + '" CASCADE');
    } catch (_) { /* se conserva el error original */ }
    try { await adminClient.end(); } catch (_) { /* ignore */ }
    throw error;
  }

  const port = app.server.address().port;
  let closed = false;

  return {
    app: app,
    port: port,
    schema: schema,
    clock: clock,
    whatsappSent: whatsappSent,
    telegramSent: telegramSent,
    sentEmails: sentEmails,
    client(host) {
      return makeClient(port, host || BASE_DOMAIN);
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        await app.close();
      } finally {
        try {
          await adminClient.query('DROP SCHEMA "' + schema + '" CASCADE');
        } finally {
          await adminClient.end();
        }
      }
    }
  };
}

function companyPayload(overrides) {
  const payload = Object.assign({
    name: 'Empresa Demo',
    slug: 'demo',
    adminUsername: COMPANY_ADMIN,
    adminEmail: 'admin@demo.mx',
    adminPassword: COMPANY_ADMIN_PASSWORD,
    legalName: 'Empresa Demo, S.A. de C.V.',
    rfc: 'EDU010101AB1',
    legalRepresentative: 'Representante Legal Demo',
    legalAddress: 'Av. Reforma 1, Ciudad de México',
    privacyContactName: 'Área de Privacidad',
    privacyEmail: 'privacidad@demo.mx',
    arcoContact: 'privacidad@demo.mx'
  }, overrides || {});
  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) delete payload[key];
  }
  return payload;
}

async function loginPlatform(ctx) {
  const client = ctx.client(BASE_DOMAIN);
  const response = await client.post('/api/platform/auth/login', {
    username: PLATFORM_USERNAME,
    password: PLATFORM_PASSWORD
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.role, 'platform');
  return client;
}

async function createCompany(platform, overrides) {
  const payload = companyPayload(overrides);
  const response = await platform.post('/api/platform/companies', payload);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  const data = response.data;
  const adminPassword = payload.adminPassword !== undefined
    ? payload.adminPassword
    : data.generatedPassword;
  return {
    company: data.company,
    adminUsername: data.admin.username,
    adminPassword: adminPassword,
    generatedPassword: data.generatedPassword,
    response: data,
    payload: payload
  };
}

async function loginCompanyAdmin(ctx, created, overrides) {
  const opts = overrides || {};
  const username = opts.username !== undefined ? opts.username : created.adminUsername;
  const password = opts.password !== undefined ? opts.password : created.adminPassword;
  const client = ctx.client(tenantHost(created.company.slug));
  const response = await client.post('/api/auth/login', {
    role: 'admin',
    username: username,
    password: password
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.role, 'admin');
  assert.equal(response.data.company.slug, created.company.slug);
  return client;
}

async function loginEmployee(ctx, slug, code, pin) {
  const client = ctx.client(tenantHost(slug));
  const response = await client.post('/api/auth/login', {
    role: 'employee',
    code: code === undefined ? EMPLOYEE.code : code,
    pin: pin === undefined ? EMPLOYEE.pin : pin
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.role, 'employee');
  return client;
}

async function createEmployee(admin, overrides) {
  const payload = Object.assign({}, EMPLOYEE, overrides || {});
  const response = await admin.post('/api/admin/employees', payload);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return response.data.employee;
}

async function createSite(admin, overrides) {
  const payload = Object.assign({
    name: 'Matriz',
    address: 'Av. Reforma 1, Ciudad de México',
    lat: 19.4326,
    lon: -99.1332,
    radiusM: 200,
    active: true
  }, overrides || {});
  const response = await admin.post('/api/admin/sites', payload);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return response.data.site;
}

async function configureWhatsapp(platform, companyId, configOverrides, patchOverrides) {
  const config = Object.assign({
    verifyToken: WHATSAPP_VERIFY_TOKEN,
    accessToken: WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
    appSecret: WHATSAPP_APP_SECRET,
    dryRun: false
  }, configOverrides || {});
  const patch = Object.assign({ mode: 'webhook', enabled: true, config: config }, patchOverrides || {});
  const response = await platform.patch(
    '/api/platform/companies/' + companyId + '/channels/whatsapp',
    patch
  );
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response;
}

async function configureTelegram(platform, companyId, configOverrides, patchOverrides) {
  const config = Object.assign({
    token: TELEGRAM_BOT_TOKEN,
    webhookSecret: TELEGRAM_WEBHOOK_SECRET,
    dryRun: false
  }, configOverrides || {});
  const patch = Object.assign({ mode: 'webhook', enabled: true, config: config }, patchOverrides || {});
  const response = await platform.patch(
    '/api/platform/companies/' + companyId + '/channels/telegram',
    patch
  );
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response;
}

function whatsappPayload(message) {
  return {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { messages: [message] } }] }]
  };
}

async function sendWhatsappWebhook(client, message, options) {
  const opts = options || {};
  const raw = opts.raw !== undefined ? opts.raw : JSON.stringify(whatsappPayload(message));
  const secret = opts.secret !== undefined ? opts.secret : WHATSAPP_APP_SECRET;
  const signature = opts.signature !== undefined
    ? opts.signature
    : 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return client.request('POST', '/webhooks/whatsapp', undefined, {
    omitMarker: true,
    rawBody: raw,
    headers: Object.assign({
      'Content-Type': 'application/json',
      'X-Hub-Signature-256': signature
    }, opts.headers || {})
  });
}

function telegramUpdate(updateId, chatId, message) {
  return {
    update_id: updateId,
    message: Object.assign({
      message_id: updateId,
      date: Math.floor(FIXED_NOW / 1000),
      from: { id: chatId, is_bot: false, first_name: 'Ana' },
      chat: { id: chatId, type: 'private' }
    }, message || {})
  };
}

async function sendTelegramWebhook(client, update, secret) {
  const headers = { 'Content-Type': 'application/json' };
  const value = secret === undefined ? TELEGRAM_WEBHOOK_SECRET : secret;
  if (value !== null) headers['X-Telegram-Bot-Api-Secret-Token'] = value;
  return client.request('POST', '/webhooks/telegram', undefined, {
    omitMarker: true,
    rawBody: JSON.stringify(update),
    headers: headers
  });
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function localDateTime(ms, tz) {
  const parts = time.localParts(ms, tz || DEFAULT_TZ);
  return {
    date: parts.year + '-' + pad2(parts.month) + '-' + pad2(parts.day),
    time: pad2(parts.hour) + ':' + pad2(parts.minute)
  };
}

module.exports = {
  BASE_DOMAIN,
  PLATFORM_USERNAME,
  PLATFORM_PASSWORD,
  ENCRYPTION_KEY,
  DEFAULT_TZ,
  DEFAULT_COUNTRY,
  FIXED_NOW,
  COMPANY_ADMIN,
  COMPANY_ADMIN_PASSWORD,
  EMPLOYEE,
  WHATSAPP_VERIFY_TOKEN,
  WHATSAPP_APP_SECRET,
  WHATSAPP_ACCESS_TOKEN,
  WHATSAPP_PHONE_NUMBER_ID,
  TELEGRAM_BOT_TOKEN,
  TELEGRAM_WEBHOOK_SECRET,
  tenantHost,
  makeClient,
  startApp,
  companyPayload,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee,
  createSite,
  configureWhatsapp,
  configureTelegram,
  whatsappPayload,
  sendWhatsappWebhook,
  telegramUpdate,
  sendTelegramWebhook,
  localDateTime
};
