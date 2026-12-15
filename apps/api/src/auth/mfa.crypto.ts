import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

export function encodeBase32(input: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

export function decodeBase32(input: string): Buffer {
  const normalized = input.toUpperCase().replace(/[=\s-]/g, '');
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) throw new Error('Invalid base32 secret');
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const char of normalized) {
    value = (value << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function encryptionKey(): Buffer {
  const configured = process.env.MFA_ENCRYPTION_KEY;
  if (!configured) throw new Error('MFA_ENCRYPTION_KEY is required before enabling MFA');
  const key = Buffer.from(configured, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== configured.replace(/=+$/, '')) {
    throw new Error('MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
  }
  return key;
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

export function encryptTotpSecret(secret: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [nonce, tag, ciphertext].map((part) => part.toString('base64url')).join('.');
}

export function decryptTotpSecret(envelope: string): string {
  const parts = envelope.split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted MFA secret');
  const nonce = Buffer.from(parts[0]!, 'base64url');
  const tag = Buffer.from(parts[1]!, 'base64url');
  const ciphertext = Buffer.from(parts[2]!, 'base64url');
  if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length < 1) throw new Error('Invalid encrypted MFA secret');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function totpAt(secret: string, timestampMs = Date.now()): { code: string; step: number } {
  const step = Math.floor(timestampMs / 1000 / STEP_SECONDS);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary = (((digest[offset] ?? 0) & 0x7f) << 24) | (((digest[offset + 1] ?? 0) & 0xff) << 16)
    | (((digest[offset + 2] ?? 0) & 0xff) << 8) | ((digest[offset + 3] ?? 0) & 0xff);
  return { code: String(binary % (10 ** DIGITS)).padStart(DIGITS, '0'), step };
}

export function verifyTotp(secret: string, suppliedCode: string, timestampMs = Date.now(), lastAcceptedStep = -1): number | null {
  if (!/^\d{6}$/.test(suppliedCode)) return null;
  const currentStep = Math.floor(timestampMs / 1000 / STEP_SECONDS);
  const supplied = Buffer.from(suppliedCode);
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (step <= lastAcceptedStep || step < 0) continue;
    const expected = Buffer.from(totpAt(secret, step * STEP_SECONDS * 1000).code);
    if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) return step;
  }
  return null;
}

export function createTotpUri(secret: string, account: string, issuer = 'Hookd'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(DIGITS), period: String(STEP_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateRecoveryCodes(count = 10): string[] {
  if (!Number.isInteger(count) || count < 1 || count > 20) throw new Error('Recovery code count must be between 1 and 20');
  return Array.from({ length: count }, () => randomBytes(9).toString('base64url').toUpperCase());
}

export function hashRecoveryCode(code: string): string {
  const configured = process.env.MFA_RECOVERY_PEPPER;
  if (!configured) throw new Error('MFA_RECOVERY_PEPPER is required before enabling MFA recovery codes');
  const pepper = Buffer.from(configured, 'base64');
  if (pepper.length !== 32 || pepper.toString('base64').replace(/=+$/, '') !== configured.replace(/=+$/, '')) {
    throw new Error('MFA_RECOVERY_PEPPER must be a base64-encoded 32-byte key');
  }
  return createHmac('sha256', pepper).update(code.trim().toUpperCase()).digest('hex');
}
