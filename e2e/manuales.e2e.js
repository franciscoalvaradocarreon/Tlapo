'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');

test('manuales: administración y empleado abren su guía desde la barra lateral', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  let employeeContext;
  try {
    const platform = await helpers.loginPlatform(ctx);
    const company = await helpers.createCompany(platform, {
      slug: 'manuales-e2e',
      name: 'Manuales E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, company);
    await helpers.createEmployee(admin, { code: '101', name: 'Ana Manual', role: 'Operaciones', phone: '5511111111' });

    const base = 'http://' + helpers.tenantHost(company.company.slug) + ':' + ctx.port;
    await page.goto(base + '/');
    await page.locator('#tab-admin').click();
    await page.locator('#username').fill(company.adminUsername);
    await page.locator('#password').fill(company.adminPassword);
    await page.locator('#login-submit').click();
    await expect(page).toHaveURL(/\/admin\.html$/);
    await expect(page.locator('#app-root')).toBeVisible();

    await page.locator('#manual-btn').click();
    await expect(page.locator('#manual-dialog')).toBeVisible();
    await expect(page.locator('#manual-content')).toContainText('Manual de usuario para administración de empresa');
    await expect(page.locator('#manual-content')).toContainText('Asistencia → Jornada');
    await expect(page.locator('#manual-content')).toContainText('Asistencia → Turnos');
    await page.locator('#manual-dialog [data-close]').click();
    await expect(page.locator('#manual-dialog')).toBeHidden();

    employeeContext = await page.context().browser().newContext();
    const employeePage = await employeeContext.newPage();
    await employeePage.goto(base + '/');
    await employeePage.locator('#code').fill('101');
    await employeePage.locator('#pin').fill('1234');
    await employeePage.locator('#login-submit').click();
    await expect(employeePage).toHaveURL(/\/app\.html$/);
    await employeePage.locator('#manual-btn').click();
    await expect(employeePage.locator('#manual-dialog')).toBeVisible();
    await expect(employeePage.locator('#manual-content')).toContainText('Manual de usuario para empleados');
    await expect(employeePage.locator('#manual-content')).toContainText('Expediente formal');
    await employeePage.locator('#manual-dialog [data-close]').click();
    await expect(employeePage.locator('#manual-dialog')).toBeHidden();
  } finally {
    if (employeeContext) await employeeContext.close();
    await ctx.close();
  }
});
