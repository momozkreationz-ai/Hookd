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
  assert.equal(phrase.competition.sampledChannels, 2);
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
  assert.match(result.limitations.join(' '), /does not provide search-volume estimates/);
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
