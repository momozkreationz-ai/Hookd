const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCreatorStrategy } = require('../dist/intelligence/creator-strategy');

test('creator strategy supports a first-time creator without a connected channel', () => {
  const result = buildCreatorStrategy({
    niche: 'Creative arts', subNiche: 'Photography and filmmaking',
    intendedAudience: 'small business owners', goals: 'teach practical video',
    preferredFormats: [], hasConnectedChannel: false, indexedVideos: 0,
    pillars: [{ label: 'video lighting', evidenceVideoCount: 0, evidenceStatus: 'no_matching_channel_evidence' }],
  });
  assert.equal(result.stage, 'STARTING_CREATOR');
  assert.equal(result.positioningHypothesis.status, 'HYPOTHESIS_TO_VALIDATE');
  assert.equal(result.evidenceCoverage.externalMarketDemandMeasured, false);
  assert.equal(result.fourWeekStarterPlan.weeks.length, 4);
  assert.equal(result.fourWeekStarterPlan.suggestedCadence.basis, 'STARTER_EXPERIMENT_NOT_PERFORMANCE_PREDICTION');
});

test('creator strategy labels connected-channel evidence and preserves explicit formats', () => {
  const result = buildCreatorStrategy({
    niche: 'Education', subNiche: 'Practical tutorials', intendedAudience: 'new creators',
    goals: 'grow an educational channel', preferredFormats: ['Short tutorial', 'Case study'],
    hasConnectedChannel: true, indexedVideos: 24,
    pillars: [
      { label: 'editing', evidenceVideoCount: 8, evidenceStatus: 'observed_in_connected_channel' },
      { label: 'lighting', evidenceVideoCount: 2, evidenceStatus: 'observed_in_connected_channel' },
    ],
  });
  assert.equal(result.stage, 'EXISTING_CREATOR');
  assert.equal(result.contentPillars[0].evidence.matchingVideos, 8);
  assert.equal(result.contentPillars[0].starterIdeas[0].format, 'Short tutorial');
  assert.equal(result.evidenceCoverage.confidence, 'PARTIAL_CHANNEL_EVIDENCE');
});
