import { BadRequestException, Controller, Delete, Get, Param, Post, Query, Redirect, UseGuards } from '@nestjs/common';
import { CreatorPlatform } from '@prisma/client';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { PlatformOAuthService } from './platform-oauth.service';
import { PlatformAnalyticsService } from './platform-analytics.service';
import { PlatformRegistryService } from './platform-registry.service';

const parsePlatform = (value: string): CreatorPlatform => {
  const normalized = value.toUpperCase();
  if (normalized !== 'TIKTOK' && normalized !== 'INSTAGRAM') throw new BadRequestException('Supported platforms are TIKTOK and INSTAGRAM');
  return normalized as CreatorPlatform;
};

@Controller('platforms')
export class PlatformsController {
  constructor(private readonly registry: PlatformRegistryService, private readonly oauth: PlatformOAuthService, private readonly analytics: PlatformAnalyticsService) {}

  @Get('workspaces/:workspaceId')
  @UseGuards(AccessTokenGuard)
  list(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.registry.listForWorkspace(user.sub, workspaceId);
  }

  @Get('workspaces/:workspaceId/growth')
  @UseGuards(AccessTokenGuard)
  growth(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('windowDays') windowDays?: string,
  ) {
    const days = windowDays === undefined ? 30 : Number(windowDays);
    if (!Number.isInteger(days) || ![7, 30, 90].includes(days)) {
      throw new BadRequestException('windowDays must be 7, 30, or 90');
    }
    return this.analytics.growthSummary(user.sub, workspaceId, days);
  }

  @Get('workspaces/:workspaceId/media')
  @UseGuards(AccessTokenGuard)
  media(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('platform') platform?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const normalizedPlatform = platform?.toUpperCase();
    if (normalizedPlatform && !['YOUTUBE', 'TIKTOK', 'INSTAGRAM'].includes(normalizedPlatform)) throw new BadRequestException('Platform must be YOUTUBE, TIKTOK, or INSTAGRAM');
    const parsedLimit = limit === undefined ? 25 : Number(limit);
    const parsedOffset = offset === undefined ? 0 : Number(offset);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) throw new BadRequestException('limit must be an integer from 1 to 100');
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) throw new BadRequestException('offset must be a non-negative integer');
    return this.analytics.listWorkspaceMedia(user.sub, workspaceId, { platform: normalizedPlatform as CreatorPlatform | undefined, limit: parsedLimit, offset: parsedOffset });
  }
  @Get('workspaces/:workspaceId/accounts')
  @UseGuards(AccessTokenGuard)
  accounts(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.oauth.listAccounts(user.sub, workspaceId);
  }

  @Get('workspaces/:workspaceId/:platform/connect')
  @UseGuards(AccessTokenGuard)
  connect(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('platform') platform: string) {
    return this.oauth.authorizationUrl(user.sub, workspaceId, parsePlatform(platform));
  }

  @Post('workspaces/:workspaceId/accounts/:accountId/sync')
  @UseGuards(AccessTokenGuard)
  sync(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('accountId') accountId: string) {
    return this.oauth.syncMedia(user.sub, workspaceId, accountId);
  }

  @Delete('workspaces/:workspaceId/accounts/:accountId')
  @UseGuards(AccessTokenGuard)
  deleteAccountData(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('accountId') accountId: string) {
    return this.oauth.deleteAccountData(user.sub, workspaceId, accountId);
  }

  @Post('workspaces/:workspaceId/accounts/:accountId/disconnect')
  @UseGuards(AccessTokenGuard)
  disconnect(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('accountId') accountId: string) {
    return this.oauth.disconnect(user.sub, workspaceId, accountId);
  }

  @Get('oauth/:platform/callback')
  @Redirect()
  async callback(@Param('platform') platform: string, @Query('code') code: string, @Query('state') state: string, @Query('error') error?: string) {
    const target = new URL('/', process.env.APP_WEB_URL || 'http://localhost:3000');
    try {
      await this.oauth.callback(parsePlatform(platform), code, state, error);
      target.searchParams.set('platform_connection', 'success');
      target.searchParams.set('platform', platform.toLowerCase());
    } catch {
      target.searchParams.set('platform_connection', 'failed');
      target.searchParams.set('platform', platform.toLowerCase());
    }
    return { url: target.toString(), statusCode: 302 };
  }
}
