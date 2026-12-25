'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startApp,
  loginPlatform,
  createCompany,
  companyPayload,
  tenantHost
} = require('./helpers');

test('marca: color por empresa, validación, auditoría y sesión', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);

    let response = await platform.post('/api/platform/companies', companyPayload({
      slug: 'brand-malo',
      name: 'Brand malo',
      brandColor: 'azul'
    }));
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_color');

    const alfa = await createCompany(platform, {
      slug: 'brand-alfa',
      name: 'Brand Alfa',
      brandColor: '#1F5F8B'
    });
    assert.equal(alfa.company.brandColor, '#1f5f8b');

    const beta = await createCompany(platform, {
      slug: 'brand-beta',
      name: 'Brand Beta',
      brandColor: '#7a3e9d'
    });
    assert.equal(beta.company.brandColor, '#7a3e9d');

    const alfaClient = ctx.client(tenantHost('brand-alfa'));
    response = await alfaClient.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.company.brandColor, '#1f5f8b');
    response = await alfaClient.get('/api/kiosk/branding');
    assert.equal(response.status, 200);
    assert.equal(response.data.brandColor, '#1f5f8b');
    assert.equal(response.data.name, 'Brand Alfa');

    const betaClient = ctx.client(tenantHost('brand-beta'));
    response = await betaClient.get('/api/auth/me');
    assert.equal(response.data.company.brandColor, '#7a3e9d');

    response = await platform.get('/api/platform/companies');
    const listed = response.data.companies.find((company) => company.id === alfa.company.id);
    assert.equal(listed.brandColor, '#1f5f8b');

    response = await platform.patch('/api/platform/companies/' + alfa.company.id, { brandColor: '#12' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_color');

    response = await platform.patch('/api/platform/companies/' + alfa.company.id, { brandColor: '#00A0A0' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.company.brandColor, '#00a0a0');
    response = await alfaClient.get('/api/auth/me');
    assert.equal(response.data.company.brandColor, '#00a0a0');
    response = await alfaClient.get('/api/kiosk/branding');
    assert.equal(response.data.brandColor, '#00a0a0');
    response = await betaClient.get('/api/auth/me');
    assert.equal(response.data.company.brandColor, '#7a3e9d');

    response = await platform.get('/api/platform/audit?limit=50');
    assert.equal(response.status, 200);
    const brandAudit = response.data.events.find((entry) => {
      if (entry.action !== 'company.updated' || entry.companySlug !== 'brand-alfa') return false;
      let details = entry.details;
      if (typeof details === 'string') {
        try { details = JSON.parse(details); } catch (_) { details = null; }
      }
      return details && details.brandColor === '#00a0a0';
    });
    assert.ok(brandAudit);

    response = await platform.patch('/api/platform/companies/' + alfa.company.id, { brandColor: null });
    assert.equal(response.status, 200);
    assert.equal(response.data.company.brandColor, '');
    response = await alfaClient.get('/api/auth/me');
    assert.equal(response.data.company.brandColor, null);
    response = await alfaClient.get('/api/kiosk/branding');
    assert.equal(response.data.brandColor, null);
    assert.equal(response.data.name, 'Brand Alfa');

    response = await platform.get('/api/platform/companies');
    const cleared = response.data.companies.find((company) => company.id === beta.company.id);
    assert.equal(cleared.brandColor, '#7a3e9d');
  } finally {
    await ctx.close();
  }
});

test('marca: la paleta derivada conserva contraste legible en tema claro y oscuro', () => {
  const brand = require('../public/assets/brand-color.js');
  assert.equal(brand.normalize('#A2381F'), '#a2381f');
  assert.equal(brand.normalize('#a2381f'), '#a2381f');
  assert.equal(brand.normalize('a2381f'), null);
  assert.equal(brand.normalize('#12345'), null);

  const lightDefault = brand.palette('#a2381f', 'light');
  assert.equal(lightDefault['--accent'], '#a2381f');
  assert.equal(lightDefault['--accent-strong'], '#872d18');
  const darkDefault = brand.palette('#a2381f', 'dark');
  assert.equal(darkDefault['--accent'], '#df8d6b');
  assert.equal(darkDefault['--accent-strong'], '#efa98b');

  for (const color of ['#a2381f', '#1f5f8b', '#facc15', '#777777', '#ffffff', '#000000', '#00a0a0', '#7a3e9d']) {
    for (const theme of ['light', 'dark']) {
      const palette = brand.palette(color, theme);
      assert.ok(palette);
      const backgrounds = theme === 'dark' ? ['#17140f', '#211c15'] : ['#f2eee5', '#fffdf9'];
      for (const background of backgrounds) {
        assert.ok(
          brand.contrast(palette['--accent'], background) >= 4.5,
          color + ' ' + theme + ' accent contrast vs ' + background
        );
        assert.ok(
          brand.contrast(palette['--accent-strong'], background) >= 4.5,
          color + ' ' + theme + ' strong contrast vs ' + background
        );
      }
    }
  }
});
