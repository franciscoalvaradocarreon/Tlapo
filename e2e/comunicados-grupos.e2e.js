'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');

async function linkTelegram(ctx, companyId, employeeId, chatId) {
  await ctx.app.db.prepare(
    'INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)'
  ).run(companyId, chatId, employeeId, ctx.clock.now);
}

test('comunicados: submenú Enviar/Grupos, creación de grupo y destinatarios filtrados', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  try {
    const platform = await helpers.loginPlatform(ctx);
    const company = await helpers.createCompany(platform, {
      slug: 'comunicados-grupos-e2e',
      name: 'Comunicados Grupos E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, company);
    const ana = await helpers.createEmployee(admin, { code: '101', name: 'Ana Operaciones', role: 'Operaciones', phone: '5511111111' });
    const beto = await helpers.createEmployee(admin, { code: '102', name: 'Beto Operaciones', role: 'Operaciones', phone: '5511111112' });
    const carla = await helpers.createEmployee(admin, { code: '103', name: 'Carla Oficinas', role: 'Oficinas', phone: '5511111113' });
    await linkTelegram(ctx, company.company.id, ana.id, '7101');
    await linkTelegram(ctx, company.company.id, beto.id, '7102');
    await linkTelegram(ctx, company.company.id, carla.id, '7103');

    const base = 'http://' + helpers.tenantHost(company.company.slug) + ':' + ctx.port;
    await page.goto(base + '/');
    await expect(page.locator('#login-form')).toBeVisible();
    await page.locator('#tab-admin').click();
    await page.locator('#username').fill(company.adminUsername);
    await page.locator('#password').fill(company.adminPassword);
    await page.locator('#login-submit').click();
    await expect(page).toHaveURL(/\/admin\.html$/);
    await expect(page.locator('#app-root')).toBeVisible();

    await page.locator('#nav-comunicados-toggle').click();
    await expect(page.locator('#comunicados-send-panel')).toBeVisible();
    await expect(page.locator('#nav-comunicados-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-communications-section="enviar"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#broadcast-audience')).toContainText('3 de 3 empleados activos');

    await page.locator('[data-communications-section="grupos"]').click();
    await expect(page.locator('#comunicados-groups-panel')).toBeVisible();
    await page.locator('#add-group-btn').click();
    await expect(page.locator('#group-dialog')).toBeVisible();
    await page.locator('#group-name').fill('Operaciones');
    await expect(page.locator('#group-available-count')).toHaveText('3');
    await page.locator('#group-search').fill('beto');
    await expect(page.locator('#group-available')).toContainText('Beto Operaciones');
    await expect(page.locator('#group-available')).not.toContainText('Ana Operaciones');
    await page.locator('#group-available [data-group-employee="' + beto.id + '"]').dblclick();
    await expect(page.locator('#group-selected-count')).toHaveText('1');
    await page.locator('#group-search').fill('');
    await page.locator('#group-available [data-group-employee="' + ana.id + '"]').click();
    await expect(page.locator('#group-transfer-status')).toHaveText('1 seleccionado');
    await page.locator('#group-add-selected').click();
    await expect(page.locator('#group-selected-count')).toHaveText('2');
    await expect(page.locator('#group-members-count')).toHaveText('2 empleados en el grupo');
    await expect(page.locator('#group-selected')).toContainText('Ana Operaciones');
    await expect(page.locator('#group-selected')).toContainText('Beto Operaciones');
    await page.locator('#group-selected-search').fill('beto');
    await expect(page.locator('#group-selected')).toContainText('Beto Operaciones');
    await expect(page.locator('#group-selected')).not.toContainText('Ana Operaciones');
    await expect(page.locator('#group-selected-count')).toHaveText('1 de 2');
    await expect(page.locator('#group-remove-all')).toContainText('Quitar visibles');
    await page.locator('#group-remove-all').click();
    await expect(page.locator('#group-members-count')).toHaveText('1 empleado en el grupo');
    await page.locator('#group-selected-search').fill('');
    await expect(page.locator('#group-selected')).toContainText('Ana Operaciones');
    await expect(page.locator('#group-selected')).not.toContainText('Beto Operaciones');
    await page.locator('#group-available [data-group-employee="' + beto.id + '"]').click();
    await page.locator('#group-add-selected').click();
    await expect(page.locator('#group-selected-count')).toHaveText('2');
    await page.locator('#group-save').click();
    await expect(page.locator('#group-dialog')).toBeHidden();
    await expect(page.locator('#groups-table')).toContainText('Operaciones');
    await expect(page.locator('#groups-table tr', { hasText: 'Operaciones' })).toContainText('2');

    await page.locator('[data-communications-section="enviar"]').click();
    await expect(page.locator('#comunicados-send-panel')).toBeVisible();
    await page.locator('#broadcast-group').selectOption({ label: 'Operaciones (2 activos)' });
    await expect(page.locator('#broadcast-audience')).toContainText('2 de 2 empleados activos del grupo Operaciones');
  } finally {
    await ctx.close();
  }
});
