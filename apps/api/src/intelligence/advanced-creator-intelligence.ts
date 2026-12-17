type Candidate = { channelId?: string; title?: string; description?: string; subscriberCount?: number | null; candidateScore?: number; videoCount?: number; viewCount?: number; hiddenSubscriberCount?: boolean };
type TopicSignal = { topic: string; status?: string; currentVideoCount?: number; previousVideoCount?: number; currentChannelCount?: number; publishingChange?: number | null; exampleTitles?: string[] };
type Benchmark = { channelId?: string; title?: string; role?: string; subscribers?: number | null; sampleSize?: number; medianViewsPerDay?: number; medianEngagementRate?: number | null; freshness?: string | null };

const STOP = new Set(['the','and','for','with','that','this','from','your','you','are','how','what','why','when','into','about','can','will','make','using','use','its','their','they','them','our','out','all','new','best','top','content','creator','channel','video','videos','people','help']);
const words = (value: string) => [...new Set(value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\\s]/g, ' ').split(/\\s+/).filter(word => word.length > 2 && !STOP.has(word) && !/^\\d+$/.test(word)))];

export function buildAdvancedCreatorIntelligence(input: {
  briefKeywords: string[];
  classification: { primary?: { niche?: string; subNiche?: string } | null; adjacent?: Array<{ niche?: string; subNiche?: string }> };
  competitors: Candidate[];
  marketTopics: TopicSignal[];
  benchmarks: Benchmark[];
  benchmarkWindowDays: number | null;
}) {
  const briefTerms = new Set(input.briefKeywords.flatMap(words));
  const nicheTerms = words([input.classification.primary?.niche, input.classification.primary?.subNiche,
    ...(input.classification.adjacent ?? []).flatMap(item => [item.niche, item.subNiche])].filter(Boolean).join(' '));
  const focusTerms = new Set([...briefTerms, ...nicheTerms]);

  const comparableCreators = input.competitors.map(candidate => {
    const candidateTerms = words(`${candidate.title ?? ''} ${candidate.description ?? ''}`);
    const matchedTerms = candidateTerms.filter(term => focusTerms.has(term));
    const relevance = Math.min(100, Math.round((matchedTerms.length / Math.max(1, Math.min(8, focusTerms.size))) * 70
      + Math.min(30, Math.max(0, candidate.candidateScore ?? 0) * 0.3)));
    return { channelId: candidate.channelId ?? null, title: candidate.title ?? 'Public creator',
      subscriberCount: candidate.hiddenSubscriberCount ? null : candidate.subscriberCount ?? null,
      matchedTerms: matchedTerms.slice(0, 8), relevanceScore: relevance,
      evidence: 'PUBLIC_CHANNEL_METADATA_CANDIDATE',
      reason: matchedTerms.length ? 'Public channel metadata overlaps with the creator brief or selected niche.' : 'Returned by public YouTube search; topical overlap is weak or unavailable.' };
  }).filter(candidate => candidate.channelId).sort((a,b) => b.relevanceScore - a.relevanceScore).slice(0, 8);

  const topicSignals = input.marketTopics.map(topic => {
    const overlap = words(topic.topic).filter(term => focusTerms.has(term));
    return { topic: topic.topic, overlapTerms: overlap,
      signal: topic.status === 'accelerating' ? 'PUBLISHING_ACTIVITY_INCREASE' : topic.status === 'new_or_insufficient_baseline' ? 'NEW_OR_INSUFFICIENT_BASELINE' : 'OBSERVED',
      currentVideoCount: topic.currentVideoCount ?? 0, previousVideoCount: topic.previousVideoCount ?? 0,
      currentChannelCount: topic.currentChannelCount ?? 0, publishingChange: topic.publishingChange ?? null,
      exampleTitles: (topic.exampleTitles ?? []).slice(0, 3),
      interpretation: topic.status === 'accelerating'
        ? 'Public publishing activity increased in this sampled cohort; this is not proof of audience demand.'
        : 'A topic signal is available, but the sample does not establish market demand.' };
  }).filter(topic => topic.overlapTerms.length > 0)
    .sort((a,b) => (b.publishingChange ?? -1) - (a.publishingChange ?? -1)).slice(0, 8);

  const publicEvidence = {
    source: 'WORKSPACE_CACHED_PUBLIC_YOUTUBE_RESEARCH',
    publicChannelCandidates: input.competitors.length,
    comparableCreatorsWithTopicOverlap: comparableCreators.filter(creator => creator.matchedTerms.length > 0).length,
    matchingMarketTopicSignals: topicSignals.length,
    hasPublicCompetitorEvidence: input.competitors.length > 0,
    hasMatchingPublicMarketSignals: topicSignals.length > 0,
    interpretation: 'Public search candidates and sampled publishing activity provide market context, not verified direct competition, audience demand, or a forecast.',
  };

  const own = input.benchmarks.find(row => row.role === 'workspace_channel');
  const peers = input.benchmarks.filter(row => row.role !== 'workspace_channel' && Number.isFinite(row.medianViewsPerDay));
  const peerValues = peers.map(row => row.medianViewsPerDay ?? 0).filter(value => value > 0).sort((a,b)=>a-b);
  const middle = Math.floor(peerValues.length / 2);
  const peerMedian = peerValues.length ? peerValues.length % 2 ? peerValues[middle]! : ((peerValues[middle - 1] ?? 0) + (peerValues[middle] ?? 0)) / 2 : null;
  const benchmarkSummary = {
    status: own && peers.length >= 3 ? 'COMPARATIVE_SAMPLE' : input.benchmarks.length ? 'LIMITED_SAMPLE' : 'NOT_AVAILABLE',
    windowDays: input.benchmarkWindowDays,
    ownChannel: own ? { sampleSize: own.sampleSize ?? 0, medianPublicViewsPerDay: own.medianViewsPerDay ?? null, freshness: own.freshness ?? null } : null,
    comparableCohort: { channelCount: peers.length, medianPublicViewsPerDay: peerMedian },
    relativeIndex: own && peerMedian && peerMedian > 0 && peers.length >= 3
      ? Number(((own.medianViewsPerDay ?? 0) / peerMedian).toFixed(2)) : null,
    limitation: 'Public lifetime views divided by video age are a rough proxy, not historical view snapshots or private analytics.',
  };

  const evidenceGaps: string[] = [];
  if (!input.competitors.length) evidenceGaps.push('Run public creator discovery to identify a relevant comparison cohort.');
  else if (!publicEvidence.comparableCreatorsWithTopicOverlap) evidenceGaps.push('Public creators were found, but their sampled metadata has no clear overlap with this brief.');
  if (!input.marketTopics.length) evidenceGaps.push('Run market-trend research to compare equal-length public publishing windows.');
  if (!input.benchmarks.length) evidenceGaps.push('Run benchmarking to compare public recent-video samples; benchmarking remains unavailable until a channel or suitable public cohort is available.');
  if (!own) evidenceGaps.push('No connected-channel benchmark is available; personal channel performance remains unknown.');
  if (!topicSignals.length && input.marketTopics.length) evidenceGaps.push('The sampled market topics do not yet overlap clearly with this creator brief.');

  const recommendedExperiments = topicSignals.slice(0, 3).map(topic => ({
    topic: topic.topic, experiment: `Test one focused ${topic.topic} video for the intended audience, then compare first-party response after a consistent observation period.`,
    evidence: topic.signal, sampleSize: topic.currentVideoCount,
    guardrail: 'A small public publishing signal is a reason to test, not a growth or demand forecast.',
  }));
  if (!recommendedExperiments.length && focusTerms.size) recommendedExperiments.push({
    topic: [...focusTerms].slice(0, 3).join(', '),
    experiment: 'Publish two distinct angles for the same audience problem and compare first-party response after a consistent observation period.',
    evidence: 'CREATOR_BRIEF_HYPOTHESIS', sampleSize: 0,
    guardrail: 'This is a validation experiment; no market demand or performance is assumed.',
  });

  return {
    status: input.competitors.length || input.marketTopics.length || input.benchmarks.length ? 'PARTIAL_MARKET_EVIDENCE' : 'CREATOR_BRIEF_ONLY',
    nicheFocus: { primary: input.classification.primary ?? null, focusTerms: [...focusTerms].slice(0, 12) },
    publicEvidence,
    comparableCreators,
    topicSignals,
    benchmarkSummary,
    recommendedExperiments,
    evidenceGaps,
    methodology: 'This report cross-references previously collected workspace research with the current creator brief. It does not trigger new provider calls, infer private metrics, or treat public search candidates as verified competitors.',
  };
}
