import { Module } from '@nestjs/common';
import { UploadIntelligenceController } from './upload-intelligence.controller';
import { UploadIntelligenceService } from './upload-intelligence.service';

@Module({ controllers: [UploadIntelligenceController], providers: [UploadIntelligenceService] })
export class UploadIntelligenceModule {}
