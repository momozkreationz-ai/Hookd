const test = require('node:test');
const assert = require('node:assert/strict');
const { IntelligenceService } = require('../dist/intelligence/intelligence.service.js');

const now = new Date('2026-12-17T00:00:00.000Z');
const previous = new Date('2026-12-15T00:00:00.000Z');

function observedVideo(id, deltaViews, baseViews = 100n) {
  return {
    id, platformId: id, title: id + ' title', publishedAt: new Date('2026-12-01T00:00:00.000Z'),
    tags: [], thumbnailUrl: null,
    snapshots: [
      { capturedAt: now, viewCount: baseViews + BigInt(deltaViews), likeCount: 10n, commentCount: 2n },
      { capturedAt: previous, viewCount: baseViews, likeCount: 5n, commentCount: 1n },
    ],
  };
}

function makeService(videos) {
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    youTubeChannel: { findFirst: async () => ({ id: 'channel-1', title: 'Test channel', snapshots: [] }) },
    youTubeVideo: { findMany: async () => videos },
  };
  return new IntelligenceService(prisma);
}

test('outlier analysis compares observed velocity only and excludes lifetime views/day proxies', async () => {
  const videos = [
    observedVideo('normal-1', 100),
    observedVideo('normal-2', 100),
    observedVideo('normal-3', 100),
    observedVideo('normal-4', 100),
    observedVideo('normal-5', 100),
    observedVideo('outlier', 600),
    {
      id: 'proxy-only', platformId: 'proxy-only', title: 'Proxy only video',
      publishedAt: new Date('2026-12-16T00:00:00.000Z'), tags: [], thumbnailUrl: null,
      snapshots: [{ capturedAt: now, viewCount: 50000n, likeCount: 500n, commentCount: 50n }],
    },
  ];
  const result = await makeService(videos).outliers('user-1', 'workspace-1');
  assert.equal(result.status, 'AVAILABLE');
  assert.equal(result.baselineSampleSize, 6);
  assert.equal(result.proxyOnlyVideos, 1);
  assert.equal(result.baselineDailyViews, 50);
  assert.equal(result.count, 1);
  assert.equal(result.items[0].platformId, 'outlier');
  assert.equal(result.items[0].outlierScore, 6);
  assert.equal(result.items[0].outlierClass, 'STRONG_OUTLIER');
  assert.equal(result.items[0].measurementBasis, 'OBSERVED_SNAPSHOT_DELTA');
  assert.equal(result.items[0].confidence, 'low');
});

test('outlier analysis refuses to classify a tiny snapshot cohort', async () => {
  const videos = [
    observedVideo('normal-1', 100),
    observedVideo('normal-2', 100),
    observedVideo('apparent-outlier', 10000),
    {
      id: 'proxy-only', platformId: 'proxy-only', title: 'Lifetime proxy',
      publishedAt: new Date('2026-12-16T00:00:00.000Z'), tags: [], thumbnailUrl: null,
      snapshots: [{ capturedAt: now, viewCount: 900000n, likeCount: null, commentCount: null }],
    },
  ];
  const result = await makeService(videos).outliers('user-1', 'workspace-1');
  assert.equal(result.status, 'INSUFFICIENT_DATA');
  assert.equal(result.baselineSampleSize, 3);
  assert.equal(result.count, 0);
  assert.equal(result.items.length, 0);
  assert.equal(result.confidence, 'insufficient');
});

test('outlier analysis excludes snapshot intervals shorter than one hour', async () => {
  const videos = Array.from({ length: 6 }, (_, index) => ({
    id: 'short-' + index, platformId: 'short-' + index, title: 'Short interval',
    publishedAt: new Date('2026-12-16T00:00:00.000Z'), tags: [], thumbnailUrl: null,
    snapshots: [
      { capturedAt: now, viewCount: 500n, likeCount: 20n, commentCount: 2n },
      { capturedAt: new Date(now.getTime() - 30 * 60 * 1000), viewCount: 100n, likeCount: 10n, commentCount: 1n },
    ],
  }));
  const result = await makeService(videos).outliers('user-1', 'workspace-1');
  assert.equal(result.status, 'INSUFFICIENT_DATA');
  assert.equal(result.baselineSampleSize, 0);
  assert.equal(result.count, 0);
});

test('outlier analysis does not divide by a zero-velocity baseline', async () => {
  const videos = Array.from({ length: 5 }, (_, index) => ({
    id: 'flat-' + index, platformId: 'flat-' + index, title: 'No observed growth',
    publishedAt: new Date('2026-12-16T00:00:00.000Z'), tags: [], thumbnailUrl: null,
    snapshots: [
      { capturedAt: now, viewCount: 100n, likeCount: 10n, commentCount: 1n },
      { capturedAt: previous, viewCount: 100n, likeCount: 10n, commentCount: 1n },
    ],
  }));
  const result = await makeService(videos).outliers('user-1', 'workspace-1');
  assert.equal(result.status, 'INSUFFICIENT_DATA');
  assert.equal(result.baselineSampleSize, 5);
  assert.equal(result.baselineDailyViews, 0);
  assert.equal(result.confidence, 'insufficient');
  assert.equal(result.count, 0);
});
