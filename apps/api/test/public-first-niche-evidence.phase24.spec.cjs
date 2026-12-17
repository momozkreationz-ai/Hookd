const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAdvancedCreatorIntelligence } = require('../dist/intelligence/advanced-creator-intelligence');
const { buildCreatorStrategy } = require('../dist/intelligence/creator-strategy');

const base = {
  briefKeywords: ['photography', 'tutorials', 'beginner'],
  classification: { primary: { niche: 'Creative arts', subNiche: 'Photography and filmmaking' }, adjacent: [] },
  competitors: [],
  marketTopics: [],
  benchmarks: [],
  benchmarkWindowDays: null,
};

test('public creator and market evidence is joined to matching creator brief terms', () => {
  const result = buildAdvancedCreatorIntelligence({
    ...base,
    competitors: [
      { channelId: 'UCphoto123456789', title: 'Photography Tutorials', description: 'Beginner camera lessons', candidateScore: 80, subscriberCount: 12000 },
      { channelId: 'UCother123456789', title: 'Daily Gardening', description: 'Plants and garden care', candidateScore: 60 },
    ],
    marketTopics: [
      { topic: 'photography tutorials', status: 'accelerating', currentVideoCount: 12, previousVideoCount: 7, currentChannelCount: 4, publishingChange: 0.71, exampleTitles: ['Beginner camera settings'] },
      { topic: 'gardening', status: 'observed', currentVideoCount: 9, currentChannelCount: 3 },
    ],
  });

  assert.equal(result.publicEvidence.publicChannelCandidates, 2);
  assert.equal(result.publicEvidence.comparableCreatorsWithTopicOverlap, 1);
  assert.equal(result.publicEvidence.matchingMarketTopicSignals, 1);
  assert.equal(result.comparableCreators[0].title, 'Photography Tutorials');
  assert.ok(result.topicSignals[0].overlapTerms.includes('photography'));
  assert.ok(!JSON.stringify(result).toLowerCase().includes('ctr'));
  assert.ok(!JSON.stringify(result).toLowerCase().includes('impressions'));
});

test('empty public research is reported as missing rather than low competition', () => {
  const result = buildAdvancedCreatorIntelligence(base);
  assert.equal(result.status, 'CREATOR_BRIEF_ONLY');
  assert.equal(result.publicEvidence.hasPublicCompetitorEvidence, false);
  assert.equal(result.publicEvidence.hasMatchingPublicMarketSignals, false);
  assert.ok(result.evidenceGaps.some(item => item.includes('public creator discovery')));
  assert.equal(result.topicSignals.length, 0);
});

test('creator strategy distinguishes public market context from connected-channel evidence', () => {
  const result = buildCreatorStrategy({
    niche: 'Creative arts',
    subNiche: 'Photography',
    intendedAudience: 'beginner photographers',
    goals: 'teach practical skills',
    preferredFormats: [],
    hasConnectedChannel: false,
    indexedVideos: 0,
    publicMarketEvidenceAvailable: true,
    pillars: [{ label: 'photography', evidenceVideoCount: 0, evidenceStatus: 'public_market_sample' }],
  });
  assert.equal(result.stage, 'STARTING_CREATOR');
  assert.equal(result.contentPillars[0].evidence.source, 'cached_public_competitor_and_market_research');
  assert.equal(result.evidenceCoverage.publicMarketContextAvailable, true);
  assert.equal(result.evidenceCoverage.externalMarketDemandMeasured, false);
  assert.equal(result.evidenceCoverage.confidence, 'PROFILE_HYPOTHESIS_WITH_PUBLIC_CONTEXT');
});
