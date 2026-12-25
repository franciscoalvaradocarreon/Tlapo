'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const time = require('../src/time');
const totp = require('../src/totp');
const {
  BASE_DOMAIN,
  PLATFORM_USERNAME,
  PLATFORM_PASSWORD,
  DEFAULT_TZ,
  COMPANY_ADMIN,
  WHATSAPP_VERIFY_TOKEN,
  WHATSAPP_APP_SECRET,
  WHATSAPP_ACCESS_TOKEN,
  WHATSAPP_PHONE_NUMBER_ID,
  TELEGRAM_BOT_TOKEN,
  TELEGRAM_WEBHOOK_SECRET,
  tenantHost,
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee,
  createSite,
  configureWhatsapp,
  configureTelegram,
  sendWhatsappWebhook,
  telegramUpdate,
  sendTelegramWebhook,
  localDateTime
} = require('./helpers');

function countFor(db, sql, params) {
  return db.prepare(sql).all(params);
}

test('plataforma: bootstrap del superadmin, sesión y límite de intentos', async () => {
  const ctx = await startApp({ authMaxFailures: 3 });
  try {
    assert.equal(ctx.app.bootstrap.created, true);
    assert.equal(ctx.app.bootstrap.username, PLATFORM_USERNAME);
    assert.equal(ctx.app.bootstrap.generated, false);
    assert.equal(ctx.app.bootstrap.password, PLATFORM_PASSWORD);

    const admins = await ctx.app.db.prepare('SELECT COUNT(*) AS n FROM platform_admins').get();
    assert.equal(admins.n, 1);

    const anon = ctx.client();
    let response = await anon.get('/api/platform/auth/me');
    assert.equal(response.status, 401);
    assert.equal(response.data.code, 'unauthorized');

    response = await anon.post('/api/platform/auth/login', {
      username: PLATFORM_USERNAME,
      password: 'incorrecta'
    });
    assert.equal(response.status, 401);
    assert.equal(response.data.code, 'invalid_credentials');
    response = await anon.get('/api/platform/auth/me');
    assert.equal(response.status, 401);

    response = await anon.post('/api/platform/auth/login', {
      username: PLATFORM_USERNAME,
      password: PLATFORM_PASSWORD
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.role, 'platform');
    assert.equal(response.data.admin.username, PLATFORM_USERNAME);
    assert.equal(response.data.baseDomain, BASE_DOMAIN);
    assert.equal(response.data.now, ctx.clock.now);

    response = await anon.get('/api/platform/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin.username, PLATFORM_USERNAME);
    assert.equal(response.data.baseDomain, BASE_DOMAIN);
    assert.equal(response.data.platformHost, BASE_DOMAIN);
    assert.equal(response.data.defaultTimezone, DEFAULT_TZ);
    assert.equal(response.data.defaultCountry, 'MX');
    assert.equal(response.data.now, ctx.clock.now);

    response = await anon.post('/api/platform/auth/logout');
    assert.equal(response.status, 200);
    response = await anon.get('/api/platform/auth/me');
    assert.equal(response.status, 401);

    for (let i = 0; i < 3; i++) {
      response = await anon.post('/api/platform/auth/login', {
        username: PLATFORM_USERNAME,
        password: 'tampoco-es-la-buena'
      });
      assert.equal(response.status, 401);
      assert.equal(response.data.code, 'invalid_credentials');
    }
    response = await anon.post('/api/platform/auth/login', {
      username: PLATFORM_USERNAME,
      password: PLATFORM_PASSWORD
    });
    assert.equal(response.status, 429);
    assert.equal(response.data.code, 'rate_limited');
  } finally {
    await ctx.close();
  }
});

test('plataforma: alta y listado de superadministradores, sesiones simultáneas', async () => {
  const ctx = await startApp();
  try {
    const anon = ctx.client();
    let response = await anon.get('/api/platform/admins');
    assert.equal(response.status, 401);

    const current = await loginPlatform(ctx);
    const currentMe = await current.get('/api/platform/auth/me');
    assert.equal(currentMe.status, 200);
    const currentId = currentMe.data.admin.id;

    response = await current.get('/api/platform/admins');
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.admins.map((admin) => admin.username), [PLATFORM_USERNAME]);
    assert.deepEqual(Object.keys(response.data.admins[0]).sort(), ['active', 'createdAt', 'id', 'twoFactorEnabled', 'username']);
    assert.equal(response.data.admins[0].active, true);

    response = await current.post('/api/platform/admins', { username: 'ana.plataforma' });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.admin.username, 'ana.plataforma');
    assert.equal(response.data.admin.createdAt, ctx.clock.now);
    assert.equal(typeof response.data.generatedPassword, 'string');
    assert.ok(response.data.generatedPassword.length >= 10);
    const anaPassword = response.data.generatedPassword;

    ctx.clock.advance(1000);
    response = await current.post('/api/platform/admins', {
      username: 'paco',
      password: 'Plataforma2026!'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.admin.username, 'paco');
    assert.equal(response.data.generatedPassword, null);

    response = await current.post('/api/platform/admins', {
      username: 'paco',
      password: 'OtraClave2026!'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate');

    response = await current.post('/api/platform/admins', {
      username: 'x',
      password: 'Plataforma2026!'
    });
    assert.equal(response.status, 400);
    response = await current.post('/api/platform/admins', {
      username: 'corta',
      password: '123'
    });
    assert.equal(response.status, 400);

    response = await current.get('/api/platform/admins');
    assert.equal(response.status, 200);
    assert.deepEqual(
      response.data.admins.map((admin) => admin.username),
      [PLATFORM_USERNAME, 'ana.plataforma', 'paco']
    );
    for (const admin of response.data.admins) {
      assert.deepEqual(Object.keys(admin).sort(), ['active', 'createdAt', 'id', 'twoFactorEnabled', 'username']);
    }

    const ana = ctx.client();
    response = await ana.post('/api/platform/auth/login', {
      username: 'ana.plataforma',
      password: anaPassword
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.role, 'platform');
    assert.equal(response.data.admin.username, 'ana.plataforma');

    const paco = ctx.client();
    response = await paco.post('/api/platform/auth/login', {
      username: 'paco',
      password: 'Plataforma2026!'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.role, 'platform');
    assert.equal(response.data.admin.username, 'paco');

    const sessions = [
      [current, PLATFORM_USERNAME],
      [ana, 'ana.plataforma'],
      [paco, 'paco']
    ];
    for (const [client, username] of sessions) {
      response = await client.get('/api/platform/auth/me');
      assert.equal(response.status, 200);
      assert.equal(response.data.admin.username, username);
      if (client === current) assert.equal(response.data.admin.id, currentId);
      response = await client.get('/api/platform/admins');
      assert.equal(response.status, 200);
      assert.equal(response.data.admins.length, 3);
    }

    const audits = await ctx.app.db.prepare(
      "SELECT actor_id, action, details FROM platform_audit WHERE action = 'platform_admin.created' ORDER BY id"
    ).all();
    assert.equal(audits.length, 2);
    assert.equal(audits[0].actor_id, currentId);
    assert.equal(audits[1].actor_id, currentId);
    assert.equal(JSON.parse(audits[0].details).username, 'ana.plataforma');
    assert.equal(JSON.parse(audits[1].details).username, 'paco');
  } finally {
    await ctx.close();
  }
});

test('plataforma: cambios, contraseña, baja, reactivación y protección de la cuenta propia', async () => {
  const ctx = await startApp();
  try {
    const current = await loginPlatform(ctx);
    const currentMe = await current.get('/api/platform/auth/me');
    const currentId = currentMe.data.admin.id;

    const currentOther = ctx.client();
    let response = await currentOther.post('/api/platform/auth/login', {
      username: PLATFORM_USERNAME,
      password: PLATFORM_PASSWORD
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await current.post('/api/platform/admins', { username: 'ana.plataforma' });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const ana = response.data.admin;
    const anaPassword = response.data.generatedPassword;
    assert.equal(ana.active, true);

    response = await current.post('/api/platform/admins', {
      username: 'paco',
      password: 'Plataforma2026!'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    const anon = ctx.client();
    response = await anon.patch('/api/platform/admins/' + ana.id, { active: false });
    assert.equal(response.status, 401);

    response = await current.patch('/api/platform/admins/' + ana.id, {});
    assert.equal(response.status, 400);
    response = await current.patch('/api/platform/admins/' + ana.id, { username: 'x' });
    assert.equal(response.status, 400);
    response = await current.patch('/api/platform/admins/' + ana.id, { password: 'corta' });
    assert.equal(response.status, 400);
    response = await current.patch('/api/platform/admins/' + ana.id, { active: 'no' });
    assert.equal(response.status, 400);
    response = await current.patch('/api/platform/admins/999999', { active: false });
    assert.equal(response.status, 404);

    const anaClient = ctx.client();
    response = await anaClient.post('/api/platform/auth/login', {
      username: 'ana.plataforma',
      password: anaPassword
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await current.patch('/api/platform/admins/' + ana.id, { username: 'ana.renombrada' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.admin.username, 'ana.renombrada');
    response = await anaClient.get('/api/platform/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin.username, 'ana.renombrada');
    response = await ctx.client().post('/api/platform/auth/login', {
      username: 'ana.plataforma',
      password: anaPassword
    });
    assert.equal(response.status, 401);
    response = await current.patch('/api/platform/admins/' + ana.id, { username: PLATFORM_USERNAME });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate');

    response = await current.patch('/api/platform/admins/' + ana.id, { password: '' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(typeof response.data.generatedPassword, 'string');
    assert.ok(response.data.generatedPassword.length >= 10);
    const anaPassword2 = response.data.generatedPassword;
    response = await anaClient.get('/api/platform/auth/me');
    assert.equal(response.status, 401);
    response = await ctx.client().post('/api/platform/auth/login', {
      username: 'ana.renombrada',
      password: anaPassword
    });
    assert.equal(response.status, 401);
    response = await ctx.client().post('/api/platform/auth/login', {
      username: 'ana.renombrada',
      password: anaPassword2
    });
    assert.equal(response.status, 200);

    response = await current.patch('/api/platform/admins/' + ana.id, { password: 'AnaLarga2026!' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.generatedPassword, null);

    response = await current.patch('/api/platform/admins/' + currentId, { active: false });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'cannot_deactivate_self');

    response = await current.patch('/api/platform/admins/' + ana.id, { active: false });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.admin.active, false);
    response = await ctx.client().post('/api/platform/auth/login', {
      username: 'ana.renombrada',
      password: 'AnaLarga2026!'
    });
    assert.equal(response.status, 401);
    response = await current.get('/api/platform/admins');
    assert.equal(response.data.admins.find((admin) => admin.id === ana.id).active, false);

    response = await current.patch('/api/platform/admins/' + ana.id, { active: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.admin.active, true);
    response = await ctx.client().post('/api/platform/auth/login', {
      username: 'ana.renombrada',
      password: 'AnaLarga2026!'
    });
    assert.equal(response.status, 200);

    response = await current.patch('/api/platform/admins/' + currentId, { password: 'SuperNuevaClave2026!' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await current.get('/api/platform/auth/me');
    assert.equal(response.status, 200);
    response = await currentOther.get('/api/platform/auth/me');
    assert.equal(response.status, 401);
    response = await ctx.client().post('/api/platform/auth/login', {
      username: PLATFORM_USERNAME,
      password: PLATFORM_PASSWORD
    });
    assert.equal(response.status, 401);
    response = await ctx.client().post('/api/platform/auth/login', {
      username: PLATFORM_USERNAME,
      password: 'SuperNuevaClave2026!'
    });
    assert.equal(response.status, 200);

    const audits = await ctx.app.db.prepare(
      "SELECT action, details FROM platform_audit WHERE action LIKE 'platform_admin.%' ORDER BY id"
    ).all();
    const actions = audits.map((audit) => audit.action);
    assert.ok(actions.includes('platform_admin.created'));
    assert.ok(actions.includes('platform_admin.updated'));
    assert.ok(actions.includes('platform_admin.password_changed'));
    assert.ok(actions.includes('platform_admin.deactivated'));
    assert.ok(actions.includes('platform_admin.reactivated'));
    for (const audit of audits) {
      const details = audit.details || '';
      for (const secret of [anaPassword, anaPassword2, 'AnaLarga2026!', 'SuperNuevaClave2026!']) {
        assert.equal(details.includes(secret), false);
      }
    }
    const renameAudit = audits.find((audit) => audit.action === 'platform_admin.updated');
    assert.equal(JSON.parse(renameAudit.details).previousUsername, 'ana.plataforma');
    assert.equal(JSON.parse(renameAudit.details).username, 'ana.renombrada');
    const deactivateAudit = audits.find((audit) => audit.action === 'platform_admin.deactivated');
    assert.equal(JSON.parse(deactivateAudit.details).targetId, ana.id);
  } finally {
    await ctx.close();
  }
});

test('empresas: alta, contraseña generada, listado con conteos, edición, baja y hosts', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);

    // Validaciones de alta.
    let response = await platform.post('/api/platform/companies', {
      name: 'Inválida', slug: 'Bad_Slug'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_slug');

    response = await platform.post('/api/platform/companies', {
      name: 'Reservada', slug: 'admin'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'reserved_slug');

    response = await platform.post('/api/platform/companies', {
      name: 'Zona mala', slug: 'zona-mala', timezone: 'No/Existe'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_timezone');

    response = await platform.post('/api/platform/companies', {
      name: 'País malo', slug: 'pais-malo', country: 'MEX'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_country');

    // Alta con contraseña explícita.
    const demo = await createCompany(platform, {
      slug: 'demo',
      name: 'Empresa Demo',
      adminPassword: 'DemoEmpresa2026!'
    });
    assert.equal(demo.generatedPassword, null);
    assert.equal(demo.adminUsername, COMPANY_ADMIN);
    assert.equal(demo.company.slug, 'demo');
    assert.equal(demo.company.active, true);
    assert.equal(demo.company.timezone, DEFAULT_TZ);
    assert.equal(demo.company.country, 'MX');
    assert.equal(demo.company.adminUsername, COMPANY_ADMIN);
    assert.deepEqual(demo.company.counts, { employees: 0, activeEmployees: 0, punches: 0 });

    const wa = demo.company.channels.whatsapp;
    assert.equal(wa.enabled, true);
    assert.equal(wa.configured, false);
    assert.equal(wa.mode, 'webhook');
    assert.deepEqual(wa.present, {
      verifyToken: false,
      appSecret: false,
      accessToken: false,
      phoneNumberId: false
    });
    assert.deepEqual(wa.missing, [
      'WHATSAPP_VERIFY_TOKEN',
      'WHATSAPP_APP_SECRET',
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_PHONE_NUMBER_ID'
    ]);
    const tg = demo.company.channels.telegram;
    assert.equal(tg.enabled, true);
    assert.equal(tg.configured, false);
    assert.equal(tg.mode, 'polling');
    assert.deepEqual(tg.present, { token: false, webhookSecret: false });
    assert.deepEqual(tg.missing, ['TELEGRAM_BOT_TOKEN']);

    // Slug duplicado.
    response = await platform.post('/api/platform/companies', {
      name: 'Otra Demo', slug: 'demo'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate_slug');

    // Alta sin contraseña: se genera y se devuelve una sola vez.
    const otra = await createCompany(platform, {
      slug: 'otra',
      name: 'Otra Empresa',
      adminUsername: 'jefe.otra',
      adminPassword: undefined
    });
    assert.equal(otra.generatedPassword !== null, true);
      assert.match(otra.generatedPassword, /^[A-Za-z0-9_!@#$%+-]{16,}$/);
    assert.equal(otra.adminUsername, 'jefe.otra');
    assert.equal(otra.adminPassword, otra.generatedPassword);
    assert.equal(otra.company.timezone, DEFAULT_TZ);
    assert.equal(otra.company.country, 'MX');

    const otraAdmin = await loginCompanyAdmin(ctx, otra);
    response = await otraAdmin.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin.username, 'jefe.otra');
    assert.equal(response.data.company.slug, 'otra');

    // Listado con conteos: demo tiene un empleado y una marca.
    let adminDemo = await loginCompanyAdmin(ctx, demo);
    const employee = await createEmployee(adminDemo);
    const staff = await loginEmployee(ctx, 'demo');
    response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await platform.get('/api/platform/companies');
    assert.equal(response.status, 200);
    const listedDemo = response.data.companies.find((company) => company.slug === 'demo');
    const listedOtra = response.data.companies.find((company) => company.slug === 'otra');
    assert.ok(listedDemo);
    assert.ok(listedOtra);
    assert.equal(listedDemo.adminUsername, COMPANY_ADMIN);
    assert.deepEqual(listedDemo.counts, { employees: 1, activeEmployees: 1, punches: 1 });
    assert.deepEqual(listedOtra.counts, { employees: 0, activeEmployees: 0, punches: 0 });
    assert.equal(listedOtra.adminUsername, 'jefe.otra');

    // Desactivar la empresa bloquea el host de la empresa, no la plataforma.
    response = await platform.patch('/api/platform/companies/' + demo.company.id, { active: false });
    assert.equal(response.status, 200);
    assert.equal(response.data.company.active, false);

    response = await adminDemo.get('/api/auth/me');
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'company_inactive');
    response = await ctx.client(tenantHost('demo')).get('/api/health');
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'company_inactive');
    response = await ctx.client(tenantHost('demo')).get('/');
    assert.equal(response.status, 403);
    assert.match(response.text, /inactiva/);

    response = await platform.get('/api/platform/companies');
    assert.equal(response.status, 200);
    assert.equal(
      response.data.companies.find((company) => company.slug === 'demo').active,
      false
    );

    response = await platform.patch('/api/platform/companies/' + demo.company.id, { active: true });
    assert.equal(response.status, 200);
    assert.equal(response.data.company.active, true);
    response = await adminDemo.get('/api/admin/employees');
    assert.equal(response.status, 401);
    adminDemo = await loginCompanyAdmin(ctx, demo);
    response = await adminDemo.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.company.slug, 'demo');

    // Editar nombre, zona horaria y país.
    response = await platform.patch('/api/platform/companies/' + demo.company.id, {
      name: 'Demo Renombrada',
      timezone: 'America/Cancun',
      country: 'US'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.company.name, 'Demo Renombrada');
    assert.equal(response.data.company.timezone, 'America/Cancun');
    assert.equal(response.data.company.country, 'US');
    assert.deepEqual(response.data.company.counts, { employees: 1, activeEmployees: 1, punches: 1 });

    response = await adminDemo.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.company.name, 'Demo Renombrada');
    assert.equal(response.data.tz, 'America/Cancun');
    response = await adminDemo.get('/api/time');
    assert.equal(response.status, 200);
    assert.equal(response.data.tz, 'America/Cancun');

    response = await platform.patch('/api/platform/companies/' + demo.company.id, {
      timezone: 'No/Existe'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_timezone');
    response = await platform.patch('/api/platform/companies/' + demo.company.id, {
      country: 'MEX'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_country');
    response = await platform.patch('/api/platform/companies/' + demo.company.id, { name: '' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');
    response = await platform.patch('/api/platform/companies/99999999', { name: 'No existe' });
    assert.equal(response.status, 404);
    assert.equal(response.data.code, 'not_found');

    // Host desconocido.
    const unknown = ctx.client('desconocido.' + BASE_DOMAIN);
    response = await unknown.get('/api/health');
    assert.equal(response.status, 404);
    assert.equal(response.data.code, 'unknown_host');
    response = await unknown.get('/');
    assert.equal(response.status, 404);
    assert.match(response.text, /Dominio no reconocido/);

    // Las rutas de plataforma y de empresa no cruzan de host.
    const platformAnon = ctx.client(BASE_DOMAIN);
    for (const pathname of ['/api/auth/me', '/api/me/overview', '/api/admin/week']) {
      response = await platformAnon.get(pathname);
      assert.equal(response.status, 404, pathname);
      assert.equal(response.data.code, 'not_found', pathname);
    }
    response = await platformAnon.post('/api/auth/login', {
      role: 'admin', username: COMPANY_ADMIN, password: demo.adminPassword
    });
    assert.equal(response.status, 404);
    assert.equal(response.data.code, 'not_found');

    const demoAnon = ctx.client(tenantHost('demo'));
    for (const pathname of ['/api/platform/auth/me', '/api/platform/companies']) {
      response = await demoAnon.get(pathname);
      assert.equal(response.status, 404, pathname);
      assert.equal(response.data.code, 'not_found', pathname);
    }
    response = await demoAnon.post('/api/platform/auth/login', {
      username: PLATFORM_USERNAME,
      password: PLATFORM_PASSWORD
    });
    assert.equal(response.status, 404);
    assert.equal(response.data.code, 'not_found');

    assert.ok(employee.id);
  } finally {
    await ctx.close();
  }
});

test('empresa: nombre corto, logo, lectura por rol y kiosco', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'marca',
      name: 'Empresa Patito',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const tenantAnon = ctx.client(tenantHost('marca'));
    const logoDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZkysAAAAASUVORK5CYII=';
    const logoBuffer = Buffer.from(logoDataUrl.split(',')[1], 'base64');

    let response = await admin.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.company.shortName, 'Empresa Patito');
    assert.equal(response.data.company.logoUrl, null);
    response = await tenantAnon.get('/api/kiosk/branding');
    assert.equal(response.status, 200);
    assert.deepEqual(response.data, { name: 'Empresa Patito', shortName: 'Empresa Patito', logoUrl: null, brandColor: null });

    response = await platform.patch('/api/platform/companies/' + company.company.id, {
      shortName: '  Patito  ',
      logo: logoDataUrl
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.company.shortName, 'Patito');
    assert.equal(response.data.company.hasLogo, true);
    const updatedAudit = await ctx.app.db.prepare(
      "SELECT details FROM platform_audit WHERE action = 'company.updated' ORDER BY id DESC LIMIT 1"
    ).get();
    assert.equal(String(updatedAudit.details).includes(logoDataUrl), false);

    response = await admin.get('/api/auth/me');
    assert.equal(response.data.company.shortName, 'Patito');
    assert.match(response.data.company.logoUrl, /^\/api\/company\/logo\?v=/);
    response = await admin.get('/api/company/logo');
    assert.equal(response.status, 200);
    assert.equal(response.headers['content-type'], 'image/png');
    assert.equal(response.buffer.equals(logoBuffer), true);
    response = await platform.get('/api/platform/companies/' + company.company.id + '/logo');
    assert.equal(response.status, 200);
    assert.equal(response.headers['content-type'], 'image/png');
    assert.equal(response.buffer.equals(logoBuffer), true);

    const employee = await createEmployee(admin);
    const staff = await loginEmployee(ctx, 'marca');
    response = await staff.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.employee.code, '101');
    assert.match(response.data.company.logoUrl, /^\/api\/company\/logo\?v=/);
    response = await staff.get('/api/company/logo');
    assert.equal(response.status, 200);
    assert.equal(response.headers['content-type'], 'image/png');
    assert.equal(response.buffer.equals(logoBuffer), true);

    response = await tenantAnon.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.match(response.data.company.logoUrl, /^\/api\/company\/logo\?v=/);
    response = await tenantAnon.get('/api/company/logo');
    assert.equal(response.status, 200);
    assert.equal(response.headers['content-type'], 'image/png');
    assert.equal(response.buffer.equals(logoBuffer), true);
    response = await ctx.client().get('/api/platform/companies/' + company.company.id + '/logo');
    assert.equal(response.status, 401);

    response = await tenantAnon.get('/api/kiosk/branding');
    assert.deepEqual(response.data, {
      name: 'Empresa Patito',
      shortName: 'Patito',
      logoUrl: response.data.logoUrl,
      brandColor: null
    });
    assert.match(response.data.logoUrl, /^\/api\/company\/logo\?v=/);

    const other = await createCompany(platform, { slug: 'otra-marca', name: 'Otra Marca' });
    const otherAdmin = await loginCompanyAdmin(ctx, other);
    response = await otherAdmin.get('/api/auth/me');
    assert.equal(response.data.company.shortName, 'Otra Marca');
    assert.equal(response.data.company.logoUrl, null);
    response = await otherAdmin.get('/api/company/logo');
    assert.equal(response.status, 404);
    response = await otherAdmin.get('/api/kiosk/branding');
    assert.equal(response.data.shortName, 'Otra Marca');

    response = await platform.patch('/api/platform/companies/' + company.company.id, {
      shortName: 'x'.repeat(33)
    });
    assert.equal(response.status, 400);
    response = await platform.patch('/api/platform/companies/' + company.company.id, {
      logo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_logo');
    response = await platform.patch('/api/platform/companies/' + company.company.id, {
      logo: 'data:image/png;base64,AAAA'
    });
    assert.equal(response.status, 400);

    response = await platform.patch('/api/platform/companies/' + company.company.id, {
      logo: null,
      shortName: ''
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.company.shortName, '');
    assert.equal(response.data.company.hasLogo, false);
    response = await admin.get('/api/auth/me');
    assert.equal(response.data.company.shortName, 'Empresa Patito');
    assert.equal(response.data.company.logoUrl, null);
    response = await staff.get('/api/auth/me');
    assert.equal(response.data.company.shortName, 'Empresa Patito');
    assert.equal(response.data.company.logoUrl, null);
    response = await admin.get('/api/company/logo');
    assert.equal(response.status, 404);
    response = await platform.get('/api/platform/companies/' + company.company.id + '/logo');
    assert.equal(response.status, 404);
    response = await tenantAnon.get('/api/kiosk/branding');
    assert.deepEqual(response.data, { name: 'Empresa Patito', shortName: 'Empresa Patito', logoUrl: null, brandColor: null });
  } finally {
    await ctx.close();
  }
});

test('plataforma: verificación de dominios para TLS on-demand', async () => {
  const ctx = await startApp({ domainCheckHost: 'tlapo-app' });
  try {
    const platform = await loginPlatform(ctx);
    await createCompany(platform, { slug: 'tls-demo', name: 'Empresa TLS' });
    const internal = ctx.client('tlapo-app');
    let response = await internal.get('/api/platform/domain-check?domain=tls-demo.tlapo.test');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);

    response = await internal.get('/api/platform/domain-check?domain=noexiste.tlapo.test');
    assert.equal(response.status, 404);
    response = await internal.get('/api/platform/domain-check?domain=x.tls-demo.tlapo.test');
    assert.equal(response.status, 404);
    response = await internal.get('/api/platform/domain-check?domain=tls-demo.tlapo.test.evil.example');
    assert.equal(response.status, 404);
    response = await ctx.client().get('/api/platform/domain-check?domain=tls-demo.tlapo.test');
    assert.equal(response.status, 404);
  } finally {
    await ctx.close();
  }
});

test('empresa: empleados, checadas, PIN, duplicados y sesiones aisladas entre empresas', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const alfa = await createCompany(platform, {
      slug: 'alfa', name: 'Alfa', adminPassword: 'AlfaEmpresa2026!'
    });
    const beta = await createCompany(platform, {
      slug: 'beta', name: 'Beta', adminPassword: 'BetaEmpresa2026!'
    });

    const adminA = ctx.client(tenantHost('alfa'));
    let response = await adminA.post('/api/auth/login', {
      role: 'admin', username: COMPANY_ADMIN, password: 'incorrecta'
    });
    assert.equal(response.status, 401);
    assert.equal(response.data.code, 'invalid_credentials');

    response = await adminA.post('/api/auth/login', {
      role: 'admin', username: COMPANY_ADMIN, password: alfa.adminPassword
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.role, 'admin');
    assert.equal(response.data.admin.username, COMPANY_ADMIN);
    assert.equal(response.data.tz, DEFAULT_TZ);
    assert.deepEqual(response.data.company, {
      id: alfa.company.id, slug: 'alfa', name: 'Alfa'
    });

    const adminCookie = response.setCookies.find((cookie) => cookie.startsWith('rc_admin='));
    assert.ok(adminCookie);
    assert.match(adminCookie, /HttpOnly/);
    assert.match(adminCookie, /SameSite=Lax/i);
    assert.doesNotMatch(adminCookie, /Domain=/i);

    response = await adminA.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin.username, COMPANY_ADMIN);
    assert.equal(response.data.employee, null);
    assert.equal(response.data.company.slug, 'alfa');

    // Alta y duplicados.
    const employee = await createEmployee(adminA);
    response = await adminA.post('/api/admin/employees', {
      code: '101', name: 'Repetida', role: 'Ventas', pin: '1234'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate_code');

    response = await adminA.post('/api/admin/employees', {
      code: '102', name: 'Otra', role: 'Ventas', phone: '5512345678', pin: '1234'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate_phone');

    const emp2 = await createEmployee(adminA, {
      code: '102', name: 'Luis', role: 'Ventas', phone: '5512345679', pin: '5678'
    });
    response = await adminA.patch('/api/admin/employees/' + emp2.id, {
      phone: '5512345678'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate_phone');
    response = await adminA.patch('/api/admin/employees/' + emp2.id, {
      name: 'Luis Pérez', role: 'Ventas', phone: ''
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.employee.name, 'Luis Pérez');
    assert.equal(response.data.employee.role, 'Ventas');
    assert.equal(response.data.employee.phone, '');

    // Empleado: login, overview, secuencia y kiosco.
    const staff = await loginEmployee(ctx, 'alfa');
    response = await staff.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin, null);
    assert.equal(response.data.employee.code, '101');
    assert.equal(response.data.company.slug, 'alfa');

    response = await staff.get('/api/me/overview');
    assert.equal(response.status, 200);
    assert.equal(response.data.nextKind, 'in');
    assert.equal(response.data.requireLocation, false);
    assert.deepEqual(response.data.recent, []);

    response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.kind, 'in');
    assert.equal(response.data.nextKind, 'out');
    ctx.clock.advance(60000);
    response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.kind, 'out');
    assert.equal(response.data.nextKind, 'in');

    response = await staff.get('/api/me/overview');
    assert.equal(response.status, 200);
    assert.equal(response.data.recent[0].kind, 'out');
    assert.equal(response.data.report.pairs.length, 1);
    assert.equal(response.data.report.pairs[0].totalMs, 60000);

    const kiosk = ctx.client(tenantHost('alfa'));
    response = await kiosk.post('/api/kiosk/punch', { code: '101', pin: '0000' });
    assert.equal(response.status, 401);
    assert.equal(response.data.code, 'invalid_credentials');
    response = await kiosk.post('/api/kiosk/punch', { code: '101', pin: '1234' });
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.kind, 'in');
    assert.equal(response.data.punch.locationKind, 'kiosk');
    assert.equal(response.data.punch.locationLabel, 'Kiosco');
    assert.equal(response.data.employee.code, '101');

    // Baja: invalida sesión y kiosco; alta con nuevo PIN.
    response = await adminA.patch('/api/admin/employees/' + employee.id, { active: false });
    assert.equal(response.status, 200);
    assert.equal(response.data.employee.active, false);
    assert.equal(typeof response.data.employee.deactivatedAt, 'number');
    response = await staff.get('/api/me/overview');
    assert.equal(response.status, 401);
    response = await kiosk.post('/api/kiosk/punch', { code: '101', pin: '1234' });
    assert.equal(response.status, 401);

    response = await adminA.patch('/api/admin/employees/' + employee.id, {
      active: true, pin: '5678'
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.employee.active, true);
    assert.equal(response.data.employee.deactivatedAt, null);

    response = await staff.get('/api/me/overview');
    assert.equal(response.status, 401);

    const staff2 = await loginEmployee(ctx, 'alfa', '101', '5678');
    response = await staff2.post('/api/me/pin', { currentPin: '5678', newPin: '4321' });
    assert.equal(response.status, 200);
    response = await staff2.post('/api/me/pin', { currentPin: '5678', newPin: '4321' });
    assert.equal(response.status, 401);
    assert.equal(response.data.code, 'invalid_credentials');
    const staff3 = await loginEmployee(ctx, 'alfa', '101', '4321');
    response = await staff3.get('/api/me/overview');
    assert.equal(response.status, 200);

    // Aislamiento de sesiones: la cookie de admin de Alfa no sirve en Beta.
    const betaClient = ctx.client(tenantHost('beta'));
    response = await betaClient.get('/api/admin/employees');
    assert.equal(response.status, 401);
    const cookieA = adminA.getCookie('rc_admin');
    assert.ok(cookieA);
    response = await betaClient.get('/api/admin/employees', {
      headers: { Cookie: 'rc_admin=' + cookieA }
    });
    assert.equal(response.status, 401);
    response = await adminA.get('/api/admin/employees', { host: tenantHost('beta') });
    assert.equal(response.status, 401);
    response = await adminA.get('/api/admin/employees');
    assert.equal(response.status, 200);
    assert.equal(response.data.employees.length, 2);

    const employeeCookieA = staff3.getCookie('rc_employee');
    assert.ok(employeeCookieA);
    response = await betaClient.get('/api/me/overview', {
      headers: { Cookie: 'rc_employee=' + employeeCookieA }
    });
    assert.equal(response.status, 401);

    // La cookie de plataforma no autoriza rutas de empresa.
    const platformCookie = platform.getCookie('rc_platform');
    assert.ok(platformCookie);
    response = await ctx.client(tenantHost('alfa')).get('/api/admin/week', {
      headers: { Cookie: 'rc_platform=' + platformCookie }
    });
    assert.equal(response.status, 401);

    // Separación de roles.
    response = await staff3.get('/api/admin/week');
    assert.equal(response.status, 401);
    response = await adminA.get('/api/me/overview');
    assert.equal(response.status, 401);
    assert.ok(beta.company.id);
  } finally {
    await ctx.close();
  }
});

test('geocercas: sitios, requireLocation, checadas por app y kiosco, y exportación CSV', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo', name: 'Demo', adminPassword: 'DemoEmpresa2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin);

    let response = await admin.post('/api/admin/sites', {
      name: 'Matriz', address: 'Av. Reforma 1, Ciudad de México', lat: 19.4326, lon: -99.1332, radiusM: 150, active: true
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const site = response.data.site;
    assert.equal(site.name, 'Matriz');
    assert.equal(site.radiusM, 150);
    assert.equal(site.active, true);

    response = await admin.post('/api/admin/sites', {
      name: 'Inválida', address: 'Av. Reforma 1, Ciudad de México', lat: 200, lon: 0, radiusM: 100
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_location');
    response = await admin.post('/api/admin/sites', {
      name: 'Radio inválido', address: 'Av. Reforma 1, Ciudad de México', lat: 19.4, lon: -99.1, radiusM: 0
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await admin.get('/api/admin/sites');
    assert.equal(response.status, 200);
    assert.equal(response.data.sites.length, 1);
    assert.equal(response.data.requireLocation, false);

    response = await admin.patch('/api/admin/sites/' + site.id, { radiusM: 200 });
    assert.equal(response.status, 200);
    assert.equal(response.data.site.radiusM, 200);

    const staff = await loginEmployee(ctx, 'demo');
    response = await staff.post('/api/me/punch', {
      lat: 19.4327, lon: -99.1333, accuracy: 8, note: 'Oficina'
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.locationKind, 'site');
    assert.equal(response.data.punch.locationLabel, 'Matriz');

    ctx.clock.advance(60000);
    response = await staff.post('/api/me/punch', {
      lat: 19.49, lon: -99.20, accuracy: 15, note: 'Visita a cliente'
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.locationKind, 'external');

    response = await admin.patch('/api/admin/settings', { requireLocation: true });
    assert.equal(response.status, 200);
    assert.equal(response.data.requireLocation, true);
    response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 422);
    assert.equal(response.data.code, 'location_required');
    response = await staff.post('/api/me/punch', {
      lat: 19.4325, lon: -99.1331, accuracy: 9
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.locationKind, 'site');
    assert.equal(response.data.punch.locationLabel, 'Matriz');

    response = await staff.get('/api/me/overview');
    assert.equal(response.status, 200);
    assert.equal(response.data.requireLocation, true);
    assert.equal(response.data.recent[0].locationKind, 'site');

    const kiosk = ctx.client(tenantHost('demo'));
    response = await kiosk.post('/api/kiosk/punch', { code: '101', pin: '1234' });
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.kind, 'out');
    assert.equal(response.data.punch.locationKind, 'kiosk');

    response = await admin.get('/api/admin/week');
    assert.equal(response.status, 200);
    const kinds = response.data.punches.map((punch) => punch.kind + ':' + punch.locationKind).sort();
    assert.deepEqual(kinds, ['in:site', 'in:site', 'out:external', 'out:kiosk']);
    const external = response.data.punches.find((punch) => punch.locationKind === 'external');
    assert.equal(external.note, 'Visita a cliente');
    assert.equal(external.accuracyM, 15);
    assert.equal(typeof external.lat, 'number');
    const report = response.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.pairs[0].inLocationKind, 'site');
    assert.equal(report.pairs[0].outLocationKind, 'external');

    const week = response.data.weekStart;
    assert.equal(week, time.weekStartKey(ctx.clock.now, DEFAULT_TZ));
    response = await admin.get('/api/admin/export?type=punches&week=' + week);
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /text\/csv/);
    assert.match(response.text, /Ubicación;Latitud;Longitud/);
    assert.match(response.text, /Visita a cliente/);
    response = await admin.get('/api/admin/export?type=summary&week=' + week);
    assert.equal(response.status, 200);
    assert.match(response.text, /Marcas exteriores;Marcas sin ubicación/);
    assert.match(response.text, /Ana Rivera/);
    response = await staff.get('/api/admin/export?type=punches&week=' + week);
    assert.equal(response.status, 401);
  } finally {
    await ctx.close();
  }
});

test('correcciones manuales: motivo, secuencia, anulación y bitácora', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo', name: 'Demo', adminPassword: 'DemoEmpresa2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin);
    const now = ctx.clock.now;
    const at = (hoursAgo) => localDateTime(now - hoursAgo * 3600000, DEFAULT_TZ);

    async function manual(kind, hoursAgo, reason) {
      const moment = at(hoursAgo);
      return admin.post('/api/admin/punches', {
        employeeId: employee.id,
        kind: kind,
        date: moment.date,
        time: moment.time,
        reason: reason === undefined ? 'Corrección de prueba' : reason
      });
    }

    let response = await manual('in', 4);
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const in1 = response.data.punch;
    response = await manual('out', 3);
    assert.equal(response.status, 201);
    const out1 = response.data.punch;
    response = await manual('in', 2);
    assert.equal(response.status, 201);

    response = await manual('out', 3.5);
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'sequence');

    response = await manual('out', 1);
    assert.equal(response.status, 201);
    const out2 = response.data.punch;

    response = await admin.post('/api/admin/punches/' + out2.id + '/void', {
      reason: 'Marca duplicada'
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.punch.status, 'voided');

    response = await admin.post('/api/admin/punches/' + out1.id + '/void', {
      reason: 'Prueba de secuencia'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'sequence');
    response = await admin.post('/api/admin/punches/' + in1.id + '/void', {
      reason: 'Prueba de secuencia'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'sequence');

    response = await manual('out', 1, '');
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await admin.get('/api/admin/audit?limit=100');
    assert.equal(response.status, 200);
    const actions = response.data.entries.map((entry) => entry.action);
    assert.ok(actions.includes('punch.created_manual'));
    assert.ok(actions.includes('punch.voided'));
    const voidEntry = response.data.entries.find(
      (entry) => entry.action === 'punch.voided' && entry.entityId === String(out2.id)
    );
    assert.ok(voidEntry);
    assert.equal(voidEntry.details.reason, 'Marca duplicada');
  } finally {
    await ctx.close();
  }
});

test('reporte semanal: hash, aceptación y cambio posterior a la aceptación', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo', name: 'Demo', adminPassword: 'DemoEmpresa2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin);
    const staff = await loginEmployee(ctx, 'demo');

    let response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200);
    ctx.clock.advance(2 * 3600000);
    response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200);

    response = await staff.get('/api/me/report');
    assert.equal(response.status, 200);
    assert.match(response.data.hash, /^[0-9a-f]{64}$/);
    assert.equal(response.data.pairs.length, 1);
    assert.equal(response.data.pairs[0].totalMs, 2 * 3600000);
    assert.equal(response.data.acceptance, null);
    const hash = response.data.hash;
    const week = response.data.weekStart;
    const outId = response.data.pairs[0].outId;
    assert.equal(week, time.weekStartKey(ctx.clock.now, DEFAULT_TZ));

    response = await staff.post('/api/me/report/accept', {
      week: week, hash: '0'.repeat(64)
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'stale');
    assert.equal(response.data.report.hash, hash);

    response = await staff.post('/api/me/report/accept', { week: week, hash: hash });
    assert.equal(response.status, 200);
    assert.equal(response.data.already, false);
    assert.equal(response.data.acceptance.periodStart, week);
    assert.equal(response.data.acceptance.hash, hash);

    response = await staff.post('/api/me/report/accept', { week: week, hash: hash });
    assert.equal(response.status, 200);
    assert.equal(response.data.already, true);

    response = await staff.get('/api/me/report?week=' + week);
    assert.equal(response.status, 200);
    assert.equal(response.data.acceptance.matches, true);
    assert.equal(response.data.acceptance.hash, hash);

    const nextWeek = time.addDateKey(week, 7);
    response = await staff.post('/api/me/report/accept', {
      week: nextWeek, hash: '0'.repeat(64)
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'future');

    response = await admin.post('/api/admin/punches/' + outId + '/void', {
      reason: 'Corrección posterior'
    });
    assert.equal(response.status, 200);

    response = await staff.get('/api/me/report?week=' + week);
    assert.equal(response.status, 200);
    assert.equal(response.data.acceptance.matches, false);
    assert.notEqual(response.data.hash, hash);
    const newHash = response.data.hash;

    response = await staff.post('/api/me/report/accept', { week: week, hash: hash });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'stale');
    assert.ok(response.data.report);
    assert.equal(response.data.report.hash, newHash);

    response = await staff.post('/api/me/report/accept', { week: week, hash: newHash });
    assert.equal(response.status, 200);
    assert.equal(response.data.already, false);

    response = await staff.get('/api/me/report?week=' + week);
    assert.equal(response.status, 200);
    assert.equal(response.data.acceptance.matches, true);
    assert.equal(response.data.acceptance.hash, newHash);
  } finally {
    await ctx.close();
  }
});

test('canales: configuración por plataforma, cifrado en reposo, toggles y no configurado 503', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo', name: 'Demo', adminPassword: 'DemoEmpresa2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);

    let response = await admin.get('/api/admin/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.enabled, true);
    assert.equal(response.data.channels.telegram.enabled, true);
    assert.equal(response.data.channels.whatsapp.configured, false);
    assert.equal(response.data.channels.telegram.configured, false);
    assert.equal(response.data.channels.whatsapp.mode, 'webhook');
    assert.equal(response.data.channels.telegram.mode, 'polling');
    assert.equal(response.data.channels.whatsapp.missing.length, 4);
    assert.deepEqual(response.data.channels.telegram.missing, ['TELEGRAM_BOT_TOKEN']);

    // La empresa no puede inyectar configuración de canal desde su endpoint.
    response = await admin.patch('/api/admin/channels', {
      channel: 'whatsapp',
      enabled: true,
      config: { verifyToken: 'token-de-la-empresa' }
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.configured, false);
    let row = await ctx.app.db.prepare(
      "SELECT config_encrypted FROM company_channels WHERE company_id = ? AND channel = 'whatsapp'"
    ).get(company.company.id);
    assert.equal(row.config_encrypted, null);

    // Configuración de WhatsApp desde la plataforma.
    response = await configureWhatsapp(platform, company.company.id);
    assert.equal(response.data.company.id, company.company.id);
    const waStatus = response.data.channels.whatsapp;
    assert.equal(waStatus.enabled, true);
    assert.equal(waStatus.configured, true);
    assert.equal(waStatus.mode, 'webhook');
    assert.equal(waStatus.dryRun, false);
    assert.deepEqual(waStatus.present, {
      verifyToken: true, appSecret: true, accessToken: true, phoneNumberId: true
    });
    assert.deepEqual(waStatus.missing, []);
    for (const secret of [WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_ACCESS_TOKEN]) {
      assert.equal(response.text.includes(secret), false, 'la respuesta no debe exponer ' + secret);
    }

    row = await ctx.app.db.prepare(
      "SELECT * FROM company_channels WHERE company_id = ? AND channel = 'whatsapp'"
    ).get(company.company.id);
    assert.match(row.config_encrypted, /^v1:/);
    for (const secret of [WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_ACCESS_TOKEN]) {
      assert.equal(row.config_encrypted.includes(secret), false, 'el secreto no debe estar en claro');
    }
    assert.equal(row.mode, 'webhook');
    assert.equal(row.enabled, 1);
    assert.equal(typeof row.config_updated_at, 'number');
    assert.ok(row.updated_by);

    response = await platform.get('/api/platform/companies/' + company.company.id + '/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.company.slug, 'demo');
    assert.equal(response.data.channels.whatsapp.configured, true);
    for (const secret of [WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_ACCESS_TOKEN]) {
      assert.equal(response.text.includes(secret), false);
    }

    response = await admin.get('/api/admin/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.configured, true);
    assert.deepEqual(response.data.channels.whatsapp.present, {
      verifyToken: true, appSecret: true, accessToken: true, phoneNumberId: true
    });
    for (const secret of [WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_ACCESS_TOKEN]) {
      assert.equal(response.text.includes(secret), false);
    }

    // Configuración de Telegram desde la plataforma.
    response = await configureTelegram(platform, company.company.id);
    const tgStatus = response.data.channels.telegram;
    assert.equal(tgStatus.enabled, true);
    assert.equal(tgStatus.configured, true);
    assert.equal(tgStatus.mode, 'webhook');
    assert.equal(tgStatus.dryRun, false);
    assert.deepEqual(tgStatus.present, { token: true, webhookSecret: true });
    assert.deepEqual(tgStatus.missing, []);
    for (const secret of [TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET]) {
      assert.equal(response.text.includes(secret), false);
    }

    row = await ctx.app.db.prepare(
      "SELECT * FROM company_channels WHERE company_id = ? AND channel = 'telegram'"
    ).get(company.company.id);
    assert.match(row.config_encrypted, /^v1:/);
    for (const secret of [TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET]) {
      assert.equal(row.config_encrypted.includes(secret), false);
    }
    assert.equal(row.mode, 'webhook');
    assert.equal(row.enabled, 1);

    // Toggle de empresa: solo cambia enabled del canal elegido.
    response = await admin.patch('/api/admin/channels', { channel: 'whatsapp', enabled: false });
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.enabled, false);
    assert.equal(response.data.channels.whatsapp.configured, true);
    assert.equal(response.data.channels.telegram.enabled, true);
    assert.equal(response.data.channels.telegram.configured, true);

    row = await ctx.app.db.prepare(
      "SELECT enabled, config_encrypted FROM company_channels WHERE company_id = ? AND channel = 'whatsapp'"
    ).get(company.company.id);
    assert.equal(row.enabled, 0);
    assert.ok(row.config_encrypted);
    row = await ctx.app.db.prepare(
      "SELECT enabled FROM company_channels WHERE company_id = ? AND channel = 'telegram'"
    ).get(company.company.id);
    assert.equal(row.enabled, 1);

    response = await admin.patch('/api/admin/channels', { channel: 'telegram', enabled: false });
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.telegram.enabled, false);
    assert.equal(response.data.channels.whatsapp.enabled, false);
    response = await admin.patch('/api/admin/channels', { channel: 'whatsapp', enabled: true });
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.enabled, true);
    assert.equal(response.data.channels.telegram.enabled, false);

    response = await admin.patch('/api/admin/channels', { channel: 'sms', enabled: true });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');
    response = await admin.patch('/api/admin/channels', { channel: 'whatsapp', enabled: 'sí' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await platform.patch(
      '/api/platform/companies/' + company.company.id + '/channels/telegram',
      { mode: 'bogus' }
    );
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');
    response = await platform.patch(
      '/api/platform/companies/' + company.company.id + '/channels/whatsapp',
      {}
    );
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');
    response = await platform.patch(
      '/api/platform/companies/' + company.company.id + '/channels/whatsapp',
      { config: 'no-es-un-objeto' }
    );
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');
    response = await platform.patch(
      '/api/platform/companies/' + company.company.id + '/channels/sms',
      { enabled: true }
    );
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');
    response = await platform.patch(
      '/api/platform/companies/99999999/channels/whatsapp',
      { enabled: true }
    );
    assert.equal(response.status, 404);
    assert.equal(response.data.code, 'not_found');

    // Empresa sin canales configurados: 503 en webhooks.
    const blank = await createCompany(platform, {
      slug: 'vacia', name: 'Vacía', adminPassword: 'VaciaEmpresa2026!'
    });
    const blankClient = ctx.client(tenantHost('vacia'));
    response = await blankClient.get(
      '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1'
    );
    assert.equal(response.status, 503);
    assert.equal(response.data.code, 'not_configured');
    response = await sendWhatsappWebhook(blankClient, {
      from: '5215512345678', id: 'wamid.vacia.1', type: 'text', text: { body: 'estado' }
    });
    assert.equal(response.status, 503);
    assert.equal(response.data.code, 'not_configured');
    response = await sendTelegramWebhook(
      blankClient,
      telegramUpdate(1, 9001, { text: '/start' })
    );
    assert.equal(response.status, 503);
    assert.equal(response.data.code, 'not_configured');

    // Telegram en modo webhook necesita secreto: estado missing y webhook 503.
    response = await platform.patch(
      '/api/platform/companies/' + blank.company.id + '/channels/telegram',
      { mode: 'webhook', enabled: true, config: { token: TELEGRAM_BOT_TOKEN } }
    );
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.channels.telegram.configured, false);
    assert.deepEqual(response.data.channels.telegram.missing, ['TELEGRAM_WEBHOOK_SECRET']);
    assert.deepEqual(response.data.channels.telegram.present, {
      token: true, webhookSecret: false
    });
    response = await sendTelegramWebhook(
      blankClient,
      telegramUpdate(2, 9001, { text: '/start' })
    );
    assert.equal(response.status, 503);
    assert.equal(response.data.code, 'not_configured');

    // Telegram en modo polling no acepta webhook.
    response = await platform.patch(
      '/api/platform/companies/' + blank.company.id + '/channels/telegram',
      { mode: 'polling' }
    );
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.telegram.mode, 'polling');
    assert.equal(response.data.channels.telegram.configured, true);
    response = await sendTelegramWebhook(
      blankClient,
      telegramUpdate(3, 9001, { text: '/start' })
    );
    assert.equal(response.status, 503);
    assert.equal(response.data.code, 'not_configured');

    assert.equal(ctx.whatsappSent.length, 0);
    assert.equal(ctx.telegramSent.length, 0);
  } finally {
    await ctx.close();
  }
});

test('WhatsApp: verificación, firma, ubicación, ENTRADA, duplicados, inactivo y requireLocation', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo', name: 'Demo', adminPassword: 'DemoEmpresa2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin);
    await createSite(admin);
    await configureWhatsapp(platform, company.company.id);

    const client = ctx.client(tenantHost('demo'));
    const from = '5215512345678';
    const locationMessage = (id, latitude, longitude) => ({
      from: from, id: id, type: 'location', location: { latitude: latitude, longitude: longitude }
    });
    const textMessage = (id, body, sender) => ({
      from: sender || from, id: id, type: 'text', text: { body: body }
    });

    let response = await client.get(
      '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=' +
      WHATSAPP_VERIFY_TOKEN + '&hub.challenge=abc123'
    );
    assert.equal(response.status, 200);
    assert.equal(response.text, 'abc123');
    response = await client.get(
      '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=incorrecto&hub.challenge=abc123'
    );
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'forbidden');

    // Ubicación en sitio y ENTRADA.
    response = await sendWhatsappWebhook(client, locationMessage(
      'wamid.loc.1', 19.4326, -99.1332
    ));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 1);
    assert.equal(ctx.whatsappSent[0].to, from);
    assert.match(ctx.whatsappSent[0].text, /Ubicación recibida/);

    response = await sendWhatsappWebhook(client, locationMessage(
      'wamid.loc.1', 19.4326, -99.1332
    ));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 1);
    let row = await ctx.app.db.prepare(
      'SELECT COUNT(*) AS n FROM whatsapp_messages WHERE company_id = ? AND wa_message_id = ?'
    ).get(company.company.id, 'wamid.loc.1');
    assert.equal(row.n, 1);

    response = await sendWhatsappWebhook(client, textMessage('wamid.txt.1', 'entrada'));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 2);
    assert.match(ctx.whatsappSent[1].text, /Entrada registrada/);
    assert.match(ctx.whatsappSent[1].text, /Empresa/);
    assert.match(ctx.whatsappSent[1].text, /Matriz/);

    response = await sendWhatsappWebhook(client, textMessage('wamid.txt.1', 'entrada'));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 2);

    // Ubicación exterior y SALIDA.
    response = await sendWhatsappWebhook(client, locationMessage(
      'wamid.loc.2', 19.49, -99.20
    ));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 3);
    assert.match(ctx.whatsappSent[2].text, /Ubicación recibida/);
    response = await sendWhatsappWebhook(client, textMessage('wamid.txt.2', 'salida'));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 4);
    assert.match(ctx.whatsappSent[3].text, /Salida registrada/);
    assert.match(ctx.whatsappSent[3].text, /Visita exterior/);

    // Firma inválida: 403 y sin registrar el mensaje.
    response = await sendWhatsappWebhook(client, textMessage('wamid.bad.1', 'estado'), {
      signature: 'sha256=deadbeef'
    });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'invalid_signature');
    assert.equal(ctx.whatsappSent.length, 4);
    row = await ctx.app.db.prepare(
      'SELECT COUNT(*) AS n FROM whatsapp_messages WHERE company_id = ? AND wa_message_id = ?'
    ).get(company.company.id, 'wamid.bad.1');
    assert.equal(row.n, 0);

    response = await sendWhatsappWebhook(client, textMessage('wamid.txt.4', 'estado'));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 5);
    assert.match(ctx.whatsappSent[4].text, /Última marca: salida/);

    response = await sendWhatsappWebhook(client, textMessage(
      'wamid.txt.5', 'entrada', '5215500000000'
    ));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 6);
    assert.match(ctx.whatsappSent[5].text, /no está registrado/);

    response = await admin.get('/api/admin/week');
    assert.equal(response.status, 200);
    let whatsappPunches = response.data.punches.filter((punch) => punch.source === 'whatsapp');
    assert.equal(whatsappPunches.length, 2);
    assert.ok(whatsappPunches.some(
      (punch) => punch.kind === 'in' && punch.locationKind === 'site' && punch.locationLabel === 'Matriz'
    ));
    assert.ok(whatsappPunches.some(
      (punch) => punch.kind === 'out' && punch.locationKind === 'external'
    ));

    // Con ubicación obligatoria y sin pin reciente se pide compartir ubicación.
    response = await admin.patch('/api/admin/settings', { requireLocation: true });
    assert.equal(response.status, 200);
    response = await sendWhatsappWebhook(client, textMessage('wamid.txt.6', 'entrada'));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 7);
    assert.match(ctx.whatsappSent[6].text, /compartir tu ubicación/);
    response = await admin.get('/api/admin/week');
    whatsappPunches = response.data.punches.filter((punch) => punch.source === 'whatsapp');
    assert.equal(whatsappPunches.length, 2);

    // Canal inactivo: aviso, sin marca ni registro de mensaje.
    response = await admin.patch('/api/admin/channels', { channel: 'whatsapp', enabled: false });
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.enabled, false);
    assert.equal(response.data.channels.telegram.enabled, true);
    response = await sendWhatsappWebhook(client, textMessage('wamid.off.1', 'estado'));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 8);
    assert.match(ctx.whatsappSent[7].text, /desactivado/);
    row = await ctx.app.db.prepare(
      'SELECT COUNT(*) AS n FROM whatsapp_messages WHERE company_id = ? AND wa_message_id = ?'
    ).get(company.company.id, 'wamid.off.1');
    assert.equal(row.n, 0);
    row = await ctx.app.db.prepare(
      "SELECT COUNT(*) AS n FROM punches WHERE company_id = ? AND source = 'whatsapp'"
    ).get(company.company.id);
    assert.equal(row.n, 2);

    response = await admin.patch('/api/admin/channels', { channel: 'whatsapp', enabled: true });
    assert.equal(response.status, 200);
    response = await sendWhatsappWebhook(client, textMessage('wamid.txt.7', 'estado'));
    assert.equal(response.status, 200);
    assert.equal(ctx.whatsappSent.length, 9);
    assert.match(ctx.whatsappSent[8].text, /Última marca: salida/);
  } finally {
    await ctx.close();
  }
});

test('Telegram: secreto, vinculación por contacto propio, ubicación, ENTRADA, duplicados e inactivo', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo', name: 'Demo', adminPassword: 'DemoEmpresa2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin);
    await createSite(admin);
    await configureTelegram(platform, company.company.id);

    const client = ctx.client(tenantHost('demo'));
    const chatId = 9001;
    const ownContact = {
      phone_number: '+525512345678', first_name: 'Ana', user_id: chatId
    };

    let response = await sendTelegramWebhook(
      client,
      telegramUpdate(90, chatId, { text: '/start' }),
      'incorrecto'
    );
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'forbidden');
    response = await sendTelegramWebhook(
      client,
      telegramUpdate(91, chatId, { text: '/start' }),
      null
    );
    assert.equal(response.status, 403);
    assert.equal(ctx.telegramSent.length, 0);

    response = await admin.get('/api/admin/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.telegram.enabled, true);
    assert.equal(response.data.channels.telegram.configured, true);
    assert.equal(response.data.channels.telegram.mode, 'webhook');

    // Canal inactivo: aviso, sin vínculo ni marcas.
    response = await admin.patch('/api/admin/channels', { channel: 'telegram', enabled: false });
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.telegram.enabled, false);
    assert.equal(response.data.channels.whatsapp.enabled, true);
    response = await sendTelegramWebhook(client, telegramUpdate(100, chatId, { text: '/start' }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 1);
    assert.match(ctx.telegramSent[0].text, /desactivado/);
    let row = await ctx.app.db.prepare(
      'SELECT COUNT(*) AS n FROM telegram_links WHERE company_id = ?'
    ).get(company.company.id);
    assert.equal(row.n, 0);
    row = await ctx.app.db.prepare(
      "SELECT COUNT(*) AS n FROM punches WHERE company_id = ? AND source = 'telegram'"
    ).get(company.company.id);
    assert.equal(row.n, 0);

    response = await admin.patch('/api/admin/channels', { channel: 'telegram', enabled: true });
    assert.equal(response.status, 200);

    response = await sendTelegramWebhook(client, telegramUpdate(101, chatId, { text: '/start' }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 2);
    assert.match(ctx.telegramSent[1].text, /Compartir mi número/);
    assert.equal(ctx.telegramSent[1].chatId, String(chatId));
    assert.equal(ctx.telegramSent[1].replyMarkup.keyboard[0][0].request_contact, true);

    // Un contacto que no es el propio se rechaza.
    response = await sendTelegramWebhook(client, telegramUpdate(102, chatId, {
      contact: { phone_number: '+525512345678', first_name: 'Otra', user_id: 12345 }
    }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 3);
    assert.match(ctx.telegramSent[2].text, /Comparte tu propio número/);
    row = await ctx.app.db.prepare(
      'SELECT COUNT(*) AS n FROM telegram_links WHERE company_id = ?'
    ).get(company.company.id);
    assert.equal(row.n, 0);

    response = await sendTelegramWebhook(client, telegramUpdate(103, chatId, {
      contact: ownContact
    }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 4);
    assert.match(ctx.telegramSent[3].text, /Listo, Ana Rivera/);
    row = await ctx.app.db.prepare(
      'SELECT * FROM telegram_links WHERE company_id = ?'
    ).get(company.company.id);
    assert.ok(row);
    assert.equal(row.employee_id, employee.id);
    assert.equal(row.chat_id, String(chatId));
    response = await admin.get('/api/admin/employees');
    assert.equal(response.status, 200);
    assert.equal(response.data.employees[0].telegramLinked, true);

    // Ubicación en sitio y ENTRADA.
    response = await sendTelegramWebhook(client, telegramUpdate(104, chatId, {
      location: { latitude: 19.4326, longitude: -99.1332 }
    }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 5);
    assert.match(ctx.telegramSent[4].text, /Ubicación recibida/);

    response = await sendTelegramWebhook(client, telegramUpdate(105, chatId, { text: 'entrada' }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 6);
    assert.match(ctx.telegramSent[5].text, /Entrada registrada/);
    assert.match(ctx.telegramSent[5].text, /Empresa/);
    assert.match(ctx.telegramSent[5].text, /Matriz/);

    // Actualización duplicada: no vuelve a procesar ni a responder.
    response = await sendTelegramWebhook(client, telegramUpdate(105, chatId, { text: 'entrada' }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 6);
    const duplicated = await ctx.app.db.prepare(
      'SELECT COUNT(*) AS n FROM telegram_messages WHERE company_id = ? AND update_id = ?'
    ).get(company.company.id, 105);
    assert.equal(duplicated.n, 1);
    row = await ctx.app.db.prepare(
      "SELECT COUNT(*) AS n FROM punches WHERE company_id = ? AND source = 'telegram'"
    ).get(company.company.id);
    assert.equal(row.n, 1);

    // Ubicación exterior, SALIDA y ESTADO.
    response = await sendTelegramWebhook(client, telegramUpdate(106, chatId, {
      location: { latitude: 19.49, longitude: -99.20 }
    }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 7);
    assert.match(ctx.telegramSent[6].text, /Ubicación recibida/);

    response = await sendTelegramWebhook(client, telegramUpdate(107, chatId, { text: 'salida' }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 8);
    assert.match(ctx.telegramSent[7].text, /Salida registrada/);
    assert.match(ctx.telegramSent[7].text, /Visita exterior/);

    response = await sendTelegramWebhook(client, telegramUpdate(108, chatId, { text: 'estado' }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 9);
    assert.match(ctx.telegramSent[8].text, /Última marca: salida/);

    // requireLocation: sin ubicación reciente pide compartirla y no registra.
    response = await admin.patch('/api/admin/settings', { requireLocation: true });
    assert.equal(response.status, 200);
    response = await sendTelegramWebhook(client, telegramUpdate(109, chatId, { text: 'entrada' }));
    assert.equal(response.status, 200);
    assert.equal(ctx.telegramSent.length, 10);
    assert.match(ctx.telegramSent[9].text, /compartir tu ubicación/);
    row = await ctx.app.db.prepare(
      "SELECT COUNT(*) AS n FROM punches WHERE company_id = ? AND source = 'telegram'"
    ).get(company.company.id);
    assert.equal(row.n, 2);

    response = await admin.get('/api/admin/week');
    assert.equal(response.status, 200);
    const telegramPunches = response.data.punches.filter((punch) => punch.source === 'telegram');
    assert.equal(telegramPunches.length, 2);
    assert.ok(telegramPunches.some(
      (punch) => punch.kind === 'in' && punch.locationKind === 'site' && punch.locationLabel === 'Matriz'
    ));
    assert.ok(telegramPunches.some(
      (punch) => punch.kind === 'out' && punch.locationKind === 'external'
    ));
  } finally {
    await ctx.close();
  }
});

test('aislamiento por empresa: mismo teléfono/chat en dos empresas no se mezcla', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const alfa = await createCompany(platform, {
      slug: 'alfa', name: 'Alfa', adminPassword: 'AlfaEmpresa2026!'
    });
    const beta = await createCompany(platform, {
      slug: 'beta', name: 'Beta', adminPassword: 'BetaEmpresa2026!'
    });
    const adminAlfa = await loginCompanyAdmin(ctx, alfa);
    const adminBeta = await loginCompanyAdmin(ctx, beta);
    const empAlfa = await createEmployee(adminAlfa, { name: 'Ana Alfa' });
    const empBeta = await createEmployee(adminBeta, { name: 'Ana Beta' });
    const tgEmpAlfa = await createEmployee(adminAlfa, {
      code: '102', name: 'Luis Alfa', phone: '5599999999'
    });
    const tgEmpBeta = await createEmployee(adminBeta, {
      code: '102', name: 'Luis Beta', phone: '5599999999'
    });
    await createSite(adminAlfa);
    await createSite(adminBeta);
    await configureWhatsapp(platform, alfa.company.id);
    await configureWhatsapp(platform, beta.company.id);
    await configureTelegram(platform, alfa.company.id);
    await configureTelegram(platform, beta.company.id);

    const clientAlfa = ctx.client(tenantHost('alfa'));
    const clientBeta = ctx.client(tenantHost('beta'));
    const from = '5215512345678';
    const locationMessage = {
      from: from,
      id: 'wamid.shared.loc',
      type: 'location',
      location: { latitude: 19.4326, longitude: -99.1332 }
    };
    const entradaMessage = {
      from: from,
      id: 'wamid.shared.in',
      type: 'text',
      text: { body: 'entrada' }
    };

    // Mismos mensajes (mismo id de WhatsApp) hacia ambas empresas.
    assert.equal((await sendWhatsappWebhook(clientAlfa, locationMessage)).status, 200);
    assert.equal((await sendWhatsappWebhook(clientBeta, locationMessage)).status, 200);
    assert.equal((await sendWhatsappWebhook(clientAlfa, entradaMessage)).status, 200);
    assert.equal((await sendWhatsappWebhook(clientBeta, entradaMessage)).status, 200);
    assert.equal(ctx.whatsappSent.length, 4);
    assert.match(ctx.whatsappSent[0].text, /Ubicación recibida/);
    assert.match(ctx.whatsappSent[1].text, /Ubicación recibida/);
    assert.match(ctx.whatsappSent[2].text, /Entrada registrada/);
    assert.match(ctx.whatsappSent[3].text, /Entrada registrada/);

    for (const [label, admin, employee, company] of [
      ['alfa', adminAlfa, empAlfa, alfa.company],
      ['beta', adminBeta, empBeta, beta.company]
    ]) {
      const week = await admin.get('/api/admin/week');
      assert.equal(week.status, 200, label);
      const whatsappPunches = week.data.punches.filter((punch) => punch.source === 'whatsapp');
      assert.equal(whatsappPunches.length, 1, label);
      assert.equal(whatsappPunches[0].employeeId, employee.id, label);
      assert.equal(whatsappPunches[0].kind, 'in', label);
      assert.equal(whatsappPunches[0].locationKind, 'site', label);
      assert.equal(whatsappPunches[0].locationLabel, 'Matriz', label);

      const messages = await countFor(
        ctx.app.db,
        'SELECT wa_message_id FROM whatsapp_messages WHERE company_id = ? ORDER BY wa_message_id',
        [company.id]
      );
      assert.deepEqual(
        messages.map((message) => message.wa_message_id),
        ['wamid.shared.in', 'wamid.shared.loc'],
        label
      );
    }

    // Mismos update_id y mismo chat_id hacia ambas empresas.
    async function sendTelegramToBoth(update) {
      const first = await sendTelegramWebhook(clientAlfa, update);
      assert.equal(first.status, 200, JSON.stringify(first.data));
      const second = await sendTelegramWebhook(clientBeta, update);
      assert.equal(second.status, 200, JSON.stringify(second.data));
    }

    await sendTelegramToBoth(telegramUpdate(300, 9001, { text: '/start' }));
    await sendTelegramToBoth(telegramUpdate(301, 9001, {
      contact: { phone_number: '+525599999999', first_name: 'Luis', user_id: 9001 }
    }));
    assert.equal(ctx.telegramSent.length, 4);
    assert.match(ctx.telegramSent[2].text, /Listo, Luis Alfa/);
    assert.match(ctx.telegramSent[3].text, /Listo, Luis Beta/);

    await sendTelegramToBoth(telegramUpdate(302, 9001, {
      location: { latitude: 19.4326, longitude: -99.1332 }
    }));
    await sendTelegramToBoth(telegramUpdate(303, 9001, { text: 'entrada' }));
    assert.equal(ctx.telegramSent.length, 8);
    assert.match(ctx.telegramSent[6].text, /Entrada registrada/);
    assert.match(ctx.telegramSent[7].text, /Entrada registrada/);

    for (const [label, admin, employee, company] of [
      ['alfa', adminAlfa, tgEmpAlfa, alfa.company],
      ['beta', adminBeta, tgEmpBeta, beta.company]
    ]) {
      const links = await countFor(
        ctx.app.db,
        'SELECT chat_id, employee_id FROM telegram_links WHERE company_id = ?',
        [company.id]
      );
      assert.equal(links.length, 1, label);
      assert.equal(links[0].chat_id, '9001', label);
      assert.equal(links[0].employee_id, employee.id, label);

      const week = await admin.get('/api/admin/week');
      assert.equal(week.status, 200, label);
      const telegramPunches = week.data.punches.filter((punch) => punch.source === 'telegram');
      assert.equal(telegramPunches.length, 1, label);
      assert.equal(telegramPunches[0].employeeId, employee.id, label);
      assert.equal(telegramPunches[0].kind, 'in', label);
      assert.equal(telegramPunches[0].locationKind, 'site', label);
      assert.equal(telegramPunches[0].locationLabel, 'Matriz', label);

      const updates = await countFor(
        ctx.app.db,
        'SELECT update_id FROM telegram_messages WHERE company_id = ? AND update_id = 300',
        [company.id]
      );
      assert.equal(updates.length, 1, label);
    }
  } finally {
    await ctx.close();
  }
});

test('CSRF, salud, tiempo, estáticas y protección de roles', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo', name: 'Demo', adminPassword: 'DemoEmpresa2026!'
    });
    const host = tenantHost('demo');

    // CSRF: todo POST/PATCH a /api sin X-Requested-With falla, en ambos hosts.
    const anon = ctx.client(host);
    let response = await anon.request('POST', '/api/auth/login', {
      role: 'admin', username: COMPANY_ADMIN, password: company.adminPassword
    }, { omitMarker: true });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'csrf');

    const platformAnon = ctx.client(BASE_DOMAIN);
    response = await platformAnon.request('POST', '/api/platform/auth/login', {
      username: PLATFORM_USERNAME, password: PLATFORM_PASSWORD
    }, { omitMarker: true });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'csrf');

    // Salud y tiempo.
    response = await anon.get('/api/health');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);
    assert.equal(response.data.now, ctx.clock.now);
    response = await anon.get('/api/time');
    assert.equal(response.status, 200);
    assert.equal(response.data.tz, DEFAULT_TZ);
    assert.equal(response.data.now, ctx.clock.now);
    response = await platform.get('/api/health');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);
    response = await platform.get('/api/time');
    assert.equal(response.status, 200);
    assert.equal(response.data.tz, DEFAULT_TZ);

    // Plataforma sirve su portada y sus recursos, no los de la empresa.
    response = await platform.get('/');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /text\/html/);
    assert.equal(response.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');
    assert.match(response.text, /Tlapo · Plataforma/);
    response = await platform.get('/platform.html');
    assert.equal(response.status, 200);
    assert.match(response.text, /Acceso de plataforma/);
    response = await platform.get('/assets/platform.js');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /javascript/);
    response = await platform.get('/assets/app.css');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /text\/css/);
    response = await platform.get('/assets/platform-manual.md');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /text\/markdown/);
    assert.match(response.text, /^# Manual de usuario para superadministración/);
    response = await platformAnon.get('/api/platform/manual');
    assert.equal(response.status, 401);
    response = await platform.get('/api/platform/manual');
    assert.equal(response.status, 200);
    assert.match(response.data.html, /<h1>Manual de usuario para superadministración<\/h1>/);
    assert.match(response.data.html, /<h2>3\. Seguridad de mi cuenta<\/h2>/);
    response = await platform.get('/privacidad.html');
    assert.equal(response.status, 200);
    assert.match(response.text, /Geolocalización/);
    response = await platform.get('/index.html');
    assert.equal(response.status, 404);
    response = await platform.get('/app.html');
    assert.equal(response.status, 404);

    // La empresa sirve su login y sus recursos, no la página de plataforma.
    response = await anon.get('/');
    assert.equal(response.status, 200);
    assert.match(response.text, /Tlapo · Entrar/);
    assert.match(response.text, /Código de empleado/);
    response = await anon.get('/platform.html');
    assert.equal(response.status, 404);
    assert.match(response.text, /No encontrado/);
    response = await anon.get('/platform%2Ehtml');
    assert.equal(response.status, 404);
    response = await anon.get('/platform');
    assert.equal(response.status, 404);
    response = await anon.get('/assets/platform.js');
    assert.equal(response.status, 404);
    response = await anon.get('/assets/%70latform.js');
    assert.equal(response.status, 404);
    response = await anon.get('/assets/platform-manual.md');
    assert.equal(response.status, 404);
    response = await anon.get('/assets/app.css');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /text\/css/);
    response = await anon.get('/privacidad.html');
    assert.equal(response.status, 200);
    assert.match(response.text, /Geolocalización/);
    response = await anon.get('/no-existe');
    assert.equal(response.status, 404);

    // Rutas protegidas y separación de roles.
    const anon2 = ctx.client(host);
    response = await anon2.get('/api/admin/week');
    assert.equal(response.status, 401);
    assert.equal(response.data.code, 'unauthorized');
    response = await anon2.get('/api/admin/export?type=punches');
    assert.equal(response.status, 401);

    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin);
    const staff = await loginEmployee(ctx, 'demo');

    response = await admin.request('PATCH', '/api/admin/settings', {
      requireLocation: true
    }, { omitMarker: true });
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'csrf');

    response = await staff.get('/api/admin/week');
    assert.equal(response.status, 401);
    response = await staff.get('/api/admin/export?type=punches');
    assert.equal(response.status, 401);
    response = await staff.get('/api/me/report');
    assert.equal(response.status, 200);
    response = await admin.get('/api/me/overview');
    assert.equal(response.status, 401);
  } finally {
    await ctx.close();
  }
});

test('empresas: datos variables del aviso de privacidad', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    let response = await platform.post('/api/platform/companies', {
      name: 'Sin aviso', slug: 'sin-aviso'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    const created = await createCompany(platform, {
      slug: 'privacidad-demo',
      name: 'Privacidad Demo',
      legalName: 'Privacidad & Datos, S.A. de C.V.',
      legalAddress: 'Av. Reforma 100, Ciudad de México',
      privacyContactName: 'Dirección de Privacidad',
      privacyEmail: 'privacidad@privacidad.mx',
      arcoContact: 'Tel. 55 5555 5555'
    });
    assert.equal(created.company.legalName, 'Privacidad & Datos, S.A. de C.V.');
    assert.equal(created.company.legalAddress, 'Av. Reforma 100, Ciudad de México');
    assert.equal(created.company.privacyContactName, 'Dirección de Privacidad');
    assert.equal(created.company.privacyEmail, 'privacidad@privacidad.mx');
    assert.equal(created.company.arcoContact, 'Tel. 55 5555 5555');

    const tenant = ctx.client(tenantHost('privacidad-demo'));
    response = await tenant.get('/privacidad.html');
    assert.equal(response.status, 200);
    assert.match(response.text, /Privacidad &amp; Datos, S\.A\. de C\.V\./);
    assert.doesNotMatch(response.text, /Privacidad & Datos, S\.A\. de C\.V\./);
    assert.match(response.text, /Av\. Reforma 100, Ciudad de México/);
    assert.match(response.text, /Dirección de Privacidad/);
    assert.match(response.text, /privacidad@privacidad\.mx/);
    assert.match(response.text, /Tel\. 55 5555 5555/);
    assert.doesNotMatch(response.text, /\[Razón social\]/);
    assert.doesNotMatch(response.text, /\[domicilio fiscal o del centro de trabajo\]/);
    assert.doesNotMatch(response.text, /\[nombre o área\]/);
    assert.doesNotMatch(response.text, /\[correo electrónico\]/);
    assert.doesNotMatch(response.text, /\[correo o medio de contacto\]/);

    response = await platform.patch('/api/platform/companies/' + created.company.id, {
      privacyContactName: 'Área Legal',
      arcoContact: ''
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.company.privacyContactName, 'Área Legal');
    assert.equal(response.data.company.arcoContact, '');

    response = await tenant.get('/privacidad.html');
    assert.equal(response.status, 200);
    assert.match(response.text, /Área Legal/);
    assert.doesNotMatch(response.text, /Tel\. 55 5555 5555/);
    assert.match(response.text, /privacidad@privacidad\.mx/);
    assert.doesNotMatch(response.text, /\[correo o medio de contacto\]/);
  } finally {
    await ctx.close();
  }
});

test('sesiones: revocación por PIN, contraseña y cambio propio', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const created = await createCompany(platform, {
      slug: 'sesiones-demo',
      name: 'Sesiones Demo'
    });
    const admin = await loginCompanyAdmin(ctx, created);
    const admin2 = await loginCompanyAdmin(ctx, created);
    const employee = await createEmployee(admin);
    const staff = await loginEmployee(ctx, 'sesiones-demo', employee.code, '1234');
    const staff2 = await loginEmployee(ctx, 'sesiones-demo', employee.code, '1234');

    let response = await admin.patch('/api/admin/employees/' + employee.id, { pin: '5678' });
    assert.equal(response.status, 200);
    response = await staff.get('/api/me/overview');
    assert.equal(response.status, 401);
    response = await staff2.get('/api/me/overview');
    assert.equal(response.status, 401);

    const staff3 = await loginEmployee(ctx, 'sesiones-demo', employee.code, '5678');
    const staff4 = await loginEmployee(ctx, 'sesiones-demo', employee.code, '5678');
    response = await staff3.post('/api/me/pin', { currentPin: '5678', newPin: '4321' });
    assert.equal(response.status, 200);
    response = await staff3.get('/api/me/overview');
    assert.equal(response.status, 200);
    response = await staff4.get('/api/me/overview');
    assert.equal(response.status, 401);

    response = await admin.post('/api/admin/password', {
      currentPassword: created.adminPassword,
      newPassword: 'OtraClaveAdmin2026!'
    });
    assert.equal(response.status, 200);
    response = await admin.get('/api/admin/employees');
    assert.equal(response.status, 200);
    response = await admin2.get('/api/admin/employees');
    assert.equal(response.status, 401);
  } finally {
    await ctx.close();
  }
});

test('plataforma: alta, login en dos pasos, recuperación y cierre global de sesiones', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const username = 'dosfactores';
    const password = 'DosFactores-2026!';
    let response = await platform.post('/api/platform/admins', { username, password });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    const admin = ctx.client(BASE_DOMAIN);
    response = await admin.post('/api/platform/auth/login', { username, password });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.role, 'platform');
    response = await admin.get('/api/platform/auth/me');
    assert.equal(response.data.twoFactorEnabled, false);

    response = await admin.post('/api/platform/auth/2fa/setup');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const secret = response.data.secret;
    assert.match(response.data.otpAuthUrl, /^otpauth:\/\/totp\//);
    response = await admin.post('/api/platform/auth/2fa/enable', {
      code: totp.totpCode(secret, ctx.clock.now)
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.twoFactorEnabled, true);
    const recoveryCodes = response.data.recoveryCodes;
    assert.equal(recoveryCodes.length, 8);

    response = await platform.get('/api/platform/admins');
    assert.equal(
      response.data.admins.find((item) => item.username === username).twoFactorEnabled,
      true
    );
    response = await admin.get('/api/platform/auth/sessions');
    assert.equal(response.status, 200);
    assert.equal(response.data.sessions[0].current, true);

    const second = ctx.client(BASE_DOMAIN);
    response = await second.post('/api/platform/auth/login', { username, password });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.twoFactorRequired, true);
    assert.ok(response.data.challenge);
    const firstChallenge = response.data.challenge;
    response = await second.get('/api/platform/auth/me');
    assert.equal(response.status, 401);
    response = await second.post('/api/platform/auth/login/2fa', {
      challenge: firstChallenge,
      code: 'codigo-invalido'
    });
    assert.equal(response.status, 401);

    const fourth = ctx.client(BASE_DOMAIN);
    response = await fourth.post('/api/platform/auth/login', { username, password });
    response = await fourth.post('/api/platform/auth/login/2fa', {
      challenge: response.data.challenge,
      code: totp.totpCode(secret, ctx.clock.now)
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.role, 'platform');

    const recover = ctx.client(BASE_DOMAIN);
    response = await recover.post('/api/platform/auth/login', { username, password });
    response = await recover.post('/api/platform/auth/login/2fa', {
      challenge: response.data.challenge,
      code: recoveryCodes[0]
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await admin.post('/api/platform/auth/logout-all');
    assert.equal(response.status, 200);
    response = await admin.get('/api/platform/auth/sessions');
    assert.equal(response.status, 401);
  } finally {
    await ctx.close();
  }
});

test('plataforma: política de contraseñas y auditoría de accesos', async () => {
  const ctx = await startApp();
  try {
    const current = await loginPlatform(ctx);
    let response = await current.post('/api/platform/admins', {
      username: 'debil',
      password: 'debil12345678'
    });
    assert.equal(response.status, 400);
    response = await current.post('/api/platform/admins', {
      username: 'fuerte',
      password: 'FuerteClave-2026!'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    response = await current.get('/api/platform/audit?limit=20');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const actions = response.data.events.map((event) => event.action);
    assert.ok(actions.includes('platform.login'));
    assert.ok(actions.includes('platform_admin.created'));

    const anon = ctx.client();
    response = await anon.get('/api/platform/audit');
    assert.equal(response.status, 401);
  } finally {
    await ctx.close();
  }
});

test('RLS: aislamiento por company_id y contexto de plataforma', async () => {
  const ctx = await startApp();
  const probe = 'tlapo_rls_probe_' + crypto.randomBytes(5).toString('hex');
  let roleCreated = false;
  try {
    const platform = await loginPlatform(ctx);
    const first = await createCompany(platform, {
      name: 'RLS Uno',
      slug: 'rls-uno',
      adminUsername: 'rlsadmin1',
      adminPassword: 'RlsAdmin-2026!',
      legalName: 'RLS Uno, S.A. de C.V.',
      legalAddress: 'Calle Uno 1, Ciudad de México',
      privacyContactName: 'Privacidad RLS Uno',
      privacyEmail: 'privacidad@rls-uno.mx',
      arcoContact: 'privacidad@rls-uno.mx'
    });
    const second = await createCompany(platform, {
      name: 'RLS Dos',
      slug: 'rls-dos',
      adminUsername: 'rlsadmin2',
      adminPassword: 'RlsAdmin-2026!',
      legalName: 'RLS Dos, S.A. de C.V.',
      legalAddress: 'Calle Dos 2, Ciudad de México',
      privacyContactName: 'Privacidad RLS Dos',
      privacyEmail: 'privacidad@rls-dos.mx',
      arcoContact: 'privacidad@rls-dos.mx'
    });

    const context = await ctx.app.db.runWithContext(
      { platform: false, companyId: first.company.id },
      () => ctx.app.db.prepare(
        "SELECT current_setting('app.company_id', true) AS company_id, current_setting('app.is_platform', true) AS is_platform"
      ).get()
    );
    assert.equal(context.company_id, String(first.company.id));
    assert.equal(context.is_platform, 'off');

    await ctx.app.db.prepare(
      'CREATE ROLE "' + probe + '" NOLOGIN NOSUPERUSER NOBYPASSRLS'
    ).run();
    roleCreated = true;
    await ctx.app.db.prepare('GRANT USAGE ON SCHEMA "' + ctx.schema + '" TO "' + probe + '"').run();
    await ctx.app.db.prepare('GRANT SELECT ON ALL TABLES IN SCHEMA "' + ctx.schema + '" TO "' + probe + '"').run();
    await ctx.app.db.prepare('GRANT INSERT ON settings TO "' + probe + '"').run();

    const tableChecks = await ctx.app.db.prepare(
      "SELECT COUNT(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relrowsecurity AND c.relforcerowsecurity"
    ).get(ctx.schema);
    assert.equal(tableChecks.n, 20);
    const policyChecks = await ctx.app.db.prepare(
      'SELECT COUNT(*)::int AS n FROM pg_policies WHERE schemaname = ? AND policyname = ?'
    ).get(ctx.schema, 'company_isolation');
    assert.equal(policyChecks.n, 20);

    const client = await ctx.app.db.pool.connect();
    try {
      await client.query('SET ROLE "' + probe + '"');
      const withoutContext = await client.query('SELECT COUNT(*)::int AS n FROM admins');
      assert.equal(withoutContext.rows[0].n, 0);

      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.is_platform', 'off', true), set_config('app.company_id', $1, true)",
        [String(first.company.id)]
      );
      const ownRows = await client.query('SELECT DISTINCT company_id::text AS company_id FROM admins');
      assert.deepEqual(ownRows.rows.map((row) => row.company_id), [String(first.company.id)]);
      await client.query('COMMIT');

      await client.query('BEGIN');
      await client.query("SELECT set_config('app.is_platform', 'on', true)");
      const platformRows = await client.query('SELECT COUNT(*)::int AS n FROM admins');
      assert.equal(platformRows.rows[0].n, 2);
      await client.query('COMMIT');

      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.is_platform', 'off', true), set_config('app.company_id', $1, true)",
        [String(first.company.id)]
      );
      await assert.rejects(
        client.query(
          'INSERT INTO settings (company_id, key, value) VALUES ($1, $2, $3)',
          [String(second.company.id), 'rls_probe', 'x']
        ),
        (error) => error.code === '42501'
      );
      await client.query('ROLLBACK');
    } finally {
      try { await client.query('RESET ROLE'); } catch (_) { /* ignore */ }
      client.release();
    }
  } finally {
    if (roleCreated) {
      try {
        await ctx.app.db.prepare('DROP OWNED BY "' + probe + '"').run();
        await ctx.app.db.prepare('DROP ROLE "' + probe + '"').run();
      } catch (_) { /* la limpieza no debe ocultar el resultado */ }
    }
    await ctx.close();
  }
});

test('empleados: revocación de vínculos de mensajería', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const created = await createCompany(platform, {
      name: 'Links Demo',
      slug: 'links-demo',
      adminUsername: 'linksadmin',
      adminPassword: 'LinksAdmin-2026!',
      legalName: 'Links Demo, S.A. de C.V.',
      legalAddress: 'Calle Enlaces 1, Ciudad de México',
      privacyContactName: 'Privacidad Links',
      privacyEmail: 'privacidad@links-demo.mx',
      arcoContact: 'privacidad@links-demo.mx'
    });
    const admin = await loginCompanyAdmin(ctx, created);
    const employee = await createEmployee(admin, {
      code: '901',
      name: 'Empleado Vínculos',
      pin: '1234'
    });
    const companyId = created.company.id;
    const now = ctx.clock.now;

    async function seedLinks() {
      await ctx.app.db.prepare(
        'DELETE FROM channel_link_tokens WHERE company_id = ? AND employee_id = ?'
      ).run(companyId, employee.id);
      await ctx.app.db.prepare(
        'DELETE FROM channel_links WHERE company_id = ? AND employee_id = ?'
      ).run(companyId, employee.id);
      await ctx.app.db.prepare(
        'DELETE FROM telegram_links WHERE company_id = ? AND employee_id = ?'
      ).run(companyId, employee.id);
      await ctx.app.db.prepare(
        'INSERT INTO channel_link_tokens (token_hash, channel, company_id, employee_id, created_at, expires_at, used_at) VALUES (?,?,?,?,?,?,?)'
      ).run('link-token-hash', 'whatsapp', companyId, employee.id, now, now + 60000, null);
      await ctx.app.db.prepare(
        'INSERT INTO channel_links (channel, external_id, company_id, employee_id, active, linked_at, last_used_at) VALUES (?,?,?,?,?,?,?)'
      ).run('whatsapp', 'link-external-1', companyId, employee.id, 1, now, now);
      await ctx.app.db.prepare(
        'INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)'
      ).run(companyId, 'link-chat-1', employee.id, now);
    }

    async function counts() {
      const tokens = await ctx.app.db.prepare(
        'SELECT COUNT(*)::int AS n FROM channel_link_tokens WHERE company_id = ? AND employee_id = ?'
      ).get(companyId, employee.id);
      const channelLinks = await ctx.app.db.prepare(
        'SELECT COUNT(*)::int AS n FROM channel_links WHERE company_id = ? AND employee_id = ?'
      ).get(companyId, employee.id);
      const telegramLinks = await ctx.app.db.prepare(
        'SELECT COUNT(*)::int AS n FROM telegram_links WHERE company_id = ? AND employee_id = ?'
      ).get(companyId, employee.id);
      return { tokens: tokens.n, channelLinks: channelLinks.n, telegramLinks: telegramLinks.n };
    }

    await seedLinks();
    let response = await admin.patch('/api/admin/employees/' + employee.id, { active: false });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(await counts(), { tokens: 0, channelLinks: 0, telegramLinks: 0 });

    // Un vínculo viejo que exista al reactivar tampoco debe sobrevivir.
    await seedLinks();
    response = await admin.patch('/api/admin/employees/' + employee.id, { active: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(await counts(), { tokens: 0, channelLinks: 0, telegramLinks: 0 });

    await seedLinks();
    response = await admin.patch('/api/admin/employees/' + employee.id, { pin: '2468' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(await counts(), { tokens: 0, channelLinks: 0, telegramLinks: 0 });

    await seedLinks();
    response = await admin.patch('/api/admin/employees/' + employee.id, { phone: '5599999999' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(await counts(), { tokens: 0, channelLinks: 0, telegramLinks: 0 });

    await seedLinks();
    response = await admin.get('/api/admin/employees');
    assert.equal(response.data.employees[0].channelLinked, true);
    assert.equal(response.data.employees[0].telegramLinked, true);
    response = await admin.post('/api/admin/employees/' + employee.id + '/revoke-links');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(response.data.revoked, { tokens: 1, channelLinks: 1, telegramLinks: 1 });
    assert.deepEqual(await counts(), { tokens: 0, channelLinks: 0, telegramLinks: 0 });
  } finally {
    await ctx.close();
  }
});

test('plataforma: administradores de empresa, alta, contraseña y baja', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const created = await createCompany(platform, {
      name: 'Admins Demo',
      slug: 'admins-demo',
      adminUsername: 'jefe',
      adminPassword: 'JefeInicial2026!',
      legalName: 'Admins Demo, S.A. de C.V.',
      legalAddress: 'Calle Administración 1, Ciudad de México',
      privacyContactName: 'Privacidad Admins',
      privacyEmail: 'privacidad@admins-demo.mx',
      arcoContact: 'privacidad@admins-demo.mx'
    });
    const companyId = created.company.id;
    const companyHost = tenantHost(created.company.slug);

    let response = await platform.get('/api/platform/companies/' + companyId + '/admins');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.admins.length, 1);
    assert.equal(response.data.admins[0].username, 'jefe');
    const initialAdminId = response.data.admins[0].id;
    assert.equal(response.data.admins[0].active, true);

    response = await platform.post('/api/platform/companies/' + companyId + '/admins', {
      username: 'operador',
      password: 'Operador2026!'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.generatedPassword, null);
    const operatorId = response.data.admin.id;

    const operator = ctx.client(companyHost);
    response = await operator.post('/api/auth/login', {
      role: 'admin',
      username: 'operador',
      password: 'Operador2026!'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await platform.post('/api/platform/companies/' + companyId + '/admins', {
      username: 'automatico'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(typeof response.data.generatedPassword, 'string');
    const automaticId = response.data.admin.id;

    response = await platform.patch(
      '/api/platform/companies/' + companyId + '/admins/' + operatorId,
      { password: 'NuevaClave2026!' }
    );
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await operator.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin, null);
    const oldPassword = ctx.client(companyHost);
    response = await oldPassword.post('/api/auth/login', {
      role: 'admin',
      username: 'operador',
      password: 'Operador2026!'
    });
    assert.equal(response.status, 401);
    const current = ctx.client(companyHost);
    response = await current.post('/api/auth/login', {
      role: 'admin',
      username: 'operador',
      password: 'NuevaClave2026!'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await platform.patch(
      '/api/platform/companies/' + companyId + '/admins/' + operatorId,
      { active: false }
    );
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await current.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin, null);
    const inactive = ctx.client(companyHost);
    response = await inactive.post('/api/auth/login', {
      role: 'admin',
      username: 'operador',
      password: 'NuevaClave2026!'
    });
    assert.equal(response.status, 401);

    response = await platform.patch(
      '/api/platform/companies/' + companyId + '/admins/' + initialAdminId,
      { active: false }
    );
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await platform.patch(
      '/api/platform/companies/' + companyId + '/admins/' + automaticId,
      { active: false }
    );
    assert.equal(response.status, 409, JSON.stringify(response.data));
    assert.equal(response.data.code, 'last_admin');

    response = await platform.patch(
      '/api/platform/companies/' + companyId + '/admins/' + operatorId,
      { active: true }
    );
    assert.equal(response.status, 200, JSON.stringify(response.data));

    const audits = await ctx.app.db.prepare(
      'SELECT action FROM platform_audit WHERE company_id = ?'
    ).all(companyId);
    const actions = audits.map((row) => row.action);
    assert.ok(actions.includes('company_admin.created'));
    assert.ok(actions.includes('company_admin.password_changed'));
    assert.ok(actions.includes('company_admin.deactivated'));
    assert.ok(actions.includes('company_admin.reactivated'));
  } finally {
    await ctx.close();
  }
});
