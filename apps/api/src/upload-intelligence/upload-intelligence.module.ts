import { Module } from '@nestjs/common';
import { AnalysisQueueModule } from '../analysis-queue/analysis-queue.module';
import { UploadIntelligenceController } from './upload-intelligence.controller';
import { UploadIntelligenceService } from './upload-intelligence.service';
import { StorageModule } from '../storage/storage.module';
import { BillingModule } from '../billing/billing.module';
import { AuthModule } from '../auth/auth.module';
import { UploadFeatureGuard } from './upload-feature.guard';

@Module({ imports: [StorageModule, AnalysisQueueModule, BillingModule, AuthModule], controllers: [UploadIntelligenceController], providers: [UploadIntelligenceService, UploadFeatureGuard] })
export class UploadIntelligenceModule {}