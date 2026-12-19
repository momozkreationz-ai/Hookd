import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createServer, Server } from 'node:http';

export interface WorkerHealthSnapshot {
  status: 'starting' | 'ok' | 'degraded' | 'stopped' | 'disabled';
  worker: 'notification-outbox';
  startedAt: string | null;
  lastPollAt: string | null;
  lastSuccessfulPollAt: string | null;
  secondsSinceLastSuccess: number | null;
  consecutivePollErrors: number;
  pendingOutboxCount: number;
  terminalFailedCount: number;
  oldestPendingAt: string | null;
  deliveredCount: number;
  deliveryFailureCount: number;
}

@Injectable()
export class WorkerHealthService implements OnModuleInit, OnModuleDestroy {
  private server?: Server;
  private startedAt: Date | null = null;
  private lastPollAt: Date | null = null;
  private lastSuccessfulPollAt: Date | null = null;
  private oldestPendingAt: Date | null = null;
  private polling = false;
  private stopped = false;
  private consecutivePollErrors = 0;
  private pendingOutboxCount = 0;
  private terminalFailedCount = 0;
  private deliveredCount = 0;
  private deliveryFailureCount = 0;

  onModuleInit(): void {
    if (process.env.NOTIFICATION_WORKER_ENABLED !== 'true') return;
    this.startedAt = new Date();
    this.stopped = false;
    const port = Number(process.env.WORKER_HEALTH_PORT || 3102);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('WORKER_HEALTH_PORT must be a valid TCP port');
    }
    this.server = createServer((request, response) => {
      if (request.method === 'GET' && request.url === '/health/live') {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ status: 'alive', worker: 'notification-outbox' }));
        return;
      }
      if (request.method === 'GET' && request.url === '/health/ready') {
        const snapshot = this.getSnapshot();
        response.writeHead(snapshot.status === 'ok' ? 200 : 503, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(snapshot));
        return;
      }
      if (request.method === 'GET' && request.url === '/metrics') {
        response.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' });
        response.end(this.renderMetrics());
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'not_found' }));
    });
    this.server.listen(port, '0.0.0.0');
  }

  setPolling(active: boolean): void { this.polling = active; }
  recordPoll(): void { this.lastPollAt = new Date(); }
  recordPollSuccess(): void {
    this.lastSuccessfulPollAt = new Date();
    this.consecutivePollErrors = 0;
  }
  recordPollError(): void { this.consecutivePollErrors += 1; }
  recordDelivered(): void { this.deliveredCount += 1; }
  recordDeliveryFailure(): void { this.deliveryFailureCount += 1; }

  recordBacklog(pending: number, terminalFailed: number, oldestPendingAt: Date | null): void {
    this.pendingOutboxCount = Math.max(0, pending);
    this.terminalFailedCount = Math.max(0, terminalFailed);
    this.oldestPendingAt = oldestPendingAt;
  }

  getSnapshot(): WorkerHealthSnapshot {
    const secondsSinceLastSuccess = this.lastSuccessfulPollAt
      ? Math.max(0, Math.floor((Date.now() - this.lastSuccessfulPollAt.getTime()) / 1000))
      : null;
    let status: WorkerHealthSnapshot['status'] = 'starting';
    if (!this.startedAt) status = 'disabled';
    else if (this.stopped) status = 'stopped';
    else if (this.polling && secondsSinceLastSuccess !== null && secondsSinceLastSuccess <= 30 && this.consecutivePollErrors < 3) status = 'ok';
    else if (this.lastSuccessfulPollAt || this.consecutivePollErrors > 0) status = 'degraded';

    return {
      status,
      worker: 'notification-outbox',
      startedAt: this.startedAt?.toISOString() ?? null,
      lastPollAt: this.lastPollAt?.toISOString() ?? null,
      lastSuccessfulPollAt: this.lastSuccessfulPollAt?.toISOString() ?? null,
      secondsSinceLastSuccess,
      consecutivePollErrors: this.consecutivePollErrors,
      pendingOutboxCount: this.pendingOutboxCount,
      terminalFailedCount: this.terminalFailedCount,
      oldestPendingAt: this.oldestPendingAt?.toISOString() ?? null,
      deliveredCount: this.deliveredCount,
      deliveryFailureCount: this.deliveryFailureCount,
    };
  }

  private renderMetrics(): string {
    const state = this.getSnapshot();
    const lastSuccessTimestamp = this.lastSuccessfulPollAt ? Math.floor(this.lastSuccessfulPollAt.getTime() / 1000) : 0;
    const oldestPendingTimestamp = state.oldestPendingAt ? Math.floor(new Date(state.oldestPendingAt).getTime() / 1000) : 0;
    return [
      '# HELP hookd_worker_up Whether the notification worker is actively polling.',
      '# TYPE hookd_worker_up gauge',
      `hookd_worker_up ${state.status === 'ok' ? 1 : 0}`,
      '# HELP hookd_worker_consecutive_poll_errors Consecutive notification outbox polling errors.',
      '# TYPE hookd_worker_consecutive_poll_errors gauge',
      `hookd_worker_consecutive_poll_errors ${state.consecutivePollErrors}`,
      '# HELP hookd_worker_last_success_timestamp_seconds Unix timestamp of the last successful outbox poll.',
      '# TYPE hookd_worker_last_success_timestamp_seconds gauge',
      `hookd_worker_last_success_timestamp_seconds ${lastSuccessTimestamp}`,
      '# HELP hookd_notification_outbox_pending Email notifications awaiting delivery.',
      '# TYPE hookd_notification_outbox_pending gauge',
      `hookd_notification_outbox_pending ${state.pendingOutboxCount}`,
      '# HELP hookd_notification_outbox_oldest_pending_timestamp_seconds Unix timestamp of the oldest pending email notification, or zero when empty.',
      '# TYPE hookd_notification_outbox_oldest_pending_timestamp_seconds gauge',
      `hookd_notification_outbox_oldest_pending_timestamp_seconds ${oldestPendingTimestamp}`,
      '# HELP hookd_notification_outbox_terminal_failed Notifications that exhausted delivery attempts.',
      '# TYPE hookd_notification_outbox_terminal_failed gauge',
      `hookd_notification_outbox_terminal_failed ${state.terminalFailedCount}`,
      '# HELP hookd_notification_delivery_total Successful email deliveries.',
      '# TYPE hookd_notification_delivery_total counter',
      `hookd_notification_delivery_total ${state.deliveredCount}`,
      '# HELP hookd_notification_delivery_failures_total Failed email delivery attempts.',
      '# TYPE hookd_notification_delivery_failures_total counter',
      `hookd_notification_delivery_failures_total ${state.deliveryFailureCount}`,
      '',
    ].join('\n');
  }

  onModuleDestroy(): void {
    this.stopped = true;
    this.polling = false;
    this.server?.close();
  }
}
