// Unit tests for the authenticator-app codes in src/totp.js (RFC 4648 base32, RFC 6238 TOTP).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base32Encode, base32Decode, generateSecret, totpAt, verifyTotp, currentStep, otpauthUri } from '../src/totp.js';

// The RFC 6238 test key is the ASCII string "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

test('base32 matches the RFC 4648 examples and round-trips', () => {
  assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
  assert.equal(base32Encode(Buffer.from('f')), 'MY');
  assert.equal(RFC_SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(base32Decode('mzxw 6ytb-oi').toString(), 'foobar'); // spaces, dashes and lower case are accepted
  assert.throws(() => base32Decode('ABC1'), /Invalid base32/);
});

test('generated secrets are 160-bit and unique', () => {
  const a = generateSecret(); const b = generateSecret();
  assert.equal(a.length, 32);
  assert.equal(base32Decode(a).length, 20);
  assert.notEqual(a, b);
});

test('codes match the RFC 6238 SHA-1 test vectors', () => {
  // [unix time, 8-digit code from the RFC]
  const vectors = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']];
  for (const [t, code] of vectors) {
    const step = Math.floor(t / 30);
    assert.equal(totpAt(RFC_SECRET, step, 8), code, `t=${t}`);
    assert.equal(totpAt(RFC_SECRET, step), code.slice(-6), `6 digits, t=${t}`);
  }
});

test('verifyTotp accepts one step of clock drift and nothing further', () => {
  const now = 1_800_000_000_000;
  const step = currentStep(now);
  const s = generateSecret();
  assert.equal(verifyTotp(s, totpAt(s, step), 0, now), step);
  assert.equal(verifyTotp(s, totpAt(s, step - 1), 0, now), step - 1);
  assert.equal(verifyTotp(s, totpAt(s, step + 1), 0, now), step + 1);
  assert.equal(verifyTotp(s, totpAt(s, step + 3), 0, now), null);
  assert.equal(verifyTotp(s, totpAt(s, step - 3), 0, now), null);
});

test('verifyTotp refuses a code that was already used (replay)', () => {
  const now = 1_800_000_000_000;
  const step = currentStep(now);
  const s = generateSecret();
  assert.equal(verifyTotp(s, totpAt(s, step), step, now), null);
  assert.equal(verifyTotp(s, totpAt(s, step - 1), step, now), null);
});

test('verifyTotp rejects malformed input', () => {
  const s = generateSecret();
  for (const bad of ['', '12345', '1234567', 'abcdef', null, undefined]) assert.equal(verifyTotp(s, bad), null, String(bad));
  assert.equal(verifyTotp(null, '123456'), null);
  const now = Date.now();
  assert.equal(verifyTotp(s, ` ${totpAt(s, currentStep(now)).replace(/(...)/, '$1 ')} `, 0, now), currentStep(now)); // "123 456" with spaces
});

test('otpauth URI carries the secret, account and issuer', () => {
  const uri = otpauthUri('ABCDEF', 'olivia_manager_x@shiftdesk', 'ShiftDesk');
  assert.equal(uri, 'otpauth://totp/ShiftDesk%3Aolivia_manager_x%40shiftdesk?secret=ABCDEF&issuer=ShiftDesk');
});
