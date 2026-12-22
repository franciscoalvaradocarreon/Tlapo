'use strict';

const crypto = require('node:crypto');

function getKey(encryptionKey) {
  if (!encryptionKey) throw new Error('Falta APP_ENCRYPTION_KEY para cifrar secretos de plataforma');
  return crypto.createHash('sha256').update(String(encryptionKey)).digest();
}

function encryptString(encryptionKey, plaintext, aad) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(encryptionKey), iv);
  cipher.setAAD(Buffer.from(String(aad)));
  const ciphertext = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final()
  ]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join(':');
}

function decryptString(encryptionKey, value, aad) {
  const parts = String(value || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Formato de secreto cifrado inválido');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getKey(encryptionKey),
    Buffer.from(parts[1], 'base64url')
  );
  decipher.setAAD(Buffer.from(String(aad)));
  decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(parts[3], 'base64url')),
    decipher.final()
  ]).toString('utf8');
}

module.exports = {
  encryptString,
  decryptString
};
