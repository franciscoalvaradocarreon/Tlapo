'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const formalExport = require('../src/formal_export');
const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee,
  DEFAULT_TZ
} = require('./helpers');

const HOUR_MS = 3600000;

test('expediente formal: periodos, JSON/PDF/CSV, integridad, permisos y auditoría', async () => {
  assert.deepEqual(
    formalExport.resolvePeriod('week', '2026-03-11'),
    { type: 'week', startDate: '2026-03-09', endDate: '2026-03-15', referenceDate: '2026-03-11', label: 'Semana del 2026-03-09 al 2026-03-15' }
  );
  assert.equal(formalExport.resolvePeriod('fortnight', '2026-03-20').startDate, '2026-03-16');
  assert.equal(formalExport.resolvePeriod('fortnight', '2026-03-20').endDate, '2026-03-31');
  assert.equal(formalExport.resolvePeriod('month', '2026-03-11').startDate, '2026-03-01');
  assert.equal(formalExport.resolvePeriod('month', '2026-03-11').endDate, '2026-03-31');

  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'formal-export',
      name: 'Exportación Formal',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const ana = await createEmployee(admin, { code: '101', name: 'Ana Formal', role: 'Operaciones', phone: '5511111111' });
    const beto = await createEmployee(admin, { code: '102', name: 'Beto Formal', role: 'Oficinas', phone: '5511111112' });
    const staff = await loginEmployee(ctx, 'formal-export', '101');

    const punches = [];
    async function punch(employeeId, kind, date, time, reason) {
      const response = await admin.post('/api/admin/punches', { employeeId, kind, date, time, reason });
      assert.equal(response.status, 201, JSON.stringify(response.data));
      punches.push(response.data.punch);
      return response.data.punch;
    }
    await punch(ana.id, 'in', '2026-03-09', '09:00', 'Entrada lunes');
    await punch(ana.id, 'out', '2026-03-09', '18:00', 'Salida lunes');
    await punch(ana.id, 'in', '2026-03-10', '09:00', 'Entrada martes');
    await punch(ana.id, 'out', '2026-03-10', '19:00', 'Salida martes');
    await punch(beto.id, 'in', '2026-03-09', '09:00', 'Entrada Beto');
    await punch(beto.id, 'out', '2026-03-09', '17:00', 'Salida Beto');

    let response = await admin.post('/api/admin/breaks', {
      employeeId: ana.id,
      date: '2026-03-09',
      startTime: '13:00',
      endTime: '14:00',
      kind: 'meal',
      note: 'Comida de prueba'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    response = await admin.post('/api/admin/incidents', {
      employeeId: ana.id,
      date: '2026-03-10',
      typeName: 'Permiso especial',
      reason: 'Trámite de prueba',
      evidence: 'Folio F-1'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    const extra = await punch(ana.id, 'in', '2026-03-11', '09:00', 'Entrada que se anulará');
    response = await admin.post('/api/admin/punches/' + extra.id + '/void', { reason: 'Marca duplicada de prueba' });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await staff.get('/api/me/report?week=2026-03-09');
    assert.equal(response.status, 200);
    response = await staff.post('/api/me/report/accept', { week: '2026-03-09', hash: response.data.hash });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await admin.get('/api/admin/export/formal?format=json&period=week&date=2026-03-11&employeeId=' + ana.id);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.match(response.headers['content-type'], /application\/json/);
    const doc = response.data;
    assert.equal(doc.format, 'tlapo.expediente-jornada');
    assert.equal(doc.formatVersion, '1.0');
    assert.equal(doc.timezone, DEFAULT_TZ);
    assert.equal(doc.period.type, 'week');
    assert.equal(doc.period.startDate, '2026-03-09');
    assert.equal(doc.period.endDate, '2026-03-15');
    assert.equal(doc.generatedBy.role, 'admin');
    assert.ok(doc.company.legalName || doc.company.name);
    assert.equal(doc.employees.length, 1);
    assert.equal(doc.employees[0].code, '101');
    assert.equal(doc.employees[0].journeys.length, 2);
    const monday = doc.employees[0].journeys.find((item) => item.dateKey === '2026-03-09');
    const tuesday = doc.employees[0].journeys.find((item) => item.dateKey === '2026-03-10');
    assert.equal(monday.inTime, '09:00');
    assert.equal(monday.outTime, '18:00');
    assert.equal(monday.grossMs, 9 * HOUR_MS);
    assert.equal(monday.breakMs, 1 * HOUR_MS);
    assert.equal(monday.workedMs, 8 * HOUR_MS);
    assert.equal(monday.ordinaryMs, 8 * HOUR_MS);
    assert.equal(monday.overtimeMs, 0);
    assert.equal(tuesday.ordinaryMs, 8 * HOUR_MS);
    assert.equal(tuesday.overtimeMs, 2 * HOUR_MS);
    assert.equal(tuesday.overtimeDoubleMs, 2 * HOUR_MS);
    assert.equal(tuesday.overtimeTripleMs, 0);
    assert.equal(doc.employees[0].summary.workedMs, 18 * HOUR_MS);
    assert.equal(doc.employees[0].summary.ordinaryMs, 16 * HOUR_MS);
    assert.equal(doc.employees[0].summary.overtimeMs, 2 * HOUR_MS);
    assert.equal(doc.employees[0].breaks.length, 1);
    assert.equal(doc.employees[0].breaks[0].minutes, 60);
    assert.equal(doc.employees[0].breaks[0].kind, 'meal');
    assert.equal(doc.employees[0].incidents.length, 1);
    assert.equal(doc.employees[0].incidents[0].typeName, 'Permiso especial');
    assert.ok(doc.employees[0].corrections.some((item) => item.source === 'admin'));
    assert.equal(doc.employees[0].voidedPunches.length, 1);
    assert.equal(doc.employees[0].voidedPunches[0].voidReason, 'Marca duplicada de prueba');
    assert.equal(doc.employees[0].acceptances.length, 1);
    assert.equal(doc.employees[0].acceptances[0].matches, true);
    assert.equal(doc.employees[0].weeklyReports.length, 1);
    assert.equal(doc.integrity.algorithm, 'sha256');
    assert.equal(formalExport.verifyDocument(doc), true);
    assert.equal(response.headers['x-tlapo-expediente-hash'], doc.integrity.hash);
    const altered = JSON.parse(JSON.stringify(doc));
    altered.employees[0].journeys[0].workedMs += 1;
    assert.equal(formalExport.verifyDocument(altered), false);

    const pdfResponse = await admin.get('/api/admin/export/formal?format=pdf&period=week&date=2026-03-11&employeeId=' + ana.id);
    assert.equal(pdfResponse.status, 200);
    assert.match(pdfResponse.headers['content-type'], /application\/pdf/);
    assert.equal(pdfResponse.headers['x-tlapo-expediente-hash'], doc.integrity.hash);
    assert.ok(pdfResponse.buffer.subarray(0, 5).equals(Buffer.from('%PDF-')));
    const pdfText = pdfResponse.buffer.toString('latin1');
    assert.ok(pdfText.includes('EXPEDIENTE FORMAL DE REGISTRO DE JORNADA'));
    assert.ok(pdfText.includes('Ana Formal'));
    assert.ok(pdfText.includes('2026-03-09'));
    assert.ok(pdfText.includes(doc.integrity.hash));
    assert.ok(pdfText.includes('%%EOF'));

    const csvResponse = await admin.get('/api/admin/export/formal?format=csv&period=week&date=2026-03-11&employeeId=' + ana.id);
    assert.equal(csvResponse.status, 200);
    assert.match(csvResponse.headers['content-type'], /text\/csv/);
    assert.equal(csvResponse.headers['x-tlapo-expediente-hash'], doc.integrity.hash);
    assert.match(csvResponse.text, /JORNADAS/);
    assert.match(csvResponse.text, /Ana Formal/);
    assert.match(csvResponse.text, /2026-03-09/);
    assert.ok(csvResponse.text.includes(';28800000;'));
    assert.ok(csvResponse.text.includes(doc.integrity.hash));
    assert.match(csvResponse.text, /DESCANSOS/);
    assert.match(csvResponse.text, /INCIDENCIAS/);
    assert.match(csvResponse.text, /ANULACIONES/);

    response = await admin.get('/api/admin/export/formal?format=json&period=week&date=2026-03-11');
    assert.equal(response.status, 200);
    assert.equal(response.data.employees.length, 2);
    assert.equal(response.data.summary.employeeCount, 2);
    assert.ok(response.data.employees.some((item) => item.code === '102'));
    assert.ok(response.data.summary.workedMs >= 26 * HOUR_MS);

    response = await admin.get('/api/admin/export/formal?format=json&period=month&date=2026-03-11&employeeId=' + ana.id);
    assert.equal(response.status, 200);
    assert.equal(response.data.period.type, 'month');
    assert.equal(response.data.period.startDate, '2026-03-01');
    assert.equal(response.data.period.endDate, '2026-03-31');
    assert.equal(response.data.employees[0].journeys.length, 2);

    response = await admin.get('/api/admin/export/formal?format=json&period=week&date=2026-03-11&employeeId=999999');
    assert.equal(response.status, 404);
    response = await admin.get('/api/admin/export/formal?format=exe&period=week&date=2026-03-11');
    assert.equal(response.status, 400);
    response = await admin.get('/api/admin/export/formal?format=json&period=quarter&date=2026-03-11');
    assert.equal(response.status, 400);
    response = await admin.get('/api/admin/export/formal?format=json&period=week&date=no-es-fecha');
    assert.equal(response.status, 400);

    response = await staff.get('/api/me/export/formal?format=json&period=week&date=2026-03-11');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.employees.length, 1);
    assert.equal(response.data.employees[0].id, ana.id);
    assert.equal(response.data.generatedBy.role, 'employee');
    response = await staff.get('/api/me/export/formal?format=json&period=week&date=2026-03-11&employeeId=' + beto.id);
    assert.equal(response.status, 403);
    response = await staff.get('/api/admin/export/formal?format=json&period=week&date=2026-03-11');
    assert.equal(response.status, 401);

    const other = await createCompany(platform, {
      slug: 'formal-export-otra',
      name: 'Otra Empresa Formal',
      adminPassword: 'EmpresaDemo2026!'
    });
    const otherAdmin = await loginCompanyAdmin(ctx, other);
    response = await otherAdmin.get('/api/admin/export/formal?format=json&period=week&date=2026-03-11&employeeId=' + ana.id);
    assert.equal(response.status, 404);
    response = await otherAdmin.get('/api/admin/export/formal?format=json&period=week&date=2026-03-11');
    assert.equal(response.status, 400);

    const audits = await ctx.app.db.prepare(
      "SELECT details FROM audit_log WHERE company_id = ? AND action = 'export.formal' ORDER BY id ASC"
    ).all(company.company.id);
    assert.ok(audits.length >= 6);
    const details = audits.map((item) => JSON.parse(item.details));
    assert.ok(details.some((item) => item.format === 'pdf' && item.employeeId === ana.id && item.period === 'week'));
    assert.ok(details.some((item) => item.format === 'csv' && item.employeeId === ana.id));
    assert.ok(details.some((item) => item.format === 'json' && item.employeeId === null && item.employeeCount === 2));
    assert.ok(details.some((item) => item.format === 'json' && item.period === 'month'));
    const pdfAudit = details.find((item) => item.format === 'pdf' && item.employeeId === ana.id && item.period === 'week');
    assert.ok(pdfAudit);
    assert.equal(pdfAudit.hash, doc.integrity.hash);
    assert.ok(details.some((item) => item.employeeId === ana.id && item.employeeCode === '101' && item.referenceDate === '2026-03-11'));
  } finally {
    await ctx.close();
  }
});
