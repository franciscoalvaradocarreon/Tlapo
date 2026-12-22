'use strict';

const { createDatabase } = require('../src/db');
const auth = require('../src/auth');
const validators = require('../src/validators');

const USAGE = 'Uso: node --env-file-if-exists=.env scripts/set-admin-password.js --company <slug> --username <usuario> --password <contraseña>';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') { out.help = true; continue; }
    const eq = raw.indexOf('=');
    const flag = eq >= 0 ? raw.slice(0, eq) : raw;
    const value = eq >= 0 ? raw.slice(eq + 1) : argv[++i];
    if (flag === '--company') out.company = value;
    else if (flag === '--username') out.username = value;
    else if (flag === '--password') out.password = value;
    else throw new Error('Opción desconocida: ' + raw);
  }
  return out;
}

(async () => {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(USAGE);
    process.exit(1);
  }
  if (args.help) {
    console.log(USAGE);
    return;
  }
  const slug = String(args.company || '').trim().toLowerCase();
  const username = String(args.username || '').trim();
  const password = String(args.password || '');
  if (!slug || !username || !password) {
    console.error(USAGE);
    process.exit(1);
  }
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
    console.error('El usuario debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo).');
    process.exit(1);
  }
  if (!validators.isValidPassword(password)) {
    console.error('La contraseña debe tener al menos 10 caracteres.');
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error('Falta DATABASE_URL en el entorno (.env).');
    process.exit(1);
  }

  const db = createDatabase({
    connectionString: process.env.DATABASE_URL,
    schema: process.env.DB_SCHEMA || 'public'
  });
  try {
    const company = await db.prepare('SELECT id, name FROM companies WHERE slug = ?').get(slug);
    if (!company) {
      console.error('No existe la empresa con identificador "' + slug + '".');
      process.exitCode = 1;
      return;
    }
    const existing = await db.prepare('SELECT id FROM admins WHERE company_id = ? AND username = ?').get(company.id, username);
    if (existing) {
      await db.prepare('UPDATE admins SET password_hash = ? WHERE company_id = ? AND id = ?').run(auth.hashSecret(password), company.id, existing.id);
      await auth.destroySessionsForUser(db, {
        companyId: company.id,
        userType: 'admin',
        userId: existing.id
      });
      console.log('Contraseña actualizada para "' + username + '" en la empresa "' + company.name + '".');
    } else {
      await db.prepare('INSERT INTO admins (company_id, username, password_hash, created_at) VALUES (?,?,?,?)').run(
        company.id, username, auth.hashSecret(password), Date.now()
      );
      console.log('Administrador "' + username + '" creado en la empresa "' + company.name + '".');
    }
  } catch (error) {
    console.error('No se pudo actualizar la contraseña:', error.message);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
})();
