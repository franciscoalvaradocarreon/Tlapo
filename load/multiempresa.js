'use strict';

/**
 * Prueba de carga multiempresa de Tlapo.
 *
 * - Crea un esquema temporal en TEST_DATABASE_URL y lo elimina al terminar.
 * - Siembra varias empresas, administradores, empleados y canales de Telegram
 *   en modo polling.
 * - Sustituye fetch solo para api.telegram.org, de modo que los pollers corren
 *   en paralelo sin salir a internet ni depender de bots reales.
 * - Hace checadas concurrentes y luego carga HTTP concurrente de lectura
 *   (administración y PWA del empleado) midiendo latencia, errores y RPS.
 */

const http = require('node:http');
const crypto = require('node:crypto');
const { Client } = require('pg');

const { createDatabase, ensureSchema } = require('../src/db');
const { createApplication } = require('../src/app');
const auth = require('../src/auth');
const channels = require('../src/channels');

function intEnv(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(name + ' debe ser un entero entre ' + min + ' y ' + max);
  }
  return value;
}

const COMPANIES = intEnv('LOAD_COMPANIES', 10, 1, 50);
const EMPLOYEES = intEnv('LOAD_EMPLOYEES', 2, 1, 10);
const CONCURRENCY = intEnv('LOAD_CONCURRENCY', 8, 1, 100);
const DURATION_SECONDS = intEnv('LOAD_DURATION_SECONDS', 5, 1, 120);
const POLL_DELAY_MS = intEnv('LOAD_POLL_DELAY_MS', 50, 1, 1000);

const BASE_DOMAIN = 'carga.test';
const ENCRYPTION_KEY = 'clave-solo-para-carga-tlapo';
const ADMIN_PASSWORD = 'CargaAdmin-2026!';
const EMPLOYEE_PIN = '2468';
const REQUEST_TIMEOUT_MS = Math.max(5000, intEnv('LOAD_REQUEST_TIMEOUT_MS', 15000, 1000, 120000));

const databaseUrl = process.env.LOAD_DATABASE_URL || process.env.TEST_DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Falta TEST_DATABASE_URL (o LOAD_DATABASE_URL) para la prueba de carga');
}
if (process.env.DATABASE_URL && databaseUrl === process.env.DATABASE_URL) {
  throw new Error('La prueba de carga no puede usar la misma DATABASE_URL que la aplicación');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index];
}

function latencySummary(values) {
  if (!values.length) return { p50: 0, p95: 0, p99: 0, max: 0 };
  return {
    p50: Math.round(percentile(values, 0.5) * 10) / 10,
    p95: Math.round(percentile(values, 0.95) * 10) / 10,
    p99: Math.round(percentile(values, 0.99) * 10) / 10,
    max: Math.round(Math.max(...values) * 10) / 10
  };
}

function elapsedMs(start) {
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function makeAgent() {
  return new http.Agent({ keepAlive: true, maxSockets: Math.max(CONCURRENCY * 2, 32) });
}

function httpRequest(agent, port, host, method, path, options = {}) {
  return new Promise((resolve, reject) => {
    const payload = options.body === undefined ? null : Buffer.from(JSON.stringify(options.body), 'utf8');
    const headers = Object.assign({ Host: host, Accept: 'application/json' }, options.headers || {});
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }
    if (method !== 'GET' && method !== 'HEAD') headers['X-Requested-With'] = 'reloj-checador';
    if (options.cookie) headers.Cookie = options.cookie;

    const started = process.hrtime.bigint();
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path,
      headers,
      agent,
      timeout: REQUEST_TIMEOUT_MS
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          data,
          ms: elapsedMs(started)
        });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timeout HTTP de ' + REQUEST_TIMEOUT_MS + ' ms')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookieHeader(response) {
  const setCookie = response.headers['set-cookie'];
  if (!setCookie) return '';
  return (Array.isArray(setCookie) ? setCookie : [setCookie]).map((value) => String(value).split(';')[0]).join('; ');
}

async function login(agent, port, host, body) {
  const response = await httpRequest(agent, port, host, 'POST', '/api/auth/login', { body });
  if (response.status !== 200) {
    throw new Error('Login falló en ' + host + ': HTTP ' + response.status + ' ' + JSON.stringify(response.data));
  }
  const cookie = cookieHeader(response);
  if (!cookie) throw new Error('Login sin cookie en ' + host);
  return cookie;
}

function createTelegramFetchMock() {
  const realFetch = globalThis.fetch;
  const stats = {
    requests: 0,
    deleteWebhook: 0,
    getUpdates: 0,
    activeGetUpdates: 0,
    maxActiveGetUpdates: 0,
    byToken: new Map()
  };
  function response(result) {
    return new Response(JSON.stringify({ ok: true, result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  function abortError() {
    const error = new Error('Solicitud simulada cancelada');
    error.name = 'AbortError';
    return error;
  }
  function hold(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) { reject(abortError()); return; }
      const timer = setTimeout(resolve, ms);
      if (signal) {
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(abortError());
        }, { once: true });
      }
    });
  }
  return {
    stats,
    async fetch(input, init = {}) {
      const url = new URL(typeof input === 'string' ? input : (input.url || String(input)));
      if (url.hostname !== 'api.telegram.org') return realFetch(input, init);
      stats.requests += 1;
      const match = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(url.pathname);
      if (!match) throw new Error('Llamada inesperada a Telegram: ' + url.pathname);
      const token = match[1];
      const method = match[2];
      if (method === 'getUpdates') {
        stats.getUpdates += 1;
        stats.byToken.set(token, (stats.byToken.get(token) || 0) + 1);
        stats.activeGetUpdates += 1;
        stats.maxActiveGetUpdates = Math.max(stats.maxActiveGetUpdates, stats.activeGetUpdates);
        try {
          await hold(POLL_DELAY_MS, init.signal);
        } finally {
          stats.activeGetUpdates -= 1;
        }
        return response([]);
      }
      if (method === 'deleteWebhook') {
        stats.deleteWebhook += 1;
        return response(true);
      }
      return response(true);
    }
  };
}

async function seedData(seedDb, companies, employeesPerCompany, tokens) {
  const adminHash = auth.hashSecret(ADMIN_PASSWORD);
  const pinHash = auth.hashSecret(EMPLOYEE_PIN);
  const now = Date.now();
  const seeded = [];
  for (let i = 0; i < companies; i += 1) {
    const number = String(i + 1).padStart(2, '0');
    const slug = 'carga-' + number;
    const name = 'Empresa de carga ' + number;
    const company = await seedDb.prepare(
      'INSERT INTO companies (slug, name, short_name, active, timezone, country, legal_name, legal_address, privacy_contact_name, privacy_email, created_at, updated_at) ' +
      'VALUES (?,?,?,1,?,?,?,?,?,?,?,?) RETURNING id'
    ).get(
      slug, name, 'Carga ' + number, 'America/Mexico_City', 'MX',
      name + ', S.A. de C.V.', 'Calle de Prueba ' + number + ', Ciudad de México',
      'Pruebas de carga', 'carga' + number + '@example.invalid', now, now
    );
    await seedDb.prepare(
      'INSERT INTO admins (company_id, username, email, password_hash, active, created_at) VALUES (?,?,?,?,1,?)'
    ).run(company.id, 'admin', 'admin' + number + '@carga.test', adminHash, now);

    for (let j = 0; j < employeesPerCompany; j += 1) {
      await seedDb.prepare(
        'INSERT INTO employees (company_id, code, name, role, phone, pin_hash, active, created_at) VALUES (?,?,?,?,?,?,1,?)'
      ).run(company.id, String(101 + j), 'Empleado ' + number + '-' + (j + 1), 'Operaciones', null, pinHash, now);
    }
    await channels.ensureCompanyChannels(seedDb, company.id);
    const token = tokens[i];
    await channels.setChannelConfig(seedDb, company.id, 'telegram', {
      enabled: true,
      mode: 'polling',
      config: { token, dryRun: true }
    }, { encryptionKey: ENCRYPTION_KEY });
    seeded.push({ id: company.id, slug, host: slug + '.' + BASE_DOMAIN, token });
  }
  return seeded;
}

async function main() {
  const schema = 'carga_' + crypto.randomBytes(5).toString('hex');
  const adminClient = new Client({ connectionString: databaseUrl });
  let app = null;
  let seedDb = null;
  let fetchMock = null;
  const realFetch = globalThis.fetch;
  let exitCode = 0;

  try {
    await adminClient.connect();
    await adminClient.query('CREATE SCHEMA "' + schema + '"');
    seedDb = createDatabase({ connectionString: databaseUrl, schema });
    await ensureSchema(seedDb);

    const tokens = Array.from({ length: COMPANIES }, (_, i) => 'carga-bot-' + String(i + 1).padStart(2, '0'));
    const seeded = await seedData(seedDb, COMPANIES, EMPLOYEES, tokens);
    await seedDb.close();
    seedDb = null;

    fetchMock = createTelegramFetchMock();
    globalThis.fetch = fetchMock.fetch;

    app = await createApplication({
      databaseUrl,
      dbSchema: schema,
      baseDomain: BASE_DOMAIN,
      port: 0,
      host: '127.0.0.1',
      platformAdminUsername: 'cargaadmin',
      platformAdminPassword: 'CargaAdmin-2026!',
      encryptionKey: ENCRYPTION_KEY,
      tz: 'America/Mexico_City',
      country: 'MX',
      cookieSecure: false,
      trustProxy: false,
      authMaxFailures: 1000,
      authWindowMinutes: 15,
      enableTelegramPolling: true,
      sendMail: async () => ({ accepted: [] })
    });

    await new Promise((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(0, '127.0.0.1', resolve);
    });
    const port = app.server.address().port;

    const pollerDeadline = Date.now() + 15000;
    while (Date.now() < pollerDeadline) {
      const seen = tokens.every((token) => (fetchMock.stats.byToken.get(token) || 0) > 0);
      if (seen && fetchMock.stats.maxActiveGetUpdates >= COMPANIES) break;
      await sleep(25);
    }
    const pollersStarted = tokens.every((token) => (fetchMock.stats.byToken.get(token) || 0) > 0);
    const maxConcurrentPollers = fetchMock.stats.maxActiveGetUpdates;
    if (!pollersStarted) {
      throw new Error('No arrancaron todos los pollers de Telegram: ' +
        tokens.filter((token) => !(fetchMock.stats.byToken.get(token) > 0)).join(', '));
    }

    const agent = makeAgent();
    const sessions = [];
    for (const company of seeded) {
      const adminCookie = await login(agent, port, company.host, {
        role: 'admin', username: 'admin', password: ADMIN_PASSWORD
      });
      const employeeCookies = [];
      for (let j = 0; j < EMPLOYEES; j += 1) {
        employeeCookies.push(await login(agent, port, company.host, {
          role: 'employee', code: String(101 + j), pin: EMPLOYEE_PIN
        }));
      }
      sessions.push({ host: company.host, adminCookie, employeeCookies });
    }

    const punchLatencies = [];
    const punchStatuses = {};
    const punchStarted = process.hrtime.bigint();
    await Promise.all(sessions.flatMap((session) => session.employeeCookies.map(async (cookie) => {
      const firstStarted = process.hrtime.bigint();
      const first = await httpRequest(agent, port, session.host, 'POST', '/api/me/punch', {
        cookie, body: { note: 'Carga E2E' }
      });
      punchLatencies.push(elapsedMs(firstStarted));
      punchStatuses[first.status] = (punchStatuses[first.status] || 0) + 1;
      const secondStarted = process.hrtime.bigint();
      const second = await httpRequest(agent, port, session.host, 'POST', '/api/me/punch', {
        cookie, body: { note: 'Carga E2E' }
      });
      punchLatencies.push(elapsedMs(secondStarted));
      punchStatuses[second.status] = (punchStatuses[second.status] || 0) + 1;
    })));
    const punchMs = elapsedMs(punchStarted);

    const scenarios = [];
    for (const session of sessions) {
      scenarios.push({ kind: 'admin.employees', host: session.host, cookie: session.adminCookie, method: 'GET', path: '/api/admin/employees' });
      scenarios.push({ kind: 'admin.week', host: session.host, cookie: session.adminCookie, method: 'GET', path: '/api/admin/week' });
      for (const cookie of session.employeeCookies) {
        scenarios.push({ kind: 'me.overview', host: session.host, cookie, method: 'GET', path: '/api/me/overview' });
        scenarios.push({ kind: 'me.report', host: session.host, cookie, method: 'GET', path: '/api/me/report' });
      }
    }

    const statuses = {};
    const errors = [];
    const byKind = {};
    const latencies = [];
    const pollerCallsBeforeLoad = fetchMock.stats.getUpdates;
    const startedAt = Date.now();
    const stopAt = startedAt + DURATION_SECONDS * 1000;
    let cursor = 0;
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (Date.now() < stopAt) {
        const scenario = scenarios[cursor % scenarios.length];
        cursor += 1;
        const requestStarted = process.hrtime.bigint();
        try {
          const response = await httpRequest(agent, port, scenario.host, scenario.method, scenario.path, { cookie: scenario.cookie });
          latencies.push(elapsedMs(requestStarted));
          statuses[response.status] = (statuses[response.status] || 0) + 1;
          const kind = byKind[scenario.kind] || (byKind[scenario.kind] = { requests: 0, errors: 0 });
          kind.requests += 1;
          if (response.status !== 200) {
            kind.errors += 1;
            errors.push({ kind: scenario.kind, host: scenario.host, status: response.status });
          }
        } catch (error) {
          latencies.push(elapsedMs(requestStarted));
          const kind = byKind[scenario.kind] || (byKind[scenario.kind] = { requests: 0, errors: 0 });
          kind.requests += 1;
          kind.errors += 1;
          errors.push({ kind: scenario.kind, host: scenario.host, error: error.message });
        }
      }
    }));
    const loadMs = Date.now() - startedAt;
    const pollerCallsDuringLoad = fetchMock.stats.getUpdates - pollerCallsBeforeLoad;
    agent.destroy();

    const punchExpected = sessions.length * EMPLOYEES * 2;
    const punchesOk = punchStatuses[200] || 0;
    const totalRequests = Object.values(statuses).reduce((sum, count) => sum + count, 0) + errors.length;
    const totalErrors = errors.length;
    const summary = {
      config: {
        companies: COMPANIES,
        employeesPerCompany: EMPLOYEES,
        concurrency: CONCURRENCY,
        durationSeconds: DURATION_SECONDS,
        pollDelayMs: POLL_DELAY_MS
      },
      pollers: {
        configured: COMPANIES,
        started: pollersStarted,
        maxConcurrentGetUpdates: maxConcurrentPollers,
        getUpdatesCalls: fetchMock.stats.getUpdates,
        getUpdatesCallsDuringLoad: pollerCallsDuringLoad,
        deleteWebhookCalls: fetchMock.stats.deleteWebhook
      },
      punches: {
        expected: punchExpected,
        ok: punchesOk,
        failed: punchExpected - punchesOk,
        statuses: punchStatuses,
        durationMs: Math.round(punchMs),
        latencyMs: latencySummary(punchLatencies)
      },
      load: {
        requests: totalRequests,
        rps: Math.round((totalRequests / (loadMs / 1000)) * 10) / 10,
        statuses,
        errors: totalErrors,
        byKind,
        latencyMs: latencySummary(latencies)
      },
      errorSamples: errors.slice(0, 5)
    };

    console.log(JSON.stringify(summary, null, 2));

    if (totalErrors > 0) {
      console.error('FALLO: hubo ' + totalErrors + ' errores HTTP durante la carga');
      exitCode = 1;
    }
    if (punchesOk !== punchExpected) {
      console.error('FALLO: no todas las checadas concurrentes terminaron con 200');
      exitCode = 1;
    }
    if (maxConcurrentPollers < COMPANIES) {
      console.error('FALLO: no se observaron todos los pollers concurrentes (' + maxConcurrentPollers + ' de ' + COMPANIES + ')');
      exitCode = 1;
    }
    if (pollerCallsDuringLoad === 0) {
      console.error('FALLO: los pollers no siguieron consultando durante la carga');
      exitCode = 1;
    }
  } finally {
    if (globalThis.fetch !== realFetch) globalThis.fetch = realFetch;
    if (app) {
      try { await app.close(); } catch (error) { console.error('[carga] error cerrando app:', error.message); }
    }
    if (seedDb) {
      try { await seedDb.close(); } catch (_) { /* ignore */ }
    }
    try { await adminClient.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); } catch (error) {
      console.error('[carga] no se pudo eliminar el esquema temporal:', error.message);
    }
    try { await adminClient.end(); } catch (_) { /* ignore */ }
  }
  return exitCode;
}

main().then((code) => {
  process.exitCode = code || 0;
}).catch((error) => {
  console.error('[carga] ERROR:', error.stack || error.message);
  process.exitCode = 1;
});
