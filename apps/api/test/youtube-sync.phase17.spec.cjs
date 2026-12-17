const test = require('node:test');
const assert = require('node:assert/strict');
const { YouTubeService } = require('../dist/youtube/youtube.service.js');

test('YouTube sync stops at the first known upload and writes snapshots only when metrics change', async () => {
  const snapshotWrites = [];
  const videoUpserts = [];
  const runUpdates = [];
  let playlistCalls = 0;
  let detailCalls = 0;
  const knownRows = [
    { id: 'db-known-1', platformId: 'known-1', lastSyncedAt: new Date(Date.now() - 60 * 60 * 1000), snapshots: [{ viewCount: 100n, likeCount: 10n, commentCount: 1n }] },
    { id: 'db-known-2', platformId: 'known-2', lastSyncedAt: new Date(Date.now() - 25 * 60 * 60 * 1000), snapshots: [{ viewCount: 200n, likeCount: 20n, commentCount: 2n }] },
    { id: 'db-known-3', platformId: 'known-3', lastSyncedAt: new Date(Date.now() - 25 * 60 * 60 * 1000), snapshots: [{ viewCount: 300n, likeCount: 30n, commentCount: 3n }] },
  ];
  const prisma = {
    youTubeSyncRun: {
      create: async () => ({ id: 'sync-1' }),
      update: async args => { runUpdates.push(args); return {}; },
    },
    youTubeVideo: {
      findMany: async () => knownRows,
      upsert: async args => {
        videoUpserts.push(args);
        return { id: args.create.platformId === 'new-1' ? 'db-new-1' : 'db-' + args.create.platformId };
      },
    },
    youTubeVideoSnapshot: {
      create: async args => { snapshotWrites.push(args.data); return {}; },
    },
    auditLog: { create: async () => ({}) },
  };
  const service = new YouTubeService(prisma, {});
  service.membership = async () => ({ role: 'OWNER' });
  service.authorizedClient = async () => ({ client: {}, credential: { id: 'credential-1' } });
  service.saveChannel = async () => ({ id: 'channel-1', platformId: 'UC1234567890', title: 'Test channel' });
  service.youtubeClient = () => ({
    channels: { list: async () => ({ data: { items: [{
      id: 'UC1234567890',
      contentDetails: { relatedPlaylists: { uploads: 'uploads-1' } },
    }] } }) },
    playlistItems: { list: async args => {
      playlistCalls += 1;
      assert.equal(args.pageToken, undefined);
      return { data: {
        items: [
          { contentDetails: { videoId: 'new-1' } },
          { contentDetails: { videoId: 'known-1' } },
          { contentDetails: { videoId: 'older-unseen' } },
        ],
        nextPageToken: 'page-2',
      } };
    } },
    videos: { list: async args => {
      detailCalls += 1;
      assert.deepEqual(args.id, ['new-1', 'known-2', 'known-3']);
      return { data: { items: [
        { id: 'new-1', snippet: { title: 'New video', publishedAt: '2026-12-17T00:00:00Z' }, statistics: { viewCount: '10', likeCount: '1', commentCount: '0' } },
        { id: 'known-2', snippet: { title: 'Known unchanged video', publishedAt: '2026-12-16T00:00:00Z' }, statistics: { viewCount: '200', likeCount: '20', commentCount: '2' } },
        { id: 'known-3', snippet: { title: 'Updated video', publishedAt: '2026-12-15T00:00:00Z' }, statistics: { viewCount: '310', likeCount: '31', commentCount: '3' } },
      ] } };
    } },
  });
  const result = await service.syncChannel('user-1', 'workspace-1');
  assert.equal(playlistCalls, 1);
  assert.equal(detailCalls, 1);
  assert.equal(result.videosFetched, 3);
  assert.equal(result.newVideosDiscovered, 1);
  assert.equal(result.snapshotsCreated, 2);
  assert.equal(result.snapshotsSkipped, 1);
  assert.equal(result.videosSkippedAsFresh, 1);
  assert.equal(result.quotaUnits, 3);
  assert.equal(videoUpserts.length, 3);
  assert.equal(snapshotWrites.length, 2);
  assert.deepEqual(snapshotWrites.map(row => row.videoId).sort(), ['db-known-3', 'db-new-1']);
  assert.equal(runUpdates.at(-1).data.status, 'SUCCEEDED');
  assert.equal(runUpdates.at(-1).data.quotaUnits, 3);
});

test('channel synchronization skips duplicate channel snapshots when public counts are unchanged', async () => {
  let snapshotWrites = 0;
  const prisma = {
    youTubeChannel: { upsert: async () => ({ id: 'channel-1' }) },
    youTubeChannelSnapshot: {
      findFirst: async () => ({
        viewCount: 500n, subscriberCount: 50n, videoCount: 12n, hiddenSubscriberCount: false,
      }),
      create: async () => { snapshotWrites += 1; },
    },
  };
  const service = new YouTubeService(prisma, {});
  await service.saveChannel('workspace-1', 'credential-1', {
    id: 'UC1234567890',
    snippet: { title: 'Test channel' },
    statistics: { viewCount: '500', subscriberCount: '50', videoCount: '12', hiddenSubscriberCount: false },
  });
  assert.equal(snapshotWrites, 0);
});
