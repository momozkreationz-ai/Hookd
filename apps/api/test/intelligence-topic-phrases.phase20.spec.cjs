const test = require('node:test');
const assert = require('node:assert/strict');
const { IntelligenceService } = require('../dist/intelligence/intelligence.service.js');

const latestAt = new Date('2026-12-17T00:00:00.000Z');
const previousAt = new Date('2026-12-15T00:00:00.000Z');

function makeVideo(id, title, delta = 100) {
  return {
    id, platformId: id, title, publishedAt: new Date('2026-12-10T00:00:00.000Z'),
    tags: ['small business'], thumbnailUrl: null,
    snapshots: [
      { capturedAt: latestAt, viewCount: 1000n + BigInt(delta), likeCount: 40n, commentCount: 4n },
      { capturedAt: previousAt, viewCount: 1000n, likeCount: 30n, commentCount: 3n },
    ],
  };
}

function makeService(videos, marketResult = { cacheVersion: 4, cohortSize: 5, sampledVideoCount: 3, topics: [{ topic: 'video editing', topicType: 'phrase', currentVideoCount: 20, currentChannelCount: 3, publishingChange: 0.8, status: 'accelerating' }], topVideos: [{ videoId: 'public-1', channelId: 'UCpub11111111', channelTitle: 'Editing Lab', title: 'Video Editing for Small Business', views: 5000, viewsPerDayProxy: 100, engagementRate: 0.02, durationSeconds: 420 }, { videoId: 'public-2', channelId: 'UCpub22222222', channelTitle: 'Creator School', title: 'How to Improve Video Editing', views: 7000, viewsPerDayProxy: 120, engagementRate: 0.03, durationSeconds: 600 }, { videoId: 'public-3', channelId: 'UCpub11111111', channelTitle: 'Editing Lab', title: 'Best Video Editing Workflow', views: 9000, viewsPerDayProxy: 90, engagementRate: 0.01, durationSeconds: 500 }] }) {
  const competitorResearch = {
    id: 'competitor-research-1', collectedAt: latestAt,
    result: { candidates: [{ channelId: 'UCcompetitor123456', title: 'Video Editing for Small Business', description: 'Tutorials for creators and entrepreneurs.' }] },
  };
  const trendResearch = {
    id: 'market-trends-1', collectedAt: latestAt,
    result: marketResult,
  };
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    youTubeChannel: { findFirst: async () => ({ id: 'channel-1', platformId: 'UCown123456789', title: 'My channel', snapshots: [] }) },
    youTubeVideo: { findMany: async () => videos },
    creatorResearchRecord: {
      findFirst: async args => args.where.researchType === 'COMPETITORS' ? competitorResearch : trendResearch,
    },
  };
  return new IntelligenceService(prisma);
}

const videos = [
  makeVideo('v1', 'Small Business Video Editing Tutorial'),
  makeVideo('v2', 'Video Editing Tips for Small Business'),
  makeVideo('v3', 'Small Business Video Editing Guide'),
  makeVideo('v4', 'Small Business Marketing Ideas'),
  makeVideo('v5', 'Video Editing Workflow for Creators'),
  makeVideo('v6', 'Small Business Creator Growth'),
];

test('channel topic clusters identify adjacent multiword phrases with evidence-separated metrics', async () => {
  const result = await makeService(videos).topics('user-1', 'workspace-1');
  const phrase = result.items.find(item => item.topic === 'video editing');
  assert.ok(phrase);
  assert.equal(phrase.topicType, 'phrase');
  assert.equal(phrase.videoCount, 4);
  assert.equal(phrase.observedVelocitySampleSize, 4);
  assert.equal(phrase.performanceEvidence, 'OBSERVED_SNAPSHOT_VELOCITY');
  assert.equal(phrase.relativeToChannelBaseline, 1);
  assert.ok(phrase.exampleTitles.length > 0);
  assert.equal(result.observedVelocitySampleSize, 6);
  assert.match(result.methodology, /adjacent two-word phrases/);
});

test('opportunity ranking joins phrase clusters with market and competitor evidence', async () => {
  const result = await makeService(videos).opportunities('user-1', 'workspace-1');
  const phrase = result.opportunities.find(item => item.topic === 'video editing');
  assert.ok(phrase);
  assert.equal(phrase.topicType, 'phrase');
  assert.equal(phrase.evidence.marketTrendSignal.status, 'accelerating');
  assert.equal(phrase.evidence.marketTrendSignal.currentChannelCount, 3);
  assert.equal(phrase.evidence.matchingPublicVideoCount, 3);
  assert.equal(phrase.competition.sampledChannels, 3);
  assert.equal(phrase.packagingInsight.matchingSampleSize, 3);
  assert.equal(phrase.publicVideoExamples.length, 3);
  assert.ok(phrase.scoreComponents.marketActivity > 0);
  assert.ok(phrase.scoreComponents.competitionHeadroom >= 0);
  assert.ok(phrase.scoreComponents.packagingEvidence > 0);
  assert.equal(phrase.observedVelocitySampleSize, 4);
  assert.equal(phrase.evidenceCoveragePercent, 100);
  assert.ok(phrase.opportunityScore >= 0 && phrase.opportunityScore <= 100);
  assert.match(result.scoring.note, /Unavailable components are omitted/);
  assert.equal(result.publicVideoSampleSize, 3);
  assert.match(result.limitations.join(' '), /do not provide search volume/);
});

test('opportunity scoring omits unavailable public components instead of treating them as zero evidence', async () => {
  const result = await makeService(videos, { cacheVersion: 3, topics: [{ topic: 'video editing' }] })
    .opportunities('user-1', 'workspace-1');
  const phrase = result.opportunities.find(item => item.topic === 'video editing');
  assert.ok(phrase);
  assert.equal(phrase.scoreComponents.marketActivity, null);
  assert.equal(phrase.scoreComponents.competitionHeadroom, null);
  assert.equal(phrase.scoreComponents.packagingEvidence, null);
  assert.equal(phrase.evidenceCoveragePercent, 45);
  assert.equal(phrase.publicVideoExamples.length, 0);
  assert.equal(result.publicVideoSampleSize, 0);
});


test('opportunity ranking does not award competition headroom when a topic is absent from the public sample', async () => {
  const result = await makeService(videos, {
    cacheVersion: 4,
    cohortSize: 5,
    sampledVideoCount: 3,
    topics: [],
    topVideos: [
      { videoId: 'unrelated-1', channelId: 'UCpub11111111', channelTitle: 'Other Creator', title: 'Home Gardening Basics', views: 1000, viewsPerDayProxy: 10, engagementRate: null, durationSeconds: 300 },
    ],
  }).opportunities('user-1', 'workspace-1');
  const phrase = result.opportunities.find(item => item.topic === 'video editing');
  assert.ok(phrase);
  assert.equal(phrase.scoreComponents.competitionHeadroom, null);
  assert.equal(phrase.competition.level, 'not_observed');
  assert.equal(phrase.publicVideoExamples.length, 0);
  assert.match(phrase.rationale, /no current public market-topic sample/);
});

test('opportunity ranking with one comparable topic observation withholds observed-performance points', async () => {
  const sparseVideos = [
    makeVideo('s1', 'Video Editing Tutorial'),
    makeVideo('s2', 'Video Editing Tips'),
  ];
  sparseVideos[1].snapshots = [sparseVideos[1].snapshots[0]];
  const result = await makeService(sparseVideos).opportunities('user-1', 'workspace-1');
  const phrase = result.opportunities.find(item => item.topic === 'video editing');
  assert.ok(phrase);
  assert.equal(phrase.videoCount, 2);
  assert.equal(phrase.observedVelocitySampleSize, 1);
  assert.equal(phrase.scoreComponents.observedPerformance, null);
  assert.equal(phrase.relativeToChannelBaseline, null);
  assert.equal(phrase.confidence, 'low');
});

test('opportunity ranking favors a topic with stronger observed channel performance when other evidence is comparable', async () => {
  const comparisonVideos = [
    makeVideo('edit-1', 'Video Editing Workflow', 100),
    makeVideo('edit-2', 'Video Editing Tutorial', 100),
    makeVideo('edit-3', 'Video Editing for Creators', 100),
    makeVideo('light-1', 'Camera Lighting Setup', 900),
    makeVideo('light-2', 'Camera Lighting Tutorial', 900),
    makeVideo('light-3', 'Camera Lighting for Creators', 900),
  ];
  const marketResult = {
    cacheVersion: 4,
    cohortSize: 5,
    sampledVideoCount: 6,
    topics: [
      { topic: 'video editing', currentVideoCount: 12, currentChannelCount: 3, status: 'observed' },
      { topic: 'camera lighting', currentVideoCount: 12, currentChannelCount: 3, status: 'observed' },
    ],
    topVideos: [
      { videoId: 'edit-public-1', channelId: 'UCpub11111111', channelTitle: 'Edit Lab', title: 'Video Editing Workflow', views: 5000, viewsPerDayProxy: 100, engagementRate: 0.02, durationSeconds: 420 },
      { videoId: 'edit-public-2', channelId: 'UCpub22222222', channelTitle: 'Creator School', title: 'Video Editing Tutorial', views: 7000, viewsPerDayProxy: 120, engagementRate: 0.03, durationSeconds: 600 },
      { videoId: 'light-public-1', channelId: 'UCpub33333333', channelTitle: 'Camera Coach', title: 'Camera Lighting Setup', views: 9000, viewsPerDayProxy: 150, engagementRate: 0.01, durationSeconds: 500 },
      { videoId: 'light-public-2', channelId: 'UCpub44444444', channelTitle: 'Studio Skills', title: 'Camera Lighting Tutorial', views: 11000, viewsPerDayProxy: 180, engagementRate: 0.02, durationSeconds: 540 },
    ],
  };
  const result = await makeService(comparisonVideos, marketResult).opportunities('user-1', 'workspace-1');
  const editing = result.opportunities.find(item => item.topic === 'video editing');
  const lighting = result.opportunities.find(item => item.topic === 'camera lighting');
  assert.ok(editing && lighting);
  assert.ok(lighting.scoreComponents.observedPerformance > editing.scoreComponents.observedPerformance);
  assert.ok(lighting.opportunityScore > editing.opportunityScore);
  assert.equal(result.opportunities[0].topic, 'camera lighting');
});

test('opportunity research remains workspace-scoped and only queries unexpired cached records', async () => {
  const resultQueries = [];
  const competitorResearch = { id: 'competitor-research-1', collectedAt: latestAt, result: { candidates: [] } };
  const trendResearch = { id: 'market-trends-1', collectedAt: latestAt, result: { cacheVersion: 4, topics: [], topVideos: [] } };
  const prisma = {
    workspaceMembership: { findUnique: async args => {
      assert.equal(args.where.workspaceId_userId.workspaceId, 'workspace-1');
      assert.equal(args.where.workspaceId_userId.userId, 'user-1');
      return { workspace: { status: 'ACTIVE' } };
    } },
    youTubeChannel: { findFirst: async args => {
      assert.equal(args.where.workspaceId, 'workspace-1');
      return { id: 'channel-1', platformId: 'UCown123456789', title: 'My channel', snapshots: [] };
    } },
    youTubeVideo: { findMany: async args => {
      assert.equal(args.where.channelId, 'channel-1');
      return videos;
    } },
    creatorResearchRecord: { findFirst: async args => {
      resultQueries.push(args);
      assert.equal(args.where.workspaceId, 'workspace-1');
      assert.ok(args.where.expiresAt.gt instanceof Date);
      return args.where.researchType === 'COMPETITORS' ? competitorResearch : trendResearch;
    } },
  };
  const result = await new IntelligenceService(prisma).opportunities('user-1', 'workspace-1');
  assert.ok(Array.isArray(result.opportunities));
  assert.deepEqual(resultQueries.map(query => query.where.researchType).sort(), ['COMPETITORS', 'MARKET_TRENDS']);
});
