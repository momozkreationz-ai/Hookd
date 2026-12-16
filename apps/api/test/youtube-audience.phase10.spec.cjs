const test = require('node:test');
const assert = require('node:assert/strict');
const { YouTubeService } = require('../dist/youtube/youtube.service.js');

function service({ membership = { role: 'OWNER', workspace: { status: 'ACTIVE' } }, credential = null } = {}) {
  return new YouTubeService({
    workspaceMembership: { findUnique: async () => membership },
    youTubeCredential: { findUnique: async () => credential },
  });
}

test('audience analytics reports not connected without fabricating audience data', async () => {
  const result = await service().audienceInsights('user-1', 'workspace-1', 30);
  assert.equal(result.status, 'NOT_CONNECTED');
  assert.equal(result.ageAndGender, null);
  assert.equal(result.viewsByCountry, null);
});

test('audience analytics accepts the YouTube Analytics read-only scope', async () => {
  await assert.rejects(
    () => service({
      credential: { id: 'credential-1', revokedAt: null, scopes: ['https://www.googleapis.com/auth/yt-analytics.readonly'] },
    }).audienceInsights('user-1', 'workspace-1', 30),
    error => error.getStatus() === 503 && /OAuth is not configured/i.test(error.message),
  );
});

test('audience analytics rejects a YouTube Data API scope without Analytics permission', async () => {
  const result = await service({
    credential: { id: 'credential-1', revokedAt: null, scopes: ['https://www.googleapis.com/auth/youtube.readonly'] },
  }).audienceInsights('user-1', 'workspace-1', 30);
  assert.equal(result.status, 'PERMISSION_REQUIRED');
  assert.equal(result.ageAndGender, null);
});

test('audience analytics preserves workspace isolation and permits read-only workspace members', async () => {
  await assert.rejects(
    () => service({ membership: null }).audienceInsights('user-1', 'workspace-2', 30),
    error => error.getStatus() === 404,
  );
  const viewer = service({ membership: { role: 'VIEWER', workspace: { status: 'ACTIVE' } } });
  const result = await viewer.audienceInsights('viewer-1', 'workspace-1', 30);
  assert.equal(result.status, 'NOT_CONNECTED');
});

test('audience analytics accepts only supported reporting windows', async () => {
  await assert.rejects(
    () => service().audienceInsights('user-1', 'workspace-1', 14),
    error => error.getStatus() === 400,
  );
});

test('earnings analytics reports not connected without inventing revenue', async () => {
  const result = await service().earningsInsights('user-1', 'workspace-1', 30);
  assert.equal(result.status, 'NOT_CONNECTED');
  assert.equal(result.totalEstimatedRevenue, null);
  assert.equal(result.daily, null);
});

test('earnings analytics requires optional monetary permission without prompting for it', async () => {
  const result = await service({
    credential: {
      id: 'credential-1', revokedAt: null,
      scopes: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'],
    },
  }).earningsInsights('user-1', 'workspace-1', 30);
  assert.equal(result.status, 'PERMISSION_REQUIRED');
  assert.equal(result.totalEstimatedRevenue, null);
  assert.equal(result.daily, null);
  assert.match(result.message, /has not requested/i);
});

test('earnings analytics is workspace scoped and accepts only supported windows', async () => {
  await assert.rejects(
    () => service({ membership: null }).earningsInsights('user-1', 'workspace-2', 30),
    error => error.getStatus() === 404,
  );
  await assert.rejects(
    () => service().earningsInsights('user-1', 'workspace-1', 14),
    error => error.getStatus() === 400,
  );
});

test('earnings analytics rejects unsupported currency codes', async () => {
  await assert.rejects(() => service().earningsInsights('user-1', 'workspace-1', 30, 'ABC'), error => error.getStatus() === 400);
});
