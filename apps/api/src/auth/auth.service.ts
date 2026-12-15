import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createTotpUri, decryptTotpSecret, encryptTotpSecret, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, verifyTotp } from './mfa.crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly email: EmailService) {}
  private async issueSession(user: { id: string; email: string }, mfaVerified = false) {
    const refreshToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    const session = await this.prisma.userSession.create({ data: { userId: user.id, refreshTokenHash: hash(refreshToken), expiresAt, mfaVerifiedAt: mfaVerified ? new Date() : null } });
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email, sid: session.id }, {
      secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m', issuer: 'hookd-api', audience: 'hookd-client',
    });
    return { accessToken, refreshToken, expiresAt };
  }
  private async createAuthToken(userId: string, purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' | 'MFA_CHALLENGE' | 'MFA_SETUP', ttlMs: number) {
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
    await this.sendVerification(user);
    const mfaSetupToken = await this.createAuthToken(user.id, 'MFA_SETUP', 10 * 60 * 1000);
    return { user: { id: user.id, email: user.email, displayName: user.displayName, emailVerified: false },
      workspaces: user.workspaces, mfaSetupRequired: true, mfaSetupToken };
  }
  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Invalid email or password');
    const memberships = await this.prisma.workspaceMembership.findMany({ where: { userId: user.id, workspace: { status: 'ACTIVE' } },
      select: { role: true, workspace: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: 'asc' } });
    if (user.mfaEnabledAt) {
      const challengeId = await this.createAuthToken(user.id, 'MFA_CHALLENGE', 5 * 60 * 1000);
      const mfaChallengeToken = await this.jwt.signAsync({ sub: user.id, purpose: 'mfa_challenge', jti: challengeId }, {
        secret: process.env.JWT_ACCESS_SECRET, expiresIn: '5m', issuer: 'hookd-api', audience: 'hookd-client',
      });
      return { mfaRequired: true, mfaChallengeToken };
    }
    if (memberships.some(({ role }) => role === 'OWNER' || role === 'ADMIN')) {
      const mfaSetupToken = await this.createAuthToken(user.id, 'MFA_SETUP', 10 * 60 * 1000);
      return { mfaSetupRequired: true, mfaSetupToken };
    }
    const session = await this.issueSession(user);
    return { user: { id: user.id, email: user.email, displayName: user.displayName, emailVerified: Boolean(user.emailVerifiedAt), mfaEnabled: false },
      workspaces: memberships.map(({ workspace, role }) => ({ ...workspace, role })), ...session };
  }
  private async verifyMfaSetupToken(token: string): Promise<string> {
    if (!token || token.length > 256) throw new UnauthorizedException('MFA setup challenge is invalid or expired');
    const record = await this.prisma.authToken.findUnique({ where: { tokenHash: hash(token) } });
    if (!record || record.purpose !== 'MFA_SETUP' || record.usedAt || record.expiresAt <= new Date()) {
      throw new UnauthorizedException('MFA setup challenge is invalid or expired');
    }
    return record.userId;
  }
  async beginRequiredMfaSetup(token: string) {
    const userId = await this.verifyMfaSetupToken(token);
    return this.beginMfaSetup(userId);
  }
  async completeRequiredMfaSetup(token: string, code: string) {
    const userId = await this.verifyMfaSetupToken(token);
    const setup = await this.confirmMfaSetup(userId, code, undefined, hash(token));
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, displayName: true, emailVerifiedAt: true } });
    if (!user) throw new UnauthorizedException();
    const memberships = await this.prisma.workspaceMembership.findMany({ where: { userId, workspace: { status: 'ACTIVE' } },
      select: { role: true, workspace: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: 'asc' } });
    const session = await this.issueSession(user, true);
    return { user: { id: user.id, email: user.email, displayName: user.displayName, emailVerified: Boolean(user.emailVerifiedAt), mfaEnabled: true },
      workspaces: memberships.map(({ workspace, role }) => ({ ...workspace, role })), recoveryCodes: setup.recoveryCodes, ...session };
  }
  async beginMfaSetup(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, mfaEnabledAt: true } });
    if (!user) throw new UnauthorizedException();
    if (user.mfaEnabledAt) throw new ConflictException('MFA is already enabled');
    const secret = generateTotpSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { mfaSecretEncrypted: encryptTotpSecret(secret) } });
    return { secret, otpauthUrl: createTotpUri(secret, user.email), algorithm: 'SHA1', digits: 6, periodSeconds: 30 };
  }
  async confirmMfaSetup(userId: string, code: string, sessionId?: string, setupTokenHash?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, mfaSecretEncrypted: true, mfaEnabledAt: true } });
    if (!user?.mfaSecretEncrypted || user.mfaEnabledAt) throw new UnauthorizedException('MFA setup is not pending');
    const secret = decryptTotpSecret(user.mfaSecretEncrypted);
    const acceptedStep = verifyTotp(secret, code);
    if (acceptedStep === null) throw new UnauthorizedException('Authenticator code is invalid or expired');
    const recoveryCodes = generateRecoveryCodes(10);
    await this.prisma.$transaction(async (tx) => {
      if (setupTokenHash) {
        const claimed = await tx.authToken.updateMany({
          where: { tokenHash: setupTokenHash, userId, purpose: 'MFA_SETUP', usedAt: null, expiresAt: { gt: new Date() } },
          data: { usedAt: new Date() },
        });
        if (claimed.count !== 1) throw new UnauthorizedException('MFA setup challenge has already been used or expired');
      }
      const enabled = await tx.user.updateMany({
        where: { id: userId, mfaEnabledAt: null, mfaSecretEncrypted: { not: null } },
        data: { mfaEnabledAt: new Date(), mfaLastUsedStep: BigInt(acceptedStep) },
      });
      if (enabled.count !== 1) throw new UnauthorizedException('MFA setup is no longer pending');
      await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
      await tx.mfaRecoveryCode.createMany({ data: recoveryCodes.map((value) => ({ userId, codeHash: hashRecoveryCode(value) })) });
      if (sessionId) {
        const now = new Date();
        const marked = await tx.userSession.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { mfaVerifiedAt: now } });
        if (marked.count !== 1) throw new UnauthorizedException('Current session is no longer active');
        await tx.userSession.updateMany({ where: { userId, id: { not: sessionId }, revokedAt: null }, data: { revokedAt: now } });
      }
    });
    return { recoveryCodes, message: 'Save these recovery codes now. They will not be shown again.' };
  }
  async completeMfaLogin(challengeToken: string, code?: string, recoveryCode?: string) {
    let payload: { sub: string; purpose: string; jti: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub: string; purpose: string; jti: string }>(challengeToken, {
        secret: process.env.JWT_ACCESS_SECRET, issuer: 'hookd-api', audience: 'hookd-client',
      });
    } catch { throw new UnauthorizedException('MFA challenge is invalid or expired'); }
    if (!payload.sub || !payload.jti || payload.purpose !== 'mfa_challenge') throw new UnauthorizedException('MFA challenge is invalid or expired');
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: {
      id: true, email: true, displayName: true, emailVerifiedAt: true, mfaSecretEncrypted: true, mfaEnabledAt: true, mfaLastUsedStep: true,
    } });
    if (!user?.mfaEnabledAt || !user.mfaSecretEncrypted) throw new UnauthorizedException('MFA is not enabled for this account');
    await this.prisma.$transaction(async (tx) => {
      if (recoveryCode) {
        const consumed = await tx.mfaRecoveryCode.updateMany({
          where: { userId: user.id, codeHash: hashRecoveryCode(recoveryCode), usedAt: null },
          data: { usedAt: new Date() },
        });
        if (consumed.count !== 1) throw new UnauthorizedException('Recovery code is invalid or has already been used');
      } else {
        if (!code) throw new UnauthorizedException('Authenticator code is required');
        const step = verifyTotp(
          decryptTotpSecret(user.mfaSecretEncrypted!),
          code,
          Date.now(),
          user.mfaLastUsedStep === null ? -1 : Number(user.mfaLastUsedStep),
        );
        if (step === null) throw new UnauthorizedException('Authenticator code is invalid, expired, or already used');
        const claimed = await tx.user.updateMany({
          where: {
            id: user.id,
            mfaEnabledAt: { not: null },
            OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: BigInt(step) } }],
          },
          data: { mfaLastUsedStep: BigInt(step) },
        });
        if (claimed.count !== 1) throw new UnauthorizedException('Authenticator code has already been used');
      }

      // Claim the challenge in the same transaction as the MFA proof. A failed
      // or replayed challenge must not burn a recovery code or TOTP step.
      const challengeClaim = await tx.authToken.updateMany({
        where: {
          tokenHash: hash(payload.jti),
          userId: user.id,
          purpose: 'MFA_CHALLENGE',
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { usedAt: new Date() },
      });
      if (challengeClaim.count !== 1) throw new UnauthorizedException('MFA challenge has already been used or expired');
    });
    const memberships = await this.prisma.workspaceMembership.findMany({ where: { userId: user.id, workspace: { status: 'ACTIVE' } },
      select: { role: true, workspace: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: 'asc' } });
    const session = await this.issueSession(user, true);
    return { user: { id: user.id, email: user.email, displayName: user.displayName, emailVerified: Boolean(user.emailVerifiedAt), mfaEnabled: true },
      workspaces: memberships.map(({ workspace, role }) => ({ ...workspace, role })), ...session };
  }
  async refresh(refreshToken?: string) {
    if (!refreshToken) throw new UnauthorizedException('Refresh session is missing');
    const tokenHash = hash(refreshToken);
    const session = await this.prisma.userSession.findUnique({ where: { refreshTokenHash: tokenHash }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) throw new UnauthorizedException('Refresh session is invalid or expired');
    const privilegedMembership = await this.prisma.workspaceMembership.findFirst({ where: { userId: session.userId,
      role: { in: ['OWNER', 'ADMIN'] }, workspace: { status: 'ACTIVE' } }, select: { id: true } });
    if ((session.user.mfaEnabledAt && !session.mfaVerifiedAt) || (privilegedMembership && !session.user.mfaEnabledAt)) {
      await this.prisma.userSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('MFA is required. Sign in again to complete setup or verification.');
    }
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
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, displayName: true, emailVerifiedAt: true, createdAt: true, mfaEnabledAt: true } });
    if (!user) throw new UnauthorizedException();
    const { mfaEnabledAt, ...profile } = user;
    return { ...profile, mfaEnabled: Boolean(mfaEnabledAt) };
  }
}