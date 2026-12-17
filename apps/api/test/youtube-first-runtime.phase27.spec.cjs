const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = relative => fs.readFileSync(path.resolve(__dirname, '../src', relative), 'utf8');

test('retired upload API, analysis queue, and media workers are not registered in the active API runtime', () => {
  const appModule = source('app.module.ts');
  assert.doesNotMatch(appModule, /UploadIntelligenceModule/);
  assert.doesNotMatch(appModule, /UploadAnalysisWorkerModule/);
  assert.doesNotMatch(appModule, /AnalysisQueueModule/);
});

test('standalone worker entry keeps upload/media processing explicitly disabled', () => {
  const workerEntry = source('worker.ts');
  assert.match(workerEntry, /process\.env\.UPLOAD_WORKER_ENABLED\s*=\s*['"]false['"]/);
});
