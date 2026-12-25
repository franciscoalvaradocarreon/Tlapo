'use strict';

const crypto = require('node:crypto');
const { test, expect } = require('@playwright/test');

const PLATFORM_USERNAME = process.env.PLATFORM_ADMIN_USERNAME || 'superadmin';
const PLATFORM_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD;
const BASE_DOMAIN = process.env.BASE_DOMAIN || 'localhost';
const E2E_BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3100';
const COMPANY_ADMIN_PASSWORD = 'E2eEmpresa-2026!';

function uniqueSlug(prefix) {
  return prefix + '-' + Date.now().toString(36).slice(-6) + crypto.randomBytes(2).toString('hex');
}

function tenantOrigin(slug) {
  const origin = new URL(E2E_BASE_URL);
  const port = origin.port ? ':' + origin.port : '';
  return origin.protocol + '//' + slug + '.' + BASE_DOMAIN + port;
}

async function platformLogin(page) {
  await page.goto('/');
  await expect(page.locator('#platform-login-form')).toBeVisible();
  await page.locator('#login-username').fill(PLATFORM_USERNAME);
  await page.locator('#login-password').fill(PLATFORM_PASSWORD);
  await page.locator('#platform-login-submit').click();
  await expect(page.locator('#new-company-btn')).toBeVisible();
}

async function createCompanyViaUi(page, data) {
  const slug = data.slug;
  const name = data.name || 'Empresa E2E';
  const legalName = data.legalName || 'Empresa E2E, S.A. de C.V.';
  const rfc = data.rfc || 'EDU010101AB1';
  const legalRepresentative = data.legalRepresentative || 'Representante Legal E2E';
  const legalAddress = data.legalAddress || 'Av. Reforma 1, Ciudad de México';
  const privacyContactName = data.privacyContactName || 'Área de Privacidad';
  const privacyEmail = data.privacyEmail || 'privacidad@e2e.mx';
  const arcoContact = data.arcoContact || 'Tel. 55 5555 5555';

  await page.locator('#new-company-btn').click();
  await expect(page.locator('#create-company-dialog')).toBeVisible();
  await page.locator('#company-name').fill(name);
  await page.locator('#company-slug').fill(slug);
  await page.locator('#company-timezone').fill('America/Mexico_City');
  await page.locator('#company-country').fill('MX');
  await page.locator('#company-admin-username').fill('admin');
  await page.locator('#company-admin-email').fill(data.adminEmail || 'admin@' + slug + '.e2e.mx');
  await page.locator('#company-admin-password').fill(COMPANY_ADMIN_PASSWORD);
  await page.locator('#company-legal-name').fill(legalName);
  await page.locator('#company-rfc').fill(rfc);
  await page.locator('#company-legal-representative').fill(legalRepresentative);
  await page.locator('#company-legal-address').fill(legalAddress);
  await page.locator('#company-privacy-contact-name').fill(privacyContactName);
  await page.locator('#company-privacy-email').fill(privacyEmail);
  await page.locator('#company-arco-contact').fill(arcoContact);
  await page.locator('#create-company-submit').click();

  await expect(page.locator('#credentials-dialog')).toBeVisible();
  await expect(page.locator('#credentials-url')).toContainText(slug);
  await page.locator('#credentials-close').click();
  await expect(page.locator('#credentials-dialog')).toBeHidden();

  const row = page.locator('#companies-body tr', { hasText: slug });
  await expect(row).toHaveCount(1);
  return row;
}

async function configureChannelsViaUi(page, row, slug) {
  await row.locator('button[data-action="channels"]').click();
  await expect(page.locator('#channels-dialog')).toBeVisible();
  await expect(page.locator('#channels-dialog')).toContainText(slug);

  await page.locator('#tg-token').fill('123456789:E2E-telegram-token');
  await page.locator('#tg-webhook-secret').fill('e2e-telegram-webhook-secret-' + slug);
  await page.locator('#tg-mode').selectOption('webhook');
  await page.locator('#tg-dryrun').check();
  await page.locator('#tg-save').click();
  await expect(page.locator('#tg-summary')).toHaveText('Activo');
  await expect(page.locator('#tg-status')).toContainText('Credenciales completas');

  await page.locator('#wa-verify-token').fill('e2e-verify-token');
  await page.locator('#wa-app-secret').fill('e2e-whatsapp-app-secret');
  await page.locator('#wa-access-token').fill('e2e-whatsapp-access-token');
  await page.locator('#wa-phone-number-id').fill('1234567890');
  await page.locator('#wa-dryrun').check();
  await page.locator('#wa-save').click();
  await expect(page.locator('#wa-summary')).toHaveText('Activo');
  await expect(page.locator('#wa-status')).toContainText('Credenciales completas');

  await page.locator('#channels-close').click();
  await expect(page.locator('#channels-dialog')).toBeHidden();
}

async function loginTenantAdmin(page, slug, expectedCompanyName) {
  await page.goto(tenantOrigin(slug) + '/');
  await expect(page.locator('#login-form')).toBeVisible();
  await expect(page.locator('[data-company-name]')).toHaveText(expectedCompanyName);
  await page.locator('#tab-admin').click();
  await expect(page.locator('#admin-fields')).toBeVisible();
  await page.locator('#username').fill('admin');
  await page.locator('#password').fill(COMPANY_ADMIN_PASSWORD);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(/\/admin\.html$/);
  await expect(page.locator('#app-root')).toBeVisible();
}

async function logoutTenantAdmin(page) {
  await page.locator('#logout-btn').click();
  await expect(page.locator('#login-form')).toBeVisible();
}

async function addEmployeeViaUi(page, employee) {
  await page.locator('.nav-item[data-view="empleados"]').click();
  await expect(page.locator('#view-empleados')).toBeVisible();
  await page.locator('#add-employee-btn').click();
  await expect(page.locator('#employee-dialog')).toBeVisible();
  await page.locator('#emp-code').fill(employee.code);
  await page.locator('#emp-pin').fill(employee.pin);
  await page.locator('#emp-name').fill(employee.name);
  await page.locator('#emp-role').fill(employee.role || 'Operaciones');
  await page.locator('#emp-save').click();
  await expect(page.locator('#employee-dialog')).toBeHidden();
  await expect(page.locator('#employees-table')).toContainText(employee.name);
  await expect(page.locator('#employees-table')).toContainText(employee.code);
}

async function loginTenantEmployee(page, slug, code, pin) {
  await page.goto(tenantOrigin(slug) + '/');
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#tab-employee').click();
  await expect(page.locator('#employee-fields')).toBeVisible();
  await page.locator('#code').fill(code);
  await page.locator('#pin').fill(pin);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(/\/app\.html$/);
  await expect(page.locator('#app-root')).toBeVisible();
}

test('multiempresa: onboarding, canales, alta de empleado, checada y aceptación', async ({ page, context }) => {
  test.setTimeout(120000);
  const slug = uniqueSlug('flujo');
  const companyName = 'Empresa E2E ' + slug.slice(-4);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 19.4326, longitude: -99.1332, accuracy: 15 });

  await platformLogin(page);
  let row = await createCompanyViaUi(page, { slug, name: companyName });
  await configureChannelsViaUi(page, row, slug);

  await loginTenantAdmin(page, slug, companyName);
  await addEmployeeViaUi(page, { code: '101', pin: '2468', name: 'Ana E2E', role: 'Operaciones' });

  await logoutTenantAdmin(page);
  await loginTenantEmployee(page, slug, '101', '2468');
  await expect(page.locator('#punch-btn')).toHaveText('Marcar entrada');

  await page.locator('#punch-btn').click();
  await expect(page.locator('#punch-btn')).toHaveText('Marcar salida', { timeout: 20000 });
  await expect(page.locator('#punch-btn')).toBeEnabled();
  await page.locator('#punch-btn').click();
  await expect(page.locator('#punch-btn')).toHaveText('Marcar entrada', { timeout: 20000 });
  await expect(page.locator('#punch-status')).toContainText('Última salida');

  await page.locator('.nav-item[data-view="semana"]').click();
  await expect(page.locator('#view-semana')).toBeVisible();
  await expect(page.locator('#accept-title')).toHaveText('Reporte pendiente de aceptar');
  await page.locator('#accept-btn').click();
  await expect(page.locator('#accept-title')).toHaveText('Reporte aceptado');
  await expect(page.locator('#accept-btn')).toBeHidden();
});

test('multiempresa: el mismo código y PIN no cruzan entre empresas', async ({ page }) => {
  test.setTimeout(120000);
  const slugA = uniqueSlug('aisla-a');
  const slugB = uniqueSlug('aisla-b');
  const nameA = 'Empresa E2E ' + slugA.slice(-4);
  const nameB = 'Empresa E2E ' + slugB.slice(-4);

  await platformLogin(page);
  await createCompanyViaUi(page, { slug: slugA, name: nameA, privacyEmail: 'privacidad@a.e2e.mx' });
  await createCompanyViaUi(page, { slug: slugB, name: nameB, privacyEmail: 'privacidad@b.e2e.mx' });

  await loginTenantAdmin(page, slugA, nameA);
  await addEmployeeViaUi(page, { code: '101', pin: '1111', name: 'Empleada de Empresa A' });
  await logoutTenantAdmin(page);

  await loginTenantEmployee(page, slugA, '101', '1111');
  await expect(page.locator('#employee-name')).toHaveText('Empleada de Empresa A');

  await page.goto(tenantOrigin(slugB) + '/');
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#tab-employee').click();
  await page.locator('#code').fill('101');
  await page.locator('#pin').fill('1111');
  await page.locator('#login-submit').click();
  await expect(page.locator('#login-error')).toContainText('incorrectos');
  await expect(page).toHaveURL(/\/$/);

  await page.goto(tenantOrigin(slugB) + '/');
  await loginTenantAdmin(page, slugB, nameB);
  await addEmployeeViaUi(page, { code: '101', pin: '2222', name: 'Empleado de Empresa B' });
  await logoutTenantAdmin(page);

  await loginTenantEmployee(page, slugB, '101', '2222');
  await expect(page.locator('#employee-name')).toHaveText('Empleado de Empresa B');
});
