import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { UploadAnalysisWorkerService } from './upload-analysis-worker.service';
import { VisualFrameExtractorService } from './visual-frame-extractor.service';

@Module({ imports: [StorageModule], providers: [UploadAnalysisWorkerService, VisualFrameExtractorService] })
export class UploadAnalysisWorkerModule {}
