import { Module } from '@nestjs/common';
import { AnalysisQueueModule } from '../analysis-queue/analysis-queue.module';
import { HealthController } from './health.controller';

@Module({
  imports: [AnalysisQueueModule],
  controllers: [HealthController],
})
export class HealthModule {}
