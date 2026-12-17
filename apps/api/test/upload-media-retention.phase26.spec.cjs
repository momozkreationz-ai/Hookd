const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../src/upload-intelligence');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('representative frames are local processing artifacts and never object-storage assets', () => {
  const extractor = read('visual-frame-extractor.service.ts');
  assert.doesNotMatch(extractor, /StorageService|putPrivateImage|storageKey|createPrivateReadUrl/);
  assert.match(extractor, /visual-frame-%02d\\.jpg/);
});

test('worker deletes staged source video in finalization on success and failure', () => {
  const worker = read('upload-analysis-worker.service.ts');
  assert.match(worker, /finally\\s*\\{/);
  assert.match(worker, /deletePrivateObject\\(row\\.assetStorageKey\\)/);
  assert.match(worker, /assetStorageKey: null/);
  assert.match(worker, /assetExpiresAt: new Date\\(\\)/);
  assert.match(worker, /rm\\(directory, \\{ recursive: true, force: true \\}\\)/);
});

test('external transcription is gated by separate AI-processing consent', () => {
  const worker = read('upload-analysis-worker.service.ts');
  assert.match(worker, /hasAudio && row\\.aiConsentAt !== null/);
  assert.match(worker, /External transcription requires explicit AI-processing consent/);
});

test('retention purges legacy and stale queued or running source media', () => {
  const retention = read('upload-retention.service.ts');
  assert.match(retention, /assetStorageKey: \\{ not: null \\}/);
  assert.match(retention, /status: \\{ in: \\['QUEUED', 'ANALYZING'\\] \\}, updatedAt:/);
  assert.match(retention, /failureCode: 'ANALYSIS_WORKER_STALE'/);
  assert.match(retention, /visualFrames: \\{ not: Prisma\\.DbNull \\}/);
});

test('API never returns retained visual-frame URLs', () => {
  const service = read('upload-intelligence.service.ts');
  assert.match(service, /visualFrames: \\[\\]/);
  assert.doesNotMatch(service, /createPrivateReadUrl\\(frame\\.storageKey\\)/);
});
