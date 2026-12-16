const test = require('node:test');
const assert = require('node:assert/strict');
const { CreatorDiscoveryService } = require('../dist/intelligence/creator-discovery.service');

function createService() {
  const queries = {};
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ role: 'OWNER', workspace: { status: 'ACTIVE' } }) },
    youTubeChannel: { findFirst: async args => { queries.channel = args; return null; } },
    creatorResearchRecord: { create: async () => ({ id: 'research-1' }), findMany: async () => [] },
  };
  const billing = {
    assertFeature: async () => ({ allowed: true }),
    assertUsageLimit: async () => ({ allowed: true }),
    recordUsage: async () => ({ recorded: true }),
  };
  return { service: new CreatorDiscoveryService(prisma, billing), queries };
}

test('first-time creator discovery works without a connected channel and without paid embeddings', async () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  let providerCalls = 0;
  process.env.OPENAI_API_KEY = 'test-key';
  global.fetch = async () => { providerCalls += 1; throw new Error('unexpected provider call'); };
  try {
    const { service, queries } = createService();
    const result = await service.ideas('user-1', 'workspace-1', {
      idea: 'Photography tutorials for small businesses',
      intendedAudience: 'small business owners',
      goals: 'Teach practical video skills',
    });
    assert.equal(providerCalls, 0);
    assert.equal(result.creatorStrategy.stage, 'STARTING_CREATOR');
    assert.equal(result.creatorStrategy.evidenceCoverage.connectedChannelAvailable, false);
    assert.equal(result.creatorStrategy.evidenceCoverage.externalMarketDemandMeasured, false);
    assert.equal(result.researchCoverage.indexedVideos, 0);
    assert.equal(result.creatorStrategy.contentPillars[0].evidence.status, 'profile_hypothesis_only');
    assert.deepEqual(queries.channel.where, { workspaceId: 'workspace-1', credential: { revokedAt: null } });
    assert.deepEqual(queries.channel.include.videos.where, { privacyStatus: { in: ['public', 'unlisted'] } });
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test('semantic embeddings are called only when explicitly requested', async () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  let providerCalls = 0;
  process.env.OPENAI_API_KEY = 'test-key';
  global.fetch = async () => {
    providerCalls += 1;
    return {
      ok: true,
      json: async () => ({
        data: Array.from({ length: 11 }, (_, index) => ({
          index, embedding: index === 0 ? [1, 0] : [0.9, 0.1],
        })),
      }),
    };
  };
  try {
    const { service } = createService();
    const result = await service.ideas('user-1', 'workspace-1', {
      idea: 'Photography tutorials for small businesses',
      useSemanticEmbeddings: true,
    });
    assert.equal(providerCalls, 1);
    assert.equal(result.semanticClassification.method, 'openai_embeddings');
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test('lexical fallback does not invent a niche when a brief has no taxonomy match', async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const { service } = createService();
    const result = await service.ideas('user-1', 'workspace-1', {
      idea: 'I want to create content for people',
    });
    assert.equal(result.semanticClassification.primary, null);
    assert.equal(result.semanticClassification.confidence, 'insufficient_data');
    assert.equal(result.creatorStrategy.positioningHypothesis.statement.includes('your chosen topic'), true);
  } finally {
    if (originalKey !== undefined) process.env.OPENAI_API_KEY = originalKey;
  }
});
