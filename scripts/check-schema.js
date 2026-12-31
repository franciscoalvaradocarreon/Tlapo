'use strict';

const { createDatabase, ensureSchema } = require('../src/db');

const expectedTables = [
  'acceptances',
  'admins',
  'audit_log',
  'channel_link_tokens',
  'channel_links',
  'companies',
  'company_channels',
  'employee_group_members',
  'employee_groups',
  'employees',
  'guideline_acceptances',
  'guideline_versions',
  'incident_types',
  'incidents',
  'platform_admins',
  'platform_audit',
  'platform_channels',
  'platform_sessions',
  'punches',
  'punch_regularizations',
  'sessions',
  'settings',
  'shift_rotations',
  'shifts',
  'sites',
  'telegram_links',
  'telegram_locations',
  'telegram_messages',
  'whatsapp_locations',
  'whatsapp_messages',
  'workday_breaks'
];

async function main() {
  const schema = process.env.DB_SCHEMA;
  if (!schema) throw new Error('Falta DB_SCHEMA para validar el esquema.');
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL para validar el esquema.');

  const db = createDatabase({
    connectionString: process.env.DATABASE_URL,
    schema
  });
  try {
    await ensureSchema(db);
    const rows = await db.prepare(
      'SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_type = ?'
    ).all(schema, 'BASE TABLE');
    const found = new Set(rows.map((row) => row.table_name));
    const missing = expectedTables.filter((table) => !found.has(table));
    if (missing.length) {
      throw new Error('Faltan tablas en el esquema ' + schema + ': ' + missing.join(', '));
    }
    console.log('OK: esquema ' + schema + ' con ' + expectedTables.length + ' tablas esperadas.');
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
