export const YOUTUBE_INITIAL_SYNC_VIDEO_LIMIT = 200;
export const YOUTUBE_INCREMENTAL_SYNC_VIDEO_LIMIT = 50;
export const YOUTUBE_VIDEO_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type ExistingYouTubeVideoSyncState = {
  platformId: string;
  lastSyncedAt: Date | null;
};

/**
 * Keep the initial historical backfill bounded. Subsequent syncs inspect only
 * the newest upload page so a large channel does not trigger repeated scans.
 */
export function getYouTubeSyncVideoLimit(hasCompletedInitialBackfill: boolean): number {
  return hasCompletedInitialBackfill ? YOUTUBE_INCREMENTAL_SYNC_VIDEO_LIMIT : YOUTUBE_INITIAL_SYNC_VIDEO_LIMIT;
}

/**
 * Fetch metadata and metrics only for new videos or records whose last refresh
 * is older than the freshness window. Candidate IDs are deduplicated first.
 */
export function planYouTubeVideoRefresh(
  candidateVideoIds: string[],
  existingVideos: ExistingYouTubeVideoSyncState[],
  now: Date,
): { videoIds: string[]; skippedFreshCount: number } {
  const existingById = new Map(existingVideos.map(video => [video.platformId, video.lastSyncedAt]));
  const uniqueIds = [...new Set(candidateVideoIds.filter(Boolean))];
  const cutoff = now.getTime() - YOUTUBE_VIDEO_REFRESH_INTERVAL_MS;
  const videoIds = uniqueIds.filter(id => {
    const lastSyncedAt = existingById.get(id);
    return !lastSyncedAt || lastSyncedAt.getTime() <= cutoff;
  });
  return { videoIds, skippedFreshCount: uniqueIds.length - videoIds.length };
}
