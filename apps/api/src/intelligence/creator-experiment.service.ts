import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const KIND = 'CREATOR_CONTENT_EXPERIMENT';

@Injectable()
export class CreatorExperimentService {
  constructor(private readonly prisma: PrismaService) {}

  private async membership(userId: string, workspaceId: string, requireEditor = true) {
    const member = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!member || member.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (requireEditor && member.role === 'VIEWER') throw new ForbiddenException('Editor access is required to manage content experiments');
    return member;
  }

  async list(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId, false);
    const items = await this.prisma.savedWorkspaceItem.findMany({
      where: { workspaceId, itemType: 'IDEA' }, orderBy: { createdAt: 'desc' }, take: 100,
    });
    return items.filter(item => (item.metadata as any)?.kind === KIND);
  }

  async create(userId: string, workspaceId: string, input: {
    workingTitle: string; pillar: string; format: string; rationale: string;
    evidenceStatus: string; experimentPriority: number;
  }) {
    await this.membership(userId, workspaceId);
    const title = input.workingTitle.trim();
    if (!title) throw new BadRequestException('A working title is required');
    return this.prisma.savedWorkspaceItem.create({
      data: {
        workspaceId, createdByUserId: userId, itemType: 'IDEA', title,
        notes: input.rationale.slice(0, 2000),
        metadata: {
          kind: KIND, pillar: input.pillar.slice(0, 120), format: input.format.slice(0, 80),
          rationale: input.rationale.slice(0, 1000), evidenceStatus: input.evidenceStatus.slice(0, 80),
          experimentPriority: input.experimentPriority, status: 'PLANNED',
          outcomeNote: null, publishedUrl: null, trackedAt: new Date().toISOString(),
        } as any,
      },
    });
  }

  async update(userId: string, workspaceId: string, itemId: string, input: {
    status?: 'PLANNED' | 'PUBLISHED' | 'REVIEWED' | 'CANCELLED';
    outcomeNote?: string; publishedUrl?: string;
  }) {
    await this.membership(userId, workspaceId);
    const item = await this.prisma.savedWorkspaceItem.findFirst({
      where: { id: itemId, workspaceId, itemType: 'IDEA' },
    });
    if (!item || (item.metadata as any)?.kind !== KIND) throw new NotFoundException('Content experiment not found');
    if (input.publishedUrl && !/^https:\/\//i.test(input.publishedUrl)) throw new BadRequestException('Published links must use HTTPS');
    const metadata = { ...(item.metadata as any) };
    if (input.status) metadata.status = input.status;
    if (input.outcomeNote !== undefined) metadata.outcomeNote = input.outcomeNote.trim().slice(0, 2000);
    if (input.publishedUrl !== undefined) metadata.publishedUrl = input.publishedUrl.trim().slice(0, 1000);
    metadata.updatedAt = new Date().toISOString();
    return this.prisma.savedWorkspaceItem.update({
      where: { id: itemId },
      data: { metadata, ...(input.outcomeNote !== undefined ? { notes: input.outcomeNote.trim().slice(0, 2000) } : {}) } as any,
    });
  }
}
