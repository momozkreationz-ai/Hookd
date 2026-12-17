const test = require('node:test');
const assert = require('node:assert/strict');
const { PlatformRegistryService } = require('../dist/platforms/platform-registry.service.js');

function service({ scopes = [], revokedAt = null, tiktok = null, instagram = null, membership = { role: 'OWNER', workspace: { status: 'ACTIVE' } } } = {}) {
  return new PlatformRegistryService({
    workspaceMembership: { findUnique: async () => membership },
    youTubeCredential: { findUnique: async () => ({ id: 'youtube-credential', revokedAt, scopes }) },
    platformAccount: { findFirst: async ({ where }) => where.platform === 'TIKTOK' ? tiktok : instagram },
  });
}

test('platform registry reports YouTube audience insights supported only with both required scopes', async () => {
  const result = await service({
    scopes: [
      'https://www.googleapis.com/auth/yt-analytics.readonly',
      'https://www.googleapis.com/auth/youtube.readonly',
    ],
  }).listForWorkspace('user-1', 'workspace-1');
  const youtube = result.find(platform => platform.platform === 'YOUTUBE');
  assert.ok(youtube.capabilities.includes('AUDIENCE_INSIGHTS'));
  assert.equal(youtube.capabilityStates.AUDIENCE_INSIGHTS, 'SUPPORTED');
});

test('platform registry reports YouTube audience permission as required when either scope is missing', async () => {
  const result = await service({
    scopes: ['https://www.googleapis.com/auth/yt-analytics.readonly'],
  }).listForWorkspace('user-1', 'workspace-1');
  const youtube = result.find(platform => platform.platform === 'YOUTUBE');
  assert.equal(youtube.capabilityStates.AUDIENCE_INSIGHTS, 'PERMISSION_REQUIRED');
});

test('platform registry explicitly marks TikTok and Instagram analytics unavailable', async () => {
  const result = await service({
    tiktok: { id: 'tiktok-account' },
    instagram: { id: 'instagram-account' },
  }).listForWorkspace('user-1', 'workspace-1');
  for (const platform of result.filter(item => item.platform !== 'YOUTUBE')) {
    assert.equal(platform.state, 'NOT_IMPLEMENTED');
    assert.equal(platform.capabilityStates.OWNED_MEDIA_INSIGHTS, 'NOT_APPLICABLE');
    assert.equal(platform.capabilityStates.AUDIENCE_INSIGHTS, 'NOT_APPLICABLE');
  }
});

test('platform registry rejects users outside an active workspace', async () => {
  await assert.rejects(
    () => service({ membership: null }).listForWorkspace('user-1', 'workspace-1'),
    error => error.getStatus() === 404,
  );
});
