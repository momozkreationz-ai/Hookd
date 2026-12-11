// Deterministic test-only key: production must supply its own secret via deployment configuration.
process.env.MFA_RECOVERY_PEPPER ??= Buffer.alloc(32, 7).toString('base64');

const test = require('node:test');
const assert = require('node:assert/strict');
const argon2 = require('argon2');
const { AuthService } = require('../dist/auth/auth.service.js');

const jwt = {};

test('workspace owners without MFA receive setup challenge and no session', async () => {
  const passwordHash = await argon2.hash('a-long-test-password', { type: argon2.argon2id });
  let sessionCreated = false;
  let createdToken;
  const prisma = {
    $transaction: async (operations) => Promise.all(operations),
    authToken: { updateMany: async () => ({ count: 0 }), create: async ({ data }) => { createdToken = data; return data; } },
    user: { findUnique: async () => ({ id: 'user-1', email: 'owner@example.com', passwordHash, mfaEnabledAt: null }) },
    workspaceMembership: { findMany: async () => [{ role: 'OWNER', workspace: { id: 'ws-1', name: 'Workspace', slug: 'workspace' } }] },
    userSession: { create: async () => { sessionCreated = true; throw new Error('A session must not be created before MFA setup'); } },
  };
  const service = new AuthService(prisma, jwt, {});
  const result = await service.login({ email: 'owner@example.com', password: 'a-long-test-password' });
  assert.equal(result.mfaSetupRequired, true);
  assert.equal(typeof result.mfaSetupToken, 'string');
  assert.equal(createdToken.purpose, 'MFA_SETUP');
  assert.equal(createdToken.tokenHash.length, 64);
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

test('MFA setup challenges are verified against unexpired, unused database tokens', async () => {
  const service = new AuthService({
    authToken: { findUnique: async () => ({ userId: 'user-setup', purpose: 'MFA_SETUP', usedAt: null, expiresAt: new Date(Date.now() + 60_000) }) },
  }, jwt, {});
  assert.equal(await service.verifyMfaSetupToken('opaque-setup-token'), 'user-setup');
  const expired = new AuthService({
    authToken: { findUnique: async () => ({ userId: 'user-setup', purpose: 'MFA_SETUP', usedAt: null, expiresAt: new Date(Date.now() - 1) }) },
  }, jwt, {});
  await assert.rejects(() => expired.verifyMfaSetupToken('expired-token'), /invalid or expired/);
  const replayed = new AuthService({
    authToken: { findUnique: async () => ({ userId: 'user-setup', purpose: 'MFA_SETUP', usedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }) },
  }, jwt, {});
  await assert.rejects(() => replayed.verifyMfaSetupToken('used-token'), /invalid or expired/);
});

test('MFA setup challenge is consumed atomically with enrollment', async () => {
  process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
  const { generateTotpSecret, encryptTotpSecret, totpAt } = require('../dist/auth/mfa.crypto.js');
  const secret = generateTotpSecret();
  const code = totpAt(secret).code;
  const state = { tokenUsed: false, enabled: false };
  const tx = {
    authToken: { updateMany: async () => {
      if (state.tokenUsed) return { count: 0 };
      state.tokenUsed = true;
      return { count: 1 };
    } },
    user: { updateMany: async () => {
      if (state.enabled) return { count: 0 };
      state.enabled = true;
      return { count: 1 };
    } },
    mfaRecoveryCode: { deleteMany: async () => ({}), createMany: async () => ({ count: 10 }) },
  };
  const prisma = {
    user: { findUnique: async () => ({ email: 'owner@example.com', mfaSecretEncrypted: encryptTotpSecret(secret), mfaEnabledAt: null }) },
    $transaction: async (callback) => {
      const before = { ...state };
      try { return await callback(tx); }
      catch (error) { Object.assign(state, before); throw error; }
    },
  };
  const service = new AuthService(prisma, jwt, {});
  await service.confirmMfaSetup('user-setup', code, undefined, 'setup-token-hash');
  assert.equal(state.tokenUsed, true);
  assert.equal(state.enabled, true);
  await assert.rejects(
    () => service.confirmMfaSetup('user-setup', code, undefined, 'setup-token-hash'),
    /already been used or expired/,
  );
  assert.equal(state.tokenUsed, true);
  assert.equal(state.enabled, true);
});
