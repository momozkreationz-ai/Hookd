const test = require('node:test');
const assert = require('node:assert/strict');
const { PlatformRegistryService } = require('../dist/platforms/platform-registry.service.js');

function fixture({ membership = { role: 'OWNER', workspace: { status: 'ACTIVE' } }, credential = null } = {}) {
  const prisma = {
    workspaceMembership: { findUnique: async () => membership },
    youTubeCredential: { findUnique: async () => credential },
    platformAccount: { findFirst: async () => null },
  };
  return new PlatformRegistryService(prisma);
}

test('platform registry is workspace-member scoped and reports honest platform capability states', async () => {
  const original = {
    id: process.env.GOOGLE_CLIENT_ID,
    secret: process.env.GOOGLE_CLIENT_SECRET,
    redirect: process.env.GOOGLE_REDIRECT_URI,
    key: process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY,
  };
  process.env.GOOGLE_CLIENT_ID = 'test-client';
  process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_REDIRECT_URI = 'https://example.invalid/callback';
  process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
  try {
    const platforms = await fixture().listForWorkspace('user-1', 'workspace-1');
    assert.deepEqual(platforms.map(item => item.platform), ['YOUTUBE', 'TIKTOK', 'INSTAGRAM']);
    assert.equal(platforms[0].state, 'AVAILABLE');
    assert.equal(platforms[0].implemented, true);
    assert.equal(platforms[1].state, 'NOT_IMPLEMENTED');
    assert.equal(platforms[2].state, 'NOT_IMPLEMENTED');
    assert.equal(platforms[1].implemented, false);
    assert.equal(platforms[2].implemented, false);
    assert.deepEqual(platforms[1].capabilities, []);
    assert.deepEqual(platforms[2].capabilities, []);
    assert.ok(platforms[1].unavailableCapabilities.includes('OWNED_MEDIA_INSIGHTS'));
    assert.ok(!JSON.stringify(platforms).includes('test-secret'));
  } finally {
    for (const [key, value] of Object.entries({ GOOGLE_CLIENT_ID: original.id, GOOGLE_CLIENT_SECRET: original.secret, GOOGLE_REDIRECT_URI: original.redirect, YOUTUBE_TOKEN_ENCRYPTION_KEY: original.key })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('platform registry reports a connected YouTube account without exposing credentials', async () => {
  const platforms = await fixture({ credential: { id: 'credential-1', revokedAt: null } }).listForWorkspace('user-1', 'workspace-1');
  assert.equal(platforms[0].state, 'CONNECTED');
  assert.equal(platforms[0].platform, 'YOUTUBE');
  assert.equal(JSON.stringify(platforms).includes('credential-1'), false);
});

test('platform registry hides inactive or non-member workspaces', async () => {
  const inactive = fixture({ membership: { role: 'OWNER', workspace: { status: 'SUSPENDED' } } });
  await assert.rejects(() => inactive.listForWorkspace('user-1', 'workspace-1'), error => error.getStatus() === 404);
  const absent = fixture({ membership: null });
  await assert.rejects(() => absent.listForWorkspace('user-1', 'workspace-1'), error => error.getStatus() === 404);
});
