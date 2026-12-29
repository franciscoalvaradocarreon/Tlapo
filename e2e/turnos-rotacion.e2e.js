'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');

test('turnos: catálogo de tres turnos y rotación mensual en Mi semana', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  let employeeContext;
  try {
    const platform = await helpers.loginPlatform(ctx);
    const created = await helpers.createCompany(platform, {
      slug: 'turnos-e2e',
      name: 'Turnos E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, created);
    const employee = await helpers.createEmployee(admin, {
      code: '101',
      name: 'Ana Turnos',
      role: 'Operaciones',
      phone: '5511111111'
    });

    const inMoment = helpers.localDateTime(ctx.clock.now - 14 * 3600000, helpers.DEFAULT_TZ);
    const outMoment = helpers.localDateTime(ctx.clock.now - 6 * 3600000, helpers.DEFAULT_TZ);
    let response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'in', date: inMoment.date, time: inMoment.time, reason: 'Entrada E2E'
    });
    expect(response.status).toBe(201);
    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'out', date: outMoment.date, time: outMoment.time, reason: 'Salida E2E'
    });
    expect(response.status).toBe(201);

    const base = 'http://' + helpers.tenantHost(created.company.slug) + ':' + ctx.port;
    await page.goto(base + '/');
    await expect(page.locator('#login-form')).toBeVisible();
    await page.locator('#tab-admin').click();
    await page.locator('#username').fill(created.adminUsername);
    await page.locator('#password').fill(created.adminPassword);
    await page.locator('#login-submit').click();
    await expect(page).toHaveURL(/\/admin\.html$/);
    await expect(page.locator('#app-root')).toBeVisible();

    await expect(page.locator('#nav-asistencia-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-attendance-section="semana"]')).toHaveAttribute('aria-current', 'page');
    await page.locator('#nav-asistencia-toggle').click();
    await expect(page.locator('#nav-asistencia-sub')).toBeHidden();
    await page.locator('#nav-asistencia-toggle').click();
    await expect(page.locator('#nav-asistencia-sub')).toBeVisible();

    await page.locator('[data-attendance-section="jornada"]').click();
    await expect(page.locator('#page-shifts-btn')).toBeVisible();
    await page.locator('#page-shifts-btn').click();
    await expect(page.locator('#shifts-dialog')).toBeVisible();

    for (const shift of [
      ['Turno 1', '06:00', '14:00'],
      ['Turno 2', '14:00', '22:00'],
      ['Turno 3', '22:00', '06:00']
    ]) {
      await page.locator('#add-shift-btn').click();
      await expect(page.locator('#shift-edit-dialog')).toBeVisible();
      await page.locator('#shift-name').fill(shift[0]);
      await page.locator('#shift-start').fill(shift[1]);
      await page.locator('#shift-end').fill(shift[2]);
      await page.locator('#shift-daily-hours').fill('8');
      await page.locator('#shift-save').click();
      await expect(page.locator('#shift-edit-dialog')).toBeHidden();
      await expect(page.locator('#shifts-table')).toContainText(shift[0]);
    }
    await expect(page.locator('#shifts-table')).toContainText('cruza medianoche');

    await page.locator('#rotation-employee').selectOption(String(employee.id));
    await page.locator('#rotation-month').fill('2026-01');
    await page.locator('#rotation-start-shift').selectOption({ label: 'Turno 1' });
    await expect(page.locator('#rotation-preview')).toContainText('Turno 1 → Turno 2 → Turno 3');
    await page.locator('#rotation-save').click();
    await expect(page.locator('#rotations-table')).toContainText('Turno 1 → Turno 2 → Turno 3');

    await page.locator('#shifts-dialog [data-close]').click();
    await expect(page.locator('#shifts-dialog')).toBeHidden();

    await page.locator('[data-attendance-section="semana"]').click();
    await expect(page.locator('#records-table')).toContainText('Turno 3');
    await expect(page.locator('#records-table')).toContainText('22:00–06:00');

    employeeContext = await page.context().browser().newContext();
    const employeePage = await employeeContext.newPage();
    await employeePage.goto(base + '/');
    await employeePage.locator('#code').fill('101');
    await employeePage.locator('#pin').fill('1234');
    await employeePage.locator('#login-submit').click();
    await expect(employeePage).toHaveURL(/\/app\.html$/);
    await employeePage.locator('.nav-item[data-view="semana"]').click();
    await expect(employeePage.locator('#week-table')).toContainText('Turno');
    await expect(employeePage.locator('#week-table')).toContainText('Turno 3');
    await expect(employeePage.locator('#week-table')).toContainText('22:00–06:00');
    await expect(employeePage.locator('#week-table')).toContainText('Ordinarias');
  } finally {
    if (employeeContext) await employeeContext.close();
    await ctx.close();
  }
});
