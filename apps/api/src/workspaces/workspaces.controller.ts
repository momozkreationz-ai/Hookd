import { Body, Controller, Get, Param, Post, Delete, Patch, UseGuards } from '@nestjs/common';
import { WorkspaceRole } from '@prisma/client';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { WorkspacesService } from './workspaces.service';
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}
  @Post('invitations/accept') @UseGuards(AccessTokenGuard)
  accept(@CurrentUser() user: AuthenticatedUser, @Body() dto: AcceptInvitationDto) { return this.workspaces.acceptInvitation(user.sub, dto.token); }
  @Get() @UseGuards(AccessTokenGuard)
  list(@CurrentUser() user: AuthenticatedUser) { return this.workspaces.listForUser(user.sub); }
  @Post() @UseGuards(AccessTokenGuard)
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateWorkspaceDto) { return this.workspaces.create(user.sub, dto.name); }
  @Get(':workspaceId') @UseGuards(AccessTokenGuard)
  get(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string) { return this.workspaces.getForMember(user.sub, id); }
  @Get(':workspaceId/members') @UseGuards(AccessTokenGuard)
  members(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string) { return this.workspaces.listMembers(user.sub, id); }
  @Post(':workspaceId/invitations') @UseGuards(AccessTokenGuard)
  invite(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string, @Body() dto: InviteMemberDto) {
    return this.workspaces.invite(user.sub, id, dto.email, dto.role as WorkspaceRole);
  }
  @Get(':workspaceId/invitations') @UseGuards(AccessTokenGuard)
  invitations(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string) { return this.workspaces.listInvitations(user.sub, id); }
  @Delete(':workspaceId/invitations/:invitationId') @UseGuards(AccessTokenGuard)
  revoke(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string, @Param('invitationId') invitationId: string) {
    return this.workspaces.revokeInvitation(user.sub, id, invitationId);
  }
  @Patch(':workspaceId/members/:memberId/role') @UseGuards(AccessTokenGuard)
  updateRole(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string, @Param('memberId') memberId: string, @Body() dto: UpdateMemberRoleDto) {
    return this.workspaces.updateMemberRole(user.sub, id, memberId, dto.role);
  }
  @Delete(':workspaceId/members/:memberId') @UseGuards(AccessTokenGuard)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string, @Param('memberId') memberId: string) {
    return this.workspaces.removeMember(user.sub, id, memberId);
  }
}