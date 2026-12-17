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
  service.youtube = () => { throw new Error('YouTube API must not be called for a benchmark cache hit'); };
  return {
    service,
    get usageLimitCalls() { return usageLimitCalls; },
    get usageMeterCalls() { return usageMeterCalls; },
    get lookupArgs() { return lookupArgs; },
  };
}

test('benchmark cache hit returns the saved cohort without spending YouTube quota or usage allowance', async () => {
  const collectedAt = new Date().toISOString();
  const cached = {
    id: 'benchmark-cache-1',
    collectedAt: new Date(collectedAt),
    result: {
      cacheVersion: 1,
      windowDays: 30,
      quotaUnits: 505,
      collectedAt,
      channelRows: [
        {
          channelId: 'UCcreator123456789',
          title: 'My channel',
          role: 'workspace_channel',
          subscribers: 12000,
          sampleSize: 20,
          medianViewsPerDay: 350,
          medianEngagementRate: 0.045,
          freshness: collectedAt,
          videos: [{ id: 'video-1', title: 'Example', publishedAt: collectedAt, views: 1000, likes: 45, comments: 4, durationSeconds: 600 }],
        },
        {
          channelId: 'UCcompetitor12345',
          title: 'Comparable channel',
          role: 'public_comparable_candidate',
          subscribers: 22000,
          sampleSize: 18,
          medianViewsPerDay: 500,
          medianEngagementRate: 0.052,
          freshness: collectedAt,
          videos: [],
        },
      ],
    },
  };
  const fixture = makeService(cached);
  const result = await fixture.service.benchmarks('user-1', 'workspace-1', 30);
  assert.equal(result.cacheHit, true);
  assert.equal(result.quotaUnits, 0);
  assert.equal(result.cachedQuotaUnits, 505);
  assert.equal(result.windowDays, 30);
  assert.equal(result.cohortSize, 2);
  assert.equal(result.coverage, 'comparative_sample');
  assert.equal(result.benchmarks[0].title, 'My channel');
  assert.equal(Object.hasOwn(result.benchmarks[0], 'videos'), false);
  assert.equal(fixture.usageLimitCalls, 0);
  assert.equal(fixture.usageMeterCalls, 0);
  assert.equal(fixture.lookupArgs.where.researchType, 'BENCHMARKS');
  assert.equal(fixture.lookupArgs.where.query, '30');
  assert.equal(fixture.lookupArgs.where.workspaceId, 'workspace-1');
  assert.ok(fixture.lookupArgs.where.collectedAt.gt instanceof Date);
  assert.ok(fixture.lookupArgs.where.expiresAt.gt instanceof Date);
});

test('benchmark cache is window-specific and rejects unsupported windows before cache lookup', async () => {
  const fixture = makeService(null);
  await assert.rejects(() => fixture.service.benchmarks('user-1', 'workspace-1', 14), /windowDays must be 7, 30, or 90/);
  assert.equal(fixture.lookupArgs, undefined);
  assert.equal(fixture.usageLimitCalls, 0);
});
