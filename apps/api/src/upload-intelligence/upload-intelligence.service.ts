import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { google } from 'googleapis';
import { UploadFindingFeedbackDto } from './dto/upload-finding-feedback.dto';
import { RecordUploadOutcomeDto } from './dto/record-upload-outcome.dto';
import { AnalysisQueueService } from '../analysis-queue/analysis-queue.service';
import { StorageService } from '../storage/storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService } from '../billing/billing.service';
import { CreateUploadAnalysisDto } from './dto/create-upload-analysis.dto';
import { MultipartPartsDto } from './dto/multipart-parts.dto';
import { MAX_MULTIPART_PARTS, MULTIPART_PART_SIZE_BYTES, multipartPartCount } from '../storage/storage.service';

const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska']);

@Injectable()
export class UploadIntelligenceService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly queue: AnalysisQueueService, private readonly billing: BillingService) {}

  private async membership(userId: string, workspaceId: string) {
    const member = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true, workspace: { select: { status: true } } },
    });
    if (!member || member.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (!['OWNER', 'ADMIN', 'EDITOR'].includes(member.role)) throw new ForbiddenException('Editor access is required');
    return member;
  }

  private async readMembership(userId: string, workspaceId: string) {
    const member = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true, workspace: { select: { status: true } } },
    });
    if (!member || member.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    return member;
  }

  async createDraft(userId: string, workspaceId: string, dto: CreateUploadAnalysisDto) {
    await this.membership(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'uploadIntelligence');
    await this.billing.assertUsageLimit(userId, workspaceId, 'upload.analysis_created');
    if (dto.consentToAnalysis !== true) throw new BadRequestException('Explicit consent is required before creating an analysis');
    if (!ALLOWED_VIDEO_TYPES.has(dto.mimeType.toLowerCase())) throw new BadRequestException('Unsupported video format');
    if (dto.fileSizeBytes > MAX_VIDEO_BYTES) throw new BadRequestException('Video exceeds the 2 GB analysis limit');
    const row = await this.prisma.uploadAnalysis.create({
      data: {
        workspaceId, createdByUserId: userId, title: dto.title.trim(),
        description: dto.description?.trim(), tags: [...new Set(dto.tags.map(tag => tag.trim()).filter(Boolean))],
        fileName: dto.fileName.trim(), mimeType: dto.mimeType.toLowerCase(), fileSizeBytes: BigInt(dto.fileSizeBytes),
        durationSeconds: dto.durationSeconds, consentAt: new Date(), aiConsentAt: dto.consentToAiAnalysis === true ? new Date() : null,
      },
      select: { id: true, status: true, title: true, fileName: true, mimeType: true, fileSizeBytes: true, consentAt: true, createdAt: true },
    });
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.draft_created', resource: 'upload_analysis',
      resourceId: row.id, metadata: { mimeType: row.mimeType, fileSizeBytes: dto.fileSizeBytes, consentRecorded: true, aiConsentRecorded: dto.consentToAiAnalysis === true },
    } });
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    await this.billing.recordUsage({
      workspaceId, metric: 'upload.analysis_created', quantity: 1, source: 'upload_intelligence',
      idempotencyKey: `upload-analysis:${row.id}:created`, periodStart, periodEnd,
      metadata: { analysisId: row.id, mimeType: row.mimeType, fileSizeBytes: dto.fileSizeBytes },
    });

    return { ...row, fileSizeBytes: row.fileSizeBytes.toString(), nextStep: 'Request a short-lived upload URL, transfer the selected video to private storage, then confirm the upload.' };
  }



  async createMultipartUpload(userId: string, workspaceId: string, analysisId: string) {
    await this.membership(userId, workspaceId);
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (!['DRAFT', 'READY'].includes(row.status) || row.uploadedAt) throw new BadRequestException('This analysis is not accepting another upload');
    const partSizeBytes = row.multipartPartSizeBytes ?? MULTIPART_PART_SIZE_BYTES;
    const totalParts = multipartPartCount(Number(row.fileSizeBytes), partSizeBytes);
    if (totalParts < 1 || totalParts > MAX_MULTIPART_PARTS) throw new BadRequestException('Video requires an unsupported number of multipart upload parts');
    if (row.multipartUploadId && row.assetStorageKey) {
      return { analysisId, partSizeBytes, totalParts, resumed: true };
    }
    const extension = row.fileName.includes('.') ? row.fileName.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) : 'video';
    const key = row.assetStorageKey ?? `workspaces/${workspaceId}/upload-analyses/${analysisId}/${randomUUID()}.${extension || 'video'}`;
    const uploadId = await this.storage.createMultipartUpload(key, row.mimeType);
    const saved = await this.prisma.uploadAnalysis.updateMany({
      where: { id: row.id, status: { in: ['DRAFT', 'READY'] }, uploadedAt: null, multipartUploadId: null },
      data: {
        assetStorageKey: key, multipartUploadId: uploadId, multipartPartSizeBytes: partSizeBytes,
        assetExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), status: 'READY',
      },
    });
    if (saved.count !== 1) {
      await this.storage.abortMultipartUpload(key, uploadId).catch(() => undefined);
      const latest = await this.prisma.uploadAnalysis.findFirst({ where: { id: row.id, workspaceId } });
      if (latest?.multipartUploadId) return { analysisId, partSizeBytes: latest.multipartPartSizeBytes ?? partSizeBytes, totalParts, resumed: true };
      throw new BadRequestException('This analysis is no longer accepting an upload');
    }
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.multipart_started', resource: 'upload_analysis',
      resourceId: row.id, metadata: { partSizeBytes, totalParts, fileSizeBytes: row.fileSizeBytes.toString() },
    } });
    return { analysisId, partSizeBytes, totalParts, resumed: false };
  }

  async createMultipartPartUrls(userId: string, workspaceId: string, analysisId: string, dto: MultipartPartsDto) {
    await this.membership(userId, workspaceId);
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (row.status !== 'READY' || row.uploadedAt || !row.assetStorageKey || !row.multipartUploadId) {
      throw new BadRequestException('No active multipart upload is awaiting parts');
    }
    const partSizeBytes = row.multipartPartSizeBytes ?? MULTIPART_PART_SIZE_BYTES;
    const totalParts = multipartPartCount(Number(row.fileSizeBytes), partSizeBytes);
    const requested = [...new Set(dto.partNumbers)];
    if (requested.some(number => number > totalParts)) throw new BadRequestException('A requested part number exceeds the authorized video size');
    let uploaded: Array<{ partNumber: number; etag: string; size: number }>;
    try {
      uploaded = await this.storage.listMultipartParts(row.assetStorageKey, row.multipartUploadId);
    } catch {
      // Recover if object storage completed the upload but the API lost the completion response.
      const existing = await this.storage.headObject(row.assetStorageKey).catch(() => null);
      if (existing?.contentLength === Number(row.fileSizeBytes) && existing.contentType === row.mimeType) {
        const retentionHours = Math.min(720, Math.max(1, Number.parseInt(process.env.UPLOAD_SOURCE_VIDEO_RETENTION_HOURS || '24', 10) || 24));
        await this.prisma.uploadAnalysis.updateMany({
          where: { id: row.id, status: 'READY', uploadedAt: null, multipartUploadId: row.multipartUploadId },
          data: { uploadedAt: new Date(), assetExpiresAt: new Date(Date.now() + retentionHours * 60 * 60 * 1000), multipartUploadId: null, multipartPartSizeBytes: null },
        });
        return { analysisId, partSizeBytes, totalParts, uploadedParts: [], parts: [], completed: true };
      }
      throw new BadRequestException('Multipart upload session is no longer available. Start a new analysis to upload again.');
    }
    const uploadedByNumber = new Map(uploaded.map(part => [part.partNumber, part]));
    const missing = requested.filter(number => !uploadedByNumber.has(number));
    const parts = await Promise.all(missing.map(async partNumber => ({
      partNumber,
      uploadUrl: (await this.storage.createMultipartPartUrl(row.assetStorageKey!, row.multipartUploadId!, partNumber)).url,
    })));
    return {
      analysisId, partSizeBytes, totalParts,
      uploadedParts: uploaded.filter(part => requested.includes(part.partNumber)).map(part => ({ partNumber: part.partNumber, size: part.size })),
      parts,
    };
  }

  async createUploadUrl(userId: string, workspaceId: string, analysisId: string) {
    await this.membership(userId, workspaceId);
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (!['DRAFT', 'READY'].includes(row.status) || row.uploadedAt) throw new BadRequestException('This analysis is not accepting another upload');
    const extension = row.fileName.includes('.') ? row.fileName.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) : 'video';
    const key = row.assetStorageKey ?? `workspaces/${workspaceId}/upload-analyses/${analysisId}/${randomUUID()}.${extension || 'video'}`;
    const signed = await this.storage.createPutUrl({ key, mimeType: row.mimeType, fileSizeBytes: Number(row.fileSizeBytes) });
    const authorized = await this.prisma.uploadAnalysis.updateMany({
      where: { id: row.id, status: { in: ['DRAFT', 'READY'] }, uploadedAt: null },
      data: { assetStorageKey: key, assetExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), status: 'READY' },
    });
    if (authorized.count === 0) throw new BadRequestException('This analysis is no longer accepting an upload');
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.upload_authorized', resource: 'upload_analysis',
      resourceId: row.id, metadata: { expiresInSeconds: signed.expiresIn, contentType: row.mimeType, fileSizeBytes: row.fileSizeBytes.toString() },
    } });
    return { uploadUrl: signed.url, method: 'PUT', headers: { 'Content-Type': row.mimeType }, expiresInSeconds: signed.expiresIn, analysisId: row.id };
  }

  async completeUpload(userId: string, workspaceId: string, analysisId: string) {
    await this.membership(userId, workspaceId);
    await this.billing.assertFeature(userId, workspaceId, 'uploadIntelligence');
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (row.status === 'COMPLETED') return { id: row.id, status: 'COMPLETED', uploadVerified: true, processing: 'COMPLETED' };
    if (row.status === 'QUEUED' || row.status === 'ANALYZING') return { id: row.id, status: row.status, uploadVerified: true, processing: row.status };
    if (row.uploadedAt && row.status === 'READY') {
      const queued = await this.prisma.uploadAnalysis.updateMany({
        where: { id: row.id, status: 'READY', uploadedAt: { not: null } },
        data: { status: 'QUEUED' },
      });
      if (queued.count === 0) {
        const current = await this.prisma.uploadAnalysis.findUnique({ where: { id: row.id }, select: { status: true } });
        const status = current?.status ?? 'CANCELLED';
        return { id: row.id, status, uploadVerified: true, processing: status };
      }
      try {
        await this.queue.enqueue(row.id);
      } catch (error) {
        await this.prisma.uploadAnalysis.updateMany({ where: { id: row.id, status: 'QUEUED' }, data: { status: 'READY' } });
        throw error;
      }
      return { id: row.id, status: 'QUEUED', uploadVerified: true, processing: 'QUEUED' };
    }
    if (row.uploadedAt) throw new BadRequestException('This upload has already been processed or failed; create a new analysis to retry');
    if (row.status !== 'READY' || !row.assetStorageKey) throw new BadRequestException('No active upload is awaiting completion');
    const object = row.multipartUploadId
      ? await this.storage.completeMultipartUpload(row.assetStorageKey, row.multipartUploadId, Number(row.fileSizeBytes), row.mimeType, row.multipartPartSizeBytes ?? MULTIPART_PART_SIZE_BYTES)
      : await this.storage.headObject(row.assetStorageKey);
    if (object.contentLength !== Number(row.fileSizeBytes)) throw new BadRequestException('Uploaded file size does not match the authorized file size');
    if (object.contentType !== row.mimeType) throw new BadRequestException('Uploaded file type does not match the authorized file type');
    const retentionHours = Math.min(720, Math.max(1, Number.parseInt(process.env.UPLOAD_SOURCE_VIDEO_RETENTION_HOURS || '24', 10) || 24));
    const markedUploaded = await this.prisma.uploadAnalysis.updateMany({
      where: { id: row.id, workspaceId, status: 'READY', uploadedAt: null },
      data: { uploadedAt: new Date(), assetExpiresAt: new Date(Date.now() + retentionHours * 60 * 60 * 1000), multipartUploadId: null, multipartPartSizeBytes: null },
    });
    if (markedUploaded.count === 0) throw new BadRequestException('This upload is no longer awaiting completion');
    const queued = await this.prisma.uploadAnalysis.updateMany({
      where: { id: row.id, status: 'READY', uploadedAt: { not: null } },
      data: { status: 'QUEUED', submittedAt: new Date() },
    });
    if (queued.count === 1) {
      try {
        await this.queue.enqueue(row.id);
      } catch (error) {
        await this.prisma.uploadAnalysis.updateMany({ where: { id: row.id, status: 'QUEUED' }, data: { status: 'READY' } });
        throw error;
      }
    }
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.upload_completed', resource: 'upload_analysis',
      resourceId: row.id, metadata: { verified: true, queued: queued.count === 1, contentLength: object.contentLength, contentType: object.contentType },
    } });
    const current = queued.count === 1 ? 'QUEUED' : (await this.prisma.uploadAnalysis.findUnique({ where: { id: row.id }, select: { status: true } }))?.status ?? 'CANCELLED';
    return { id: row.id, status: current, uploadVerified: true, processing: current, message: current === 'QUEUED' ? 'Video received securely and queued for technical media inspection.' : 'The upload was cancelled before processing could begin.' };
  }

  async list(userId: string, workspaceId: string) {
    await this.readMembership(userId, workspaceId);
    const rows = await this.prisma.uploadAnalysis.findMany({
      where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 50,
      select: { id: true, status: true, title: true, fileName: true, mimeType: true, createdAt: true, completedAt: true, aiAnalysisStatus: true, aiModel: true, aiEstimatedCostUsd: true },
    });
    return { items: rows };
  }

  async get(userId: string, workspaceId: string, analysisId: string) {
    await this.readMembership(userId, workspaceId);
    const row = await this.prisma.uploadAnalysis.findFirst({
      where: { id: analysisId, workspaceId },
      include: { findings: { orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }] } },
    });
    if (!row) throw new NotFoundException('Upload analysis not found');
    const storedFrames = Array.isArray(row.visualFrames) ? row.visualFrames as Array<{ timestampSeconds: number; storageKey: string; width: number; height: number; contentType: string }> : [];
    const visualFrames = await Promise.all(storedFrames.map(async frame => ({
      timestampSeconds: frame.timestampSeconds,
      width: frame.width,
      height: frame.height,
      contentType: frame.contentType,
      imageUrl: await this.storage.createPrivateReadUrl(frame.storageKey),
      urlExpiresInSeconds: 300,
    })));
    return { ...row, visualFrames, fileSizeBytes: row.fileSizeBytes.toString() };
  }


  async submitFindingFeedback(userId: string, workspaceId: string, analysisId: string, findingId: string, dto: UploadFindingFeedbackDto) {
    await this.membership(userId, workspaceId);
    const finding = await this.prisma.uploadAnalysisFinding.findFirst({
      where: { id: findingId, analysisId, analysis: { workspaceId } },
      select: { id: true, analysisId: true },
    });
    if (!finding) throw new NotFoundException('Analysis finding not found');
    const feedback = await this.prisma.uploadAnalysisFindingFeedback.upsert({
      where: { findingId_userId: { findingId, userId } },
      create: { workspaceId, analysisId, findingId, userId, action: dto.action, feedbackText: dto.feedbackText?.trim() || null },
      update: { action: dto.action, feedbackText: dto.feedbackText?.trim() || null },
    });
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.finding_feedback_submitted',
      resource: 'upload_analysis_finding', resourceId: findingId,
      metadata: { action: dto.action, hasFeedbackText: Boolean(dto.feedbackText?.trim()) },
    } });
    return { id: feedback.id, findingId, action: feedback.action, feedbackText: feedback.feedbackText, updatedAt: feedback.updatedAt };
  }

  async recordPublishedOutcome(userId: string, workspaceId: string, analysisId: string, dto: RecordUploadOutcomeDto) {
    await this.membership(userId, workspaceId);
    const analysis = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!analysis) throw new NotFoundException('Upload analysis not found');
    if (analysis.status !== 'COMPLETED') throw new BadRequestException('Only completed analyses can be linked to a published video');
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) throw new BadRequestException('Public YouTube outcome tracking is not configured');
    const youtube = google.youtube({ version: 'v3', auth: apiKey });
    const response = await youtube.videos.list({ part: ['snippet', 'statistics'], id: [dto.publishedVideoId], maxResults: 1 });
    const video = response.data.items?.[0];
    if (!video?.id || !video.snippet?.channelId) throw new NotFoundException('The published YouTube video could not be found');
    const ownChannels = await this.prisma.youTubeChannel.findMany({ where: { workspaceId }, select: { platformId: true } });
    if (!ownChannels.some(channel => channel.platformId === video.snippet?.channelId)) {
      throw new BadRequestException('The video must belong to a YouTube channel connected to this workspace');
    }
    const capturedAt = new Date();
    const snapshot = {
      capturedAt: capturedAt.toISOString(),
      source: 'YouTube Data API v3 public video statistics',
      views: Number(video.statistics?.viewCount ?? 0),
      likes: video.statistics?.likeCount == null ? null : Number(video.statistics.likeCount),
      comments: video.statistics?.commentCount == null ? null : Number(video.statistics.commentCount),
    };
    const previous = Array.isArray(analysis.outcomeSnapshots) ? analysis.outcomeSnapshots : [];
    const updated = await this.prisma.uploadAnalysis.update({
      where: { id: analysis.id },
      data: {
        publishedVideoId: video.id,
        publishedVideoUrl: `https://www.youtube.com/watch?v=${video.id}`,
        publishedAt: video.snippet.publishedAt ? new Date(video.snippet.publishedAt) : null,
        outcomeSnapshots: [...previous.slice(-364), snapshot] as Prisma.InputJsonValue,
        outcomeCapturedAt: capturedAt,
      },
      select: { id: true, publishedVideoId: true, publishedVideoUrl: true, publishedAt: true, outcomeSnapshots: true, outcomeCapturedAt: true },
    });
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.published_outcome_captured',
      resource: 'upload_analysis', resourceId: analysisId,
      metadata: { publishedVideoId: video.id, snapshotSource: snapshot.source },
    } });
    return { ...updated, methodology: 'Snapshots use public YouTube Data API video statistics. Capture again later to build a time series; public snapshots do not establish that a recommendation caused a performance change.' };
  }

  async cancel(userId: string, workspaceId: string, analysisId: string) {
    await this.membership(userId, workspaceId);
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (!['DRAFT', 'READY', 'QUEUED'].includes(row.status)) throw new BadRequestException('This analysis can no longer be cancelled');
    if (row.multipartUploadId && row.assetStorageKey) {
      await this.storage.abortMultipartUpload(row.assetStorageKey, row.multipartUploadId);
    }
    const cancelled = await this.prisma.uploadAnalysis.updateMany({
      where: { id: row.id, status: { in: ['DRAFT', 'READY', 'QUEUED'] }, uploadedAt: row.uploadedAt },
      data: { status: 'CANCELLED', assetExpiresAt: new Date() },
    });
    if (cancelled.count === 0) throw new BadRequestException('This analysis is already processing or no longer cancellable');
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.cancelled', resource: 'upload_analysis', resourceId: row.id,
    } });
    return { success: true, id: row.id, status: 'CANCELLED' };
  }
}
