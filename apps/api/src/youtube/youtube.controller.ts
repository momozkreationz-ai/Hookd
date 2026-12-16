import { BadRequestException, Controller, Get, Post, Query, Param, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { YouTubeService } from './youtube.service';

@Controller('youtube')
export class YouTubeController {
  constructor(private readonly youtube: YouTubeService) {}

  @Get('oauth/callback')
  callback(@Query('code') code: string, @Query('state') state: string, @Query('error') error?: string) {
    return this.youtube.handleOAuthCallback(code, state, error);
  }

  @Get('workspaces/:workspaceId/connect')
  @UseGuards(AccessTokenGuard)
  connect(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.youtube.getAuthorizationUrl(user.sub, workspaceId);
  }

  @Get('workspaces/:workspaceId/status')
  @UseGuards(AccessTokenGuard)
  status(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.youtube.connectionStatus(user.sub, workspaceId);
  }

  @Post('workspaces/:workspaceId/sync')
  @UseGuards(AccessTokenGuard)
  sync(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.youtube.syncChannel(user.sub, workspaceId);
  }

  @Get('workspaces/:workspaceId/audience')
  @UseGuards(AccessTokenGuard)
  audience(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Query('windowDays') windowDays?: string) {
    const days = windowDays === undefined ? 30 : Number(windowDays);
    if (!Number.isInteger(days) || ![7, 30, 90].includes(days)) {
      throw new BadRequestException('windowDays must be 7, 30, or 90');
    }
    return this.youtube.audienceInsights(user.sub, workspaceId, days);
  }

  @Get('workspaces/:workspaceId/earnings')
  @UseGuards(AccessTokenGuard)
  earnings(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Query('windowDays') windowDays?: string, @Query('currency') currency?: string) {
    const days = windowDays === undefined ? 30 : Number(windowDays);
    if (!Number.isInteger(days) || ![7, 30, 90].includes(days)) {
      throw new BadRequestException('windowDays must be 7, 30, or 90');
    }
    const currencyCode = currency ?? 'UGX';
    if (!['UGX', 'USD', 'EUR', 'GBP'].includes(currencyCode)) throw new BadRequestException('currency must be UGX, USD, EUR, or GBP');
    return this.youtube.earningsInsights(user.sub, workspaceId, days, currencyCode);
  }

  @Get('workspaces/:workspaceId/videos')
  @UseGuards(AccessTokenGuard)
  videos(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Query('limit') limit?: string) {
    const parsed = limit ? Number.parseInt(limit, 10) : 50;
    return this.youtube.listVideos(user.sub, workspaceId, Number.isFinite(parsed) ? parsed : 50);
  }

  @Post('workspaces/:workspaceId/disconnect')
  @UseGuards(AccessTokenGuard)
  disconnect(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.youtube.disconnect(user.sub, workspaceId);
  }
}