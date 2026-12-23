'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  tenantHost
} = require('./helpers');

function tokenFromMail(mail) {
  const match = /\/password-reset\.html\?token=([A-Za-z0-9_-]+)/.exec(mail.text || '');
  assert.ok(match, 'el correo debe incluir el enlace de recuperación');
  return match[1];
}

test('plataforma: registra y edita el correo de administradores de empresa', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const created = await createCompany(platform, {
      slug: 'correo-demo',
      name: 'Correo Demo',
      adminUsername: 'jefe',
      adminPassword: 'JefeCorreo2026!',
      adminEmail: 'Jefe@CorreoDemo.MX'
    });
    assert.equal(created.response.admin.email, 'jefe@correodemo.mx');
    const companyId = created.company.id;

    let response = await platform.get('/api/platform/companies/' + companyId + '/admins');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.admins[0].email, 'jefe@correodemo.mx');

    response = await platform.post('/api/platform/companies/' + companyId + '/admins', {
      username: 'operador',
      email: '  Operador@CorreoDemo.MX ',
      password: 'Operador2026!'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.admin.email, 'operador@correodemo.mx');
    const operatorId = response.data.admin.id;

    response = await platform.post('/api/platform/companies/' + companyId + '/admins', {
      username: 'sin-correo',
      password: 'SinCorreo2026!'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.admin.email, null);

    response = await platform.post('/api/platform/companies/' + companyId + '/admins', {
      username: 'correo-malo',
      email: 'no-es-un-correo'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await platform.post('/api/platform/companies/' + companyId + '/admins', {
      username: 'duplicado',
      email: 'operador@correodemo.mx'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate');

    response = await platform.patch('/api/platform/companies/' + companyId + '/admins/' + operatorId, {
      email: 'nuevo@correodemo.mx'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.admin.email, 'nuevo@correodemo.mx');

    response = await platform.patch('/api/platform/companies/' + companyId + '/admins/' + operatorId, {
      email: 'jefe@correodemo.mx'
    });
    assert.equal(response.status, 409);
    assert.equal(response.data.code, 'duplicate');

    response = await platform.patch('/api/platform/companies/' + companyId + '/admins/' + operatorId, {
      email: 'tampoco-es-correo'
    });
    assert.equal(response.status, 400);

    const audit = await ctx.app.db.prepare(
      "SELECT details FROM platform_audit WHERE company_id = ? AND action = 'company_admin.email_changed'"
    ).all(companyId);
    assert.equal(audit.length, 1);
    assert.equal(JSON.parse(audit[0].details).email, 'nuevo@correodemo.mx');
  } finally {
    await ctx.close();
  }
});

test('contraseña: recuperación por correo de administrador con token de un solo uso', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const created = await createCompany(platform, {
      slug: 'recupera',
      name: 'Recupera Demo',
      adminUsername: 'jefe',
      adminPassword: 'ClaveInicial2026!',
      adminEmail: 'Jefe@Recupera.MX'
    });
    const host = tenantHost(created.company.slug);
    const adminClient = await loginCompanyAdmin(ctx, created);
    const anon = ctx.client(host);

    let response = await anon.post('/api/auth/password/forgot', { email: 'no-es-correo' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await anon.post('/api/auth/password/forgot', { email: 'nadie@recupera.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, true);
    assert.equal(ctx.sentEmails.length, 0);

    response = await anon.post('/api/auth/password/forgot', { email: '  JEFE@recupera.mx ' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, true);
    assert.equal(ctx.sentEmails.length, 1);
    const firstMail = ctx.sentEmails[0];
    assert.equal(firstMail.to, 'jefe@recupera.mx');
    assert.match(firstMail.subject, /Restablece tu contraseña de Tlapo/);
    assert.match(firstMail.text, /Recupera Demo/);
    assert.match(firstMail.html, /password-reset\.html\?token=/);
    const firstToken = tokenFromMail(firstMail);
    const link = /https?:\/\/\S+/.exec(firstMail.text)[0];
    assert.equal(new URL(link).host, host);
    assert.equal(new URL(link).pathname, '/password-reset.html');

    const stored = await ctx.app.db.prepare(
      'SELECT token_hash, admin_id, expires_at FROM admin_password_reset_tokens'
    ).all();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].token_hash, crypto.createHash('sha256').update(firstToken).digest('hex'));
    assert.notEqual(stored[0].token_hash, firstToken);
    assert.equal(stored[0].expires_at, ctx.clock.now + 30 * 60000);

    response = await anon.post('/api/auth/password/reset', { token: 'no-existe', password: 'NuevaClave2026!' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_token');

    response = await anon.post('/api/auth/password/reset', { token: firstToken, password: 'corta' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid');

    response = await anon.post('/api/auth/password/forgot', { email: 'jefe@recupera.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(ctx.sentEmails.length, 2);
    const secondToken = tokenFromMail(ctx.sentEmails[1]);
    assert.notEqual(secondToken, firstToken);

    response = await anon.post('/api/auth/password/reset', { token: firstToken, password: 'NuevaClave2026!' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_token');

    response = await anon.post('/api/auth/password/reset', { token: secondToken, password: 'NuevaClave2026!' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, true);

    response = await adminClient.get('/api/auth/me');
    assert.equal(response.status, 200);
    assert.equal(response.data.admin, null);

    response = await ctx.client(host).post('/api/auth/login', {
      role: 'admin', username: 'jefe', password: 'ClaveInicial2026!'
    });
    assert.equal(response.status, 401);

    response = await ctx.client(host).post('/api/auth/login', {
      role: 'admin', username: 'jefe', password: 'NuevaClave2026!'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await anon.post('/api/auth/password/reset', { token: secondToken, password: 'OtraClave2026!' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_token');

    response = await anon.post('/api/auth/password/forgot', { email: 'jefe@recupera.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(ctx.sentEmails.length, 3);
    const thirdToken = tokenFromMail(ctx.sentEmails[2]);
    ctx.clock.advance(30 * 60000 + 1);
    response = await anon.post('/api/auth/password/reset', { token: thirdToken, password: 'TerceraClave2026!' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_token');

    const audits = await ctx.app.db.prepare(
      'SELECT action FROM audit_log WHERE company_id = ? ORDER BY id'
    ).all(created.company.id);
    const actions = audits.map((row) => row.action);
    assert.ok(actions.includes('admin.password_reset_requested'));
    assert.ok(actions.includes('admin.password_reset'));
  } finally {
    await ctx.close();
  }
});

test('contraseña: cambiar correo o desactivar al administrador invalida los enlaces', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const created = await createCompany(platform, {
      slug: 'recupera-dos',
      name: 'Recupera Dos',
      adminUsername: 'jefe',
      adminPassword: 'ClaveInicial2026!',
      adminEmail: 'jefe@recupera-dos.mx'
    });
    const companyId = created.company.id;
    const host = tenantHost(created.company.slug);
    const anon = ctx.client(host);
    const admins = await platform.get('/api/platform/companies/' + companyId + '/admins');
    const adminId = admins.data.admins[0].id;

    let response = await anon.post('/api/auth/password/forgot', { email: 'jefe@recupera-dos.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(ctx.sentEmails.length, 1);
    const oldToken = tokenFromMail(ctx.sentEmails[0]);

    response = await platform.patch('/api/platform/companies/' + companyId + '/admins/' + adminId, {
      email: 'jefe.nuevo@recupera-dos.mx'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await anon.post('/api/auth/password/reset', { token: oldToken, password: 'NuevaClave2026!' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_token');

    response = await anon.post('/api/auth/password/forgot', { email: 'jefe@recupera-dos.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(ctx.sentEmails.length, 1);

    response = await anon.post('/api/auth/password/forgot', { email: 'jefe.nuevo@recupera-dos.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(ctx.sentEmails.length, 2);
    assert.equal(ctx.sentEmails[1].to, 'jefe.nuevo@recupera-dos.mx');

    response = await platform.post('/api/platform/companies/' + companyId + '/admins', {
      username: 'otro',
      email: 'otro@recupera-dos.mx',
      password: 'OtroAdmin2026!'
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));

    response = await platform.patch('/api/platform/companies/' + companyId + '/admins/' + adminId, { active: false });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    response = await anon.post('/api/auth/password/forgot', { email: 'jefe.nuevo@recupera-dos.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(ctx.sentEmails.length, 2);
  } finally {
    await ctx.close();
  }
});

test('contraseña: si SMTP falla no se conserva el token ni se revela la cuenta', async () => {
  const ctx = await startApp({
    sendMail: async () => { throw new Error('SMTP caído'); }
  });
  try {
    const platform = await loginPlatform(ctx);
    await createCompany(platform, {
      slug: 'recupera-falla',
      name: 'Recupera Falla',
      adminUsername: 'jefe',
      adminPassword: 'ClaveInicial2026!',
      adminEmail: 'jefe@recupera-falla.mx'
    });
    const anon = ctx.client(tenantHost('recupera-falla'));
    const response = await anon.post('/api/auth/password/forgot', { email: 'jefe@recupera-falla.mx' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, true);
    const rows = await ctx.app.db.prepare('SELECT token_hash FROM admin_password_reset_tokens').all();
    assert.equal(rows.length, 0);
  } finally {
    await ctx.close();
  }
});
