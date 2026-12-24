'use strict';

const time = require('./time');
const geo = require('./geo');
const domain = require('./domain');
const { normalizePhone } = require('./validators');

const LOCATION_TTL_MS = 10 * 60 * 1000;
const TELEGRAM_API_BASE = 'https://api.telegram.org';

function normalizeText(value) {
  return String(value === null || value === undefined ? '' : value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function parseCommand(value) {
  let text = normalizeText(value);
  if (!text) return 'help';
  if (text.startsWith('/')) {
    text = text.slice(1).split(/\s+/)[0].split('@')[0];
  }
  if (['entrada', 'in', '1'].includes(text)) return 'in';
  if (['salida', 'out', '2'].includes(text)) return 'out';
  if (['estado', 'status'].includes(text)) return 'status';
  if (['desvincular', 'unlink'].includes(text)) return 'unlink';
  if (['start', 'ayuda', 'help'].includes(text)) return 'help';
  return 'unknown';
}

function contactKeyboard() {
  return {
    keyboard: [[{ text: 'Compartir mi número', request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true
  };
}

function mainKeyboard() {
  return {
    keyboard: [
      [{ text: 'Compartir ubicación', request_location: true }],
      [{ text: 'ENTRADA' }, { text: 'SALIDA' }],
      [{ text: 'ESTADO' }]
    ],
    resize_keyboard: true
  };
}

function makeReply(chatId, text, replyMarkup) {
  const reply = { chatId: String(chatId), text: text };
  if (replyMarkup) reply.replyMarkup = replyMarkup;
  return reply;
}

async function getLinkedEmployee(db, companyId, chatId) {
  return db.prepare(
    'SELECT e.* FROM telegram_links l JOIN employees e ON e.id = l.employee_id AND e.company_id = l.company_id WHERE l.company_id = ? AND l.chat_id = ?'
  ).get(companyId, chatId);
}

async function findPendingLocation(db, companyId, chatId, now) {
  return db.prepare(
    'SELECT * FROM telegram_locations WHERE company_id = ? AND chat_id = ? AND used_at IS NULL AND received_at >= ? ORDER BY received_at DESC, id DESC LIMIT 1'
  ).get(companyId, chatId, now - LOCATION_TTL_MS);
}

async function handleTelegramUpdate(db, update, options) {
  const opts = options || {};
  const companyId = opts.companyId;
  if (!companyId) throw new Error('handleTelegramUpdate requiere companyId');
  const tz = opts.tz || 'America/Mexico_City';
  const country = opts.country || 'MX';
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const message = update && update.message;
  if (!message) return { replies: [], result: 'ignored' };

  const chat = message.chat;
  const from = message.from;
  if (!chat || !from || from.is_bot) return { replies: [], result: 'ignored' };

  if (chat.type !== 'private') {
    return {
      replies: [makeReply(chat.id, 'Por seguridad, marca en el chat privado con Tlapo.')],
      result: 'group_rejected'
    };
  }

  const chatId = String(chat.id);
  const channelRow = await db.prepare("SELECT enabled FROM company_channels WHERE company_id = ? AND channel = 'telegram'").get(companyId);
  if (channelRow && !channelRow.enabled) {
    return {
      replies: [makeReply(chatId, 'El canal de Telegram está desactivado. Usa la app de Tlapo, el kiosco o el otro canal de mensajería si está activo.')],
      result: 'channel_inactive'
    };
  }

  if (message.contact) {
    const contact = message.contact;
    const ownContact = contact.user_id !== undefined && contact.user_id !== null &&
      String(contact.user_id) === String(from.id);
    if (!ownContact) {
      return {
        replies: [makeReply(chatId, 'Comparte tu propio número con el botón "Compartir mi número".', contactKeyboard())],
        result: 'contact_rejected'
      };
    }
    const phone = normalizePhone(contact.phone_number, country);
    if (!phone) {
      return {
        replies: [makeReply(chatId, 'No pude leer tu número de teléfono. Intenta compartirlo de nuevo.', contactKeyboard())],
        result: 'contact_invalid'
      };
    }
    const employee = await db.prepare('SELECT * FROM employees WHERE company_id = ? AND phone = ?').get(companyId, phone);
    if (!employee) {
      return {
        replies: [makeReply(chatId, 'No encontré un empleado con ese número. Pide a administración que actualice tu teléfono e intenta de nuevo.', contactKeyboard())],
        result: 'unknown_phone'
      };
    }
    if (!employee.active) {
      return {
        replies: [makeReply(chatId, 'Tu cuenta de empleado está inactiva. Contacta a administración.')],
        result: 'inactive_employee'
      };
    }
    await db.tx(async (tx) => {
      await tx.prepare('DELETE FROM telegram_links WHERE company_id = ? AND (chat_id = ? OR employee_id = ?)').run(companyId, chatId, employee.id);
      await tx.prepare('INSERT INTO telegram_links (company_id, chat_id, employee_id, linked_at) VALUES (?,?,?,?)').run(companyId, chatId, employee.id, now);
    });
    await domain.writeAudit(db, {
      companyId,
      actorType: 'employee',
      actorId: employee.id,
      actorLabel: employee.name,
      action: 'telegram.linked',
      entity: 'employee',
      entityId: employee.id,
      details: { channel: 'telegram' },
      at: now
    });
    return {
      replies: [makeReply(
        chatId,
        'Listo, ' + employee.name + '. Ya vinculaste este chat. Comparte tu ubicación y luego envía ENTRADA o SALIDA. También puedes consultar con ESTADO.',
        mainKeyboard()
      )],
      result: 'linked'
    };
  }

  const linked = await getLinkedEmployee(db, companyId, chatId);
  if (!linked) {
    return {
      replies: [makeReply(
        chatId,
        'Hola. Para usar Tlapo por Telegram, comparte tu número de teléfono registrado en la empresa. Toca "Compartir mi número".',
        contactKeyboard()
      )],
      result: 'not_linked'
    };
  }
  if (!linked.active) {
    return {
      replies: [makeReply(chatId, 'Tu cuenta de empleado está inactiva. Contacta a administración.')],
      result: 'inactive_employee'
    };
  }

  if (message.location) {
    const lat = Number(message.location.latitude);
    const lon = Number(message.location.longitude);
    if (!geo.isValidCoordinate(lat, lon)) {
      return {
        replies: [makeReply(chatId, 'No se pudo leer la ubicación. Compártela de nuevo.', mainKeyboard())],
        result: 'location_invalid'
      };
    }
    const accuracy = Number(message.location.horizontal_accuracy);
    await db.prepare(
      'INSERT INTO telegram_locations (company_id, chat_id, lat, lon, accuracy_m, received_at) VALUES (?,?,?,?,?,?)'
    ).run(companyId, chatId, lat, lon, Number.isFinite(accuracy) ? accuracy : null, now);
    return {
      replies: [makeReply(
        chatId,
        'Ubicación recibida. Envía ENTRADA o SALIDA en los próximos 10 minutos.',
        mainKeyboard()
      )],
      result: 'location_saved'
    };
  }

  const text = message.text || '';
  if (!text) return { replies: [], result: 'unsupported' };

  const command = parseCommand(text);

  if (command === 'unlink') {
    await db.prepare('DELETE FROM telegram_links WHERE company_id = ? AND chat_id = ?').run(companyId, chatId);
    await domain.writeAudit(db, {
      companyId,
      actorType: 'employee',
      actorId: linked.id,
      actorLabel: linked.name,
      action: 'telegram.unlinked',
      entity: 'employee',
      entityId: linked.id,
      details: { channel: 'telegram' },
      at: now
    });
    return {
      replies: [makeReply(
        chatId,
        'Este chat quedó desvinculado. Para volver a usarlo, comparte tu número con el botón "Compartir mi número".',
        contactKeyboard()
      )],
      result: 'unlinked'
    };
  }

  if (command === 'help' || command === 'unknown') {
    return {
      replies: [makeReply(
        chatId,
        'Comandos: ENTRADA, SALIDA y ESTADO. Comparte tu ubicación antes de marcar si la empresa lo requiere. Para desvincular este chat, envía DESVINCULAR.',
        mainKeyboard()
      )],
      result: 'help'
    };
  }

  if (command === 'status') {
    const last = await domain.lastActivePunch(db, companyId, linked.id);
    const weekStart = time.weekStartKey(now, tz);
    const report = await domain.buildWeekReport(db, { companyId, employeeId: linked.id, weekStart, tz, now });
    const weekText = 'Horas completadas esta semana: ' + domain.formatHours(report.totalMs) + '.';
    if (!last) {
      return { replies: [makeReply(chatId, 'Sin marcas registradas. ' + weekText, mainKeyboard())], result: 'status' };
    }
    if (last.kind === 'in') {
      const locationText = last.location_kind
        ? ' Ubicación: ' + geo.locationFullLabel(last.location_kind, last.location_label) + '.'
        : '';
      return {
        replies: [makeReply(
          chatId,
          'Jornada abierta desde las ' + time.timeLabel(last.at, tz) +
            ' (' + time.dateKey(last.at, tz) + ').' + locationText + ' ' + weekText,
          mainKeyboard()
        )],
        result: 'status'
      };
    }
    return {
      replies: [makeReply(
        chatId,
        'Última marca: salida a las ' + time.timeLabel(last.at, tz) +
          ' (' + time.dateKey(last.at, tz) + '). ' + weekText,
        mainKeyboard()
      )],
      result: 'status'
    };
  }

  if (command === 'in' || command === 'out') {
    const pending = await findPendingLocation(db, companyId, chatId, now);
    const requireLocation = (await domain.getSetting(db, companyId, 'require_location', '0')) === '1';
    if (requireLocation && !pending) {
      return {
        replies: [makeReply(
          chatId,
          'Para marcar necesitas compartir tu ubicación primero. Usa el botón "Compartir ubicación" y luego envía ENTRADA o SALIDA en los próximos 10 minutos.',
          mainKeyboard()
        )],
        result: 'location_required'
      };
    }
    const classified = pending ? await geo.classifyLocation(db, companyId, pending.lat, pending.lon) : null;
    const result = await domain.registerPunch(db, {
      companyId,
      employeeId: linked.id,
      kind: command,
      source: 'telegram',
      device: 'telegram',
      locationKind: classified ? classified.kind : 'unknown',
      locationLabel: classified ? classified.label : null,
      locationSiteId: classified ? classified.siteId : null,
      lat: pending ? pending.lat : null,
      lon: pending ? pending.lon : null,
      accuracyM: pending && pending.accuracy_m !== null ? pending.accuracy_m : null,
      now
    });

    if (!result.ok) {
      if (result.error === 'sequence') {
        const last = result.last;
        if (result.expected === 'out') {
          const since = last
            ? ' desde las ' + time.timeLabel(last.at, tz) + ' (' + time.dateKey(last.at, tz) + ')'
            : '';
          return {
            replies: [makeReply(chatId, 'Ya tienes una entrada abierta' + since + '. Envía SALIDA para cerrar la jornada.', mainKeyboard())],
            result: 'sequence_error'
          };
        }
        return {
          replies: [makeReply(chatId, 'No hay una jornada abierta. Envía ENTRADA para iniciarla.', mainKeyboard())],
          result: 'sequence_error'
        };
      }
      return {
        replies: [makeReply(chatId, result.message || 'No se pudo registrar la marca.', mainKeyboard())],
        result: 'error'
      };
    }

    if (pending) {
      await db.prepare('UPDATE telegram_locations SET used_at = ? WHERE company_id = ? AND id = ?').run(now, companyId, pending.id);
    }
    const label = result.kind === 'in' ? 'Entrada' : 'Salida';
    const locationText = classified
      ? ' · ' + geo.locationFullLabel(classified.kind, classified.label)
      : ' · Sin ubicación';
    return {
      replies: [makeReply(
        chatId,
        label + ' registrada a las ' + time.timeLabel(result.punch.at, tz) +
          ' (' + time.dateKey(result.punch.at, tz) + ')' + locationText + '.',
        mainKeyboard()
      )],
      result: 'punch_' + result.kind
    };
  }

  return {
    replies: [makeReply(chatId, 'No entendí ese mensaje. Envía ENTRADA, SALIDA o ESTADO.', mainKeyboard())],
    result: 'unknown_command'
  };
}

async function processTelegramUpdate(db, update, options) {
  const opts = options || {};
  const companyId = opts.companyId;
  if (!companyId) throw new Error('processTelegramUpdate requiere companyId');
  const updateId = Number(update && update.update_id);
  if (!Number.isInteger(updateId)) return { replies: [], result: 'invalid_update' };
  if (await db.prepare('SELECT update_id FROM telegram_messages WHERE company_id = ? AND update_id = ?').get(companyId, updateId)) {
    return { replies: [], result: 'duplicate', duplicate: true };
  }

  const outcome = await handleTelegramUpdate(db, update, opts);
  const message = (update && update.message) || {};
  const chatId = message.chat ? String(message.chat.id) : null;
  const fromId = message.from ? String(message.from.id) : null;
  const messageId = message.message_id !== undefined && message.message_id !== null ? message.message_id : null;
  let text = message.text || '';
  if (!text && message.contact) text = '[contacto]';
  if (!text && message.location) text = '[ubicación]';
  const now = typeof opts.now === 'number' ? opts.now : Date.now();

  try {
    await db.prepare(
      'INSERT INTO telegram_messages (company_id, update_id, chat_id, from_id, message_id, text, received_at, result) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (company_id, update_id) DO NOTHING'
    ).run(companyId, updateId, chatId, fromId, messageId, text.slice(0, 500), now, outcome.result || '');
  } catch (error) {
    console.error('[telegram] no se pudo registrar el update:', error.message);
  }
  return outcome;
}

async function callTelegramApi(config, method, payload, signal) {
  if (!config.token) throw new Error('Telegram no está configurado');
  const response = await fetch(TELEGRAM_API_BASE + '/bot' + config.token + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
    signal
  });
  let data = null;
  try { data = await response.json(); } catch (_) { data = null; }
  if (!response.ok || !data || data.ok !== true) {
    const error = new Error(
      'Telegram API (' + method + '): ' + (data && data.description ? data.description : 'HTTP ' + response.status)
    );
    error.status = response.status;
    throw error;
  }
  return data.result;
}

async function callTelegramApiMultipart(config, method, form, signal) {
  if (!config.token) throw new Error('Telegram no está configurado');
  const response = await fetch(TELEGRAM_API_BASE + '/bot' + config.token + '/' + method, {
    method: 'POST',
    body: form,
    signal
  });
  let data = null;
  try { data = await response.json(); } catch (_) { data = null; }
  if (!response.ok || !data || data.ok !== true) {
    const error = new Error(
      'Telegram API (' + method + '): ' + (data && data.description ? data.description : 'HTTP ' + response.status)
    );
    error.status = response.status;
    throw error;
  }
  return data.result;
}

async function sendTelegramReply(config, replyItem) {
  if (typeof config.send === 'function') {
    const reply = {
      chatId: replyItem.chatId,
      text: replyItem.text,
      replyMarkup: replyItem.replyMarkup || null
    };
    if (replyItem.photo) reply.photo = replyItem.photo;
    return config.send(reply);
  }
  if (config.dryRun || !config.token) {
    console.log('[telegram] (sin envío real) respuesta omitida (' + String(replyItem.text || '').length + ' caracteres)');
    return { ok: true, dryRun: true };
  }
  if (replyItem.photo) {
    const photo = replyItem.photo;
    const form = new FormData();
    form.set('chat_id', String(replyItem.chatId));
    if (replyItem.text) form.set('caption', replyItem.text);
    form.set('photo', new Blob([photo.buffer], { type: photo.mime }), photo.name || 'comunicado');
    return callTelegramApiMultipart(config, 'sendPhoto', form);
  }
  const payload = {
    chat_id: replyItem.chatId,
    text: replyItem.text
  };
  if (replyItem.replyMarkup) payload.reply_markup = replyItem.replyMarkup;
  return callTelegramApi(config, 'sendMessage', payload);
}

async function sendTelegramReplies(config, replies) {
  for (const item of replies) {
    try {
      await sendTelegramReply(config, item);
    } catch (error) {
      console.error('[telegram] fallo enviando respuesta:', error.message);
    }
  }
}

function startPolling(options) {
  const { config, db, companyId, tz, country, now } = options;
  const handleUpdate = typeof options.handleUpdate === 'function' ? options.handleUpdate : null;
  if (!config.token) return null;
  if (!companyId && !handleUpdate) throw new Error('startPolling requiere companyId o handleUpdate');
  const controller = new AbortController();
  let stopped = false;
  const label = companyId ? 'empresa ' + companyId : 'plataforma';

  async function loop() {
    try {
      await callTelegramApi(config, 'deleteWebhook', { drop_pending_updates: true }, controller.signal);
    } catch (error) {
      if (!stopped && !controller.signal.aborted) {
        console.error('[telegram] no se pudo preparar el polling (' + label + '):', error.message);
      }
    }
    let offset = 0;
    while (!stopped) {
      try {
        const updates = await callTelegramApi(
          config,
          'getUpdates',
          { offset, timeout: 25, allowed_updates: ['message'] },
          controller.signal
        );
        if (Array.isArray(updates)) {
          for (const update of updates) {
            if (Number.isInteger(update.update_id) && update.update_id >= offset) {
              offset = update.update_id + 1;
            }
            const outcome = handleUpdate
              ? await handleUpdate(update)
              : await processTelegramUpdate(db, update, { companyId, tz, country, now: now() });
            if (outcome.replies && outcome.replies.length) {
              await sendTelegramReplies(config, outcome.replies);
            }
          }
        }
      } catch (error) {
        if (stopped || controller.signal.aborted) break;
        if (error.status === 401 || error.status === 404) {
          console.error('[telegram] token o bot inválido (' + label + '); polling detenido:', error.message);
          break;
        }
        console.error('[telegram] error de polling (' + label + '):', error.message);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }

  const promise = loop().catch((error) => {
    if (!stopped) console.error('[telegram] polling detenido (' + label + '):', error.message);
  });

  return {
    stop() {
      stopped = true;
      try { controller.abort(); } catch (_) { /* ignore */ }
      return promise;
    }
  };
}

module.exports = {
  LOCATION_TTL_MS,
  normalizeText,
  parseCommand,
  contactKeyboard,
  mainKeyboard,
  findPendingLocation,
  getLinkedEmployee,
  handleTelegramUpdate,
  processTelegramUpdate,
  callTelegramApi,
  sendTelegramReply,
  sendTelegramReplies,
  startPolling
};
