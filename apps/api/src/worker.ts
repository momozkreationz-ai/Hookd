import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  process.env.UPLOAD_WORKER_ENABLED = 'true';
  process.env.NOTIFICATION_WORKER_ENABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.enableShutdownHooks();
}
void bootstrap();
