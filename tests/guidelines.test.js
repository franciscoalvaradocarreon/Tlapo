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

test('lineamientos: borradores, aprobación expresa, acuse versionado, exportación y aislamiento', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'lineamientos',
      name: 'Lineamientos Demo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const ana = await createEmployee(admin, { code: '101', name: 'Ana Lineamientos', role: 'Operaciones', phone: '5511111111' });
    const beto = await createEmployee(admin, { code: '102', name: 'Beto Pendiente', role: 'Oficinas', phone: '5511111112' });
    const anaClient = await loginEmployee(ctx, 'lineamientos', '101');
    const betoClient = await loginEmployee(ctx, 'lineamientos', '102');

    let response = await anaClient.get('/api/me/guidelines');
    assert.equal(response.status, 200);
    assert.equal(response.data.current, null);
    assert.equal(response.data.needsAcceptance, false);
    assert.deepEqual(response.data.history, []);

    response = await anaClient.get('/api/admin/guidelines');
    assert.equal(response.status, 401);

    response = await admin.post('/api/admin/guidelines', {
      versionLabel: '1.0',
      title: 'Lineamientos internos de registro electrónico de jornada',
      body: 'Versión inicial de los lineamientos para el personal de la empresa.'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const first = response.data.version;
    assert.equal(first.status, 'draft');
    assert.equal(first.versionLabel, '1.0');
    assert.equal(first.approvedBy, null);

    response = await admin.post('/api/admin/guidelines', {
      versionLabel: '1.0',
      title: 'Duplicada',
      body: 'Texto duplicado que no debe permitirse en el catálogo.'
    });
    assert.equal(response.status, 409);

    response = await admin.patch('/api/admin/guidelines/' + first.id, {
      body: 'Versión inicial de los lineamientos para el personal de la empresa, con el alcance completo y aprobada por el área laboral.'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.version.status, 'draft');
    assert.equal(response.data.version.body.includes('alcance completo'), true);
    const firstHash = response.data.version.contentHash;

    response = await anaClient.get('/api/me/guidelines');
    assert.equal(response.data.current, null);

    response = await admin.post('/api/admin/guidelines/' + first.id + '/publish', {
      approvedBy: 'María López, Jefa de RH',
      approvalReference: 'Acta 12/2026'
    });
    assert.equal(response.status, 400);
    response = await admin.post('/api/admin/guidelines/' + first.id + '/publish', {
      legalApprovalConfirmed: true,
      approvedBy: '',
      approvalReference: 'Acta 12/2026'
    });
    assert.equal(response.status, 400);

    response = await admin.post('/api/admin/guidelines/' + first.id + '/publish', {
      legalApprovalConfirmed: true,
      approvedBy: 'María López, Jefa de RH',
      approvalReference: 'Acta 12/2026'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.version.status, 'published');
    assert.equal(response.data.version.approvedBy, 'María López, Jefa de RH');
    assert.equal(response.data.version.approvalReference, 'Acta 12/2026');
    assert.equal(response.data.version.contentHash, firstHash);

    response = await anaClient.get('/api/me/guidelines');
    assert.equal(response.status, 200);
    assert.equal(response.data.current.id, first.id);
    assert.equal(response.data.current.versionLabel, '1.0');
    assert.equal(response.data.needsAcceptance, true);
    assert.equal(response.data.accepted, null);

    response = await anaClient.request('POST', '/api/me/guidelines/accept', {
      versionId: first.id,
      hash: 'a'.repeat(64)
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'stale');

    response = await anaClient.request('POST', '/api/me/guidelines/accept', {
      versionId: first.id,
      hash: firstHash
    }, { headers: { 'User-Agent': 'TlapoTest/1.0' } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.already, false);
    const firstAcceptance = response.data.acceptance;
    assert.equal(firstAcceptance.versionId, first.id);
    assert.equal(firstAcceptance.versionLabel, '1.0');
    assert.equal(firstAcceptance.contentHash, firstHash);
    assert.equal(firstAcceptance.userAgent, 'TlapoTest/1.0');
    assert.ok(firstAcceptance.acceptedAt);
    assert.ok(firstAcceptance.ip);

    response = await anaClient.post('/api/me/guidelines/accept', { versionId: first.id, hash: firstHash });
    assert.equal(response.status, 200);
    assert.equal(response.data.already, true);
    assert.equal(response.data.acceptance.id, firstAcceptance.id);

    response = await admin.get('/api/admin/guidelines');
    assert.equal(response.status, 200);
    assert.equal(response.data.current.id, first.id);
    assert.equal(response.data.summary.accepted, 1);
    assert.equal(response.data.summary.pending, 1);
    assert.equal(response.data.employees.find((item) => item.id === ana.id).status, 'accepted');
    assert.equal(response.data.employees.find((item) => item.id === beto.id).status, 'pending');

    response = await admin.post('/api/admin/guidelines', {
      versionLabel: '2.0',
      title: 'Lineamientos internos de registro electrónico de jornada',
      body: 'Segunda versión con cambios en los medios autorizados y en la conservación de la evidencia.'
    });
    assert.equal(response.status, 201);
    const second = response.data.version;
    response = await admin.post('/api/admin/guidelines/' + second.id + '/publish', {
      legalApprovalConfirmed: true,
      approvedBy: 'Comité laboral',
      approvalReference: 'Acta 01/2027'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.version.status, 'published');

    response = await admin.get('/api/admin/guidelines');
    assert.equal(response.data.current.id, second.id);
    assert.equal(response.data.versions.find((v) => v.id === first.id).status, 'retired');
    assert.equal(response.data.versions.find((v) => v.id === second.id).status, 'published');
    assert.equal(response.data.summary.accepted, 0);
    assert.equal(response.data.summary.pending, 1);
    assert.equal(response.data.summary.outdated, 1);
    assert.equal(response.data.employees.find((item) => item.id === ana.id).status, 'outdated');

    response = await anaClient.get('/api/me/guidelines');
    assert.equal(response.status, 200);
    assert.equal(response.data.current.id, second.id);
    assert.equal(response.data.needsAcceptance, true);
    assert.equal(response.data.accepted, null);
    assert.equal(response.data.history.length, 1);
    assert.equal(response.data.history[0].versionId, first.id);

    response = await anaClient.post('/api/me/guidelines/accept', {
      versionId: second.id,
      hash: response.data.current.contentHash
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.already, false);
    assert.equal(response.data.acceptance.versionLabel, '2.0');

    response = await admin.get('/api/admin/guidelines');
    assert.equal(response.data.summary.accepted, 1);
    assert.equal(response.data.summary.outdated, 0);
    assert.equal(response.data.employees.find((item) => item.id === beto.id).status, 'pending');

    response = await admin.request('PATCH', '/api/admin/guidelines/' + first.id, { title: 'No permitido' });
    assert.equal(response.status, 409);
    response = await admin.request('DELETE', '/api/admin/guidelines/' + first.id);
    assert.equal(response.status, 409);

    response = await admin.post('/api/admin/guidelines', {
      versionLabel: 'Borrador temporal',
      title: 'Borrador',
      body: 'Texto temporal para comprobar que un borrador sí se puede eliminar.'
    });
    assert.equal(response.status, 201);
    const draft = response.data.version;
    response = await admin.request('DELETE', '/api/admin/guidelines/' + draft.id);
    assert.equal(response.status, 200);

    response = await admin.get('/api/admin/guidelines/acceptances.csv');
    assert.equal(response.status, 200);
    assert.match(response.text, /Versión aceptada;Título;Fecha de aceptación;Método;IP;Agente;Hash del texto/);
    assert.ok(response.text.includes('Ana Lineamientos'));
    assert.ok(response.text.includes('1.0'));
    assert.ok(response.text.includes('2.0'));
    assert.ok(response.text.includes('TlapoTest/1.0'));
    assert.ok(response.text.includes('Sí'));
    assert.ok(response.text.includes('No'));

    const audit = await ctx.app.db.prepare(
      "SELECT action, COUNT(*)::int AS n FROM audit_log WHERE company_id = ? AND action IN ('guideline.version.published','guideline.accepted','export.csv') GROUP BY action"
    ).all(company.company.id);
    const auditByAction = new Map(audit.map((row) => [row.action, row.n]));
    assert.equal(auditByAction.get('guideline.version.published'), 2);
    assert.equal(auditByAction.get('guideline.accepted'), 2);
    assert.equal(auditByAction.get('export.csv'), 1);

    const other = await createCompany(platform, {
      slug: 'lineamientos-otra',
      name: 'Otra Empresa',
      adminPassword: 'EmpresaDemo2026!'
    });
    const otherAdmin = await loginCompanyAdmin(ctx, other);
    response = await otherAdmin.get('/api/admin/guidelines');
    assert.equal(response.status, 200);
    assert.equal(response.data.versions.length, 0);
    assert.equal(response.data.current, null);
    response = await otherAdmin.request('PATCH', '/api/admin/guidelines/' + first.id, { title: 'Intento cruzado' });
    assert.equal(response.status, 404);
    response = await otherAdmin.get('/api/admin/guidelines/acceptances.csv');
    assert.equal(response.status, 200);
    assert.equal(response.text.trim().split(/\r?\n/).length, 1);
  } finally {
    await ctx.close();
  }
});
