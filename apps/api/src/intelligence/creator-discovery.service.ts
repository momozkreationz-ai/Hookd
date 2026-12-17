import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService } from '../billing/billing.service';
import { CreatorIdeaBriefDto } from './dto/creator-idea-brief.dto';
import { buildActionableContentPlan, buildCreatorStrategy } from './creator-strategy';
import { buildAdvancedCreatorIntelligence } from './advanced-creator-intelligence';

const STOP = new Set(['the','and','for','with','that','this','from','your','you','are','how','what','why','when','into','about','can','will','make','using','use','its','their','they','them','our','out','all','new','best','top','content','creator','channel','video','videos','create','creating','want','people','help']);

const NICHE_TAXONOMY = [
  { niche: 'Education', subNiche: 'Practical tutorials and how-to', themes: ['tutorial','guide','learn','lesson','how to','explained'] },
  { niche: 'Technology', subNiche: 'Software, apps and AI', themes: ['software','technology','app','coding','artificial intelligence','ai tools'] },
  { niche: 'Business', subNiche: 'Entrepreneurship and small business', themes: ['business','entrepreneur','startup','marketing','sales','side hustle'] },
  { niche: 'Personal finance', subNiche: 'Money skills and investing education', themes: ['finance','budget','saving','investing','money','debt'] },
  { niche: 'Health and fitness', subNiche: 'Fitness and healthy living', themes: ['fitness','workout','nutrition','health','exercise','wellness'] },
  { niche: 'Food', subNiche: 'Cooking and food discovery', themes: ['food','cooking','recipe','restaurant','baking','meal'] },
  { niche: 'Entertainment', subNiche: 'Comedy and personality-led content', themes: ['comedy','funny','reaction','entertainment','challenge','storytime'] },
  { niche: 'Lifestyle', subNiche: 'Daily life, travel and personal development', themes: ['lifestyle','travel','fashion','beauty','productivity','personal growth'] },
  { niche: 'Gaming', subNiche: 'Gameplay and gaming commentary', themes: ['gaming','gameplay','gamer','walkthrough','esports','stream'] },
  { niche: 'Creative arts', subNiche: 'Photography, filmmaking and design', themes: ['photography','filmmaking','video editing','design','music','art'] },
];

const cosine = (a: number[], b: number[]) => {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { const av = a[i] ?? 0; const bv = b[i] ?? 0; dot += av * bv; aa += av ** 2; bb += bv ** 2; }
  return aa && bb ? dot / (Math.sqrt(aa) * Math.sqrt(bb)) : 0;
};

const terms = (text: string) => [...new Set(text.toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
  .filter(word => word.length > 2 && !STOP.has(word) && !/^\d+$/.test(word)))];

@Injectable()
export class CreatorDiscoveryService {
  constructor(private readonly prisma: PrismaService, private readonly billing: BillingService) {}

  private async meterDiscovery(workspaceId: string, researchId: string) {
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    await this.billing.recordUsage({
      workspaceId, metric: 'research.niche_classification', quantity: 1, source: 'creator_discovery',
      idempotencyKey: `niche-classification:${researchId}`, periodStart, periodEnd,
    });
  }

  private async assertWorkspace(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
  }


  private async classifyBrief(briefText: string, keywords: string[], useSemanticEmbeddings = false) {
    const apiKey = process.env.OPENAI_API_KEY;
    let fallbackReason: string | null = null;
    if (useSemanticEmbeddings && !apiKey) fallbackReason = 'Semantic embeddings were requested but are not configured; lexical classification was used.';
    if (useSemanticEmbeddings && apiKey) {
      try {
        const labels = NICHE_TAXONOMY.map(item => `${item.niche}: ${item.subNiche}. ${item.themes.join(', ')}`);
        const response = await fetch('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: process.env.CREATOR_EMBEDDING_MODEL || 'text-embedding-3-small', input: [briefText.slice(0, 5000), ...labels] }),
          signal: AbortSignal.timeout(12_000),
        });
        if (!response.ok) throw new Error(`Embedding provider returned HTTP ${response.status}`);
        const body = await response.json() as { data?: Array<{ embedding: number[]; index: number }> };
        const vectors = (body.data ?? []).sort((a,b)=>a.index-b.index).map(row=>row.embedding);
        if (vectors.length !== labels.length + 1 || !vectors[0]?.length) throw new Error('Embedding response was incomplete');
        const matches = NICHE_TAXONOMY.map((item,index)=>({ ...item, similarity: cosine(vectors[0]!, vectors[index+1]!) }))
          .sort((a,b)=>b.similarity-a.similarity).slice(0,5);
        return {
          method: 'openai_embeddings', provider: 'openai',
          model: process.env.CREATOR_EMBEDDING_MODEL || 'text-embedding-3-small',
          promptVersion: 'creator-niche-taxonomy-v1',
          primary: matches[0] ? { niche: matches[0].niche, subNiche: matches[0].subNiche, similarity: Number(matches[0].similarity.toFixed(4)) } : null,
          adjacent: matches.slice(1).map(item=>({ niche:item.niche, subNiche:item.subNiche, similarity:Number(item.similarity.toFixed(4)) })),
          confidence: (matches[0]?.similarity ?? 0) >= 0.78 ? 'high' : (matches[0]?.similarity ?? 0) >= 0.62 ? 'medium' : 'low',
        };
      } catch {
        // Do not leak provider response details; report the fallback without exposing secrets.
        fallbackReason = 'Semantic embeddings were unavailable; lexical classification was used.';
      }
    }
    const text = new Set(keywords);
    const scored = NICHE_TAXONOMY.map(item=>({ ...item, overlap:item.themes.reduce((sum,theme)=>sum+(text.has(theme)?1:terms(theme).some(t=>text.has(t))?0.5:0),0) }))
      .sort((a,b)=>b.overlap-a.overlap);
    const matches = scored.filter(item => item.overlap > 0).slice(0, 5);
    return {
      method: 'lexical_fallback', provider: null, model: null, promptVersion: 'creator-niche-taxonomy-v1',
      primary: matches[0] ? { niche: matches[0].niche, subNiche: matches[0].subNiche, similarity: null } : null,
      adjacent: matches.slice(1).map(item=>({ niche:item.niche, subNiche:item.subNiche, similarity:null })),
      confidence: matches.length ? 'low' : 'insufficient_data',
      fallbackReason,
    };
  }

  async ideas(userId: string, workspaceId: string, brief: CreatorIdeaBriefDto) {
    await this.assertWorkspace(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'creatorIntelligence');
    await this.billing.assertUsageLimit(userId, workspaceId, 'research.niche_classification');
    const briefText = [brief.idea, brief.interests, brief.skills, brief.intendedAudience, brief.goals,
      ...(brief.preferredFormats ?? []), brief.constraints].filter(Boolean).join(' ');
    const keywords = terms(briefText);
    const classification = await this.classifyBrief(briefText, keywords, brief.useSemanticEmbeddings === true);
    const channel = await this.prisma.youTubeChannel.findFirst({
      where: { workspaceId, credential: { revokedAt: null } }, orderBy: { lastSyncedAt: 'desc' },
      include: { videos: { where: { privacyStatus: { in: ['public', 'unlisted'] } }, orderBy: { publishedAt: 'desc' }, take: 500,
        include: { snapshots: { orderBy: { capturedAt: 'desc' }, take: 1 } } } },
    });

    const evidence = new Map<string, { videos: number; views: number; examples: string[] }>();
    for (const video of channel?.videos ?? []) {
      const titleTerms = terms([video.title, ...video.tags].join(' '));
      for (const term of titleTerms) {
        const item = evidence.get(term) ?? { videos: 0, views: 0, examples: [] };
        item.videos += 1;
        item.views += Number(video.snapshots[0]?.viewCount ?? 0);
        if (item.examples.length < 2) item.examples.push(video.title);
        evidence.set(term, item);
      }
    }

    const ranked = keywords.map(keyword => {
      const match = evidence.get(keyword);
      return { keyword, evidenceVideoCount: match?.videos ?? 0,
        averageViews: match?.videos ? Math.round(match.views / match.videos) : null,
        examples: match?.examples ?? [],
        evidenceStatus: !channel ? 'profile_hypothesis_only' : match ? 'observed_in_connected_channel' : 'no_matching_channel_evidence' };
    }).sort((a, b) => b.evidenceVideoCount - a.evidenceVideoCount || a.keyword.localeCompare(b.keyword));

    const classificationRecord = await this.prisma.creatorResearchRecord.create({
      data: { workspaceId, createdByUserId: userId, researchType: 'NICHE_CLASSIFICATION', query: brief.idea.slice(0, 200),
        result: { classification, sourceVideoPlatformIds: (channel?.videos ?? []).filter(video => terms([video.title, ...video.tags].join(' ')).some(term => keywords.includes(term))).slice(0, 30).map(video => video.platformId),
          taxonomyVersion: 'creator-niche-taxonomy-v1', collectedAt: new Date().toISOString() },
        collectedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 86_400_000) },
    });

    await this.meterDiscovery(workspaceId, classificationRecord.id);

    const marketRecords = await this.prisma.creatorResearchRecord.findMany({
      where: { workspaceId, researchType: { in: ['COMPETITORS', 'MARKET_TRENDS', 'BENCHMARKS'] }, expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' }, take: 30,
      select: { id: true, researchType: true, result: true, collectedAt: true },
    });
    const latestByType = new Map<string, any>();
    for (const record of marketRecords) if (!latestByType.has(record.researchType)) latestByType.set(record.researchType, record);
    const competitorResearch = latestByType.get('COMPETITORS')?.result as { candidates?: any[] } | undefined;
    const trendResearch = latestByType.get('MARKET_TRENDS')?.result as { topics?: any[] } | undefined;
    const benchmarkResearch = latestByType.get('BENCHMARKS')?.result as { channelRows?: any[]; windowDays?: number } | undefined;
    const advancedIntelligence = buildAdvancedCreatorIntelligence({
      briefKeywords: keywords,
      classification,
      competitors: competitorResearch?.candidates ?? [],
      marketTopics: trendResearch?.topics ?? [],
      benchmarks: benchmarkResearch?.channelRows ?? [],
      benchmarkWindowDays: benchmarkResearch?.windowDays ?? null,
    });

    const publicCreators = advancedIntelligence.comparableCreators;
    const nicheHypotheses = ranked.slice(0, 8).map((item, index) => {
      const publicCreatorMatches = publicCreators.filter(creator => creator.matchedTerms.includes(item.keyword));
      const marketTopicMatches = advancedIntelligence.topicSignals.filter(topic => topic.overlapTerms.includes(item.keyword));
      const hasPublicEvidence = publicCreatorMatches.length > 0 || marketTopicMatches.length > 0;
      const rationale = item.evidenceVideoCount
        ? 'This term appears in the connected channel’s indexed video titles or tags; it is a starting point for niche validation.'
        : hasPublicEvidence
          ? 'This creator-brief term overlaps with cached public creator metadata or sampled market-topic activity. It is market context, not proof of audience demand.'
          : !channel
            ? 'This term comes from your creator brief. No matching public sample or connected-channel evidence is available yet.'
            : 'This term comes from your creator brief. No matching evidence was found in the connected channel or current public sample.';
      return {
        label: item.keyword, rank: index + 1, rationale,
        evidence: {
          ...item,
          publicCreatorMatches: publicCreatorMatches.length,
          publicMarketTopicMatches: marketTopicMatches.length,
          publicEvidenceStatus: hasPublicEvidence ? 'public_market_sample'
            : (advancedIntelligence.publicEvidence.hasPublicCompetitorEvidence || advancedIntelligence.publicEvidence.hasMatchingPublicMarketSignals) ? 'no_matching_public_sample' : 'not_researched',
          matchingPublicTopics: marketTopicMatches.slice(0, 3).map(topic => topic.topic),
          matchingPublicCreators: publicCreatorMatches.slice(0, 3).map(creator => ({ channelId: creator.channelId, title: creator.title, relevanceScore: creator.relevanceScore })),
        },
      };
    });
    const creatorStrategy = buildCreatorStrategy({
      niche: classification.primary?.niche ?? null,
      subNiche: classification.primary?.subNiche ?? null,
      intendedAudience: brief.intendedAudience ?? null,
      goals: brief.goals ?? null,
      preferredFormats: brief.preferredFormats ?? [],
      hasConnectedChannel: Boolean(channel),
      indexedVideos: channel?.videos.length ?? 0,
      publicMarketEvidenceAvailable: advancedIntelligence.publicEvidence.hasPublicCompetitorEvidence || advancedIntelligence.publicEvidence.hasMatchingPublicMarketSignals,
      pillars: ranked.slice(0, 5).map(item => {
        const hasPublicEvidence = publicCreators.some(creator => creator.matchedTerms.includes(item.keyword))
          || advancedIntelligence.topicSignals.some(topic => topic.overlapTerms.includes(item.keyword));
        return {
          label: item.keyword,
          evidenceVideoCount: item.evidenceVideoCount,
          evidenceStatus: item.evidenceStatus === 'observed_in_connected_channel'
            ? item.evidenceStatus
            : hasPublicEvidence ? 'public_market_sample' : item.evidenceStatus,
        };
      }),
    });

    const contentPlan = buildActionableContentPlan(creatorStrategy);

    return {
      brief: { idea: brief.idea, intendedAudience: brief.intendedAudience ?? null,
        goals: brief.goals ?? null, preferredFormats: brief.preferredFormats ?? [] },
      nicheHypotheses,
      semanticClassification: classification,
      classificationResearchId: classificationRecord.id,
      creatorStrategy,
      contentPlan,
      advancedIntelligence,
      suggestedContentPillars: ranked.slice(0, 5).map(item => ({
        pillar: item.keyword,
        starterIdea: `A practical beginner-friendly guide to ${item.keyword}`,
        evidenceStatus: item.evidenceStatus,
      })),
      researchCoverage: {
        connectedChannelAvailable: Boolean(channel),
        indexedVideos: channel?.videos.length ?? 0,
        method: classification.method,
        semanticClassificationAvailable: classification.method === 'openai_embeddings',
        externalCompetitorCoverage: advancedIntelligence.publicEvidence.hasPublicCompetitorEvidence,
        publicCompetitorCandidates: advancedIntelligence.publicEvidence.publicChannelCandidates,
        comparableCreatorsWithTopicOverlap: advancedIntelligence.publicEvidence.comparableCreatorsWithTopicOverlap,
        matchingPublicMarketTopics: advancedIntelligence.publicEvidence.matchingMarketTopicSignals,
      },
      limitations: [
        'Niche matches are hypotheses; validate them with audience research and observed channel performance.',
        classification.method === 'lexical_fallback' ? 'Semantic embeddings were unavailable; results use an explicitly labeled lexical fallback.' : 'Semantic matches use text embeddings against a versioned curated niche taxonomy; they are not proof of market demand.',
        'Public competitor candidates and sampled topic activity are bounded market context, not verified direct competitors, search volume, audience demand, or a growth forecast.',
        'A lack of matching videos does not prove that a niche is underserved.',
      ],
    };
  }
  async publicOpportunities(userId: string, workspaceId: string, query = '') {
    await this.assertWorkspace(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'creatorIntelligence');

    // This explorer deliberately uses only fresh workspace-cached public research.
    // It never connects a channel, calls YouTube, or creates a usage-metered research job.
    const records = await this.prisma.creatorResearchRecord.findMany({
      where: {
        workspaceId,
        researchType: { in: ['COMPETITORS', 'MARKET_TRENDS'] },
        expiresAt: { gt: new Date() },
      },
      orderBy: { collectedAt: 'desc' },
      take: 20,
      select: { id: true, researchType: true, result: true, collectedAt: true, expiresAt: true },
    });
    const latestByType = new Map<string, typeof records[number]>();
    for (const record of records) {
      if (!latestByType.has(record.researchType)) latestByType.set(record.researchType, record);
    }
    const competitorRecord = latestByType.get('COMPETITORS');
    const trendRecord = latestByType.get('MARKET_TRENDS');
    const competitorPayload = competitorRecord?.result as { candidates?: Array<{ channelId: string; title: string; description?: string; customUrl?: string | null; thumbnailUrl?: string | null }> } | undefined;
    const trendPayload = trendRecord?.result as {
      cacheVersion?: number;
      topics?: Array<{ topic: string; currentVideoCount?: number; currentChannelCount?: number; previousVideoCount?: number; publishingChange?: number | null; status?: string; exampleTitles?: string[] }>;
      topVideos?: Array<{ videoId: string; channelId: string; channelTitle: string; title: string; views: number; viewsPerDayProxy: number; engagementRate: number | null; durationSeconds: number | null; thumbnailUrl?: string | null }>;
      sampledVideoCount?: number; cohortSize?: number; coverage?: string; windowDays?: number;
    } | undefined;
    const candidates = competitorPayload?.candidates ?? [];
    const topics = trendPayload?.cacheVersion === 4 && Array.isArray(trendPayload.topics) ? trendPayload.topics : [];
    const publicVideos = trendPayload?.cacheVersion === 4 && Array.isArray(trendPayload.topVideos) ? trendPayload.topVideos : [];
    const cleanQuery = query.trim().slice(0, 120).toLowerCase();
    const matches = (value: string, topic: string) => {
      const normalized = value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      return normalized.includes(topic.toLowerCase());
    };
    const filteredTopics = topics.filter(item => {
      if (!item.topic) return false;
      return !cleanQuery || matches(item.topic, cleanQuery) || matches(cleanQuery, item.topic);
    });
    const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
    const opportunities = filteredTopics.map(item => {
      const topic = item.topic;
      const relatedVideos = publicVideos.filter(video => matches(video.title, topic)).slice(0, 5);
      const relatedCreators = candidates.filter(candidate => matches(candidate.title, topic) || matches(candidate.description ?? '', topic))
        .slice(0, 5).map(candidate => ({
          channelId: candidate.channelId, title: candidate.title,
          customUrl: candidate.customUrl ?? null, thumbnailUrl: candidate.thumbnailUrl ?? null,
        }));
      const videoCount = item.currentVideoCount ?? relatedVideos.length;
      const channelCount = item.currentChannelCount ?? new Set(relatedVideos.map(video => video.channelId)).size;
      const change = typeof item.publishingChange === 'number' ? item.publishingChange : null;
      const components = {
        recentPublishing: videoCount > 0 ? Number(clamp(videoCount * 3, 30).toFixed(1)) : null,
        creatorSpread: channelCount > 0 ? Number(clamp(channelCount * 5, 20).toFixed(1)) : null,
        publishingChange: change === null ? null : Number(clamp(Math.max(0, change) * 15, 25).toFixed(1)),
        publicExamples: relatedVideos.length > 0 ? Number(clamp(relatedVideos.length * 3, 15).toFixed(1)) : null,
        competitorContext: candidates.length > 0 ? Number(clamp(relatedCreators.length * 2 + 5, 10).toFixed(1)) : null,
      };
      const available = Object.values(components).filter((value): value is number => value !== null);
      const score = Number(available.reduce((sum, value) => sum + value, 0).toFixed(1));
      const maximum = (components.recentPublishing === null ? 0 : 30) +
        (components.creatorSpread === null ? 0 : 20) +
        (components.publishingChange === null ? 0 : 25) +
        (components.publicExamples === null ? 0 : 15) +
        (components.competitorContext === null ? 0 : 10);
      return {
        topic, researchPriority: score, evidenceCoveragePercent: maximum,
        marketActivity: { recentVideos: videoCount, distinctChannels: channelCount,
          previousVideos: item.previousVideoCount ?? null, publishingChange: change, status: item.status ?? 'observed' },
        competitionContext: { sampledCreators: relatedCreators.length, sampledMarketChannels: channelCount,
          interpretation: channelCount >= 4 ? 'multiple_creators_observed' : channelCount > 0 ? 'limited_public_sample' : 'not_observed_in_sample' },
        publicCreators: relatedCreators,
        publicVideoExamples: relatedVideos.map(video => ({
          videoId: video.videoId, title: video.title, channelTitle: video.channelTitle,
          views: video.views, viewsPerDayProxy: video.viewsPerDayProxy,
          engagementRate: video.engagementRate, durationSeconds: video.durationSeconds,
          thumbnailUrl: video.thumbnailUrl ?? null,
        })),
        exampleTitles: item.exampleTitles ?? [],
        scoreComponents: components,
        explanation: 'This topic has observable publishing activity in the cached public YouTube sample. Research priority reflects available evidence coverage, not predicted demand or growth.',
      };
    }).sort((a, b) => b.researchPriority - a.researchPriority || b.evidenceCoveragePercent - a.evidenceCoveragePercent).slice(0, 30);

    const hasResearch = Boolean(competitorRecord || trendRecord);
    return {
      status: opportunities.length ? 'AVAILABLE' : hasResearch ? 'NO_MATCHING_PUBLIC_TOPICS' : 'NO_CACHED_PUBLIC_RESEARCH',
      query: query.trim().slice(0, 120),
      connectedChannelRequired: false,
      cacheOnly: true,
      researchCoverage: {
        competitorResearchAvailable: Boolean(competitorRecord),
        competitorCandidates: candidates.length,
        marketTrendResearchAvailable: topics.length > 0,
        sampledPublicVideos: publicVideos.length,
        marketTrendChannels: trendPayload?.cohortSize ?? 0,
        marketTrendCoverage: trendPayload?.coverage ?? 'not_available',
        competitorCollectedAt: competitorRecord?.collectedAt.toISOString() ?? null,
        marketTrendsCollectedAt: trendRecord?.collectedAt.toISOString() ?? null,
      },
      count: opportunities.length,
      opportunities,
      scoring: {
        maximum: 100,
        meaning: 'Research-priority heuristic based on recent public publishing activity, creator spread, observed publishing change, matching examples and available competitor context. Missing components are excluded.',
      },
      nextStep: hasResearch
        ? 'Review the public examples and refine your creator brief. Validate audience needs independently before committing to a niche.'
        : 'Run public competitor research first, then collect market trends. This explorer will reuse those cached results without another YouTube request.',
      limitations: [
        'The sample is bounded, relevance-ranked public YouTube research and is not a complete market inventory.',
        'Publishing activity is not search volume, audience demand, intent, or proof of an underserved niche.',
        'A low creator count can mean the sample missed relevant channels; it is not proof of low competition.',
        'Views/day is an age-adjusted lifetime proxy, not live momentum or a forecast.',
        'No private impressions, click-through rate, retention, audience demographics, or revenue are inferred.',
        'This endpoint only reads existing cached research and makes no YouTube API requests.',
      ],
    };
  }


  async contentGaps(userId: string, workspaceId: string, query = '') {
    await this.assertWorkspace(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'creatorIntelligence');

    // Phase 32 is intentionally cache-only: reuse the existing public competitor
    // and market-trend snapshots. Never start research or consume YouTube quota here.
    const records = await this.prisma.creatorResearchRecord.findMany({
      where: {
        workspaceId,
        researchType: { in: ['COMPETITORS', 'MARKET_TRENDS'] },
        expiresAt: { gt: new Date() },
      },
      orderBy: { collectedAt: 'desc' },
      take: 20,
      select: { id: true, researchType: true, result: true, collectedAt: true, expiresAt: true },
    });
    const latestByType = new Map<string, typeof records[number]>();
    for (const record of records) if (!latestByType.has(record.researchType)) latestByType.set(record.researchType, record);
    const competitorRecord = latestByType.get('COMPETITORS');
    const trendRecord = latestByType.get('MARKET_TRENDS');
    const competitorPayload = competitorRecord?.result as {
      candidates?: Array<{ channelId: string; title: string; description?: string; customUrl?: string | null }>;
    } | undefined;
    const trendPayload = trendRecord?.result as {
      cacheVersion?: number;
      topics?: Array<{ topic: string; currentVideoCount?: number; currentChannelCount?: number; previousVideoCount?: number; publishingChange?: number | null; status?: string; exampleTitles?: string[] }>;
      topVideos?: Array<{ videoId: string; channelId: string; channelTitle: string; title: string; views: number; viewsPerDayProxy: number; engagementRate: number | null; durationSeconds: number | null; thumbnailUrl?: string | null }>;
      sampledVideoCount?: number; cohortSize?: number; coverage?: string; windowDays?: number;
    } | undefined;
    const candidates = competitorPayload?.candidates ?? [];
    const topics = trendPayload?.cacheVersion === 4 && Array.isArray(trendPayload.topics) ? trendPayload.topics : [];
    const videos = trendPayload?.cacheVersion === 4 && Array.isArray(trendPayload.topVideos) ? trendPayload.topVideos : [];
    const cleanQuery = query.trim().slice(0, 120).toLowerCase();
    const normalize = (value: string) => value.toLowerCase().normalize('NFKD')
      .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const includes = (value: string, topic: string) => normalize(value).includes(normalize(topic));
    const filtered = topics.filter(item => item.topic && (!cleanQuery || includes(item.topic, cleanQuery) || includes(cleanQuery, item.topic)));
    const gaps = filtered.map(item => {
      const topic = item.topic;
      const matchingVideos = videos.filter(video => includes(video.title, topic));
      const sampledChannelIds = [...new Set(matchingVideos.map(video => video.channelId).filter(Boolean))];
      const sampledChannels = item.currentChannelCount ?? sampledChannelIds.length;
      const recentVideos = item.currentVideoCount ?? matchingVideos.length;
      const publishingChange = typeof item.publishingChange === 'number' ? item.publishingChange : null;
      const matchingCreators = candidates.filter(candidate => sampledChannelIds.includes(candidate.channelId) ||
        includes(candidate.title, topic) || includes(candidate.description ?? '', topic)).slice(0, 8)
        .map(candidate => ({ channelId: candidate.channelId, title: candidate.title, customUrl: candidate.customUrl ?? null }));
      const coverage = sampledChannels <= 1 ? 'VERY_LIMITED_SAMPLE'
        : sampledChannels <= 2 ? 'LIMITED_SAMPLE' : sampledChannels >= 5 ? 'BROAD_SAMPLE' : 'MODERATE_SAMPLE';
      const activityScore = Math.min(40, recentVideos * 4);
      const changeScore = publishingChange === null ? null : Math.min(30, Math.max(0, publishingChange) * 30);
      const coverageScore = sampledChannels <= 1 ? 30 : sampledChannels <= 2 ? 24 : sampledChannels <= 4 ? 12 : 0;
      const available = [activityScore, coverageScore, ...(changeScore === null ? [] : [changeScore])];
      const score = Math.round(available.reduce((sum, value) => sum + value, 0) / available.length);
      const signal = recentVideos > 0 && sampledChannels <= 2
        ? 'LIMITED_COMPETITOR_COVERAGE_IN_SAMPLE'
        : sampledChannels >= 5 ? 'WIDELY_COVERED_IN_SAMPLE' : 'INSUFFICIENT_COVERAGE_EVIDENCE';
      return {
        topic, researchPriority: score, signal, coverage,
        marketEvidence: { recentVideos, sampledChannels, previousVideos: item.previousVideoCount ?? null,
          publishingChange, trendStatus: item.status ?? 'observed' },
        matchingCreators,
        publicVideoExamples: matchingVideos.slice(0, 6).map(video => ({
          videoId: video.videoId, title: video.title, channelId: video.channelId, channelTitle: video.channelTitle,
          views: video.views, viewsPerDayProxy: video.viewsPerDayProxy,
          engagementRate: video.engagementRate, thumbnailUrl: video.thumbnailUrl ?? null,
        })),
        exampleTitles: item.exampleTitles ?? [],
        explanation: sampledChannels <= 2
          ? 'This topic appears in the cached public sample but is represented by few sampled channels. It is a research lead to investigate, not proof of an underserved market or audience demand.'
          : 'This topic has broader representation in the cached public sample. Compare the examples and formats before deciding whether to pursue it.',
      };
    }).sort((a, b) => b.researchPriority - a.researchPriority || a.topic.localeCompare(b.topic)).slice(0, 30);
    const hasResearch = Boolean(competitorRecord || trendRecord);
    return {
      status: gaps.length ? 'AVAILABLE' : hasResearch ? 'NO_MATCHING_PUBLIC_TOPICS' : 'NO_CACHED_PUBLIC_RESEARCH',
      query: query.trim().slice(0, 120), connectedChannelRequired: false, cacheOnly: true,
      researchCoverage: {
        competitorResearchAvailable: Boolean(competitorRecord), competitorCandidates: candidates.length,
        marketTrendResearchAvailable: topics.length > 0, sampledPublicVideos: videos.length,
        marketTrendChannels: trendPayload?.cohortSize ?? 0, marketTrendCoverage: trendPayload?.coverage ?? 'not_available',
        competitorCollectedAt: competitorRecord?.collectedAt.toISOString() ?? null,
        marketTrendsCollectedAt: trendRecord?.collectedAt.toISOString() ?? null,
      },
      count: gaps.length, gaps,
      scoring: { meaning: 'Research-priority heuristic from cached publishing activity, sampled competitor coverage and available publishing-change evidence. It is not a demand score, probability or forecast.' },
      nextStep: hasResearch
        ? 'Review the sampled videos and creators, then validate the topic with audience conversations and your own content experiments.'
        : 'Collect public competitor research and market trends first. This analysis will reuse those cached records without another YouTube request.',
      limitations: [
        'This analysis reads only the latest unexpired cached public competitor and market-trend records.',
        'The public sample is bounded and relevance-ranked, not a complete inventory of YouTube creators or videos.',
        'Limited sampled coverage is not proof of low competition, an underserved niche, search demand or audience intent.',
        'Views/day is an age-adjusted lifetime proxy, not live momentum. Private impressions, click-through rate, retention and revenue are not inferred.',
        'No YouTube API requests, quota units, paid providers, or new usage-metered research jobs are used by this endpoint.',
      ],
    };
  }

  async competitorPublishingStrategy(userId: string, workspaceId: string, query = '') {
    await this.assertWorkspace(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'creatorIntelligence');

    // Phase 33 reads the same bounded, unexpired public research cache as Phases 31–32.
    // The cache retains only the top 30 videos ranked by views/day proxy, so cadence
    // and market-wide prevalence are deliberately not inferred from this sample.
    const records = await this.prisma.creatorResearchRecord.findMany({
      where: { workspaceId, researchType: 'MARKET_TRENDS', expiresAt: { gt: new Date() } },
      orderBy: { collectedAt: 'desc' }, take: 10,
      select: { id: true, result: true, collectedAt: true, expiresAt: true },
    });
    const record = records.find(item => {
      const payload = item.result as { cacheVersion?: number; topVideos?: unknown[] } | undefined;
      return payload?.cacheVersion === 4 && Array.isArray(payload.topVideos);
    });
    const payload = record?.result as {
      cacheVersion?: number; windowDays?: number; cohortSize?: number; sampledVideoCount?: number;
      coverage?: string; collectedAt?: string;
      topics?: Array<{ topic: string; currentVideoCount?: number; currentChannelCount?: number; publishingChange?: number | null; status?: string }>;
      topVideos?: Array<{ videoId: string; channelId: string; channelTitle: string; title: string; publishedAt?: string; views: number; viewsPerDayProxy: number; engagementRate: number | null; durationSeconds: number | null }>;
    } | undefined;
    const normalize = (value: string) => value.toLowerCase().normalize('NFKD')
      .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const cleanQuery = query.trim().slice(0, 120);
    const queryText = normalize(cleanQuery);
    const topics = (payload?.topics ?? []).filter(item => item.topic &&
      (!queryText || normalize(item.topic).includes(queryText) || queryText.includes(normalize(item.topic))));
    const videos = (payload?.topVideos ?? []).filter(video => video.videoId && video.channelId &&
      (!queryText || normalize(video.title).includes(queryText)));
    const groups = new Map<string, typeof videos>();
    for (const video of videos) {
      const format = typeof video.durationSeconds !== 'number' ? 'UNKNOWN_DURATION'
        : video.durationSeconds <= 60 ? 'SHORT_FORM_60_SECONDS_OR_LESS' : 'STANDARD_VIDEO_OVER_60_SECONDS';
      const rows = groups.get(format) ?? [];
      rows.push(video);
      groups.set(format, rows);
    }
    const median = (values: number[]) => {
      const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
      if (!sorted.length) return null;
      const middle = Math.floor(sorted.length / 2);
      const middleValue = sorted[middle];
      if (middleValue === undefined) return null;
      if (sorted.length % 2 === 1) return Number(middleValue.toFixed(2));
      const lowerValue = sorted[middle - 1];
      if (lowerValue === undefined) return null;
      return Number(((lowerValue + middleValue) / 2).toFixed(2));
    };
    const formats = [...groups.entries()].map(([format, rows]) => {
      const velocity = rows.map(row => row.viewsPerDayProxy).filter(value => typeof value === 'number' && Number.isFinite(value));
      const engagement = rows.map(row => row.engagementRate).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
      const channels = [...new Set(rows.map(row => row.channelId))];
      return {
        format, sampledVideos: rows.length, sampledChannels: channels.length,
        medianViewsPerDayProxy: rows.length >= 3 ? median(velocity) : null,
        medianPublicEngagementRate: engagement.length >= 3 ? median(engagement) : null,
        exampleVideos: rows.slice(0, 5).map(row => ({
          videoId: row.videoId, title: row.title, channelId: row.channelId,
          channelTitle: row.channelTitle, publishedAt: row.publishedAt ?? null,
          views: row.views, viewsPerDayProxy: row.viewsPerDayProxy,
          engagementRate: row.engagementRate,
        })),
        comparisonStatus: rows.length >= 3 ? 'MINIMUM_SAMPLE_MET' : 'INSUFFICIENT_SAMPLE',
      };
    }).sort((a,b) => b.sampledVideos - a.sampledVideos);
    const topicPatterns = topics.slice(0, 20).map(item => ({
      topic: item.topic, sampledVideosInWindow: item.currentVideoCount ?? 0,
      sampledChannels: item.currentChannelCount ?? 0,
      publishingChange: item.publishingChange ?? null, trendStatus: item.status ?? 'observed',
      interpretation: 'Observed topic frequency in the bounded public research sample; not a measure of audience demand.',
    }));
    const recommendations = formats.filter(item => item.sampledVideos >= 3).slice(0, 3).map(item => {
      const formatLabel = item.format === 'SHORT_FORM_60_SECONDS_OR_LESS'
        ? 'Short-form video (60 seconds or less)'
        : item.format === 'STANDARD_VIDEO_OVER_60_SECONDS'
          ? 'Standard video (over 60 seconds)' : 'Video with unknown duration';
      const topic = topicPatterns[0]?.topic ?? null;
      const experiment = item.format === 'SHORT_FORM_60_SECONDS_OR_LESS'
        ? 'Test a concise version of one proven topic, then compare its results with your own channel baseline.'
        : 'Test a deeper, structured treatment of one proven topic and compare it with your own channel baseline.';
      const evidence = item.sampledVideos + ' sampled videos across ' + item.sampledChannels + ' sampled channels.'
        + (topic ? ' Related observed topic: ' + topic + '.' : '');
      return {
        experiment,
        workingTitle: topic ? 'Test ' + formatLabel.toLowerCase() + ' for ' + topic : 'Test ' + formatLabel.toLowerCase() + ' with a proven topic',
        pillar: topic ?? 'Competitor publishing strategy',
        format: formatLabel,
        rationale: experiment + ' Evidence: ' + evidence + ' Compare the published result with your own channel baseline; this public sample does not establish causality.',
        evidenceStatus: 'PUBLIC_CACHE_HYPOTHESIS',
        experimentPriority: 50,
        evidence,
        guardrail: 'This is a test hypothesis from public examples, not evidence that the format causes growth. The 50/100 tracker priority is a neutral starting value, not a predicted performance score.',
      };
    });
    return {
      status: record ? (videos.length || topicPatterns.length ? 'AVAILABLE' : 'NO_MATCHING_PUBLIC_EXAMPLES') : 'NO_COMPATIBLE_CACHED_RESEARCH',
      query: cleanQuery, cacheOnly: true, connectedChannelRequired: false,
      researchCoverage: {
        collectedAt: record?.collectedAt.toISOString() ?? null,
        windowDays: payload?.windowDays ?? null, cohortSize: payload?.cohortSize ?? 0,
        sampledVideoCount: payload?.sampledVideoCount ?? 0,
        returnedTopVideoSample: payload?.topVideos?.length ?? 0,
        coverage: payload?.coverage ?? 'not_available',
      },
      formatPatterns: formats, topicPatterns, suggestedExperiments: recommendations,
      methodology: 'Groups cached public video examples by duration and compares median age-adjusted lifetime views/day and public engagement only when at least three sampled videos are present in a group.',
      limitations: [
        'The cached video list contains at most 30 examples ranked by views/day proxy, not a random or complete upload sample.',
        'Publishing cadence, upload consistency, market share and channel growth rates cannot be inferred from this performance-ranked sample.',
        'Duration is used only as a transparent format proxy: 60 seconds or less versus longer videos. It does not identify every YouTube format.',
        'Views/day is lifetime views divided by video age, not live velocity. Public engagement is likes plus comments divided by views when available.',
        'Format and topic comparisons are descriptive and may be affected by channel size, age, promotion, audience and topic differences.',
        'No audience demand, private impressions, click-through rate, retention, revenue, causality or growth forecast is inferred.',
        'This endpoint reads only unexpired cached market research and makes no YouTube API requests or quota-consuming research jobs.',
      ],
      nextStep: recommendations.length
        ? 'Choose one evidence-backed format/topic combination, record it as a content experiment, and compare the result against your own channel baseline.'
        : 'Collect or refresh public competitor and market-trend research, then revisit this report. No channel connection is required.',
    };
  }

}
