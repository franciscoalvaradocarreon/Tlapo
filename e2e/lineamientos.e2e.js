'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');

test('lineamientos: publicar versión, acuse del empleado y nuevo acuse al cambiar de versión', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  let employeeContext;
  try {
    const platform = await helpers.loginPlatform(ctx);
    const company = await helpers.createCompany(platform, {
      slug: 'lineamientos-e2e',
      name: 'Lineamientos E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, company);
    await helpers.createEmployee(admin, { code: '101', name: 'Ana Lineamientos', role: 'Operaciones', phone: '5511111111' });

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
    await expect(page.locator('#guideline-current-meta')).toContainText('No hay una versión publicada');
    await expect(page.locator('#export-guideline-acceptances')).toBeHidden();

    async function createAndPublish(label, body) {
      await page.locator('#add-guideline-btn').click();
      await expect(page.locator('#guideline-dialog')).toBeVisible();
      await page.locator('#guideline-version-label').fill(label);
      await page.locator('#guideline-body').fill(body);
      await page.locator('#guideline-save').click();
      await expect(page.locator('#guideline-dialog')).toBeHidden();
      const row = page.locator('#guideline-versions-table tr', { hasText: label });
      await expect(row).toContainText('Borrador');
      await row.locator('[data-publish-guideline]').click();
      await expect(page.locator('#guideline-publish-dialog')).toBeVisible();
      await page.locator('#guideline-approved-by').fill('María López, Jefa de RH');
      await page.locator('#guideline-approval-reference').fill('Acta 12/2026 del comité laboral');
      await page.locator('#guideline-approval-confirm').check();
      await page.locator('#guideline-publish-confirm').click();
      await expect(page.locator('#guideline-publish-dialog')).toBeHidden();
      await expect(page.locator('#guideline-current-meta')).toContainText('Versión ' + label);
      await expect(page.locator('#export-guideline-acceptances')).toBeVisible();
    }

    await createAndPublish('1.0', 'Versión 1.0. Lee y acusa estos lineamientos de registro electrónico de jornada.');
    await expect(page.locator('#guideline-current-content')).toContainText('Versión 1.0');
    await expect(page.locator('#guideline-acceptances-sub')).toContainText('0 de 1 empleados activos al día');
    await expect(page.locator('#guideline-acceptances-table')).toContainText('Pendiente');
    await expect(page.locator('#guideline-acceptances-table')).toContainText('Ana Lineamientos');

    employeeContext = await page.context().browser().newContext();
    const employeePage = await employeeContext.newPage();
    await employeePage.goto(base + '/');
    await employeePage.locator('#code').fill('101');
    await employeePage.locator('#pin').fill('1234');
    await employeePage.locator('#login-submit').click();
    await expect(employeePage).toHaveURL(/\/app\.html$/);
    await expect(employeePage.locator('#guideline-accept-banner')).toBeVisible();
    await expect(employeePage.locator('#guideline-banner-sub')).toContainText('1.0');
    await employeePage.locator('#guideline-banner-btn').click();
    await expect(employeePage.locator('#view-lineamientos')).toBeVisible();
    await expect(employeePage.locator('#employee-guideline-body')).toContainText('Versión 1.0');
    await employeePage.locator('#employee-guideline-accept').click();
    await expect(employeePage.locator('#employee-guideline-content')).toContainText('Acuse registrado');
    await expect(employeePage.locator('#employee-guideline-accept')).toHaveCount(0);
    await expect(employeePage.locator('#guideline-accept-banner')).toBeHidden();
    await expect(employeePage.locator('#employee-guideline-content')).toContainText('1.0');

    await page.reload();
    await expect(page.locator('#app-root')).toBeVisible();
    await page.locator('#nav-compliance-toggle').click();
    await expect(page.locator('#view-cumplimiento')).toBeVisible();
    await expect(page.locator('#guideline-acceptances-sub')).toContainText('1 de 1 empleados activos al día');
    await expect(page.locator('#guideline-acceptances-table')).toContainText('Al día');

    await createAndPublish('2.0', 'Versión 2.0. Nuevos lineamientos que reemplazan la versión anterior para el personal.');
    await expect(page.locator('#guideline-acceptances-sub')).toContainText('0 de 1 empleados activos al día');
    await expect(page.locator('#guideline-acceptances-sub')).toContainText('1 con versión anterior');
    await expect(page.locator('#guideline-acceptances-table')).toContainText('Versión anterior');

    await employeePage.reload();
    await expect(employeePage.locator('#app-root')).toBeVisible();
    await expect(employeePage.locator('#guideline-accept-banner')).toBeVisible();
    await expect(employeePage.locator('#guideline-banner-sub')).toContainText('2.0');
    await employeePage.locator('#guideline-banner-btn').click();
    await expect(employeePage.locator('#employee-guideline-body')).toContainText('Versión 2.0');
    await employeePage.locator('#employee-guideline-accept').click();
    await expect(employeePage.locator('#employee-guideline-content')).toContainText('Acuse registrado');
    await expect(employeePage.locator('#employee-guideline-content')).toContainText('Historial de acuses');
    await expect(employeePage.locator('#employee-guideline-content')).toContainText('1.0');
    await expect(employeePage.locator('#employee-guideline-content')).toContainText('2.0');
  } finally {
    if (employeeContext) await employeeContext.close();
    await ctx.close();
  }
});
