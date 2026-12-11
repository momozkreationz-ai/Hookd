// Deterministic test-only key: production must supply its own secret via deployment configuration.
process.env.MFA_RECOVERY_PEPPER ??= Buffer.alloc(32, 7).toString('base64');

const test = require('node:test');
const assert = require('node:assert/strict');
const argon2 = require('argon2');
const { AuthService } = require('../dist/auth/auth.service.js');

const jwt = { signAsync: async (payload, options) => {
  assert.equal(payload.purpose, 'mfa_setup');
  assert.equal(options.expiresIn, '10m');
  return 'short-lived-setup-token';
} };

test('workspace owners without MFA receive setup challenge and no session', async () => {
  const passwordHash = await argon2.hash('a-long-test-password', { type: argon2.argon2id });
  let sessionCreated = false;
  const prisma = {
    $transaction: async (operations) => Promise.all(operations),
    authToken: { updateMany: async () => ({ count: 0 }), create: async ({ data }) => data },
    user: { findUnique: async () => ({ id: 'user-1', email: 'owner@example.com', passwordHash, mfaEnabledAt: null }) },
    workspaceMembership: { findMany: async () => [{ role: 'OWNER', workspace: { id: 'ws-1', name: 'Workspace', slug: 'workspace' } }] },
    userSession: { create: async () => { sessionCreated = true; throw new Error('A session must not be created before MFA setup'); } },
  };
  const service = new AuthService(prisma, jwt, {});
  const result = await service.login({ email: 'owner@example.com', password: 'a-long-test-password' });
  assert.equal(result.mfaSetupRequired, true);
  assert.equal(result.mfaSetupToken, 'short-lived-setup-token');
  assert.equal(sessionCreated, false);
});

test('workspace administrators without MFA are also required to enroll', async () => {
  const passwordHash = await argon2.hash('a-long-test-password', { type: argon2.argon2id });
  const prisma = {
    $transaction: async (operations) => Promise.all(operations),
    authToken: { updateMany: async () => ({ count: 0 }), create: async ({ data }) => data },
    user: { findUnique: async () => ({ id: 'user-2', email: 'admin@example.com', passwordHash, mfaEnabledAt: null }) },
    workspaceMembership: { findMany: async () => [{ role: 'ADMIN', workspace: { id: 'ws-1', name: 'Workspace', slug: 'workspace' } }] },
  };
  const service = new AuthService(prisma, jwt, {});
  const result = await service.login({ email: 'admin@example.com', password: 'a-long-test-password' });
  assert.equal(result.mfaSetupRequired, true);
});

test('a replayed MFA challenge rolls back recovery-code consumption', async () => {
  const state = { recoveryCodeUsed: false, challengeUsed: true, sessionsCreated: 0 };
  const tx = {
    mfaRecoveryCode: {
      updateMany: async () => {
        if (state.recoveryCodeUsed) return { count: 0 };
        state.recoveryCodeUsed = true;
        return { count: 1 };
      },
    },
    authToken: {
      updateMany: async () => state.challengeUsed ? { count: 0 } : { count: 1 },
    },
  };
  const prisma = {
    $transaction: async (callback) => {
      const before = { ...state };
      try {
        return await callback(tx);
      } catch (error) {
        Object.assign(state, before);
        throw error;
      }
    },
    user: {
      findUnique: async () => ({
        id: 'user-3',
        email: 'creator@example.com',
        displayName: 'Creator',
        emailVerifiedAt: new Date(),
        mfaSecretEncrypted: 'encrypted-secret',
        mfaEnabledAt: new Date(),
        mfaLastUsedStep: null,
      }),
    },
    workspaceMembership: { findMany: async () => [] },
    userSession: {
      create: async () => {
        state.sessionsCreated += 1;
        throw new Error('A replayed challenge must not create a session');
      },
    },
  };
  const jwt = {
    verifyAsync: async () => ({ sub: 'user-3', purpose: 'mfa_challenge', jti: 'challenge-token-id' }),
  };
  const service = new AuthService(prisma, jwt, {});

  await assert.rejects(
    () => service.completeMfaLogin('signed-challenge', undefined, 'RECOVERY-CODE-123'),
    /already been used or expired/,
  );
  assert.equal(state.recoveryCodeUsed, false, 'recovery-code consumption must roll back with the failed challenge claim');
  assert.equal(state.sessionsCreated, 0);
});
