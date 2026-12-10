import { ForbiddenException, Injectable, NotFoundException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { WorkspaceRole } from '@prisma/client';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
@Injectable()
export class WorkspacesService {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService) {}
  private async requireMembership(userId: string, workspaceId: string) {
    const member = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: true, user: { select: { email: true } } },
    });
    if (!member || member.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    return member;
  }
  private async requireManager(userId: string, workspaceId: string) {
    const member = await this.requireMembership(userId, workspaceId);
    if (!['OWNER', 'ADMIN'].includes(member.role)) throw new ForbiddenException('Workspace administrator role required');
    return member;
  }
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
    const member = await this.requireMembership(userId, workspaceId);
    return { ...member.workspace, role: member.role };
  }
  async listMembers(userId: string, workspaceId: string) {
    await this.requireMembership(userId, workspaceId);
    return this.prisma.workspaceMembership.findMany({ where: { workspaceId },
      select: { role: true, createdAt: true, user: { select: { id: true, email: true, displayName: true } } }, orderBy: { createdAt: 'asc' } });
  }
  async invite(userId: string, workspaceId: string, emailAddress: string, role: WorkspaceRole) {
    const actor = await this.requireManager(userId, workspaceId);
    if (role === 'OWNER') throw new ForbiddenException('Ownership must be transferred through a dedicated process');
    if (role === 'ADMIN' && actor.role !== 'OWNER') throw new ForbiddenException('Only the workspace owner can invite administrators');
    const email = emailAddress.trim().toLowerCase();
    const existingUser = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existingUser && await this.prisma.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId: existingUser.id } } })) {
      throw new ConflictException('This user is already a workspace member');
    }
    const pending = await this.prisma.workspaceInvitation.findFirst({ where: { workspaceId, email, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
    if (pending) throw new ConflictException('A pending invitation already exists for this email');
    const token = randomBytes(32).toString('base64url');
    const invitation = await this.prisma.workspaceInvitation.create({ data: {
      workspaceId, invitedById: userId, email, role, tokenHash: hash(token), expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    } });
    const url = `${process.env.APP_WEB_URL}/accept-invitation?token=${encodeURIComponent(token)}`;
    await this.email.send(email, `Invitation to join ${actor.workspace.name} on Hookd`,
      `<p>You have been invited to join <strong>${actor.workspace.name}</strong> as ${role}.</p><p><a href="${url}">Accept invitation</a></p><p>This invitation expires in seven days.</p>`,
      `workspace-invitation/${invitation.id}`);
    await this.prisma.auditLog.create({ data: { workspaceId, actorUserId: userId, action: 'workspace.invitation.created', resource: 'workspace_invitation', resourceId: invitation.id, metadata: { email, role } } });
    return { id: invitation.id, email, role, expiresAt: invitation.expiresAt };
  }
  async acceptInvitation(userId: string, token: string) {
    const invitation = await this.prisma.workspaceInvitation.findUnique({ where: { tokenHash: hash(token) }, include: { workspace: true } });
    if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= new Date() || invitation.workspace.status !== 'ACTIVE') {
      throw new UnauthorizedException('Invitation is invalid or expired');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
    if (!user || user.email.toLowerCase() !== invitation.email) throw new ForbiddenException('Sign in with the email address that received the invitation');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.workspaceInvitation.updateMany({ where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, data: { acceptedAt: new Date() } });
      if (claimed.count !== 1) throw new UnauthorizedException('Invitation has already been accepted');
      await tx.workspaceMembership.upsert({ where: { workspaceId_userId: { workspaceId: invitation.workspaceId, userId } },
        create: { workspaceId: invitation.workspaceId, userId, role: invitation.role }, update: { role: invitation.role } });
      await tx.auditLog.create({ data: { workspaceId: invitation.workspaceId, actorUserId: userId, action: 'workspace.invitation.accepted', resource: 'workspace_invitation', resourceId: invitation.id } });
    });
    return { success: true, workspaceId: invitation.workspaceId, role: invitation.role };
  }
  async listInvitations(userId: string, workspaceId: string) {
    await this.requireManager(userId, workspaceId);
    return this.prisma.workspaceInvitation.findMany({ where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true, expiresAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
  }
  async revokeInvitation(userId: string, workspaceId: string, invitationId: string) {
    await this.requireManager(userId, workspaceId);
    const result = await this.prisma.workspaceInvitation.updateMany({ where: { id: invitationId, workspaceId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() } });
    if (result.count !== 1) throw new NotFoundException('Pending invitation not found');
    await this.prisma.auditLog.create({ data: { workspaceId, actorUserId: userId, action: 'workspace.invitation.revoked', resource: 'workspace_invitation', resourceId: invitationId } });
    return { success: true };
  }
  async updateMemberRole(actorId: string, workspaceId: string, targetUserId: string, role: WorkspaceRole) {
    const actor = await this.requireManager(actorId, workspaceId);
    const target = await this.requireMembership(targetUserId, workspaceId);
    if (role === 'OWNER') throw new ForbiddenException('Ownership transfer is not supported through role editing');
    if (target.role === 'OWNER') throw new ForbiddenException('The owner role cannot be changed here');
    if (actor.role !== 'OWNER' && (target.role === 'ADMIN' || role === 'ADMIN')) throw new ForbiddenException('Only the owner can manage administrators');
    const updated = await this.prisma.workspaceMembership.update({ where: { id: target.id }, data: { role } });
    await this.prisma.auditLog.create({ data: { workspaceId, actorUserId: actorId, action: 'workspace.member.role_updated', resource: 'workspace_membership', resourceId: updated.id, metadata: { role } } });
    return { userId: targetUserId, role: updated.role };
  }
  async removeMember(actorId: string, workspaceId: string, targetUserId: string) {
    const actor = await this.requireManager(actorId, workspaceId);
    const target = await this.requireMembership(targetUserId, workspaceId);
    if (target.role === 'OWNER') throw new ForbiddenException('Ownership must be transferred before removing the owner');
    if (actor.role !== 'OWNER' && target.role === 'ADMIN') throw new ForbiddenException('Only the owner can remove administrators');
    await this.prisma.$transaction([
      this.prisma.workspaceMembership.delete({ where: { id: target.id } }),
      this.prisma.auditLog.create({ data: { workspaceId, actorUserId: actorId, action: 'workspace.member.removed', resource: 'workspace_membership', resourceId: target.id } }),
    ]);
    return { success: true };
  }
}