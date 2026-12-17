const test = require('node:test');
const assert = require('node:assert/strict');
const { IntelligenceService } = require('../dist/intelligence/intelligence.service');
const { CreatorMarketIntelligenceService } = require('../dist/intelligence/creator-market-intelligence.service');

function fixture() {
  const queries = [];
  const prisma = {
    workspaceMembership: {
      findUnique: async () => ({ role: 'OWNER', workspace: { status: 'ACTIVE' } }),
    },
    youTubeChannel: {
      findFirst: async args => { queries.push(args); return null; },
    },
    creatorResearchRecord: { findFirst: async () => null },
  };
  const billing = {
    assertFeature: async () => ({ allowed: true }),
    assertUsageLimit: async () => ({ allowed: true }),
  };
  return { prisma, billing, queries };
}

test('workspace intelligence overview excludes revoked YouTube credentials', async () => {
  const { prisma, queries } = fixture();
  const service = new IntelligenceService(prisma);
  await assert.rejects(() => service.overview('user-1', 'workspace-1'), error => error.getStatus() === 404);
  assert.deepEqual(queries[0].where, { workspaceId: 'workspace-1', credential: { revokedAt: null } });
});

test('competitor benchmarks and market trends exclude revoked workspace channels', async () => {
  const { prisma, billing, queries } = fixture();
  const service = new CreatorMarketIntelligenceService(prisma, billing);
  await service.benchmarks('user-1', 'workspace-1', 30);
  await service.marketTrends('user-1', 'workspace-1', 30);
  assert.equal(queries.length, 2);
  assert.ok(queries.every(query => query.where.workspaceId === 'workspace-1'));
  assert.ok(queries.every(query => query.where.credential.revokedAt === null));
});

test('readiness exposes public-first capabilities without requiring a connected channel', async () => {
  const { prisma } = fixture();
  let researchQuery;
  prisma.youTubeChannel.findFirst = async args => {
    assert.deepEqual(args.where, { workspaceId: 'workspace-1', credential: { revokedAt: null } });
    return null;
  };
  prisma.creatorResearchRecord.findMany = async args => {
    researchQuery = args;
    return [{ researchType: 'COMPETITORS', collectedAt: new Date('2026-12-17T00:00:00.000Z') }];
  };
  const service = new IntelligenceService(prisma);
  const result = await service.readiness('user-1', 'workspace-1');
  assert.equal(result.hasConnectedChannel, false);
  assert.equal(result.channel, null);
  assert.equal(result.publicResearch.competitorResearchAvailable, true);
  assert.equal(result.publicResearch.marketTrendResearchAvailable, false);
  assert.deepEqual(researchQuery.where.researchType.in, ['COMPETITORS', 'MARKET_TRENDS']);
  assert.ok(researchQuery.where.expiresAt.gt instanceof Date);
  assert.equal(researchQuery.where.workspaceId, 'workspace-1');
  assert.ok(result.availableBeforeConnecting.includes('idea_to_niche_discovery'));
  assert.ok(result.requiresChannelConnection.includes('personalized_opportunity_ranking'));
});

test('readiness treats a connected channel with no indexed videos as connected but not analyzed', async () => {
  const { prisma } = fixture();
  prisma.youTubeChannel.findFirst = async () => ({
    id: 'channel-1', title: 'New creator channel', lastSyncedAt: null, _count: { videos: 0 },
  });
  prisma.creatorResearchRecord.findMany = async () => [];
  const service = new IntelligenceService(prisma);
  const result = await service.readiness('user-1', 'workspace-1');
  assert.equal(result.hasConnectedChannel, true);
  assert.equal(result.channel.indexedVideoCount, 0);
  assert.equal(result.channel.lastSyncedAt, null);
});

test('readiness rejects users outside an active workspace', async () => {
  const { prisma } = fixture();
  prisma.workspaceMembership.findUnique = async () => null;
  const service = new IntelligenceService(prisma);
  await assert.rejects(() => service.readiness('outsider', 'workspace-1'), error => error.getStatus() === 404);
});

test('readiness rejects membership in an inactive workspace', async () => {
  const { prisma } = fixture();
  prisma.workspaceMembership.findUnique = async () => ({ role: 'OWNER', workspace: { status: 'SUSPENDED' } });
  const service = new IntelligenceService(prisma);
  await assert.rejects(() => service.readiness('user-1', 'workspace-1'), error => error.getStatus() === 404);
});
