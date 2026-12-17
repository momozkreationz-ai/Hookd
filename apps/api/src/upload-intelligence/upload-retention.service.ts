import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

const CLEANUP_INTERVAL_MS = 15 * 60 * 1000;
const BATCH_SIZE = 100;
const INCOMPLETE_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STALE_ANALYSIS_MAX_AGE_MS = 6 * 60 * 60 * 1000;

interface StoredFrame { storageKey?: unknown; }

@Injectable()
export class UploadRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(UploadRetentionService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  onModuleInit(): void {
    // The API process must never run maintenance; only the dedicated worker does.
    if (process.env.UPLOAD_WORKER_ENABLED !== 'true') return;
    void this.runCleanup();
    this.timer = setInterval(() => void this.runCleanup(), CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  async runCleanup(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      await this.expireAbandonedUploads(new Date(now.getTime() - INCOMPLETE_UPLOAD_MAX_AGE_MS), now);
      await this.expireSourceVideos(now);
      await this.expireDerivedFrames();
    } catch (error) {
      this.logger.error(`Retention sweep failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    } finally {
      this.running = false;
    }
  }

  private async expireAbandonedUploads(olderThan: Date, now: Date): Promise<void> {
    const rows = await this.prisma.uploadAnalysis.findMany({
      where: {
        status: { in: ['DRAFT', 'READY'] },
        uploadedAt: null,
        OR: [
          { assetStorageKey: null, createdAt: { lte: olderThan } },
          { assetStorageKey: { not: null }, assetExpiresAt: { lte: now } },
        ],
      },
      take: BATCH_SIZE,
      orderBy: { createdAt: 'asc' },
      select: { id: true, workspaceId: true, createdByUserId: true, assetStorageKey: true, multipartUploadId: true },
    });
    for (const row of rows) {
      if (row.multipartUploadId && row.assetStorageKey) {
        try { await this.storage.abortMultipartUpload(row.assetStorageKey, row.multipartUploadId); }
        catch (error) { this.logger.warn(`Could not abort abandoned multipart upload ${row.id}: ${error instanceof Error ? error.message : 'storage error'}`); continue; }
      }
      const claimed = await this.prisma.uploadAnalysis.updateMany({
        where: { id: row.id, status: { in: ['DRAFT', 'READY'] }, uploadedAt: null },
        data: { status: 'CANCELLED', failureCode: 'UPLOAD_EXPIRED', multipartUploadId: null, multipartPartSizeBytes: null },
      });
      if (claimed.count === 0) continue;
      let objectDeleted = false;
      if (row.assetStorageKey) {
        try {
          await this.storage.deletePrivateObject(row.assetStorageKey);
          objectDeleted = true;
          await this.prisma.uploadAnalysis.updateMany({
            where: { id: row.id, status: 'CANCELLED', assetStorageKey: row.assetStorageKey },
            data: { assetStorageKey: null, assetExpiresAt: null, multipartUploadId: null, multipartPartSizeBytes: null },
          });
        } catch (error) {
          // Keep the key and expiry metadata so the terminal-source sweep retries it.
          this.logger.warn(`Could not remove abandoned upload ${row.id}: ${error instanceof Error ? error.message : 'storage error'}`);
        }
      }
      await this.prisma.auditLog.create({ data: {
        workspaceId: row.workspaceId, actorUserId: row.createdByUserId,
        action: 'upload_analysis.abandoned_upload_expired', resource: 'upload_analysis',
        resourceId: row.id, metadata: { objectDeleted },
      } });
    }
  }

  private async expireSourceVideos(now: Date): Promise<void> {
    const rows = await this.prisma.uploadAnalysis.findMany({
      where: {
        assetStorageKey: { not: null },
        OR: [
          { status: { in: ['COMPLETED', 'FAILED', 'CANCELLED'] } },
          { status: { in: ['QUEUED', 'ANALYZING'] }, updatedAt: { lte: new Date(now.getTime() - STALE_ANALYSIS_MAX_AGE_MS) } },
        ],
      },
      take: BATCH_SIZE,
      orderBy: { createdAt: 'asc' },
      select: { id: true, workspaceId: true, createdByUserId: true, assetStorageKey: true, status: true },
    });
    for (const row of rows) {
      if (!row.assetStorageKey) continue;
      try {
        await this.storage.deletePrivateObject(row.assetStorageKey);
        await this.prisma.uploadAnalysis.updateMany({
          where: {
            id: row.id, assetStorageKey: row.assetStorageKey,
            ...(['QUEUED', 'ANALYZING'].includes(row.status)
              ? { status: row.status, updatedAt: { lte: new Date(now.getTime() - STALE_ANALYSIS_MAX_AGE_MS) } }
              : { status: { in: ['COMPLETED', 'FAILED', 'CANCELLED'] } }),
          },
          data: {
            assetStorageKey: null, assetExpiresAt: null,
            ...(['QUEUED', 'ANALYZING'].includes(row.status) ? { status: 'FAILED', failureCode: 'ANALYSIS_WORKER_STALE' } : {}),
          },
        });
        await this.prisma.auditLog.create({ data: {
          workspaceId: row.workspaceId, actorUserId: row.createdByUserId,
          action: 'upload_analysis.source_video_expired', resource: 'upload_analysis',
          resourceId: row.id, metadata: { deleted: true },
        } });
      } catch (error) {
        this.logger.warn(`Could not expire source video for ${row.id}: ${error instanceof Error ? error.message : 'storage error'}`);
      }
    }
  }

  private async expireDerivedFrames(): Promise<void> {
    const rows = await this.prisma.uploadAnalysis.findMany({
      where: { visualFrames: { not: Prisma.DbNull } },
      take: BATCH_SIZE,
      orderBy: { derivedAssetsExpiresAt: 'asc' },
      select: { id: true, workspaceId: true, createdByUserId: true, visualFrames: true },
    });
    for (const row of rows) {
      const frames = Array.isArray(row.visualFrames) ? row.visualFrames as StoredFrame[] : [];
      const keys = frames.map(frame => frame.storageKey).filter((key): key is string =>
        typeof key === 'string' && key.startsWith(`workspaces/${row.workspaceId}/upload-analyses/${row.id}/visual-frames/`),
      );
      let failed = false;
      for (const key of keys) {
        try {
          await this.storage.deletePrivateObject(key);
        } catch (error) {
          failed = true;
          this.logger.warn(`Could not expire derived frame for ${row.id}: ${error instanceof Error ? error.message : 'storage error'}`);
          break;
        }
      }
      if (failed) continue;
      await this.prisma.uploadAnalysis.updateMany({
        where: { id: row.id, visualFrames: { not: Prisma.DbNull } },
        data: { visualFrames: Prisma.DbNull, derivedAssetsExpiresAt: null },
      });
      await this.prisma.auditLog.create({ data: {
        workspaceId: row.workspaceId, actorUserId: row.createdByUserId,
        action: 'upload_analysis.derived_frames_expired', resource: 'upload_analysis',
        resourceId: row.id, metadata: { deletedFrameCount: keys.length },
      } });
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    // Do not terminate an in-flight storage deletion during graceful shutdown.
    while (this.running) await new Promise(resolve => setTimeout(resolve, 50));
  }
}
