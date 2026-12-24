'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  createEmployee,
  configureTelegram
} = require('./helpers');

async function linkTelegram(ctx, companyId, employeeId, chatId) {
  await ctx.app.db.prepare(
    'INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)'
  ).run(companyId, chatId, employeeId, ctx.clock.now);
}

test('comunicados: Telegram envía solo a empleados activos con chat vinculado', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'comunicados',
      name: 'Comunicados',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const ana = await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const beto = await createEmployee(admin, { code: '102', name: 'Beto Díaz', phone: '5522222222' });
    await createEmployee(admin, { code: '103', name: 'Carla Sin Chat', phone: '5533333333' });
    const daniel = await createEmployee(admin, { code: '104', name: 'Daniel Inactivo', phone: '5544444444' });

    await linkTelegram(ctx, company.company.id, ana.id, '7001');
    await linkTelegram(ctx, company.company.id, beto.id, '7002');
    await linkTelegram(ctx, company.company.id, daniel.id, '7004');
    await ctx.app.db.prepare('UPDATE employees SET active = 0 WHERE company_id = ? AND id = ?')
      .run(company.company.id, daniel.id);

    let response = await admin.get('/api/admin/telegram/audience');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.channel.configured, false);
    assert.equal(response.data.channel.enabled, true);
    assert.equal(response.data.activeEmployees, 3);
    assert.equal(response.data.recipients, 2);

    response = await admin.post('/api/admin/telegram/broadcast', { message: 'Aviso de prueba' });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'telegram_not_configured');
    assert.equal(ctx.telegramSent.length, 0);

    await configureTelegram(platform, company.company.id, { dryRun: false });

    response = await admin.get('/api/admin/telegram/audience');
    assert.equal(response.status, 200);
    assert.equal(response.data.channel.configured, true);
    assert.equal(response.data.channel.mode, 'webhook');
    assert.equal(response.data.channel.source, 'company');
    assert.equal(response.data.recipients, 2);

    response = await admin.post('/api/admin/telegram/broadcast', { message: '   ' });
    assert.equal(response.status, 400);
    response = await admin.post('/api/admin/telegram/broadcast', { message: 'x'.repeat(3001) });
    assert.equal(response.status, 400);
    assert.equal(ctx.telegramSent.length, 0);

    const notice = '  Reunión mañana a las 9 📢  ';
    const expectedNotice = 'Reunión mañana a las 9 📢';
    response = await admin.post('/api/admin/telegram/broadcast', { message: notice });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.total, 2);
    assert.equal(response.data.sent, 2);
    assert.equal(response.data.failed, 0);
    assert.equal(ctx.telegramSent.length, 2);

    const byChat = new Map(ctx.telegramSent.map((item) => [String(item.chatId), item]));
    assert.deepEqual([...byChat.keys()].sort(), ['7001', '7002']);
    assert.equal(byChat.get('7001').text, expectedNotice);
    assert.equal(byChat.get('7002').text, expectedNotice);

    const audit = await ctx.app.db.prepare(
      "SELECT details FROM audit_log WHERE company_id = ? AND action = 'telegram.broadcast'"
    ).get(company.company.id);
    assert.ok(audit, 'el envío debe quedar en la bitácora');
    const details = typeof audit.details === 'string' ? JSON.parse(audit.details) : audit.details;
    assert.equal(details.total, 2);
    assert.equal(details.sent, 2);
    assert.equal(details.failed, 0);
    assert.equal(details.messageLength, expectedNotice.length);
    assert.equal(JSON.stringify(details).includes('Reunión'), false);
    assert.equal(JSON.stringify(details).includes('📢'), false);

    response = await admin.patch('/api/admin/channels', { channel: 'telegram', enabled: false });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await admin.post('/api/admin/telegram/broadcast', { message: 'No debe enviarse' });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'telegram_disabled');

    response = await configureTelegram(platform, company.company.id, { dryRun: true });
    assert.equal(response.status, 200);
    response = await admin.post('/api/admin/telegram/broadcast', { message: 'No debe enviarse' });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'telegram_dry_run');
    assert.equal(ctx.telegramSent.length, 2);
  } finally {
    await ctx.close();
  }
});

test('comunicados: Telegram informa fallos parciales sin ocultar los envíos exitosos', async () => {
  const sent = [];
  const ctx = await startApp({
    telegram: {
      send: async (reply) => {
        if (reply.chatId === '8002') throw new Error('Forbidden: bot was blocked by the user');
        sent.push(reply);
        return { ok: true };
      }
    }
  });
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'comunicados-fallos',
      name: 'Comunicados Fallos',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const ana = await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const beto = await createEmployee(admin, { code: '102', name: 'Beto Díaz', phone: '5522222222' });
    await linkTelegram(ctx, company.company.id, ana.id, '8001');
    await linkTelegram(ctx, company.company.id, beto.id, '8002');
    await configureTelegram(platform, company.company.id, { dryRun: false });

    const response = await admin.post('/api/admin/telegram/broadcast', { message: 'Aviso importante' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.total, 2);
    assert.equal(response.data.sent, 1);
    assert.equal(response.data.failed, 1);
    assert.equal(response.data.failures.length, 1);
    assert.equal(response.data.failures[0].code, '102');
    assert.equal(response.data.failures[0].name, 'Beto Díaz');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].chatId, '8001');

    const audit = await ctx.app.db.prepare(
      "SELECT details FROM audit_log WHERE company_id = ? AND action = 'telegram.broadcast'"
    ).get(company.company.id);
    const details = typeof audit.details === 'string' ? JSON.parse(audit.details) : audit.details;
    assert.equal(details.total, 2);
    assert.equal(details.sent, 1);
    assert.equal(details.failed, 1);
  } finally {
    await ctx.close();
  }
});
