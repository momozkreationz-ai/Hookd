import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { google } from 'googleapis';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService } from '../billing/billing.service';

type PublicChannel = {
  channelId: string; title: string; description: string; customUrl: string | null;
  thumbnailUrl: string | null; publishedAt: string | null; country: string | null;
  subscriberCount: number | null; viewCount: number; videoCount: number;
  hiddenSubscriberCount: boolean; candidateReason: string;
};
type PublicVideo = { id: string; title: string; publishedAt: string | null; views: number; likes: number | null; comments: number | null; durationSeconds: number | null };
const day = 86_400_000;
const COMPETITOR_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MARKET_TRENDS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const BENCHMARK_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MARKET_TOPIC_STOP_WORDS = new Set(['the','and','for','with','that','this','from','your','you','are','how','what','why','when','into','about','can','will','make','using','use','its','their','they','them','our','out','all','new','best','top']);
const extractTopicTerms = (value: string, stop: Set<string>) => {
  const words = value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const valid = (word: string) => word.length >= 3 && !stop.has(word) && !/^\d+$/.test(word);
  const result = new Set<string>();
  for (let index = 0; index < words.length; index++) {
    const current = words[index];
    if (!current || !valid(current)) continue;
    result.add(current);
    const next = words[index + 1];
    if (next && valid(next)) result.add(current + ' ' + next);
  }
  return [...result];
};
const num = (v: string | number | null | undefined) => v == null ? null : Number(v);
const duration = (v?: string | null) => {
  if (!v) return null;
  const m = v.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : null;
};

@Injectable()
export class CreatorMarketIntelligenceService {
  constructor(private readonly prisma: PrismaService, private readonly billing: BillingService) {}

  private async meterResearch(workspaceId: string, researchId: string, metric = 'research.competitor_discovery') {
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    await this.billing.recordUsage({
      workspaceId, metric, quantity: 1, source: 'creator_market_intelligence',
      idempotencyKey: `competitor-discovery:${researchId}`, periodStart, periodEnd,
    });
  }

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
    await this.billing.assertFeature(userId, workspaceId, 'creatorIntelligence');
    const cleanQuery = query.trim().slice(0, 160);
    if (cleanQuery.length < 3) throw new BadRequestException('query must contain at least 3 characters');
    const ids = new Set<string>(seedChannelIds.slice(0, 5).map(id => id.trim()).filter(id => /^[A-Za-z0-9_-]{10,64}$/.test(id)));
    // Cache public competitor discovery only when the caller did not supply seed channels.
    // A cached result avoids another YouTube search.list call (100 quota units).
    if (ids.size === 0) {
      const cached = await this.prisma.creatorResearchRecord.findFirst({
        where: { workspaceId, researchType: 'COMPETITORS', query: cleanQuery, collectedAt: { gt: new Date(Date.now() - COMPETITOR_CACHE_TTL_MS) }, expiresAt: { gt: new Date() } },
        orderBy: { collectedAt: 'desc' },
      });
      if (cached) {
        const payload = cached.result as { candidates?: PublicChannel[]; coverage?: string; quotaUnits?: number };
        return {
          researchId: cached.id, query: cleanQuery, candidates: payload.candidates ?? [],
          quotaUnits: 0, cachedQuotaUnits: payload.quotaUnits ?? null,
          coverage: payload.coverage ?? 'cached_result', cacheHit: true,
          collectedAt: cached.collectedAt.toISOString(),
          limitations: ['This is a cached public-channel sample, not a complete market inventory.', 'Subscriber and lifetime view counts may be stale until the cache refreshes.'],
        };
      }
    }
    await this.billing.assertUsageLimit(userId, workspaceId, 'research.competitor_discovery');
    const youtube = this.youtube();
    const reasons = new Map<string, string>();
    for (const id of ids) reasons.set(id, 'user_provided_seed_channel');
    let quotaUnits = 0;
    for (const q of [cleanQuery]) {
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
      const record = await this.saveResearch(workspaceId, userId, 'COMPETITORS', cleanQuery, { candidates: [], quotaUnits, coverage: 'no_candidates' }, COMPETITOR_CACHE_TTL_MS);
      await this.meterResearch(workspaceId, record.id);
      return { researchId: record.id, query: cleanQuery, candidates: [], quotaUnits, coverage: 'no_candidates', cacheHit: false };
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
    const queryTerms = cleanQuery.toLowerCase().split(/\s+/).filter(term => term.length > 2);
    const rankedCandidates = candidates.map(candidate => {
      const metadata = `${candidate.title} ${candidate.description}`.toLowerCase();
      const matchedTerms = queryTerms.filter(term => metadata.includes(term));
      const topicRelevance = queryTerms.length ? matchedTerms.length / queryTerms.length : 0;
      const activity = candidate.videoCount > 0 ? Math.min(1, Math.log10(candidate.videoCount + 1) / 2) : 0;
      const publicScale = Math.min(1, Math.log10(candidate.viewCount + 1) / 8);
      const scoreComponents = { topicRelevance: Number((topicRelevance * 60).toFixed(1)),
        channelActivity: Number((activity * 20).toFixed(1)), publicPerformanceScale: Number((publicScale * 20).toFixed(1)) };
      return { ...candidate, matchedQueryTerms: matchedTerms,
        candidateScore: Number(Object.values(scoreComponents).reduce((sum, score) => sum + score, 0).toFixed(1)), scoreComponents };
    }).sort((a,b)=>b.candidateScore-a.candidateScore).slice(0,20);
    const record = await this.saveResearch(workspaceId, userId, 'COMPETITORS', cleanQuery, {
      candidates: rankedCandidates, quotaUnits, coverage: rankedCandidates.length >= 10 ? 'partial_sample' : 'limited_sample',
      source: 'YouTube Data API v3 search.list + channels.list', collectedAt: new Date().toISOString(),
    }, COMPETITOR_CACHE_TTL_MS);
    await this.meterResearch(workspaceId, record.id);
    return { researchId: record.id, query: cleanQuery, candidates: rankedCandidates, quotaUnits, coverage: rankedCandidates.length >= 10 ? 'partial_sample' : 'limited_sample', cacheHit: false,
      limitations: ['Candidates are public-channel matches, not verified direct competitors.', 'Subscriber and lifetime view counts are public channel metadata and may be hidden or delayed.', 'YouTube search results are relevance-ranked and do not represent the complete market.'] };
  }

  async benchmarks(userId: string, workspaceId: string, windowDays = 30) {
    await this.assertWorkspace(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'creatorIntelligence');
    if (![7, 30, 90].includes(windowDays)) throw new BadRequestException('windowDays must be 7, 30, or 90');
    const cached = await this.prisma.creatorResearchRecord.findFirst({
      where: { workspaceId, researchType: 'BENCHMARKS', query: String(windowDays), collectedAt: { gt: new Date(Date.now() - BENCHMARK_CACHE_TTL_MS) }, expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' },
    });
    if (cached) {
      const payload = cached.result as { cacheVersion?: number; channelRows?: Array<{ channelId: string; title: string; role: string; subscribers: number | null; sampleSize: number; medianViewsPerDay: number; medianEngagementRate: number | null; freshness: string | null; videos: PublicVideo[] }>; windowDays?: number; quotaUnits?: number; collectedAt?: string };
      if (payload.cacheVersion === 1 && Array.isArray(payload.channelRows)) {
        const channelRows = payload.channelRows;
        return {
          researchId: cached.id, windowDays, cohortSize: channelRows.length,
          benchmarks: channelRows.map(({ videos: _videos, ...row }) => row),
          methodology: 'Recent public videos are compared over the same publication window. Median views/day adjusts for video age; engagement rate is (public likes + comments) / public views.',
          coverage: channelRows.some(row => row.role === 'workspace_channel') && channelRows.length > 1 ? 'comparative_sample' : 'limited_sample',
          limitations: ['Public video statistics are snapshots, not private Studio analytics.', 'Views/day uses lifetime views divided by age because public historical view snapshots are unavailable for competitor channels.', 'Formats, audience size, geography and promotion can differ; compare cohorts cautiously.', 'Missing like/comment counts are excluded from engagement-rate samples.'],
          quotaUnits: 0, cachedQuotaUnits: payload.quotaUnits ?? null, collectedAt: payload.collectedAt ?? cached.collectedAt.toISOString(), cacheHit: true,
        };
      }
    }
    await this.billing.assertUsageLimit(userId, workspaceId, 'research.competitor_benchmarks');
    const latest = await this.prisma.creatorResearchRecord.findFirst({
      where: { workspaceId, researchType: 'COMPETITORS', expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' },
    });
    const payload = latest?.result as { candidates?: PublicChannel[] } | undefined;
    const competitorIds = (payload?.candidates ?? []).map(c => c.channelId).filter(Boolean).slice(0, 5);
    const own = await this.prisma.youTubeChannel.findFirst({ where: { workspaceId, credential: { revokedAt: null } }, orderBy: { lastSyncedAt: 'desc' } });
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
      const known = await this.prisma.youTubeChannel.findFirst({ where: { platformId: channelId, workspaceId, credential: { revokedAt: null } }, select: { title: true, subscriberCount: true } });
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
    const collectedAt = new Date().toISOString();
    const record = await this.saveResearch(workspaceId, userId, 'BENCHMARKS', String(windowDays), {
      cacheVersion: 1, channelRows, windowDays, quotaUnits, collectedAt,
    }, BENCHMARK_CACHE_TTL_MS);
    await this.meterResearch(workspaceId, record.id, 'research.competitor_benchmarks');
    return {
      researchId: record.id, windowDays, cohortSize: channelRows.length,
      benchmarks: channelRows.map(({ videos, ...row }) => row),
      methodology: 'Recent public videos are compared over the same publication window. Median views/day adjusts for video age; engagement rate is (public likes + comments) / public views.',
      coverage: channelRows.some(row => row.role === 'workspace_channel') && channelRows.length > 1 ? 'comparative_sample' : 'limited_sample',
      limitations: ['Public video statistics are snapshots, not private Studio analytics.', 'Views/day uses lifetime views divided by age because public historical view snapshots are unavailable for competitor channels.', 'Formats, audience size, geography and promotion can differ; compare cohorts cautiously.', 'Missing like/comment counts are excluded from engagement-rate samples.'],
      quotaUnits, collectedAt, cacheHit: false,
    };
  }


  async marketTrends(userId: string, workspaceId: string, windowDays = 30) {
    await this.assertWorkspace(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'creatorIntelligence');
    if (![7, 30, 90].includes(windowDays)) throw new BadRequestException('windowDays must be 7, 30, or 90');
    const cached = await this.prisma.creatorResearchRecord.findFirst({
      where: { workspaceId, researchType: 'MARKET_TRENDS', query: String(windowDays), collectedAt: { gt: new Date(Date.now() - MARKET_TRENDS_CACHE_TTL_MS) }, expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' },
    });
    if (cached) {
      const payload = cached.result as {
        cacheVersion?: number; windowDays: number; comparisonWindow: string; cohortSize: number; videosAnalyzed: number;
        quotaUnits: number; collectedAt: string; coverage: string; topics: unknown[];
        sampledVideoCount?: number; topVideos?: Array<{ videoId: string; title: string; channelTitle: string; viewsPerDayProxy: number }>;
        methodology: string; limitations: string[];
      };
      if (payload.cacheVersion === 4 && Array.isArray(payload.topVideos)) {
        const { cacheVersion: _cacheVersion, ...publicPayload } = payload;
        return { researchId: cached.id, ...publicPayload, quotaUnits: 0, cachedQuotaUnits: payload.quotaUnits, cacheHit: true };
      }
    }
    await this.billing.assertUsageLimit(userId, workspaceId, 'research.market_trends');
    const latest = await this.prisma.creatorResearchRecord.findFirst({
      where: { workspaceId, researchType: 'COMPETITORS', expiresAt: { gt: new Date() } }, orderBy: { collectedAt: 'desc' },
    });
    const stored = latest?.result as { candidates?: PublicChannel[] } | undefined;
    const own = await this.prisma.youTubeChannel.findFirst({ where: { workspaceId, credential: { revokedAt: null } }, orderBy: { lastSyncedAt: 'desc' } });
    const channels = [...new Set([...(own ? [own.platformId] : []), ...(stored?.candidates ?? []).slice(0, 5).map(c=>c.channelId)])];
    if (!channels.length) return { windowDays, cohortSize: 0, topics: [], coverage: 'insufficient_data', limitations: ['Connect a channel or discover public comparable channels first.'] };
    const youtube = this.youtube();
    const now = Date.now(), currentStart = now - windowDays * day, previousStart = currentStart - windowDays * day;
    const current = new Map<string, { videos: Set<string>; views: number; examples: string[]; channels: Set<string> }>();
    const previous = new Map<string, { videos: Set<string>; views: number; examples: string[]; channels: Set<string> }>();
    let quotaUnits = 0, collectedVideos = 0;
    const sampledVideos: Array<{ videoId: string; channelId: string; channelTitle: string; title: string; publishedAt: string; thumbnailUrl: string | null; views: number; likes: number | null; comments: number | null; durationSeconds: number | null; viewsPerDayProxy: number; engagementRate: number | null; titleLength: number }> = [];
    for (const channelId of channels.slice(0, 6)) {
      const result = await youtube.search.list({ part: ['snippet'], channelId, type: ['video'], order: 'date',
        publishedAfter: new Date(previousStart).toISOString(), maxResults: 50 });
      quotaUnits += 100;
      const items = (result.data.items ?? []).filter(item => Boolean(item.id?.videoId && item.snippet?.publishedAt));
      const ids = items.map(item=>item.id!.videoId!);
      const stats = new Map<string, { views: number; likes: number | null; comments: number | null; durationSeconds: number | null }>();
      for (let i=0;i<ids.length;i+=50) {
        const detail = await youtube.videos.list({ part:['statistics','contentDetails'], id:ids.slice(i,i+50), maxResults:50 });
        quotaUnits += 1;
        for (const video of detail.data.items ?? []) if (video.id) stats.set(video.id, {
          views: num(video.statistics?.viewCount) ?? 0, likes: num(video.statistics?.likeCount),
          comments: num(video.statistics?.commentCount), durationSeconds: duration(video.contentDetails?.duration),
        });
      }
      for (const item of items) {
        const id = item.id!.videoId!, published = new Date(item.snippet!.publishedAt!).getTime();
        if (published > now || published < previousStart) continue;
        collectedVideos++;
        const target = published >= currentStart ? current : previous;
        const title = item.snippet?.title ?? '';
        const metrics = stats.get(id) ?? { views: 0, likes: null, comments: null, durationSeconds: null };
        const viewsPerDayProxy = metrics.views / Math.max(1, (now - published) / day);
        const engagementRate = metrics.views > 0 && metrics.likes !== null && metrics.comments !== null
          ? Number(((metrics.likes + metrics.comments) / metrics.views).toFixed(5)) : null;
        sampledVideos.push({
          videoId: id, channelId, channelTitle: item.snippet?.channelTitle ?? 'Public channel',
          title, publishedAt: new Date(published).toISOString(),
          thumbnailUrl: item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? null,
          views: metrics.views, likes: metrics.likes, comments: metrics.comments,
          durationSeconds: metrics.durationSeconds, viewsPerDayProxy: Number(viewsPerDayProxy.toFixed(2)),
          engagementRate, titleLength: title.length,
        });
        const phrases = extractTopicTerms(title, MARKET_TOPIC_STOP_WORDS);
        for (const phrase of phrases) {
          const value = target.get(phrase) ?? { videos:new Set<string>(), views:0, examples:[], channels:new Set<string>() };
          value.videos.add(id); value.channels.add(channelId); value.views += metrics.views;
          if (value.examples.length<3) value.examples.push(title);
          target.set(phrase,value);
        }
      }
    }
    const topics = [...current.entries()].map(([topic,value])=>{
      const prior=previous.get(topic), delta=prior?.videos.size ? (value.videos.size-prior.videos.size)/prior.videos.size : null;
      return { topic, topicType: topic.includes(' ') ? 'phrase' : 'keyword', currentVideoCount:value.videos.size, previousVideoCount:prior?.videos.size??0,
        currentChannelCount:value.channels.size, previousChannelCount:prior?.channels.size??0,
        currentAverageViews:Math.round(value.views/Math.max(1,value.videos.size)),
        publishingChange:delta===null?null:Number(delta.toFixed(2)),
        status:!prior?.videos.size?'new_or_insufficient_baseline':delta!==null&&delta>=0.5&&value.videos.size>=3?'accelerating':'observed',
        exampleTitles:value.examples };
    }).sort((a,b)=>(b.publishingChange??-1)-(a.publishingChange??-1)).slice(0,40);
    const topVideos = sampledVideos.sort((a,b)=>b.viewsPerDayProxy-a.viewsPerDayProxy).slice(0,30);
    const payload = {
      cacheVersion: 4, windowDays, comparisonWindow: `preceding ${windowDays} days`, cohortSize: channels.length,
      videosAnalyzed: collectedVideos, sampledVideoCount: sampledVideos.length, topVideos,
      quotaUnits, collectedAt: new Date(now).toISOString(),
      coverage: channels.length > 1 ? 'multi_channel_public_sample' : 'single_channel_sample', topics,
      methodology: 'Extracts individual keywords and adjacent two-word phrases from sampled public YouTube titles across the connected channel and up to five discovered comparable candidates. Also returns public video metadata examples ranked by lifetime views/day proxy; this is not real-time velocity or private Studio performance.',
      limitations: ['Search results are relevance-ranked and do not cover the full YouTube market.', 'Topic extraction uses adjacent lexical bigrams; synonyms and semantically related phrases may still be split.', 'A 50% increase with at least three current-window videos is an acceleration signal, not proof of demand.', 'Competitor public lifetime views are not historical view snapshots.', 'Views/day is an age-adjusted lifetime proxy, not current velocity. CTR, impressions, retention and private revenue are not available for competitor videos.', 'Thumbnail URLs are external YouTube references; Hookd does not download or store thumbnail or video media.'],
    };
    const record = await this.saveResearch(workspaceId, userId, 'MARKET_TRENDS', String(windowDays), payload, MARKET_TRENDS_CACHE_TTL_MS);
    await this.meterResearch(workspaceId, record.id, 'research.market_trends');
    return { researchId: record.id, ...payload, cacheHit: false };
  }

  async latestResearch(userId: string, workspaceId: string) {
    await this.assertWorkspace(userId, workspaceId);
    return this.prisma.creatorResearchRecord.findMany({
      where: { workspaceId, expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' }, take: 20,
      select: { id: true, researchType: true, query: true, collectedAt: true, expiresAt: true },
    });
  }

  private saveResearch(workspaceId: string, userId: string, researchType: string, query: string, result: object, ttlMs = 30 * day) {
    return this.prisma.creatorResearchRecord.create({
      data: { workspaceId, createdByUserId: userId, researchType, query, result,
        collectedAt: new Date(), expiresAt: new Date(Date.now() + ttlMs) },
    });
  }
}
