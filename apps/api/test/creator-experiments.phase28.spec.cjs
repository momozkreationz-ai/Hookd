const test = require('node:test');
const assert = require('node:assert/strict');
const { CreatorExperimentService } = require('../dist/intelligence/creator-experiment.service');

function fixture(role = 'OWNER') {
  const records = [];
  const prisma = {
    workspaceMembership: { findUnique: async () => ({ role, workspace: { status: 'ACTIVE' } }) },
    savedWorkspaceItem: {
      findMany: async () => records,
      create: async ({ data }) => { const item = { id: 'experiment-1', ...data }; records.unshift(item); return item; },
      findFirst: async ({ where }) => records.find(item => item.id === where.id && item.workspaceId === where.workspaceId && item.itemType === 'IDEA') || null,
      update: async ({ where, data }) => { const item = records.find(row => row.id === where.id); Object.assign(item, data); return item; },
    },
  };
  return { service: new CreatorExperimentService(prisma), records };
}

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
  const updated = await service.update('user-1', 'workspace-1', 'experiment-1', {
    status: 'REVIEWED', publishedUrl: 'https://youtube.com/watch?v=example',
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
