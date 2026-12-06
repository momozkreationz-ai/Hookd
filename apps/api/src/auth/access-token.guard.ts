import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ headers: { authorization?: string }; user?: { sub: string; email: string } }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException();
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; email: string }>(header.slice(7), {
        secret: process.env.JWT_ACCESS_SECRET, issuer: 'hookd-api', audience: 'hookd-client',
      });
      if (!payload.sub || !payload.email) throw new Error('Invalid token claims');
      request.user = payload;
      return true;
    } catch { throw new UnauthorizedException('Invalid or expired access token'); }
  }
}