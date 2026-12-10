const { test } = require('node:test');
const assert = require('node:assert/strict');
const { UploadIntelligenceService } = require('../dist/upload-intelligence/upload-intelligence.service');
const { UploadOutcomeTrackingService } = require('../dist/upload-intelligence/upload-outcome-tracking.service');

const WORKSPACE = 'workspace-1';
const ANALYSIS = 'analysis-1';
const USER = 'user-1';
const PART_SIZE = 16 * 1024 * 1024;
const FILE_SIZE = 40 * 1024 * 1024;

function member() {
  return { role: 'EDITOR', workspace: { status: 'ACTIVE' } };
}

function basePrisma(row) {
  return {
    workspaceMembership: { findUnique: async () => member() },
    uploadAnalysis: {
      findFirst: async () => row,
      updateMany: async () => ({ count: 1 }),
      findMany: async () => [],
    },
    uploadAnalysisFindingFeedback: { upsert: async () => ({ id: 'feedback-1', action: 'ACCEPTED', feedbackText: null, updatedAt: new Date() }) },
    auditLog: { create: async () => ({}) },
  };
}

test('multipart upload session is created once with bounded 16 MB parts', async () => {
  const row = {
    id: ANALYSIS, workspaceId: WORKSPACE, status: 'DRAFT', uploadedAt: null,
    fileName: 'creator-video.mp4', mimeType: 'video/mp4', fileSizeBytes: BigInt(FILE_SIZE),
    assetStorageKey: null, multipartUploadId: null, multipartPartSizeBytes: null,
  };
  const prisma = basePrisma(row);
  const storage = { createMultipartUpload: async () => 'storage-upload-1', abortMultipartUpload: async () => {} };
  const service = new UploadIntelligenceService(prisma, storage, { enqueue: async () => {} });
  const result = await service.createMultipartUpload(USER, WORKSPACE, ANALYSIS);
  assert.equal(result.analysisId, ANALYSIS);
  assert.equal(result.partSizeBytes, PART_SIZE);
  assert.equal(result.totalParts, 3);
  assert.equal(result.resumed, false);
  assert.equal(prisma.uploadAnalysis.updateMany !== undefined, true);
});

test('multipart URL planning skips parts already persisted in object storage', async () => {
  const row = {
    id: ANALYSIS, workspaceId: WORKSPACE, status: 'READY', uploadedAt: null,
    fileName: 'creator-video.mp4', mimeType: 'video/mp4', fileSizeBytes: BigInt(FILE_SIZE),
    assetStorageKey: 'workspaces/workspace-1/analysis-1/video.mp4',
    multipartUploadId: 'storage-upload-1', multipartPartSizeBytes: PART_SIZE,
  };
  const prisma = basePrisma(row);
  const signed = [];
  const storage = {
    listMultipartParts: async () => [{ partNumber: 1, etag: '"part-1"', size: PART_SIZE }],
    createMultipartPartUrl: async (_key, _uploadId, partNumber) => { signed.push(partNumber); return { url: `https://storage.invalid/${partNumber}`, expiresIn: 900 }; },
  };
  const service = new UploadIntelligenceService(prisma, storage, { enqueue: async () => {} });
  const result = await service.createMultipartPartUrls(USER, WORKSPACE, ANALYSIS, { partNumbers: [1, 2, 3, 3] });
  assert.deepEqual(result.uploadedParts.map(part => part.partNumber), [1]);
  assert.deepEqual(result.parts.map(part => part.partNumber), [2, 3]);
  assert.deepEqual(signed, [2, 3]);
});

test('multipart completion verifies the object, clears upload state and queues analysis', async () => {
  const row = {
    id: ANALYSIS, workspaceId: WORKSPACE, status: 'READY', uploadedAt: null,
    assetStorageKey: 'workspaces/workspace-1/analysis-1/video.mp4',
    assetExpiresAt: new Date(Date.now() + 60_000), multipartUploadId: 'storage-upload-1',
    multipartPartSizeBytes: PART_SIZE, fileSizeBytes: BigInt(FILE_SIZE), mimeType: 'video/mp4',
  };
  const updates = [];
  const prisma = basePrisma(row);
  prisma.uploadAnalysis.updateMany = async args => { updates.push(args); return { count: 1 }; };
  let completed = false;
  let queued = false;
  const storage = { completeMultipartUpload: async () => { completed = true; return { contentLength: FILE_SIZE, contentType: 'video/mp4' }; } };
  const billing = { assertFeature: async () => ({ allowed: true, feature: 'uploadIntelligence' }) };
  const service = new UploadIntelligenceService(prisma, storage, { enqueue: async id => { queued = id === ANALYSIS; } }, billing);
  const result = await service.completeUpload(USER, WORKSPACE, ANALYSIS);
  assert.equal(completed, true);
  assert.equal(queued, true);
  assert.equal(result.status, 'QUEUED');
  assert.equal(updates.length, 2);
  assert.equal(updates[0].data.multipartUploadId, null);
});

test('automatic outcome tracking stores a public YouTube metrics snapshot', async () => {
  const analysis = {
    id: ANALYSIS, workspaceId: WORKSPACE, createdByUserId: USER,
    publishedVideoId: 'abcdefghijk', outcomeCapturedAt: null, outcomeSnapshots: [],
  };
  let writes = 0;
  let auditEvents = 0;
  const prisma = basePrisma(analysis);
  prisma.uploadAnalysis.findMany = async () => writes === 0 ? [analysis] : [];
  prisma.uploadAnalysis.updateMany = async args => {
    writes += 1;
    assert.equal(args.where.outcomeCapturedAt, null);
    assert.equal(args.data.outcomeSnapshots[0].views, 1234);
    assert.equal(args.data.outcomeSnapshots[0].captureMode, 'AUTOMATIC_DAILY');
    return { count: 1 };
  };
  prisma.auditLog.create = async () => { auditEvents += 1; return {}; };
  const tracker = new UploadOutcomeTrackingService(prisma);
  tracker.youtubeClient = () => ({
    videos: { list: async () => ({ data: { items: [{ id: 'abcdefghijk', statistics: { viewCount: '1234', likeCount: '56', commentCount: '7' } }] } }) },
  });
  const previousKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'test-key';
  try {
    const result = await tracker.captureDueSnapshots();
    assert.deepEqual(result, { captured: 1, checked: 1 });
    assert.equal(writes, 1);
    assert.equal(auditEvents, 1);
  } finally {
    if (previousKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = previousKey;
  }
});

test('upload analysis creation enforces entitlement and records idempotent usage', async () => {
  const row = {
    id: ANALYSIS, status: 'DRAFT', title: 'Test video', fileName: 'video.mp4',
    mimeType: 'video/mp4', fileSizeBytes: BigInt(FILE_SIZE), consentAt: new Date(), createdAt: new Date(),
  };
  const prisma = basePrisma(row);
  let created = 0;
  prisma.uploadAnalysis.create = async () => { created += 1; return row; };
  const usage = [];
  const billing = {
    assertFeature: async (_user, _workspace, feature) => {
      assert.equal(feature, 'uploadIntelligence');
    },
    assertUsageLimit: async (_user, _workspace, metric) => {
      assert.equal(metric, 'upload.analysis_created');
      return { allowed: true, limit: null, remaining: null };
    },
    recordUsage: async event => { usage.push(event); return { recorded: true }; },
  };
  const service = new UploadIntelligenceService(prisma, {}, {}, billing);
  const dto = {
    consentToAnalysis: true, consentToAiAnalysis: false, mimeType: 'video/mp4',
    fileSizeBytes: FILE_SIZE, title: 'Test video', fileName: 'video.mp4', tags: [],
  };
  const result = await service.createDraft(USER, WORKSPACE, dto);
  assert.equal(result.id, ANALYSIS);
  assert.equal(created, 1);
  assert.equal(usage.length, 1);
  assert.equal(usage[0].metric, 'upload.analysis_created');
  assert.equal(usage[0].idempotencyKey, `upload-analysis:${ANALYSIS}:created`);
});

test('upload analysis creation stops when workspace plan excludes upload intelligence', async () => {
  const prisma = basePrisma({});
  let created = 0;
  prisma.uploadAnalysis.create = async () => { created += 1; };
  const billing = {
    assertFeature: async () => { throw new Error('Your workspace plan does not include uploadIntelligence.'); },
    assertUsageLimit: async () => ({ allowed: true, limit: null, remaining: null }),
    recordUsage: async () => ({ recorded: true }),
  };
  const service = new UploadIntelligenceService(prisma, {}, {}, billing);
  await assert.rejects(() => service.createDraft(USER, WORKSPACE, {
    consentToAnalysis: true, mimeType: 'video/mp4', fileSizeBytes: FILE_SIZE,
    title: 'Test video', fileName: 'video.mp4', tags: [],
  }), /does not include uploadIntelligence/);
  assert.equal(created, 0);
});
