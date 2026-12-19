const test = require('node:test');
const assert = require('node:assert/strict');
const { WorkerHealthService } = require('../dist/billing/worker-health.service');

test('worker health stays in starting state until a successful outbox poll', () => {
  const health = new WorkerHealthService();
  health.startedAt = new Date();
  health.setPolling(true);
  assert.equal(health.getSnapshot().status, 'starting');
  health.recordPoll();
  health.recordPollSuccess();
  assert.equal(health.getSnapshot().status, 'ok');
});

test('worker health becomes degraded after repeated poll failures', () => {
  const health = new WorkerHealthService();
  health.startedAt = new Date();
  health.setPolling(true);
  health.recordPoll();
  health.recordPollSuccess();
  health.recordPollError();
  health.recordPollError();
  health.recordPollError();
  assert.equal(health.getSnapshot().status, 'degraded');
  assert.equal(health.getSnapshot().consecutivePollErrors, 3);
});

test('worker health exposes backlog and delivery counters without customer payloads', () => {
  const health = new WorkerHealthService();
  health.startedAt = new Date();
  health.setPolling(true);
  health.recordPollSuccess();
  health.recordBacklog(7, 2, new Date('2026-12-19T04:00:00.000Z'));
  health.recordDelivered();
  health.recordDeliveryFailure();
  const snapshot = health.getSnapshot();
  assert.equal(snapshot.pendingOutboxCount, 7);
  assert.equal(snapshot.terminalFailedCount, 2);
  assert.equal(snapshot.deliveredCount, 1);
  assert.equal(snapshot.deliveryFailureCount, 1);
  assert.equal(JSON.stringify(snapshot).includes('customer@example.com'), false);
});

test('worker health metrics include backlog and failure series', () => {
  const health = new WorkerHealthService();
  health.startedAt = new Date();
  health.setPolling(true);
  health.recordPollSuccess();
  health.recordBacklog(3, 1, new Date('2026-12-19T04:00:00.000Z'));
  health.recordDeliveryFailure();
  const metrics = health.renderMetrics();
  assert.match(metrics, /hookd_notification_outbox_pending 3/);
  assert.match(metrics, /hookd_worker_last_success_timestamp_seconds [1-9][0-9]*/);
  assert.match(metrics, /hookd_notification_outbox_oldest_pending_timestamp_seconds [1-9][0-9]*/);
  assert.match(metrics, /hookd_notification_outbox_terminal_failed 1/);
  assert.match(metrics, /hookd_notification_delivery_failures_total 1/);
});

test('worker health reports zero oldest-pending timestamp when the outbox is empty', () => {
  const health = new WorkerHealthService();
  health.startedAt = new Date();
  health.setPolling(true);
  health.recordPollSuccess();
  health.recordBacklog(0, 0, null);
  assert.match(health.renderMetrics(), /hookd_notification_outbox_oldest_pending_timestamp_seconds 0/);
});

test('worker health becomes degraded when the successful-poll heartbeat is stale', () => {
  const health = new WorkerHealthService();
  health.startedAt = new Date();
  health.setPolling(true);
  health.recordPollSuccess();
  health.lastSuccessfulPollAt = new Date(Date.now() - 31_000);
  assert.equal(health.getSnapshot().status, 'degraded');
  assert.ok(health.getSnapshot().secondsSinceLastSuccess >= 31);
});
