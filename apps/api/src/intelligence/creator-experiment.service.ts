import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const KIND = 'CREATOR_CONTENT_EXPERIMENT';

@Injectable()
export class CreatorExperimentService {
  constructor(private readonly prisma: PrismaService) {}

  private async membership(userId: string, workspaceId: string, requireEditor = true) {
    const member = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!member || member.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (requireEditor && member.role === 'VIEWER') throw new ForbiddenException('Editor access is required to manage content experiments');
    return member;
  }

  private youtubeVideoId(value: string | null | undefined): string | null {
    if (!value) return null;
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase();
      let candidate: string | null = null;
      if (host === 'youtu.be') candidate = url.pathname.split('/').filter(Boolean)[0] ?? null;
      else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) {
        candidate = url.searchParams.get('v');
        if (!candidate) {
          const parts = url.pathname.split('/').filter(Boolean);
          if (['shorts', 'live', 'embed'].includes(parts[0] ?? '')) candidate = parts[1] ?? null;
        }
      }
      return candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
    } catch { return null; }
  }

  async list(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId, false);
    const items = (await this.prisma.savedWorkspaceItem.findMany({
      where: { workspaceId, itemType: 'IDEA' }, orderBy: { createdAt: 'desc' }, take: 100,
    })).filter(item => (item.metadata as any)?.kind === KIND);
    const videoIds = [...new Set(items.map(item => this.youtubeVideoId((item.metadata as any)?.publishedUrl)).filter((id): id is string => Boolean(id)))];
    const videos = videoIds.length ? await this.prisma.youTubeVideo.findMany({
      where: { platformId: { in: videoIds }, privacyStatus: { in: ['public', 'unlisted'] }, channel: { workspaceId } },
      include: { snapshots: { orderBy: { capturedAt: 'desc' }, take: 2 } },
    }) : [];
    const byPlatformId = new Map(videos.map(video => [video.platformId, video]));
    return items.map(item => {
      const metadata = item.metadata as any;
      const videoId = this.youtubeVideoId(metadata?.publishedUrl);
      if (!metadata?.publishedUrl || !videoId) return { ...item, performance: { status: metadata?.publishedUrl ? 'NOT_YOUTUBE_LINK' : 'NOT_PUBLISHED' } };
      const video = byPlatformId.get(videoId);
      if (!video) return { ...item, performance: { status: 'VIDEO_NOT_FOUND', videoId } };
      const latest = video.snapshots[0];
      const previous = video.snapshots[1];
      const metrics = (snapshot: typeof latest) => snapshot ? ({
        views: Number(snapshot.viewCount),
        likes: snapshot.likeCount === null ? null : Number(snapshot.likeCount),
        comments: snapshot.commentCount === null ? null : Number(snapshot.commentCount),
        capturedAt: snapshot.capturedAt.toISOString(),
      }) : null;
      if (!latest) return { ...item, performance: { status: 'INSUFFICIENT_SNAPSHOTS', videoId, videoTitle: video.title } };
      if (!previous) return { ...item, performance: {
        status: 'INSUFFICIENT_SNAPSHOTS', videoId, videoTitle: video.title, latest: metrics(latest),
        message: 'One metric snapshot is available. A second snapshot is needed to measure change.',
      } };
      const intervalHours = (latest.capturedAt.getTime() - previous.capturedAt.getTime()) / 3_600_000;
      if (intervalHours < 1) return { ...item, performance: {
        status: 'INSUFFICIENT_INTERVAL', videoId, videoTitle: video.title, latest: metrics(latest),
        message: 'Metric snapshots are less than one hour apart; Hookd is not reporting a growth rate.',
      } };
      const current = metrics(latest)!;
      const baseline = metrics(previous)!;
      return { ...item, performance: {
        status: 'AVAILABLE', videoId, videoTitle: video.title, latest: current, previous: baseline,
        intervalHours: Number(intervalHours.toFixed(2)),
        change: {
          views: current.views - baseline.views,
          likes: current.likes === null || baseline.likes === null ? null : current.likes - baseline.likes,
          comments: current.comments === null || baseline.comments === null ? null : current.comments - baseline.comments,
        },
        measurementBasis: 'OBSERVED_SNAPSHOT_DELTA',
        message: 'Changes are measured between Hookd snapshot timestamps; they are not lifetime growth or causal attribution.',
      } };
    });
  }

  async create(userId: string, workspaceId: string, input: {
    workingTitle: string; pillar: string; format: string; rationale: string;
    evidenceStatus: string; experimentPriority: number;
  }) {
    await this.membership(userId, workspaceId);
    const title = input.workingTitle.trim();
    if (!title) throw new BadRequestException('A working title is required');
    return this.prisma.savedWorkspaceItem.create({
      data: {
        workspaceId, createdByUserId: userId, itemType: 'IDEA', title,
        notes: input.rationale.slice(0, 2000),
        metadata: {
          kind: KIND, pillar: input.pillar.slice(0, 120), format: input.format.slice(0, 80),
          rationale: input.rationale.slice(0, 1000), evidenceStatus: input.evidenceStatus.slice(0, 80),
          experimentPriority: input.experimentPriority, status: 'PLANNED',
          outcomeNote: null, publishedUrl: null, trackedAt: new Date().toISOString(),
        } as any,
      },
    });
  }

  async update(userId: string, workspaceId: string, itemId: string, input: {
    status?: 'PLANNED' | 'PUBLISHED' | 'REVIEWED' | 'CANCELLED';
    outcomeNote?: string; publishedUrl?: string; expectedUpdatedAt?: string;
  }) {
    await this.membership(userId, workspaceId);
    const item = await this.prisma.savedWorkspaceItem.findFirst({
      where: { id: itemId, workspaceId, itemType: 'IDEA' },
    });
    if (!item || (item.metadata as any)?.kind !== KIND) throw new NotFoundException('Content experiment not found');
    if (input.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== item.updatedAt.getTime()) {
      throw new ConflictException('This experiment changed since it was loaded. Refresh the tracker and try again.');
    }
    const metadata = { ...(item.metadata as any) };
    const currentStatus = metadata.status ?? 'PLANNED';
    const nextStatus = input.status ?? currentStatus;
    const allowedTransitions: Record<string, string[]> = {
      PLANNED: ['PLANNED', 'PUBLISHED', 'CANCELLED'],
      PUBLISHED: ['PUBLISHED', 'REVIEWED', 'CANCELLED'],
      REVIEWED: ['REVIEWED'],
      CANCELLED: ['CANCELLED'],
    };
    if (!allowedTransitions[currentStatus]?.includes(nextStatus)) {
      throw new BadRequestException(`Invalid experiment status transition: ${currentStatus} to ${nextStatus}`);
    }
    if (input.outcomeNote !== undefined && !['PUBLISHED', 'REVIEWED'].includes(nextStatus)) {
      throw new BadRequestException('Outcome notes can only be recorded after publication');
    }
    if (input.publishedUrl !== undefined) {
      if (!['PLANNED', 'PUBLISHED'].includes(currentStatus) || nextStatus !== 'PUBLISHED') {
        throw new BadRequestException('Published links can only be set before or while marking an experiment published');
      }
      const publishedUrl = input.publishedUrl.trim();
      if (publishedUrl) {
        try {
          const parsed = new URL(publishedUrl);
          if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) throw new Error('Invalid URL');
        } catch {
          throw new BadRequestException('Published links must be valid HTTPS URLs');
        }
      }
      metadata.publishedUrl = publishedUrl.slice(0, 1000) || null;
    }
    if (input.status) metadata.status = input.status;
    if (input.outcomeNote !== undefined) metadata.outcomeNote = input.outcomeNote.trim().slice(0, 2000);
    metadata.updatedAt = new Date().toISOString();
    const updated = await this.prisma.savedWorkspaceItem.updateMany({
      where: { id: itemId, workspaceId, itemType: 'IDEA', updatedAt: item.updatedAt },
      data: { metadata, ...(input.outcomeNote !== undefined ? { notes: input.outcomeNote.trim().slice(0, 2000) } : {}) } as any,
    });
    if (updated.count !== 1) {
      throw new ConflictException('This experiment changed while you were saving. Refresh the tracker and try again.');
    }
    const saved = await this.prisma.savedWorkspaceItem.findFirst({
      where: { id: itemId, workspaceId, itemType: 'IDEA' },
    });
    if (!saved || (saved.metadata as any)?.kind !== KIND) throw new NotFoundException('Content experiment not found');
    return saved;
  }

  async insights(userId: string, workspaceId: string) {
    const items = await this.list(userId, workspaceId);
    const reviewed = items.filter(item => (item.metadata as any)?.status === 'REVIEWED');
    const measured = reviewed.filter(item => {
      const performance: any = item.performance;
      return performance?.status === 'AVAILABLE' && typeof performance.intervalHours === 'number' && performance.intervalHours > 0;
    });
    const groups = new Map<string, any[]>();
    for (const item of measured) {
      const metadata = item.metadata as any;
      const key = JSON.stringify([metadata.pillar || 'Unspecified pillar', metadata.format || 'Unspecified format']);
      groups.set(key, [...(groups.get(key) || []), item]);
    }
    const median = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
    };
    const patterns = [...groups.entries()].map(([key, group]) => {
      const [pillar, format] = JSON.parse(key);
      const rates = (metric: 'views' | 'likes' | 'comments') => group
        .map(item => {
          const performance: any = item.performance;
          const delta = performance?.change?.[metric];
          const intervalHours = performance?.intervalHours;
          return typeof delta === 'number' && typeof intervalHours === 'number' && intervalHours > 0
            ? delta / intervalHours
            : null;
        })
        .filter((value): value is number => value !== null && Number.isFinite(value));
      const viewsPerHour = rates('views');
      const likesPerHour = rates('likes');
      const commentsPerHour = rates('comments');
      return {
        pillar, format, sampleSize: group.length,
        medianObservedChangePerHour: {
          views: viewsPerHour.length >= 3 ? Number(median(viewsPerHour).toFixed(2)) : null,
          likes: likesPerHour.length >= 3 ? Number(median(likesPerHour).toFixed(2)) : null,
          comments: commentsPerHour.length >= 3 ? Number(median(commentsPerHour).toFixed(2)) : null,
        },
        creatorNotesCount: group.filter(item => Boolean((item.metadata as any).outcomeNote?.trim())).length,
        experimentTitles: group.map(item => item.title),
        measurementBasis: 'MEDIAN_OBSERVED_SNAPSHOT_CHANGE_PER_HOUR',
        limitation: 'Descriptive workspace observations only. Small samples, different audiences, timing, and distribution can affect results; this is not causal attribution or a forecast.',
      };
    }).filter(group => group.sampleSize >= 3)
      .sort((a, b) => b.sampleSize - a.sampleSize);
    return {
      reviewedExperiments: reviewed.length,
      experimentsWithMeasuredPerformance: measured.length,
      minimumSampleSize: 3,
      patterns,
      message: patterns.length
        ? 'Patterns are shown only for pillar-and-format groups with at least three reviewed experiments and valid snapshot intervals.'
        : 'Not enough comparable reviewed experiments yet. Review and measure at least three experiments in the same content pillar and format to reveal a descriptive pattern.',
      limitations: ['Only existing workspace YouTube snapshots are used.', 'Rates normalize observed snapshot changes by elapsed hours; they are not lifetime growth rates.', 'No causal impact, audience demand, or future performance is inferred.'],
    };
  }
}
