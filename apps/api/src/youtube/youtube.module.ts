import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { YouTubeController } from './youtube.controller';
import { YouTubeService } from './youtube.service';
@Module({ controllers: [YouTubeController], providers: [YouTubeService, AccessTokenGuard] })
export class YouTubeModule {}