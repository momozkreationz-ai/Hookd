import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { CreatorPlatform } from '@prisma/client';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CANONICAL_METRICS, normalizeMetricSnapshot } from './platform-normalization';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
type ProviderToken = { access_token?: string; refresh_token?: string; expires_in?: number; refresh_expires_in?: number; user_id?: string | number; open_id?: string; scope?: string };
type ProviderProfile = { id?: string | number; user_id?: string | number; open_id?: string; username?: string; display_name?: string; name?: string; account_type?: string; profile_picture_url?: string; avatar_url?: string };

@Injectable()
export class PlatformOAuthService {
  constructor(private readonly prisma: PrismaService) {}

  private assertSecondaryPlatformEnabled(): void {
    throw new ServiceUnavailableException('TikTok and Instagram are scheduled after the YouTube-first Hookd release. Their connection and synchronization endpoints are currently disabled.');
  }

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

  private decrypt(value: string) {
    const [iv, tag, data] = value.split('.');
    if (!iv || !tag || !data) throw new ServiceUnavailableException('Stored platform credential is malformed');
    const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }

  private async membership(userId: string, workspaceId: string, requireWriteAccess = true) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (requireWriteAccess && !['OWNER', 'ADMIN', 'EDITOR'].includes(membership.role)) throw new ForbiddenException('You do not have permission to manage platform connections');
  }

  async authorizationUrl(userId: string, workspaceId: string, platform: CreatorPlatform) {
    await this.membership(userId, workspaceId);
    this.assertSecondaryPlatformEnabled();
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
    url.searchParams.set('scope', platform === 'TIKTOK' ? 'user.info.basic,user.info.profile,video.list' : 'instagram_business_basic');
    if (platform === 'TIKTOK') url.searchParams.set('disable_auto_auth', '1');
    return { platform, authorizationUrl: url.toString(), expiresInSeconds: 600 };
  }

  async callback(platform: CreatorPlatform, code: string, state: string, error?: string) {
    if (error) throw new UnauthorizedException('Platform authorization was not granted');
    if (!code || !state) throw new BadRequestException('OAuth code and state are required');
    const record = await this.prisma.platformOAuthState.findUnique({ where: { stateHash: hash(state) } });
    if (!record || record.platform !== platform || record.consumedAt || record.expiresAt <= new Date()) throw new UnauthorizedException('Platform authorization state is invalid, expired, or already used');
    this.assertSecondaryPlatformEnabled();
    const providerConfig = this.config(platform);
    const claimed = await this.prisma.platformOAuthState.updateMany({ where: { id: record.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
    if (claimed.count !== 1) throw new UnauthorizedException('Platform authorization state has already been used');

    const token = await this.exchangeCode(platform, code, {
      ...providerConfig,
      redirectUri: record.redirectUri ?? providerConfig.redirectUri,
    });
    if (!token.access_token) throw new UnauthorizedException('The platform did not return an access token');
    const profile = await this.fetchProfile(platform, token.access_token);
    const externalId = String(platform === 'TIKTOK' ? (profile.open_id ?? token.open_id ?? '') : (profile.user_id ?? profile.id ?? token.user_id ?? ''));
    if (!externalId) throw new BadRequestException('The platform profile did not include a stable account identifier');
    await this.membership(record.userId, record.workspaceId);

    const scopes = (token.scope ?? (platform === 'TIKTOK' ? 'user.info.basic,user.info.profile,video.list' : 'instagram_business_basic')).split(/[ ,]+/).filter(Boolean);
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
    const shortLived = await response.json() as ProviderToken;
    if (!response.ok || !shortLived.access_token) throw new UnauthorizedException('Instagram token exchange failed');
    const longLivedUrl = new URL('https://graph.instagram.com/access_token');
    longLivedUrl.searchParams.set('grant_type', 'ig_exchange_token');
    longLivedUrl.searchParams.set('client_secret', config.clientSecret);
    longLivedUrl.searchParams.set('access_token', shortLived.access_token);
    const longLivedResponse = await fetch(longLivedUrl);
    const longLived = await longLivedResponse.json() as ProviderToken;
    if (!longLivedResponse.ok || !longLived.access_token) throw new UnauthorizedException('Instagram long-lived token exchange failed');
    return { ...longLived, user_id: shortLived.user_id, scope: shortLived.scope };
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

  private async getUsableAccessToken(account: {
    id: string; platform: CreatorPlatform; accessTokenEncrypted: string; refreshTokenEncrypted: string | null;
    accessTokenExpiresAt: Date | null; refreshTokenExpiresAt: Date | null;
  }): Promise<string> {
    const now = new Date();
    const refreshWindowMs = account.platform === 'INSTAGRAM' ? 7 * 24 * 60 * 60 * 1000 : 10 * 60 * 1000;
    if (!account.accessTokenExpiresAt || account.accessTokenExpiresAt.getTime() > now.getTime() + refreshWindowMs) {
      return this.decrypt(account.accessTokenEncrypted);
    }
    if (account.platform === 'INSTAGRAM') {
      // Instagram Login long-lived tokens can be refreshed while still valid and after their first day.
      // Refresh near expiry (within seven days), which guarantees the token is older than 24 hours.
      const refreshUrl = new URL('https://graph.instagram.com/refresh_access_token');
      refreshUrl.searchParams.set('grant_type', 'ig_refresh_token');
      refreshUrl.searchParams.set('access_token', this.decrypt(account.accessTokenEncrypted));
      let refreshedInstagram: ProviderToken | null = null;
      try {
        const response = await fetch(refreshUrl);
        const body = await response.json() as ProviderToken;
        if (response.ok && body.access_token) refreshedInstagram = body;
      } catch {
        // A concurrent request may already have refreshed the token. Re-read below.
      }
      if (refreshedInstagram?.access_token) {
        const expiresAt = refreshedInstagram.expires_in ? new Date(Date.now() + refreshedInstagram.expires_in * 1000) : null;
        const updated = await this.prisma.platformAccount.updateMany({
          where: { id: account.id, revokedAt: null, accessTokenEncrypted: account.accessTokenEncrypted },
          data: { accessTokenEncrypted: this.encrypt(refreshedInstagram.access_token), accessTokenExpiresAt: expiresAt },
        });
        if (updated.count === 1) return refreshedInstagram.access_token;
      }
      const latest = await this.prisma.platformAccount.findUnique({ where: { id: account.id } });
      if (latest && !latest.revokedAt && latest.accessTokenExpiresAt && latest.accessTokenExpiresAt > new Date()) return this.decrypt(latest.accessTokenEncrypted);
      throw new UnauthorizedException('Instagram token refresh failed; reconnect the account to continue syncing');
    }

    if (account.platform !== 'TIKTOK' || !account.refreshTokenEncrypted ||
        (account.refreshTokenExpiresAt && account.refreshTokenExpiresAt <= now)) {
      throw new UnauthorizedException('Platform access has expired; reconnect this account to continue syncing');
    }

    const config = this.config(account.platform);
    const refreshToken = this.decrypt(account.refreshTokenEncrypted);
    const form = new URLSearchParams({
      client_key: config.clientId,
      client_secret: config.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    let refreshed: ProviderToken | null = null;
    try {
      const response = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
        body: form,
      });
      const body = await response.json() as ProviderToken & { error?: string; error_description?: string };
      if (response.ok && body.access_token && body.refresh_token) refreshed = body;
    } catch {
      // A concurrent request may already have rotated the refresh token. Re-read below.
    }

    if (!refreshed) {
      const latest = await this.prisma.platformAccount.findUnique({ where: { id: account.id } });
      if (latest && !latest.revokedAt && latest.accessTokenExpiresAt && latest.accessTokenExpiresAt > new Date()) {
        return this.decrypt(latest.accessTokenEncrypted);
      }
      throw new UnauthorizedException('TikTok refresh failed; reconnect the account to continue syncing');
    }

    const accessExpiresAt = refreshed.expires_in ? new Date(Date.now() + refreshed.expires_in * 1000) : null;
    const refreshExpiresAt = refreshed.refresh_expires_in ? new Date(Date.now() + refreshed.refresh_expires_in * 1000) : null;
    const rotated = await this.prisma.platformAccount.updateMany({
      where: { id: account.id, revokedAt: null, accessTokenEncrypted: account.accessTokenEncrypted, refreshTokenEncrypted: account.refreshTokenEncrypted },
      data: {
        accessTokenEncrypted: this.encrypt(refreshed.access_token!),
        refreshTokenEncrypted: this.encrypt(refreshed.refresh_token!),
        accessTokenExpiresAt: accessExpiresAt,
        refreshTokenExpiresAt: refreshExpiresAt,
        scopes: refreshed.scope ? refreshed.scope.split(/[ ,]+/).filter(Boolean) : undefined,
      },
    });
    if (rotated.count === 1) return refreshed.access_token!;

    const latest = await this.prisma.platformAccount.findUnique({ where: { id: account.id } });
    if (latest && !latest.revokedAt && latest.accessTokenExpiresAt && latest.accessTokenExpiresAt > new Date()) {
      return this.decrypt(latest.accessTokenEncrypted);
    }
    throw new UnauthorizedException('TikTok token rotation conflicted; reconnect the account to continue syncing');
  }

  async syncMedia(userId: string, workspaceId: string, accountId: string) {
    await this.membership(userId, workspaceId);
    this.assertSecondaryPlatformEnabled();
    const account = await this.prisma.platformAccount.findFirst({ where: { id: accountId, workspaceId, revokedAt: null } });
    if (!account) throw new NotFoundException('Connected platform account not found');
    const accessToken = await this.getUsableAccessToken(account);
    let items: Array<{ id: string; title?: string; caption?: string; media_type?: string; permalink?: string; thumbnail_url?: string; cover_image_url?: string; published_at?: string; timestamp?: string; view_count?: number; like_count?: number; comment_count?: number; share_count?: number; saves?: number }> = [];

    if (account.platform === 'TIKTOK') {
      let cursor: number | undefined;
      for (let page = 0; page < 5; page++) {
        const response = await fetch('https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,create_time,cover_image_url,share_url,video_duration,view_count,like_count,comment_count,share_count', {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ max_count: 20, ...(cursor ? { cursor } : {}) }),
        });
        const body = await response.json() as { data?: { videos?: Array<{ id: string; title?: string; video_description?: string; create_time?: number; cover_image_url?: string; share_url?: string; view_count?: number; like_count?: number; comment_count?: number; share_count?: number }>; cursor?: number; has_more?: boolean }; error?: { code?: string } };
        if (!response.ok || !body.data || (body.error?.code && body.error.code !== 'ok')) throw new ServiceUnavailableException('TikTok video list request failed; verify video.list permission and app approval');
        items.push(...(body.data.videos ?? []).map(video => ({
          id: video.id, title: video.title, caption: video.video_description, media_type: 'VIDEO',
          permalink: video.share_url, thumbnail_url: video.cover_image_url,
          published_at: video.create_time ? new Date(video.create_time * 1000).toISOString() : undefined,
          view_count: video.view_count, like_count: video.like_count, comment_count: video.comment_count, share_count: video.share_count,
        })));
        if (!body.data.has_more || !body.data.cursor) break;
        cursor = body.data.cursor;
      }
    } else {
      let next: string | undefined = 'https://graph.instagram.com/me/media?fields=id,caption,media_type,permalink,thumbnail_url,timestamp,like_count,comments_count&limit=50';
      for (let page = 0; page < 4 && next; page++) {
        const url = new URL(next);
        if (url.hostname !== 'graph.instagram.com') throw new ServiceUnavailableException('Instagram returned an unexpected pagination host');
        const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
        const body = await response.json() as { data?: Array<{ id: string; caption?: string; media_type?: string; permalink?: string; thumbnail_url?: string; timestamp?: string; like_count?: number; comments_count?: number }>; paging?: { next?: string } };
        if (!response.ok || !body.data) throw new ServiceUnavailableException('Instagram media request failed; verify professional-account eligibility and approved permissions');
        items.push(...body.data.map(media => ({
          id: media.id, caption: media.caption, media_type: media.media_type, permalink: media.permalink,
          thumbnail_url: media.thumbnail_url, published_at: media.timestamp,
          like_count: media.like_count, comment_count: media.comments_count,
        })));
        next = body.paging?.next;
      }
    }

    let savedCount = 0;
    for (const item of items) {
      const saved = await this.prisma.platformMediaItem.upsert({
        where: { accountId_externalMediaId: { accountId, externalMediaId: item.id } },
        create: {
          accountId, externalMediaId: item.id, title: item.title ?? null, caption: item.caption ?? null,
          mediaType: item.media_type ?? null, permalink: item.permalink ?? null,
          thumbnailUrl: item.thumbnail_url ?? null, publishedAt: item.published_at ? new Date(item.published_at) : null,
          sourceUpdatedAt: new Date(), metadata: {},
        },
        update: {
          title: item.title ?? null, caption: item.caption ?? null, mediaType: item.media_type ?? null,
          permalink: item.permalink ?? null, thumbnailUrl: item.thumbnail_url ?? null,
          publishedAt: item.published_at ? new Date(item.published_at) : null, sourceUpdatedAt: new Date(),
        },
      });
      const sourceVersion = account.platform === 'TIKTOK' ? 'video-list-v2' : 'instagram-login-media-v1';
      const normalized = normalizeMetricSnapshot(account.platform, {
        VIEWS: item.view_count, LIKES: item.like_count, COMMENTS: item.comment_count,
        SHARES: item.share_count, SAVES: item.saves,
      }, { sourceVersion });
      const metrics: Record<string, number> = {};
      const availableMetrics = CANONICAL_METRICS.filter((key) => normalized.metrics[key].available);
      const missingMetrics = CANONICAL_METRICS.filter((key) => !normalized.metrics[key].available);
      for (const key of availableMetrics) {
        const value = normalized.metrics[key].value;
        if (value !== null) metrics[key] = value;
      }
      await this.prisma.platformMetricSnapshot.create({
        data: { mediaItemId: saved.id, source: account.platform, sourceVersion, metrics, availableMetrics, missingMetrics },
      });
      savedCount++;
    }
    await this.prisma.platformAccount.update({ where: { id: accountId }, data: { lastSyncedAt: new Date() } });
    await this.prisma.auditLog.create({
      data: { workspaceId, actorUserId: userId, action: 'platform.media.synced', resource: 'platform_account', resourceId: accountId, metadata: { platform: account.platform, mediaFetched: savedCount } },
    });
    return { success: true, platform: account.platform, accountId, mediaFetched: savedCount };
  }

  async listAccounts(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId, false);
    return this.prisma.platformAccount.findMany({
      where: { workspaceId, revokedAt: null },
      select: { id: true, platform: true, externalAccountId: true, displayName: true, username: true, profileImageUrl: true, scopes: true, accessTokenExpiresAt: true, lastSyncedAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async deleteAccountData(userId: string, workspaceId: string, accountId: string) {
    await this.membership(userId, workspaceId);
    const account = await this.prisma.platformAccount.findFirst({ where: { id: accountId, workspaceId, revokedAt: null }, select: { id: true } });
    if (!account) throw new NotFoundException('Connected platform account not found');
    const mediaItemIds = await this.prisma.platformMediaItem.findMany({ where: { accountId }, select: { id: true } });
    const mediaItemsDeleted = mediaItemIds.length;
    const metricSnapshotsDeleted = await this.prisma.platformMetricSnapshot.count({ where: { mediaItemId: { in: mediaItemIds.map((item) => item.id) } } });
    const disconnectResult = await this.disconnect(userId, workspaceId, accountId);
    await this.prisma.platformAccount.delete({ where: { id: accountId } });
    await this.prisma.auditLog.create({
      data: { workspaceId, actorUserId: userId, action: 'platform.account.data_deleted', resource: 'platform_account', resourceId: accountId },
    });
    return { success: true, mediaItemsDeleted, metricSnapshotsDeleted, providerRevocation: disconnectResult.providerRevocation };
  }

  async disconnect(userId: string, workspaceId: string, accountId: string) {
    await this.membership(userId, workspaceId);
    const account = await this.prisma.platformAccount.findFirst({ where: { id: accountId, workspaceId, revokedAt: null } });
    if (!account) throw new NotFoundException('Connected platform account not found');

    let providerRevocation = 'NOT_SUPPORTED_BY_CONNECTOR';
    if (account.platform === 'TIKTOK') {
      try {
        const config = this.config('TIKTOK');
        const form = new URLSearchParams({
          client_key: config.clientId,
          client_secret: config.clientSecret,
          token: this.decrypt(account.accessTokenEncrypted),
        });
        const response = await fetch('https://open.tiktokapis.com/v2/oauth/revoke/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
          body: form,
        });
        providerRevocation = response.ok ? 'REVOKED' : 'FAILED';
      } catch {
        providerRevocation = 'FAILED';
      }
    }

    const result = await this.prisma.platformAccount.updateMany({
      where: { id: accountId, workspaceId, revokedAt: null },
      data: { revokedAt: new Date(), accessTokenEncrypted: 'revoked', refreshTokenEncrypted: null },
    });
    if (result.count !== 1) throw new NotFoundException('Connected platform account not found');
    await this.prisma.auditLog.create({ data: { workspaceId, actorUserId: userId, action: 'platform.account.disconnected', resource: 'platform_account', resourceId: accountId } });
    return { success: true, providerRevocation };
  }
}
