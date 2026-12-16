const test = require('node:test');
const assert = require('node:assert/strict');
const { YouTubeService } = require('../dist/youtube/youtube.service.js');
const { google } = require('googleapis');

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
      credential: { id: 'credential-1', revokedAt: null, scopes: ['https://www.googleapis.com/auth/yt-analytics.readonly', 'https://www.googleapis.com/auth/youtube.readonly'] },
    }).audienceInsights('user-1', 'workspace-1', 30),
    error => error.getStatus() === 503 && /OAuth is not configured/i.test(error.message),
  );
});

test('audience analytics rejects a YouTube Analytics scope without the reports.query YouTube read-only scope', async () => {
  const result = await service({
    credential: { id: 'credential-1', revokedAt: null, scopes: ['https://www.googleapis.com/auth/yt-analytics.readonly'] },
  }).audienceInsights('user-1', 'workspace-1', 30);
  assert.equal(result.status, 'PERMISSION_REQUIRED');
  assert.equal(result.ageAndGender, null);
  assert.ok(result.missingScopes.includes('https://www.googleapis.com/auth/youtube.readonly'));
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


test('audience analytics parses provider demographic and geography rows with provenance', async () => {
  const instance = service({ credential: {
    id: 'credential-1', revokedAt: null,
    scopes: ['https://www.googleapis.com/auth/yt-analytics.readonly', 'https://www.googleapis.com/auth/youtube.readonly'],
  } });
  instance.authorizedClient = async () => ({ client: {} });
  const original = google.youtubeAnalytics;
  const requests = [];
  google.youtubeAnalytics = () => ({ reports: { query: async args => {
    requests.push(args);
    if (args.dimensions === 'ageGroup,gender') return { data: {
      columnHeaders: [{ name: 'ageGroup' }, { name: 'gender' }, { name: 'viewerPercentage' }],
      rows: [['age18-24', 'female', 23.4]],
    } };
    return { data: {
      columnHeaders: [{ name: 'country' }, { name: 'views' }],
      rows: [['UG', 1250]],
    } };
  } } });
  try {
    const result = await instance.audienceInsights('user-1', 'workspace-1', 30);
    assert.equal(result.status, 'AVAILABLE');
    assert.deepEqual(result.ageAndGender, [{ ageGroup: 'age18-24', gender: 'female', viewerPercentage: 23.4 }]);
    assert.deepEqual(result.viewsByCountry, [{ countryCode: 'UG', views: 1250 }]);
    assert.equal(requests.length, 2);
    assert.ok(requests.every(request => request.ids === 'channel==MINE' && request.startDate && request.endDate));
    assert.equal(result.provenance.source, 'YouTube Analytics API v2');
  } finally { google.youtubeAnalytics = original; }
});

test('earnings analytics parses daily estimated revenue without representing it as payout', async () => {
  const instance = service({ credential: {
    id: 'credential-1', revokedAt: null,
    scopes: ['https://www.googleapis.com/auth/yt-analytics-monetary.readonly', 'https://www.googleapis.com/auth/youtube.readonly'],
  } });
  instance.authorizedClient = async () => ({ client: {} });
  const original = google.youtubeAnalytics;
  let query;
  google.youtubeAnalytics = () => ({ reports: { query: async args => {
    query = args;
    return { data: {
      columnHeaders: [{ name: 'day' }, { name: 'estimatedRevenue' }],
      rows: [['2026-12-14', 12.75], ['2026-12-15', 7.25]],
    } };
  } } });
  try {
    const result = await instance.earningsInsights('user-1', 'workspace-1', 7, 'USD');
    assert.equal(result.status, 'AVAILABLE');
    assert.equal(result.totalEstimatedRevenue, 20);
    assert.equal(result.currency, 'USD');
    assert.equal(result.confirmedPayout, null);
    assert.equal(result.perVideo, null);
    assert.equal(query.metrics, 'estimatedRevenue');
    assert.equal(query.currency, 'USD');
  } finally { google.youtubeAnalytics = original; }
});
