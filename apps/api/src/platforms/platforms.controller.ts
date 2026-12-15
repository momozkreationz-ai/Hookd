import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { PlatformRegistryService } from './platform-registry.service';

@Controller('platforms/workspaces/:workspaceId')
@UseGuards(AccessTokenGuard)
export class PlatformsController {
  constructor(private readonly registry: PlatformRegistryService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.registry.listForWorkspace(user.sub, workspaceId);
  }
}
