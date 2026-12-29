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
  localDateTime,
  DEFAULT_TZ
} = require('./helpers');

function alternativePayload(employeeId, moment, overrides) {
  return Object.assign({
    employeeId: employeeId,
    kind: 'in',
    date: moment.date,
    time: moment.time,
    reason: 'Falla de energía en la planta',
    alternative: true,
    evidence: 'Reporte de falla folio 123',
    responsible: 'María Supervisora'
  }, overrides || {});
}

test('registro alternativo: se captura con motivo, evidencia y responsable; solo administración', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'alternativo',
      name: 'Alternativo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const staff = await loginEmployee(ctx, 'alternativo');
    const moment = localDateTime(ctx.clock.now - 2 * 3600000, DEFAULT_TZ);

    let response = await staff.post('/api/admin/punches', alternativePayload(employee.id, moment));
    assert.equal(response.status, 401);

    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id,
      kind: 'in',
      date: moment.date,
      time: moment.time,
      reason: 'Falla de energía',
      alternative: true
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await admin.post('/api/admin/punches', alternativePayload(employee.id, moment, { alternative: 'sí' }));
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await admin.post('/api/admin/punches', alternativePayload(employee.id, moment));
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const punch = response.data.punch;
    assert.equal(punch.alternative, true);
    assert.equal(punch.alternativeStatus, 'pending');
    assert.equal(punch.alternativeEvidence, 'Reporte de falla folio 123');
    assert.equal(punch.alternativeResponsible, 'María Supervisora');
    assert.equal(punch.regularized, false);
    assert.equal(punch.status, 'active');
    assert.equal(punch.source, 'admin');
    assert.equal(punch.kind, 'in');
    assert.equal(punch.note, 'Falla de energía en la planta');

    response = await admin.get('/api/admin/audit?limit=100');
    assert.equal(response.status, 200);
    const entry = response.data.entries.find(
      (item) => item.action === 'punch.alternative_created' && item.entityId === String(punch.id)
    );
    assert.ok(entry);
    assert.equal(entry.details.alternative, true);
    assert.equal(entry.details.note, 'Falla de energía en la planta');
    assert.equal(entry.details.evidence, 'Reporte de falla folio 123');
    assert.equal(entry.details.responsible, 'María Supervisora');

    response = await admin.get('/api/admin/integrity');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);
  } finally {
    await ctx.close();
  }
});

test('registro alternativo: regularización conserva el original y reportes y exportaciones lo distinguen', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'alternativo-flujo',
      name: 'Alternativo Flujo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    await createEmployee(admin, { code: '102', name: 'Beto Rico', phone: '5511111112' });
    const staff = await loginEmployee(ctx, 'alternativo-flujo');

    const inMoment = localDateTime(ctx.clock.now - 2 * 3600000, DEFAULT_TZ);
    const outMoment = localDateTime(ctx.clock.now - 3600000, DEFAULT_TZ);

    let response = await admin.post('/api/admin/punches', alternativePayload(employee.id, inMoment));
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const inPunch = response.data.punch;
    response = await admin.post('/api/admin/punches', alternativePayload(employee.id, outMoment, {
      kind: 'out',
      reason: 'Falla de red durante la salida',
      evidence: 'Correo del supervisor 456'
    }));
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const outPunch = response.data.punch;
    assert.equal(outPunch.kind, 'out');
    assert.equal(outPunch.alternativeStatus, 'pending');

    response = await staff.post('/api/admin/punches/' + outPunch.id + '/regularize', { note: 'No autorizado' });
    assert.equal(response.status, 401);

    response = await admin.post('/api/admin/punches/' + inPunch.id + '/regularize', {
      note: 'Sistema restablecido; se verificó con el reporte de asistencia.'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.already, false);
    assert.equal(response.data.punch.regularized, true);
    assert.equal(response.data.punch.regularizedBy, company.adminUsername);
    assert.equal(response.data.punch.regularizationNote, 'Sistema restablecido; se verificó con el reporte de asistencia.');
    assert.equal(response.data.punch.alternativeEvidence, inPunch.alternativeEvidence);
    assert.equal(response.data.punch.alternativeResponsible, inPunch.alternativeResponsible);
    assert.equal(response.data.punch.at, inPunch.at);
    assert.equal(response.data.punch.kind, inPunch.kind);

    response = await admin.post('/api/admin/punches/' + inPunch.id + '/regularize', {
      note: 'Intento duplicado'
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.already, true);
    assert.equal(response.data.punch.regularizationNote, 'Sistema restablecido; se verificó con el reporte de asistencia.');
    const countRows = await ctx.app.db.prepare(
      'SELECT COUNT(*)::int AS n FROM punch_regularizations WHERE company_id = ? AND punch_id = ?'
    ).get(company.company.id, inPunch.id);
    assert.equal(countRows.n, 1);

    const raw = await ctx.app.db.prepare(
      'SELECT note, alternative, alternative_evidence, alternative_responsible, status, at FROM punches WHERE company_id = ? AND id = ?'
    ).get(company.company.id, inPunch.id);
    assert.equal(raw.alternative, 1);
    assert.equal(raw.note, inPunch.note);
    assert.equal(raw.alternative_evidence, inPunch.alternativeEvidence);
    assert.equal(raw.alternative_responsible, inPunch.alternativeResponsible);
    assert.equal(raw.status, 'active');
    assert.equal(raw.at, inPunch.at);

    response = await admin.get('/api/admin/week');
    assert.equal(response.status, 200);
    const week = response.data.weekStart;
    const weekIn = response.data.punches.find((item) => item.id === inPunch.id);
    const weekOut = response.data.punches.find((item) => item.id === outPunch.id);
    assert.equal(weekIn.alternative, true);
    assert.equal(weekIn.alternativeStatus, 'regularized');
    assert.equal(weekIn.regularizedBy, company.adminUsername);
    assert.equal(weekIn.regularizationNote, 'Sistema restablecido; se verificó con el reporte de asistencia.');
    assert.equal(weekOut.alternative, true);
    assert.equal(weekOut.alternativeStatus, 'pending');
    assert.equal(weekOut.regularized, false);
    assert.equal(weekOut.alternativeEvidence, 'Correo del supervisor 456');
    assert.equal(weekOut.alternativeResponsible, 'María Supervisora');
    const report = response.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.pairs.length, 1);
    assert.equal(report.pairs[0].inAlternative, true);
    assert.equal(report.pairs[0].inAlternativeRegularized, true);
    assert.equal(report.pairs[0].outAlternative, true);
    assert.equal(report.pairs[0].outAlternativeRegularized, false);

    response = await staff.get('/api/me/report');
    assert.equal(response.status, 200);
    assert.equal(response.data.pairs[0].inAlternative, true);
    assert.equal(response.data.pairs[0].inAlternativeRegularized, true);
    assert.equal(response.data.pairs[0].outAlternative, true);
    assert.equal(response.data.pairs[0].outAlternativeRegularized, false);

    response = await admin.get('/api/admin/export?type=punches&week=' + week);
    assert.equal(response.status, 200);
    assert.match(response.text, /Registro alternativo;Estado de regularización;Evidencia;Responsable de la captura;Regularizado por;Fecha de regularización;Nota de regularización/);
    const detailLines = response.text.split(/\r?\n/);
    const inLine = detailLines.find((line) => line.includes(';' + inPunch.id + ';'));
    const outLine = detailLines.find((line) => line.includes(';' + outPunch.id + ';'));
    assert.ok(inLine, 'debe existir la fila del registro alternativo regularizado');
    assert.ok(outLine, 'debe existir la fila del registro alternativo pendiente');
    assert.equal(inLine.includes('Registro alternativo'), true);
    assert.equal(inLine.includes('Regularizado'), true);
    assert.equal(inLine.includes('Reporte de falla folio 123'), true);
    assert.equal(inLine.includes('María Supervisora'), true);
    assert.equal(inLine.includes(company.adminUsername), true);
    assert.equal(inLine.includes('Sistema restablecido'), true);
    assert.equal(outLine.includes('Pendiente'), true);
    assert.equal(outLine.includes('Correo del supervisor 456'), true);

    response = await admin.get('/api/admin/export?type=summary&week=' + week);
    assert.equal(response.status, 200);
    assert.match(response.text, /Registros alternativos;Alternativos pendientes;Alternativos regularizados/);
    const summaryLines = response.text.split(/\r?\n/);
    const summaryRow = summaryLines.find((line) => line.startsWith(week + ';') && line.includes(';Ana Ruiz;'));
    assert.ok(summaryRow, 'debe existir la fila de resumen del empleado');
    assert.equal(summaryRow.endsWith(';2;1;1;1.00;0.00;0.00;0.00;0.00;0;0;'), true, summaryRow);

    response = await admin.post('/api/admin/punches/' + outPunch.id + '/regularize', {
      note: 'Sistema restablecido; salida confirmada.'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.already, false);
    response = await admin.get('/api/admin/week');
    const finalReport = response.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(finalReport.pairs[0].outAlternativeRegularized, true);
    response = await admin.get('/api/admin/export?type=summary&week=' + week);
    const finalSummaryRow = response.text.split(/\r?\n/).find((line) => line.startsWith(week + ';') && line.includes(';Ana Ruiz;'));
    assert.equal(finalSummaryRow.endsWith(';2;0;2;1.00;0.00;0.00;0.00;0.00;0;0;'), true, finalSummaryRow);

    response = await admin.get('/api/admin/audit?limit=100');
    const regularizedEntries = response.data.entries.filter((entry) => entry.action === 'punch.alternative_regularized');
    assert.ok(regularizedEntries.length >= 2);
    assert.ok(regularizedEntries.some((entry) => entry.details.note === 'Sistema restablecido; salida confirmada.'));

    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id,
      kind: 'in',
      date: inMoment.date,
      time: inMoment.time,
      reason: 'Marca normal para probar'
    });
    assert.equal(response.status, 409);

    const beto = (await admin.get('/api/admin/employees')).data.employees.find((item) => item.code === '102');
    response = await admin.post('/api/admin/punches', {
      employeeId: beto.id,
      kind: 'in',
      date: inMoment.date,
      time: inMoment.time,
      reason: 'Marca normal de referencia'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const normalPunch = response.data.punch;
    assert.equal(normalPunch.alternative, false);
    assert.equal(normalPunch.alternativeStatus, 'not_applicable');
    response = await admin.post('/api/admin/punches/' + normalPunch.id + '/regularize', { note: 'No aplica' });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'not_alternative');

    response = await admin.get('/api/admin/integrity');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);
  } finally {
    await ctx.close();
  }
});
