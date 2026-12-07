import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AnalysisQueueService } from '../analysis-queue/analysis-queue.service';
import { StorageService } from '../storage/storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUploadAnalysisDto } from './dto/create-upload-analysis.dto';

const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska']);

@Injectable()
export class UploadIntelligenceService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly queue: AnalysisQueueService) {}

  private async membership(userId: string, workspaceId: string) {
    const member = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true, workspace: { select: { status: true } } },
    });
    if (!member || member.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (!['OWNER', 'ADMIN', 'EDITOR'].includes(member.role)) throw new ForbiddenException('Editor access is required');
    return member;
  }

  async createDraft(userId: string, workspaceId: string, dto: CreateUploadAnalysisDto) {
    await this.membership(userId, workspaceId);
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
    return { ...row, fileSizeBytes: row.fileSizeBytes.toString(), nextStep: 'Request a short-lived upload URL, transfer the selected video to private storage, then confirm the upload.' };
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
      data: { assetStorageKey: key, assetExpiresAt: new Date(Date.now() + signed.expiresIn * 1000), status: 'READY' },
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
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (row.status === 'COMPLETED') return { id: row.id, status: 'COMPLETED', uploadVerified: true, processing: 'COMPLETED' };
    if (row.status === 'QUEUED' || row.status === 'ANALYZING') return { id: row.id, status: row.status, uploadVerified: true, processing: row.status };
    if (row.uploadedAt && row.status === 'READY') {
      await this.queue.enqueue(row.id);
      const queued = await this.prisma.uploadAnalysis.updateMany({
        where: { id: row.id, status: 'READY', uploadedAt: { not: null } },
        data: { status: 'QUEUED' },
      });
      if (queued.count === 0) {
        const current = await this.prisma.uploadAnalysis.findUnique({ where: { id: row.id }, select: { status: true } });
        const status = current?.status ?? 'CANCELLED';
        return { id: row.id, status, uploadVerified: true, processing: status };
      }
      return { id: row.id, status: 'QUEUED', uploadVerified: true, processing: 'QUEUED' };
    }
    if (row.uploadedAt) throw new BadRequestException('This upload has already been processed or failed; create a new analysis to retry');
    if (row.status !== 'READY' || !row.assetStorageKey) throw new BadRequestException('No active upload is awaiting completion');
    if (row.assetExpiresAt && row.assetExpiresAt.getTime() < Date.now()) throw new BadRequestException('Upload authorization expired; request a new upload URL');
    const object = await this.storage.headObject(row.assetStorageKey);
    if (object.contentLength !== Number(row.fileSizeBytes)) throw new BadRequestException('Uploaded file size does not match the authorized file size');
    if (object.contentType !== row.mimeType) throw new BadRequestException('Uploaded file type does not match the authorized file type');
    const retentionHours = Math.min(720, Math.max(1, Number.parseInt(process.env.UPLOAD_SOURCE_VIDEO_RETENTION_HOURS || '24', 10) || 24));
    const markedUploaded = await this.prisma.uploadAnalysis.updateMany({
      where: { id: row.id, workspaceId, status: 'READY', uploadedAt: null },
      data: { uploadedAt: new Date(), assetExpiresAt: new Date(Date.now() + retentionHours * 60 * 60 * 1000) },
    });
    if (markedUploaded.count === 0) throw new BadRequestException('This upload is no longer awaiting completion');
    await this.queue.enqueue(row.id);
    const queued = await this.prisma.uploadAnalysis.updateMany({
      where: { id: row.id, status: 'READY', uploadedAt: { not: null } },
      data: { status: 'QUEUED', submittedAt: new Date() },
    });
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.upload_completed', resource: 'upload_analysis',
      resourceId: row.id, metadata: { verified: true, queued: queued.count === 1, contentLength: object.contentLength, contentType: object.contentType },
    } });
    const current = queued.count === 1 ? 'QUEUED' : (await this.prisma.uploadAnalysis.findUnique({ where: { id: row.id }, select: { status: true } }))?.status ?? 'CANCELLED';
    return { id: row.id, status: current, uploadVerified: true, processing: current, message: current === 'QUEUED' ? 'Video received securely and queued for technical media inspection.' : 'The upload was cancelled before processing could begin.' };
  }

  async list(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const rows = await this.prisma.uploadAnalysis.findMany({
      where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 50,
      select: { id: true, status: true, title: true, fileName: true, mimeType: true, createdAt: true, completedAt: true, aiAnalysisStatus: true, aiModel: true, aiEstimatedCostUsd: true },
    });
    return { items: rows };
  }

  async get(userId: string, workspaceId: string, analysisId: string) {
    await this.membership(userId, workspaceId);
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

  async cancel(userId: string, workspaceId: string, analysisId: string) {
    await this.membership(userId, workspaceId);
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (!['DRAFT', 'READY', 'QUEUED'].includes(row.status)) throw new BadRequestException('This analysis can no longer be cancelled');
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
