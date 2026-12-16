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
