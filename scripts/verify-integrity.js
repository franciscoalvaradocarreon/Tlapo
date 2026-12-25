'use strict';

const { createDatabase } = require('../src/db');
const integrity = require('../src/integrity');
const domain = require('../src/domain');
const time = require('../src/time');

function argValue(name) {
  const equals = '--' + name + '=';
  const inline = process.argv.find((value) => value.startsWith(equals));
  if (inline) return inline.slice(equals.length);
  const index = process.argv.indexOf('--' + name);
  return index >= 0 ? process.argv[index + 1] : null;
}

(async () => {
  const companySlug = argValue('company');
  const employeeCode = argValue('employee');
  const week = argValue('week');
  const hash = argValue('hash');
  const reportArgs = [employeeCode, week, hash].filter((value) => value !== null && value !== undefined && value !== '');
  if (reportArgs.length && reportArgs.length !== 3) {
    throw new Error('Para verificar un reporte usa --employee, --week y --hash juntos');
  }
  if (reportArgs.length && !companySlug) {
    throw new Error('Para verificar un reporte indica también --company');
  }

  const db = createDatabase({
    connectionString: process.env.DATABASE_URL,
    schema: process.env.DB_SCHEMA || null
  });
  let failed = false;
  try {
    const companies = companySlug
      ? await db.prepare('SELECT id, slug, name, timezone FROM companies WHERE slug = ?').all(companySlug)
      : await db.prepare('SELECT id, slug, name, timezone FROM companies ORDER BY slug').all();
    if (!companies.length) throw new Error('No se encontró la empresa solicitada');

    for (const company of companies) {
      const result = await integrity.verifyCompanyAudit(db, company.id);
      if (result.ok) {
        console.log('OK    ' + company.slug + '  eventos=' + result.entries +
          '  sello=' + (result.head ? result.head.hash : '(sin eventos)'));
      } else {
        failed = true;
        console.error('FALLA ' + company.slug + '  eventos=' + result.entries +
          '  problemas=' + result.totalProblems + '  ' + JSON.stringify(result.problems.slice(0, 5)));
      }
    }

    if (reportArgs.length) {
      const company = companies[0];
      const weekStart = time.normalizeWeekStart(week);
      const normalizedHash = String(hash).trim().toLowerCase();
      if (!weekStart) throw new Error('La semana no es válida');
      if (!/^[0-9a-f]{64}$/.test(normalizedHash)) throw new Error('El hash debe tener 64 caracteres hexadecimales');
      const employee = await db.prepare(
        'SELECT id, code, name FROM employees WHERE company_id = ? AND code = ?'
      ).get(company.id, String(employeeCode));
      if (!employee) throw new Error('No se encontró el empleado ' + employeeCode);
      const report = await domain.buildWeekReport(db, {
        companyId: company.id,
        employeeId: employee.id,
        weekStart: weekStart,
        tz: company.timezone,
        now: Date.now()
      });
      const matches = report.hash === normalizedHash;
      console.log((matches ? 'OK    ' : 'FALLA ') + 'reporte ' + company.slug + ' ' + employee.code +
        ' ' + weekStart + '  hash=' + report.hash);
      if (!matches) failed = true;
    }
  } finally {
    await db.close();
  }
  if (failed) process.exitCode = 1;
})().catch((error) => {
  console.error('ERROR:', error.message);
  process.exit(1);
});
