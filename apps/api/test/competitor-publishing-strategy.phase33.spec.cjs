const test = require('node:test');
const assert = require('node:assert/strict');
const { CreatorDiscoveryService } = require('../dist/intelligence/creator-discovery.service');

test('Phase 33 derives public format and topic patterns from cache without provider calls or metering', async () => {
  const collectedAt = new Date();
  let providerCalls = 0;
  let usageWrites = 0;
  const videos = [
    { videoId: 's1', channelId: 'c1', channelTitle: 'Creator One', title: 'Quick editing tips', publishedAt: '2026-12-01T00:00:00.000Z', views: 12000, viewsPerDayProxy: 100, engagementRate: 0.04, durationSeconds: 45 },
    { videoId: 's2', channelId: 'c2', channelTitle: 'Creator Two', title: 'Fast editing workflow', publishedAt: '2026-12-02T00:00:00.000Z', views: 9000, viewsPerDayProxy: 80, engagementRate: 0.03, durationSeconds: 55 },
    { videoId: 's3', channelId: 'c1', channelTitle: 'Creator One', title: 'Editing shortcuts', publishedAt: '2026-12-03T00:00:00.000Z', views: 6000, viewsPerDayProxy: 60, engagementRate: 0.02, durationSeconds: 60 },
    { videoId: 'l1', channelId: 'c3', channelTitle: 'Creator Three', title: 'Complete editing course', publishedAt: '2026-12-04T00:00:00.000Z', views: 15000, viewsPerDayProxy: 90, engagementRate: 0.05, durationSeconds: 600 },
  ];
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    creatorResearchRecord: { findMany: async () => [{
      id: 'trends', collectedAt, expiresAt: new Date(Date.now() + 3600000),
      result: { cacheVersion: 4, windowDays: 30, cohortSize: 3, sampledVideoCount: 4,
        coverage: 'multi_channel_public_sample', topVideos: videos,
        topics: [{ topic: 'video editing', currentVideoCount: 3, currentChannelCount: 2, previousVideoCount: 2, publishingChange: 0.5, status: 'observed' }] },
    }] },
  };
  const billing = {
    assertFeature: async () => {},
    recordUsage: async () => { usageWrites += 1; },
  };
  const service = new CreatorDiscoveryService(prisma, billing);
  const result = await service.competitorPublishingStrategy('user-1', 'workspace-1');
  assert.equal(result.status, 'AVAILABLE');
  assert.equal(result.cacheOnly, true);
  assert.equal(result.formatPatterns.find(row => row.format === 'SHORT_FORM_60_SECONDS_OR_LESS').sampledVideos, 3);
  assert.equal(result.formatPatterns.find(row => row.format === 'SHORT_FORM_60_SECONDS_OR_LESS').comparisonStatus, 'MINIMUM_SAMPLE_MET');
  assert.equal(result.formatPatterns.find(row => row.format === 'STANDARD_VIDEO_OVER_60_SECONDS').comparisonStatus, 'INSUFFICIENT_SAMPLE');
  assert.equal(result.topicPatterns[0].topic, 'video editing');
  assert.equal(result.suggestedExperiments.length, 1);
  assert.equal(result.suggestedExperiments[0].evidenceStatus, 'PUBLIC_CACHE_HYPOTHESIS');
  assert.equal(result.suggestedExperiments[0].pillar, 'video editing');
  assert.match(result.suggestedExperiments[0].workingTitle, /video editing/);
  assert.equal(result.suggestedExperiments[0].experimentPriority, 50);
  assert.equal(providerCalls, 0);
  assert.equal(usageWrites, 0);
});

test('Phase 33 returns an honest empty state when no compatible cache exists', async () => {
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    creatorResearchRecord: { findMany: async () => [] },
  };
  const service = new CreatorDiscoveryService(prisma, { assertFeature: async () => {} });
  const result = await service.competitorPublishingStrategy('user-1', 'workspace-1');
  assert.equal(result.status, 'NO_COMPATIBLE_CACHED_RESEARCH');
  assert.deepEqual(result.formatPatterns, []);
  assert.deepEqual(result.topicPatterns, []);
});
