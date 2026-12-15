const test = require('node:test');
const assert = require('node:assert/strict');
const { PlatformOAuthService } = require('../dist/platforms/platform-oauth.service.js');

const original = {
  key: process.env.PLATFORM_TOKEN_ENCRYPTION_KEY,
  clientKey: process.env.TIKTOK_CLIENT_KEY,
  clientSecret: process.env.TIKTOK_CLIENT_SECRET,
  redirect: process.env.TIKTOK_REDIRECT_URI,
};

function setProviderConfig() {
  process.env.PLATFORM_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
  process.env.TIKTOK_CLIENT_KEY = 'test-client-key';
  process.env.TIKTOK_CLIENT_SECRET = 'test-client-secret';
  process.env.TIKTOK_REDIRECT_URI = 'https://api.example.test/api/v1/platforms/oauth/tiktok/callback';
}

function restoreEnvironment() {
  for (const [key, value] of Object.entries({
    PLATFORM_TOKEN_ENCRYPTION_KEY: original.key,
    TIKTOK_CLIENT_KEY: original.clientKey,
    TIKTOK_CLIENT_SECRET: original.clientSecret,
    TIKTOK_REDIRECT_URI: original.redirect,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

test('platform tokens are encrypted with authenticated AES-256-GCM and reject tampering', () => {
  setProviderConfig();
  try {
    const service = new PlatformOAuthService({});
    const encrypted = service.encrypt('provider-secret-token');
    assert.notEqual(encrypted, 'provider-secret-token');
    assert.equal(service.decrypt(encrypted), 'provider-secret-token');
    const parts = encrypted.split('.');
    parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
    assert.throws(() => service.decrypt(parts.join('.')));
  } finally {
    restoreEnvironment();
  }
});

test('TikTok authorization state is random, hashed, workspace-bound and short-lived', async () => {
  setProviderConfig();
  let stored;
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ role: 'OWNER', workspace: { status: 'ACTIVE' } }) },
    platformOAuthState: { create: async ({ data }) => { stored = data; return data; } },
  };
  try {
    const service = new PlatformOAuthService(prisma);
    const result = await service.authorizationUrl('user-7', 'workspace-9', 'TIKTOK');
    const url = new URL(result.authorizationUrl);
    const state = url.searchParams.get('state');
    assert.ok(state && state.length >= 40);
    assert.notEqual(stored.stateHash, state);
    assert.equal(stored.userId, 'user-7');
    assert.equal(stored.workspaceId, 'workspace-9');
    assert.equal(stored.platform, 'TIKTOK');
    assert.equal(stored.redirectUri, process.env.TIKTOK_REDIRECT_URI);
    assert.equal(result.expiresInSeconds, 600);
    assert.equal(url.searchParams.get('scope'), 'user.info.basic,user.info.profile,video.list');
    assert.ok(stored.expiresAt.getTime() > Date.now());
    assert.ok(stored.expiresAt.getTime() <= Date.now() + 10 * 60 * 1000 + 1000);
  } finally {
    restoreEnvironment();
  }
});

test('viewer can read connected accounts but cannot start a provider connection', async () => {
  setProviderConfig();
  let accountQuery;
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ role: 'VIEWER', workspace: { status: 'ACTIVE' } }) },
    platformAccount: { findMany: async ({ where }) => { accountQuery = where; return []; } },
    platformOAuthState: { create: async () => { throw new Error('viewer must not create OAuth state'); } },
  };
  try {
    const service = new PlatformOAuthService(prisma);
    assert.deepEqual(await service.listAccounts('viewer-1', 'workspace-2'), []);
    assert.equal(accountQuery.workspaceId, 'workspace-2');
    await assert.rejects(
      () => service.authorizationUrl('viewer-1', 'workspace-2', 'TIKTOK'),
      error => error.getStatus() === 403,
    );
  } finally {
    restoreEnvironment();
  }
});

test('OAuth callback rejects a state that another request has already consumed', async () => {
  setProviderConfig();
  const state = 'a-valid-random-state-for-test';
  const prisma = {
    platformOAuthState: {
      findUnique: async () => ({
        id: 'state-1', platform: 'TIKTOK', userId: 'user-1', workspaceId: 'workspace-1',
        redirectUri: process.env.TIKTOK_REDIRECT_URI, consumedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      }),
      updateMany: async () => ({ count: 0 }),
    },
  };
  try {
    const service = new PlatformOAuthService(prisma);
    await assert.rejects(
      () => service.callback('TIKTOK', 'authorization-code', state),
      error => error.getStatus() === 401,
    );
  } finally {
    restoreEnvironment();
  }
});

test('permanent account deletion removes imported media and metric snapshots after disconnect', async () => {
  let deleted = false;
  const account = { id: 'account-1', platform: 'INSTAGRAM', accessTokenEncrypted: 'encrypted-token', revokedAt: null };
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ role: 'OWNER', workspace: { status: 'ACTIVE' } }) },
    platformAccount: {
      findFirst: async () => account,
      updateMany: async () => ({ count: 1 }),
      delete: async () => { deleted = true; return account; },
    },
    platformMediaItem: { findMany: async () => [{ id: 'media-1' }, { id: 'media-2' }] },
    platformMetricSnapshot: { count: async () => 5 },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const service = new PlatformOAuthService(prisma);
  const result = await service.deleteAccountData('owner-1', 'workspace-1', 'account-1');
  assert.equal(deleted, true);
  assert.equal(result.mediaItemsDeleted, 2);
  assert.equal(result.metricSnapshotsDeleted, 5);
  assert.equal(result.providerRevocation, 'NOT_SUPPORTED_BY_CONNECTOR');
});
