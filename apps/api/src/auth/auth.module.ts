import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { EmailModule } from '../email/email.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AccessTokenGuard } from './access-token.guard';
/** Shared authentication providers. Export JwtModule so importing feature modules can resolve AccessTokenGuard's JwtService dependency. */
@Module({ imports: [JwtModule.register({}), EmailModule], controllers: [AuthController], providers: [AuthService, AccessTokenGuard], exports: [AccessTokenGuard, JwtModule] })
export class AuthModule {}