'use strict';

const { createDatabase } = require('../src/db');
const channels = require('../src/channels');
const telegram = require('../src/telegram');

const USAGE = 'Uso: node --env-file-if-exists=.env scripts/set-telegram-webhook.js (--company <slug> | --platform) [--url https://empresa.tudominio/webhooks/telegram] [--delete]';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') { out.help = true; continue; }
    if (raw === '--delete') { out.delete = true; continue; }
    if (raw === '--platform') { out.platform = true; continue; }
    const eq = raw.indexOf('=');
    const flag = eq >= 0 ? raw.slice(0, eq) : raw;
    const value = eq >= 0 ? raw.slice(eq + 1) : argv[++i];
    if (flag === '--company') out.company = value;
    else if (flag === '--url') out.url = value;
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
  if (!slug && !args.platform) {
    console.error(USAGE);
    process.exit(1);
  }
  if (slug && args.platform) {
    console.error('Indica --company o --platform, no ambos.');
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error('Falta DATABASE_URL en el entorno (.env).');
    process.exit(1);
  }
  if (!process.env.APP_ENCRYPTION_KEY) {
    console.error('Falta APP_ENCRYPTION_KEY en el entorno (.env).');
    process.exit(1);
  }
  let url = args.url ? String(args.url).trim() : '';
  if (!args.delete && !url) {
    const baseDomain = String(process.env.BASE_DOMAIN || '').trim().toLowerCase();
    if (baseDomain && baseDomain !== 'localhost' && baseDomain !== '127.0.0.1') {
      url = args.platform
        ? 'https://' + baseDomain + '/webhooks/telegram'
        : 'https://' + slug + '.' + baseDomain + '/webhooks/telegram';
    }
  }
  if (!args.delete && !/^https:\/\//.test(url)) {
    console.error('Indica --url https://<empresa>.<dominio>/webhooks/telegram. Telegram exige HTTPS público.');
    process.exit(1);
  }

  const db = createDatabase({
    connectionString: process.env.DATABASE_URL,
    schema: process.env.DB_SCHEMA || 'public'
  });
  try {
    const company = args.platform
      ? null
      : await db.prepare('SELECT id, slug, name, active FROM companies WHERE slug = ?').get(slug);
    if (!args.platform && !company) {
      console.error('No existe la empresa con identificador "' + slug + '".');
      process.exitCode = 1;
      return;
    }
    const runtime = args.platform
      ? await channels.getPlatformChannelRuntime(db, 'telegram', {
        encryptionKey: process.env.APP_ENCRYPTION_KEY
      })
      : await channels.getChannelRuntime(db, company.id, 'telegram', {
        encryptionKey: process.env.APP_ENCRYPTION_KEY
      });
    const targetName = args.platform ? 'la plataforma de Tlapo' : 'la empresa "' + company.name + '"';
    if (!runtime.token) {
      console.error('El canal de Telegram de ' + targetName + ' no tiene token configurado.');
      process.exitCode = 1;
      return;
    }
    if (args.delete) {
      await telegram.callTelegramApi(runtime, 'deleteWebhook', { drop_pending_updates: true });
      console.log('Webhook eliminado para ' + targetName + '.');
      return;
    }
    if (runtime.mode !== 'webhook') {
      console.error('El canal no está en modo webhook. Cambia el modo en la plataforma y vuelve a intentar.');
      process.exitCode = 1;
      return;
    }
    if (!runtime.webhookSecret) {
      console.error('Falta el secreto del webhook de Telegram para ' + targetName + '.');
      process.exitCode = 1;
      return;
    }
    await telegram.callTelegramApi(runtime, 'setWebhook', {
      url,
      secret_token: runtime.webhookSecret,
      allowed_updates: ['message'],
      drop_pending_updates: true
    });
    console.log('Webhook de Telegram registrado para ' + targetName + ': ' + url);
  } catch (error) {
    console.error('No se pudo configurar el webhook de Telegram:', error.message);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
})();
