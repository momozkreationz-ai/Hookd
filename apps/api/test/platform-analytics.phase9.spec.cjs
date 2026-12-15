const test = require('node:test');
const assert = require('node:assert/strict');
const { PlatformAnalyticsService } = require('../dist/platforms/platform-analytics.service.js');

function fixture({ membership = { role: 'OWNER', workspace: { status: 'ACTIVE' } }, media = [], onMediaQuery = () => {} } = {}) {
  return new PlatformAnalyticsService({
    workspaceMembership: { findUnique: async () => membership },
    platformMediaItem: { findMany: async (args) => { onMediaQuery(args); return media; }, count: async () => media.length },
    youTubeVideo: { findMany: async () => [], count: async () => 0 },
  });
}

test('workspace media returns normalized metrics and preserves a genuine zero', async () => {
  let mediaQuery;
  const service = fixture({ onMediaQuery: args => { mediaQuery = args; }, media: [{
    id: 'media-1', externalMediaId: 'tt-1', title: 'Creator video', caption: null,
    mediaType: 'VIDEO', permalink: 'https://example.invalid/video', thumbnailUrl: null,
    publishedAt: new Date('2026-12-01T00:00:00.000Z'),
    account: { id: 'account-1', platform: 'TIKTOK', externalAccountId: 'creator-1', username: 'creator', displayName: 'Creator' },
    snapshots: [{ metrics: { VIEWS: 0, LIKES: 12 }, availableMetrics: ['VIEWS', 'LIKES'], missingMetrics: ['COMMENTS', 'SHARES', 'SAVES', 'REACH', 'IMPRESSIONS'], source: 'TIKTOK', sourceVersion: 'video-list-v2', capturedAt: new Date('2026-12-02T00:00:00.000Z') }],
  }] });
  const result = await service.listWorkspaceMedia('user-1', 'workspace-1', {});
  assert.equal(result.items.length, 1);
  assert.equal(mediaQuery.where.account.revokedAt, undefined, 'disconnected accounts retain historical media until permanent deletion');
  assert.deepEqual(result.items[0].metrics.VIEWS, { value: 0, available: true });
  assert.equal(result.items[0].metrics.LIKES.value, 12);
  assert.equal(result.items[0].metrics.COMMENTS.value, null);
  assert.equal(result.items[0].metrics.COMMENTS.available, false);
  assert.equal(result.items[0].provenance.source, 'TIKTOK');
  assert.match(result.metricSemantics, /never treated as zero/);
});

test('workspace media does not expose data for a missing or inactive workspace membership', async () => {
  const absent = fixture({ membership: null });
  await assert.rejects(() => absent.listWorkspaceMedia('user-1', 'workspace-1', {}), error => error.getStatus() === 404);
  const inactive = fixture({ membership: { role: 'OWNER', workspace: { status: 'SUSPENDED' } } });
  await assert.rejects(() => inactive.listWorkspaceMedia('user-1', 'workspace-1', {}), error => error.getStatus() === 404);
});
