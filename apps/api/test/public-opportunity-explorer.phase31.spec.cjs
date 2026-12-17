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
