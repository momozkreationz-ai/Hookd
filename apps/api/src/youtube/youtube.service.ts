import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { google, youtube_v3 } from 'googleapis';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
const YOUTUBE_VIDEO_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const toBigInt = (value?: string | number | null) => BigInt(value ?? 0);
const dateOrNull = (value?: string | null) => value ? new Date(value) : null;
const durationSeconds = (value?: string | null) => {
  if (!value) return null;
  const match = value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return match ? Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0) : null;
};

@Injectable()
export class YouTubeService {
  private readonly logger = new Logger(YouTubeService.name);
  constructor(private readonly prisma: PrismaService) {}

  private oauth() {
    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) throw new ServiceUnavailableException('YouTube OAuth is not configured');
    return new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);
  }
  private encryptionKey() {
    const key = process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
    if (!key || !/^[a-fA-F0-9]{64}$/.test(key)) throw new ServiceUnavailableException('YouTube token encryption key must be a 32-byte hexadecimal value');
    return Buffer.from(key, 'hex');
  }
  private encrypt(value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  }
  private decrypt(value: string) {
    const [iv, tag, data] = value.split('.');
    if (!iv || !tag || !data) throw new ServiceUnavailableException('Stored YouTube credential is malformed');
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }
  private async membership(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, include: { workspace: true } });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (!['OWNER', 'ADMIN', 'EDITOR'].includes(membership.role)) throw new ForbiddenException('You do not have permission to manage YouTube connections');
    return membership;
  }
  async getAuthorizationUrl(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const state = randomBytes(32).toString('base64url');
    await this.prisma.youTubeOAuthState.create({ data: { stateHash: hash(state), userId, workspaceId, expiresAt: new Date(Date.now() + 10 * 60 * 1000) } });
    const client = this.oauth();
    return { authorizationUrl: client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', include_granted_scopes: true, scope: SCOPES, state }) };
  }
  async handleOAuthCallback(code: string, state: string, error?: string) {
    if (error) throw new UnauthorizedException('Google authorization was not granted');
    if (!code || !state) throw new BadRequestException('OAuth code and state are required');
    const stateRecord = await this.prisma.youTubeOAuthState.findUnique({ where: { stateHash: hash(state) } });
    if (!stateRecord || stateRecord.consumedAt || stateRecord.expiresAt <= new Date()) throw new UnauthorizedException('YouTube authorization state is invalid or expired');
    const claimed = await this.prisma.youTubeOAuthState.updateMany({ where: { id: stateRecord.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
    if (claimed.count !== 1) throw new UnauthorizedException('YouTube authorization state has already been used');
    const client = this.oauth();
    const { tokens } = await client.getToken(code);
    if (!tokens.refresh_token) throw new BadRequestException('Google did not return a refresh token. Revoke the existing Hookd connection in Google Account permissions and reconnect.');
    client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const account = await oauth2.userinfo.get();
    const channelResponse = await google.youtube({ version: 'v3', auth: client }).channels.list({ part: ['snippet', 'statistics'], mine: true, maxResults: 50 });
    const channel = channelResponse.data.items?.[0];
    if (!channel?.id) throw new BadRequestException('The authorized Google account does not have an accessible YouTube channel');
    // A workspace member may have been removed while the external OAuth
    // consent screen was open. Re-check authorization immediately before
    // persisting credentials so a stale OAuth state cannot bypass revocation.
    await this.membership(stateRecord.userId, stateRecord.workspaceId);
    const expiresAt = tokens.expiry_date ? new Date(tokens.expiry_date) : null;
    const credential = await this.prisma.youTubeCredential.upsert({
      where: { workspaceId: stateRecord.workspaceId },
      create: {
        workspaceId: stateRecord.workspaceId, connectedByUserId: stateRecord.userId, googleAccountEmail: account.data.email ?? null,
        accessTokenEncrypted: this.encrypt(tokens.access_token ?? ''), refreshTokenEncrypted: this.encrypt(tokens.refresh_token),
        accessTokenExpiresAt: expiresAt, scopes: tokens.scope?.split(' ') ?? SCOPES,
      },
      update: {
        connectedByUserId: stateRecord.userId, googleAccountEmail: account.data.email ?? null,
        accessTokenEncrypted: this.encrypt(tokens.access_token ?? ''), refreshTokenEncrypted: this.encrypt(tokens.refresh_token),
        accessTokenExpiresAt: expiresAt, scopes: tokens.scope?.split(' ') ?? SCOPES, revokedAt: null,
      },
    });
    await this.saveChannel(stateRecord.workspaceId, credential.id, channel);
    await this.prisma.auditLog.create({ data: { workspaceId: stateRecord.workspaceId, actorUserId: stateRecord.userId, action: 'youtube.account.connected', resource: 'youtube_channel', resourceId: channel.id } });
    return { success: true, workspaceId: stateRecord.workspaceId, channel: { id: channel.id, title: channel.snippet?.title ?? 'YouTube channel' } };
  }
  private async saveChannel(workspaceId: string, credentialId: string, item: youtube_v3.Schema$Channel) {
    if (!item.id) throw new BadRequestException('YouTube channel response did not include an ID');
    const stats = item.statistics;
    const data = {
      title: item.snippet?.title ?? 'YouTube channel', description: item.snippet?.description ?? null,
      customUrl: item.snippet?.customUrl ?? null, thumbnailUrl: item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.default?.url ?? null,
      country: item.snippet?.country ?? null, publishedAt: dateOrNull(item.snippet?.publishedAt),
      viewCount: toBigInt(stats?.viewCount), subscriberCount: stats?.hiddenSubscriberCount ? null : (stats?.subscriberCount ? toBigInt(stats.subscriberCount) : null),
      videoCount: toBigInt(stats?.videoCount), hiddenSubscriberCount: Boolean(stats?.hiddenSubscriberCount), lastSyncedAt: new Date(),
    };
    const channel = await this.prisma.youTubeChannel.upsert({
      where: { workspaceId_platformId: { workspaceId, platformId: item.id } },
      create: { workspaceId, credentialId, platformId: item.id, ...data },
      update: { credentialId, ...data },
    });
    const latestSnapshot = await this.prisma.youTubeChannelSnapshot.findFirst({
      where: { channelId: channel.id }, orderBy: { capturedAt: 'desc' },
    });
    if (!latestSnapshot || latestSnapshot.viewCount !== data.viewCount
      || latestSnapshot.subscriberCount !== data.subscriberCount
      || latestSnapshot.videoCount !== data.videoCount
      || latestSnapshot.hiddenSubscriberCount !== data.hiddenSubscriberCount) {
      await this.prisma.youTubeChannelSnapshot.create({ data: {
        channelId: channel.id, viewCount: data.viewCount, subscriberCount: data.subscriberCount,
        videoCount: data.videoCount, hiddenSubscriberCount: data.hiddenSubscriberCount,
      } });
    }
    return channel;
  }
  private async authorizedClient(workspaceId: string) {
    const credential = await this.prisma.youTubeCredential.findUnique({ where: { workspaceId } });
    if (!credential || credential.revokedAt) throw new NotFoundException('No active YouTube account is connected to this workspace');
    const client = this.oauth();
    client.setCredentials({ access_token: this.decrypt(credential.accessTokenEncrypted), refresh_token: this.decrypt(credential.refreshTokenEncrypted), expiry_date: credential.accessTokenExpiresAt?.getTime() });
    client.on('tokens', async (tokens) => {
      try {
        await this.prisma.youTubeCredential.update({ where: { id: credential.id }, data: {
          ...(tokens.access_token ? { accessTokenEncrypted: this.encrypt(tokens.access_token) } : {}),
          ...(tokens.refresh_token ? { refreshTokenEncrypted: this.encrypt(tokens.refresh_token) } : {}),
          ...(tokens.expiry_date ? { accessTokenExpiresAt: new Date(tokens.expiry_date) } : {}),
        } });
      } catch (e) { this.logger.error('Failed to persist refreshed YouTube credentials', e); }
    });
    return { client, credential };
  }
  async connectionStatus(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const credential = await this.prisma.youTubeCredential.findUnique({ where: { workspaceId }, include: { channels: { select: { id: true, platformId: true, title: true, thumbnailUrl: true, subscriberCount: true, viewCount: true, videoCount: true, lastSyncedAt: true } } } });
    if (!credential || credential.revokedAt) return { connected: false };
    return { connected: true, googleAccountEmail: credential.googleAccountEmail, channels: credential.channels.map(c => ({ ...c, subscriberCount: c.subscriberCount?.toString() ?? null, viewCount: c.viewCount.toString(), videoCount: c.videoCount.toString() })) };
  }
  private youtubeClient(client: any) {
    return google.youtube({ version: 'v3', auth: client });
  }

  async syncChannel(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const { client, credential } = await this.authorizedClient(workspaceId);
    const youtube = this.youtubeClient(client);
    const run = await this.prisma.youTubeSyncRun.create({ data: { workspaceId, status: 'RUNNING', startedAt: new Date() } });
    let quotaUnits = 0;
    try {
      const channelResponse = await youtube.channels.list({ part: ['snippet', 'statistics', 'contentDetails'], mine: true, maxResults: 50 });
      quotaUnits += 1;
      const channelItem = channelResponse.data.items?.[0];
      if (!channelItem?.id) throw new BadRequestException('No YouTube channel was returned for this account');
      const channel = await this.saveChannel(workspaceId, credential.id, channelItem);
      await this.prisma.youTubeSyncRun.update({ where: { id: run.id }, data: { channelId: channel.id } });

      // Read the recent known IDs and latest metric observations once. The uploads
      // playlist is newest-first, so the first known item is a safe incremental stop.
      const knownRows = await this.prisma.youTubeVideo.findMany({
        where: { channelId: channel.id },
        orderBy: { publishedAt: 'desc' },
        take: 500,
        include: { snapshots: { orderBy: { capturedAt: 'desc' }, take: 1 } },
      });
      const knownByPlatformId = new Map(knownRows.map(row => [row.platformId, row] as const));
      const uploadsPlaylist = channelItem.contentDetails?.relatedPlaylists?.uploads;
      const newVideoIds: string[] = [];
      const newVideoIdSet = new Set<string>();
      let pageToken: string | undefined;
      while (uploadsPlaylist && newVideoIds.length < 200) {
        const page = await youtube.playlistItems.list({
          part: ['contentDetails'], playlistId: uploadsPlaylist, maxResults: 50, pageToken,
        });
        quotaUnits += 1;
        let reachedKnownVideo = false;
        for (const item of page.data.items ?? []) {
          const id = item.contentDetails?.videoId;
          if (!id) continue;
          if (knownByPlatformId.has(id)) {
            reachedKnownVideo = true;
            break;
          }
          if (!newVideoIdSet.has(id)) {
            newVideoIdSet.add(id);
            newVideoIds.push(id);
          }
          if (newVideoIds.length >= 200) break;
        }
        const nextPageToken = page.data.nextPageToken ?? undefined;
        if (reachedKnownVideo || !nextPageToken || newVideoIds.length >= 200) break;
        pageToken = nextPageToken;
      }

      // Refresh up to 50 recent known videos alongside newly discovered uploads.
      // This keeps recent performance snapshots current without rescanning the full library.
      const refreshCount = Math.max(0, 50 - newVideoIds.length);
      const refreshCandidates = knownRows.slice(0, refreshCount);
      const refreshCutoff = Date.now() - YOUTUBE_VIDEO_REFRESH_INTERVAL_MS;
      const refreshIds = refreshCandidates
        .filter(row => !row.lastSyncedAt || row.lastSyncedAt.getTime() <= refreshCutoff)
        .map(row => row.platformId);
      const videosSkippedAsFresh = refreshCandidates.length - refreshIds.length;
      const videoIds = [...new Set([...newVideoIds, ...refreshIds])].slice(0, 200);
      let processedCount = 0;
      let snapshotsCreated = 0;
      let snapshotsSkipped = 0;
      for (let i = 0; i < videoIds.length; i += 50) {
        const ids = videoIds.slice(i, i + 50);
        const response = await youtube.videos.list({
          part: ['snippet', 'contentDetails', 'statistics', 'status'], id: ids, maxResults: 50,
        });
        quotaUnits += 1;
        for (const video of response.data.items ?? []) {
          if (!video.id) continue;
          const snippet = video.snippet;
          const stats = video.statistics;
          const data = {
            title: snippet?.title ?? 'Untitled video', description: snippet?.description ?? null,
            publishedAt: dateOrNull(snippet?.publishedAt), durationSeconds: durationSeconds(video.contentDetails?.duration),
            thumbnailUrl: snippet?.thumbnails?.high?.url ?? snippet?.thumbnails?.default?.url ?? null,
            categoryId: snippet?.categoryId ?? null, tags: snippet?.tags ?? [],
            privacyStatus: video.status?.privacyStatus ?? null, lastSyncedAt: new Date(),
          };
          const saved = await this.prisma.youTubeVideo.upsert({
            where: { channelId_platformId: { channelId: channel.id, platformId: video.id } },
            create: { channelId: channel.id, platformId: video.id, ...data },
            update: { ...data },
          });
          processedCount += 1;
          const viewCount = toBigInt(stats?.viewCount);
          const likeCount = stats?.likeCount === undefined || stats.likeCount === null ? null : toBigInt(stats.likeCount);
          const commentCount = stats?.commentCount === undefined || stats.commentCount === null ? null : toBigInt(stats.commentCount);
          const latest = knownByPlatformId.get(video.id)?.snapshots?.[0];
          if (!latest || latest.viewCount !== viewCount || latest.likeCount !== likeCount || latest.commentCount !== commentCount) {
            await this.prisma.youTubeVideoSnapshot.create({
              data: { videoId: saved.id, viewCount, likeCount, commentCount },
            });
            snapshotsCreated += 1;
          } else {
            snapshotsSkipped += 1;
          }
        }
      }
      await this.prisma.youTubeSyncRun.update({
        where: { id: run.id },
        data: { status: 'SUCCEEDED', quotaUnits, videosFetched: processedCount, completedAt: new Date() },
      });
      await this.prisma.auditLog.create({
        data: {
          workspaceId, actorUserId: userId, action: 'youtube.channel.synced',
          resource: 'youtube_channel', resourceId: channel.id,
          metadata: { videosFetched: processedCount, newVideosDiscovered: newVideoIds.length, videosSkippedAsFresh, snapshotsCreated, snapshotsSkipped, quotaUnits },
        },
      });
      return {
        success: true, channel: { id: channel.id, platformId: channel.platformId, title: channel.title },
        videosFetched: processedCount, newVideosDiscovered: newVideoIds.length, videosSkippedAsFresh,
        snapshotsCreated, snapshotsSkipped, quotaUnits,
      };
    } catch (error) {
      await this.prisma.youTubeSyncRun.update({
        where: { id: run.id },
        data: { status: 'FAILED', quotaUnits, errorCode: error instanceof Error ? error.name.slice(0, 80) : 'UNKNOWN', completedAt: new Date() },
      });
      throw error;
    }
  }
  async audienceInsights(userId: string, workspaceId: string, windowDays = 30) {
    const membership = await this.prisma.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, include: { workspace: true } });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (![7, 30, 90].includes(windowDays)) throw new BadRequestException('windowDays must be 7, 30, or 90');
    const credential = await this.prisma.youTubeCredential.findUnique({ where: { workspaceId } });
    if (!credential || credential.revokedAt) {
      return { platform: 'YOUTUBE', status: 'NOT_CONNECTED', message: 'Connect a YouTube channel to view owner-authorized audience analytics.', ageAndGender: null, viewsByCountry: null };
    }
    const grantedScopes = credential.scopes ?? [];
    const requiredAudienceScopes = [
      'https://www.googleapis.com/auth/yt-analytics.readonly',
      'https://www.googleapis.com/auth/youtube.readonly',
    ];
    const missingAudienceScopes = requiredAudienceScopes.filter(scope => !grantedScopes.includes(scope));
    if (missingAudienceScopes.length) {
      return {
        platform: 'YOUTUBE',
        status: 'PERMISSION_REQUIRED',
        message: 'This connection is missing one or more read-only permissions required by YouTube Analytics reports. Reconnect only if you choose to grant the missing permissions.',
        ageAndGender: null,
        viewsByCountry: null,
        missingScopes: missingAudienceScopes,
      };
    }

    const { client } = await this.authorizedClient(workspaceId);
    const analytics = google.youtubeAnalytics({ version: 'v2', auth: client });
    const end = new Date();
    end.setUTCDate(end.getUTCDate() - 1);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - (windowDays - 1));
    const date = (value: Date) => value.toISOString().slice(0, 10);
    const startDate = date(start);
    const endDate = date(end);

    const query = async (dimensions: string, metrics: string) => {
      const response = await analytics.reports.query({
        ids: 'channel==MINE', startDate, endDate, dimensions, metrics, maxResults: 200,
      });
      const headers = (response.data.columnHeaders ?? []).map(header => header.name ?? '');
      return (response.data.rows ?? []).map(row =>
        Object.fromEntries(headers.map((name, index) => [name, row[index]])),
      );
    };
    const safeQuery = async (dimensions: string, metrics: string) => {
      try {
        const rows = await query(dimensions, metrics);
        return { status: rows.length ? 'AVAILABLE' : 'NO_DATA', rows };
      } catch (error) {
        const statusCode = (error as { code?: number; response?: { status?: number } })?.code
          ?? (error as { response?: { status?: number } })?.response?.status;
        return {
          status: statusCode === 401 || statusCode === 403 ? 'PERMISSION_REQUIRED' : 'UNAVAILABLE',
          rows: [] as Record<string, unknown>[],
        };
      }
    };

    const [demographics, geography] = await Promise.all([
      safeQuery('ageGroup,gender', 'viewerPercentage'),
      safeQuery('country', 'views'),
    ]);
    const ageAndGender = demographics.status === 'AVAILABLE' ? demographics.rows.flatMap(row => {
      if (row.viewerPercentage === null || row.viewerPercentage === undefined) return [];
      const viewerPercentage = Number(row.viewerPercentage);
      return Number.isFinite(viewerPercentage) ? [{ ageGroup: String(row.ageGroup ?? 'unknown'), gender: String(row.gender ?? 'unknown'), viewerPercentage }] : [];
    }) : null;
    const viewsByCountry = geography.status === 'AVAILABLE' ? geography.rows.flatMap(row => {
      if (row.views === null || row.views === undefined) return [];
      const views = Number(row.views);
      return Number.isFinite(views) ? [{ countryCode: String(row.country ?? 'ZZ'), views }] : [];
    }) : null;
    const status = (ageAndGender?.length ?? 0) > 0 || (viewsByCountry?.length ?? 0) > 0
      ? 'AVAILABLE'
      : [demographics.status, geography.status].includes('PERMISSION_REQUIRED')
        ? 'PERMISSION_REQUIRED'
        : [demographics.status, geography.status].every(value => value === 'NO_DATA')
          ? 'NO_DATA' : 'UNAVAILABLE';

    return {
      platform: 'YOUTUBE',
      status,
      message: status === 'AVAILABLE'
        ? 'Audience insights are returned directly from YouTube Analytics. YouTube may suppress demographic or geographic rows when its privacy thresholds are not met.'
        : status === 'PERMISSION_REQUIRED'
          ? 'YouTube did not authorize one or more audience reports for this connection. No audience values are estimated.'
          : status === 'NO_DATA'
            ? 'YouTube returned no audience rows for this reporting window. This is not a zero-audience result.'
            : 'YouTube audience analytics are temporarily unavailable. Existing channel data is unchanged.',
      reportingPeriod: { startDate, endDate, days: windowDays },
      provenance: { source: 'YouTube Analytics API v2', retrievedAt: new Date().toISOString() },
      ageAndGender: ageAndGender?.length ? ageAndGender : null,
      viewsByCountry: viewsByCountry?.length ? viewsByCountry : null,
      limitations: 'Only aggregated provider-reported values are shown. YouTube may omit low-volume demographic and geographic data; omitted rows are not treated as zero.',
    };
  }

  async earningsInsights(userId: string, workspaceId: string, windowDays = 30, currencyCode = 'UGX') {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: true },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
    if (![7, 30, 90].includes(windowDays)) throw new BadRequestException('windowDays must be 7, 30, or 90');
    if (!['UGX', 'USD', 'EUR', 'GBP'].includes(currencyCode)) throw new BadRequestException('currency must be UGX, USD, EUR, or GBP');

    const credential = await this.prisma.youTubeCredential.findUnique({ where: { workspaceId } });
    if (!credential || credential.revokedAt) {
      return {
        platform: 'YOUTUBE', status: 'NOT_CONNECTED',
        message: 'Connect a YouTube channel to check provider-reported estimated earnings.',
        totalEstimatedRevenue: null, currency: currencyCode, daily: null,
      };
    }

    const grantedScopes = credential.scopes ?? [];
    if (!grantedScopes.includes('https://www.googleapis.com/auth/yt-analytics-monetary.readonly')) {
      return {
        platform: 'YOUTUBE', status: 'PERMISSION_REQUIRED',
        message: 'YouTube estimated earnings require an optional monetary analytics permission. Hookd has not requested it and will not request it unless you explicitly approve.',
        totalEstimatedRevenue: null, currency: currencyCode, daily: null,
      };
    }
    if (!grantedScopes.includes('https://www.googleapis.com/auth/youtube.readonly')) {
      return {
        platform: 'YOUTUBE', status: 'PERMISSION_REQUIRED',
        message: 'The connected account is missing a read-only YouTube permission required for Analytics reports. No permission request has been made.',
        totalEstimatedRevenue: null, currency: currencyCode, daily: null,
      };
    }

    const { client } = await this.authorizedClient(workspaceId);
    const analytics = google.youtubeAnalytics({ version: 'v2', auth: client });
    const end = new Date();
    end.setUTCDate(end.getUTCDate() - 1);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - (windowDays - 1));
    const date = (value: Date) => value.toISOString().slice(0, 10);
    const startDate = date(start);
    const endDate = date(end);
    try {
      const response = await analytics.reports.query({
        ids: 'channel==MINE', startDate, endDate, dimensions: 'day',
        metrics: 'estimatedRevenue', currency: currencyCode, maxResults: 200,
      });
      const headers = (response.data.columnHeaders ?? []).map(header => header.name ?? '');
      const rows = (response.data.rows ?? []).map(row =>
        Object.fromEntries(headers.map((name, index) => [name, row[index]])),
      );
      const daily = rows.flatMap(row => {
        if (row.estimatedRevenue === null || row.estimatedRevenue === undefined) return [];
        const estimatedRevenue = Number(row.estimatedRevenue);
        return row.day && Number.isFinite(estimatedRevenue) ? [{ date: String(row.day), estimatedRevenue }] : [];
      });
      const status = daily.length ? 'AVAILABLE' : 'NO_DATA';
      return {
        platform: 'YOUTUBE',
        status,
        message: status === 'AVAILABLE'
          ? 'Estimated revenue is reported by YouTube Analytics. It is not a confirmed payout and may be adjusted by YouTube.'
          : 'YouTube returned no estimated revenue rows for this reporting window. This does not mean earnings were zero.',
        reportingPeriod: { startDate, endDate, days: windowDays },
        provenance: { source: 'YouTube Analytics API v2', metric: 'estimatedRevenue', retrievedAt: new Date().toISOString() },
        totalEstimatedRevenue: status === 'AVAILABLE' ? daily.reduce((sum, row) => sum + row.estimatedRevenue, 0) : null,
        currency: currencyCode,
        daily: status === 'AVAILABLE' ? daily : null,
        confirmedPayout: null,
        perVideo: null,
        limitations: 'This is provider-reported estimated revenue only. Finalized payouts and per-video earnings are not provided by this endpoint. YouTube may adjust estimates after the reporting period.',
      };
    } catch (error) {
      return {
        platform: 'YOUTUBE',
        status: 'UNAVAILABLE',
        message: 'YouTube did not provide an earnings report for this connection. This can reflect channel eligibility or provider authorization; Hookd will not assume the reason or estimate revenue from views.',
        reportingPeriod: { startDate, endDate, days: windowDays },
        provenance: { source: 'YouTube Analytics API v2', retrievedAt: new Date().toISOString() },
        totalEstimatedRevenue: null, currency: currencyCode, daily: null,
        confirmedPayout: null, perVideo: null,
      };
    }
  }

  async listVideos(userId: string, workspaceId: string, limit = 50) {
    await this.membership(userId, workspaceId);
    const channel = await this.prisma.youTubeChannel.findFirst({ where: { workspaceId }, orderBy: { lastSyncedAt: 'desc' } });
    if (!channel) throw new NotFoundException('Connect and sync a YouTube channel first');
    const videos = await this.prisma.youTubeVideo.findMany({ where: { channelId: channel.id }, orderBy: { publishedAt: 'desc' }, take: Math.min(Math.max(limit, 1), 100) });
    return videos.map(v => ({ ...v, id: v.id, publishedAt: v.publishedAt?.toISOString() ?? null }));
  }
  async disconnect(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const credential = await this.prisma.youTubeCredential.findUnique({ where: { workspaceId } });
    if (!credential || credential.revokedAt) return { success: true };
    await this.prisma.$transaction([
      this.prisma.youTubeCredential.update({ where: { id: credential.id }, data: { revokedAt: new Date() } }),
      this.prisma.auditLog.create({ data: { workspaceId, actorUserId: userId, action: 'youtube.account.disconnected', resource: 'youtube_credential', resourceId: credential.id } }),
    ]);
    return { success: true };
  }
}