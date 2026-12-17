const test = require('node:test');
const assert = require('node:assert/strict');
const { CreatorMarketIntelligenceService } = require('../dist/intelligence/creator-market-intelligence.service.js');

test('market trend research returns public video examples without downloading media', async () => {
  const now = Date.now();
  const recentPublished = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const previousPublished = new Date(now - 9 * 24 * 60 * 60 * 1000).toISOString();
  let searchCalls = 0;
  let detailCalls = 0;
  let savedPayload;
  let usageCalls = 0;
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ workspace: { status: 'ACTIVE' } }) },
    creatorResearchRecord: {
      findFirst: async args => args.where.researchType === 'MARKET_TRENDS' ? null : { result: { candidates: [] } },
      create: async args => { savedPayload = args.data.result; return { id: 'market-video-sample-1' }; },
    },
    youTubeChannel: { findFirst: async () => ({ platformId: 'UCown123456789' }) },
  };
  const billing = {
    assertFeature: async () => {},
    assertUsageLimit: async () => {},
    recordUsage: async () => { usageCalls += 1; },
  };
  const service = new CreatorMarketIntelligenceService(prisma, billing);
  service.youtube = () => ({
    search: { list: async () => {
      searchCalls += 1;
      return { data: { items: [
        { id: { videoId: 'video-recent' }, snippet: { title: 'Video Editing for Small Business', publishedAt: recentPublished, channelTitle: 'Recent Channel', thumbnails: { high: { url: 'https://i.ytimg.com/vi/video-recent/hqdefault.jpg' } } } },
        { id: { videoId: 'video-previous' }, snippet: { title: 'Video Editing Workflow', publishedAt: previousPublished, channelTitle: 'Previous Channel', thumbnails: { medium: { url: 'https://i.ytimg.com/vi/video-previous/mqdefault.jpg' } } } },
      ] } };
    } },
    videos: { list: async args => {
      detailCalls += 1;
      assert.ok(args.part.includes('statistics'));
      assert.ok(args.part.includes('contentDetails'));
      return { data: { items: [
        { id: 'video-recent', statistics: { viewCount: '5000', likeCount: '100', commentCount: '10' }, contentDetails: { duration: 'PT2M30S' } },
        { id: 'video-previous', statistics: { viewCount: '10000', likeCount: '200', commentCount: '20' }, contentDetails: { duration: 'PT8M' } },
      ] } };
    } },
  });
  const result = await service.marketTrends('user-1', 'workspace-1', 7);
  assert.equal(result.cacheHit, false);
  assert.equal(result.cacheVersion, 4);
  assert.equal(result.sampledVideoCount, 2);
  assert.equal(result.videosAnalyzed, 2);
  assert.equal(result.quotaUnits, 101);
  assert.equal(result.topVideos.length, 2);
  assert.equal(result.topVideos[0].videoId, 'video-recent');
  assert.equal(result.topVideos[0].viewsPerDayProxy, 5000);
  assert.equal(result.topVideos[0].engagementRate, 0.022);
  assert.equal(result.topVideos[0].durationSeconds, 150);
  assert.equal(result.topVideos[0].channelTitle, 'Recent Channel');
  assert.equal(result.topVideos[0].thumbnailUrl, 'https://i.ytimg.com/vi/video-recent/hqdefault.jpg');
  assert.equal(result.topVideos[0].titleLength, 'Video Editing for Small Business'.length);
  assert.equal(searchCalls, 1);
  assert.equal(detailCalls, 1);
  assert.equal(usageCalls, 1);
  assert.equal(savedPayload.cacheVersion, 4);
  assert.equal(savedPayload.topVideos.length, 2);
  assert.equal(Object.hasOwn(savedPayload.topVideos[0], 'videoBytes'), false);
  assert.match(result.limitations.join(' '), /CTR, impressions, retention/);
});
