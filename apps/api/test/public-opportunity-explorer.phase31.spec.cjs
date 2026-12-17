const test = require('node:test');
const assert = require('node:assert/strict');
const { CreatorDiscoveryService } = require('../dist/intelligence/creator-discovery.service');

test('public opportunity explorer uses cached public evidence without a connected channel or provider calls', async () => {
  const collectedAt = new Date();
  let youtubeQueries = 0;
  let usageLimitCalls = 0;
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    youTubeChannel: { findFirst: async () => { youtubeQueries += 1; throw new Error('channel lookup must not occur'); } },
    creatorResearchRecord: { findMany: async () => [
      { id: 'trend-1', researchType: 'MARKET_TRENDS', collectedAt, expiresAt: new Date(Date.now()+3600000),
        result: { cacheVersion: 4, cohortSize: 3, coverage: 'partial_sample',
          topics: [{ topic: 'video editing', currentVideoCount: 8, currentChannelCount: 3, previousVideoCount: 4, publishingChange: 1, status: 'accelerating', exampleTitles: ['Video editing basics'] }],
          topVideos: [{ videoId: 'v1', channelId: 'c1', channelTitle: 'Creator One', title: 'Video editing basics for beginners', views: 12000, viewsPerDayProxy: 100, engagementRate: 0.03, durationSeconds: 300 }] } },
      { id: 'competitor-1', researchType: 'COMPETITORS', collectedAt, expiresAt: new Date(Date.now()+3600000),
        result: { candidates: [{ channelId: 'c1', title: 'Video Editing Lab', description: 'Video editing tutorials', customUrl: '@editinglab' }] } },
    ] },
  };
  const billing = { assertFeature: async () => {}, assertUsageLimit: async () => { usageLimitCalls += 1; }, recordUsage: async () => { throw new Error('must not meter cached read'); } };
  const service = new CreatorDiscoveryService(prisma, billing);
  const result = await service.publicOpportunities('user-1', 'workspace-1', 'video editing');
  assert.equal(result.status, 'AVAILABLE');
  assert.equal(result.connectedChannelRequired, false);
  assert.equal(result.cacheOnly, true);
  assert.equal(result.count, 1);
  assert.equal(result.opportunities[0].topic, 'video editing');
  assert.equal(result.opportunities[0].publicVideoExamples[0].videoId, 'v1');
  assert.equal(result.opportunities[0].publicCreators[0].channelId, 'c1');
  assert.equal(result.opportunities[0].researchPriority > 0, true);
  assert.equal(youtubeQueries, 0);
  assert.equal(usageLimitCalls, 0);
  assert.match(result.limitations.join(' '), /not search volume, audience demand/);
});

test('public opportunity explorer reports missing cache without inventing opportunities', async () => {
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    creatorResearchRecord: { findMany: async () => [] },
  };
  const billing = { assertFeature: async () => {} };
  const service = new CreatorDiscoveryService(prisma, billing);
  const result = await service.publicOpportunities('user-1', 'workspace-1');
  assert.equal(result.status, 'NO_CACHED_PUBLIC_RESEARCH');
  assert.equal(result.count, 0);
  assert.deepEqual(result.opportunities, []);
});

\ntest('Phase 32 content-gap analysis compares cached market evidence without provider calls or metering', async () => {
  const collectedAt = new Date();
  let usageWrites = 0;
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    creatorResearchRecord: { findMany: async () => [
      { id: 'competitors', researchType: 'COMPETITORS', collectedAt, expiresAt: new Date(Date.now()+3600000),
        result: { candidates: [
          { channelId: 'c1', title: 'Solo Editing Lab', description: 'Video editing tutorials', customUrl: '@soloediting' },
          { channelId: 'c2', title: 'Creator Studio', description: 'Creator education', customUrl: '@creatorstudio' },
          { channelId: 'c3', title: 'Camera School', description: 'Photography lessons', customUrl: '@cameraschool' },
        ] } },
      { id: 'trends', researchType: 'MARKET_TRENDS', collectedAt, expiresAt: new Date(Date.now()+3600000),
        result: { cacheVersion: 4, cohortSize: 3, coverage: 'multi_channel_public_sample', sampledVideoCount: 3,
          topics: [
            { topic: 'video editing', currentVideoCount: 2, currentChannelCount: 1, previousVideoCount: 1, publishingChange: 1, status: 'accelerating', exampleTitles: ['Video editing workflow'] },
            { topic: 'photography lighting', currentVideoCount: 8, currentChannelCount: 5, previousVideoCount: 6, publishingChange: 0.33, status: 'observed', exampleTitles: ['Photography lighting guide'] },
          ],
          topVideos: [
            { videoId: 'v1', channelId: 'c1', channelTitle: 'Solo Editing Lab', title: 'Video editing workflow for beginners', views: 12000, viewsPerDayProxy: 100, engagementRate: 0.03, durationSeconds: 300 },
            { videoId: 'v2', channelId: 'c3', channelTitle: 'Camera School', title: 'Photography lighting guide', views: 9000, viewsPerDayProxy: 80, engagementRate: 0.04, durationSeconds: 240 },
          ] } },
    ] },
  };
  const billing = { assertFeature: async () => {}, recordUsage: async () => { usageWrites += 1; } };
  const service = new CreatorDiscoveryService(prisma, billing);
  const result = await service.contentGaps('user-1', 'workspace-1');
  assert.equal(result.status, 'AVAILABLE');
  assert.equal(result.connectedChannelRequired, false);
  assert.equal(result.cacheOnly, true);
  assert.equal(result.count, 2);
  const editing = result.gaps.find(item => item.topic === 'video editing');
  assert.equal(editing.signal, 'LIMITED_COMPETITOR_COVERAGE_IN_SAMPLE');
  assert.equal(editing.publicVideoExamples[0].videoId, 'v1');
  assert.equal(editing.matchingCreators[0].channelId, 'c1');
  const photography = result.gaps.find(item => item.topic === 'photography lighting');
  assert.equal(photography.signal, 'WIDELY_COVERED_IN_SAMPLE');
  assert.equal(usageWrites, 0);
  assert.ok(result.limitations.some(item => /not proof of low competition/i.test(item)));
});

test('Phase 32 content-gap analysis returns an honest empty state when cached research is absent', async () => {
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    creatorResearchRecord: { findMany: async () => [] },
  };
  const service = new CreatorDiscoveryService(prisma, { assertFeature: async () => {} });
  const result = await service.contentGaps('user-1', 'workspace-1');
  assert.equal(result.status, 'NO_CACHED_PUBLIC_RESEARCH');
  assert.equal(result.count, 0);
  assert.deepEqual(result.gaps, []);
});
