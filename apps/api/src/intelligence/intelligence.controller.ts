import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { CreatorIdeaBriefDto } from './dto/creator-idea-brief.dto';
import { CreateCreatorExperimentDto } from './dto/create-creator-experiment.dto';
import { UpdateCreatorExperimentDto } from './dto/update-creator-experiment.dto';
import { CreatorExperimentService } from './creator-experiment.service';
import { CompetitorDiscoveryDto } from './dto/competitor-discovery.dto';
import { CreatorMarketIntelligenceService } from './creator-market-intelligence.service';
import { CreatorDiscoveryService } from './creator-discovery.service';
import { IntelligenceService } from './intelligence.service';

@Controller('intelligence/workspaces/:workspaceId')
@UseGuards(AccessTokenGuard)
export class IntelligenceController {
  constructor(
    private readonly intelligence: IntelligenceService,
    private readonly discovery: CreatorDiscoveryService,
    private readonly market: CreatorMarketIntelligenceService,
    private readonly experiments: CreatorExperimentService,
  ) {}

  @Get('readiness')
  readiness(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.intelligence.readiness(user.sub, workspaceId);
  }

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

  @Get('experiments')
  experimentsList(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.experiments.list(user.sub, workspaceId);
  }

  @Get('experiments/insights')
  experimentInsights(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.experiments.insights(user.sub, workspaceId);
  }

  @Post('experiments')
  createExperiment(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Body() dto: CreateCreatorExperimentDto) {
    return this.experiments.create(user.sub, workspaceId, dto);
  }

  @Post('experiments/:experimentId')
  updateExperiment(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('experimentId') experimentId: string, @Body() dto: UpdateCreatorExperimentDto) {
    return this.experiments.update(user.sub, workspaceId, experimentId, dto);
  }


  @Get('discovery/public-opportunities')
  publicOpportunities(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('query') query?: string,
  ) {
    return this.discovery.publicOpportunities(user.sub, workspaceId, query ?? '');
  }


  @Get('discovery/content-gaps')
  contentGaps(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('query') query?: string,
  ) {
    return this.discovery.contentGaps(user.sub, workspaceId, query ?? '');
  }


  @Get('discovery/publishing-strategy')
  competitorPublishingStrategy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('query') query?: string,
  ) {
    return this.discovery.competitorPublishingStrategy(user.sub, workspaceId, query ?? '');
  }


  @Post('discovery/ideas')
  discoverIdeas(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() brief: CreatorIdeaBriefDto,
  ) {
    return this.discovery.ideas(user.sub, workspaceId, brief);
  }

  @Post('discovery/competitors')
  discoverCompetitors(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() input: CompetitorDiscoveryDto,
  ) {
    return this.market.discoverCompetitors(user.sub, workspaceId, input.query, input.seedChannelIds ?? []);
  }

  @Get('benchmarks')
  benchmarks(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('windowDays') windowDays?: string,
  ) {
    return this.market.benchmarks(user.sub, workspaceId, windowDays ? Number(windowDays) : 30);
  }

  @Get('market-trends')
  marketTrends(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('windowDays') windowDays?: string,
  ) {
    return this.market.marketTrends(user.sub, workspaceId, windowDays ? Number(windowDays) : 30);
  }

  @Get('research')
  research(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.market.latestResearch(user.sub, workspaceId);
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
