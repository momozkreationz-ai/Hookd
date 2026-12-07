import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { CreatorIdeaBriefDto } from './dto/creator-idea-brief.dto';\nimport { CompetitorDiscoveryDto } from './dto/competitor-discovery.dto';\nimport { CreatorMarketIntelligenceService } from './creator-market-intelligence.service';
import { CreatorDiscoveryService } from './creator-discovery.service';
import { IntelligenceService } from './intelligence.service';

@Controller('intelligence/workspaces/:workspaceId')
@UseGuards(AccessTokenGuard)
export class IntelligenceController {
  constructor(
    private readonly intelligence: IntelligenceService,
    private readonly discovery: CreatorDiscoveryService,\n    private readonly market: CreatorMarketIntelligenceService,
  ) {}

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

  @Post('discovery/ideas')
  discoverIdeas(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() brief: CreatorIdeaBriefDto,
  ) {
    return this.discovery.ideas(user.sub, workspaceId, brief);
  }

  @Get('trends')
  trends(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('window') window: string,
  ) {
    return this.intelligence.trends(user.sub, workspaceId, window);
  }
}
