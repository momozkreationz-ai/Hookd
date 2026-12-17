const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getYouTubeSyncVideoLimit,
  planYouTubeVideoRefresh,
  YOUTUBE_INITIAL_SYNC_VIDEO_LIMIT,
  YOUTUBE_INCREMENTAL_SYNC_VIDEO_LIMIT,
  YOUTUBE_VIDEO_REFRESH_INTERVAL_MS,
} = require('../dist/youtube/youtube-sync-plan');

test('first YouTube sync uses a bounded historical backfill', () => {
  // A channel may already exist from OAuth connection before its first sync.
  assert.equal(getYouTubeSyncVideoLimit(false), YOUTUBE_INITIAL_SYNC_VIDEO_LIMIT);
  assert.equal(YOUTUBE_INITIAL_SYNC_VIDEO_LIMIT, 200);
});

test('incremental sync checks only the newest upload window', () => {
  assert.equal(getYouTubeSyncVideoLimit(true), YOUTUBE_INCREMENTAL_SYNC_VIDEO_LIMIT);
  assert.equal(YOUTUBE_INCREMENTAL_SYNC_VIDEO_LIMIT, 50);
});

test('refresh plan fetches new and stale videos but skips fresh duplicates', () => {
  const now = new Date('2026-12-17T00:00:00.000Z');
  const result = planYouTubeVideoRefresh(
    ['new-video', 'fresh-video', 'stale-video', 'fresh-video', ''],
    [
      { platformId: 'fresh-video', lastSyncedAt: new Date(now.getTime() - 60 * 60 * 1000) },
      { platformId: 'stale-video', lastSyncedAt: new Date(now.getTime() - YOUTUBE_VIDEO_REFRESH_INTERVAL_MS - 1000) },
    ],
    now,
  );
  assert.deepEqual(result.videoIds, ['new-video', 'stale-video']);
  assert.equal(result.skippedFreshCount, 1);
});

test('a video exactly at the refresh cutoff is eligible for refresh', () => {
  const now = new Date('2026-12-17T00:00:00.000Z');
  const result = planYouTubeVideoRefresh(
    ['video'],
    [{ platformId: 'video', lastSyncedAt: new Date(now.getTime() - YOUTUBE_VIDEO_REFRESH_INTERVAL_MS) }],
    now,
  );
  assert.deepEqual(result.videoIds, ['video']);
  assert.equal(result.skippedFreshCount, 0);
});
