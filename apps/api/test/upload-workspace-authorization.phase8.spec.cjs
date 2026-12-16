const test = require('node:test');
const assert = require('node:assert/strict');
const { UploadIntelligenceService } = require('../dist/upload-intelligence/upload-intelligence.service.js');

function expectStatus(status) {
  return (error) => {
    assert.equal(error?.getStatus?.(), status, error?.message);
    return true;
  };
}

function fixture({ role = 'EDITOR', active = true, analysis = null } = {}) {
  let membershipLookups = 0;
  const queriedAnalysisWhere = [];
  const prisma = {
    workspaceMembership: {
      findUnique: async () => {
        membershipLookups += 1;
        return active ? { role, workspace: { status: 'ACTIVE' } } : null;
      },
    },
    uploadAnalysis: {
      findMany: async ({ where }) => {
        queriedAnalysisWhere.push(where);
        return [];
      },
      findFirst: async ({ where }) => {
        queriedAnalysisWhere.push(where);
        return analysis;
      },
    },
  };
  const storage = { createPrivateReadUrl: async (key) => `https://private.invalid/${key}` };
  const service = new UploadIntelligenceService(prisma, storage, {}, {});
  return { service, queriedAnalysisWhere, getMembershipLookups: () => membershipLookups };
}

test('workspace upload access is rechecked after a member is removed', async () => {
  const f = fixture({ active: false });
  await assert.rejects(() => f.service.list('removed-user', 'workspace-a'), expectStatus(404));
  await assert.rejects(() => f.service.get('removed-user', 'workspace-a', 'analysis-a'), expectStatus(404));
  assert.equal(f.queriedAnalysisWhere.length, 0, 'analysis records must not be queried after membership is denied');
});

test('workspace viewers can read shared upload history but cannot mutate uploads', async () => {
  const f = fixture({ role: 'VIEWER' });
  const result = await f.service.list('viewer-user', 'workspace-a');
  assert.deepEqual(result, { items: [] });
  assert.equal(f.getMembershipLookups(), 1);
  assert.deepEqual(f.queriedAnalysisWhere[0], { workspaceId: 'workspace-a' });
  await assert.rejects(() => f.service.createDraft('viewer-user', 'workspace-a', {}), expectStatus(403));
  await assert.rejects(() => f.service.createMultipartUpload('viewer-user', 'workspace-a', 'analysis-a'), expectStatus(403));
  await assert.rejects(() => f.service.submitFindingFeedback('viewer-user', 'workspace-a', 'analysis-a', 'finding-a', {}), expectStatus(403));
});

test('authorised workspace editors can access shared analyses created by another member', async () => {
  const f = fixture({
    role: 'EDITOR',
    analysis: {
      id: 'analysis-a',
      workspaceId: 'workspace-a',
      createdByUserId: 'different-member',
      fileSizeBytes: BigInt(1024),
      visualFrames: [],
      findings: [],
    },
  });
  const result = await f.service.get('editor-user', 'workspace-a', 'analysis-a');
  assert.equal(result.id, 'analysis-a');
  assert.equal(result.createdByUserId, 'different-member');
  assert.deepEqual(f.queriedAnalysisWhere[0], { id: 'analysis-a', workspaceId: 'workspace-a' });
});

test('analysis identifiers are always scoped to the requested workspace', async () => {
  const f = fixture({ role: 'ADMIN', analysis: null });
  await assert.rejects(() => f.service.get('admin-user', 'workspace-b', 'analysis-from-workspace-a'), expectStatus(404));
  assert.deepEqual(f.queriedAnalysisWhere[0], {
    id: 'analysis-from-workspace-a',
    workspaceId: 'workspace-b',
  });
});

test('upload listing requires fresh membership before reading workspace analyses', async () => {
  const f = fixture({ role: 'EDITOR' });
  const result = await f.service.list('editor-user', 'workspace-a');
  assert.deepEqual(result, { items: [] });
  assert.equal(f.getMembershipLookups(), 1);
  assert.deepEqual(f.queriedAnalysisWhere[0], { workspaceId: 'workspace-a' });
});

test('removed members cannot use any upload, read, feedback, outcome or cancellation operation', async () => {
  const f = fixture({ active: false });
  const deniedOperations = [
    () => f.service.createDraft('removed-user', 'workspace-a', {}),
    () => f.service.createMultipartUpload('removed-user', 'workspace-a', 'analysis-a'),
    () => f.service.createMultipartPartUrls('removed-user', 'workspace-a', 'analysis-a', { partNumbers: [1] }),
    () => f.service.createUploadUrl('removed-user', 'workspace-a', 'analysis-a'),
    () => f.service.completeUpload('removed-user', 'workspace-a', 'analysis-a'),
    () => f.service.list('removed-user', 'workspace-a'),
    () => f.service.get('removed-user', 'workspace-a', 'analysis-a'),
    () => f.service.submitFindingFeedback('removed-user', 'workspace-a', 'analysis-a', 'finding-a', {}),
    () => f.service.recordPublishedOutcome('removed-user', 'workspace-a', 'analysis-a', {}),
    () => f.service.cancel('removed-user', 'workspace-a', 'analysis-a'),
  ];

  for (const operation of deniedOperations) {
    await assert.rejects(operation, expectStatus(404));
  }
  assert.equal(f.getMembershipLookups(), deniedOperations.length);
  assert.equal(f.queriedAnalysisWhere.length, 0, 'no upload record or private asset may be accessed after membership denial');
});
