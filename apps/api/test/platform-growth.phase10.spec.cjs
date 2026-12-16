const test = require('node:test');
const assert = require('node:assert/strict');
const { PlatformAnalyticsService } = require('../dist/platforms/platform-analytics.service.js');

const date = value => new Date(value);
function fixture({ membership = { role: 'OWNER', workspace: { status: 'ACTIVE' } }, channels = [], accounts = [], otherPublishedMedia = [], youtubePublishedMedia = [] } = {}) {
  const queries = {};
  const service = new PlatformAnalyticsService({
    workspaceMembership: { findUnique: async () => membership },
    youTubeChannel: { findMany: async args => { queries.channels = args; return channels; } },
    platformAccount: { findMany: async () => accounts },
    platformMediaItem: { findMany: async args => { queries.platformMedia = args; return otherPublishedMedia; }, count: async () => 0 },
    youTubeVideo: { findMany: async args => { queries.youtubeVideos = args; return youtubePublishedMedia; }, count: async () => 0 },
  });
  service.queries = queries;
  return service;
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

test('growth summary reports publishing cadence from source publication dates per platform', async () => {
  const now = new Date();
  const service = fixture({
    otherPublishedMedia: [
      { publishedAt: date(now.getTime() - 2 * 86_400_000), account: { platform: 'TIKTOK' } },
      { publishedAt: date(now.getTime() - 5 * 86_400_000), account: { platform: 'TIKTOK' } },
      { publishedAt: date(now.getTime() - 3 * 86_400_000), account: { platform: 'INSTAGRAM' } },
    ],
    youtubePublishedMedia: [
      { publishedAt: date(now.getTime() - 4 * 86_400_000) },
    ],
  });
  const result = await service.growthSummary('user-1', 'workspace-1', 7);
  assert.deepEqual(result.publishingCadence.map(row => [row.platform, row.publishedPosts]), [
    ['YOUTUBE', 1], ['TIKTOK', 2], ['INSTAGRAM', 1],
  ]);
  assert.equal(result.publishingCadence[0].averagePerWeek, 1);
  assert.ok(result.publishingCadence.every(row => row.status === 'OBSERVED_SOURCE_RECORDS' && row.coverage === 'SYNCED_MEDIA_RECORDS_ONLY'));
});


test('growth summary excludes YouTube records after the workspace connection is revoked', async () => {
  const service = fixture();
  await service.growthSummary('user-1', 'workspace-1', 30);
  assert.deepEqual(service.queries.channels.where, { workspaceId: 'workspace-1', credential: { revokedAt: null } });
  assert.deepEqual(service.queries.platformMedia.where.account, { workspaceId: 'workspace-1', revokedAt: null });
  assert.deepEqual(service.queries.youtubeVideos.where.channel, { workspaceId: 'workspace-1', credential: { revokedAt: null } });
});


test('workspace media retains previously synced records after account disconnect', async () => {
  const service = fixture();
  await service.listWorkspaceMedia('user-1', 'workspace-1', {});
  assert.deepEqual(service.queries.platformMedia.where.account, { workspaceId: 'workspace-1' });
  assert.deepEqual(service.queries.youtubeVideos.where.channel, { workspaceId: 'workspace-1' });
});
