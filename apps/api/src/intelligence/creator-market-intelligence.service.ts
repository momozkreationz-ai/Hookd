import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { google } from 'googleapis';
import { PrismaService } from '../prisma/prisma.service';

type PublicChannel = {
  channelId: string; title: string; description: string; customUrl: string | null;
  thumbnailUrl: string | null; publishedAt: string | null; country: string | null;
  subscriberCount: number | null; viewCount: number; videoCount: number;
  hiddenSubscriberCount: boolean; candidateReason: string;
};
type PublicVideo = { id: string; title: string; publishedAt: string | null; views: number; likes: number | null; comments: number | null; durationSeconds: number | null };
const day = 86_400_000;
const num = (v: string | number | null | undefined) => v == null ? null : Number(v);
const duration = (v?: string | null) => {
  if (!v) return null;
  const m = v.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : null;
};

@Injectable()
export class CreatorMarketIntelligenceService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertWorkspace(userId: string, workspaceId: string) {
    const member = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!member || member.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
  }

  private youtube() {
    const key = process.env.YOUTUBE_API_KEY;
    if (!key) throw new ServiceUnavailableException('Public YouTube research is not configured. Set YOUTUBE_API_KEY.');
    return google.youtube({ version: 'v3', auth: key });
  }

  async discoverCompetitors(userId: string, workspaceId: string, query: string, seedChannelIds: string[] = []) {
    await this.assertWorkspace(userId, workspaceId);
    const youtube = this.youtube();
    const cleanQuery = query.trim().slice(0, 160);
    if (cleanQuery.length < 3) throw new BadRequestException('query must contain at least 3 characters');
    const queries = [...new Set([cleanQuery, ...seedChannelIds.slice(0, 5).map(id => id.trim()).filter(Boolean)])].slice(0, 6);
    const ids = new Set<string>();
    const reasons = new Map<string, string>();
    let quotaUnits = 0;
    for (const q of queries) {
      const result = await youtube.search.list({
        part: ['snippet'], q, type: ['channel'], maxResults: 10,
      });
      quotaUnits += 100;
      for (const item of result.data.items ?? []) {
        const id = item.id?.channelId;
        if (id && !ids.has(id)) { ids.add(id); reasons.set(id, q); }
      }
    }
    const channelIds = [...ids].slice(0, 30);
    if (!channelIds.length) {
      const record = await this.saveResearch(workspaceId, userId, 'COMPETITORS', cleanQuery, { candidates: [], quotaUnits, coverage: 'no_candidates' });
      return { researchId: record.id, query: cleanQuery, candidates: [], quotaUnits, coverage: 'no_candidates' };
    }
    const response = await youtube.channels.list({ part: ['snippet', 'statistics', 'contentDetails'], id: channelIds, maxResults: 50 });
    quotaUnits += 1;
    const candidates: PublicChannel[] = (response.data.items ?? []).filter(c => Boolean(c.id)).map(c => ({
      channelId: c.id!, title: c.snippet?.title ?? 'Untitled channel',
      description: (c.snippet?.description ?? '').slice(0, 1500),
      customUrl: c.snippet?.customUrl ?? null,
      thumbnailUrl: c.snippet?.thumbnails?.high?.url ?? c.snippet?.thumbnails?.default?.url ?? null,
      publishedAt: c.snippet?.publishedAt ?? null, country: c.snippet?.country ?? null,
      subscriberCount: c.statistics?.hiddenSubscriberCount ? null : num(c.statistics?.subscriberCount),
      viewCount: num(c.statistics?.viewCount) ?? 0, videoCount: num(c.statistics?.videoCount) ?? 0,
      hiddenSubscriberCount: Boolean(c.statistics?.hiddenSubscriberCount),
      candidateReason: reasons.get(c.id!) ?? cleanQuery,
    }));
    const record = await this.saveResearch(workspaceId, userId, 'COMPETITORS', cleanQuery, {
      candidates, quotaUnits, coverage: candidates.length >= 10 ? 'partial_sample' : 'limited_sample',
      source: 'YouTube Data API v3 search.list + channels.list', collectedAt: new Date().toISOString(),
    });
    return { researchId: record.id, query: cleanQuery, candidates, quotaUnits, coverage: candidates.length >= 10 ? 'partial_sample' : 'limited_sample',
      limitations: ['Candidates are public-channel matches, not verified direct competitors.', 'Subscriber and lifetime view counts are public channel metadata and may be hidden or delayed.', 'YouTube search results are relevance-ranked and do not represent the complete market.'] };
  }

  async benchmarks(userId: string, workspaceId: string, windowDays = 30) {
    await this.assertWorkspace(userId, workspaceId);
    if (![7, 30, 90].includes(windowDays)) throw new BadRequestException('windowDays must be 7, 30, or 90');
    const latest = await this.prisma.creatorResearchRecord.findFirst({
      where: { workspaceId, researchType: 'COMPETITORS', expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' },
    });
    const payload = latest?.result as { candidates?: PublicChannel[] } | undefined;
    const competitorIds = (payload?.candidates ?? []).map(c => c.channelId).filter(Boolean).slice(0, 10);
    const own = await this.prisma.youTubeChannel.findFirst({ where: { workspaceId }, orderBy: { lastSyncedAt: 'desc' } });
    const channelIds = [...new Set([...(own ? [own.platformId] : []), ...competitorIds])];
    if (!channelIds.length) return { windowDays, cohortSize: 0, benchmarks: [], coverage: 'insufficient_data', collectedAt: new Date().toISOString() };

    const youtube = this.youtube();
    const channelRows: Array<{ channelId: string; title: string; role: string; subscribers: number | null; sampleSize: number; medianViewsPerDay: number; medianEngagementRate: number | null; freshness: string | null; videos: PublicVideo[] }> = [];
    let quotaUnits = 0;
    for (const channelId of channelIds) {
      const search = await youtube.search.list({
        part: ['snippet'], channelId, type: ['video'], order: 'date',
        publishedAfter: new Date(Date.now() - windowDays * day).toISOString(), maxResults: 25,
      });
      quotaUnits += 100;
      const videoIds = (search.data.items ?? []).map(v => v.id?.videoId).filter((id): id is string => Boolean(id)).slice(0, 25);
      if (!videoIds.length) continue;
      const details = await youtube.videos.list({ part: ['snippet', 'statistics', 'contentDetails'], id: videoIds, maxResults: 50 });
      quotaUnits += 1;
      const videos: PublicVideo[] = (details.data.items ?? []).filter(v => Boolean(v.id)).map(v => ({
        id: v.id!, title: v.snippet?.title ?? '', publishedAt: v.snippet?.publishedAt ?? null,
        views: num(v.statistics?.viewCount) ?? 0, likes: num(v.statistics?.likeCount),
        comments: num(v.statistics?.commentCount), durationSeconds: duration(v.contentDetails?.duration),
      }));
      const now = Date.now();
      const velocity = videos.map(v => v.publishedAt ? v.views / Math.max(1, (now - new Date(v.publishedAt).getTime()) / day) : 0).filter(v => v > 0).sort((a,b)=>a-b);
      const engagement = videos.map(v => v.views > 0 && v.likes !== null && v.comments !== null ? (v.likes + v.comments) / v.views : null).filter((v): v is number => v !== null).sort((a,b)=>a-b);
      const median = (values:number[]) => values.length ? values[Math.floor(values.length/2)] ?? 0 : 0;
      const known = await this.prisma.youTubeChannel.findFirst({ where: { platformId: channelId, workspaceId }, select: { title: true, subscriberCount: true } });
      const candidate = (payload?.candidates ?? []).find(c => c.channelId === channelId);
      channelRows.push({
        channelId, title: known?.title ?? candidate?.title ?? videos[0]?.title ?? 'Public channel',
        role: own?.platformId === channelId ? 'workspace_channel' : 'public_comparable_candidate',
        subscribers: known?.subscriberCount ? Number(known.subscriberCount) : candidate?.subscriberCount ?? null,
        sampleSize: videos.length, medianViewsPerDay: Number(median(velocity).toFixed(2)),
        medianEngagementRate: engagement.length ? Number(median(engagement).toFixed(5)) : null,
        freshness: videos.map(v => v.publishedAt).filter(Boolean).sort().at(-1) ?? null, videos,
      });
    }
    const record = await this.saveResearch(workspaceId, userId, 'BENCHMARKS', String(windowDays), {
      channelRows, windowDays, quotaUnits, collectedAt: new Date().toISOString(),
    });
    return {
      researchId: record.id, windowDays, cohortSize: channelRows.length,
      benchmarks: channelRows.map(({ videos, ...row }) => row),
      methodology: 'Recent public videos are compared over the same publication window. Median views/day adjusts for video age; engagement rate is (public likes + comments) / public views.',
      coverage: channelRows.some(row => row.role === 'workspace_channel') && channelRows.length > 1 ? 'comparative_sample' : 'limited_sample',
      limitations: ['Public video statistics are snapshots, not private Studio analytics.', 'Views/day uses lifetime views divided by age because public historical view snapshots are unavailable for competitor channels.', 'Formats, audience size, geography and promotion can differ; compare cohorts cautiously.', 'Missing like/comment counts are excluded from engagement-rate samples.'],
      quotaUnits, collectedAt: new Date().toISOString(),
    };
  }

  async latestResearch(userId: string, workspaceId: string) {
    await this.assertWorkspace(userId, workspaceId);
    return this.prisma.creatorResearchRecord.findMany({
      where: { workspaceId, expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' }, take: 20,
      select: { id: true, researchType: true, query: true, collectedAt: true, expiresAt: true },
    });
  }

  private saveResearch(workspaceId: string, userId: string, researchType: string, query: string, result: object) {
    return this.prisma.creatorResearchRecord.create({
      data: { workspaceId, createdByUserId: userId, researchType, query, result,
        collectedAt: new Date(), expiresAt: new Date(Date.now() + 30 * day) },
    });
  }
}
