import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { CreatorPlatform } from '@prisma/client';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
type ProviderToken = { access_token?: string; refresh_token?: string; expires_in?: number; refresh_expires_in?: number; user_id?: string | number; open_id?: string; scope?: string };
type ProviderProfile = { id?: string | number; user_id?: string | number; open_id?: string; username?: string; display_name?: string; name?: string; account_type?: string; profile_picture_url?: string; avatar_url?: string };

@Injectable()
export class PlatformOAuthService {
  constructor(private readonly prisma: PrismaService) {}

  private config(platform: CreatorPlatform) {
    if (platform === 'TIKTOK') {
      const { TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REDIRECT_URI } = process.env;
      if (!TIKTOK_CLIENT_KEY || !TIKTOK_CLIENT_SECRET || !TIKTOK_REDIRECT_URI) throw new ServiceUnavailableException('TikTok Login Kit credentials and redirect URI are not configured');
      return { clientId: TIKTOK_CLIENT_KEY, clientSecret: TIKTOK_CLIENT_SECRET, redirectUri: TIKTOK_REDIRECT_URI };
    }
    const { INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET, INSTAGRAM_REDIRECT_URI } = process.env;
    if (!INSTAGRAM_APP_ID || !INSTAGRAM_APP_SECRET || !INSTAGRAM_REDIRECT_URI) throw new ServiceUnavailableException('Instagram Login credentials and redirect URI are not configured');
    return { clientId: INSTAGRAM_APP_ID, clientSecret: INSTAGRAM_APP_SECRET, redirectUri: INSTAGRAM_REDIRECT_URI };
  }

  private key() {
    const value = process.env.PLATFORM_TOKEN_ENCRYPTION_KEY;
    if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) throw new ServiceUnavailableException('PLATFORM_TOKEN_ENCRYPTION_KEY must be a 32-byte hexadecimal value');
    return Buffer.from(value, 'hex');
  }

  private encrypt(value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  }

  private async membership(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (!['OWNER', 'ADMIN', 'EDITOR'].includes(membership.role)) throw new ForbiddenException('You do not have permission to manage platform connections');
  }

  async authorizationUrl(userId: string, workspaceId: string, platform: CreatorPlatform) {
    await this.membership(userId, workspaceId);
    const config = this.config(platform);
    const state = randomBytes(32).toString('base64url');
    await this.prisma.platformOAuthState.create({
      data: { stateHash: hash(state), platform, userId, workspaceId, redirectUri: config.redirectUri, expiresAt: new Date(Date.now() + 10 * 60 * 1000) },
    });
    const url = platform === 'TIKTOK' ? new URL('https://www.tiktok.com/v2/auth/authorize/') : new URL('https://www.instagram.com/oauth/authorize');
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('redirect_uri', config.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    url.searchParams.set('scope', platform === 'TIKTOK' ? 'user.info.basic,video.list' : 'instagram_business_basic');
    if (platform === 'TIKTOK') url.searchParams.set('disable_auto_auth', '1');
    return { platform, authorizationUrl: url.toString(), expiresInSeconds: 600 };
  }

  async callback(platform: CreatorPlatform, code: string, state: string, error?: string) {
    if (error) throw new UnauthorizedException('Platform authorization was not granted');
    if (!code || !state) throw new BadRequestException('OAuth code and state are required');
    const record = await this.prisma.platformOAuthState.findUnique({ where: { stateHash: hash(state) } });
    if (!record || record.platform !== platform || record.consumedAt || record.expiresAt <= new Date()) throw new UnauthorizedException('Platform authorization state is invalid, expired, or already used');
    const claimed = await this.prisma.platformOAuthState.updateMany({ where: { id: record.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
    if (claimed.count !== 1) throw new UnauthorizedException('Platform authorization state has already been used');

    const token = await this.exchangeCode(platform, code, this.config(platform));
    if (!token.access_token) throw new UnauthorizedException('The platform did not return an access token');
    const profile = await this.fetchProfile(platform, token.access_token);
    const externalId = String(platform === 'TIKTOK' ? (profile.open_id ?? token.open_id ?? '') : (profile.user_id ?? profile.id ?? token.user_id ?? ''));
    if (!externalId) throw new BadRequestException('The platform profile did not include a stable account identifier');
    await this.membership(record.userId, record.workspaceId);

    const scopes = (token.scope ?? (platform === 'TIKTOK' ? 'user.info.basic,video.list' : 'instagram_business_basic')).split(/[ ,]+/).filter(Boolean);
    const accessExpiresAt = token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null;
    const refreshExpiresAt = token.refresh_expires_in ? new Date(Date.now() + token.refresh_expires_in * 1000) : null;
    const account = await this.prisma.platformAccount.upsert({
      where: { workspaceId_platform_externalAccountId: { workspaceId: record.workspaceId, platform, externalAccountId: externalId } },
      create: {
        workspaceId: record.workspaceId, connectedByUserId: record.userId, platform, externalAccountId: externalId,
        displayName: profile.display_name ?? profile.name ?? profile.username ?? null, username: profile.username ?? null,
        profileImageUrl: profile.profile_picture_url ?? profile.avatar_url ?? null,
        accessTokenEncrypted: this.encrypt(token.access_token), refreshTokenEncrypted: token.refresh_token ? this.encrypt(token.refresh_token) : null,
        accessTokenExpiresAt: accessExpiresAt, refreshTokenExpiresAt: refreshExpiresAt, scopes,
        metadata: { accountType: profile.account_type ?? null },
      },
      update: {
        connectedByUserId: record.userId, displayName: profile.display_name ?? profile.name ?? profile.username ?? null,
        username: profile.username ?? null, profileImageUrl: profile.profile_picture_url ?? profile.avatar_url ?? null,
        accessTokenEncrypted: this.encrypt(token.access_token), refreshTokenEncrypted: token.refresh_token ? this.encrypt(token.refresh_token) : undefined,
        accessTokenExpiresAt: accessExpiresAt, refreshTokenExpiresAt: refreshExpiresAt, scopes, revokedAt: null,
        metadata: { accountType: profile.account_type ?? null },
      },
      select: { id: true, platform: true, displayName: true, username: true, createdAt: true },
    });
    await this.prisma.auditLog.create({ data: { workspaceId: record.workspaceId, actorUserId: record.userId, action: 'platform.account.connected', resource: 'platform_account', resourceId: account.id, metadata: { platform, externalAccountId: externalId } } });
    return { success: true, platform, workspaceId: record.workspaceId, account };
  }

  private async exchangeCode(platform: CreatorPlatform, code: string, config: { clientId: string; clientSecret: string; redirectUri: string }): Promise<ProviderToken> {
    const form = new URLSearchParams({ client_secret: config.clientSecret, code, grant_type: 'authorization_code', redirect_uri: config.redirectUri });
    if (platform === 'TIKTOK') {
      form.set('client_key', config.clientId);
      const response = await fetch('https://open.tiktokapis.com/v2/oauth/token/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
      const body = await response.json() as { data?: ProviderToken; error?: { code?: string } };
      if (!response.ok || (body.error?.code && body.error.code !== 'ok') || !body.data) throw new UnauthorizedException('TikTok token exchange failed');
      return body.data;
    }
    form.set('client_id', config.clientId);
    const response = await fetch('https://api.instagram.com/oauth/access_token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    const body = await response.json() as ProviderToken;
    if (!response.ok || !body.access_token) throw new UnauthorizedException('Instagram token exchange failed');
    return body;
  }

  private async fetchProfile(platform: CreatorPlatform, accessToken: string): Promise<ProviderProfile> {
    const url = platform === 'TIKTOK'
      ? 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username,avatar_url'
      : 'https://graph.instagram.com/me?fields=user_id,username,account_type,profile_picture_url';
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    const body = await response.json() as { data?: ProviderProfile };
    if (!response.ok || !body.data) throw new UnauthorizedException('Could not retrieve the authorized platform profile');
    return body.data;
  }

  async listAccounts(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    return this.prisma.platformAccount.findMany({
      where: { workspaceId, revokedAt: null },
      select: { id: true, platform: true, externalAccountId: true, displayName: true, username: true, profileImageUrl: true, scopes: true, accessTokenExpiresAt: true, lastSyncedAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async disconnect(userId: string, workspaceId: string, accountId: string) {
    await this.membership(userId, workspaceId);
    const result = await this.prisma.platformAccount.updateMany({
      where: { id: accountId, workspaceId, revokedAt: null },
      data: { revokedAt: new Date(), accessTokenEncrypted: 'revoked', refreshTokenEncrypted: null },
    });
    if (result.count !== 1) throw new NotFoundException('Connected platform account not found');
    await this.prisma.auditLog.create({ data: { workspaceId, actorUserId: userId, action: 'platform.account.disconnected', resource: 'platform_account', resourceId: accountId } });
    return { success: true };
  }
}
