import { Body, Controller, ForbiddenException, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { RequestEmailDto } from './dto/request-email.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ConfirmMfaDto } from './dto/confirm-mfa.dto';
import { MfaChallengeDto } from './dto/mfa-challenge.dto';
import { MfaSetupChallengeDto } from './dto/mfa-setup-challenge.dto';
import { MfaSetupConfirmationDto } from './dto/mfa-setup-confirmation.dto';
import { AccessTokenGuard } from './access-token.guard';
import { CurrentUser, AuthenticatedUser } from './current-user.decorator';
const cookieOptions = (expires?: Date) => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/api/v1/auth', ...(expires ? { expires } : {}) });
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /**
   * Cookie-mutating authentication endpoints must reject browser requests from
   * origins outside the configured CORS allowlist. Requests without Origin are
   * retained for non-browser clients; browser form/fetch requests carry Origin.
   */
  private assertTrustedOrigin(request: Request): void {
    const origin = request.get('origin');
    if (!origin) return;
    let normalizedOrigin: string;
    try {
      normalizedOrigin = new URL(origin).origin;
    } catch {
      throw new ForbiddenException('Untrusted request origin');
    }
    const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (!allowedOrigins.includes(normalizedOrigin)) {
      throw new ForbiddenException('Untrusted request origin');
    }
  }

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(@Body() dto: RegisterDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    const result = await this.auth.register(dto);
    if ('mfaSetupToken' in result) return result;
    response.cookie('hookd_refresh', result.refreshToken, cookieOptions(result.expiresAt));
    const { refreshToken: _refreshToken, expiresAt: _expiresAt, ...safe } = result;
    return safe;
  }
  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(@Body() dto: LoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    const result = await this.auth.login(dto);
    if ('mfaChallengeToken' in result || 'mfaSetupToken' in result) return result;
    response.cookie('hookd_refresh', result.refreshToken, cookieOptions(result.expiresAt));
    const { refreshToken: _refreshToken, expiresAt: _expiresAt, ...safe } = result;
    return safe;
  }
  @Post('mfa/setup-required') @Throttle({ default: { limit: 3, ttl: 60_000 } })
  beginRequiredMfaSetup(@Body() body: MfaSetupChallengeDto) { return this.auth.beginRequiredMfaSetup(body.setupToken); }

  @Post('mfa/confirm-required') @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async confirmRequiredMfaSetup(@Body() body: MfaSetupConfirmationDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    const result = await this.auth.completeRequiredMfaSetup(body.setupToken, body.code);
    response.cookie('hookd_refresh', result.refreshToken, cookieOptions(result.expiresAt));
    const { refreshToken: _refreshToken, expiresAt: _expiresAt, ...safe } = result;
    return safe;
  }

  @Post('mfa/setup') @UseGuards(AccessTokenGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  beginMfaSetup(@CurrentUser() user: AuthenticatedUser) { return this.auth.beginMfaSetup(user.sub); }

  @Post('mfa/confirm') @UseGuards(AccessTokenGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  confirmMfaSetup(@CurrentUser() user: AuthenticatedUser, @Body() body: ConfirmMfaDto) {
    return this.auth.confirmMfaSetup(user.sub, body.code, user.sid);
  }

  @Post('mfa/verify') @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async verifyMfa(@Body() body: MfaChallengeDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    if (body.code && body.recoveryCode) throw new ForbiddenException('Use either an authenticator code or a recovery code');
    const result = await this.auth.completeMfaLogin(body.challengeToken, body.code, body.recoveryCode);
    response.cookie('hookd_refresh', result.refreshToken, cookieOptions(result.expiresAt));
    const { refreshToken: _refreshToken, expiresAt: _expiresAt, ...safe } = result;
    return safe;
  }
  @Post('refresh')
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    const result = await this.auth.refresh(request.cookies?.hookd_refresh);
    response.cookie('hookd_refresh', result.refreshToken, cookieOptions(result.expiresAt));
    return { accessToken: result.accessToken };
  }
  @Post('logout')
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    await this.auth.logout(request.cookies?.hookd_refresh);
    response.clearCookie('hookd_refresh', cookieOptions());
    return { success: true };
  }
  @Post('verify-email') @Throttle({ default: { limit: 10, ttl: 60_000 } }) verifyEmail(@Body() body: VerifyEmailDto) { return this.auth.verifyEmail(body.token); }
  @Post('resend-verification') @UseGuards(AccessTokenGuard)
  resendVerification(@CurrentUser() user: AuthenticatedUser) { return this.auth.sendVerification({ id: user.sub, email: user.email }); }
  @Post('forgot-password') @Throttle({ default: { limit: 3, ttl: 60_000 } }) forgotPassword(@Body() body: RequestEmailDto) { return this.auth.requestPasswordReset(body.email); }
  @Post('reset-password') @Throttle({ default: { limit: 5, ttl: 60_000 } }) resetPassword(@Body() body: ResetPasswordDto) { return this.auth.resetPassword(body.token, body.password); }
  @Get('me') @UseGuards(AccessTokenGuard)
  me(@CurrentUser() user: AuthenticatedUser) { return this.auth.profile(user.sub); }
}