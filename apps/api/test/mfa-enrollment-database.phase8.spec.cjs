const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash, randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { AuthService } = require('../dist/auth/auth.service.js');
const { totpAt, decryptTotpSecret, hashRecoveryCode } = require('../dist/auth/mfa.crypto.js');

process.env.MFA_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
process.env.MFA_RECOVERY_PEPPER ??= randomBytes(32).toString('base64');
process.env.JWT_ACCESS_SECRET ??= randomBytes(32).toString('base64');

const prisma = new PrismaClient();
const sha256 = value => createHash('sha256').update(value).digest('hex');

test('database-backed privileged MFA enrollment is encrypted, single-use, and creates an assured session', async t => {
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const email = `phase8-mfa-enrollment-${userId}@example.invalid`;
  const setupToken = randomBytes(32).toString('base64url');
  const workspaceSlug = `phase8-mfa-${userId.slice(0, 8)}`;

  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.workspace.deleteMany({ where: { id: workspaceId } });
  });

  await prisma.user.create({
    data: { id: userId, email, displayName: 'Phase 8 MFA Enrollment' },
  });
  await prisma.workspace.create({
    data: { id: workspaceId, name: 'Phase 8 MFA Workspace', slug: workspaceSlug },
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId, role: 'OWNER' },
  });
  await prisma.authToken.create({
    data: {
      userId,
      purpose: 'MFA_SETUP',
      tokenHash: sha256(setupToken),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    },
  });

  const jwt = { signAsync: async () => 'test-enrollment-access-token' };
  const service = new AuthService(prisma, jwt, {});

  const setup = await service.beginRequiredMfaSetup(setupToken);
  assert.match(setup.secret, /^[A-Z2-7]+$/);
  assert.match(setup.otpauthUrl, /^otpauth:\/\/totp\//);

  const pendingUser = await prisma.user.findUnique({ where: { id: userId } });
  assert.ok(pendingUser.mfaSecretEncrypted);
  assert.notEqual(pendingUser.mfaSecretEncrypted, setup.secret);
  assert.equal(decryptTotpSecret(pendingUser.mfaSecretEncrypted), setup.secret);

  const code = totpAt(setup.secret).code;
  const completed = await service.completeRequiredMfaSetup(setupToken, code);

  assert.equal(completed.user.id, userId);
  assert.equal(completed.user.mfaEnabled, true);
  assert.equal(completed.workspaces[0].role, 'OWNER');
  assert.equal(completed.recoveryCodes.length, 10);
  assert.equal(completed.accessToken, 'test-enrollment-access-token');

  const enabledUser = await prisma.user.findUnique({ where: { id: userId } });
  assert.ok(enabledUser.mfaEnabledAt);
  assert.ok(enabledUser.mfaLastUsedStep !== null);

  const storedCodes = await prisma.mfaRecoveryCode.findMany({ where: { userId } });
  assert.equal(storedCodes.length, 10);
  assert.ok(storedCodes.every(row => !completed.recoveryCodes.includes(row.codeHash)));
  assert.ok(storedCodes.some(row => row.codeHash === hashRecoveryCode(completed.recoveryCodes[0])));

  const storedSetupToken = await prisma.authToken.findUnique({ where: { tokenHash: sha256(setupToken) } });
  assert.ok(storedSetupToken.usedAt, 'the setup token must be consumed in PostgreSQL');

  const sessions = await prisma.userSession.findMany({ where: { userId, revokedAt: null } });
  assert.equal(sessions.length, 1);
  assert.ok(sessions[0].mfaVerifiedAt, 'the enrollment session must carry MFA assurance');

  await assert.rejects(
    () => service.completeRequiredMfaSetup(setupToken, code),
    /invalid or expired|already been used|not pending/i,
  );
  assert.equal(await prisma.userSession.count({ where: { userId, revokedAt: null } }), 1);
});
