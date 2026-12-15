const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeMetricSnapshot } = require('../dist/platforms/platform-normalization.js');

test('normalizes available metrics while retaining provenance', () => {
  const snapshot = normalizeMetricSnapshot('TIKTOK', { VIEWS: 1200, LIKES: 85 }, {
    capturedAt: new Date('2026-12-16T10:00:00.000Z'), sourceVersion: 'display-api-v1',
  });
  assert.equal(snapshot.metrics.VIEWS.value, 1200);
  assert.equal(snapshot.metrics.VIEWS.available, true);
  assert.equal(snapshot.metrics.LIKES.value, 85);
  assert.equal(snapshot.metrics.COMMENTS.value, null);
  assert.equal(snapshot.metrics.COMMENTS.available, false);
  assert.equal(snapshot.metrics.COMMENTS.unavailableReason, 'NOT_RETURNED_BY_SOURCE');
  assert.equal(snapshot.provenance.source, 'TIKTOK');
  assert.equal(snapshot.provenance.sourceVersion, 'display-api-v1');
});

test('does not turn denied, negative, non-finite, or absent values into zero', () => {
  const snapshot = normalizeMetricSnapshot('INSTAGRAM', {
    VIEWS: 0, LIKES: -1, COMMENTS: Number.NaN, SHARES: 4,
  }, { permissionDenied: ['SHARES'] });
  assert.deepEqual(snapshot.metrics.VIEWS, { value: 0, available: true });
  assert.equal(snapshot.metrics.LIKES.value, null);
  assert.equal(snapshot.metrics.LIKES.unavailableReason, 'INVALID_SOURCE_VALUE');
  assert.equal(snapshot.metrics.COMMENTS.value, null);
  assert.equal(snapshot.metrics.SHARES.value, null);
  assert.equal(snapshot.metrics.SHARES.unavailableReason, 'NOT_GRANTED_BY_PERMISSION');
  assert.equal(snapshot.metrics.SAVES.value, null);
});
