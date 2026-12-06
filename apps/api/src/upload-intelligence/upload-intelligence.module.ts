import { Module } from '@nestjs/common';
import { UploadIntelligenceController } from './upload-intelligence.controller';
import { UploadIntelligenceService } from './upload-intelligence.service';
import { StorageModule } from '../storage/storage.module';

@Module({ imports: [StorageModule], controllers: [UploadIntelligenceController], providers: [UploadIntelligenceService] })
export class UploadIntelligenceModule {}
