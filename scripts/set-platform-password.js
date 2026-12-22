'use strict';

const { createDatabase } = require('../src/db');
const auth = require('../src/auth');
const validators = require('../src/validators');

const USAGE = 'Uso: node --env-file-if-exists=.env scripts/set-platform-password.js --username <usuario> --password <contraseña>';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') { out.help = true; continue; }
    const eq = raw.indexOf('=');
    const flag = eq >= 0 ? raw.slice(0, eq) : raw;
    const value = eq >= 0 ? raw.slice(eq + 1) : argv[++i];
    if (flag === '--username') out.username = value;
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
  const username = String(args.username || process.env.PLATFORM_ADMIN_USERNAME || 'superadmin').trim();
  const password = String(args.password || '');
  if (!username || !password) {
    console.error(USAGE);
    process.exit(1);
  }
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
    console.error('El usuario debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo).');
    process.exit(1);
  }
  if (!validators.isValidPlatformPassword(password)) {
    console.error('La contraseña debe tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo.');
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
    const existing = await db.prepare('SELECT id FROM platform_admins WHERE username = ?').get(username);
    if (existing) {
      await db.prepare('UPDATE platform_admins SET password_hash = ? WHERE id = ?').run(auth.hashSecret(password), existing.id);
      await db.prepare('DELETE FROM platform_sessions WHERE user_id = ?').run(existing.id);
      console.log('Contraseña actualizada para el superadministrador "' + username + '".');
    } else {
      const count = Number((await db.prepare('SELECT COUNT(*) AS n FROM platform_admins').get()).n);
      if (count > 0) {
        const users = await db.prepare('SELECT username FROM platform_admins ORDER BY username').all();
        console.error('No existe el superadministrador "' + username + '". Usuarios actuales: ' + users.map((u) => u.username).join(', '));
        process.exitCode = 1;
        return;
      }
      await db.prepare('INSERT INTO platform_admins (username, password_hash, created_at) VALUES (?,?,?)').run(username, auth.hashSecret(password), Date.now());
      console.log('Superadministrador "' + username + '" creado.');
    }
  } catch (error) {
    console.error('No se pudo actualizar la contraseña:', error.message);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
})();
