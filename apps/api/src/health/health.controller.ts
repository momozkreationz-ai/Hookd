import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  getLiveness(): { status: 'ok'; service: 'hookd-api' } {
    return { status: 'ok', service: 'hookd-api' };
  }

  @Get('ready')
  async getReadiness(): Promise<{
    status: 'ready';
    dependencies: { database: 'connected' };
  }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ready', dependencies: { database: 'connected' } };
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        dependencies: { database: 'unavailable' },
      });
    }
  }
}