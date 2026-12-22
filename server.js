'use strict';

const { createApplication } = require('./src/app');

async function main() {
  const app = await createApplication();
  app.server.listen(app.config.port, app.config.host, () => {
    const host = app.config.host === '0.0.0.0' ? 'localhost' : app.config.host;
    const origin = 'http://' + host + ':' + app.config.port;
    console.log('');
    console.log('Tlapo plataforma: ' + origin);
    console.log('Dominio de empresas: *.' + app.config.baseDomain);
    if (app.config.baseDomain === 'localhost') {
      console.log('Ejemplo de empresa: ' + origin.replace('://' + host, '://empresa.' + app.config.baseDomain));
    }
    console.log('Zona horaria por defecto: ' + app.config.tz);
    try {
      const dbUrl = new URL(app.config.databaseUrl);
      console.log('Base de datos: ' + dbUrl.pathname.replace(/^\//, '') + ' · esquema ' + app.config.dbSchema + ' · ' + dbUrl.hostname + ':' + (dbUrl.port || '5432'));
    } catch (_) {
      console.log('Base de datos: PostgreSQL · esquema ' + app.config.dbSchema);
    }
    if (app.bootstrap.created) {
      console.log('');
      console.log('Administrador de plataforma creado');
      console.log('  Usuario:    ' + app.bootstrap.username);
      if (app.bootstrap.generated) {
        console.log('  Contraseña: no se imprime en logs; define PLATFORM_ADMIN_PASSWORD o usa npm run set-platform-password');
      } else {
        console.log('  Contraseña: la definida en PLATFORM_ADMIN_PASSWORD');
      }
      console.log('');
    }
  });

  app.server.on('error', (error) => {
    console.error('No se pudo iniciar el servidor:', error.message);
    process.exitCode = 1;
  });

  function shutdown() {
    app.close().then(() => process.exit(0)).catch(() => process.exit(1));
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('No se pudo iniciar Tlapo:', error.message);
  process.exitCode = 1;
});
