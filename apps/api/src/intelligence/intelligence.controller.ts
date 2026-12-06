import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { IntelligenceService } from './intelligence.service';

@Controller('intelligence/workspaces/:workspaceId')
@UseGuards(AccessTokenGuard)
export class IntelligenceController {
  constructor(private readonly intelligence: IntelligenceService) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.intelligence.overview(user.sub, workspaceId);
  }

  @Get('outliers')
  outliers(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.intelligence.outliers(user.sub, workspaceId);
  }

  @Get('topics')
  topics(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.intelligence.topics(user.sub, workspaceId);
  }

  @Get('opportunities')
  opportunities(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.intelligence.opportunities(user.sub, workspaceId);
  }
}
