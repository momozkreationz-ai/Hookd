import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PLATFORM_CAPABILITY_CATALOG, PlatformDescriptor } from './platform.types';

const YOUTUBE_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly';
const YOUTUBE_READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

@Injectable()
export class PlatformRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  async listForWorkspace(userId: string, workspaceId: string): Promise<PlatformDescriptor[]> {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');

    const [youtube, tiktok, instagram] = await Promise.all([
      this.prisma.youTubeCredential.findUnique({ where: { workspaceId }, select: { id: true, revokedAt: true, scopes: true } }),
      this.prisma.platformAccount.findFirst({ where: { workspaceId, platform: 'TIKTOK', revokedAt: null }, select: { id: true } }),
      this.prisma.platformAccount.findFirst({ where: { workspaceId, platform: 'INSTAGRAM', revokedAt: null }, select: { id: true } }),
    ]);
    const youtubeConnected = Boolean(youtube && !youtube.revokedAt);
    const grantedYoutubeScopes = youtube?.scopes ?? [];
    const youtubeAudienceAuthorized = Boolean(
      youtubeConnected && grantedYoutubeScopes.includes(YOUTUBE_ANALYTICS_SCOPE) && grantedYoutubeScopes.includes(YOUTUBE_READ_SCOPE),
    );
    const tiktokConnected = Boolean(tiktok);
    const instagramConnected = Boolean(instagram);
    const youtubeConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY);
    const tiktokConfigured = Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET && process.env.TIKTOK_REDIRECT_URI && process.env.PLATFORM_TOKEN_ENCRYPTION_KEY);
    const instagramConfigured = Boolean(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET && process.env.INSTAGRAM_REDIRECT_URI && process.env.PLATFORM_TOKEN_ENCRYPTION_KEY);

    return [
      {
        ...PLATFORM_CAPABILITY_CATALOG.YOUTUBE,
        state: youtubeConnected ? 'CONNECTED' : youtubeConfigured ? 'AVAILABLE' : 'NOT_CONFIGURED',
        capabilityStates: {
          PROFILE_READ: youtubeConnected ? 'SUPPORTED' : 'NOT_APPLICABLE',
          OWNED_MEDIA_READ: youtubeConnected ? 'SUPPORTED' : 'NOT_APPLICABLE',
          OWNED_MEDIA_INSIGHTS: youtubeConnected ? 'SUPPORTED' : 'NOT_APPLICABLE',
          AUDIENCE_INSIGHTS: !youtubeConnected ? 'NOT_APPLICABLE' : youtubeAudienceAuthorized ? 'SUPPORTED' : 'PERMISSION_REQUIRED',
          PUBLISH_MEDIA: 'UNAVAILABLE',
        },
        explanation: youtubeConnected ? 'A YouTube account is connected. Channel, owned-media, and owner-authorized audience reports are available where granted scopes and provider eligibility allow.' : youtubeConfigured ? 'YouTube is configured and ready to authorize.' : 'Configure Google OAuth and the YouTube token-encryption key to connect YouTube.',
      },
      {
        ...PLATFORM_CAPABILITY_CATALOG.TIKTOK,
        state: 'NOT_IMPLEMENTED',
        capabilityStates: { PROFILE_READ: 'NOT_APPLICABLE', OWNED_MEDIA_READ: 'NOT_APPLICABLE', OWNED_MEDIA_INSIGHTS: 'NOT_APPLICABLE', AUDIENCE_INSIGHTS: 'NOT_APPLICABLE', PUBLISH_MEDIA: 'NOT_APPLICABLE' },
        explanation: 'TikTok is planned after the YouTube-first release. Connection and synchronization are disabled; existing records are preserved.',
      },
      {
        ...PLATFORM_CAPABILITY_CATALOG.INSTAGRAM,
        state: 'NOT_IMPLEMENTED',
        capabilityStates: { PROFILE_READ: 'NOT_APPLICABLE', OWNED_MEDIA_READ: 'NOT_APPLICABLE', OWNED_MEDIA_INSIGHTS: 'NOT_APPLICABLE', AUDIENCE_INSIGHTS: 'NOT_APPLICABLE', PUBLISH_MEDIA: 'NOT_APPLICABLE' },
        explanation: 'Instagram is planned after the YouTube-first release. Connection and synchronization are disabled; existing records are preserved.',
      },
    ];
  }
}
