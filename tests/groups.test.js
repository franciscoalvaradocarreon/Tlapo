'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee,
  configureTelegram
} = require('./helpers');

async function linkTelegram(ctx, companyId, employeeId, chatId) {
  await ctx.app.db.prepare(
    'INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)'
  ).run(companyId, chatId, employeeId, ctx.clock.now);
}

test('grupos de empleados: CRUD, miembros, audiencia y envío filtrado por grupo', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'grupos',
      name: 'Grupos Demo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const ana = await createEmployee(admin, { code: '101', name: 'Ana Operaciones', role: 'Operaciones', phone: '5511111111' });
    const beto = await createEmployee(admin, { code: '102', name: 'Beto Operaciones', role: 'Operaciones', phone: '5511111112' });
    const carla = await createEmployee(admin, { code: '103', name: 'Carla Oficinas', role: 'Oficinas', phone: '5511111113' });
    const daniel = await createEmployee(admin, { code: '104', name: 'Daniel Inactivo', role: 'Operaciones', phone: '5511111114' });

    await linkTelegram(ctx, company.company.id, ana.id, '7001');
    await linkTelegram(ctx, company.company.id, beto.id, '7002');
    await linkTelegram(ctx, company.company.id, carla.id, '7003');
    await linkTelegram(ctx, company.company.id, daniel.id, '7004');
    await ctx.app.db.prepare('UPDATE employees SET active = 0 WHERE company_id = ? AND id = ?')
      .run(company.company.id, daniel.id);

    const staff = await loginEmployee(ctx, 'grupos', '101');
    let response = await staff.get('/api/admin/employee-groups');
    assert.equal(response.status, 401);

    response = await admin.post('/api/admin/employee-groups', {
      name: 'Operaciones',
      employeeIds: [ana.id, beto.id, daniel.id]
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const group = response.data.group;
    assert.equal(group.name, 'Operaciones');
    assert.deepEqual(group.memberIds, [ana.id, beto.id, daniel.id]);
    assert.equal(group.memberCount, 3);
    assert.equal(group.activeMemberCount, 2);
    assert.equal(group.telegramRecipients, 2);

    response = await admin.post('/api/admin/employee-groups', { name: 'Operaciones', employeeIds: [] });
    assert.equal(response.status, 409);
    response = await admin.post('/api/admin/employee-groups', { name: 'Todos', employeeIds: [] });
    assert.equal(response.status, 400);
    response = await admin.post('/api/admin/employee-groups', { name: 'Mal miembro', employeeIds: [999999] });
    assert.equal(response.status, 400);

    response = await admin.get('/api/admin/employee-groups');
    assert.equal(response.status, 200);
    assert.equal(response.data.groups.length, 1);
    assert.equal(response.data.groups[0].telegramRecipients, 2);

    response = await admin.get('/api/admin/telegram/audience');
    assert.equal(response.status, 200);
    assert.equal(response.data.activeEmployees, 3);
    assert.equal(response.data.recipients, 3);
    assert.equal(response.data.group, null);
    response = await admin.get('/api/admin/telegram/audience?groupId=' + group.id);
    assert.equal(response.status, 200);
    assert.equal(response.data.group.id, group.id);
    assert.equal(response.data.group.name, 'Operaciones');
    assert.equal(response.data.activeEmployees, 2);
    assert.equal(response.data.recipients, 2);

    await configureTelegram(platform, company.company.id, { dryRun: false });
    ctx.telegramSent.length = 0;
    response = await admin.post('/api/admin/telegram/broadcast', {
      message: 'Aviso para operaciones',
      groupId: group.id
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.total, 2);
    assert.equal(response.data.sent, 2);
    assert.equal(response.data.group.name, 'Operaciones');
    assert.deepEqual(ctx.telegramSent.map((item) => String(item.chatId)).sort(), ['7001', '7002']);
    const groupAudit = await ctx.app.db.prepare(
      "SELECT details FROM audit_log WHERE company_id = ? AND action = 'telegram.broadcast' ORDER BY id DESC LIMIT 1"
    ).get(company.company.id);
    const groupAuditDetails = typeof groupAudit.details === 'string' ? JSON.parse(groupAudit.details) : groupAudit.details;
    assert.equal(groupAuditDetails.groupId, group.id);
    assert.equal(groupAuditDetails.groupName, 'Operaciones');
    assert.equal(groupAuditDetails.total, 2);

    response = await admin.patch('/api/admin/employee-groups/' + group.id, {
      name: 'Operaciones Planta',
      employeeIds: [ana.id, carla.id]
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.group.name, 'Operaciones Planta');
    assert.deepEqual(response.data.group.memberIds, [ana.id, carla.id]);
    assert.equal(response.data.group.activeMemberCount, 2);
    assert.equal(response.data.group.telegramRecipients, 2);

    response = await admin.get('/api/admin/telegram/audience?groupId=' + group.id);
    assert.equal(response.status, 200);
    assert.equal(response.data.group.name, 'Operaciones Planta');
    assert.equal(response.data.recipients, 2);

    ctx.telegramSent.length = 0;
    response = await admin.post('/api/admin/telegram/broadcast', {
      message: 'Aviso para operaciones planta',
      groupId: group.id
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.deepEqual(ctx.telegramSent.map((item) => String(item.chatId)).sort(), ['7001', '7003']);

    ctx.telegramSent.length = 0;
    response = await admin.post('/api/admin/telegram/broadcast', { message: 'Aviso general' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.total, 3);
    assert.equal(response.data.group, null);

    const other = await createCompany(platform, {
      slug: 'grupos-otra',
      name: 'Otra Empresa',
      adminPassword: 'EmpresaDemo2026!'
    });
    const otherAdmin = await loginCompanyAdmin(ctx, other);
    response = await otherAdmin.get('/api/admin/employee-groups');
    assert.equal(response.status, 200);
    assert.equal(response.data.groups.length, 0);
    response = await otherAdmin.patch('/api/admin/employee-groups/' + group.id, { name: 'Intento cruzado' });
    assert.equal(response.status, 404);
    response = await otherAdmin.post('/api/admin/employee-groups', {
      name: 'Grupo inválido',
      employeeIds: [ana.id]
    });
    assert.equal(response.status, 400);
    response = await otherAdmin.get('/api/admin/telegram/audience?groupId=' + group.id);
    assert.equal(response.status, 404);
    response = await otherAdmin.post('/api/admin/telegram/broadcast', {
      message: 'No debe cruzar',
      groupId: group.id
    });
    assert.equal(response.status, 404);

    response = await admin.request('DELETE', '/api/admin/employee-groups/' + group.id);
    assert.equal(response.status, 200);
    response = await admin.get('/api/admin/employee-groups');
    assert.equal(response.data.groups.length, 0);
    response = await admin.get('/api/admin/telegram/audience?groupId=' + group.id);
    assert.equal(response.status, 404);
  } finally {
    await ctx.close();
  }
});
