'use strict';

const nodemailer = require('nodemailer');

function createSmtpMailer(options = {}) {
  const host = String(options.host || '').trim();
  if (!host) return null;
  const port = Number(options.port) || 587;
  const secure = options.secure === true || port === 465;
  const from = String(options.from || options.username || '').trim();
  if (!from) throw new Error('Falta SMTP_FROM para enviar correo');
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure && options.requireTls === true,
    auth: options.username
      ? { user: options.username, pass: options.password || '' }
      : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });
  return {
    sendMail(message) {
      return transport.sendMail(Object.assign({ from }, message));
    },
    close() {
      transport.close();
    }
  };
}

function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function buildPasswordResetEmail({ companyName, username, url, expiresMinutes }) {
  const safeCompany = String(companyName || '').replace(/[\r\n]+/g, ' ').trim();
  const safeUser = String(username || '').replace(/[\r\n]+/g, ' ').trim();
  const minutes = Number(expiresMinutes) || 30;
  const subject = 'Restablece tu contraseña de Tlapo · ' + safeCompany;
  const text = [
    'Hola, ' + safeUser + ':',
    '',
    'Recibimos una solicitud para restablecer la contraseña de tu cuenta de administración de ' +
      safeCompany + ' en Tlapo.',
    '',
    'Abre este enlace para elegir una contraseña nueva:',
    url,
    '',
    'El enlace caduca en ' + minutes + ' minutos y solo puede usarse una vez.',
    'Si no solicitaste este cambio, ignora este correo; tu contraseña no cambiará.'
  ].join('\n');
  const html = [
    '<!doctype html>',
    '<html lang="es">',
    '<body style="margin:0;padding:24px;background:#f2eee5;color:#1f1b16;font-family:Arial,Helvetica,sans-serif;">',
    '<div style="max-width:560px;margin:0 auto;padding:28px;background:#fffdf7;border:1px solid #dfd7c8;border-radius:12px;">',
    '<p style="margin:0 0 4px;font-size:13px;color:#6c6255;">Tlapo · Registro de jornada</p>',
    '<h1 style="margin:0 0 16px;font-size:22px;font-weight:600;">Restablece tu contraseña</h1>',
    '<p>Hola, ' + escapeHtml(safeUser) + ':</p>',
    '<p>Recibimos una solicitud para restablecer la contraseña de tu cuenta de administración de <strong>' +
      escapeHtml(safeCompany) + '</strong> en Tlapo.</p>',
    '<p style="margin:24px 0;"><a href="' + escapeHtml(url) +
      '" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#1f1b16;color:#fffdf7;text-decoration:none;font-weight:600;">Elegir contraseña nueva</a></p>',
    '<p style="font-size:12px;color:#6c6255;word-break:break-all;">Si el botón no funciona, copia y abre este enlace:<br>' +
      escapeHtml(url) + '</p>',
    '<p>El enlace caduca en ' + minutes + ' minutos y solo puede usarse una vez.</p>',
    '<p style="font-size:13px;color:#6c6255;">Si no solicitaste este cambio, ignora este correo; tu contraseña no cambiará.</p>',
    '</div>',
    '</body>',
    '</html>'
  ].join('\n');
  return { subject, text, html };
}

module.exports = {
  createSmtpMailer,
  buildPasswordResetEmail
};
