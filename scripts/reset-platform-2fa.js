'use strict';

const { createDatabase } = require('../src/db');

const USAGE = 'Uso: node --env-file-if-exists=.env scripts/reset-platform-2fa.js --username <usuario>';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') { out.help = true; continue; }
    const eq = raw.indexOf('=');
    const flag = eq >= 0 ? raw.slice(0, eq) : raw;
    const value = eq >= 0 ? raw.slice(eq + 1) : argv[++i];
    if (flag === '--username') out.username = value;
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
  const username = String(args.username || '').trim();
  if (!username) {
    console.error(USAGE);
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
    const admin = await db.prepare('SELECT id, username FROM platform_admins WHERE username = ?').get(username);
    if (!admin) {
      console.error('No existe el superadministrador "' + username + '".');
      process.exitCode = 1;
      return;
    }
    await db.tx(async (tx) => {
      await tx.prepare('UPDATE platform_admins SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(admin.id);
      await tx.prepare('DELETE FROM platform_recovery_codes WHERE user_id = ?').run(admin.id);
      await tx.prepare('DELETE FROM platform_login_challenges WHERE user_id = ?').run(admin.id);
      await tx.prepare('DELETE FROM platform_sessions WHERE user_id = ?').run(admin.id);
    });
    console.log('2FA restablecido para "' + username + '". Se cerraron sus sesiones y códigos de recuperación.');
    console.log('Vuelve a activar 2FA desde Plataforma → Seguridad de mi cuenta.');
  } catch (error) {
    console.error('No se pudo restablecer 2FA:', error.message);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
})();
