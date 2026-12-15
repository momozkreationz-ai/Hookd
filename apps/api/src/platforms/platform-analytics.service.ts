import { Injectable, NotFoundException } from '@nestjs/common';
import { CreatorPlatform } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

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
        where: { channel: { workspaceId } },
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
      includeYoutube ? this.prisma.youTubeVideo.count({ where: { channel: { workspaceId } } }) : Promise.resolve(0),
    ]);

    const normalizedOther = platformRows.map((row) => {
      const snapshot = row.snapshots[0];
      const raw = (snapshot?.metrics ?? {}) as Record<string, unknown>;
      const available = new Set(snapshot?.availableMetrics ?? []);
      const missing = new Set(snapshot?.missingMetrics ?? METRICS);
      const metrics = Object.fromEntries(METRICS.map((key) => [
        key,
        available.has(key) && typeof raw[key] === 'number'
          ? { value: raw[key], available: true }
          : { value: null, available: false, unavailableReason: missing.has(key) ? 'NOT_RETURNED_BY_SOURCE' : 'INVALID_SOURCE_VALUE' },
      ])) as Record<Metric, { value: number | null; available: boolean; unavailableReason?: string }>;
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
      const raw: Partial<Record<Metric, number | null>> = snapshot ? {
        VIEWS: Number(snapshot.viewCount), LIKES: snapshot.likeCount === null ? null : Number(snapshot.likeCount),
        COMMENTS: snapshot.commentCount === null ? null : Number(snapshot.commentCount),
      } : {};
      const metrics = Object.fromEntries(METRICS.map((key) => {
        const value = raw[key];
        return [key, typeof value === 'number' && Number.isFinite(value) && value >= 0
          ? { value, available: true }
          : { value: null, available: false, unavailableReason: 'NOT_RETURNED_BY_SOURCE' }];
      })) as Record<Metric, { value: number | null; available: boolean; unavailableReason?: string }>;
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
}
