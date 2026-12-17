const test = require('node:test');
const assert = require('node:assert/strict');
const { CreatorMarketIntelligenceService } = require('../dist/intelligence/creator-market-intelligence.service.js');

function makeService(cachedRecord) {
  let usageLimitCalls = 0;
  let usageMeterCalls = 0;
  let lookupArgs;
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    creatorResearchRecord: { findFirst: async args => { lookupArgs = args; return cachedRecord; } },
  };
  const billing = {
    assertFeature: async () => {},
    assertUsageLimit: async () => { usageLimitCalls += 1; },
    recordUsage: async () => { usageMeterCalls += 1; },
  };
  const service = new CreatorMarketIntelligenceService(prisma, billing);
  service.youtube = () => { throw new Error('YouTube API must not be called for a cache hit'); };
  return {
    service,
    get usageLimitCalls() { return usageLimitCalls; },
    get usageMeterCalls() { return usageMeterCalls; },
    get lookupArgs() { return lookupArgs; },
  };
}

test('competitor discovery returns a fresh workspace cache without spending YouTube quota or usage allowance', async () => {
  const cached = {
    id: 'research-competitors-1',
    collectedAt: new Date(),
    result: {
      candidates: [{ channelId: 'UC1234567890', title: 'Cooking Channel', viewCount: 12345 }],
      quotaUnits: 101,
      coverage: 'limited_sample',
    },
  };
  const fixture = makeService(cached);
  const result = await fixture.service.discoverCompetitors('user-1', 'workspace-1', '  cooking videos  ');
  assert.equal(result.cacheHit, true);
  assert.equal(result.quotaUnits, 0);
  assert.equal(result.cachedQuotaUnits, 101);
  assert.equal(result.query, 'cooking videos');
  assert.equal(result.candidates[0].channelId, 'UC1234567890');
  assert.equal(fixture.usageLimitCalls, 0);
  assert.equal(fixture.usageMeterCalls, 0);
  assert.equal(fixture.lookupArgs.where.researchType, 'COMPETITORS');
  assert.equal(fixture.lookupArgs.where.query, 'cooking videos');
  assert.equal(fixture.lookupArgs.where.workspaceId, 'workspace-1');
  assert.ok(fixture.lookupArgs.where.collectedAt.gt instanceof Date);
});

test('market trends returns a fresh cached analysis without repeating expensive searches', async () => {
  const collectedAt = new Date().toISOString();
  const cached = {
    id: 'research-trends-1',
    collectedAt: new Date(collectedAt),
    result: {
      cacheVersion: 4,
      windowDays: 30,
      comparisonWindow: 'preceding 30 days',
      cohortSize: 6,
      videosAnalyzed: 180,
      sampledVideoCount: 1,
      topVideos: [{ videoId: 'public-video-1', title: 'Example public title', viewsPerDayProxy: 120 }],
      quotaUnits: 606,
      collectedAt,
      coverage: 'multi_channel_public_sample',
      topics: [{ topic: 'tutorials', currentVideoCount: 12 }],
      methodology: 'Public title sample',
      limitations: ['Sample is not the complete market.'],
    },
  };
  const fixture = makeService(cached);
  const result = await fixture.service.marketTrends('user-1', 'workspace-1', 30);
  assert.equal(result.cacheHit, true);
  assert.equal(result.quotaUnits, 0);
  assert.equal(result.cachedQuotaUnits, 606);
  assert.equal(result.cohortSize, 6);
  assert.equal(result.topics[0].topic, 'tutorials');
  assert.equal(result.topVideos[0].videoId, 'public-video-1');
  assert.equal(result.sampledVideoCount, 1);
  assert.equal(fixture.usageLimitCalls, 0);
  assert.equal(fixture.usageMeterCalls, 0);
  assert.equal(fixture.lookupArgs.where.researchType, 'MARKET_TRENDS');
  assert.equal(fixture.lookupArgs.where.query, '30');
  assert.ok(fixture.lookupArgs.where.collectedAt.gt instanceof Date);
});
