'use strict';

const { test, expect } = require('@playwright/test');

const username = process.env.PLATFORM_ADMIN_USERNAME || 'superadmin';
const password = process.env.PLATFORM_ADMIN_PASSWORD;

test('plataforma: inicia sesión y crea una empresa', async ({ page }) => {
  const slug = 'e2e-' + Date.now().toString(36).slice(-8);

  await page.goto('/');
  await expect(page.locator('#platform-login-form')).toBeVisible();
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.locator('#platform-login-submit').click();
  await expect(page.locator('#new-company-btn')).toBeVisible();

  await page.locator('#manual-btn').click();
  await expect(page.locator('#manual-dialog')).toBeVisible();
  await expect(page.locator('#manual-content h1')).toContainText('Manual de usuario para superadministración');
  await expect(page.locator('#manual-dialog a.btn')).toHaveAttribute('href', '/assets/platform-manual.md');
  await page.locator('#manual-dialog button[data-close]').click();
  await expect(page.locator('#manual-dialog')).toBeHidden();

  await page.locator('#new-company-btn').click();
  await expect(page.locator('#create-company-dialog')).toBeVisible();
  await page.locator('#company-name').fill('Empresa E2E');
  await page.locator('#company-slug').fill(slug);
  await page.locator('#company-timezone').fill('America/Mexico_City');
  await page.locator('#company-country').fill('MX');
  await page.locator('#company-admin-username').fill('admin');
  await page.locator('#company-admin-email').fill('admin@e2e.mx');
  await page.locator('#company-admin-password').fill('E2eEmpresa-2026!');
  await page.locator('#company-legal-name').fill('Empresa E2E, S.A. de C.V.');
  await page.locator('#company-rfc').fill('EDU010101AB1');
  await page.locator('#company-legal-representative').fill('Representante Legal E2E');
  await page.locator('#company-legal-address').fill('Av. Reforma 1, Ciudad de México');
  await page.locator('#company-privacy-contact-name').fill('Área de Privacidad');
  await page.locator('#company-privacy-email').fill('privacidad@e2e.mx');
  await page.locator('#company-arco-contact').fill('Tel. 55 5555 5555');
  await page.locator('#create-company-submit').click();

  await expect(page.locator('#credentials-dialog')).toBeVisible();
  await expect(page.locator('#credentials-url')).toContainText(slug);
  await page.locator('#credentials-close').click();
  await expect(page.locator('#companies-body')).toContainText('Empresa E2E');

  const companyRow = page.locator('#companies-body tr', { hasText: slug });
  await expect(companyRow).toContainText(slug);
  await companyRow.locator('button[data-action="admins"]').click();
  await expect(page.locator('#company-admins-dialog')).toBeVisible();
  await expect(page.locator('#company-admins-body')).toContainText('admin@e2e.mx');

  await page.locator('#company-admins-body button[data-action="email"]').click();
  await expect(page.locator('#company-admin-email-dialog')).toBeVisible();
  await page.locator('#company-admin-edit-email').fill('admin.actualizado@e2e.mx');
  await page.locator('#company-admin-email-submit').click();
  await expect(page.locator('#company-admin-email-dialog')).toBeHidden();
  await expect(page.locator('#company-admins-body')).toContainText('admin.actualizado@e2e.mx');
});

test('plataforma: rechaza credenciales incorrectas', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#platform-login-form')).toBeVisible();
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill('Credencial-que-no-existe-2026!');
  await page.locator('#platform-login-submit').click();
  await expect(page.locator('#platform-login-error')).toBeVisible();
  await expect(page.locator('#platform-login-error')).toContainText('incorrectos');
  await expect(page.locator('#app-view')).toBeHidden();
});
