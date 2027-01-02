'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');
const time = require('../src/time');

test('jornada: configuración, descanso, incidencia y desglose en Mi semana', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  let employeeContext;
  try {
    const platform = await helpers.loginPlatform(ctx);
    const created = await helpers.createCompany(platform, {
      slug: 'jornada-e2e',
      name: 'Jornada E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, created);
    const site = await helpers.createSite(admin, { name: 'Planta E2E' });
    const employee = await helpers.createEmployee(admin, {
      code: '101',
      name: 'Ana Jornada',
      role: 'Operaciones',
      phone: '5511111111'
    });

    const inMoment = helpers.localDateTime(ctx.clock.now - 26 * 3600000, helpers.DEFAULT_TZ);
    const outMoment = helpers.localDateTime(ctx.clock.now - 16 * 3600000, helpers.DEFAULT_TZ);
    const rangeEnd = time.addDateKey(inMoment.date, 1);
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

    await page.locator('[data-attendance-section="jornada"]').click();
    await expect(page.locator('#asistencia-jornada')).toBeVisible();
    await expect(page.locator('#workday-form')).toBeVisible();
    await expect(page.locator('#workday-scope option[value="site:' + site.id + '"]')).toHaveCount(1);
    await expect(page.locator('#workday-scope option[value="employee:' + employee.id + '"]')).toHaveCount(1);
    await page.locator('#workday-daily-hours').fill('6');
    await page.locator('#workday-weekly-hours').fill('30');
    await page.locator('#workday-double-hours').fill('9');
    await page.locator('#workday-warning-hours').fill('2');
    const workdaySaved = page.waitForResponse((response) =>
      response.url().includes('/api/admin/workday-policy') && response.request().method() === 'PATCH');
    await page.locator('#workday-save').click();
    await workdaySaved;
    await expect(page.locator('#workday-form')).toBeVisible();

    await page.locator('[data-attendance-section="descansos"]').click();
    await expect(page.locator('#add-break-btn')).toBeVisible();
    await page.locator('#add-break-btn').click();
    await expect(page.locator('#break-dialog')).toBeVisible();
    await page.locator('#break-employee').selectOption(String(employee.id));
    await page.locator('#break-date').fill(inMoment.date);
    await page.locator('#break-start').fill('14:00');
    await page.locator('#break-end').fill('15:00');
    await page.locator('#break-kind').selectOption('meal');
    await page.locator('#break-note').fill('Comida E2E');
    await page.locator('#break-save').click();
    await expect(page.locator('#break-dialog')).toBeHidden();
    await expect(page.locator('#records-table')).toContainText('Comida');
    await expect(page.locator('#records-table')).toContainText('60 min');
    await expect(page.locator('#records-table')).toContainText('Comida E2E');

    await page.locator('[data-attendance-section="incidencias"]').click();
    await expect(page.locator('#add-incident-btn')).toBeVisible();
    await page.locator('#add-incident-btn').click();
    await expect(page.locator('#incident-dialog')).toBeVisible();
    await page.locator('#incident-employee').selectOption(String(employee.id));
    await page.locator('#incident-start-date').fill(inMoment.date);
    await page.locator('#incident-end-date').fill(rangeEnd);
    await page.locator('#incident-type').selectOption('__other__');
    await expect(page.locator('#incident-type-name-field')).toBeVisible();
    await page.locator('#incident-type-name').fill('Permiso especial');
    await page.locator('#incident-reason').fill('Cita médica');
    await page.locator('#incident-evidence').fill('Justificante 123');
    await page.locator('#incident-save').click();
    await expect(page.locator('#incident-dialog')).toBeHidden();
    await expect(page.locator('#records-table')).toContainText('Permiso especial');
    await expect(page.locator('#records-table')).toContainText('Cita médica');
    await expect(page.locator('#records-table')).toContainText('Justificante 123');
    await expect(page.locator('#records-table')).toContainText('11 mar');

    await page.locator('[data-attendance-section="semana"]').click();
    await page.locator('[data-tab="pairs"]').click();
    await expect(page.locator('#records-table')).toContainText('Ordinarias');
    await expect(page.locator('#records-table')).toContainText('Doble 3 h');
    await expect(page.locator('#records-table')).toContainText('60 min');
    await expect(page.locator('#records-table')).toContainText('Advertencias de jornada');
    await expect(page.locator('#records-table')).toContainText('límite diario configurado');
    await expect(page.locator('#stat-total-caption')).toContainText('6 h ordinarias');
    await expect(page.locator('#stat-total-caption')).toContainText('3 h extra');
    await expect(page.locator('#stat-total-caption')).toContainText('1 h descanso');

    employeeContext = await page.context().browser().newContext();
    const employeePage = await employeeContext.newPage();
    await employeePage.goto(base + '/');
    await employeePage.locator('#code').fill('101');
    await employeePage.locator('#pin').fill('1234');
    await employeePage.locator('#login-submit').click();
    await expect(employeePage).toHaveURL(/\/app\.html$/);
    await employeePage.locator('.nav-item[data-view="semana"]').click();
    await expect(employeePage.locator('#week-table')).toContainText('Ordinarias');
    await expect(employeePage.locator('#week-table')).toContainText('Doble 3 h');
    await expect(employeePage.locator('#week-table')).toContainText('60 min');
    await expect(employeePage.locator('#week-table')).toContainText('Permiso especial');
    await expect(employeePage.locator('#week-table')).toContainText('Cita médica');
    await expect(employeePage.locator('#week-table')).toContainText('Justificante 123');
    await expect(employeePage.locator('#week-table')).toContainText('11 mar');
    await expect(employeePage.locator('#stat-total-caption')).toContainText('6 h ordinarias');
    await expect(employeePage.locator('#stat-total')).toHaveText('9 h');
    await expect(employeePage.locator('#week-table')).toContainText('Advertencias de jornada');

    await employeePage.locator('#accept-btn').click();
    await expect(employeePage.locator('#accept-title')).toContainText('Reporte aceptado');
  } finally {
    if (employeeContext) await employeeContext.close();
    await ctx.close();
  }
});
