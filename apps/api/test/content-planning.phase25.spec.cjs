const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCreatorStrategy, buildActionableContentPlan } = require('../dist/intelligence/creator-strategy');

test('content plan prioritizes first-party evidence over public context and profile hypotheses', () => {
  const strategy = buildCreatorStrategy({
    niche: 'Education', subNiche: 'Practical tutorials', intendedAudience: 'new creators',
    goals: 'teach practical skills', preferredFormats: ['Short tutorial', 'Case study'],
    hasConnectedChannel: false, indexedVideos: 0,
    publicMarketEvidenceAvailable: true,
    pillars: [
      { label: 'editing basics', evidenceVideoCount: 0, evidenceStatus: 'public_market_sample' },
      { label: 'lighting setup', evidenceVideoCount: 0, evidenceStatus: 'profile_hypothesis_only' },
    ],
  });
  const plan = buildActionableContentPlan(strategy);
  assert.equal(plan.version, 'content-plan-v1');
  assert.equal(plan.planningHorizonWeeks, 4);
  assert.ok(plan.ideas.length >= 4);
  assert.equal(plan.ideas[0].evidence.status, 'public_market_sample');
  assert.equal(plan.ideas[0].experimentPriority, 65);
  assert.equal(plan.ideas.at(-1).priorityLabel, 'HYPOTHESIS');
  assert.equal(plan.weeks.length, 4);
  assert.ok(plan.weeks.every((week) => week.posts.length === 2));
  assert.match(plan.scoring.meaning, /not a prediction/i);
});

test('content plan labels connected-channel evidence without claiming demand or forecasts', () => {
  const strategy = buildCreatorStrategy({
    niche: 'Creative arts', subNiche: 'Photography', intendedAudience: 'beginners',
    goals: 'learn photography', preferredFormats: ['Tutorial'],
    hasConnectedChannel: true, indexedVideos: 20,
    pillars: [{ label: 'portrait lighting', evidenceVideoCount: 6, evidenceStatus: 'observed_in_connected_channel' }],
  });
  const plan = buildActionableContentPlan(strategy);
  assert.equal(plan.ideas[0].experimentPriority, 80);
  assert.equal(plan.ideas[0].priorityLabel, 'CHANNEL_EVIDENCE');
  assert.match(plan.ideas[0].rationale, /first-party channel examples/i);
  assert.ok(plan.limitations.some((item) => /audience demand/i.test(item)));
});
