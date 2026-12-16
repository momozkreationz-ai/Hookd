import { Injectable, NotFoundException } from '@nestjs/common';
import { CreatorPlatform } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeMetricSnapshot } from './platform-normalization';

const METRICS = ['VIEWS', 'LIKES', 'COMMENTS', 'SHARES', 'SAVES', 'REACH', 'IMPRESSIONS'] as const;
type Metric = typeof METRICS[number];

@Injectable()
export class PlatformAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async listWorkspaceMedia(userId: string, workspaceId: string, options: { platform?: CreatorPlatform; limit?: number; offset?: number }) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');

    const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
    const offset = Math.max(options.offset ?? 0, 0);
    const includeYoutube = !options.platform || options.platform === 'YOUTUBE';
    const includeOther = !options.platform || options.platform === 'TIKTOK' || options.platform === 'INSTAGRAM';
    const [platformRows, youtubeRows, platformCount, youtubeCount] = await Promise.all([
      includeOther ? this.prisma.platformMediaItem.findMany({
        where: { account: { workspaceId, revokedAt: null, ...(options.platform ? { platform: options.platform } : {}) } },
        include: {
          account: { select: { id: true, platform: true, externalAccountId: true, username: true, displayName: true } },
          snapshots: { orderBy: { capturedAt: 'desc' }, take: 1 },
        },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        take: limit + offset,
        skip: 0,
      }) : Promise.resolve([]),
      includeYoutube ? this.prisma.youTubeVideo.findMany({
        where: { channel: { workspaceId, credential: { revokedAt: null } } },
        include: {
          channel: { select: { platformId: true, title: true } },
          snapshots: { orderBy: { capturedAt: 'desc' }, take: 1 },
        },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        take: limit + offset,
        skip: 0,
      }) : Promise.resolve([]),
      includeOther ? this.prisma.platformMediaItem.count({
        where: { account: { workspaceId, revokedAt: null, ...(options.platform ? { platform: options.platform } : {}) } },
      }) : Promise.resolve(0),
      includeYoutube ? this.prisma.youTubeVideo.count({ where: { channel: { workspaceId, credential: { revokedAt: null } } } }) : Promise.resolve(0),
    ]);

    const normalizedOther = platformRows.map((row) => {
      const snapshot = row.snapshots[0];
      const raw = (snapshot?.metrics ?? {}) as Record<string, unknown>;
      const rawMetrics: Partial<Record<Metric, unknown>> = {};
      for (const key of snapshot?.availableMetrics ?? []) {
        if (METRICS.includes(key as Metric)) rawMetrics[key as Metric] = raw[key];
      }
      const normalized = normalizeMetricSnapshot(row.account.platform, rawMetrics, {
        capturedAt: snapshot?.capturedAt,
        sourceVersion: snapshot?.sourceVersion ?? undefined,
      });
      const metrics = normalized.metrics;
      return {
        id: row.id, platform: row.account.platform, account: row.account,
        externalMediaId: row.externalMediaId, title: row.title, caption: row.caption,
        mediaType: row.mediaType, permalink: row.permalink, thumbnailUrl: row.thumbnailUrl,
        publishedAt: row.publishedAt, metrics,
        provenance: snapshot ? { source: snapshot.source, sourceVersion: snapshot.sourceVersion, capturedAt: snapshot.capturedAt } : null,
      };
    });

    const normalizedYoutube = youtubeRows.map((row) => {
      const snapshot = row.snapshots[0];
      const raw: Partial<Record<Metric, unknown>> = snapshot ? {
        VIEWS: snapshot.viewCount === null || snapshot.viewCount === undefined ? undefined : Number(snapshot.viewCount),
        LIKES: snapshot.likeCount === null || snapshot.likeCount === undefined ? undefined : Number(snapshot.likeCount),
        COMMENTS: snapshot.commentCount === null || snapshot.commentCount === undefined ? undefined : Number(snapshot.commentCount),
      } : {};
      const normalized = normalizeMetricSnapshot('YOUTUBE', raw, {
        capturedAt: snapshot?.capturedAt,
        sourceVersion: 'youtube-data-api-v3',
      });
      const metrics = normalized.metrics;
      return {
        id: row.id, platform: 'YOUTUBE' as const,
        account: { externalAccountId: row.channel.platformId, displayName: row.channel.title },
        externalMediaId: row.platformId, title: row.title, caption: row.description,
        mediaType: 'VIDEO', permalink: `https://www.youtube.com/watch?v=${row.platformId}`, thumbnailUrl: row.thumbnailUrl, publishedAt: row.publishedAt,
        metrics,
        provenance: snapshot ? { source: 'YOUTUBE', sourceVersion: 'youtube-data-api-v3', capturedAt: snapshot.capturedAt } : null,
      };
    });

    const items = [...normalizedOther, ...normalizedYoutube].sort((a, b) =>
      (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0)).slice(offset, offset + limit);
    return {
      items,
      page: { limit, offset, returned: items.length, total: platformCount + youtubeCount, hasMore: offset + items.length < platformCount + youtubeCount },
      metricSemantics: 'Metrics are source-reported snapshots. Unavailable values are null with availability metadata; they are never treated as zero. Cross-platform totals are not calculated.',
    };
  }

  async growthSummary(userId: string, workspaceId: string, windowDays = 30) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');

    const now = new Date();
    const windowStart = new Date(now.getTime() - windowDays * 86_400_000);
    const [channels, accounts, otherPublishedMedia, youtubePublishedMedia] = await Promise.all([
      this.prisma.youTubeChannel.findMany({
        where: { workspaceId, credential: { revokedAt: null } },
        include: { snapshots: { orderBy: { capturedAt: 'desc' }, take: 100 } },
        orderBy: { lastSyncedAt: 'desc' },
      }),
      this.prisma.platformAccount.findMany({
        where: { workspaceId, revokedAt: null },
        select: { id: true, platform: true, displayName: true, username: true, lastSyncedAt: true, scopes: true },
        orderBy: { platform: 'asc' },
      }),
      this.prisma.platformMediaItem.findMany({
        where: {
          account: { workspaceId, revokedAt: null },
          publishedAt: { gte: windowStart, lte: now },
        },
        select: { publishedAt: true, account: { select: { platform: true } } },
      }),
      this.prisma.youTubeVideo.findMany({
        where: { channel: { workspaceId, credential: { revokedAt: null } }, publishedAt: { gte: windowStart, lte: now } },
        select: { publishedAt: true },
      }),
    ]);

    const cadenceCounts: Record<CreatorPlatform, number> = {
      YOUTUBE: youtubePublishedMedia.length,
      TIKTOK: 0,
      INSTAGRAM: 0,
    };
    for (const item of otherPublishedMedia) {
      cadenceCounts[item.account.platform] += 1;
    }
    const publishingCadence = (Object.keys(cadenceCounts) as CreatorPlatform[]).map((platform) => ({
      platform,
      publishedPosts: cadenceCounts[platform],
      windowDays,
      averagePerWeek: Number((cadenceCounts[platform] / windowDays * 7).toFixed(2)),
      status: 'OBSERVED_SOURCE_RECORDS',
      coverage: 'SYNCED_MEDIA_RECORDS_ONLY',
    }));

    const youtube = channels.map((channel) => {
      const snapshots = channel.snapshots;
      const latest = snapshots[0];
      const baseline = snapshots.find((snapshot) => snapshot.capturedAt <= windowStart);
      const hasComparableWindow = Boolean(latest && baseline && latest.capturedAt > windowStart && latest.capturedAt > baseline.capturedAt);
      const delta = (current: bigint | null | undefined, previous: bigint | null | undefined) =>
        current === null || current === undefined || previous === null || previous === undefined
          ? null : Number(current - previous);
      const viewsDelta = hasComparableWindow && latest && baseline ? delta(latest.viewCount, baseline.viewCount) : null;
      const subscribersDelta = hasComparableWindow && latest && baseline ? delta(latest.subscriberCount, baseline.subscriberCount) : null;
      const videosDelta = hasComparableWindow && latest && baseline ? delta(latest.videoCount, baseline.videoCount) : null;
      return {
        platform: 'YOUTUBE' as const,
        account: { id: channel.id, displayName: channel.title, externalAccountId: channel.platformId },
        windowDays,
        current: latest ? {
          views: Number(latest.viewCount),
          subscribers: latest.subscriberCount === null ? null : Number(latest.subscriberCount),
          videos: Number(latest.videoCount),
          capturedAt: latest.capturedAt.toISOString(),
        } : null,
        change: hasComparableWindow && baseline && latest ? {
          views: viewsDelta,
          subscribers: subscribersDelta,
          videos: videosDelta,
          baselineCapturedAt: baseline.capturedAt.toISOString(),
          latestCapturedAt: latest.capturedAt.toISOString(),
          status: 'COMPARABLE_SNAPSHOTS',
        } : {
          views: null, subscribers: null, videos: null,
          baselineCapturedAt: null,
          latestCapturedAt: latest?.capturedAt.toISOString() ?? null,
          status: latest && latest.capturedAt <= windowStart ? 'STALE_SNAPSHOT' : 'INSUFFICIENT_HISTORY',
        },
      };
    });

    return {
      generatedAt: now.toISOString(),
      window: { days: windowDays, startsAt: windowStart.toISOString(), endsAt: now.toISOString() },
      connectedAccounts: accounts.map((account) => ({
        id: account.id, platform: account.platform, displayName: account.displayName,
        username: account.username, lastSyncedAt: account.lastSyncedAt?.toISOString() ?? null,
      })),
      channelGrowth: youtube,
      publishingCadence,
      audienceInsights: {
        status: 'NOT_YET_AVAILABLE',
        message: 'Audience age and geography insights are not currently collected. Hookd will only display these when the connected platform provides them through an authorized official analytics API.',
        demographics: null,
      },
      comparisonRules: 'Growth changes are reported only when a stored snapshot exists at or before the selected window start. Missing history is null, never zero. Platform-specific metrics are kept separate; no incompatible cross-platform totals are calculated.',
      dataCoverage: {
        youtubeChannels: channels.length,
        connectedTikTokOrInstagramAccounts: accounts.filter((account) => account.platform !== 'YOUTUBE').length,
        channelSnapshotsAvailable: channels.filter((channel) => channel.snapshots.length > 0).length,
      },
    };
  }
}