export type CreatorStrategyPillar = {
  label: string;
  evidenceVideoCount: number;
  evidenceStatus: string;
};

export type CreatorStrategyInput = {
  niche: string | null;
  subNiche: string | null;
  intendedAudience: string | null;
  goals: string | null;
  preferredFormats: string[];
  hasConnectedChannel: boolean;
  indexedVideos: number;
  publicMarketEvidenceAvailable?: boolean;
  pillars: CreatorStrategyPillar[];
};

const DEFAULT_FORMATS = ['Practical tutorial', 'Personal experience'];

export function buildCreatorStrategy(input: CreatorStrategyInput) {
  const formats = input.preferredFormats.length ? input.preferredFormats.slice(0, 3) : DEFAULT_FORMATS;
  const fallbackTopic = input.subNiche || input.niche || 'your chosen topic';
  const sourcePillars = input.pillars.length ? input.pillars.slice(0, 4) : [
    { label: fallbackTopic, evidenceVideoCount: 0, evidenceStatus: 'profile_hypothesis_only' },
  ];
  const pillars = sourcePillars.map((pillar, index) => ({
    name: pillar.label,
    role: ['Core expertise', 'Practical value', 'Personal perspective', 'Community questions'][index] ?? 'Supporting theme',
    evidence: {
      status: pillar.evidenceStatus,
      matchingVideos: pillar.evidenceVideoCount,
      source: pillar.evidenceStatus === 'observed_in_connected_channel'
        ? 'connected_channel_sample_and_creator_brief'
        : pillar.evidenceStatus === 'public_market_sample'
          ? 'cached_public_competitor_and_market_research'
          : 'creator_brief_only',
    },
    starterIdeas: formats.slice(0, 2).map(format => ({
      format,
      workingTitle: `${format}: ${pillar.label}`,
      angle: `Help ${input.intendedAudience || 'your intended audience'} understand or solve one specific problem related to ${pillar.label}.`,
    })),
  }));
  const weeks = Array.from({ length: 4 }, (_, weekIndex) => {
    const first = pillars[(weekIndex * 2) % pillars.length]!;
    const second = pillars[(weekIndex * 2 + 1) % pillars.length] ?? first;
    return {
      week: weekIndex + 1,
      focus: ['Test audience relevance', 'Build on the clearest response', 'Explore a related angle', 'Review and refine'][weekIndex],
      suggestedPosts: [
        { pillar: first.name, format: formats[0] ?? DEFAULT_FORMATS[0], idea: `A clear beginner-friendly explanation of ${first.name}` },
        { pillar: second.name, format: formats[1] ?? formats[0] ?? DEFAULT_FORMATS[1], idea: `A practical example or personal lesson about ${second.name}` },
      ],
    };
  });
  const publicMarketEvidenceAvailable = input.publicMarketEvidenceAvailable === true;
  return {
    stage: input.hasConnectedChannel ? 'EXISTING_CREATOR' : 'STARTING_CREATOR',
    positioningHypothesis: {
      statement: `Create ${fallbackTopic} content for ${input.intendedAudience || 'a clearly defined audience'} with useful, repeatable value.`,
      intendedAudience: input.intendedAudience,
      goal: input.goals,
      status: 'HYPOTHESIS_TO_VALIDATE',
    },
    contentPillars: pillars,
    fourWeekStarterPlan: {
      suggestedCadence: { postsPerWeek: 2, basis: 'STARTER_EXPERIMENT_NOT_PERFORMANCE_PREDICTION' },
      weeks,
    },
    validationSteps: [
      'Review public search results and comparable creators before committing to this positioning.',
      'Publish a small set of varied topics and formats, then compare first-party performance after enough time has elapsed.',
      'Use audience questions and direct feedback to refine the intended audience and content pillars.',
      'Treat missing channel evidence as unknown, not as proof that a topic has no audience or competition.',
    ],
    evidenceCoverage: {
      creatorBriefProvided: true,
      connectedChannelAvailable: input.hasConnectedChannel,
      indexedVideos: input.indexedVideos,
      publicMarketContextAvailable: publicMarketEvidenceAvailable,
      externalMarketDemandMeasured: false,
      confidence: input.hasConnectedChannel && input.indexedVideos >= 10
        ? 'PARTIAL_CHANNEL_EVIDENCE'
        : publicMarketEvidenceAvailable ? 'PROFILE_HYPOTHESIS_WITH_PUBLIC_CONTEXT' : 'PROFILE_HYPOTHESIS_ONLY',
    },
  };
}


export type ActionableContentPlanInput = {
  contentPillars: Array<{
    name: string;
    role: string;
    evidence: { status: string; matchingVideos?: number; source?: string };
    starterIdeas: Array<{ format: string; workingTitle: string; angle: string }>;
  }>;
  fourWeekStarterPlan: {
    suggestedCadence: { postsPerWeek: number; basis: string };
    weeks: Array<{ week: number; focus?: string; suggestedPosts: Array<{ pillar: string; format?: string; idea: string }> }>;
  };
};

/**
 * Converts the creator strategy into an actionable, explainable editorial plan.
 * Scores represent evidence readiness for an experiment—not demand or likely views.
 */
export function buildActionableContentPlan(strategy: ActionableContentPlanInput) {
  const evidenceWeight: Record<string, number> = {
    observed_in_connected_channel: 80,
    public_market_sample: 65,
    no_matching_channel_evidence: 45,
    profile_hypothesis_only: 40,
    no_matching_public_sample: 35,
    not_researched: 30,
  };
  const ideas = strategy.contentPillars.flatMap((pillar) =>
    pillar.starterIdeas.map((idea) => {
      const status = pillar.evidence.status || 'profile_hypothesis_only';
      const score = evidenceWeight[status] ?? 30;
      return {
        pillar: pillar.name,
        role: pillar.role,
        format: idea.format,
        workingTitle: idea.workingTitle,
        angle: idea.angle,
        evidence: { status, matchingVideos: Math.max(0, pillar.evidence.matchingVideos ?? 0), source: pillar.evidence.source ?? 'creator_strategy' },
        experimentPriority: score,
        priorityLabel: score >= 75 ? 'CHANNEL_EVIDENCE' : score >= 60 ? 'PUBLIC_CONTEXT' : 'HYPOTHESIS',
        rationale: status === 'observed_in_connected_channel'
          ? 'This pillar has first-party channel examples. Test a fresh angle and compare its results with your own baseline.'
          : status === 'public_market_sample'
            ? 'This pillar overlaps with cached public creator or market samples. Use it as a research-informed experiment, not a demand forecast.'
            : 'This idea is based mainly on your creator brief. Publish a small test and collect first-party feedback before drawing conclusions.',
      };
    }),
  ).sort((a, b) => b.experimentPriority - a.experimentPriority || a.pillar.localeCompare(b.pillar));

  const weeks = strategy.fourWeekStarterPlan.weeks.map((week) => ({
    week: week.week,
    focus: week.focus ?? `Week ${week.week} content experiments`,
    posts: week.suggestedPosts.map((post, index) => {
      const matching = ideas.find((idea) => idea.pillar === post.pillar && idea.format === (post.format ?? 'Flexible format'))
        ?? ideas.find((idea) => idea.pillar === post.pillar)
        ?? ideas[index % Math.max(ideas.length, 1)];
      return {
        sequence: index + 1,
        pillar: post.pillar,
        format: post.format ?? 'Flexible format',
        workingTitle: matching?.workingTitle ?? post.idea,
        angle: matching?.angle ?? post.idea,
        evidenceStatus: matching?.evidence.status ?? 'profile_hypothesis_only',
        experimentPriority: matching?.experimentPriority ?? 30,
      };
    }),
  }));

  return {
    version: 'content-plan-v1',
    planningHorizonWeeks: weeks.length,
    suggestedCadence: strategy.fourWeekStarterPlan.suggestedCadence,
    ideas,
    weeks,
    scoring: {
      meaning: 'Experiment priority measures evidence readiness only. It is not a prediction of views, demand, growth, or revenue.',
      weights: { observed_in_connected_channel: 80, public_market_sample: 65, profile_hypothesis_only: 40 },
    },
    limitations: [
      'Publishing activity and public competitor samples do not establish audience demand.',
      'Only connected-channel observations are first-party performance evidence.',
      'Suggested cadence and sequence are experiments, not performance forecasts.',
    ],
  };
}
