const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash, randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { AuthService } = require('../dist/auth/auth.service.js');
const { encryptTotpSecret, generateTotpSecret, generateRecoveryCodes, hashRecoveryCode } = require('../dist/auth/mfa.crypto.js');

process.env.MFA_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
process.env.MFA_RECOVERY_PEPPER ??= randomBytes(32).toString('base64');
process.env.JWT_ACCESS_SECRET ??= randomBytes(32).toString('base64');

const prisma = new PrismaClient();
const sha256 = value => createHash('sha256').update(value).digest('hex');

test('database-backed MFA recovery codes are single-use across separate login challenges', async t => {
  const userId = randomUUID();
  const email = `phase8-mfa-${userId}@example.invalid`;
  const secret = generateTotpSecret();
  const recoveryCode = generateRecoveryCodes(10)[0];
  const challengeOne = randomBytes(32).toString('base64url');
  const challengeTwo = randomBytes(32).toString('base64url');

  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  await prisma.user.create({
    data: {
      id: userId,
      email,
      displayName: 'Phase 8 MFA Integration',
      mfaSecretEncrypted: encryptTotpSecret(secret),
      mfaEnabledAt: new Date(),
      mfaRecoveryCodes: { create: { codeHash: hashRecoveryCode(recoveryCode) } },
    },
  });

  await prisma.authToken.createMany({
    data: [challengeOne, challengeTwo].map(jti => ({
      userId,
      purpose: 'MFA_CHALLENGE',
      tokenHash: sha256(jti),
      expiresAt: new Date(Date.now() + 5 * 60_000),
    })),
  });

  const jwt = {
    verifyAsync: async token => {
      if (token === 'challenge-one') return { sub: userId, purpose: 'mfa_challenge', jti: challengeOne };
      if (token === 'challenge-two') return { sub: userId, purpose: 'mfa_challenge', jti: challengeTwo };
      throw new Error('Unknown test challenge');
    },
    signAsync: async () => 'test-access-token',
  };
  const service = new AuthService(prisma, jwt, {});

  const firstLogin = await service.completeMfaLogin('challenge-one', undefined, recoveryCode);
  assert.equal(firstLogin.user.id, userId);
  assert.equal(firstLogin.user.mfaEnabled, true);
  assert.equal(typeof firstLogin.refreshToken, 'string');

  const storedRecoveryCode = await prisma.mfaRecoveryCode.findFirst({
    where: { userId, codeHash: hashRecoveryCode(recoveryCode) },
  });
  assert.ok(storedRecoveryCode.usedAt, 'the recovery code must be marked used in PostgreSQL');

  await assert.rejects(
    () => service.completeMfaLogin('challenge-two', undefined, recoveryCode),
    /invalid or has already been used/,
  );

  const secondChallenge = await prisma.authToken.findUnique({
    where: { tokenHash: sha256(challengeTwo) },
  });
  assert.equal(secondChallenge.usedAt, null, 'a failed recovery-code attempt must not consume the next challenge');
  const sessions = await prisma.userSession.findMany({ where: { userId, revokedAt: null } });
  assert.equal(sessions.length, 1, 'only the successful recovery-code login may create a session');
  assert.ok(sessions[0].mfaVerifiedAt, 'the resulting session must record MFA assurance');
});
