import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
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

    const youtube = await this.prisma.youTubeCredential.findUnique({
      where: { workspaceId }, select: { id: true, revokedAt: true },
    });
    const youtubeConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY);

    return [
      {
        ...PLATFORM_CAPABILITY_CATALOG.YOUTUBE,
        state: youtube && !youtube.revokedAt ? 'CONNECTED' : youtubeConfigured ? 'AVAILABLE' : 'NOT_CONFIGURED',
        explanation: youtube && !youtube.revokedAt
          ? 'A YouTube account is connected to this workspace.'
          : youtubeConfigured ? 'YouTube connection is implemented and ready to authorize.' : 'Configure Google OAuth and the token-encryption key to connect YouTube.',
      },
      {
        ...PLATFORM_CAPABILITY_CATALOG.TIKTOK,
        state: 'NOT_IMPLEMENTED',
        explanation: 'TikTok integration is in the Phase 9 delivery scope. It will use only approved official API capabilities; no account connection or metrics are available yet.',
      },
      {
        ...PLATFORM_CAPABILITY_CATALOG.INSTAGRAM,
        state: 'NOT_IMPLEMENTED',
        explanation: 'Instagram integration is in the Phase 9 delivery scope for eligible professional accounts and approved Meta permissions; no account connection or metrics are available yet.',
      },
    ];
  }
}
