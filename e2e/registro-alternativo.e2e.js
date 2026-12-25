'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');

test('registro alternativo: captura y regularización desde Administración', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  try {
    const platform = await helpers.loginPlatform(ctx);
    const created = await helpers.createCompany(platform, {
      slug: 'alt-e2e',
      name: 'Alternativo E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, created);
    const employee = await helpers.createEmployee(admin, {
      code: '101',
      name: 'Ana Ruiz',
      role: 'Operaciones',
      phone: '5511111111'
    });

    const base = 'http://' + helpers.tenantHost(created.company.slug) + ':' + ctx.port;
    await page.goto(base + '/');
    await expect(page.locator('#login-form')).toBeVisible();
    await page.locator('#tab-admin').click();
    await page.locator('#username').fill(created.adminUsername);
    await page.locator('#password').fill(created.adminPassword);
    await page.locator('#login-submit').click();
    await expect(page).toHaveURL(/\/admin\.html$/);
    await expect(page.locator('#app-root')).toBeVisible();

    await page.locator('#add-punch-btn').click();
    await expect(page.locator('#punch-dialog')).toBeVisible();
    await page.locator('#manual-employee').selectOption(String(employee.id));
    await page.locator('#manual-kind').selectOption('in');
    await page.locator('#manual-reason').fill('Falla de energía en la planta');
    await page.locator('#manual-alternative').check();
    await expect(page.locator('#manual-alternative-fields')).toBeVisible();
    await page.locator('#manual-responsible').fill('María Supervisora');
    await page.locator('#manual-evidence').fill('Reporte de falla folio 123');
    await page.locator('#manual-save').click();
    await expect(page.locator('#punch-dialog')).toBeHidden();

    await page.locator('[data-tab="punches"]').click();
    await expect(page.locator('#records-table')).toContainText('Registro alternativo');
    await expect(page.locator('#records-table')).toContainText('Pendiente');
    await expect(page.locator('#records-table')).toContainText('Reporte de falla folio 123');
    await expect(page.locator('#records-table')).toContainText('María Supervisora');

    await page.locator('#records-table [data-regularize]').click();
    await expect(page.locator('#regularize-dialog')).toBeVisible();
    await expect(page.locator('#regularize-summary')).toContainText('Ana Ruiz');
    await expect(page.locator('#regularize-details')).toContainText('Reporte de falla folio 123');
    await page.locator('#regularize-note').fill('Sistema restablecido; se verificó con el reporte de asistencia.');
    await page.locator('#regularize-save').click();
    await expect(page.locator('#regularize-dialog')).toBeHidden();
    await expect(page.locator('#records-table')).toContainText('Regularizado');
    await expect(page.locator('#records-table')).not.toContainText('Pendiente');

    await page.locator('.nav-item[data-view="bitacora"]').click();
    await expect(page.locator('#audit-table')).toContainText('Registro alternativo capturado');
    await expect(page.locator('#audit-table')).toContainText('Registro alternativo regularizado');
  } finally {
    await ctx.close();
  }
});
