import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { AnalysisQueueService } from '../analysis-queue/analysis-queue.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analysisQueue: AnalysisQueueService,
  ) {}

  @Get()
  getLiveness(): { status: 'ok'; service: 'hookd-api' } {
    return { status: 'ok', service: 'hookd-api' };
  }

  @Get('ready')
  async getReadiness(): Promise<{
    status: 'ready';
    dependencies: { database: 'connected'; redis: 'connected' };
  }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        dependencies: { database: 'unavailable', redis: 'unknown' },
      });
    }

    try {
      await this.analysisQueue.checkConnection();
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        dependencies: { database: 'connected', redis: 'unavailable' },
      });
    }

    return { status: 'ready', dependencies: { database: 'connected', redis: 'connected' } };
  }
}
