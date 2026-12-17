import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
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
    outcomeNote?: string; publishedUrl?: string;
  }) {
    await this.membership(userId, workspaceId);
    const item = await this.prisma.savedWorkspaceItem.findFirst({
      where: { id: itemId, workspaceId, itemType: 'IDEA' },
    });
    if (!item || (item.metadata as any)?.kind !== KIND) throw new NotFoundException('Content experiment not found');
    if (input.publishedUrl && !/^https:\/\//i.test(input.publishedUrl)) throw new BadRequestException('Published links must use HTTPS');
    const metadata = { ...(item.metadata as any) };
    if (input.status) metadata.status = input.status;
    if (input.outcomeNote !== undefined) metadata.outcomeNote = input.outcomeNote.trim().slice(0, 2000);
    if (input.publishedUrl !== undefined) metadata.publishedUrl = input.publishedUrl.trim().slice(0, 1000);
    metadata.updatedAt = new Date().toISOString();
    return this.prisma.savedWorkspaceItem.update({
      where: { id: itemId },
      data: { metadata, ...(input.outcomeNote !== undefined ? { notes: input.outcomeNote.trim().slice(0, 2000) } : {}) } as any,
    });
  }
}
