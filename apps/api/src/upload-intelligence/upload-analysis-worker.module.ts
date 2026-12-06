import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { UploadAnalysisWorkerService } from './upload-analysis-worker.service';

@Module({ imports: [StorageModule], providers: [UploadAnalysisWorkerService] })
export class UploadAnalysisWorkerModule {}
