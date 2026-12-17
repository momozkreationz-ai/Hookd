const test = require('node:test');
const assert = require('node:assert/strict');
const { UploadFeatureGuard } = require('../dist/upload-intelligence/upload-feature.guard.js');

test('video upload routes are disabled in the YouTube-first release before storage access', () => {
  const guard = new UploadFeatureGuard();
  assert.throws(
    () => guard.canActivate({}),
    error => error && error.getStatus() === 404 && /Video uploads are not part/.test(error.message),
  );
});
