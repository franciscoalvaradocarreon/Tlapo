'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const workday = require('../src/workday');
const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee,
  createSite,
  localDateTime,
  DEFAULT_TZ
} = require('./helpers');

const HOUR_MS = 3600000;

function makePolicy(overrides) {
  const result = workday.normalizePolicy(Object.assign({
    dailyOrdinaryMinutes: 480,
    weeklyOrdinaryMinutes: 2400,
    doubleOvertimeWeeklyMinutes: 540,
    dailyOvertimeWarningMinutes: 180,
    workdays: [1, 2, 3, 4, 5],
    startTime: '08:00',
    endTime: '17:00'
  }, overrides || {}));
  assert.equal(result.ok, true, result.error);
  return result.policy;
}

function pair(id, dateKey, startIso, hours) {
  const inAt = Date.parse(startIso);
  return {
    inId: id,
    outId: id + 10000,
    inAt,
    outAt: hours === null ? null : inAt + hours * HOUR_MS,
    open: hours === null,
    dateKey
  };
}

test('jornada: clasificación pura de ordinarias, extra dobles/triples, descansos y turnos abiertos', () => {
  const policy = makePolicy({ workdays: [1, 2, 3, 4, 5], weeklyOrdinaryMinutes: 2400 });

  const open = workday.classifyWeek({
    pairs: [{ inId: 1, outId: null, inAt: Date.parse('2026-03-09T08:00:00Z'), outAt: null, open: true, dateKey: '2026-03-09' }],
    breaks: [{ startAt: Date.parse('2026-03-09T10:00:00Z'), endAt: Date.parse('2026-03-09T11:00:00Z') }],
    policy
  });
  assert.equal(open.pairs[0].workedMs, 0);
  assert.equal(open.pairs[0].ordinaryMs, 0);
  assert.equal(open.pairs[0].overtimeMs, 0);
  assert.equal(open.summary.workedMs, 0);

  const crossing = workday.classifyWeek({
    pairs: [pair(1, '2026-03-09', '2026-03-09T22:00:00Z', 8)],
    breaks: [{ startAt: Date.parse('2026-03-10T02:00:00Z'), endAt: Date.parse('2026-03-10T02:30:00Z') }],
    policy
  });
  assert.equal(crossing.pairs[0].dateKey, '2026-03-09');
  assert.equal(crossing.pairs[0].grossMs, 8 * HOUR_MS);
  assert.equal(crossing.pairs[0].breakMs, 0.5 * HOUR_MS);
  assert.equal(crossing.pairs[0].workedMs, 7.5 * HOUR_MS);
  assert.equal(crossing.pairs[0].ordinaryMs, 7.5 * HOUR_MS);
  assert.equal(crossing.pairs[0].overtimeMs, 0);

  const oneDay = workday.classifyWeek({
    pairs: [pair(1, '2026-03-09', '2026-03-09T08:00:00Z', 11)],
    breaks: [{ startAt: Date.parse('2026-03-09T14:00:00Z'), endAt: Date.parse('2026-03-09T15:00:00Z') }],
    policy
  });
  assert.equal(oneDay.pairs[0].workedMs, 10 * HOUR_MS);
  assert.equal(oneDay.pairs[0].ordinaryMs, 8 * HOUR_MS);
  assert.equal(oneDay.pairs[0].overtimeMs, 2 * HOUR_MS);
  assert.equal(oneDay.pairs[0].overtimeDoubleMs, 2 * HOUR_MS);
  assert.equal(oneDay.pairs[0].overtimeTripleMs, 0);
  assert.equal(oneDay.warnings.some((warning) => warning.code === 'daily_overtime_excess'), false);

  const weekly = workday.classifyWeek({
    pairs: [
      pair(1, '2026-03-09', '2026-03-09T08:00:00Z', 10),
      pair(2, '2026-03-10', '2026-03-10T08:00:00Z', 10),
      pair(3, '2026-03-11', '2026-03-11T08:00:00Z', 10),
      pair(4, '2026-03-12', '2026-03-12T08:00:00Z', 10),
      pair(5, '2026-03-13', '2026-03-13T08:00:00Z', 10)
    ],
    breaks: [],
    policy
  });
  assert.equal(weekly.summary.ordinaryMs, 40 * HOUR_MS);
  assert.equal(weekly.summary.overtimeMs, 10 * HOUR_MS);
  assert.equal(weekly.summary.overtimeDoubleMs, 9 * HOUR_MS);
  assert.equal(weekly.summary.overtimeTripleMs, 1 * HOUR_MS);
  assert.equal(weekly.warnings.some((warning) => warning.code === 'weekly_overtime_excess'), true);

  const warning = workday.classifyWeek({
    pairs: [pair(1, '2026-03-09', '2026-03-09T08:00:00Z', 12)],
    breaks: [],
    policy
  });
  assert.equal(warning.pairs[0].overtimeMs, 4 * HOUR_MS);
  assert.equal(warning.warnings.some((item) => item.code === 'daily_overtime_excess'), true);

  const saturday = workday.classifyWeek({
    pairs: [pair(1, '2026-03-14', '2026-03-14T08:00:00Z', 4)],
    breaks: [],
    policy
  });
  assert.equal(saturday.pairs[0].scheduledDay, false);
  assert.equal(saturday.pairs[0].ordinaryMs, 0);
  assert.equal(saturday.pairs[0].overtimeMs, 4 * HOUR_MS);
  assert.equal(saturday.warnings.some((item) => item.code === 'non_workday'), true);

  assert.equal(workday.normalizePolicy({ dailyOrdinaryMinutes: 0 }).ok, false);
  assert.equal(workday.normalizePolicy({ workdays: [] }).ok, false);
  assert.equal(workday.normalizePolicy({ startTime: '25:00' }).ok, false);
  assert.equal(workday.normalizePolicy({ startTime: '09:00', endTime: '09:00' }).ok, false);
});

test('jornada: configuración por ámbito, cálculos del servidor, descansos, incidencias y aceptación', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'jornada',
      name: 'Jornada Demo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const site = await createSite(admin, { name: 'Planta Jornada' });
    const employee = await createEmployee(admin, {
      code: '101',
      name: 'Ana Jornada',
      role: 'Operaciones',
      phone: '5511111111',
      siteId: site.id
    });
    const staff = await loginEmployee(ctx, 'jornada', '101');

    const companyPolicy = makePolicy({ weeklyOrdinaryMinutes: 2400 });
    const sitePolicy = makePolicy({ dailyOrdinaryMinutes: 420, weeklyOrdinaryMinutes: 2100 });
    const employeePolicy = makePolicy({ dailyOrdinaryMinutes: 360, weeklyOrdinaryMinutes: 1800 });

    let response = await admin.patch('/api/admin/workday-policy', { scope: 'company', policy: companyPolicy });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await staff.patch('/api/admin/workday-policy', { scope: 'company', policy: companyPolicy });
    assert.equal(response.status, 401);
    response = await admin.patch('/api/admin/workday-policy', { scope: 'site', id: site.id, policy: sitePolicy });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await admin.patch('/api/admin/workday-policy', { scope: 'employee', id: employee.id, policy: employeePolicy });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await admin.patch('/api/admin/workday-policy', { scope: 'employee', id: employee.id, policy: { dailyOrdinaryMinutes: 0 } });
    assert.equal(response.status, 400);

    response = await admin.get('/api/admin/workday-policy');
    assert.equal(response.status, 200);
    assert.equal(response.data.companyPolicy.dailyOrdinaryMinutes, 480);
    assert.equal(response.data.defaults.weeklyOrdinaryMinutes, 2880);

    let week = await admin.get('/api/admin/week');
    let report = week.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.workdayPolicySource, 'employee');
    assert.equal(report.workdayPolicy.dailyOrdinaryMinutes, 360);

    const other = await createEmployee(admin, {
      code: '102',
      name: 'Beto Jornada',
      role: 'Operaciones',
      phone: '5511111112',
      siteId: site.id
    });
    const companyOnly = await createEmployee(admin, {
      code: '103',
      name: 'Carla Jornada',
      role: 'Operaciones',
      phone: '5511111113'
    });
    week = await admin.get('/api/admin/week');
    const byCode = (code) => week.data.employees.find((item) => item.employee.code === code);
    assert.equal(byCode('102').workdayPolicySource, 'site');
    assert.equal(byCode('102').workdayPolicy.dailyOrdinaryMinutes, 420);
    assert.equal(byCode('103').workdayPolicySource, 'company');
    assert.equal(byCode('103').workdayPolicy.dailyOrdinaryMinutes, 480);
    assert.equal(byCode('101').workdayPolicySource, 'employee');

    // El empleado 101 tiene override de 6 h diarias; se usará para los cálculos.
    const inMoment = localDateTime(ctx.clock.now - 26 * HOUR_MS, DEFAULT_TZ);
    const outMoment = localDateTime(ctx.clock.now - 16 * HOUR_MS, DEFAULT_TZ);
    const breakStart = localDateTime(ctx.clock.now - 22 * HOUR_MS, DEFAULT_TZ);
    const breakEnd = localDateTime(ctx.clock.now - 21 * HOUR_MS, DEFAULT_TZ);

    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'in', date: inMoment.date, time: inMoment.time, reason: 'Entrada de la jornada'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'out', date: outMoment.date, time: outMoment.time, reason: 'Salida de la jornada'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    response = await staff.post('/api/admin/breaks', {
      employeeId: employee.id, date: inMoment.date, startTime: breakStart.time, endTime: breakEnd.time, kind: 'meal', note: 'Comida equipo'
    });
    assert.equal(response.status, 401);

    response = await admin.post('/api/admin/breaks', {
      employeeId: employee.id, date: inMoment.date, startTime: breakStart.time, endTime: breakEnd.time, kind: 'meal', note: 'Comida equipo'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.break.minutes, 60);
    assert.equal(response.data.break.kind, 'meal');

    response = await admin.get('/api/admin/week');
    report = response.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.pairs.length, 1);
    assert.equal(report.pairs[0].grossMs, 10 * HOUR_MS);
    assert.equal(report.pairs[0].breakMs, 3600000);
    assert.equal(report.pairs[0].workedMs, 9 * HOUR_MS);
    assert.equal(report.pairs[0].ordinaryMs, 6 * HOUR_MS);
    assert.equal(report.pairs[0].overtimeMs, 3 * HOUR_MS);
    assert.equal(report.pairs[0].overtimeDoubleMs, 3 * HOUR_MS);
    assert.equal(report.summary.ordinaryMs, 6 * HOUR_MS);
    assert.equal(report.summary.overtimeMs, 3 * HOUR_MS);
    assert.equal(report.summary.breakMs, 3600000);
    assert.equal(response.data.breaks.length, 1);
    assert.equal(response.data.breaks[0].employeeName, 'Ana Jornada');
    assert.equal(response.data.punches.length, 2);

    response = await staff.get('/api/me/report');
    assert.equal(response.status, 200);
    const oldHash = response.data.hash;
    assert.equal(response.data.workdayPolicySource, 'employee');
    assert.equal(response.data.pairs[0].ordinaryMs, 6 * HOUR_MS);
    assert.equal(response.data.breaks.length, 1);
    assert.equal(response.data.breaks[0].note, 'Comida equipo');
    response = await staff.post('/api/me/report/accept', { week: response.data.weekStart, hash: oldHash });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.acceptance.hash, oldHash);

    response = await admin.get('/api/admin/incident-types');
    assert.equal(response.status, 200);
    assert.ok(response.data.types.some((item) => item.name === 'Vacaciones'));
    assert.ok(response.data.types.some((item) => item.name === 'Incapacidad'));

    response = await admin.post('/api/admin/incidents', {
      employeeId: employee.id,
      date: inMoment.date,
      typeName: 'Permiso especial',
      reason: 'Cita médica',
      evidence: 'Justificante 123'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const incident = response.data.incident;
    assert.equal(incident.typeName, 'Permiso especial');
    assert.equal(incident.reason, 'Cita médica');
    assert.equal(incident.evidence, 'Justificante 123');

    response = await admin.get('/api/admin/incident-types');
    assert.ok(response.data.types.some((item) => item.name === 'Permiso especial'));

    response = await staff.get('/api/me/report');
    assert.equal(response.status, 200);
    assert.notEqual(response.data.hash, oldHash);
    assert.equal(response.data.acceptance.matches, false);
    assert.equal(response.data.incidents.length, 1);
    assert.equal(response.data.incidents[0].typeName, 'Permiso especial');
    assert.equal(response.data.incidents[0].reason, 'Cita médica');
    const newHash = response.data.hash;
    response = await staff.post('/api/me/report/accept', { week: response.data.weekStart, hash: newHash });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const acceptedWeek = response.data.acceptance.periodStart;
    response = await staff.get('/api/me/report');
    assert.equal(response.data.acceptance.matches, true);

    response = await admin.get('/api/admin/week?week=' + acceptedWeek);
    assert.equal(response.status, 200);
    assert.equal(response.data.incidents.length, 1);
    assert.equal(response.data.incidents[0].employeeName, 'Ana Jornada');
    assert.equal(response.data.punches.length, 2);
    assert.equal(response.data.breaks.length, 1);

    const weekStart = response.data.weekStart;
    response = await admin.get('/api/admin/export?type=summary&week=' + weekStart);
    assert.equal(response.status, 200);
    assert.match(response.text, /Horas ordinarias;Horas extraordinarias;Extra dobles;Extra triples;Descanso \(h\);Incidencias;Días no laborables/);
    const summaryRow = response.text.split(/\r?\n/).find((line) => line.includes(';Ana Jornada;'));
    assert.ok(summaryRow);
    assert.equal(summaryRow.endsWith(';6.00;3.00;3.00;0.00;1.00;1;0;'), true, summaryRow);

    response = await admin.get('/api/admin/export?type=punches&week=' + weekStart);
    assert.equal(response.status, 200);
    assert.match(response.text, /Jornada laborable;Ordinarias \(h\);Extra dobles \(h\);Extra triples \(h\);Descanso \(min\);Incidencia\(s\);Turno;Horario del turno/);
    assert.ok(response.text.includes('Permiso especial'));

    response = await admin.get('/api/admin/export?type=breaks&week=' + weekStart);
    assert.equal(response.status, 200);
    assert.match(response.text, /Fecha;Inicio;Fin;Fecha fin;Código;Empleado;Tipo;Minutos;Nota;ID/);
    assert.ok(response.text.includes('Ana Jornada'));
    assert.ok(response.text.includes('Comida'));
    assert.ok(response.text.includes('Comida equipo'));

    response = await admin.get('/api/admin/export?type=incidents&week=' + weekStart);
    assert.equal(response.status, 200);
    assert.match(response.text, /Fecha inicio;Fecha fin;Código;Empleado;Tipo;Motivo;Evidencia;Registrado por;Registrado;ID/);
    assert.ok(response.text.includes('Permiso especial'));
    assert.ok(response.text.includes('Cita médica'));
    assert.ok(response.text.includes('Justificante 123'));

    response = await admin.request('DELETE', '/api/admin/breaks/' + report.breaks[0].id);
    assert.equal(response.status, 200);
    response = await admin.request('DELETE', '/api/admin/incidents/' + incident.id);
    assert.equal(response.status, 200);
    response = await staff.get('/api/me/report');
    assert.equal(response.data.breaks.length, 0);
    assert.equal(response.data.incidents.length, 0);

    // Una semana con solo incidencia también se puede aceptar.
    response = await admin.post('/api/admin/incidents', {
      employeeId: other.id, date: inMoment.date, typeName: 'Vacaciones', reason: 'Periodo aprobado', evidence: 'Folio VAC-1'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const otherStaff = await loginEmployee(ctx, 'jornada', '102');
    response = await otherStaff.get('/api/me/report');
    assert.equal(response.status, 200);
    assert.equal(response.data.pairs.length, 0);
    assert.equal(response.data.incidents.length, 1);
    response = await otherStaff.post('/api/me/report/accept', { week: response.data.weekStart, hash: response.data.hash });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    // Los reportes de los demás empleados no reciben la configuración del empleado 101.
    response = await admin.get('/api/admin/employees');
    assert.equal(response.status, 200);
    assert.equal(response.data.employees.find((item) => item.code === '101').siteId, site.id);
    assert.equal(response.data.employees.find((item) => item.code === '103').siteId, null);
    assert.ok(companyOnly.id);
  } finally {
    await ctx.close();
  }
});

test('incidencias: rango inclusivo, cruce de semana, aceptación y exportación', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'incidentes-rango',
      name: 'Incidentes Rango',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin, {
      code: '101',
      name: 'Ana Rango',
      role: 'Operaciones',
      phone: '5511111111'
    });
    const staff = await loginEmployee(ctx, 'incidentes-rango', '101');

    let response = await admin.post('/api/admin/incidents', {
      employeeId: employee.id,
      startDate: '2026-03-12',
      endDate: '2026-03-10',
      typeName: 'Vacaciones',
      reason: 'Rango inválido',
      evidence: 'Prueba'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await admin.post('/api/admin/incidents', {
      employeeId: employee.id,
      startDate: '2026-03-10',
      endDate: 'no-es-fecha',
      typeName: 'Vacaciones',
      reason: 'Fecha final inválida',
      evidence: 'Prueba'
    });
    assert.equal(response.status, 400);

    response = await admin.post('/api/admin/incidents', {
      employeeId: employee.id,
      date: '2026-03-10',
      typeName: 'Permiso',
      reason: 'Un solo día',
      evidence: 'Folio 1'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.incident.dateKey, '2026-03-10');
    assert.equal(response.data.incident.endDateKey, '2026-03-10');

    const singleId = response.data.incident.id;
    response = await admin.post('/api/admin/incidents', {
      employeeId: employee.id,
      startDate: '2026-03-08',
      endDate: '2026-03-09',
      typeName: 'Vacaciones',
      reason: 'Vacaciones de dos días',
      evidence: 'Folio vacaciones 2'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const rangeIncident = response.data.incident;
    assert.equal(rangeIncident.dateKey, '2026-03-08');
    assert.equal(rangeIncident.endDateKey, '2026-03-09');

    let currentWeek = await staff.get('/api/me/report');
    assert.equal(currentWeek.status, 200);
    assert.ok(currentWeek.data.incidents.some((item) => item.id === rangeIncident.id));
    assert.ok(currentWeek.data.incidents.some((item) => item.id === singleId));

    response = await admin.get('/api/admin/week?week=2026-03-02');
    assert.equal(response.status, 200);
    assert.equal(response.data.incidents.length, 1);
    assert.equal(response.data.incidents[0].id, rangeIncident.id);
    assert.equal(response.data.incidents[0].endDateKey, '2026-03-09');

    response = await staff.get('/api/me/report?week=2026-03-02');
    assert.equal(response.status, 200);
    assert.equal(response.data.incidents.length, 1);
    assert.equal(response.data.incidents[0].dateKey, '2026-03-08');
    assert.equal(response.data.incidents[0].endDateKey, '2026-03-09');
    response = await staff.post('/api/me/report/accept', { week: '2026-03-02', hash: response.data.hash });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.already, false);

    response = await admin.get('/api/admin/export?type=incidents&week=2026-03-02');
    assert.equal(response.status, 200);
    assert.match(response.text, /Fecha inicio;Fecha fin;Código;Empleado;Tipo;Motivo;Evidencia;Registrado por;Registrado;ID/);
    const rangeRow = response.text.split(/\r?\n/).find((line) => line.includes('Vacaciones de dos días'));
    assert.ok(rangeRow);
    assert.ok(rangeRow.includes('2026-03-08;2026-03-09;'));

    response = await admin.get('/api/admin/export?type=incidents&week=2026-03-09');
    assert.equal(response.status, 200);
    assert.ok(response.text.includes('Vacaciones de dos días'));
    assert.ok(response.text.includes('Un solo día'));

    response = await admin.get('/api/admin/incident-types');
    assert.ok(response.data.types.some((item) => item.name === 'Vacaciones'));
  } finally {
    await ctx.close();
  }
});
