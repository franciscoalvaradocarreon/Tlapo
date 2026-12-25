'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZkysAAAAASUVORK5CYII=';

test('comunicados: envía por Telegram a todos los empleados activos vinculados', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  try {
    const platform = await helpers.loginPlatform(ctx);
    const created = await helpers.createCompany(platform, {
      slug: 'comunicados-e2e',
      name: 'Comunicados E2E',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await helpers.loginCompanyAdmin(ctx, created);
    const ana = await helpers.createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const beto = await helpers.createEmployee(admin, { code: '102', name: 'Beto Díaz', phone: '5522222222' });
    await helpers.createEmployee(admin, { code: '103', name: 'Carla Sin Chat', phone: '5533333333' });
    await ctx.app.db.prepare(
      'INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)'
    ).run(created.company.id, '9001', ana.id, ctx.clock.now);
    await ctx.app.db.prepare(
      'INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)'
    ).run(created.company.id, '9002', beto.id, ctx.clock.now);
    await helpers.configureTelegram(platform, created.company.id, { dryRun: false });

    const base = 'http://' + helpers.tenantHost(created.company.slug) + ':' + ctx.port;
    await page.goto(base + '/');
    await expect(page.locator('#login-form')).toBeVisible();
    await page.locator('#tab-admin').click();
    await page.locator('#username').fill(created.adminUsername);
    await page.locator('#password').fill(created.adminPassword);
    await page.locator('#login-submit').click();
    await expect(page).toHaveURL(/\/admin\.html$/);
    await expect(page.locator('#app-root')).toBeVisible();

    await page.locator('.nav-item[data-view="comunicados"]').click();
    await expect(page.locator('#view-comunicados')).toBeVisible();
    await expect(page.locator('#broadcast-audience')).toContainText('2 de 3 empleados activos con Telegram vinculado');
    await expect(page.locator('#broadcast-submit')).toBeEnabled();

    const baseMessage = 'Reunión general mañana a las 9:00 ';
    const message = 'Reunión general mañana a las 9:00 📅';
    await page.locator('#broadcast-message').fill(baseMessage);
    await page.locator('#broadcast-message').press('End');
    await page.locator('#broadcast-emojis [data-emoji="📅"]').click();
    await expect(page.locator('#broadcast-message')).toHaveValue(message);
    await expect(page.locator('#broadcast-count')).toHaveText(message.length + ' / 3000');

    const imageFile = {
      name: 'aviso.png',
      mimeType: 'image/png',
      buffer: Buffer.from(TINY_PNG_BASE64, 'base64')
    };
    await page.locator('#broadcast-image').setInputFiles(imageFile);
    await expect(page.locator('#broadcast-image-preview')).toBeVisible();
    await expect(page.locator('#broadcast-image-name')).toContainText('aviso.png');
    await expect(page.locator('#broadcast-count')).toHaveText(message.length + ' / 1024');
    await page.locator('#broadcast-image-remove').click();
    await expect(page.locator('#broadcast-image-preview')).toBeHidden();
    await expect(page.locator('#broadcast-count')).toHaveText(message.length + ' / 3000');
    await page.locator('#broadcast-image').setInputFiles(imageFile);
    await expect(page.locator('#broadcast-image-preview')).toBeVisible();

    await page.locator('#broadcast-submit').click();
    await expect(page.locator('#broadcast-confirm-dialog')).toBeVisible();
    await expect(page.locator('#broadcast-confirm-sub')).toContainText('2 empleados activos');
    await expect(page.locator('#broadcast-confirm-preview')).toHaveText(message);
    await expect(page.locator('#broadcast-confirm-image')).toBeVisible();
    await expect(page.locator('#broadcast-confirm-image')).toHaveAttribute('src', /^data:image\/png;base64,/);
    await page.locator('#broadcast-confirm-send').click();
    await expect(page.locator('#broadcast-confirm-dialog')).toBeHidden();
    await expect(page.locator('#broadcast-message')).toHaveValue('');
    await expect(page.locator('#broadcast-image-preview')).toBeHidden();
    await expect(page.locator('#broadcast-image')).toHaveValue('');
    await expect.poll(() => ctx.telegramSent.length).toBe(2);
    expect(ctx.telegramSent.map((item) => String(item.chatId)).sort()).toEqual(['9001', '9002']);
    for (const item of ctx.telegramSent) {
      expect(item.text).toBe(message);
      expect(item.photo).toBeTruthy();
      expect(item.photo.mime).toBe('image/png');
      expect(item.photo.name).toBe('comunicado.png');
      expect(Buffer.compare(item.photo.buffer, Buffer.from(TINY_PNG_BASE64, 'base64'))).toBe(0);
    }

    const audit = await ctx.app.db.prepare(
      "SELECT details FROM audit_log WHERE company_id = ? AND action = 'telegram.broadcast'"
    ).get(created.company.id);
    expect(audit).toBeTruthy();
    const auditDetails = typeof audit.details === 'string' ? JSON.parse(audit.details) : audit.details;
    expect(auditDetails.withImage).toBe(true);
    expect(auditDetails.imageBytes).toBe(Buffer.from(TINY_PNG_BASE64, 'base64').length);

    await page.locator('.nav-item[data-view="bitacora"]').click();
    await expect(page.locator('#audit-table')).toContainText('Comunicado enviado por Telegram');
    await page.locator('#integrity-verify-btn').click();
    await expect(page.locator('#integrity-result')).toBeVisible();
    await expect(page.locator('#integrity-result')).toContainText('Bitácora íntegra.');
    await expect(page.locator('#integrity-result')).toContainText('Sello actual:');

    const weekData = await page.evaluate(async () => {
      const response = await fetch('/api/admin/week');
      return response.json();
    });
    const report = weekData.employees.find((item) => item.employee.code === '101');
    expect(report).toBeTruthy();
    await expect(page.locator('#report-integrity-employee option')).toHaveCount(3);
    await page.locator('#report-integrity-employee').selectOption(String(report.employee.id));
    await page.locator('#report-integrity-week').fill(weekData.weekStart);
    await page.locator('#report-integrity-hash').fill(report.hash);
    await page.locator('#report-integrity-submit').click();
    await expect(page.locator('#report-integrity-result')).toBeVisible();
    await expect(page.locator('#report-integrity-result')).toContainText('El hash coincide con el reporte actual');
  } finally {
    await ctx.close();
  }
});
