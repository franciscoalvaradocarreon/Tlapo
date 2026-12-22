'use strict';

const crypto = require('node:crypto');
const time = require('./time');
const geo = require('./geo');
const { normalizePhone } = require('./validators');
const domain = require('./domain');

const LOCATION_TTL_MS = 10 * 60 * 1000;

function normalizeText(value) {
  return String(value === null || value === undefined ? '' : value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function parseCommand(value) {
  const text = normalizeText(value);
  if (['entrada', 'in', '1'].includes(text)) return 'in';
  if (['salida', 'out', '2'].includes(text)) return 'out';
  if (['estado', 'status'].includes(text)) return 'status';
  return 'help';
}

function whatsappPhone(phone, country) {
  return normalizePhone(phone, country || 'MX') || String(phone || '').replace(/\D/g, '');
}

async function messageSeen(db, companyId, messageId) {
  if (!messageId) return false;
  return !!(await db.prepare('SELECT id FROM whatsapp_messages WHERE company_id = ? AND wa_message_id = ?').get(companyId, messageId));
}

async function logMessage(db, companyId, { messageId, now, fromPhone, text, result }) {
  if (!messageId) return;
  await db.prepare(
    'INSERT INTO whatsapp_messages (company_id, wa_message_id, at, from_phone, text, result) VALUES (?,?,?,?,?,?) ON CONFLICT (company_id, wa_message_id) DO NOTHING'
  ).run(companyId, messageId, now, fromPhone, String(text || '').slice(0, 500), result);
}

async function findPendingLocation(db, companyId, phone, now) {
  return db.prepare(
    'SELECT * FROM whatsapp_locations WHERE company_id = ? AND phone = ? AND used_at IS NULL AND received_at >= ? ORDER BY received_at DESC, id DESC LIMIT 1'
  ).get(companyId, phone, now - LOCATION_TTL_MS);
}

async function handleWhatsappMessage(db, options) {
  const {
    companyId,
    phone,
    text,
    messageId = null,
    tz,
    country = 'MX',
    now = Date.now(),
    employeeId = null
  } = options;
  if (!companyId) throw new Error('handleWhatsappMessage requiere companyId');
  const fromPhone = whatsappPhone(phone, country);
  const rawText = String(text || '').slice(0, 500);

  if (await messageSeen(db, companyId, messageId)) return { reply: null, duplicate: true };

  async function finish(reply, result) {
    await logMessage(db, companyId, { messageId, now, fromPhone, text: rawText, result });
    return { reply, result };
  }

  const employee = employeeId
    ? await db.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ? AND active = 1').get(companyId, employeeId)
    : await db.prepare('SELECT * FROM employees WHERE company_id = ? AND phone = ? AND active = 1').get(companyId, fromPhone);
  if (!employee) {
    return finish(
      'Este número no está registrado en Tlapo. Pide a administración que lo registre.',
      'unknown_phone'
    );
  }

  const command = parseCommand(text);

  if (command === 'in' || command === 'out') {
    const pending = await findPendingLocation(db, companyId, fromPhone, now);
    const requireLocation = (await domain.getSetting(db, companyId, 'require_location', '0')) === '1';
    if (requireLocation && !pending) {
      return finish(
        'Para marcar necesitas compartir tu ubicación primero. Envía un pin de ubicación y luego ENTRADA o SALIDA en los próximos 10 minutos.',
        'location_required'
      );
    }

    const classified = pending ? await geo.classifyLocation(db, companyId, pending.lat, pending.lon) : null;
    const result = await domain.registerPunch(db, {
      companyId,
      employeeId: employee.id,
      kind: command,
      source: 'whatsapp',
      device: 'whatsapp',
      waMessageId: messageId,
      locationKind: classified ? classified.kind : 'unknown',
      locationLabel: classified ? classified.label : null,
      locationSiteId: classified ? classified.siteId : null,
      lat: pending ? pending.lat : null,
      lon: pending ? pending.lon : null,
      accuracyM: null,
      now
    });

    if (!result.ok) {
      if (result.error === 'sequence') {
        const last = result.last;
        if (result.expected === 'out') {
          const since = last ? ' desde las ' + time.timeLabel(last.at, tz) + ' (' + time.dateKey(last.at, tz) + ')' : '';
          return finish('Ya tienes una entrada abierta' + since + '. Envía SALIDA para cerrar la jornada.', 'sequence_error');
        }
        return finish('No hay una jornada abierta. Envía ENTRADA para iniciarla.', 'sequence_error');
      }
      return finish(result.message || 'No se pudo registrar la marca.', 'error');
    }

    if (pending) {
      await db.prepare('UPDATE whatsapp_locations SET used_at = ? WHERE company_id = ? AND id = ?').run(now, companyId, pending.id);
    }

    const label = result.kind === 'in' ? 'Entrada' : 'Salida';
    const locationText = classified
      ? ' · ' + geo.locationFullLabel(classified.kind, classified.label)
      : ' · Sin ubicación';
    return finish(
      label + ' registrada a las ' + time.timeLabel(result.punch.at, tz) +
        ' (' + time.dateKey(result.punch.at, tz) + ')' + locationText + '.',
      'punch_' + result.kind
    );
  }

  if (command === 'status') {
    const last = await domain.lastActivePunch(db, companyId, employee.id);
    const weekStart = time.weekStartKey(now, tz);
    const report = await domain.buildWeekReport(db, { companyId, employeeId: employee.id, weekStart, tz, now });
    const weekText = 'Horas completadas esta semana: ' + domain.formatHours(report.totalMs) + '.';
    if (!last) return finish('Sin marcas registradas. ' + weekText, 'status');
    if (last.kind === 'in') {
      const locationText = last.location_kind
        ? ' Ubicación: ' + geo.locationFullLabel(last.location_kind, last.location_label) + '.'
        : '';
      return finish(
        'Jornada abierta desde las ' + time.timeLabel(last.at, tz) +
          ' (' + time.dateKey(last.at, tz) + ').' + locationText + ' ' + weekText,
        'status'
      );
    }
    return finish(
      'Última marca: salida a las ' + time.timeLabel(last.at, tz) +
        ' (' + time.dateKey(last.at, tz) + '). ' + weekText,
      'status'
    );
  }

  return finish('Comandos disponibles: ENTRADA, SALIDA y ESTADO. Para geolocalización, comparte primero un pin de ubicación.', 'help');
}

async function handleWhatsappLocation(db, options) {
  const {
    companyId,
    phone,
    location,
    messageId = null,
    country = 'MX',
    now = Date.now(),
    employeeId = null
  } = options;
  if (!companyId) throw new Error('handleWhatsappLocation requiere companyId');
  const fromPhone = whatsappPhone(phone, country);

  if (await messageSeen(db, companyId, messageId)) return { reply: null, duplicate: true };

  const employee = employeeId
    ? await db.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ? AND active = 1').get(companyId, employeeId)
    : await db.prepare('SELECT * FROM employees WHERE company_id = ? AND phone = ? AND active = 1').get(companyId, fromPhone);
  if (!employee) {
    await logMessage(db, companyId, { messageId, now, fromPhone, text: '[ubicación]', result: 'unknown_phone' });
    return {
      reply: 'Este número no está registrado en Tlapo. Pide a administración que lo registre.',
      result: 'unknown_phone'
    };
  }

  const rawLat = location && (location.latitude !== undefined ? location.latitude : location.lat);
  const rawLon = location && (location.longitude !== undefined ? location.longitude : location.lon);
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  if (!geo.isValidCoordinate(lat, lon)) {
    await logMessage(db, companyId, { messageId, now, fromPhone, text: '[ubicación]', result: 'location_invalid' });
    return { reply: 'No se pudo leer la ubicación. Comparte un pin de ubicación válido.', result: 'location_invalid' };
  }

  await db.prepare(
    'INSERT INTO whatsapp_locations (company_id, phone, lat, lon, received_at, wa_message_id) VALUES (?,?,?,?,?,?)'
  ).run(companyId, fromPhone, lat, lon, now, messageId);
  await logMessage(db, companyId, { messageId, now, fromPhone, text: '[ubicación]', result: 'location_saved' });

  return {
    reply: 'Ubicación recibida. Envía ENTRADA o SALIDA en los próximos 10 minutos.',
    result: 'location_saved'
  };
}

function extractMessages(payload) {
  const messages = [];
  if (!payload || !Array.isArray(payload.entry)) return messages;
  for (const entry of payload.entry) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      for (const message of value.messages || []) {
        if (message.type === 'location' && message.location) {
          messages.push({
            from: message.from,
            id: message.id,
            text: '',
            location: {
              latitude: message.location.latitude,
              longitude: message.location.longitude
            }
          });
          continue;
        }
        let text = '';
        if (message.type === 'text' && message.text) text = message.text.body || '';
        else if (message.type === 'button' && message.button) text = message.button.text || '';
        else if (message.type === 'interactive' && message.interactive) {
          text = (message.interactive.button_reply && message.interactive.button_reply.title) ||
            (message.interactive.list_reply && message.interactive.list_reply.title) || '';
        }
        messages.push({ from: message.from, id: message.id, text });
      }
    }
  }
  return messages;
}

async function processWhatsappPayload(db, payload, options) {
  const replies = [];
  for (const message of extractMessages(payload)) {
    const base = Object.assign({}, options, { phone: message.from, messageId: message.id });
    const result = message.location
      ? await handleWhatsappLocation(db, Object.assign(base, { location: message.location }))
      : await handleWhatsappMessage(db, Object.assign(base, { text: message.text }));
    if (result.reply) replies.push({ to: message.from, reply: result.reply });
  }
  return replies;
}

function verifySignature(rawBody, signatureHeader, appSecret) {
  if (!signatureHeader || !appSecret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signatureHeader));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function sendWhatsappMessage(whatsapp, to, text) {
  if (typeof whatsapp.send === 'function') {
    return whatsapp.send(to, text);
  }
  if (whatsapp.dryRun || !whatsapp.accessToken || !whatsapp.phoneNumberId) {
    console.log('[whatsapp] (sin envío real) respuesta omitida (' + String(text || '').length + ' caracteres)');
    return { ok: true, dryRun: true };
  }
  const url = 'https://graph.facebook.com/' + whatsapp.apiVersion + '/' + whatsapp.phoneNumberId + '/messages';
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + whatsapp.accessToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text }
    })
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error('[whatsapp] error al enviar:', response.status, detail.slice(0, 300));
    return { ok: false, status: response.status };
  }
  return { ok: true };
}

module.exports = {
  LOCATION_TTL_MS,
  normalizeText,
  parseCommand,
  findPendingLocation,
  handleWhatsappMessage,
  handleWhatsappLocation,
  extractMessages,
  processWhatsappPayload,
  verifySignature,
  sendWhatsappMessage
};
