'use strict';

const telegram = require('./telegram');
const whatsapp = require('./whatsapp');
const channelLinking = require('./channel_linking');
const domain = require('./domain');

function reply(chatId, text, replyMarkup) {
  const item = { chatId: String(chatId), text: text };
  if (replyMarkup) item.replyMarkup = replyMarkup;
  return item;
}

function linkErrorText(error, channel) {
  if (error === 'expired') return 'El código de vinculación expiró. Genera uno nuevo desde la app de tu empresa.';
  if (error === 'used') return 'Ese código de vinculación ya se usó. Genera uno nuevo desde la app de tu empresa.';
  if (error === 'employee_inactive') return 'Tu cuenta de empleado está inactiva. Contacta a administración.';
  if (error === 'company_inactive') return 'La empresa está inactiva.';
  if (error === 'channel_not_shared') return 'El canal de ' + (channel === 'whatsapp' ? 'WhatsApp' : 'Telegram') + ' de tu empresa no usa la cuenta compartida de Tlapo.';
  return 'El código de vinculación no es válido. Genera uno nuevo desde la app de tu empresa.';
}

function noContextText(channel) {
  return 'Para usar Tlapo por ' + (channel === 'whatsapp' ? 'WhatsApp' : 'Telegram') +
    ', abre la app de tu empresa, entra a Canales y toca Vincular ' +
    (channel === 'whatsapp' ? 'WhatsApp' : 'Telegram') + '.';
}

function extractToken(message, channel) {
  const raw = String((message && message.text) || '').trim();
  if (!raw) return null;
  if (channel === 'telegram') {
    const start = raw.match(/^\/start(?:@\S+)?(?:\s+(\S+))?$/i);
    if (start) return start[1] || null;
    const link = raw.match(/^\/(?:vincular|link)(?:@\S+)?\s+(\S+)$/i);
    return link ? link[1] : null;
  }
  const match = raw.match(/^vincular\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

async function resolveSharedContext(db, channel, externalId, now) {
  const context = await channelLinking.getActiveContext(db, channel, externalId);
  if (!context) return { ok: false, result: 'not_linked' };
  if (!context.company_active || !context.employee_active) return { ok: false, result: 'inactive' };
  if (context.credential_source !== 'platform') return { ok: false, result: 'not_shared' };
  return { ok: true, context, result: 'ok' };
}

async function linkedAudit(db, context, channel, now) {
  await domain.writeAudit(db, {
    companyId: context.company_id !== undefined ? context.company_id : context.companyId,
    actorType: 'employee',
    actorId: context.employee_id !== undefined ? context.employee_id : context.employeeId,
    actorLabel: context.employee_name || context.employeeName || null,
    action: channel + '.linked',
    entity: 'employee',
    entityId: context.employee_id !== undefined ? context.employee_id : context.employeeId,
    details: { channel, shared: true },
    at: now
  });
}

async function linkSuccessReply(db, channel, outcome, chatId, now) {
  if (!outcome.ok) return linkErrorText(outcome.error, channel);
  await linkedAudit(db, outcome, channel, now);
  const text = 'Listo, ' + outcome.employeeName + '. Tu ' +
    (channel === 'whatsapp' ? 'WhatsApp' : 'chat de Telegram') +
    ' quedó vinculado con ' + outcome.companyName + '.';
  return channel === 'telegram'
    ? reply(chatId, text + ' Envía ENTRADA o SALIDA; también puedes consultar con ESTADO.', telegram.mainKeyboard())
    : text;
}

async function unlinkTelegram(db, context, chatId, now) {
  await db.tx(async (tx) => {
    await tx.prepare('DELETE FROM telegram_links WHERE company_id = ? AND chat_id = ?').run(context.company_id, chatId);
    await tx.prepare(
      'DELETE FROM channel_links WHERE channel = ? AND external_id = ? AND company_id = ?'
    ).run('telegram', chatId, context.company_id);
  });
  await domain.writeAudit(db, {
    companyId: context.company_id,
    actorType: 'employee',
    actorId: context.employee_id,
    actorLabel: context.employee_name || null,
    action: 'telegram.unlinked',
    entity: 'employee',
    entityId: context.employee_id,
    details: { channel: 'telegram', shared: true },
    at: now
  });
}

async function handleSharedTelegramUpdate(db, update, options) {
  const opts = options || {};
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const message = update && update.message;
  if (!message) return { replies: [], result: 'ignored' };
  const chat = message.chat;
  const from = message.from;
  if (!chat || !from || from.is_bot) return { replies: [], result: 'ignored' };
  if (chat.type !== 'private') {
    return {
      replies: [reply(chat.id, 'Por seguridad, marca en el chat privado con Tlapo.')],
      result: 'group_rejected'
    };
  }
  const chatId = String(chat.id);

  const token = extractToken(message, 'telegram');
  if (token) {
    const outcome = await channelLinking.consumeToken(db, {
      channel: 'telegram',
      token: token,
      externalId: chatId,
      now: now
    });
    if (outcome.ok) {
      const result = await linkSuccessReply(db, 'telegram', outcome, chatId, now);
      return { replies: [result], result: 'linked' };
    }
    return { replies: [reply(chatId, linkErrorText(outcome.error, 'telegram'))], result: 'link_error' };
  }

  const command = telegram.parseCommand(message.text || '');
  const contextResult = await resolveSharedContext(db, 'telegram', chatId, now);

  if (command === 'unlink') {
    if (!contextResult.ok) {
      return { replies: [reply(chatId, 'Este chat no tiene un vínculo activo con el canal compartido de Tlapo.')], result: 'not_linked' };
    }
    await unlinkTelegram(db, contextResult.context, chatId, now);
    return {
      replies: [reply(chatId, 'Este chat quedó desvinculado de ' + contextResult.context.company_name + '. Para volver a usarlo, genera un enlace desde la app de tu empresa.')],
      result: 'unlinked'
    };
  }

  if (!contextResult.ok) {
    if (contextResult.result === 'inactive') {
      return { replies: [reply(chatId, 'La cuenta de la empresa o del empleado está inactiva. Contacta a administración.')], result: 'inactive' };
    }
    if (contextResult.result === 'not_shared') {
      return { replies: [reply(chatId, 'El canal de Telegram de tu empresa no usa la cuenta compartida de Tlapo.')], result: 'not_shared' };
    }
    return { replies: [reply(chatId, noContextText('telegram'))], result: 'not_linked' };
  }

  const linked = await db.prepare(
    'SELECT employee_id FROM telegram_links WHERE company_id = ? AND chat_id = ?'
  ).get(contextResult.context.company_id, chatId);
  if (!linked) {
    return { replies: [reply(chatId, noContextText('telegram'))], result: 'not_linked' };
  }

  return telegram.processTelegramUpdate(db, update, {
    companyId: contextResult.context.company_id,
    tz: contextResult.context.timezone,
    country: contextResult.context.country,
    now: now
  });
}

async function sharedWhatsappReply(db, channel, outcome, phone, now) {
  if (outcome.ok) {
    const result = await linkSuccessReply(db, channel, outcome, null, now);
    return { to: phone, reply: result };
  }
  return { to: phone, reply: linkErrorText(outcome.error, channel) };
}

async function processSharedWhatsappPayload(db, payload, options) {
  const opts = options || {};
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const replies = [];
  for (const message of whatsapp.extractMessages(payload)) {
    const phone = String(message.from || '').replace(/\D/g, '');
    if (!phone) continue;
    const rawText = String(message.text || '');
    const token = extractToken(message, 'whatsapp');
    if (token) {
      const outcome = await channelLinking.consumeToken(db, {
        channel: 'whatsapp',
        token: token,
        externalId: phone,
        now: now
      });
      const result = await sharedWhatsappReply(db, 'whatsapp', outcome, message.from, now);
      if (result.reply) replies.push(result);
      continue;
    }

    const contextResult = await resolveSharedContext(db, 'whatsapp', phone, now);
    if (!contextResult.ok) {
      let text;
      if (contextResult.result === 'inactive') text = 'La cuenta de la empresa o del empleado está inactiva. Contacta a administración.';
      else if (contextResult.result === 'not_shared') text = 'El canal de WhatsApp de tu empresa no usa la cuenta compartida de Tlapo.';
      else text = noContextText('whatsapp');
      replies.push({ to: message.from, reply: text });
      continue;
    }
    const context = contextResult.context;
    if (!context.channel_enabled) {
      replies.push({
        to: message.from,
        reply: 'El canal de WhatsApp está desactivado. Usa la app de Tlapo, el kiosco o el otro canal de mensajería si está activo.'
      });
      continue;
    }

    const base = {
      companyId: context.company_id,
      phone: message.from,
      messageId: message.id,
      tz: context.timezone,
      country: context.country,
      now: now,
      employeeId: context.employee_id
    };
    const result = message.location
      ? await whatsapp.handleWhatsappLocation(db, Object.assign(base, { location: message.location }))
      : await whatsapp.handleWhatsappMessage(db, Object.assign(base, { text: rawText }));
    if (result.reply) replies.push({ to: message.from, reply: result.reply });
  }
  return replies;
}

module.exports = {
  extractToken,
  handleSharedTelegramUpdate,
  processSharedWhatsappPayload
};
