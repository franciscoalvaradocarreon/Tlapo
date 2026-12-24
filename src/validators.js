'use strict';

const MAX_LOGO_BYTES = 512 * 1024;
const MAX_MESSAGE_IMAGE_BYTES = 5 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function normalizePhone(raw, country = 'MX') {
  if (raw === null || raw === undefined) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;
  if (country === 'MX') {
    if (digits.length === 13 && digits.startsWith('521')) digits = digits.slice(3);
    else if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

function normalizeCode(value) {
  const text = String(value === null || value === undefined ? '' : value).trim();
  return /^\d{1,8}$/.test(text) ? text : null;
}

function isValidPin(value) {
  return typeof value === 'string' && /^\d{4,8}$/.test(value);
}

function isValidPassword(value) {
  return typeof value === 'string' && value.length >= 10 && value.length <= 200;
}

function isValidPlatformPassword(value) {
  return typeof value === 'string' &&
    value.length >= 12 &&
    value.length <= 200 &&
    /[a-z]/.test(value) &&
    /[A-Z]/.test(value) &&
    /\d/.test(value) &&
    /[^A-Za-z0-9]/.test(value);
}

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function cleanText(value, maxLength = 200) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLength);
}

function hasLogoSignature(mime, buffer) {
  if (mime === 'image/png') {
    return buffer.length >= PNG_SIGNATURE.length && buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
  }
  if (mime === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/webp') {
    return buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
}

function normalizeImageDataUrl(value, maxBytes = MAX_MESSAGE_IMAGE_BYTES) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > maxBytes) return null;
  if (!hasLogoSignature(match[1], buffer)) return null;
  return {
    mime: match[1],
    dataUrl: value,
    bytes: buffer.length,
    buffer
  };
}

function normalizeLogoDataUrl(value) {
  return normalizeImageDataUrl(value, MAX_LOGO_BYTES);
}

module.exports = {
  normalizePhone,
  normalizeCode,
  isValidPin,
  isValidPassword,
  isValidPlatformPassword,
  normalizeEmail,
  cleanText,
  MAX_LOGO_BYTES,
  MAX_MESSAGE_IMAGE_BYTES,
  normalizeLogoDataUrl,
  normalizeImageDataUrl
};
