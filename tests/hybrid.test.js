'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  BASE_DOMAIN,
  tenantHost,
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee,
  sendWhatsappWebhook,
  telegramUpdate,
  sendTelegramWebhook
} = require('./helpers');

const SHARED_WHATSAPP = {
  verifyToken: 'shared-wa-verify-token',
  appSecret: 'shared-wa-app-secret',
  accessToken: 'shared-wa-access-token',
  phoneNumberId: 'shared-wa-phone-id',
  publicPhone: '+525500000001',
  dryRun: false
};

const SHARED_TELEGRAM = {
  token: 'shared-telegram-token',
  webhookSecret: 'shared-telegram-secret',
  botUsername: 'TlapoBot',
  dryRun: false
};

async function configureSharedWhatsapp(platform, overrides) {
  const response = await platform.patch('/api/platform/channels/whatsapp', {
    config: Object.assign({}, SHARED_WHATSAPP, overrides || {})
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response;
}

async function configureSharedTelegram(platform, overrides) {
  const response = await platform.patch('/api/platform/channels/telegram', {
    mode: 'webhook',
    config: Object.assign({}, SHARED_TELEGRAM, overrides || {})
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response;
}

async function useSharedSource(platform, companyId, channel) {
  const response = await platform.patch(
    '/api/platform/companies/' + companyId + '/channels/' + channel,
    { source: 'platform' }
  );
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response;
}

async function punchCount(ctx, companyId, employeeId) {
  const row = await ctx.app.db.prepare(
    'SELECT COUNT(*) AS n FROM punches WHERE company_id = ? AND employee_id = ?'
  ).get(companyId, employeeId);
  return Number(row.n);
}

test('canales híbridos: configuración compartida y origen por empresa', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo',
      name: 'Demo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);

    let response = await admin.get('/api/admin/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.source, 'company');
    assert.equal(response.data.channels.whatsapp.configured, false);

    response = await configureSharedWhatsapp(platform);
    assert.equal(response.data.channels.whatsapp.source, 'platform');
    assert.equal(response.data.channels.whatsapp.configured, true);
    assert.equal(response.data.channels.whatsapp.publicPhone, SHARED_WHATSAPP.publicPhone);
    for (const secret of [SHARED_WHATSAPP.verifyToken, SHARED_WHATSAPP.appSecret, SHARED_WHATSAPP.accessToken]) {
      assert.equal(response.text.includes(secret), false, 'la respuesta no debe exponer ' + secret);
    }

    const row = await ctx.app.db.prepare(
      "SELECT * FROM platform_channels WHERE channel = 'whatsapp'"
    ).get();
    assert.match(row.config_encrypted, /^v1:/);
    assert.equal(row.config_encrypted.includes(SHARED_WHATSAPP.appSecret), false);
    assert.equal(row.config_encrypted.includes(SHARED_WHATSAPP.accessToken), false);

    response = await platform.get('/api/platform/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.configured, true);
    assert.equal(response.data.channels.whatsapp.publicPhone, SHARED_WHATSAPP.publicPhone);

    response = await useSharedSource(platform, company.company.id, 'whatsapp');
    assert.equal(response.data.channels.whatsapp.source, 'platform');
    assert.equal(response.data.channels.whatsapp.configured, true);
    assert.equal(response.data.channels.whatsapp.publicPhone, SHARED_WHATSAPP.publicPhone);

    response = await admin.get('/api/admin/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.source, 'platform');
    assert.equal(response.data.channels.whatsapp.configured, true);
    assert.equal(response.data.channels.whatsapp.mode, 'webhook');
    assert.equal(response.text.includes(SHARED_WHATSAPP.accessToken), false);

    response = await platform.patch(
      '/api/platform/companies/' + company.company.id + '/channels/whatsapp',
      { source: 'otro' }
    );
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    const tenant = ctx.client(tenantHost(company.company.slug));
    response = await tenant.get(
      '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=' + SHARED_WHATSAPP.verifyToken + '&hub.challenge=1'
    );
    assert.equal(response.status, 503);
    assert.equal(response.data.code, 'not_configured');

    // Quitar una credencial afecta a las empresas que usan el canal compartido.
    response = await platform.patch('/api/platform/channels/whatsapp', {
      config: { verifyToken: '' }
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.configured, false);
    assert.ok(response.data.channels.whatsapp.missing.includes('WHATSAPP_VERIFY_TOKEN'));

    response = await admin.get('/api/admin/channels');
    assert.equal(response.data.channels.whatsapp.configured, false);
    assert.equal(response.data.channels.whatsapp.source, 'platform');

    response = await platform.patch(
      '/api/platform/companies/' + company.company.id + '/channels/whatsapp',
      { source: 'company' }
    );
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.source, 'company');
    assert.equal(response.data.channels.whatsapp.configured, false);
  } finally {
    await ctx.close();
  }
});

test('canales híbridos: WhatsApp compartido vincula por código y enruta por empresa', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const alfa = await createCompany(platform, {
      slug: 'alfa',
      name: 'Alfa',
      adminPassword: 'EmpresaDemo2026!'
    });
    const beta = await createCompany(platform, {
      slug: 'beta',
      name: 'Beta',
      adminPassword: 'EmpresaDemo2026!'
    });
    const adminAlfa = await loginCompanyAdmin(ctx, alfa);
    const adminBeta = await loginCompanyAdmin(ctx, beta);
    const employeeAlfa = await createEmployee(adminAlfa, { code: '101', name: 'Ana Alfa' });
    const employeeBeta = await createEmployee(adminBeta, { code: '202', name: 'Ana Beta' });
    const clientAlfa = await loginEmployee(ctx, 'alfa', '101', '1234');
    const clientBeta = await loginEmployee(ctx, 'beta', '202', '1234');

    await configureSharedWhatsapp(platform);
    await useSharedSource(platform, alfa.company.id, 'whatsapp');
    await useSharedSource(platform, beta.company.id, 'whatsapp');

    let response = await clientAlfa.get('/api/me/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.whatsapp.source, 'platform');
    assert.equal(response.data.channels.whatsapp.enabled, true);
    assert.equal(response.data.channels.whatsapp.linked, false);
    assert.equal(response.data.channels.whatsapp.handle, SHARED_WHATSAPP.publicPhone);

    response = await clientAlfa.post('/api/me/channels/whatsapp/link');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const tokenAlfa = response.data.token;
    assert.equal(typeof tokenAlfa, 'string');
    assert.match(response.data.deepLink, /^https:\/\/wa\.me\/525500000001\?text=VINCULAR%20/);

    const phone = '5215512345678';
    response = await sendWhatsappWebhook(platform, {
      from: phone,
      id: 'wamid.hybrid.link.alfa',
      type: 'text',
      text: { body: 'VINCULAR ' + tokenAlfa }
    }, { secret: SHARED_WHATSAPP.appSecret });
    assert.equal(response.status, 200);
    assert.match(ctx.whatsappSent[ctx.whatsappSent.length - 1].text, /Alfa/);

    response = await sendWhatsappWebhook(platform, {
      from: phone,
      id: 'wamid.hybrid.punch.alfa',
      type: 'text',
      text: { body: 'ENTRADA' }
    }, { secret: SHARED_WHATSAPP.appSecret });
    assert.equal(response.status, 200);
    assert.equal(await punchCount(ctx, alfa.company.id, employeeAlfa.id), 1);
    assert.equal(await punchCount(ctx, beta.company.id, employeeBeta.id), 0);

    response = await clientAlfa.get('/api/me/channels');
    assert.equal(response.data.channels.whatsapp.linked, true);
    assert.equal(response.data.channels.whatsapp.active, true);

    // El mismo teléfono puede vincular otra empresa; la última queda activa.
    response = await clientBeta.post('/api/me/channels/whatsapp/link');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const tokenBeta = response.data.token;

    response = await sendWhatsappWebhook(platform, {
      from: phone,
      id: 'wamid.hybrid.link.beta',
      type: 'text',
      text: { body: 'VINCULAR ' + tokenBeta }
    }, { secret: SHARED_WHATSAPP.appSecret });
    assert.equal(response.status, 200);
    assert.match(ctx.whatsappSent[ctx.whatsappSent.length - 1].text, /Beta/);

    response = await sendWhatsappWebhook(platform, {
      from: phone,
      id: 'wamid.hybrid.punch.beta',
      type: 'text',
      text: { body: 'ENTRADA' }
    }, { secret: SHARED_WHATSAPP.appSecret });
    assert.equal(response.status, 200);
    assert.equal(await punchCount(ctx, alfa.company.id, employeeAlfa.id), 1);
    assert.equal(await punchCount(ctx, beta.company.id, employeeBeta.id), 1);

    response = await clientAlfa.get('/api/me/channels');
    assert.equal(response.data.channels.whatsapp.linked, true);
    assert.equal(response.data.channels.whatsapp.active, false);
    response = await clientBeta.get('/api/me/channels');
    assert.equal(response.data.channels.whatsapp.linked, true);
    assert.equal(response.data.channels.whatsapp.active, true);

    const links = await ctx.app.db.prepare(
      "SELECT * FROM channel_links WHERE channel = 'whatsapp' ORDER BY company_id"
    ).all();
    assert.equal(links.length, 2);
    assert.equal(links.filter((item) => item.active === 1).length, 1);
    assert.equal(links.find((item) => item.active === 1).company_id, beta.company.id);
    assert.equal((await ctx.app.db.prepare('SELECT COUNT(*) AS n FROM channel_link_tokens').get()).n, 2);
    const tokenRow = await ctx.app.db.prepare(
      'SELECT token_hash FROM channel_link_tokens ORDER BY created_at LIMIT 1'
    ).get();
    assert.equal(tokenRow.token_hash.length, 64);
    assert.notEqual(tokenRow.token_hash, tokenAlfa);

    const anonTenant = ctx.client('alfa.' + BASE_DOMAIN);
    response = await anonTenant.get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1');
    assert.equal(response.status, 503);

    response = await sendWhatsappWebhook(platform, {
      from: '529999999999',
      id: 'wamid.hybrid.unlinked',
      type: 'text',
      text: { body: 'ENTRADA' }
    }, { secret: SHARED_WHATSAPP.appSecret });
    assert.equal(response.status, 200);
    assert.equal((await ctx.app.db.prepare('SELECT COUNT(*) AS n FROM punches').get()).n, 2);
  } finally {
    await ctx.close();
  }
});

test('canales híbridos: Telegram compartido vincula por enlace y enruta por empresa', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'demo',
      name: 'Demo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin, { code: '101', name: 'Ana Demo' });
    const employeeClient = await loginEmployee(ctx, 'demo', '101', '1234');

    let response = await configureSharedTelegram(platform);
    assert.equal(response.data.channels.telegram.configured, true);
    assert.equal(response.data.channels.telegram.mode, 'webhook');
    assert.equal(response.data.channels.telegram.botUsername, SHARED_TELEGRAM.botUsername);
    for (const secret of [SHARED_TELEGRAM.token, SHARED_TELEGRAM.webhookSecret]) {
      assert.equal(response.text.includes(secret), false, 'la respuesta no debe exponer ' + secret);
    }

    response = await useSharedSource(platform, company.company.id, 'telegram');
    assert.equal(response.data.channels.telegram.source, 'platform');
    assert.equal(response.data.channels.telegram.configured, true);

    response = await employeeClient.get('/api/me/channels');
    assert.equal(response.status, 200);
    assert.equal(response.data.channels.telegram.source, 'platform');
    assert.equal(response.data.channels.telegram.linked, false);
    assert.equal(response.data.channels.telegram.handle, SHARED_TELEGRAM.botUsername);

    response = await employeeClient.post('/api/me/channels/telegram/link');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const token = response.data.token;
    assert.match(response.data.deepLink, /^https:\/\/t\.me\/TlapoBot\?start=/);

    const secret = SHARED_TELEGRAM.webhookSecret;
    response = await sendTelegramWebhook(
      platform,
      telegramUpdate(701, 9001, { text: '/start ' + token }),
      secret
    );
    assert.equal(response.status, 200);
    assert.match(ctx.telegramSent[ctx.telegramSent.length - 1].text, /Demo/);

    response = await sendTelegramWebhook(
      platform,
      telegramUpdate(702, 9001, { text: 'ENTRADA' }),
      secret
    );
    assert.equal(response.status, 200);
    assert.equal(await punchCount(ctx, company.company.id, employee.id), 1);

    response = await employeeClient.get('/api/me/channels');
    assert.equal(response.data.channels.telegram.linked, true);
    assert.equal(response.data.channels.telegram.active, true);

    const tenant = ctx.client(tenantHost('demo'));
    response = await sendTelegramWebhook(
      tenant,
      telegramUpdate(703, 9001, { text: 'ENTRADA' }),
      'secreto-de-la-empresa'
    );
    assert.equal(response.status, 503);

    response = await sendTelegramWebhook(
      platform,
      telegramUpdate(704, 9001, { text: 'ENTRADA' }),
      'secreto-incorrecto'
    );
    assert.equal(response.status, 403);
    assert.equal(response.data.code, 'forbidden');

    response = await sendTelegramWebhook(
      platform,
      telegramUpdate(705, 9002, { text: '/start' }),
      secret
    );
    assert.equal(response.status, 200);
    assert.equal((await ctx.app.db.prepare('SELECT COUNT(*) AS n FROM punches').get()).n, 1);

    const link = await ctx.app.db.prepare(
      "SELECT * FROM channel_links WHERE channel = 'telegram' AND external_id = '9001'"
    ).get();
    assert.ok(link);
    assert.equal(link.active, 1);
    assert.equal(link.company_id, company.company.id);
    assert.equal((await ctx.app.db.prepare('SELECT COUNT(*) AS n FROM channel_link_tokens').get()).n, 1);
  } finally {
    await ctx.close();
  }
});
