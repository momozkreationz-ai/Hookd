import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUploadAnalysisDto } from './dto/create-upload-analysis.dto';

const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska']);

@Injectable()
export class UploadIntelligenceService {
  constructor(private readonly prisma: PrismaService) {}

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
        durationSeconds: dto.durationSeconds, consentAt: new Date(),
      },
      select: { id: true, status: true, title: true, fileName: true, mimeType: true, fileSizeBytes: true, consentAt: true, createdAt: true },
    });
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.draft_created', resource: 'upload_analysis',
      resourceId: row.id, metadata: { mimeType: row.mimeType, fileSizeBytes: dto.fileSizeBytes, consentRecorded: true },
    } });
    return { ...row, fileSizeBytes: row.fileSizeBytes.toString(), nextStep: 'Video transfer and analysis processing will be enabled when storage and analysis workers are connected.' };
  }

  async list(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const rows = await this.prisma.uploadAnalysis.findMany({
      where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 50,
      select: { id: true, status: true, title: true, fileName: true, mimeType: true, createdAt: true, completedAt: true },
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
    return { ...row, fileSizeBytes: row.fileSizeBytes.toString() };
  }

  async cancel(userId: string, workspaceId: string, analysisId: string) {
    await this.membership(userId, workspaceId);
    const row = await this.prisma.uploadAnalysis.findFirst({ where: { id: analysisId, workspaceId } });
    if (!row) throw new NotFoundException('Upload analysis not found');
    if (!['DRAFT', 'READY', 'QUEUED'].includes(row.status)) throw new BadRequestException('This analysis can no longer be cancelled');
    await this.prisma.uploadAnalysis.update({ where: { id: row.id }, data: { status: 'CANCELLED' } });
    await this.prisma.auditLog.create({ data: {
      workspaceId, actorUserId: userId, action: 'upload_analysis.cancelled', resource: 'upload_analysis', resourceId: row.id,
    } });
    return { success: true, id: row.id, status: 'CANCELLED' };
  }
}
