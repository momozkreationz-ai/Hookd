import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { WorkspacesService } from './workspaces.service';
@Controller('workspaces') @UseGuards(AccessTokenGuard)
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}
  @Get() list(@CurrentUser() user: AuthenticatedUser) { return this.workspaces.listForUser(user.sub); }
  @Post() create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateWorkspaceDto) { return this.workspaces.create(user.sub, dto.name); }
  @Get(':workspaceId') get(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string) { return this.workspaces.getForMember(user.sub, id); }
  @Get(':workspaceId/members') members(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') id: string) { return this.workspaces.listMembers(user.sub, id); }
}