const test = require('node:test');
const assert = require('node:assert/strict');
const { CreatorExperimentService } = require('../dist/intelligence/creator-experiment.service');

function fixture(role = 'OWNER', videos = []) {
  const records = [];
  let nextId = 0;
  const listQueries = [];
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ role, workspace: { status: 'ACTIVE' } }) },
    youTubeVideo: { findMany: async () => videos },
    savedWorkspaceItem: {
      findMany: async args => {
        listQueries.push(args);
        let matching = records.filter(item => item.workspaceId === args.where.workspaceId && item.itemType === args.where.itemType);
        if (args.where.metadata?.path?.[0] === 'kind') {
          matching = matching.filter(item => item.metadata?.[args.where.metadata.path[0]] === args.where.metadata.equals);
        }
        return matching.sort((a, b) => (b.createdAt?.getTime?.() ?? 0) - (a.createdAt?.getTime?.() ?? 0)).slice(0, args.take);
      },
      create: async ({ data }) => { const item = { id: `experiment-${++nextId}`, createdAt: new Date('2026-12-18T00:00:00.000Z'), updatedAt: new Date('2026-12-18T00:00:00.000Z'), ...data }; records.unshift(item); return item; },
      findFirst: async ({ where }) => records.find(item => item.id === where.id && item.workspaceId === where.workspaceId && item.itemType === 'IDEA') || null,
      updateMany: async ({ where, data }) => {
        const item = records.find(row => row.id === where.id && row.workspaceId === where.workspaceId && row.itemType === where.itemType && row.updatedAt.getTime() === where.updatedAt.getTime());
        if (!item) return { count: 0 };
        Object.assign(item, data, { updatedAt: new Date('2026-12-18T00:01:00.000Z') });
        return { count: 1 };
      },
    },
  };
  return { service: new CreatorExperimentService(prisma), records, prisma, listQueries };
}


test('experiment listing filters by experiment kind before applying the 100-record limit', async () => {
  const { service, records, listQueries } = fixture();
  const experiment = await service.create('user-1', 'workspace-1', {
    workingTitle: 'Older creator experiment', pillar: 'Education', format: 'Tutorial',
    rationale: 'This experiment must remain visible.', evidenceStatus: 'profile_hypothesis_only', experimentPriority: 40,
  });
  for (let index = 0; index < 120; index++) {
    records.push({
      id: `saved-idea-${index}`, workspaceId: 'workspace-1', createdByUserId: 'user-1',
      itemType: 'IDEA', title: `Ordinary saved idea ${index}`, notes: null,
      createdAt: new Date(Date.UTC(2026, 11, 19, 0, index)),
      updatedAt: new Date(Date.UTC(2026, 11, 19, 0, index)),
      metadata: { kind: 'SAVED_IDEA' },
    });
  }

  const listed = await service.list('user-1', 'workspace-1');

  assert.deepEqual(listed.map(item => item.id), [experiment.id]);
  assert.deepEqual(listQueries.at(-1).where.metadata, { path: ['kind'], equals: 'CREATOR_CONTENT_EXPERIMENT' });
  assert.equal(listQueries.at(-1).take, 100);
});

test('creator experiment is stored in existing workspace idea records without a schema migration', async () => {
  const { service, records } = fixture();
  const created = await service.create('user-1', 'workspace-1', {
    workingTitle: 'Beginner camera settings explained', pillar: 'Photography basics',
    format: 'Tutorial', rationale: 'Public sample supports testing this topic.',
    evidenceStatus: 'public_market_sample', experimentPriority: 65,
  });
  assert.equal(created.itemType, 'IDEA');
  assert.equal(created.metadata.kind, 'CREATOR_CONTENT_EXPERIMENT');
  assert.equal(created.metadata.status, 'PLANNED');
  assert.equal(records.length, 1);
  assert.equal((await service.list('user-1', 'workspace-1')).length, 1);
});

test('creator experiment records publication and a human-entered outcome note', async () => {
  const { service } = fixture();
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'Beginner camera settings explained', pillar: 'Photography basics',
    format: 'Tutorial', rationale: 'Test a specific beginner question.',
    evidenceStatus: 'profile_hypothesis_only', experimentPriority: 35,
  });
  await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED', publishedUrl: 'https://youtube.com/watch?v=example',
  });
  const updated = await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'REVIEWED',
    outcomeNote: 'The tutorial was published; comments asked for a follow-up.',
  });
  assert.equal(updated.metadata.status, 'REVIEWED');
  assert.equal(updated.metadata.publishedUrl, 'https://youtube.com/watch?v=example');
  assert.match(updated.metadata.outcomeNote, /comments asked/);
});

test('workspace viewers can read but cannot create or update creator experiments', async () => {
  const { service } = fixture('VIEWER');
  assert.deepEqual(await service.list('viewer-1', 'workspace-1'), []);
  await assert.rejects(() => service.create('viewer-1', 'workspace-1', {
    workingTitle: 'A valid test title', pillar: 'Education', format: 'Tutorial',
    rationale: 'Evidence note', evidenceStatus: 'profile_hypothesis_only', experimentPriority: 20,
  }), error => error.getStatus() === 403);
});

test('published links must use HTTPS and experiment updates are workspace-scoped', async () => {
  const { service } = fixture();
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'A valid test title', pillar: 'Education', format: 'Tutorial',
    rationale: 'Evidence note', evidenceStatus: 'profile_hypothesis_only', experimentPriority: 20,
  });
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    publishedUrl: 'http://example.com',
  }), error => error.getStatus() === 400);
  await assert.rejects(() => service.update('user-1', 'workspace-other', 'experiment-1', {
    status: 'PUBLISHED',
  }), error => error.getStatus() === 404);
});


test('API rejects reviewing an unpublished experiment and preserves terminal lifecycle states', async () => {
  const { service } = fixture();
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'A valid test title', pillar: 'Education', format: 'Tutorial',
    rationale: 'Evidence note', evidenceStatus: 'profile_hypothesis_only', experimentPriority: 20,
  });
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'REVIEWED',
  }), error => error.getStatus() === 400);
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    outcomeNote: 'Not published yet',
  }), error => error.getStatus() === 400);
  await service.update('user-1', 'workspace-1', 'experiment-1', { status: 'CANCELLED' });
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED',
  }), error => error.getStatus() === 400);
});

test('API rejects malformed HTTPS links and prevents changing evidence after review', async () => {
  const { service } = fixture();
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'A valid test title', pillar: 'Education', format: 'Tutorial',
    rationale: 'Evidence note', evidenceStatus: 'profile_hypothesis_only', experimentPriority: 20,
  });
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED', publishedUrl: 'https://',
  }), error => error.getStatus() === 400);
  await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED', publishedUrl: 'https://youtu.be/abcdefghijk',
  });
  await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'REVIEWED', outcomeNote: 'Reviewed against the available evidence.',
  });
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    publishedUrl: 'https://youtu.be/lmnopqrstuv',
  }), error => error.getStatus() === 400);
});


test('API rejects stale experiment edits instead of overwriting newer workspace changes', async () => {
  const { service } = fixture();
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'A valid test title', pillar: 'Education', format: 'Tutorial',
    rationale: 'Evidence note', evidenceStatus: 'profile_hypothesis_only', experimentPriority: 20,
  });
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED',
    expectedUpdatedAt: '2026-12-17T00:00:00.000Z',
  }), error => error.getStatus() === 409);
});


test('API rejects an atomic update conflict when another save wins the race', async () => {
  const { service, prisma } = fixture();
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'A valid test title', pillar: 'Education', format: 'Tutorial',
    rationale: 'Evidence note', evidenceStatus: 'profile_hypothesis_only', experimentPriority: 20,
  });
  prisma.savedWorkspaceItem.updateMany = async () => ({ count: 0 });
  await assert.rejects(() => service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED',
  }), error => error.getStatus() === 409);
});

test('published YouTube experiment reports observed metric changes from existing snapshots without API calls', async () => {
  const videoId = 'abcdefghijk';
  const snapshots = [
    { capturedAt: new Date('2026-12-17T12:00:00.000Z'), viewCount: 1500n, likeCount: 120n, commentCount: 15n },
    { capturedAt: new Date('2026-12-16T12:00:00.000Z'), viewCount: 1000n, likeCount: 90n, commentCount: 10n },
  ];
  const { service } = fixture('OWNER', [{ platformId: videoId, title: 'Published experiment video', snapshots }]);
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'Test tutorial', pillar: 'Education', format: 'Tutorial',
    rationale: 'Existing evidence', evidenceStatus: 'public_market_sample', experimentPriority: 70,
  });
  await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED', publishedUrl: 'https://www.youtube.com/watch?v=' + videoId,
  });
  const [item] = await service.list('user-1', 'workspace-1');
  assert.equal(item.performance.status, 'AVAILABLE');
  assert.equal(item.performance.videoTitle, 'Published experiment video');
  assert.deepEqual(item.performance.change, { views: 500, likes: 30, comments: 5 });
  assert.equal(item.performance.measurementBasis, 'OBSERVED_SNAPSHOT_DELTA');
});

test('published experiment with one metric snapshot reports totals but does not invent growth', async () => {
  const videoId = 'lmnopqrstuv';
  const { service } = fixture('OWNER', [{
    platformId: videoId, title: 'One snapshot video',
    snapshots: [{ capturedAt: new Date('2026-12-17T12:00:00.000Z'), viewCount: 500n, likeCount: null, commentCount: 8n }],
  }]);
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'Test tutorial', pillar: 'Education', format: 'Tutorial',
    rationale: 'Existing evidence', evidenceStatus: 'public_market_sample', experimentPriority: 70,
  });
  await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED', publishedUrl: 'https://youtu.be/' + videoId,
  });
  const [item] = await service.list('user-1', 'workspace-1');
  assert.equal(item.performance.status, 'INSUFFICIENT_SNAPSHOTS');
  assert.equal(item.performance.latest.views, 500);
  assert.equal(item.performance.change, undefined);
});

test('non-YouTube published links are not matched to workspace YouTube videos', async () => {
  const { service } = fixture('OWNER', [{ platformId: 'abcdefghijk', title: 'Unrelated', snapshots: [] }]);
  await service.create('user-1', 'workspace-1', {
    workingTitle: 'Test tutorial', pillar: 'Education', format: 'Tutorial',
    rationale: 'Existing evidence', evidenceStatus: 'public_market_sample', experimentPriority: 70,
  });
  await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'PUBLISHED', publishedUrl: 'https://example.com/video/abcdefghijk',
  });
  const [item] = await service.list('user-1', 'workspace-1');
  assert.equal(item.performance.status, 'NOT_YOUTUBE_LINK');
});

test('experiment learning insights require three reviewed measured experiments in the same pillar and format', async () => {
  const videoIds = ['aaaaaaa0001', 'aaaaaaa0002', 'aaaaaaa0003'];
  const videos = videoIds.map((platformId, index) => ({
    platformId, title: 'Measured video ' + index,
    snapshots: [
      { capturedAt: new Date('2026-12-17T12:00:00.000Z'), viewCount: BigInt(1000 + index * 100), likeCount: BigInt(100 + index * 10), commentCount: BigInt(10 + index) },
      { capturedAt: new Date('2026-12-17T10:00:00.000Z'), viewCount: 500n, likeCount: 50n, commentCount: 5n },
    ],
  }));
  const { service } = fixture('OWNER', videos);
  for (let index = 0; index < 3; index++) {
    await service.create('user-1', 'workspace-1', {
      workingTitle: 'Experiment ' + index, pillar: 'Education', format: 'Tutorial',
      rationale: 'Test evidence', evidenceStatus: 'public_market_sample', experimentPriority: 70,
    });
    await service.update('user-1', 'workspace-1', `experiment-${index + 1}`, {
      status: 'PUBLISHED', publishedUrl: 'https://youtu.be/' + videoIds[index],
    });
    await service.update('user-1', 'workspace-1', `experiment-${index + 1}`, {
      status: 'REVIEWED',
      outcomeNote: index === 0 ? 'Audience requested part two' : '',
    });

  }
  const insights = await service.insights('user-1', 'workspace-1');
  assert.equal(insights.reviewedExperiments, 3);
  assert.equal(insights.experimentsWithMeasuredPerformance, 3);
  assert.equal(insights.patterns.length, 1);
  assert.equal(insights.patterns[0].sampleSize, 3);
  assert.equal(insights.patterns[0].medianObservedChangePerHour.views, 300);
});
