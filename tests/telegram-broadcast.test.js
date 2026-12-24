'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const telegram = require('../src/telegram');

const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  createEmployee,
  configureTelegram
} = require('./helpers');

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZkysAAAAASUVORK5CYII=';
const TINY_PNG_DATA_URL = 'data:image/png;base64,' + TINY_PNG_BASE64;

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

    response = await admin.post('/api/admin/telegram/broadcast', {
      message: 'Imagen inválida',
      imageDataUrl: 'data:text/plain;base64,aGVsbG8='
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_image');
    response = await admin.post('/api/admin/telegram/broadcast', {
      message: 'x'.repeat(1025),
      imageDataUrl: TINY_PNG_DATA_URL
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');
    assert.equal(ctx.telegramSent.length, 2);

    const withImageText = 'Aviso con imagen 📅';
    response = await admin.post('/api/admin/telegram/broadcast', {
      message: withImageText,
      imageDataUrl: TINY_PNG_DATA_URL
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.total, 2);
    assert.equal(response.data.sent, 2);
    assert.equal(ctx.telegramSent.length, 4);
    const photoMessages = ctx.telegramSent.slice(2);
    assert.deepEqual(photoMessages.map((item) => String(item.chatId)).sort(), ['7001', '7002']);
    for (const item of photoMessages) {
      assert.equal(item.text, withImageText);
      assert.ok(item.photo, 'el envío debe incluir la foto');
      assert.equal(item.photo.mime, 'image/png');
      assert.equal(item.photo.name, 'comunicado.png');
      assert.equal(Buffer.compare(item.photo.buffer, Buffer.from(TINY_PNG_BASE64, 'base64')), 0);
    }
    const audits = await ctx.app.db.prepare(
      "SELECT details FROM audit_log WHERE company_id = ? AND action = 'telegram.broadcast'"
    ).all(company.company.id);
    const auditDetails = audits.map((row) => typeof row.details === 'string' ? JSON.parse(row.details) : row.details);
    const imageAudit = auditDetails.find((item) => item.withImage === true);
    assert.ok(imageAudit, 'el envío con imagen debe quedar marcado en la bitácora');
    assert.equal(imageAudit.total, 2);
    assert.equal(imageAudit.sent, 2);
    assert.equal(imageAudit.imageBytes, Buffer.from(TINY_PNG_BASE64, 'base64').length);
    assert.equal(imageAudit.messageLength, withImageText.length);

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
    assert.equal(ctx.telegramSent.length, 4);
  } finally {
    await ctx.close();
  }
});

test('comunicados: Telegram envía la imagen por sendPhoto como multipart', async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  try {
    globalThis.fetch = async (url, init) => {
      captured = { url: String(url), init: init };
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 42 } }) };
    };
    const buffer = Buffer.from(TINY_PNG_BASE64, 'base64');
    const result = await telegram.sendTelegramReply(
      { token: '123456:test-token' },
      {
        chatId: '7001',
        text: 'Aviso con imagen 📅',
        photo: { buffer: buffer, mime: 'image/png', name: 'comunicado.png' }
      }
    );
    assert.equal(result.message_id, 42);
    assert.match(captured.url, /\/bot123456:test-token\/sendPhoto$/);
    assert.equal(captured.init.method, 'POST');
    assert.ok(captured.init.body instanceof FormData);
    assert.equal(captured.init.body.get('chat_id'), '7001');
    assert.equal(captured.init.body.get('caption'), 'Aviso con imagen 📅');
    const sentPhoto = captured.init.body.get('photo');
    assert.ok(sentPhoto);
    assert.equal(sentPhoto.type, 'image/png');
    assert.equal(sentPhoto.name, 'comunicado.png');
    assert.deepEqual(Buffer.from(await sentPhoto.arrayBuffer()), buffer);
  } finally {
    globalThis.fetch = originalFetch;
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
