'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');

const {
  startApp,
  loginPlatform,
  createCompany,
  loginCompanyAdmin,
  loginEmployee,
  createEmployee
} = require('./helpers');
const { createDatabase, ensureSchema } = require('../src/db');
const integrity = require('../src/integrity');

test('integridad: marcas originales inalterables y anulación con valores anterior y nuevo', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'integridad',
      name: 'Integridad',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const staff = await loginEmployee(ctx, 'integridad');
    const companyId = company.company.id;

    let response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const inPunch = response.data.punch;
    ctx.clock.advance(3600000);
    response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const outPunch = response.data.punch;

    await assert.rejects(
      ctx.app.db.prepare('UPDATE punches SET at = at + 1 WHERE company_id = ? AND id = ?').run(companyId, inPunch.id),
      /inalterables/i
    );
    await assert.rejects(
      ctx.app.db.prepare("UPDATE punches SET note = 'cambio' WHERE company_id = ? AND id = ?").run(companyId, inPunch.id),
      /inalterables/i
    );
    await assert.rejects(
      ctx.app.db.prepare('DELETE FROM punches WHERE company_id = ? AND id = ?').run(companyId, inPunch.id),
      /no se pueden eliminar/i
    );

    response = await admin.post('/api/admin/punches/' + outPunch.id + '/void', {
      reason: 'Marca de prueba'
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.punch.status, 'voided');
    assert.equal(response.data.punch.kind, outPunch.kind);
    assert.equal(response.data.punch.at, outPunch.at);

    await assert.rejects(
      ctx.app.db.prepare("UPDATE punches SET status = 'active' WHERE company_id = ? AND id = ?").run(companyId, outPunch.id),
      /no se puede modificar/i
    );
    await assert.rejects(
      ctx.app.db.prepare("UPDATE punches SET void_reason = 'otro' WHERE company_id = ? AND id = ?").run(companyId, outPunch.id),
      /no se puede modificar/i
    );

    response = await admin.get('/api/admin/audit?limit=100');
    assert.equal(response.status, 200);
    const voidEntry = response.data.entries.find(
      (entry) => entry.action === 'punch.voided' && entry.entityId === String(outPunch.id)
    );
    assert.ok(voidEntry);
    assert.equal(voidEntry.details.reason, 'Marca de prueba');
    assert.equal(voidEntry.details.previousStatus, 'active');
    assert.equal(voidEntry.details.newStatus, 'voided');
    assert.equal(typeof voidEntry.details.voidedAt, 'number');
    assert.equal(typeof voidEntry.details.voidedBy, 'number');

    const stored = await ctx.app.db.prepare(
      "SELECT chain_seq, prev_hash, entry_hash FROM audit_log WHERE company_id = ? AND action = 'punch.voided' ORDER BY id DESC LIMIT 1"
    ).get(companyId);
    assert.ok(stored.chain_seq > 0);
    assert.match(stored.entry_hash, /^[0-9a-f]{64}$/);
    assert.match(stored.prev_hash, /^[0-9a-f]{64}$/);
  } finally {
    await ctx.close();
  }
});

test('integridad: la cadena de la bitácora detecta alteraciones y borrados', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'integridad-cadena',
      name: 'Integridad Cadena',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const companyId = company.company.id;

    let response = await admin.get('/api/admin/integrity');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, true);
    assert.ok(response.data.entries >= 1);
    assert.equal(response.data.head.sequence, response.data.entries);
    assert.match(response.data.head.hash, /^[0-9a-f]{64}$/);
    const headBefore = response.data.head;

    const counts = await ctx.app.db.prepare(
      'SELECT COUNT(*)::int AS n, COUNT(DISTINCT chain_seq)::int AS distinct_seq, MIN(chain_seq)::int AS min_seq, MAX(chain_seq)::int AS max_seq FROM audit_log WHERE company_id = ?'
    ).get(companyId);
    assert.equal(counts.n, response.data.entries);
    assert.equal(counts.distinct_seq, counts.n);
    assert.equal(counts.min_seq, 1);
    assert.equal(counts.max_seq, counts.n);
    const storedHead = await ctx.app.db.prepare(
      'SELECT chain_seq, entry_hash FROM integrity_heads WHERE company_id = ?'
    ).get(companyId);
    assert.equal(storedHead.entry_hash, headBefore.hash);
    assert.equal(storedHead.chain_seq, headBefore.sequence);

    const target = await ctx.app.db.prepare(
      'SELECT id, actor_label FROM audit_log WHERE company_id = ? ORDER BY id LIMIT 1'
    ).get(companyId);
    await assert.rejects(
      ctx.app.db.prepare('UPDATE audit_log SET actor_label = ? WHERE id = ?').run('Alterado', target.id),
      /solo anexo/i
    );
    await assert.rejects(
      ctx.app.db.prepare('DELETE FROM audit_log WHERE id = ?').run(target.id),
      /solo anexo/i
    );
    await assert.rejects(ctx.app.db.exec('TRUNCATE audit_log'), /solo anexo/i);

    await ctx.app.db.exec('ALTER TABLE audit_log DISABLE TRIGGER audit_log_guard');
    await ctx.app.db.prepare('UPDATE audit_log SET actor_label = ? WHERE id = ?').run('Alterado', target.id);
    response = await admin.get('/api/admin/integrity');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, false);
    assert.ok(response.data.problems.some((problem) => problem.code === 'entry_hash'));

    await ctx.app.db.prepare('UPDATE audit_log SET actor_label = ? WHERE id = ?').run(target.actor_label, target.id);
    response = await admin.get('/api/admin/integrity');
    assert.equal(response.data.ok, true);
    assert.deepEqual(response.data.head, headBefore);

    const last = await ctx.app.db.prepare(
      'SELECT id FROM audit_log WHERE company_id = ? ORDER BY chain_seq DESC LIMIT 1'
    ).get(companyId);
    await ctx.app.db.prepare('DELETE FROM audit_log WHERE id = ?').run(last.id);
    response = await admin.get('/api/admin/integrity');
    assert.equal(response.data.ok, false);
    assert.ok(response.data.problems.some((problem) => problem.code === 'head_mismatch'));

    await ctx.app.db.exec('ALTER TABLE audit_log ENABLE TRIGGER audit_log_guard');
  } finally {
    await ctx.close();
  }
});

test('integridad: la actualización sella una bitácora anterior una sola vez', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'integridad-migracion',
      name: 'Integridad Migración',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const companyId = company.company.id;

    let response = await admin.get('/api/admin/integrity');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);
    const headBefore = response.data.head;
    const entriesBefore = response.data.entries;

    await ctx.app.db.exec('ALTER TABLE audit_log DISABLE TRIGGER audit_log_guard');
    await ctx.app.db.exec('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_truncate');
    await ctx.app.db.prepare(
      'UPDATE audit_log SET chain_seq = NULL, prev_hash = NULL, entry_hash = NULL WHERE company_id = ?'
    ).run(companyId);
    await ctx.app.db.prepare('DELETE FROM integrity_heads WHERE company_id = ?').run(companyId);

    await ensureSchema(ctx.app.db);

    response = await admin.get('/api/admin/integrity');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, true);
    assert.equal(response.data.entries, entriesBefore);
    assert.deepEqual(response.data.head, headBefore);

    const first = await ctx.app.db.prepare(
      'SELECT id FROM audit_log WHERE company_id = ? ORDER BY id LIMIT 1'
    ).get(companyId);
    await assert.rejects(
      ctx.app.db.prepare('UPDATE audit_log SET actor_label = ? WHERE id = ?').run('Alterado', first.id),
      /solo anexo/i
    );
  } finally {
    await ctx.close();
  }
});

test('integridad: verifica el hash de un reporte y detecta cambios posteriores', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'integridad-reporte',
      name: 'Integridad Reporte',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    const employee = await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const staff = await loginEmployee(ctx, 'integridad-reporte');

    let response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200);
    ctx.clock.advance(3600000);
    response = await staff.post('/api/me/punch', {});
    assert.equal(response.status, 200);
    const outId = response.data.punch.id;

    response = await staff.get('/api/me/report');
    assert.equal(response.status, 200);
    const week = response.data.weekStart;
    const oldHash = response.data.hash;

    response = await admin.post('/api/admin/integrity/report', {
      employeeId: employee.id,
      week: week,
      hash: oldHash
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, true);
    assert.equal(response.data.matches, true);
    assert.equal(response.data.hash, oldHash);

    response = await admin.post('/api/admin/integrity/report', {
      employeeId: employee.id,
      week: week,
      hash: 'no-es-un-hash'
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'invalid_hash');
    response = await staff.post('/api/admin/integrity/report', {
      employeeId: employee.id,
      week: week,
      hash: oldHash
    });
    assert.equal(response.status, 401);

    response = await admin.post('/api/admin/punches/' + outId + '/void', { reason: 'Corrección posterior' });
    assert.equal(response.status, 200);

    response = await staff.get('/api/me/report');
    const newHash = response.data.hash;
    assert.notEqual(newHash, oldHash);

    response = await admin.post('/api/admin/integrity/report', {
      employeeId: employee.id,
      week: week,
      hash: oldHash
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.ok, false);
    assert.equal(response.data.matches, false);
    assert.equal(response.data.hash, newHash);

    response = await admin.post('/api/admin/integrity/report', {
      employeeId: employee.id,
      week: week,
      hash: newHash
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);
  } finally {
    await ctx.close();
  }
});

test('integridad: concurrencia en la bitácora y aislamiento entre empresas', async () => {
  const ctx = await startApp();
  try {
    const platform = await loginPlatform(ctx);
    const alfa = await createCompany(platform, {
      slug: 'integridad-alfa',
      name: 'Integridad Alfa',
      adminPassword: 'EmpresaDemo2026!'
    });
    const beta = await createCompany(platform, {
      slug: 'integridad-beta',
      name: 'Integridad Beta',
      adminPassword: 'EmpresaDemo2026!'
    });
    const adminAlfa = await loginCompanyAdmin(ctx, alfa);
    const adminBeta = await loginCompanyAdmin(ctx, beta);

    const agents = [];
    for (let i = 1; i <= 6; i += 1) {
      const code = '20' + i;
      await createEmployee(adminAlfa, {
        code: code,
        name: 'Empleado ' + i,
        phone: String(5512345600 + i)
      });
      agents.push(await loginEmployee(ctx, 'integridad-alfa', code));
    }

    const punchResponses = await Promise.all(agents.map((agent) => agent.post('/api/me/punch', {})));
    for (const punchResponse of punchResponses) {
      assert.equal(punchResponse.status, 200, JSON.stringify(punchResponse.data));
    }

    let checkAlfa = await adminAlfa.get('/api/admin/integrity');
    assert.equal(checkAlfa.status, 200, JSON.stringify(checkAlfa.data));
    assert.equal(checkAlfa.data.ok, true);
    assert.ok(checkAlfa.data.entries >= 6);
    const chains = await ctx.app.db.prepare(
      'SELECT chain_seq FROM audit_log WHERE company_id = ? ORDER BY chain_seq'
    ).all(alfa.company.id);
    assert.deepEqual(chains.map((row) => row.chain_seq), chains.map((_, index) => index + 1));

    let checkBeta = await adminBeta.get('/api/admin/integrity');
    assert.equal(checkBeta.status, 200, JSON.stringify(checkBeta.data));
    assert.equal(checkBeta.data.ok, true);
    const headBeta = checkBeta.data.head;

    const row = await ctx.app.db.prepare(
      'SELECT id, actor_label FROM audit_log WHERE company_id = ? ORDER BY id LIMIT 1'
    ).get(alfa.company.id);
    await ctx.app.db.exec('ALTER TABLE audit_log DISABLE TRIGGER audit_log_guard');
    await ctx.app.db.prepare('UPDATE audit_log SET actor_label = ? WHERE id = ?').run('Alterado', row.id);

    checkAlfa = await adminAlfa.get('/api/admin/integrity');
    assert.equal(checkAlfa.data.ok, false);
    checkBeta = await adminBeta.get('/api/admin/integrity');
    assert.equal(checkBeta.data.ok, true);
    assert.deepEqual(checkBeta.data.head, headBeta);
  } finally {
    await ctx.close();
  }
});

test('integridad: la cadena sellada se verifica después de restaurarla en un esquema nuevo', async () => {
  const ctx = await startApp();
  const restoreSchema = 't_restore_' + crypto.randomBytes(6).toString('hex');
  let restoreDb = null;
  let adminClient = null;
  try {
    const platform = await loginPlatform(ctx);
    const company = await createCompany(platform, {
      slug: 'integridad-restaura',
      name: 'Integridad Restaura',
      adminPassword: 'EmpresaDemo2026!'
    });
    const admin = await loginCompanyAdmin(ctx, company);
    await createEmployee(admin, { code: '101', name: 'Ana Ruiz', phone: '5511111111' });
    const companyId = company.company.id;

    let response = await admin.get('/api/admin/integrity');
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, true);
    const expected = response.data;

    adminClient = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await adminClient.connect();
    await adminClient.query('CREATE SCHEMA "' + restoreSchema + '"');
    restoreDb = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL,
      schema: restoreSchema
    });
    await ensureSchema(restoreDb);

    await restoreDb.prepare(
      'INSERT INTO companies SELECT * FROM "' + ctx.schema + '".companies WHERE id = ?'
    ).run(companyId);

    const auditColumns = await adminClient.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'audit_log' ORDER BY ordinal_position",
      [ctx.schema]
    );
    const auditColumnList = auditColumns.rows
      .map((row) => '"' + row.column_name.replace(/"/g, '""') + '"')
      .join(', ');
    await restoreDb.exec(
      'INSERT INTO audit_log (' + auditColumnList + ') SELECT ' + auditColumnList +
      ' FROM "' + ctx.schema + '".audit_log WHERE company_id = ' + Number(companyId)
    );

    const headColumns = await adminClient.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'integrity_heads' ORDER BY ordinal_position",
      [ctx.schema]
    );
    const headColumnList = headColumns.rows
      .map((row) => '"' + row.column_name.replace(/"/g, '""') + '"')
      .join(', ');
    await restoreDb.exec(
      'INSERT INTO integrity_heads (' + headColumnList + ') SELECT ' + headColumnList +
      ' FROM "' + ctx.schema + '".integrity_heads WHERE company_id = ' + Number(companyId)
    );

    const restored = await integrity.verifyCompanyAudit(restoreDb, companyId);
    assert.equal(restored.ok, true, JSON.stringify(restored.problems));
    assert.equal(restored.entries, expected.entries);
    assert.deepEqual(restored.head, expected.head);

    await restoreDb.exec('ALTER TABLE audit_log DISABLE TRIGGER audit_log_guard');
    const restoredRow = await restoreDb.prepare(
      'SELECT id FROM audit_log WHERE company_id = ? ORDER BY id LIMIT 1'
    ).get(companyId);
    await restoreDb.prepare('UPDATE audit_log SET actor_label = ? WHERE id = ?').run('Alterado', restoredRow.id);
    const broken = await integrity.verifyCompanyAudit(restoreDb, companyId);
    assert.equal(broken.ok, false);
  } finally {
    if (restoreDb) await restoreDb.close().catch(() => {});
    if (adminClient) {
      try {
        await adminClient.query('DROP SCHEMA IF EXISTS "' + restoreSchema + '" CASCADE');
      } finally {
        await adminClient.end().catch(() => {});
      }
    }
    await ctx.close();
  }
});
