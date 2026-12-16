import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type VideoInsight = {
  id: string; platformId: string; title: string; publishedAt: Date | null;
  views: number; likes: number | null; comments: number | null;
  viewsPerDay: number; velocityPerDay: number; outlierScore: number;
  thumbnailUrl: string | null; tags: string[];
};

const STOP_WORDS = new Set([
  'about','after','again','also','been','being','best','but','can','could','day','did','does','for','from','get','got','has','have','how',
  'into','its','just','like','make','more','most','new','not','now','off','one','our','out','over','own','really','she','should','some',
  'than','that','the','their','them','then','there','these','they','this','those','through','time','too','top','very','was','were','what',
  'when','where','which','while','who','will','with','you','your','2024','2025','2026',
]);

const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};
const safeNumber = (value: bigint | null | undefined) => value === null || value === undefined ? null : Number(value);
const tokens = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ')
  .split(/\s+/).filter(word => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));

@Injectable()
export class IntelligenceService {
  constructor(private readonly prisma: PrismaService) {}

  private async load(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    const channel = await this.prisma.youTubeChannel.findFirst({
      where: { workspaceId, credential: { revokedAt: null } }, orderBy: { lastSyncedAt: 'desc' },
      include: { snapshots: { orderBy: { capturedAt: 'desc' }, take: 2 } },
    });
    if (!channel) throw new NotFoundException('Connect and sync a YouTube channel before requesting intelligence');
    const videos = await this.prisma.youTubeVideo.findMany({
      where: { channelId: channel.id, privacyStatus: { in: ['public', 'unlisted'] } },
      orderBy: { publishedAt: 'desc' },
      include: { snapshots: { orderBy: { capturedAt: 'desc' }, take: 2 } },
      take: 500,
    });
    const now = Date.now();
    const mapped: VideoInsight[] = videos.map(video => {
      const latest = video.snapshots[0];
      const previous = video.snapshots[1];
      const views = safeNumber(latest?.viewCount) ?? 0;
      const ageDays = Math.max(1, (now - (video.publishedAt?.getTime() ?? now)) / 86_400_000);
      const viewsPerDay = views / ageDays;
      let velocityPerDay = viewsPerDay;
      if (latest && previous) {
        const elapsedDays = Math.max(1 / 24, (latest.capturedAt.getTime() - previous.capturedAt.getTime()) / 86_400_000);
        velocityPerDay = Math.max(0, views - Number(previous.viewCount)) / elapsedDays;
      }
      return {
        id: video.id, platformId: video.platformId, title: video.title, publishedAt: video.publishedAt,
        views, likes: safeNumber(latest?.likeCount), comments: safeNumber(latest?.commentCount),
        viewsPerDay, velocityPerDay, outlierScore: 0, thumbnailUrl: video.thumbnailUrl, tags: video.tags,
      };
    });
    const baseline = median(mapped.map(video => video.velocityPerDay).filter(value => value > 0));
    for (const video of mapped) video.outlierScore = baseline > 0 ? video.velocityPerDay / baseline : 0;
    return { channel, videos: mapped, baseline };
  }

  async overview(userId: string, workspaceId: string) {
    const { channel, videos, baseline } = await this.load(userId, workspaceId);
    const totalViews = videos.reduce((sum, video) => sum + video.views, 0);
    const recent = videos.filter(video => video.publishedAt && Date.now() - video.publishedAt.getTime() <= 30 * 86_400_000);
    const top = [...videos].sort((a, b) => b.outlierScore - a.outlierScore).slice(0, 5);
    return {
      channel: { id: channel.id, platformId: channel.platformId, title: channel.title, thumbnailUrl: channel.thumbnailUrl },
      sampleSize: videos.length, totalTrackedViews: totalViews,
      averageViewsPerVideo: videos.length ? Math.round(totalViews / videos.length) : 0,
      videosPublishedLast30Days: recent.length, medianDailyViewVelocity: Math.round(baseline),
      topPerformers: top.map(video => ({ ...video, publishedAt: video.publishedAt?.toISOString() ?? null })),
      dataQuality: { snapshotCoverage: videos.length ? videos.filter(video => video.velocityPerDay > 0).length / videos.length : 0,
        snapshotsAvailable: videos.some(video => video.velocityPerDay > 0), note: 'Insights use the latest authorized channel snapshots and up to 500 public or unlisted videos.' },
    };
  }

  async outliers(userId: string, workspaceId: string) {
    const { videos, baseline } = await this.load(userId, workspaceId);
    const results = videos.filter(video => video.outlierScore >= 1.5).sort((a, b) => b.outlierScore - a.outlierScore).slice(0, 30);
    return {
      baselineDailyViews: Math.round(baseline), count: results.length,
      items: results.map(video => ({
        ...video, publishedAt: video.publishedAt?.toISOString() ?? null,
        explanation: video.outlierScore >= 3 ? 'Exceptional view velocity versus this channel’s current median.' : 'Above-baseline view velocity versus this channel’s current median.',
        confidence: video.velocityPerDay > 0 && videos.length >= 10 ? 'medium' : 'low',
      })),
      methodology: 'Outlier score is the video’s observed daily view velocity divided by the channel median. It is a within-channel screening signal, not a causal or cross-channel performance claim.',
    };
  }

  async topics(userId: string, workspaceId: string) {
    const { videos } = await this.load(userId, workspaceId);
    const groups = new Map<string, { count: number; totalViews: number; weightedViews: number; titles: string[] }>();
    for (const video of videos) {
      const words = new Set([...tokens(video.title), ...video.tags.flatMap(tokens)]);
      for (const word of words) {
        const group = groups.get(word) ?? { count: 0, totalViews: 0, weightedViews: 0, titles: [] };
        group.count += 1; group.totalViews += video.views;
        group.weightedViews += video.views * Math.min(video.outlierScore || 1, 5);
        if (group.titles.length < 3) group.titles.push(video.title);
        groups.set(word, group);
      }
    }
    return {
      sampleSize: videos.length,
      items: [...groups.entries()].map(([topic, data]) => ({
        topic, videoCount: data.count, averageViews: Math.round(data.totalViews / data.count),
        performanceIndex: videos.length ? Number((data.weightedViews / Math.max(1, data.totalViews)).toFixed(2)) : 0,
        exampleTitles: data.titles,
      })).sort((a, b) => b.performanceIndex * Math.log2(b.videoCount + 1) - a.performanceIndex * Math.log2(a.videoCount + 1)).slice(0, 30),
      methodology: 'Topics are lightweight keyword clusters from titles and tags. Treat them as discovery hints; semantic clustering and cross-channel demand analysis are planned for later iterations.',
    };
  }

  async opportunities(userId: string, workspaceId: string) {
    const { videos } = await this.load(userId, workspaceId);
    const research = await this.prisma.creatorResearchRecord.findFirst({
      where: { workspaceId, researchType: 'COMPETITORS', expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' },
    });
    const researchResult = research?.result as { candidates?: Array<{ channelId: string; title: string; description: string }> } | undefined;
    const competitors = researchResult?.candidates ?? [];
    const groups = new Map<string, { count: number; totalViews: number; outlierTotal: number; examples: string[]; sourceRefs: string[] }>();
    for (const video of videos) {
      for (const word of new Set([...tokens(video.title), ...video.tags.flatMap(tokens)])) {
        const group = groups.get(word) ?? { count: 0, totalViews: 0, outlierTotal: 0, examples: [], sourceRefs: [] };
        group.count += 1; group.totalViews += video.views; group.outlierTotal += video.outlierScore;
        if (group.examples.length < 3) group.examples.push(video.title);
        if (group.sourceRefs.length < 10) group.sourceRefs.push(video.platformId);
        groups.set(word, group);
      }
    }
    const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
    const ranked = [...groups.entries()].filter(([, value]) => value.count >= 2).map(([topic, value]) => {
      const averageOutlierScore = value.outlierTotal / value.count;
      const matchingCompetitors = competitors.filter(candidate => tokens(`${candidate.title} ${candidate.description}`).includes(topic));
      const scoreComponents = {
        observedPerformance: Number(clamp((averageOutlierScore / 3) * 40, 40).toFixed(1)),
        repeatCoverage: Number(clamp((value.count / 5) * 20, 20).toFixed(1)),
        connectedSampleCoverage: Number(clamp((videos.length / 25) * 20, 20).toFixed(1)),
        publicCompetitorEvidence: Number(clamp(competitors.length ? matchingCompetitors.length / competitors.length * 20 : 0, 20).toFixed(1)),
      };
      const opportunityScore = Number(Object.values(scoreComponents).reduce((sum, score) => sum + score, 0).toFixed(1));
      return { topic, videoCount: value.count, averageViews: Math.round(value.totalViews / value.count),
        averageOutlierScore: Number(averageOutlierScore.toFixed(2)), exampleTitles: value.examples,
        evidence: { source: 'workspace_connected_channel', videoPlatformIds: value.sourceRefs,
          competitorResearchId: research?.id ?? null, competitorCandidatesObserved: competitors.length,
          matchingPublicCandidates: matchingCompetitors.length },
        scoreComponents, opportunityScore,
        rationale: 'Prioritizes research candidates using observed channel performance, repeat coverage, sample coverage and available public competitor metadata. It does not estimate demand or prove a market gap.',
        confidence: videos.length >= 20 && value.count >= 3 && competitors.length >= 5 ? 'medium' : 'low' };
    }).sort((a, b) => b.opportunityScore - a.opportunityScore).slice(0, 15);
    return {
      sampleSize: videos.length, competitorSampleSize: competitors.length, opportunities: ranked,
      scoring: { maximum: 100, components: ['observedPerformance','repeatCoverage','connectedSampleCoverage','publicCompetitorEvidence'],
        note: 'Missing competitor research contributes zero competitor-evidence points and lowers confidence; it is not treated as low competition.' },
      evidenceFreshness: research?.collectedAt.toISOString() ?? null,
      limitations: ['Uses this connected channel and sampled public competitor channel metadata when available.',
        'Public channel titles and descriptions are weak evidence of topic coverage; absence of a match does not mean absence of competition.',
        'A low video count is not proof of unmet audience demand. Search demand and audience intent are not inferred.',
        'Scores are prioritization heuristics, not probabilities or causal estimates.'],
    };
  }

  async trends(userId: string, workspaceId: string, window: string) {
    const days = window === '7d' ? 7 : window === '30d' ? 30 : window === '90d' ? 90 : null;
    if (!days) throw new BadRequestException('window must be one of 7d, 30d, or 90d');
    const { videos } = await this.load(userId, workspaceId);
    const now = Date.now();
    const currentStart = now - days * 86_400_000;
    const previousStart = currentStart - days * 86_400_000;
    const current = new Map<string, { count: number; views: number; examples: string[] }>();
    const previous = new Map<string, { count: number; views: number; examples: string[] }>();
    for (const video of videos) {
      if (!video.publishedAt) continue;
      const timestamp = video.publishedAt.getTime();
      if (timestamp < previousStart || timestamp > now) continue;
      const target = timestamp >= currentStart ? current : previous;
      for (const topic of new Set([...tokens(video.title), ...video.tags.flatMap(tokens)])) {
        const value = target.get(topic) ?? { count: 0, views: 0, examples: [] };
        value.count += 1; value.views += video.views;
        if (value.examples.length < 2) value.examples.push(video.title);
        target.set(topic, value);
      }
    }
    const items = [...current.entries()].map(([topic, value]) => {
      const prior = previous.get(topic);
      const change = prior?.count ? (value.count - prior.count) / prior.count : null;
      return { topic, currentVideoCount: value.count, previousVideoCount: prior?.count ?? 0,
        currentAverageViews: Math.round(value.views / value.count),
        publishingChange: change === null ? null : Number(change.toFixed(2)),
        status: !prior?.count ? 'new_or_insufficient_baseline' : change !== null && change >= 0.5 && value.count >= 3
          ? 'accelerating' : 'observed',
        exampleTitles: value.examples };
    }).sort((a, b) => (b.publishingChange ?? -1) - (a.publishingChange ?? -1)).slice(0, 30);
    return {
      window: `${days}d`, comparisonWindow: `preceding ${days}d`,
      sampleSize: videos.filter(video => video.publishedAt && video.publishedAt.getTime() >= previousStart && video.publishedAt.getTime() <= now).length,
      collectedAt: new Date(now).toISOString(), minimumCoverageVideos: 3,
      items,
      methodology: 'Lexical topic counts from connected-channel titles and tags. Acceleration compares publishing counts in equal-length windows; it is not external market demand.',
      limitations: ['This endpoint measures one connected channel only, not cross-channel market trends.',
        'A topic is marked accelerating only with at least three current-window videos and a 50% increase over a non-empty prior window.',
        'New topics without a prior baseline are not classified as emerging.'],
    };
  }

}
