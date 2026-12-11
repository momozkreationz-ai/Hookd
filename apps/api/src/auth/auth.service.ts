import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly email: EmailService) {}
  private async issueSession(user: { id: string; email: string }) {
    const refreshToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    const session = await this.prisma.userSession.create({ data: { userId: user.id, refreshTokenHash: hash(refreshToken), expiresAt } });
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email, sid: session.id }, {
      secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m', issuer: 'hookd-api', audience: 'hookd-client',
    });
    return { accessToken, refreshToken, expiresAt };
  }
  private async createAuthToken(userId: string, purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET', ttlMs: number) {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.$transaction([
      this.prisma.authToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } }),
      this.prisma.authToken.create({ data: { userId, purpose, tokenHash: hash(token), expiresAt: new Date(Date.now() + ttlMs) } }),
    ]);
    return token;
  }
  async sendVerification(user: { id: string; email: string }) {
    const token = await this.createAuthToken(user.id, 'EMAIL_VERIFICATION', 24 * 60 * 60 * 1000);
    const url = `${process.env.APP_WEB_URL}/verify-email?token=${encodeURIComponent(token)}`;
    await this.email.send(user.email, 'Verify your Hookd email', `<p>Verify your Hookd email address:</p><p><a href="${url}">Verify email</a></p><p>This link expires in 24 hours.</p>`, `auth-email-verification/${hash(token)}`);
    return { success: true };
  }
  async verifyEmail(token: string) {
    const record = await this.prisma.authToken.findUnique({ where: { tokenHash: hash(token) } });
    if (!record || record.purpose !== 'EMAIL_VERIFICATION' || record.usedAt || record.expiresAt <= new Date()) throw new UnauthorizedException('Verification link is invalid or expired');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.authToken.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw new UnauthorizedException('Verification link has already been used');
      await tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } });
      await tx.authToken.updateMany({ where: { userId: record.userId, purpose: 'EMAIL_VERIFICATION', usedAt: null }, data: { usedAt: new Date() } });
    });
    return { success: true };
  }
  async requestPasswordReset(emailAddress: string) {
    const user = await this.prisma.user.findUnique({ where: { email: emailAddress.trim().toLowerCase() }, select: { id: true, email: true } });
    if (user) {
      const token = await this.createAuthToken(user.id, 'PASSWORD_RESET', 60 * 60 * 1000);
      const url = `${process.env.APP_WEB_URL}/reset-password?token=${encodeURIComponent(token)}`;
      await this.email.send(user.email, 'Reset your Hookd password', `<p>Use this link to reset your password:</p><p><a href="${url}">Reset password</a></p><p>This link expires in one hour.</p>`, `auth-password-reset/${hash(token)}`);
    }
    return { success: true, message: 'If an account exists for that email, instructions will be sent.' };
  }
  async resetPassword(token: string, password: string) {
    const record = await this.prisma.authToken.findUnique({ where: { tokenHash: hash(token) } });
    if (!record || record.purpose !== 'PASSWORD_RESET' || record.usedAt || record.expiresAt <= new Date()) throw new UnauthorizedException('Password reset link is invalid or expired');
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.authToken.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw new UnauthorizedException('Password reset link has already been used');
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
      await tx.authToken.updateMany({ where: { userId: record.userId, purpose: 'PASSWORD_RESET', usedAt: null }, data: { usedAt: new Date() } });
      await tx.userSession.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    return { success: true };
  }
  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) throw new ConflictException('An account with this email already exists');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const userId = randomUUID();
    const slugBase = dto.workspaceName.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55) || 'workspace';
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({ data: { id: userId, email, displayName: dto.displayName.trim(), passwordHash } });
      const workspace = await tx.workspace.create({ data: { name: dto.workspaceName.trim(), slug: `${slugBase}-${userId.slice(0, 8)}` } });
      await tx.workspaceMembership.create({ data: { workspaceId: workspace.id, userId: created.id, role: 'OWNER' } });
      await tx.auditLog.create({ data: { workspaceId: workspace.id, actorUserId: created.id, action: 'workspace.created', resource: 'workspace', resourceId: workspace.id } });
      return { id: created.id, email: created.email, displayName: created.displayName, workspaces: [{ id: workspace.id, name: workspace.name, slug: workspace.slug, role: 'OWNER' }] };
    });
    const session = await this.issueSession(user);
    await this.sendVerification(user);
    return { user: { id: user.id, email: user.email, displayName: user.displayName, emailVerified: false }, workspaces: user.workspaces, ...session };
  }
  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Invalid email or password');
    const memberships = await this.prisma.workspaceMembership.findMany({ where: { userId: user.id, workspace: { status: 'ACTIVE' } },
      select: { role: true, workspace: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: 'asc' } });
    const session = await this.issueSession(user);
    return { user: { id: user.id, email: user.email, displayName: user.displayName, emailVerified: Boolean(user.emailVerifiedAt) },
      workspaces: memberships.map(({ workspace, role }) => ({ ...workspace, role })), ...session };
  }
  async refresh(refreshToken?: string) {
    if (!refreshToken) throw new UnauthorizedException('Refresh session is missing');
    const tokenHash = hash(refreshToken);
    const session = await this.prisma.userSession.findUnique({ where: { refreshTokenHash: tokenHash }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) throw new UnauthorizedException('Refresh session is invalid or expired');
    const nextToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    const rotated = await this.prisma.userSession.updateMany({ where: { id: session.id, revokedAt: null, refreshTokenHash: tokenHash, expiresAt: { gt: new Date() } },
      data: { refreshTokenHash: hash(nextToken), expiresAt, lastUsedAt: new Date() } });
    if (rotated.count !== 1) throw new UnauthorizedException('Refresh session has already been used');
    const accessToken = await this.jwt.signAsync({ sub: session.user.id, email: session.user.email, sid: session.id }, {
      secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m', issuer: 'hookd-api', audience: 'hookd-client',
    });
    return { accessToken, refreshToken: nextToken, expiresAt };
  }
  async logout(refreshToken?: string) {
    if (refreshToken) await this.prisma.userSession.updateMany({ where: { refreshTokenHash: hash(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
    return { success: true };
  }
  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, displayName: true, emailVerifiedAt: true, createdAt: true } });
    if (!user) throw new UnauthorizedException();
    return user;
  }
}