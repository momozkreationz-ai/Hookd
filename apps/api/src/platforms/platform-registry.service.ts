import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PLATFORM_CAPABILITY_CATALOG, PlatformDescriptor } from './platform.types';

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
      this.prisma.youTubeCredential.findUnique({ where: { workspaceId }, select: { id: true, revokedAt: true } }),
      this.prisma.platformAccount.findFirst({ where: { workspaceId, platform: 'TIKTOK', revokedAt: null }, select: { id: true } }),
      this.prisma.platformAccount.findFirst({ where: { workspaceId, platform: 'INSTAGRAM', revokedAt: null }, select: { id: true } }),
    ]);
    const youtubeConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY);
    const tiktokConfigured = Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET && process.env.TIKTOK_REDIRECT_URI && process.env.PLATFORM_TOKEN_ENCRYPTION_KEY);
    const instagramConfigured = Boolean(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET && process.env.INSTAGRAM_REDIRECT_URI && process.env.PLATFORM_TOKEN_ENCRYPTION_KEY);

    return [
      {
        ...PLATFORM_CAPABILITY_CATALOG.YOUTUBE,
        state: youtube && !youtube.revokedAt ? 'CONNECTED' : youtubeConfigured ? 'AVAILABLE' : 'NOT_CONFIGURED',
        explanation: youtube && !youtube.revokedAt ? 'A YouTube account is connected to this workspace.' : youtubeConfigured ? 'YouTube is configured and ready to authorize.' : 'Configure Google OAuth and the YouTube token-encryption key to connect YouTube.',
      },
      {
        ...PLATFORM_CAPABILITY_CATALOG.TIKTOK,
        state: tiktok ? 'CONNECTED' : tiktokConfigured ? 'AVAILABLE' : 'NOT_CONFIGURED',
        explanation: tiktok ? 'A TikTok account is connected. Profile and authorized video-list synchronization are supported.' : tiktokConfigured ? 'TikTok Login Kit is configured. App approval and granted scopes still control access.' : 'Configure TikTok Login Kit credentials and PLATFORM_TOKEN_ENCRYPTION_KEY to enable connection.',
      },
      {
        ...PLATFORM_CAPABILITY_CATALOG.INSTAGRAM,
        state: instagram ? 'CONNECTED' : instagramConfigured ? 'AVAILABLE' : 'NOT_CONFIGURED',
        explanation: instagram ? 'An Instagram professional account is connected. Profile and authorized media-list synchronization are supported.' : instagramConfigured ? 'Instagram Login is configured. Professional-account eligibility and Meta permissions still control access.' : 'Configure Instagram Login credentials and PLATFORM_TOKEN_ENCRYPTION_KEY to enable connection.',
      },
    ];
  }
}
