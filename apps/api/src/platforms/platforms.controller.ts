import { BadRequestException, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CreatorPlatform } from '@prisma/client';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { PlatformOAuthService } from './platform-oauth.service';
import { PlatformRegistryService } from './platform-registry.service';

const parsePlatform = (value: string): CreatorPlatform => {
  const normalized = value.toUpperCase();
  if (normalized !== 'TIKTOK' && normalized !== 'INSTAGRAM') throw new BadRequestException('Supported platforms are TIKTOK and INSTAGRAM');
  return normalized as CreatorPlatform;
};

@Controller('platforms')
export class PlatformsController {
  constructor(private readonly registry: PlatformRegistryService, private readonly oauth: PlatformOAuthService) {}

  @Get('workspaces/:workspaceId')
  @UseGuards(AccessTokenGuard)
  list(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.registry.listForWorkspace(user.sub, workspaceId);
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

  @Post('workspaces/:workspaceId/accounts/:accountId/disconnect')
  @UseGuards(AccessTokenGuard)
  disconnect(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('accountId') accountId: string) {
    return this.oauth.disconnect(user.sub, workspaceId, accountId);
  }

  @Get('oauth/:platform/callback')
  callback(@Param('platform') platform: string, @Query('code') code: string, @Query('state') state: string, @Query('error') error?: string) {
    return this.oauth.callback(parsePlatform(platform), code, state, error);
  }
}
