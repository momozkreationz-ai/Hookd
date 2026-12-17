import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type VideoInsight = {
  id: string; platformId: string; title: string; publishedAt: Date | null;
  views: number; likes: number | null; comments: number | null;
  viewsPerDay: number; velocityPerDay: number; outlierScore: number; robustZScore: number;
  measurementBasis: 'OBSERVED_SNAPSHOT_DELTA' | 'LIFETIME_VIEWS_PER_DAY_PROXY' | 'INSUFFICIENT_SNAPSHOT_INTERVAL';
  snapshotIntervalDays: number | null;
  outlierClass: 'INSUFFICIENT_DATA' | 'NORMAL' | 'ABOVE_BASELINE' | 'OUTLIER' | 'STRONG_OUTLIER';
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
const topicTerms = (value: string) => {
  const words = value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const valid = (word: string) => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word);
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
      let measurementBasis: VideoInsight['measurementBasis'] = 'LIFETIME_VIEWS_PER_DAY_PROXY';
      let snapshotIntervalDays: number | null = null;
      if (latest && previous) {
        const elapsedDays = (latest.capturedAt.getTime() - previous.capturedAt.getTime()) / 86_400_000;
        if (elapsedDays >= 1 / 24) {
          snapshotIntervalDays = elapsedDays;
          velocityPerDay = Math.max(0, views - Number(previous.viewCount)) / elapsedDays;
          measurementBasis = 'OBSERVED_SNAPSHOT_DELTA';
        } else {
          velocityPerDay = 0;
          measurementBasis = 'INSUFFICIENT_SNAPSHOT_INTERVAL';
        }
      }
      return {
        id: video.id, platformId: video.platformId, title: video.title, publishedAt: video.publishedAt,
        views, likes: safeNumber(latest?.likeCount), comments: safeNumber(latest?.commentCount),
        viewsPerDay, velocityPerDay, outlierScore: 0, robustZScore: 0,
        measurementBasis, snapshotIntervalDays, outlierClass: 'INSUFFICIENT_DATA',
        thumbnailUrl: video.thumbnailUrl, tags: video.tags,
      };
    });
    // Never compare lifetime views/day proxies with observed snapshot-to-snapshot velocity.
    const observed = mapped.filter(video => video.measurementBasis === 'OBSERVED_SNAPSHOT_DELTA');
    const velocities = observed.map(video => video.velocityPerDay);
    const baseline = median(velocities);
    const mad = median(velocities.map(value => Math.abs(value - baseline)));
    const robustScale = Math.max(mad, baseline * 0.06745, 0.6745);
    const enoughEvidence = observed.length >= 5;
    for (const video of mapped) {
      if (video.measurementBasis !== 'OBSERVED_SNAPSHOT_DELTA' || !enoughEvidence || baseline <= 0) {
        video.outlierClass = 'INSUFFICIENT_DATA';
        continue;
      }
      video.outlierScore = video.velocityPerDay / baseline;
      video.robustZScore = 0.6745 * (video.velocityPerDay - baseline) / robustScale;
      video.outlierClass = video.outlierScore >= 3 && video.robustZScore >= 3
        ? 'STRONG_OUTLIER'
        : video.outlierScore >= 2 && video.robustZScore >= 2
          ? 'OUTLIER'
          : video.outlierScore >= 1.5 ? 'ABOVE_BASELINE' : 'NORMAL';
    }
    const confidence = observed.length < 5 || baseline <= 0 ? 'insufficient' : observed.length >= 30 ? 'high' : observed.length >= 10 ? 'medium' : 'low';
    const proxySampleSize = mapped.filter(video => video.measurementBasis === 'LIFETIME_VIEWS_PER_DAY_PROXY').length;
    const insufficientIntervalSampleSize = mapped.filter(video => video.measurementBasis === 'INSUFFICIENT_SNAPSHOT_INTERVAL').length;
    return { channel, videos: mapped, baseline, observedSampleSize: observed.length, proxySampleSize, insufficientIntervalSampleSize, mad, confidence };
  }

  async overview(userId: string, workspaceId: string) {
    const { channel, videos, baseline, observedSampleSize, proxySampleSize, insufficientIntervalSampleSize, confidence } = await this.load(userId, workspaceId);
    const totalViews = videos.reduce((sum, video) => sum + video.views, 0);
    const recent = videos.filter(video => video.publishedAt && Date.now() - video.publishedAt.getTime() <= 30 * 86_400_000);
    const top = [...videos].sort((a, b) => b.outlierScore - a.outlierScore || b.viewsPerDay - a.viewsPerDay).slice(0, 5);
    return {
      channel: { id: channel.id, platformId: channel.platformId, title: channel.title, thumbnailUrl: channel.thumbnailUrl },
      sampleSize: videos.length, totalTrackedViews: totalViews,
      averageViewsPerVideo: videos.length ? Math.round(totalViews / videos.length) : 0,
      videosPublishedLast30Days: recent.length, medianDailyViewVelocity: Math.round(baseline),
      topPerformers: top.map(video => ({ ...video, publishedAt: video.publishedAt?.toISOString() ?? null })),
      dataQuality: { snapshotCoverage: videos.length ? observedSampleSize / videos.length : 0,
        observedVelocitySampleSize: observedSampleSize, proxyOnlyVideos: proxySampleSize, insufficientSnapshotIntervals: insufficientIntervalSampleSize, confidence,
        snapshotsAvailable: observedSampleSize >= 5 && baseline > 0, note: 'Outlier comparisons use only videos with at least two timestamped observations. Lifetime views/day is shown as a proxy but is never mixed into the observed-velocity baseline.' },
    };
  }

  async outliers(userId: string, workspaceId: string) {
    const { videos, baseline, observedSampleSize, proxySampleSize, insufficientIntervalSampleSize, confidence, mad } = await this.load(userId, workspaceId);
    const results = videos.filter(video => video.outlierClass === 'OUTLIER' || video.outlierClass === 'STRONG_OUTLIER')
      .sort((a, b) => b.outlierScore - a.outlierScore).slice(0, 30);
    const status = observedSampleSize >= 5 && baseline > 0 ? 'AVAILABLE' : 'INSUFFICIENT_DATA';
    return {
      status,
      message: status === 'AVAILABLE'
        ? 'Outliers are ranked against the median observed daily view velocity of this channel.'
        : observedSampleSize < 5
          ? 'Hookd needs at least five videos with two sufficiently separated metric snapshots before it can make a reliable within-channel outlier comparison.'
          : 'The observed videos have no positive median view velocity yet, so Hookd cannot calculate a meaningful outlier ratio.',
      baselineDailyViews: Math.round(baseline), baselineSampleSize: observedSampleSize,
      proxyOnlyVideos: proxySampleSize, insufficientSnapshotIntervals: insufficientIntervalSampleSize, confidence, medianAbsoluteDeviation: Number(mad.toFixed(2)), count: results.length,
      items: results.map(video => ({
        ...video, publishedAt: video.publishedAt?.toISOString() ?? null, confidence,
        explanation: video.outlierClass === 'STRONG_OUTLIER'
          ? 'Exceptional observed view velocity versus this channel’s median and robust spread.'
          : 'At least twice the channel median observed view velocity and above the robust deviation threshold.',
      })),
      methodology: 'Outlier score is observed view-count change divided by elapsed time, compared with the channel median. A robust deviation score uses median absolute deviation. Videos with only one snapshot use a lifetime views/day proxy for display but are excluded from the outlier baseline. This is a within-channel screening signal, not a causal or cross-channel performance claim.',
      limitations: ['At least five videos with two snapshots are required for outlier classification.', 'Short snapshot intervals under one hour are excluded from observed velocity.', 'Changes in views can reflect platform corrections as well as audience activity.', 'No video files are downloaded or stored.'],
    };
  }

  async topics(userId: string, workspaceId: string) {
    const { videos, baseline, observedSampleSize } = await this.load(userId, workspaceId);
    const groups = new Map<string, { count: number; totalViews: number; viewsPerDay: number[]; observedVelocities: number[]; titles: string[]; sourceRefs: string[] }>();
    for (const video of videos) {
      const phrases = new Set([...topicTerms(video.title), ...video.tags.flatMap(topicTerms)]);
      for (const topic of phrases) {
        const group = groups.get(topic) ?? { count: 0, totalViews: 0, viewsPerDay: [], observedVelocities: [], titles: [], sourceRefs: [] };
        group.count += 1;
        group.totalViews += video.views;
        group.viewsPerDay.push(video.viewsPerDay);
        if (video.measurementBasis === 'OBSERVED_SNAPSHOT_DELTA') group.observedVelocities.push(video.velocityPerDay);
        if (group.titles.length < 3) group.titles.push(video.title);
        if (group.sourceRefs.length < 10) group.sourceRefs.push(video.platformId);
        groups.set(topic, group);
      }
    }
    const items = [...groups.entries()].map(([topic, data]) => {
      const medianObservedVelocity = data.observedVelocities.length ? median(data.observedVelocities) : null;
      const relativeObservedVelocity = medianObservedVelocity !== null && baseline > 0 ? Number((medianObservedVelocity / baseline).toFixed(2)) : null;
      return {
        topic, topicType: topic.includes(' ') ? 'phrase' : 'keyword',
        videoCount: data.count, averageViews: Math.round(data.totalViews / data.count),
        medianLifetimeViewsPerDayProxy: Number(median(data.viewsPerDay).toFixed(2)),
        observedVelocitySampleSize: data.observedVelocities.length,
        medianObservedViewsPerDay: medianObservedVelocity === null ? null : Number(medianObservedVelocity.toFixed(2)),
        relativeToChannelBaseline: relativeObservedVelocity,
        performanceEvidence: relativeObservedVelocity === null ? 'INSUFFICIENT_OBSERVED_SNAPSHOTS' : 'OBSERVED_SNAPSHOT_VELOCITY',
        exampleTitles: data.titles, sourceVideoIds: data.sourceRefs,
      };
    }).sort((a, b) => (b.relativeToChannelBaseline ?? -1) - (a.relativeToChannelBaseline ?? -1) || b.videoCount - a.videoCount).slice(0, 40);
    return {
      sampleSize: videos.length, observedVelocitySampleSize: observedSampleSize,
      channelBaselineDailyViews: baseline > 0 ? Math.round(baseline) : null, items,
      methodology: 'Topics include individual keywords and adjacent two-word phrases from titles and tags. Lifetime views/day is shown only as an age-adjusted proxy; observed snapshot velocity is reported separately and compared only when timestamped observations exist.',
      limitations: ['Phrase extraction is lexical and does not infer synonyms or search volume.', 'Lifetime views/day is not current velocity and is never combined with observed snapshot-to-snapshot velocity.', 'Topics are discovery hints from the connected channel, not proof of audience demand.'],
    };
  }

  async opportunities(userId: string, workspaceId: string) {
    const { videos, baseline, observedSampleSize } = await this.load(userId, workspaceId);
    const [research, trendResearch] = await Promise.all([
      this.prisma.creatorResearchRecord.findFirst({
        where: { workspaceId, researchType: 'COMPETITORS', expiresAt: { gt: new Date() } },
        orderBy: { collectedAt: 'desc' },
      }),
      this.prisma.creatorResearchRecord.findFirst({
        where: { workspaceId, researchType: 'MARKET_TRENDS', expiresAt: { gt: new Date() } },
        orderBy: { collectedAt: 'desc' },
      }),
    ]);
    const researchResult = research?.result as { candidates?: Array<{ channelId: string; title: string; description: string }> } | undefined;
    const trendResult = trendResearch?.result as { cacheVersion?: number; topics?: Array<{ topic: string; topicType?: string; currentVideoCount?: number; currentChannelCount?: number; publishingChange?: number | null; status?: string }> } | undefined;
    const hasCurrentTrendResearch = trendResult?.cacheVersion === 4;
    const competitors = researchResult?.candidates ?? [];
    const marketTopics = hasCurrentTrendResearch ? trendResult?.topics ?? [] : [];
    const groups = new Map<string, { count: number; totalViews: number; viewsPerDay: number[]; observedVelocities: number[]; examples: string[]; sourceRefs: string[] }>();
    for (const video of videos) {
      for (const topic of new Set([...topicTerms(video.title), ...video.tags.flatMap(topicTerms)])) {
        const group = groups.get(topic) ?? { count: 0, totalViews: 0, viewsPerDay: [], observedVelocities: [], examples: [], sourceRefs: [] };
        group.count += 1;
        group.totalViews += video.views;
        group.viewsPerDay.push(video.viewsPerDay);
        if (video.measurementBasis === 'OBSERVED_SNAPSHOT_DELTA') group.observedVelocities.push(video.velocityPerDay);
        if (group.examples.length < 3) group.examples.push(video.title);
        if (group.sourceRefs.length < 10) group.sourceRefs.push(video.platformId);
        groups.set(topic, group);
      }
    }
    const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
    const ranked = [...groups.entries()].filter(([, value]) => value.count >= 2).map(([topic, value]) => {
      const matchingCompetitors = competitors.filter(candidate => topicTerms(`${candidate.title} ${candidate.description}`).includes(topic));
      const marketSignal = marketTopics.find(item => item.topic === topic);
      const medianObservedVelocity = value.observedVelocities.length ? median(value.observedVelocities) : null;
      const relativeObservedVelocity = medianObservedVelocity !== null && baseline > 0 ? medianObservedVelocity / baseline : null;
      const scoreComponents = {
        observedPerformance: relativeObservedVelocity !== null && value.observedVelocities.length >= 2
          ? Number(clamp((relativeObservedVelocity / 3) * 35, 35).toFixed(1)) : null,
        repeatCoverage: Number(clamp((value.count / 5) * 15, 15).toFixed(1)),
        connectedSampleCoverage: Number(clamp((videos.length / 25) * 15, 15).toFixed(1)),
        publicCompetitorEvidence: research
          ? Number(clamp(competitors.length ? matchingCompetitors.length / competitors.length * 15 : 0, 15).toFixed(1)) : null,
        marketTrendEvidence: hasCurrentTrendResearch
          ? Number(clamp(((marketSignal?.currentVideoCount ?? 0) / 10) * 10 + ((marketSignal?.currentChannelCount ?? 0) / 5) * 10, 20).toFixed(1)) : null,
      };
      const availableScore = Object.values(scoreComponents).filter((score): score is number => score !== null);
      const opportunityScore = Number(availableScore.reduce((sum, score) => sum + score, 0).toFixed(1));
      const availableWeight = (scoreComponents.observedPerformance === null ? 0 : 35) + 15 + 15 +
        (scoreComponents.publicCompetitorEvidence === null ? 0 : 15) + (scoreComponents.marketTrendEvidence === null ? 0 : 20);
      const evidenceCoverage = Number(availableWeight.toFixed(0));
      return {
        topic, topicType: topic.includes(' ') ? 'phrase' : 'keyword',
        videoCount: value.count, averageViews: Math.round(value.totalViews / value.count),
        medianLifetimeViewsPerDayProxy: Number(median(value.viewsPerDay).toFixed(2)),
        observedVelocitySampleSize: value.observedVelocities.length,
        medianObservedViewsPerDay: medianObservedVelocity === null ? null : Number(medianObservedVelocity.toFixed(2)),
        relativeToChannelBaseline: relativeObservedVelocity === null ? null : Number(relativeObservedVelocity.toFixed(2)),
        exampleTitles: value.examples,
        evidence: { source: 'workspace_connected_channel', videoPlatformIds: value.sourceRefs,
          competitorResearchId: research?.id ?? null, competitorCandidatesObserved: competitors.length,
          matchingPublicCandidates: matchingCompetitors.length, marketTrendResearchId: hasCurrentTrendResearch ? trendResearch?.id ?? null : null,
          marketTrendSignal: marketSignal ? { currentVideoCount: marketSignal.currentVideoCount ?? 0,
            currentChannelCount: marketSignal.currentChannelCount ?? 0, publishingChange: marketSignal.publishingChange ?? null,
            status: marketSignal.status ?? 'observed' } : null },
        scoreComponents, opportunityScore, evidenceCoveragePercent: evidenceCoverage,
        rationale: 'Ranks content hypotheses using repeated coverage, connected-channel performance when comparable snapshots exist, and sampled public market signals when available. It does not estimate search demand or prove a market gap.',
        confidence: evidenceCoverage >= 80 && videos.length >= 20 && value.count >= 3 ? 'medium' : 'low',
      };
    }).sort((a, b) => b.opportunityScore - a.opportunityScore || b.evidenceCoveragePercent - a.evidenceCoveragePercent).slice(0, 20);
    return {
      sampleSize: videos.length, observedVelocitySampleSize: observedSampleSize,
      competitorSampleSize: competitors.length, marketTrendSampleSize: marketTopics.length, opportunities: ranked,
      scoring: { maximum: 100, components: ['observedPerformance','repeatCoverage','connectedSampleCoverage','publicCompetitorEvidence','marketTrendEvidence'],
        note: 'Unavailable evidence components are omitted rather than treated as zero. Evidence coverage shows how much of the 100-point score could be assessed; scores are prioritization heuristics, not probabilities.' },
      evidenceFreshness: { competitors: research?.collectedAt.toISOString() ?? null, marketTrends: hasCurrentTrendResearch ? trendResearch?.collectedAt.toISOString() ?? null : null },
      limitations: ['Uses this connected channel and sampled public YouTube title/description data when available.',
        'Public channel titles and descriptions are weak evidence of topic coverage; absence of a match does not mean absence of competition.',
        'A low video count is not proof of unmet audience demand. YouTube Data API does not provide search-volume estimates in this workflow.',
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
