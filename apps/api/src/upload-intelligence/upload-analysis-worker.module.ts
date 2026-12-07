import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { UploadAnalysisWorkerService } from './upload-analysis-worker.service';
import { VisualFrameExtractorService } from './visual-frame-extractor.service';
import { VisualStructureAnalyzerService } from './visual-structure-analyzer.service';
import { AiVideoAnalyzerService } from './ai-video-analyzer.service';
import { UploadRetentionService } from './upload-retention.service';
import { OpenAiMultimodalProvider } from './ai-multimodal-provider';

@Module({ imports: [StorageModule], providers: [UploadAnalysisWorkerService, VisualFrameExtractorService, VisualStructureAnalyzerService, OpenAiMultimodalProvider, AiVideoAnalyzerService, UploadRetentionService] })
export class UploadAnalysisWorkerModule {}
