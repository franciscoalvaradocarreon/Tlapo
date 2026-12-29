'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const shifts = require('../src/shifts');
const time = require('../src/time');
const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee,
  DEFAULT_TZ
} = require('./helpers');

function shiftPayload(name, startTime, endTime, sortOrder) {
  return {
    name,
    startTime,
    endTime,
    workdays: [1, 2, 3, 4, 5, 6],
    dailyOrdinaryMinutes: 480,
    sortOrder
  };
}

test('turnos: patrón mensual, inicio de turno y vigencia por mes', () => {
  const normalized = shifts.normalizeShift(shiftPayload('Turno 4', '22:00', '06:00', 4));
  assert.equal(normalized.ok, true);
  assert.equal(normalized.shift.workdays.length, 6);
  assert.equal(shifts.normalizeShift(shiftPayload('Malo', '09:00', '09:00', 1)).ok, false);
  assert.equal(shifts.normalizeShift({ name: 'Malo', startTime: '09:00', endTime: '10:00', workdays: [], dailyOrdinaryMinutes: 480 }).ok, false);

  const rows = [
    { id: 1, name: 'Turno 1', start_time: '06:00', end_time: '14:00', workdays: '[1,2,3,4,5,6]', daily_ordinary_minutes: 480, sort_order: 1 },
    { id: 2, name: 'Turno 2', start_time: '14:00', end_time: '22:00', workdays: '[1,2,3,4,5,6]', daily_ordinary_minutes: 480, sort_order: 2 },
    { id: 3, name: 'Turno 3', start_time: '22:00', end_time: '06:00', workdays: '[1,2,3,4,5,6]', daily_ordinary_minutes: 480, sort_order: 3 }
  ];
  const pattern = shifts.buildPattern(rows, 2);
  assert.deepEqual(pattern.map((item) => item.name), ['Turno 2', 'Turno 3', 'Turno 1']);
  const rotations = [{
    id: 10,
    effective_from_month: '2026-01-01',
    pattern: JSON.stringify(pattern)
  }];
  assert.equal(shifts.resolveRotationShift(rotations, '2026-01-15').name, 'Turno 2');
  assert.equal(shifts.resolveRotationShift(rotations, '2026-02-01').name, 'Turno 3');
  assert.equal(shifts.resolveRotationShift(rotations, '2026-03-31').name, 'Turno 1');
  assert.equal(shifts.resolveRotationShift(rotations, '2026-04-01').name, 'Turno 2');

  rotations.push({
    id: 11,
    effective_from_month: '2026-03-01',
    pattern: JSON.stringify(shifts.buildPattern(rows, 1))
  });
  assert.equal(shifts.resolveRotationShift(rotations, '2026-02-28').name, 'Turno 3');
  assert.equal(shifts.resolveRotationShift(rotations, '2026-03-01').name, 'Turno 1');
  assert.equal(shifts.resolveRotationShift(rotations, '2026-04-01').name, 'Turno 2');
  assert.equal(shifts.normalizeEffectiveMonth('2026-03'), '2026-03-01');
  assert.equal(shifts.normalizeEffectiveMonth('2026-03-15'), '2026-03-01');
  assert.equal(shifts.normalizeEffectiveMonth('2026-13'), null);
});

test('turnos: catálogo, rotación mensual, históricos y reportes', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'turnos-demo',
      name: 'Turnos Demo',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin, {
      code: '101',
      name: 'Ana Turnos',
      role: 'Operaciones',
      phone: '5511111111'
    });
    const staff = await loginEmployee(ctx, 'turnos-demo', '101');

    let response = await staff.post('/api/admin/shifts', shiftPayload('Turno 1', '06:00', '14:00', 1));
    assert.equal(response.status, 401);

    const createdShifts = [];
    for (const item of [
      shiftPayload('Turno 1', '06:00', '14:00', 1),
      shiftPayload('Turno 2', '14:00', '22:00', 2),
      shiftPayload('Turno 3', '22:00', '06:00', 3)
    ]) {
      response = await admin.post('/api/admin/shifts', item);
      assert.equal(response.status, 201, JSON.stringify(response.data));
      createdShifts.push(response.data.shift);
    }
    assert.equal(createdShifts[2].overnight, true);

    response = await admin.post('/api/admin/shifts', shiftPayload('Turno 1', '08:00', '16:00', 4));
    assert.equal(response.status, 409);
    response = await admin.post('/api/admin/shifts', shiftPayload('Turno malo', '09:00', '09:00', 4));
    assert.equal(response.status, 400);

    response = await admin.get('/api/admin/shifts');
    assert.equal(response.status, 200);
    assert.equal(response.data.shifts.length, 3);
    assert.equal(response.data.rotations.length, 0);

    // Febrero: turno 2 (febrero es el mes siguiente al ancla enero con turno 1).
    const febIn = ctx.clock.now - 15 * 86400000;
    const febDate = time.dateKey(febIn, DEFAULT_TZ);
    const febStart = time.dateTimeToMs('2026-02-24', '14:00', DEFAULT_TZ);
    const febEnd = time.dateTimeToMs('2026-02-24', '22:00', DEFAULT_TZ);
    const febDay = time.dateKey(febStart, DEFAULT_TZ);
    assert.ok(febDate);
    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'in', date: febDay, time: '14:00', reason: 'Entrada turno 2'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'out', date: febDay, time: '22:00', reason: 'Salida turno 2'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    // Marzo: en la rotación original sería turno 3; lo creamos como turno 1 desde marzo.
    const marStart = time.dateTimeToMs('2026-03-10', '06:00', DEFAULT_TZ);
    const marEnd = time.dateTimeToMs('2026-03-10', '14:00', DEFAULT_TZ);
    const marDay = time.dateKey(marStart, DEFAULT_TZ);
    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'in', date: marDay, time: '06:00', reason: 'Entrada turno marzo'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'out', date: marDay, time: '14:00', reason: 'Salida turno marzo'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    response = await admin.post('/api/admin/shift-rotations', {
      employeeId: employee.id,
      effectiveFromMonth: '2026-01',
      startShiftId: createdShifts[0].id
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.created, true);
    assert.deepEqual(response.data.rotation.pattern.map((item) => item.name), ['Turno 1', 'Turno 2', 'Turno 3']);

    let week = await admin.get('/api/admin/week?week=2026-02-23');
    let report = week.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.pairs.length, 1);
    assert.equal(report.pairs[0].shiftName, 'Turno 2');
    assert.equal(report.pairs[0].shiftStartTime, '14:00');
    assert.equal(report.pairs[0].ordinaryMs, 8 * 3600000);

    week = await admin.get('/api/admin/week?week=2026-03-09');
    report = week.data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.pairs.length, 1);
    assert.equal(report.pairs[0].shiftName, 'Turno 3');
    assert.equal(report.pairs[0].shiftEndTime, '06:00');

    response = await admin.post('/api/admin/shift-rotations', {
      employeeId: employee.id,
      effectiveFromMonth: '2026-03',
      startShiftId: createdShifts[0].id
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.created, true);

    report = (await admin.get('/api/admin/week?week=2026-03-09')).data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.pairs[0].shiftName, 'Turno 1');
    report = (await admin.get('/api/admin/week?week=2026-02-23')).data.employees.find((item) => item.employee.id === employee.id);
    assert.equal(report.pairs[0].shiftName, 'Turno 2');

    response = await staff.get('/api/me/report?week=2026-03-09');
    assert.equal(response.status, 200);
    assert.equal(response.data.pairs[0].shiftName, 'Turno 1');
    assert.equal(response.data.pairs[0].shiftStartTime, '06:00');
    assert.equal(response.data.summary.ordinaryMs, 8 * 3600000);

    const oldHash = response.data.hash;
    response = await staff.post('/api/me/report/accept', { week: '2026-03-09', hash: oldHash });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    // Un cambio de turno posterior invalida la aceptación porque cambia el turno efectivo.
    response = await admin.post('/api/admin/shift-rotations', {
      employeeId: employee.id,
      effectiveFromMonth: '2026-03',
      startShiftId: createdShifts[2].id
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await staff.get('/api/me/report?week=2026-03-09');
    assert.equal(response.data.pairs[0].shiftName, 'Turno 3');
    assert.equal(response.data.acceptance.matches, false);
    assert.notEqual(response.data.hash, oldHash);

    response = await admin.get('/api/admin/export?type=summary&week=2026-03-09');
    assert.equal(response.status, 200);
    assert.match(response.text, /Días no laborables;Turnos/);
    const summaryRow = response.text.split(/\r?\n/).find((line) => line.includes(';Ana Turnos;'));
    assert.ok(summaryRow);
    assert.ok(summaryRow.endsWith(';Turno 3'), summaryRow);
    response = await admin.get('/api/admin/export?type=punches&week=2026-03-09');
    assert.equal(response.status, 200);
    assert.match(response.text, /Incidencia\(s\);Turno;Horario del turno/);
    assert.ok(response.text.includes('Turno 3;22:00–06:00'));

    response = await admin.get('/api/admin/shifts');
    assert.equal(response.status, 200);
    assert.equal(response.data.rotations.length, 2);
    const marchRotation = response.data.rotations.find((item) => item.effectiveFromMonth === '2026-03-01');
    assert.ok(marchRotation);
    response = await admin.request('DELETE', '/api/admin/shift-rotations/' + marchRotation.id);
    assert.equal(response.status, 200);
    response = await admin.request('DELETE', '/api/admin/shifts/' + createdShifts[0].id);
    assert.equal(response.status, 200);

    // Un empleado sin rotación sigue usando la jornada general: no debe verse afectado por los turnos.
    const other = await createEmployee(admin, {
      code: '102', name: 'Beto Sin Turno', role: 'Operaciones', phone: '5511111112'
    });
    const otherStaff = await loginEmployee(ctx, 'turnos-demo', '102');
    response = await otherStaff.get('/api/me/report');
    assert.equal(response.status, 200);
    assert.equal(response.data.workdayPolicySource, 'default');
    assert.ok(other.id);
    assert.ok(febStart < febEnd && marStart < marEnd);
  } finally {
    await ctx.close();
  }
});
