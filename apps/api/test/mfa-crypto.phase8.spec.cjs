const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  encodeBase32, decodeBase32, generateTotpSecret, encryptTotpSecret, decryptTotpSecret,
  totpAt, verifyTotp, createTotpUri, generateRecoveryCodes, hashRecoveryCode,
} = require('../dist/auth/mfa.crypto.js');

process.env.MFA_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
process.env.MFA_RECOVERY_PEPPER = crypto.randomBytes(32).toString('base64');

test('base32 encoding round-trips binary data', () => {
  const input = crypto.randomBytes(20);
  assert.deepEqual(decodeBase32(encodeBase32(input)), input);
});

test('TOTP matches RFC 6238 six-digit SHA1 test vector at 59 seconds', () => {
  const secret = encodeBase32(Buffer.from('12345678901234567890'));
  assert.equal(totpAt(secret, 59_000).code, '287082');
});

test('TOTP accepts one adjacent time step and rejects replayed steps', () => {
  const secret = generateTotpSecret();
  const now = 1_800_000_000_000;
  const previous = totpAt(secret, now - 30_000);
  assert.equal(verifyTotp(secret, previous.code, now, -1), previous.step);
  assert.equal(verifyTotp(secret, previous.code, now, previous.step), null);
  assert.equal(verifyTotp(secret, 'not-a-code', now), null);
});

test('TOTP secret encryption authenticates ciphertext and requires a 32-byte key', () => {
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret);
  assert.equal(decryptTotpSecret(encrypted), secret);
  const parts = encrypted.split('.');
  parts[2] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => decryptTotpSecret(parts.join('.')));
  delete process.env.MFA_ENCRYPTION_KEY;
  assert.throws(() => encryptTotpSecret(secret), /MFA_ENCRYPTION_KEY/);
  process.env.MFA_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
});

test('otpauth URI contains issuer and generated secret', () => {
  const secret = generateTotpSecret();
  const uri = createTotpUri(secret, 'owner@example.com');
  assert.match(uri, /^otpauth:\/\/totp\//);
  assert.match(uri, /issuer=Hookd/);
  assert.ok(uri.includes(secret));
});

test('recovery codes are unique, bounded and stored as keyed hashes', () => {
  const codes = generateRecoveryCodes(10);
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.notEqual(hashRecoveryCode(codes[0]), codes[0]);
  assert.notEqual(hashRecoveryCode(codes[0]), hashRecoveryCode(codes[1]));
  assert.throws(() => generateRecoveryCodes(21));
});
