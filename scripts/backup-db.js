'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function findPgDump() {
  if (process.env.PG_DUMP) return process.env.PG_DUMP;
  const probe = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'pg_dump';
  const candidates = [];
  if (process.platform === 'win32') {
    const bases = [
      'C:\\Program Files\\PostgreSQL',
      'D:\\Program Files\\PostgreSQL',
      'C:\\Program Files (x86)\\PostgreSQL'
    ];
    for (const base of bases) {
      if (!fs.existsSync(base)) continue;
      const versions = fs.readdirSync(base, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const version of versions) candidates.push(path.join(base, version, 'bin', 'pg_dump.exe'));
    }
  }
  candidates.push('/usr/bin/pg_dump', '/usr/local/bin/pg_dump');
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('Falta DATABASE_URL en el entorno (.env).');
  process.exit(1);
}

let parsed;
try {
  parsed = new URL(databaseUrl);
} catch (_) {
  console.error('DATABASE_URL no es una URL válida.');
  process.exit(1);
}
const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
if (!database) {
  console.error('DATABASE_URL no incluye el nombre de la base.');
  process.exit(1);
}
const pgDump = findPgDump();
if (!pgDump) {
  console.error('No se encontró pg_dump. Define PG_DUMP con la ruta a pg_dump o agrega PostgreSQL al PATH.');
  process.exit(1);
}

const backupDir = path.join(process.cwd(), 'data', 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.join(backupDir, 'tlapo-' + stamp + '.dump');

const env = Object.assign({}, process.env);
if (parsed.password) env.PGPASSWORD = decodeURIComponent(parsed.password);
if (parsed.searchParams.get('sslmode')) env.PGSSLMODE = parsed.searchParams.get('sslmode');

const args = [
  '--format=custom',
  '--no-owner',
  '--no-privileges',
  '--no-password',
  '--file', target,
  '--host', parsed.hostname || '127.0.0.1',
  '--port', parsed.port || '5432',
  '--username', decodeURIComponent(parsed.username || ''),
  '--dbname', database
];

const result = spawnSync(pgDump, args, { env, encoding: 'utf8' });
if (result.error) {
  console.error('No se pudo ejecutar pg_dump:', result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  if (result.stderr) console.error(String(result.stderr).trim());
  console.error('El respaldo falló.');
  process.exit(1);
}

console.log('Respaldo creado: ' + target);
console.log('Restaurar: pg_restore --no-owner --no-privileges --dbname <DATABASE_URL> "' + target + '"');
