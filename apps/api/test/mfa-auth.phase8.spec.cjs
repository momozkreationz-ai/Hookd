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
