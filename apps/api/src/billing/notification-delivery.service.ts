import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerHealthService } from './worker-health.service';

@Injectable()
export class NotificationDeliveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationDeliveryService.name);
  private stopped = false;
  private running = false;
  private lastBacklogRefresh = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly health: WorkerHealthService,
  ) {}

  onModuleInit() {
    // Only the dedicated worker process drains the outbox; HTTP replicas never compete for jobs.
    if (process.env.NOTIFICATION_WORKER_ENABLED === 'true') void this.poll();
  }

  onModuleDestroy() {
    this.stopped = true;
    this.health.setPolling(false);
  }

  private async poll() {
    if (this.running || this.stopped) return;
    this.running = true;
    this.health.setPolling(true);
    try {
      while (!this.stopped) {
        this.health.recordPoll();
        try {
          const delivered = await this.deliverOne();
          if (Date.now() - this.lastBacklogRefresh >= 15_000) {
            await this.refreshBacklog();
            this.lastBacklogRefresh = Date.now();
          }
          this.health.recordPollSuccess();
          if (!delivered) await new Promise(resolve => setTimeout(resolve, 2500));
        } catch (error) {
          this.health.recordPollError();
          this.logger.error('Notification outbox poll failed; retrying shortly', error instanceof Error ? error.stack : String(error));
          await new Promise(resolve => setTimeout(resolve, 5000));
        }
      }
    } finally {
      this.running = false;
      this.health.setPolling(false);
    }
  }

  private async refreshBacklog(): Promise<void> {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('PENDING','FAILED') AND attempt_count < 6) AS pending_count,
        COUNT(*) FILTER (WHERE status='FAILED' AND attempt_count >= 6) AS terminal_failed_count,
        MIN(created_at) FILTER (WHERE status IN ('PENDING','FAILED') AND attempt_count < 6) AS oldest_pending_at
      FROM workspace_notifications
      WHERE channel='EMAIL'
    `);
    const row = rows[0] ?? {};
    this.health.recordBacklog(
      Number(row.pending_count ?? 0),
      Number(row.terminal_failed_count ?? 0),
      row.oldest_pending_at ? new Date(row.oldest_pending_at) : null,
    );
  }

  private async deliverOne(): Promise<boolean> {
    const claimed = await this.prisma.$transaction(async tx => {
      const rows = await tx.$queryRawUnsafe<any[]>(`
        SELECT n.id,n.user_id,n.subject,n.body,u.email
        FROM workspace_notifications n
        JOIN users u ON u.id=n.user_id
        WHERE n.channel='EMAIL' AND n.status IN ('PENDING','FAILED')
          AND n.next_attempt_at <= now() AND n.attempt_count < 6
          AND n.user_id IS NOT NULL
        ORDER BY n.created_at
        LIMIT 1 FOR UPDATE OF n SKIP LOCKED
      `);
      if (!rows.length) return null;
      const item = rows[0];
      await tx.$executeRawUnsafe(
        `UPDATE workspace_notifications SET status='PENDING',attempt_count=attempt_count+1,
           next_attempt_at=now() + interval '2 minutes'
         WHERE id=$1::uuid`, item.id,
      );
      return item;
    });
    if (!claimed) return false;

    try {
      const safeSubject = String(claimed.subject ?? 'A Hookd workspace update').slice(0, 180);
      const html = this.renderEmail(safeSubject, String(claimed.body ?? ''));
      await this.email.send(String(claimed.email), safeSubject, html, `workspace-notification/${claimed.id}`);
      await this.prisma.$executeRawUnsafe(
        `UPDATE workspace_notifications SET status='SENT',sent_at=now(),last_error=NULL
         WHERE id=$1::uuid`, claimed.id,
      );
      this.health.recordDelivered();
    } catch (error) {
      const message = (error instanceof Error ? error.message : 'Email delivery failed').slice(0, 1000);
      await this.prisma.$executeRawUnsafe(
        `UPDATE workspace_notifications
         SET status=CASE WHEN attempt_count >= 6 THEN 'FAILED' ELSE 'PENDING' END,
             next_attempt_at=now() + LEAST(interval '6 hours', interval '30 seconds' * power(2, GREATEST(attempt_count-1,0))),
             last_error=$2
         WHERE id=$1::uuid`, claimed.id, message,
      );
      this.health.recordDeliveryFailure();
      this.logger.warn(`Email notification ${claimed.id} delivery attempt failed`);
    }
    return true;
  }

  private renderEmail(subject: string, body: string): string {
    const escape = (value: string) => value.replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char] as string));
    return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#172033;line-height:1.6">
      <main style="max-width:600px;margin:32px auto;padding:24px">
        <p style="font-weight:700;color:#2563eb">Hookd</p>
        <h2>${escape(subject)}</h2>
        <p>${escape(body).replace(/\\n/g, '<br>')}</p>
        <hr><small>You received this message because of activity in your Hookd workspace.</small>
      </main></body></html>`;
  }
}
