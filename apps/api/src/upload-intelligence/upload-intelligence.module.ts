import { Module } from '@nestjs/common';
import { AnalysisQueueModule } from '../analysis-queue/analysis-queue.module';
import { UploadIntelligenceController } from './upload-intelligence.controller';
import { UploadIntelligenceService } from './upload-intelligence.service';
import { StorageModule } from '../storage/storage.module';

@Module({ imports: [StorageModule, AnalysisQueueModule], controllers: [UploadIntelligenceController], providers: [UploadIntelligenceService] })
export class UploadIntelligenceModule {}