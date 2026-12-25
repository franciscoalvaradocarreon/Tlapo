'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startApp,
  loginPlatform,
  createCompany,
  companyPayload,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee
} = require('./helpers');

test('datos legales: empresa, centro y trabajador se capturan, editan y exportan', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const created = await createCompany(platform, {
      slug: 'legal-demo',
      name: 'Legal Demo',
      legalName: 'Legal Demo, S.A. de C.V.',
      rfc: 'LDM010101AB1',
      legalRepresentative: 'Laura Legal',
      legalAddress: 'Av. Legal 123, Ciudad de México'
    });
    assert.equal(created.company.legalName, 'Legal Demo, S.A. de C.V.');
    assert.equal(created.company.rfc, 'LDM010101AB1');
    assert.equal(created.company.legalRepresentative, 'Laura Legal');
    assert.equal(created.company.legalAddress, 'Av. Legal 123, Ciudad de México');

    let response = await platform.patch('/api/platform/companies/' + created.company.id, {
      rfc: 'LDM010101CD2',
      legalRepresentative: 'Mateo Responsable'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.company.rfc, 'LDM010101CD2');
    assert.equal(response.data.company.legalRepresentative, 'Mateo Responsable');

    const platformAudit = await ctx.app.db.prepare(
      "SELECT details FROM platform_audit WHERE company_id = ? AND action = 'company.updated' ORDER BY id DESC LIMIT 1"
    ).get(created.company.id);
    assert.ok(platformAudit);
    const platformDetails = typeof platformAudit.details === 'string' ? JSON.parse(platformAudit.details) : platformAudit.details;
    assert.equal(platformDetails.rfc, 'LDM010101CD2');
    assert.equal(platformDetails.legalRepresentative, 'Mateo Responsable');

    const admin = await loginCompanyAdmin(ctx, created);
    const employee = await createEmployee(admin, {
      code: '101',
      name: 'Ana Rivera',
      role: 'Producción',
      phone: '5512345678'
    });
    assert.equal(employee.role, 'Producción');
    response = await admin.patch('/api/admin/employees/' + employee.id, { role: 'Operaciones' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.employee.role, 'Operaciones');

    response = await admin.get('/api/admin/audit?limit=100');
    const employeeAudit = response.data.entries.find(
      (entry) => entry.action === 'employee.updated' && entry.entityId === String(employee.id)
    );
    assert.ok(employeeAudit);
    assert.equal(employeeAudit.details.role, 'Operaciones');
    assert.equal(employeeAudit.details.previousValues.role, 'Producción');

    response = await admin.post('/api/admin/sites', {
      name: 'Planta Norte',
      address: 'Calle Centro 45, Ciudad de México',
      lat: 19.4326,
      lon: -99.1332,
      radiusM: 150,
      active: true
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const site = response.data.site;
    assert.equal(site.name, 'Planta Norte');
    assert.equal(site.address, 'Calle Centro 45, Ciudad de México');

    response = await admin.patch('/api/admin/sites/' + site.id, {
      address: 'Calle Centro 450, Ciudad de México'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.site.address, 'Calle Centro 450, Ciudad de México');

    response = await admin.get('/api/admin/audit?limit=100');
    const siteAudit = response.data.entries.find(
      (entry) => entry.action === 'site.updated' && entry.entityId === String(site.id)
    );
    assert.ok(siteAudit);
    assert.equal(siteAudit.details.address, 'Calle Centro 450, Ciudad de México');
    assert.equal(siteAudit.details.previousValues.address, 'Calle Centro 45, Ciudad de México');

    const staff = await loginEmployee(ctx, 'legal-demo');
    response = await staff.post('/api/me/punch', {
      lat: 19.4327,
      lon: -99.1333,
      accuracy: 8
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.punch.locationKind, 'site');

    response = await admin.get('/api/admin/week');
    assert.equal(response.status, 200);
    const week = response.data.weekStart;
    assert.equal(response.data.company.legalName, 'Legal Demo, S.A. de C.V.');
    assert.equal(response.data.company.rfc, 'LDM010101CD2');
    assert.equal(response.data.company.legalRepresentative, 'Mateo Responsable');
    const report = response.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.employee.role, 'Operaciones');
    const punch = response.data.punches.find((item) => item.employeeId === employee.id);
    assert.equal(punch.siteName, 'Planta Norte');
    assert.equal(punch.siteAddress, 'Calle Centro 450, Ciudad de México');

    response = await staff.get('/api/me/report');
    assert.equal(response.status, 200);
    assert.equal(response.data.company.legalName, 'Legal Demo, S.A. de C.V.');
    assert.equal(response.data.company.rfc, 'LDM010101CD2');
    assert.equal(response.data.employee.role, 'Operaciones');

    response = await admin.get('/api/admin/export?type=summary&week=' + week);
    assert.equal(response.status, 200);
    assert.match(response.text, /Razón social;RFC;Domicilio de la empresa;Representante legal;Puesto o área;Centros de trabajo/);
    for (const expected of [
      'Legal Demo, S.A. de C.V.', 'LDM010101CD2', 'Mateo Responsable', 'Av. Legal 123, Ciudad de México',
      'Operaciones', 'Planta Norte', 'Calle Centro 450, Ciudad de México'
    ]) {
      assert.ok(response.text.includes(expected), 'la exportación resumen debe incluir ' + expected);
    }

    response = await admin.get('/api/admin/export?type=punches&week=' + week);
    assert.equal(response.status, 200);
    assert.match(response.text, /Razón social;RFC;Domicilio de la empresa;Representante legal;Puesto o área;Centro de trabajo;Domicilio del centro/);
    for (const expected of [
      'Legal Demo, S.A. de C.V.', 'LDM010101CD2', 'Mateo Responsable', 'Av. Legal 123, Ciudad de México',
      'Operaciones', 'Planta Norte', 'Calle Centro 450, Ciudad de México'
    ]) {
      assert.ok(response.text.includes(expected), 'la exportación de marcas debe incluir ' + expected);
    }
  } finally {
    await ctx.close();
  }
});

test('datos legales: campos obligatorios, formato de RFC y aislamiento por empresa', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);

    const withoutRfc = companyPayload({ slug: 'sin-rfc', name: 'Sin RFC' });
    delete withoutRfc.rfc;
    let response = await platform.post('/api/platform/companies', withoutRfc);
    assert.equal(response.status, 400);

    response = await platform.post('/api/platform/companies', companyPayload({
      slug: 'rfc-invalido',
      name: 'RFC inválido',
      rfc: 'NO-ES-RFC'
    }));
    assert.equal(response.status, 400);

    const alfa = await createCompany(platform, {
      slug: 'legal-alfa',
      name: 'Alfa',
      legalName: 'Alfa Legal, S.A. de C.V.',
      rfc: 'LGA010101AB1',
      legalRepresentative: 'Representante Alfa'
    });
    const beta = await createCompany(platform, {
      slug: 'legal-beta',
      name: 'Beta',
      legalName: 'Beta Legal, S.A. de C.V.',
      rfc: 'LGB010101AB2',
      legalRepresentative: 'Representante Beta'
    });
    const adminAlfa = await loginCompanyAdmin(ctx, alfa);
    const adminBeta = await loginCompanyAdmin(ctx, beta);
    const employeeAlfa = await createEmployee(adminAlfa, {
      code: '101',
      name: 'Solo Alfa',
      role: 'Ventas',
      phone: '5511111111'
    });
    await createEmployee(adminBeta, {
      code: '202',
      name: 'Solo Beta',
      role: 'Compras',
      phone: '5522222222'
    });

    let weekAlfa = await adminAlfa.get('/api/admin/week');
    assert.equal(weekAlfa.status, 200);
    assert.equal(weekAlfa.data.company.legalName, 'Alfa Legal, S.A. de C.V.');
    assert.equal(weekAlfa.data.company.rfc, 'LGA010101AB1');
    assert.equal(weekAlfa.text.includes('Beta Legal'), false);

    const weekBeta = await adminBeta.get('/api/admin/week');
    assert.equal(weekBeta.status, 200);
    assert.equal(weekBeta.data.company.legalName, 'Beta Legal, S.A. de C.V.');
    assert.equal(weekBeta.data.company.rfc, 'LGB010101AB2');
    assert.equal(weekBeta.text.includes('Alfa Legal'), false);

    const employeesAlfa = await adminAlfa.get('/api/admin/employees');
    assert.equal(employeesAlfa.text.includes('Solo Beta'), false);
    const employeesBeta = await adminBeta.get('/api/admin/employees');
    assert.equal(employeesBeta.text.includes('Solo Alfa'), false);

    response = await adminAlfa.post('/api/admin/sites', {
      name: 'Sin domicilio',
      lat: 19.4326,
      lon: -99.1332,
      radiusM: 150,
      active: true
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await adminAlfa.post('/api/admin/employees', {
      code: '102',
      name: 'Sin puesto',
      phone: '5511111112',
      pin: '1234'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await adminAlfa.get('/api/admin/sites/999999');
    assert.equal(response.status, 404);
    assert.equal(response.text.includes('Beta Legal'), false);
    assert.ok(employeeAlfa.id);
  } finally {
    await ctx.close();
  }
});
