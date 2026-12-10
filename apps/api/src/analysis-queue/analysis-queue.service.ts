import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { Queue } from 'bullmq';

export const UPLOAD_ANALYSIS_QUEUE = 'upload-analysis';

@Injectable()
export class AnalysisQueueService implements OnModuleDestroy {
  private queue?: Queue;

  private getQueue(): Queue {
    if (!this.queue) {
      const redisUrl = process.env.REDIS_URL;
      if (!redisUrl) throw new ServiceUnavailableException('Analysis queue is not configured');
      const parsed = new URL(redisUrl);
      this.queue = new Queue(UPLOAD_ANALYSIS_QUEUE, {
        connection: {
          host: parsed.hostname,
          port: Number(parsed.port || 6379),
          username: parsed.username || undefined,
          password: parsed.password || undefined,
          ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
          ...(parsed.pathname.length > 1 ? { db: Number(parsed.pathname.slice(1)) } : {}),
          maxRetriesPerRequest: null,
        },
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        },
      });
    }
    return this.queue;
  }

  async checkConnection(): Promise<void> {
    const client = await this.getQueue().client;
    let timeout: NodeJS.Timeout | undefined;
    try {
      const response = await Promise.race([
        client.ping(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Redis health check timed out')), 2000);
        }),
      ]);
      if (response !== 'PONG') throw new Error('Redis did not respond to health check');
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  async enqueue(analysisId: string): Promise<void> {
    await this.getQueue().add('inspect-video', { analysisId }, { jobId: analysisId });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
  }
}
