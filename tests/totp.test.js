'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const totp = require('../src/totp');

test('totp: vector de prueba RFC 6238 y ventana de verificación', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totp.totpCode(secret, 59 * 1000, 30, 8), '94287082');
  assert.equal(totp.totpCode(secret, 1111111109 * 1000, 30, 8), '07081804');
  const code = totp.totpCode(secret, 59 * 1000);
  assert.equal(totp.verifyTotp(secret, code, 59 * 1000), true);
  assert.equal(totp.verifyTotp(secret, code, 89 * 1000), true);
  assert.equal(totp.verifyTotp(secret, code, 120 * 1000), false);
  assert.equal(totp.verifyTotp(secret, '000000', 59 * 1000), false);
});

test('totp: códigos de recuperación y normalización', () => {
  const codes = totp.generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  for (const code of codes) {
    assert.match(code, /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
    assert.equal(totp.normalizeRecoveryCode(code), code.replace(/-/g, ''));
    assert.equal(totp.hashRecoveryCode(code), totp.hashRecoveryCode(code.replace(/-/g, '')));
  }
});
