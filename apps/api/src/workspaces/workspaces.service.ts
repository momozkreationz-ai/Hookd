import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
@Injectable()
export class WorkspacesService {
  constructor(private readonly prisma: PrismaService) {}
  async listForUser(userId: string) {
    const rows = await this.prisma.workspaceMembership.findMany({
      where: { userId, workspace: { status: 'ACTIVE' } },
      select: { role: true, createdAt: true, workspace: { select: { id: true, name: true, slug: true, createdAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(({ workspace, role, createdAt }) => ({ ...workspace, role, joinedAt: createdAt }));
  }
  async create(userId: string, name: string) {
    const slugBase = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55) || 'workspace';
    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({ data: { name: name.trim(), slug: `${slugBase}-${randomUUID().slice(0, 8)}` } });
      await tx.workspaceMembership.create({ data: { workspaceId: workspace.id, userId, role: 'OWNER' } });
      await tx.auditLog.create({ data: { workspaceId: workspace.id, actorUserId: userId, action: 'workspace.created', resource: 'workspace', resourceId: workspace.id } });
      return { ...workspace, role: 'OWNER' as const };
    });
  }
  async getForMember(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, include: { workspace: true } });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    return { ...membership.workspace, role: membership.role };
  }
  async listMembers(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
    if (!membership) throw new NotFoundException('Workspace not found');
    if (!['OWNER', 'ADMIN'].includes(membership.role)) throw new ForbiddenException('Workspace administrator role required');
    return this.prisma.workspaceMembership.findMany({ where: { workspaceId },
      select: { role: true, createdAt: true, user: { select: { id: true, email: true, displayName: true } } }, orderBy: { createdAt: 'asc' } });
  }
}