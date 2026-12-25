'use strict';

process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

const { test, expect } = require('@playwright/test');
const helpers = require('../tests/helpers');
const brandColor = require('../public/assets/brand-color.js');

test('marca: color por empresa se edita en plataforma y se aplica en el acceso y administración', async ({ page }) => {
  test.setTimeout(120000);
  const ctx = await helpers.startApp();
  try {
    const platform = await helpers.loginPlatform(ctx);
    const company = await helpers.createCompany(platform, {
      slug: 'brand-e2e',
      name: 'Brand E2E',
      adminPassword: 'EmpresaDemo2026!'
    });

    await page.goto('http://' + helpers.BASE_DOMAIN + ':' + ctx.port + '/');
    await expect(page.locator('#platform-login-form')).toBeVisible();
    await page.locator('#login-username').fill(helpers.PLATFORM_USERNAME);
    await page.locator('#login-password').fill(helpers.PLATFORM_PASSWORD);
    await page.locator('#platform-login-submit').click();
    await expect(page.locator('#new-company-btn')).toBeVisible();

    const row = page.locator('#companies-body tr', { hasText: company.company.slug });
    await row.locator('button[data-action="edit"]').click();
    await expect(page.locator('#edit-company-dialog')).toBeVisible();
    await page.locator('#edit-company-brand-color').fill('#1f5f8b');
    await expect(page.locator('#edit-company-brand-color-picker')).toHaveValue('#1f5f8b');
    await page.locator('#edit-company-submit').click();
    await expect(page.locator('#edit-company-dialog')).toBeHidden();

    const base = 'http://' + helpers.tenantHost(company.company.slug) + ':' + ctx.port;
    await page.goto(base + '/');
    await expect(page.locator('[data-company-brand]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => ({
      brand: document.documentElement.getAttribute('data-company-brand-color'),
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
    }))).toEqual({ brand: '#1f5f8b', accent: '#1f5f8b' });

    await page.locator('#tab-admin').click();
    await page.locator('#username').fill(company.adminUsername);
    await page.locator('#password').fill(company.adminPassword);
    await page.locator('#login-submit').click();
    await expect(page).toHaveURL(/\/admin\.html$/);
    await expect.poll(() => page.evaluate(() => ({
      brand: document.documentElement.getAttribute('data-company-brand-color'),
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
    }))).toEqual({ brand: '#1f5f8b', accent: '#1f5f8b' });

    const dark = brandColor.palette('#1f5f8b', 'dark');
    await page.evaluate(() => window.RC.theme.set('dark'));
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()))
      .toBe(dark['--accent']);
  } finally {
    await ctx.close();
  }
});
