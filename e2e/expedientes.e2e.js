'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');

test('expedientes: descarga administrativa por empleado y mes, y descarga propia del empleado', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  let employeeContext;
  try {
    const platform = await helpers.loginPlatform(ctx);
    const company = await helpers.createCompany(platform, {
      slug: 'expedientes-e2e',
      name: 'Expedientes E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, company);
    const employee = await helpers.createEmployee(admin, { code: '101', name: 'Ana Expediente', role: 'Operaciones', phone: '5511111111' });

    const inMoment = helpers.localDateTime(ctx.clock.now - 50 * 3600000, helpers.DEFAULT_TZ);
    const outMoment = helpers.localDateTime(ctx.clock.now - 41 * 3600000, helpers.DEFAULT_TZ);
    let response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'in', date: inMoment.date, time: inMoment.time, reason: 'Entrada expediente'
    });
    expect(response.status).toBe(201);
    response = await admin.post('/api/admin/punches', {
      employeeId: employee.id, kind: 'out', date: outMoment.date, time: outMoment.time, reason: 'Salida expediente'
    });
    expect(response.status).toBe(201);

    const base = 'http://' + helpers.tenantHost(company.company.slug) + ':' + ctx.port;
    await page.goto(base + '/');
    await expect(page.locator('#login-form')).toBeVisible();
    await page.locator('#tab-admin').click();
    await page.locator('#username').fill(company.adminUsername);
    await page.locator('#password').fill(company.adminPassword);
    await page.locator('#login-submit').click();
    await expect(page).toHaveURL(/\/admin\.html$/);
    await expect(page.locator('#app-root')).toBeVisible();

    await page.locator('#nav-compliance-toggle').click();
    await expect(page.locator('#view-cumplimiento')).toBeVisible();
    await page.locator('[data-compliance-section="expedientes"]').click();
    await expect(page.locator('#compliance-expedientes-panel')).toBeVisible();
    await expect(page.locator('#cumplimiento-title')).toHaveText('Expedientes formales');
    await page.locator('#formal-export-employee').selectOption(String(employee.id));
    await page.locator('#formal-export-period').selectOption('month');
    await page.locator('#formal-export-date').fill('2026-03-11');
    await expect(page.locator('#formal-export-pdf')).toHaveAttribute('href', /\/api\/admin\/export\/formal\?format=pdf&period=month&date=2026-03-11&employeeId=/);
    await expect(page.locator('#formal-export-json')).toHaveAttribute('href', /format=json&period=month/);

    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#formal-export-json').click()
    ]);
    expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/);
    const exported = JSON.parse(fs.readFileSync(await jsonDownload.path(), 'utf8'));
    expect(exported.format).toBe('tlapo.expediente-jornada');
    expect(exported.employees.length).toBe(1);
    expect(exported.employees[0].name).toBe('Ana Expediente');
    expect(exported.employees[0].journeys.length).toBe(1);
    expect(exported.integrity.algorithm).toBe('sha256');
    expect(exported.integrity.hash).toMatch(/^[a-f0-9]{64}$/);

    employeeContext = await page.context().browser().newContext();
    const employeePage = await employeeContext.newPage();
    await employeePage.goto(base + '/');
    await employeePage.locator('#code').fill('101');
    await employeePage.locator('#pin').fill('1234');
    await employeePage.locator('#login-submit').click();
    await expect(employeePage).toHaveURL(/\/app\.html$/);
    await employeePage.locator('.nav-item[data-view="semana"]').click();
    await expect(employeePage.locator('#view-semana')).toBeVisible();
    await employeePage.locator('#employee-export-period').selectOption('month');
    await employeePage.locator('#employee-export-date').fill('2026-03-11');
    await expect(employeePage.locator('#employee-export-pdf')).toHaveAttribute('href', /\/api\/me\/export\/formal\?format=pdf&period=month&date=2026-03-11$/);
    const [employeeJsonDownload] = await Promise.all([
      employeePage.waitForEvent('download'),
      employeePage.locator('#employee-export-json').click()
    ]);
    const employeeDocument = JSON.parse(fs.readFileSync(await employeeJsonDownload.path(), 'utf8'));
    expect(employeeDocument.generatedBy.role).toBe('employee');
    expect(employeeDocument.employees.length).toBe(1);
    expect(employeeDocument.employees[0].id).toBe(employee.id);
    const [pdfDownload] = await Promise.all([
      employeePage.waitForEvent('download'),
      employeePage.locator('#employee-export-pdf').click()
    ]);
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/);
    const pdfBuffer = fs.readFileSync(await pdfDownload.path());
    expect(pdfBuffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdfBuffer.toString('latin1')).toContain(employeeDocument.integrity.hash);
  } finally {
    if (employeeContext) await employeeContext.close();
    await ctx.close();
  }
});
