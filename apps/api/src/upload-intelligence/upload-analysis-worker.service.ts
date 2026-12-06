import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Worker, Job } from 'bullmq';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { UPLOAD_ANALYSIS_QUEUE } from '../analysis-queue/analysis-queue.service';

interface ProbeStream { codec_type?: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string; }
interface ProbeResult { format?: { duration?: string }; streams?: ProbeStream[]; }

@Injectable()
export class UploadAnalysisWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(UploadAnalysisWorkerService.name);
  private worker?: Worker;

  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  onModuleInit(): void {
    if (process.env.UPLOAD_WORKER_ENABLED !== 'true') return;
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) throw new Error('REDIS_URL is required when UPLOAD_WORKER_ENABLED=true');
    const parsed = new URL(redisUrl);
    this.worker = new Worker(UPLOAD_ANALYSIS_QUEUE, async (job: Job<{ analysisId: string }>) => this.process(job.data.analysisId), {
      connection: {
        host: parsed.hostname, port: Number(parsed.port || 6379),
        username: parsed.username || undefined, password: parsed.password || undefined,
        ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
        ...(parsed.pathname.length > 1 ? { db: Number(parsed.pathname.slice(1)) } : {}),
        maxRetriesPerRequest: null,
      },
      concurrency: Number(process.env.UPLOAD_WORKER_CONCURRENCY || 1),
    });
    this.worker.on('failed', (job, error) => this.logger.error(`Analysis job ${job?.id ?? 'unknown'} failed: ${error.message}`));
  }

  private probe(path: string): Promise<ProbeResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.env.FFPROBE_PATH || 'ffprobe', [
        '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate', '-of', 'json', path,
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; if (stdout.length > 1_000_000) child.kill(); });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; if (stderr.length > 20_000) stderr = stderr.slice(-20_000); });
      child.on('error', reject);
      child.on('close', code => {
        if (code !== 0) return reject(new Error(`Video probe failed: ${stderr.slice(0, 500) || 'unsupported or invalid media'}`));
        try { resolve(JSON.parse(stdout) as ProbeResult); } catch { reject(new Error('Video probe returned invalid metadata')); }
      });
    });
  }

  private async process(analysisId: string): Promise<void> {
    const row = await this.prisma.uploadAnalysis.findUnique({ where: { id: analysisId } });
    if (!row || row.status === 'CANCELLED' || row.status === 'COMPLETED') return;
    if (!row.uploadedAt || !row.assetStorageKey) throw new Error('Verified uploaded asset is missing');
    await this.prisma.uploadAnalysis.update({ where: { id: analysisId }, data: { status: 'ANALYZING', failureCode: null } });
    const directory = await mkdtemp(join(tmpdir(), 'hookd-analysis-'));
    const filePath = join(directory, 'source-video');
    try {
      await this.storage.downloadObjectToFile(row.assetStorageKey, filePath);
      const file = await stat(filePath);
      if (file.size !== Number(row.fileSizeBytes)) throw new Error('Stored video size differs from the verified upload');
      const probe = await this.probe(filePath);
      const streams = probe.streams ?? [];
      const video = streams.find(stream => stream.codec_type === 'video');
      if (!video) throw new Error('Uploaded media contains no video stream');
      const duration = Number(probe.format?.duration);
      const seconds = Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null;
      const resolution = video.width && video.height ? `${video.width}×${video.height}` : 'Unknown';
      const hasAudio = streams.some(stream => stream.codec_type === 'audio');
      const findings = [{
        analysisId, category: 'MEDIA_TECHNICAL', title: 'Video technical profile',
        explanation: `Hookd verified and inspected the uploaded media. Video stream: ${resolution}; codec: ${video.codec_name ?? 'unknown'}; duration: ${seconds === null ? 'unavailable' : `${seconds}s`}; audio track: ${hasAudio ? 'present' : 'not detected'}.`,
        recommendation: hasAudio ? 'Technical inspection is complete. Content-level hook, pacing, speech, topic and competitor recommendations require the next intelligence-processing stage.' : 'No audio track was detected. Confirm this is intentional before publishing; content-level recommendations require the next intelligence-processing stage.',
        evidence: { width: video.width ?? null, height: video.height ?? null, resolution, videoCodec: video.codec_name ?? null, frameRate: video.avg_frame_rate ?? null, durationSeconds: seconds, hasAudio, fileSizeBytes: file.size, inspectedAt: new Date().toISOString() },
        confidence: 'HIGH' as const, priority: 1,
      }];
      await this.prisma.$transaction([
        this.prisma.uploadAnalysisFinding.deleteMany({ where: { analysisId, category: 'MEDIA_TECHNICAL' } }),
        this.prisma.uploadAnalysisFinding.createMany({ data: findings }),
        this.prisma.uploadAnalysis.update({ where: { id: analysisId }, data: { status: 'COMPLETED', durationSeconds: seconds ?? row.durationSeconds, completedAt: new Date(), failureCode: null } }),
        this.prisma.auditLog.create({ data: { workspaceId: row.workspaceId, actorUserId: row.createdByUserId, action: 'upload_analysis.media_inspected', resource: 'upload_analysis', resourceId: analysisId, metadata: { resolution, durationSeconds: seconds, hasAudio } } }),
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Media inspection failed';
      await this.prisma.uploadAnalysis.update({ where: { id: analysisId }, data: { status: 'FAILED', failureCode: 'MEDIA_INSPECTION_FAILED' } });
      await this.prisma.auditLog.create({ data: { workspaceId: row.workspaceId, actorUserId: row.createdByUserId, action: 'upload_analysis.media_inspection_failed', resource: 'upload_analysis', resourceId: analysisId, metadata: { reason: message.slice(0, 500) } } });
      throw error;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  async onModuleDestroy(): Promise<void> { await this.worker?.close(); }
}
