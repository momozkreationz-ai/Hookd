import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Queue, Worker } from 'bullmq';
import { google } from 'googleapis';
import { PrismaService } from '../prisma/prisma.service';

const QUEUE_NAME = 'upload-outcome-tracking';
const BATCH_SIZE = 100;
const MAX_VIDEO_IDS_PER_REQUEST = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class UploadOutcomeTrackingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(UploadOutcomeTrackingService.name);
  private queue?: Queue;
  private worker?: Worker;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.UPLOAD_WORKER_ENABLED !== 'true') return;
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
      this.logger.warn('Automatic YouTube outcome tracking is disabled because YOUTUBE_API_KEY is not configured');
      return;
    }
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) throw new Error('REDIS_URL is required for automatic outcome tracking');
    const parsed = new URL(redisUrl);
    const connection = {
      host: parsed.hostname, port: Number(parsed.port || 6379),
      username: parsed.username || undefined, password: parsed.password || undefined,
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      ...(parsed.pathname.length > 1 ? { db: Number(parsed.pathname.slice(1)) } : {}),
      maxRetriesPerRequest: null,
    };
    this.queue = new Queue(QUEUE_NAME, { connection, defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: 10, removeOnFail: 100 } });
    this.worker = new Worker(QUEUE_NAME, async () => this.captureDueSnapshots(), { connection, concurrency: 1 });
    this.worker.on('failed', (_job, error) => this.logger.error(`Outcome snapshot job failed: ${error.message}`));
    const intervalHours = Math.min(168, Math.max(6, Number.parseInt(process.env.YOUTUBE_OUTCOME_TRACKING_INTERVAL_HOURS || '24', 10) || 24));
    void this.queue.upsertJobScheduler(
      'capture-linked-video-outcomes',
      { every: intervalHours * 60 * 60 * 1000 },
      {
        name: 'capture-linked-video-outcomes',
        data: {},
        opts: { removeOnComplete: 10, removeOnFail: 100 },
      },
    ).catch(error => this.logger.error(`Could not schedule outcome tracking: ${error instanceof Error ? error.message : 'unknown error'}`));
    void this.queue.add('capture-linked-video-outcomes', {}, {
      jobId: `initial-outcome-snapshot-${Date.now()}`, removeOnComplete: true,
    }).catch(error => this.logger.error(`Could not queue initial outcome tracking: ${error instanceof Error ? error.message : 'unknown error'}`));
  }

  private youtubeClient() {
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) throw new Error('YOUTUBE_API_KEY is not configured');
    return google.youtube({ version: 'v3', auth: apiKey });
  }

  async captureDueSnapshots(): Promise<{ captured: number; checked: number }> {
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) return { captured: 0, checked: 0 };
    const youtube = this.youtubeClient();
    const cutoff = new Date(Date.now() - DAY_MS);
    let cursor: string | undefined;
    let captured = 0;
    let checked = 0;
    while (true) {
      const rows = await this.prisma.uploadAnalysis.findMany({
        where: {
          status: 'COMPLETED',
          publishedVideoId: { not: null },
          ...(cursor ? { id: { gt: cursor } } : {}),
          OR: [{ outcomeCapturedAt: null }, { outcomeCapturedAt: { lte: cutoff } }],
        },
        take: BATCH_SIZE,

        orderBy: { id: 'asc' },
      });
      const lastRow = rows.at(-1);
      if (!lastRow) break;
      cursor = lastRow.id;
      checked += rows.length;
      for (let offset = 0; offset < rows.length; offset += MAX_VIDEO_IDS_PER_REQUEST) {
        const batch = rows.slice(offset, offset + MAX_VIDEO_IDS_PER_REQUEST);
        const ids = batch.map(row => row.publishedVideoId).filter((id): id is string => Boolean(id));
        if (!ids.length) continue;
        const response = await youtube.videos.list({ part: ['statistics'], id: ids, maxResults: MAX_VIDEO_IDS_PER_REQUEST });
        const statsById = new Map((response.data.items ?? []).filter(video => Boolean(video.id)).map(video => [video.id!, video.statistics]));
        for (const row of batch) {
          if (!row.publishedVideoId) continue;
          const stats = statsById.get(row.publishedVideoId);
          if (!stats) continue;
          if (row.outcomeCapturedAt && row.outcomeCapturedAt > cutoff) continue;
          const capturedAt = new Date();
          const snapshot = {
            capturedAt: capturedAt.toISOString(),
            source: 'YouTube Data API v3 public video statistics',
            captureMode: 'AUTOMATIC_DAILY',
            views: Number(stats.viewCount ?? 0),
            likes: stats.likeCount == null ? null : Number(stats.likeCount),
            comments: stats.commentCount == null ? null : Number(stats.commentCount),
          };
          const previous = Array.isArray(row.outcomeSnapshots) ? row.outcomeSnapshots : [];
          const updated = await this.prisma.uploadAnalysis.updateMany({
            where: { id: row.id, outcomeCapturedAt: row.outcomeCapturedAt },
            data: {
              outcomeSnapshots: [...previous.slice(-364), snapshot] as Prisma.InputJsonValue,
              outcomeCapturedAt: capturedAt,
            },
          });
          if (updated.count !== 1) continue;
          captured += 1;
          await this.prisma.auditLog.create({
            data: {
              workspaceId: row.workspaceId,
              actorUserId: row.createdByUserId,
              action: 'upload_analysis.outcome_snapshot_captured',
              resource: 'upload_analysis',
              resourceId: row.id,
              metadata: { publishedVideoId: row.publishedVideoId, captureMode: 'AUTOMATIC_DAILY', source: snapshot.source },
            },
          });
        }
      }
      if (rows.length < BATCH_SIZE) break;
    }
    this.logger.log(`Automatic YouTube outcome tracking checked ${checked} linked analyses and captured ${captured} snapshots`);
    return { captured, checked };
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
