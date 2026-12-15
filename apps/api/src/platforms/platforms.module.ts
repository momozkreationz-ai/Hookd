import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformsController } from './platforms.controller';
import { PlatformOAuthService } from './platform-oauth.service';
import { PlatformRegistryService } from './platform-registry.service';

@Module({ imports: [AuthModule], controllers: [PlatformsController], providers: [PlatformOAuthService, PlatformRegistryService] })
export class PlatformsModule {}
