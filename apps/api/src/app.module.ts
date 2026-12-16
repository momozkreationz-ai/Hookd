import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { YouTubeModule } from './youtube/youtube.module';
import { PlatformsModule } from './platforms/platforms.module';
import { IntelligenceModule } from './intelligence/intelligence.module';
import { UploadIntelligenceModule } from './upload-intelligence/upload-intelligence.module';
import { UploadAnalysisWorkerModule } from './upload-intelligence/upload-analysis-worker.module';
import { AnalysisQueueModule } from './analysis-queue/analysis-queue.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { BillingModule } from './billing/billing.module';
@Module({
  imports: [PrismaModule, HealthModule, AuthModule, WorkspacesModule, YouTubeModule, PlatformsModule, IntelligenceModule,
    AnalysisQueueModule, UploadIntelligenceModule, UploadAnalysisWorkerModule, DashboardModule, BillingModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
