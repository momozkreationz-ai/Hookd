import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      user?: { sub: string; email: string; sid: string };
    }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException();

    let payload: { sub: string; email: string; sid: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub: string; email: string; sid: string }>(header.slice(7), {
        secret: process.env.JWT_ACCESS_SECRET,
        issuer: 'hookd-api',
        audience: 'hookd-client',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    if (!payload.sub || !payload.email || !payload.sid) {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    // Bind access tokens to their server-side session so logout and password
    // recovery invalidate access immediately, not only after the JWT expires.
    const activeSession = await this.prisma.userSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, mfaVerifiedAt: true, user: { select: { mfaEnabledAt: true } } },
    });
    if (!activeSession) throw new UnauthorizedException('Session is no longer active');
    if (activeSession.user.mfaEnabledAt && !activeSession.mfaVerifiedAt) throw new UnauthorizedException('This session must complete MFA again');
    const privilegedMembership = await this.prisma.workspaceMembership.findFirst({ where: {
      userId: payload.sub, role: { in: ['OWNER', 'ADMIN'] }, workspace: { status: 'ACTIVE' },
    }, select: { id: true } });
    if (privilegedMembership && !activeSession.user.mfaEnabledAt) throw new UnauthorizedException('MFA enrollment is required for workspace owners and administrators');

    request.user = { sub: payload.sub, email: payload.email, sid: payload.sid };
    return true;
  }
}
