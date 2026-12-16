const test = require('node:test');
const assert = require('node:assert/strict');
const { PlatformAnalyticsService } = require('../dist/platforms/platform-analytics.service.js');

const date = value => new Date(value);
function fixture({ membership = { role: 'OWNER', workspace: { status: 'ACTIVE' } }, channels = [], accounts = [] } = {}) {
  return new PlatformAnalyticsService({
    workspaceMembership: { findUnique: async () => membership },
    youTubeChannel: { findMany: async () => channels },
    platformAccount: { findMany: async () => accounts },
    platformMediaItem: { findMany: async () => [], count: async () => 0 },
    youTubeVideo: { findMany: async () => [], count: async () => 0 },
  });
}

test('growth summary calculates changes only from a baseline and a newer in-window snapshot', async () => {
  const now = Date.now();
  const baselineAt = date(now - 40 * 86_400_000);
  const latestAt = date(now - 2 * 86_400_000);
  const service = fixture({ channels: [{
    id: 'channel-1', title: 'Creator channel', platformId: 'UC123',
    snapshots: [
      { capturedAt: latestAt, viewCount: 1500n, subscriberCount: 120n, videoCount: 20n },
      { capturedAt: baselineAt, viewCount: 1000n, subscriberCount: 100n, videoCount: 18n },
    ],
  }] });
  const result = await service.growthSummary('user-1', 'workspace-1', 30);
  assert.equal(result.channelGrowth[0].change.status, 'COMPARABLE_SNAPSHOTS');
  assert.equal(result.channelGrowth[0].change.views, 500);
  assert.equal(result.channelGrowth[0].change.subscribers, 20);
  assert.equal(result.channelGrowth[0].change.videos, 2);
  assert.equal(result.audienceInsights.demographics, null);
});

test('growth summary marks missing history rather than reporting zero change', async () => {
  const service = fixture({ channels: [{
    id: 'channel-1', title: 'Creator channel', platformId: 'UC123',
    snapshots: [{ capturedAt: date(Date.now() - 2 * 86_400_000), viewCount: 1500n, subscriberCount: null, videoCount: 20n }],
  }] });
  const result = await service.growthSummary('user-1', 'workspace-1', 30);
  assert.equal(result.channelGrowth[0].change.status, 'INSUFFICIENT_HISTORY');
  assert.equal(result.channelGrowth[0].change.views, null);
  assert.equal(result.channelGrowth[0].change.subscribers, null);
});

test('growth summary marks old observations as stale', async () => {
  const service = fixture({ channels: [{
    id: 'channel-1', title: 'Creator channel', platformId: 'UC123',
    snapshots: [{ capturedAt: date(Date.now() - 45 * 86_400_000), viewCount: 1500n, subscriberCount: 100n, videoCount: 20n }],
  }] });
  const result = await service.growthSummary('user-1', 'workspace-1', 30);
  assert.equal(result.channelGrowth[0].change.status, 'STALE_SNAPSHOT');
  assert.equal(result.channelGrowth[0].change.views, null);
});

test('growth summary is workspace-member scoped and reports connected platform coverage', async () => {
  const absent = fixture({ membership: null });
  await assert.rejects(() => absent.growthSummary('user-1', 'workspace-1'), error => error.getStatus() === 404);
  const service = fixture({ accounts: [
    { id: 'tt-1', platform: 'TIKTOK', displayName: 'TikTok creator', username: 'creator', lastSyncedAt: null },
    { id: 'ig-1', platform: 'INSTAGRAM', displayName: 'Instagram creator', username: 'creator', lastSyncedAt: null },
  ] });
  const result = await service.growthSummary('user-1', 'workspace-1');
  assert.equal(result.dataCoverage.connectedTikTokOrInstagramAccounts, 2);
  assert.deepEqual(result.connectedAccounts.map(account => account.platform), ['TIKTOK', 'INSTAGRAM']);
});
