import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}
  private hashToken(token: string): string { return createHash('sha256').update(token).digest('hex'); }
  private async issueSession(user: { id: string; email: string }) {
    const refreshToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    await this.prisma.userSession.create({ data: { userId: user.id, refreshTokenHash: this.hashToken(refreshToken), expiresAt } });
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email }, {
      secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m', issuer: 'hookd-api', audience: 'hookd-client',
    });
    return { accessToken, refreshToken, expiresAt };
  }
  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) throw new ConflictException('An account with this email already exists');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const userId = randomUUID();
    const slugBase = dto.workspaceName.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55) || 'workspace';
    const workspaceSlug = `${slugBase}-${userId.slice(0, 8)}`;
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({ data: { id: userId, email, displayName: dto.displayName.trim(), passwordHash } });
      const workspace = await tx.workspace.create({ data: { name: dto.workspaceName.trim(), slug: workspaceSlug } });
      await tx.workspaceMembership.create({ data: { workspaceId: workspace.id, userId: created.id, role: 'OWNER' } });
      await tx.auditLog.create({ data: { workspaceId: workspace.id, actorUserId: created.id, action: 'workspace.created', resource: 'workspace', resourceId: workspace.id } });
      return { ...created, workspaces: [{ id: workspace.id, name: workspace.name, slug: workspace.slug, role: 'OWNER' }] };
    });
    const session = await this.issueSession(user);
    return { user: { id: user.id, email: user.email, displayName: user.displayName }, workspaces: user.workspaces, ...session };
  }
  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Invalid email or password');
    const memberships = await this.prisma.workspaceMembership.findMany({
      where: { userId: user.id, workspace: { status: 'ACTIVE' } },
      select: { role: true, workspace: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: 'asc' },
    });
    const session = await this.issueSession(user);
    return { user: { id: user.id, email: user.email, displayName: user.displayName },
      workspaces: memberships.map(({ workspace, role }) => ({ ...workspace, role })), ...session };
  }
  async refresh(refreshToken?: string) {
    if (!refreshToken) throw new UnauthorizedException('Refresh session is missing');
    const tokenHash = this.hashToken(refreshToken);
    const session = await this.prisma.userSession.findUnique({ where: { refreshTokenHash: tokenHash }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) throw new UnauthorizedException('Refresh session is invalid or expired');
    const nextToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    const rotated = await this.prisma.userSession.updateMany({
      where: { id: session.id, revokedAt: null, refreshTokenHash: tokenHash, expiresAt: { gt: new Date() } },
      data: { refreshTokenHash: this.hashToken(nextToken), expiresAt, lastUsedAt: new Date() },
    });
    if (rotated.count !== 1) throw new UnauthorizedException('Refresh session has already been used');
    const accessToken = await this.jwt.signAsync({ sub: session.user.id, email: session.user.email }, {
      secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m', issuer: 'hookd-api', audience: 'hookd-client',
    });
    return { accessToken, refreshToken: nextToken, expiresAt };
  }
  async logout(refreshToken?: string) {
    if (refreshToken) await this.prisma.userSession.updateMany({
      where: { refreshTokenHash: this.hashToken(refreshToken), revokedAt: null }, data: { revokedAt: new Date() },
    });
    return { success: true };
  }
  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId },
      select: { id: true, email: true, displayName: true, emailVerifiedAt: true, createdAt: true } });
    if (!user) throw new UnauthorizedException();
    return user;
  }
}