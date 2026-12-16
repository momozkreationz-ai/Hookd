const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAdvancedCreatorIntelligence } = require('../dist/intelligence/advanced-creator-intelligence');

test('advanced intelligence matches comparable creators and topic signals to a niche brief', () => {
  const result = buildAdvancedCreatorIntelligence({
    briefKeywords: ['photography', 'small business', 'lighting'],
    classification: { primary: { niche: 'Creative arts', subNiche: 'Photography tutorials' }, adjacent: [] },
    competitors: [
      { channelId: 'UC1234567890', title: 'Small Business Photography', description: 'Lighting tutorials for product photography', subscriberCount: 12000, candidateScore: 80 },
      { channelId: 'UC0987654321', title: 'Gaming highlights', description: 'Competitive gameplay', candidateScore: 20 },
    ],
    marketTopics: [
      { topic: 'photography lighting', status: 'accelerating', currentVideoCount: 5, previousVideoCount: 2, currentChannelCount: 3, publishingChange: 1.5, exampleTitles: ['Simple product lighting'] },
      { topic: 'gaming clips', status: 'observed', currentVideoCount: 9 },
    ],
    benchmarks: [
      { channelId: 'own', role: 'workspace_channel', sampleSize: 8, medianViewsPerDay: 100, freshness: '2026-12-16' },
      { channelId: 'peer1', role: 'public_comparable_candidate', sampleSize: 5, medianViewsPerDay: 90 },
      { channelId: 'peer2', role: 'public_comparable_candidate', sampleSize: 6, medianViewsPerDay: 110 },
      { channelId: 'peer3', role: 'public_comparable_candidate', sampleSize: 4, medianViewsPerDay: 120 },
    ],
    benchmarkWindowDays: 30,
  });
  assert.equal(result.status, 'PARTIAL_MARKET_EVIDENCE');
  assert.equal(result.comparableCreators[0].channelId, 'UC1234567890');
  assert.equal(result.topicSignals.length, 1);
  assert.equal(result.topicSignals[0].signal, 'PUBLISHING_ACTIVITY_INCREASE');
  assert.equal(result.benchmarkSummary.status, 'COMPARATIVE_SAMPLE');
  assert.equal(result.benchmarkSummary.relativeIndex, 1);
  assert.equal(result.recommendedExperiments.length, 1);
});

test('advanced intelligence supports first-time creators without market research or a channel', () => {
  const result = buildAdvancedCreatorIntelligence({
    briefKeywords: ['beginner photography', 'small business'],
    classification: { primary: { niche: 'Creative arts', subNiche: 'Photography' }, adjacent: [] },
    competitors: [], marketTopics: [], benchmarks: [], benchmarkWindowDays: null,
  });
  assert.equal(result.status, 'CREATOR_BRIEF_ONLY');
  assert.equal(result.benchmarkSummary.status, 'NOT_AVAILABLE');
  assert.equal(result.benchmarkSummary.relativeIndex, null);
  assert.equal(result.comparableCreators.length, 0);
  assert.equal(result.recommendedExperiments[0].evidence, 'CREATOR_BRIEF_HYPOTHESIS');
  assert.ok(result.evidenceGaps.length >= 3);
});

test('insufficient public benchmark cohorts never produce a relative index', () => {
  const result = buildAdvancedCreatorIntelligence({
    briefKeywords: ['photography'], classification: { primary: null, adjacent: [] },
    competitors: [], marketTopics: [],
    benchmarks: [
      { role: 'workspace_channel', medianViewsPerDay: 100 },
      { role: 'public_comparable_candidate', medianViewsPerDay: 50 },
    ],
    benchmarkWindowDays: 7,
  });
  assert.equal(result.benchmarkSummary.relativeIndex, null);
  assert.equal(result.benchmarkSummary.status, 'COMPARATIVE_SAMPLE');
});
