import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { YouTubeController } from './youtube.controller';
import { YouTubeService } from './youtube.service';
@Module({ imports: [AuthModule], controllers: [YouTubeController], providers: [YouTubeService] })
export class YouTubeModule {}