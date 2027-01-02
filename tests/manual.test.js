'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee
} = require('./helpers');

test('manuales: contenido por rol y acceso restringido para plataforma, administración y empleado', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    let response = await platform.get('/api/platform/manual');
    assert.equal(response.status, 200);
    assert.match(response.data.html, /Manual de usuario para superadministración/);

    const company = await createCompany(platform, {
      slug: 'manuales',
      name: 'Manuales Demo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin, { code: '101', name: 'Ana Manual', role: 'Operaciones', phone: '5511111111' });
    const staff = await loginEmployee(ctx, 'manuales', '101');

    response = await admin.get('/api/admin/manual');
    assert.equal(response.status, 200);
    assert.match(response.data.html, /Manual de usuario para administración de empresa/);
    assert.match(response.data.html, /Asistencia → Semana/);
    assert.match(response.data.html, /Asistencia → Jornada/);
    assert.match(response.data.html, /Asistencia → Turnos/);
    assert.match(response.data.html, /Cumplimiento → Expedientes/);

    response = await staff.get('/api/me/manual');
    assert.equal(response.status, 200);
    assert.match(response.data.html, /Manual de usuario para empleados/);
    assert.match(response.data.html, /Mi checado/);
    assert.match(response.data.html, /Expediente formal/);
    assert.match(response.data.html, /Lineamientos/);

    response = await staff.get('/api/admin/manual');
    assert.equal(response.status, 401);
    response = await admin.get('/api/me/manual');
    assert.equal(response.status, 401);
  } finally {
    await ctx.close();
  }
});
