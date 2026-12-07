import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Worker, Job } from 'bullmq';
import { Prisma } from '@prisma/client';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { UPLOAD_ANALYSIS_QUEUE } from '../analysis-queue/analysis-queue.service';
import { deriveTranscriptSignals } from './transcript-signals';
import { VisualFrameExtractorService } from './visual-frame-extractor.service';
import { VisualStructureAnalyzerService } from './visual-structure-analyzer.service';
import { AiVideoAnalyzerService } from './ai-video-analyzer.service';

interface ProbeStream { codec_type?: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string; }
interface ProbeResult { format?: { duration?: string }; streams?: ProbeStream[]; }
interface TranscriptionSegment { start: number; end: number; text: string; }
interface TranscriptionResult { text?: string; segments?: TranscriptionSegment[]; }
interface TranscriptionOutcome { text: string | null; segments: TranscriptionSegment[] | null; status: 'SUCCEEDED' | 'SKIPPED' | 'FAILED'; reason?: string; }

@Injectable()
export class UploadAnalysisWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(UploadAnalysisWorkerService.name);
  private worker?: Worker;

  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly visualFrames: VisualFrameExtractorService, private readonly visualStructure: VisualStructureAnalyzerService, private readonly aiAnalyzer: AiVideoAnalyzerService) {}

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

  private extractAudio(videoPath: string, audioPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-nostdin', '-v', 'error', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', audioPath,
      ], { stdio: 'ignore' });
      child.on('error', reject);
      child.on('close', code => code === 0 ? resolve() : reject(new Error('Audio extraction failed')));
    });
  }

  private async transcribe(audioPath: string): Promise<TranscriptionOutcome> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return { text: null, segments: null, status: 'SKIPPED', reason: 'OPENAI_API_KEY is not configured' };
    try {
      const audioInfo = await stat(audioPath);
      if (audioInfo.size === 0) return { text: null, segments: null, status: 'SKIPPED', reason: 'No audio stream was extracted' };
      if (audioInfo.size > 24 * 1024 * 1024) return { text: null, segments: null, status: 'SKIPPED', reason: 'Compressed audio exceeds the 24 MB single-request transcription limit' };
      const bytes = await readFile(audioPath);
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(bytes)], { type: 'audio/mpeg' }), 'audio.mp3');
      form.append('model', process.env.OPENAI_TRANSCRIPTION_MODEL || 'whisper-1');
      form.append('response_format', 'verbose_json');
      const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form,
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 500);
        throw new Error(`Transcription provider returned ${response.status}: ${detail}`);
      }
      const result = await response.json() as TranscriptionResult;
      const text = result.text?.trim();
      if (!text) return { text: null, segments: null, status: 'SKIPPED', reason: 'Provider returned an empty transcript' };
      return { text, segments: Array.isArray(result.segments) ? result.segments.filter(segment => Number.isFinite(segment.start) && Number.isFinite(segment.end) && segment.end >= segment.start && typeof segment.text === 'string').map(segment => ({ start: segment.start, end: segment.end, text: segment.text.slice(0, 2000) })) : null, status: 'SUCCEEDED' };
    } catch (error) {
      return { text: null, segments: null, status: 'FAILED', reason: error instanceof Error ? error.message.slice(0, 500) : 'Transcription request failed' };
    }
  }

  private async process(analysisId: string): Promise<void> {
    const row = await this.prisma.uploadAnalysis.findUnique({ where: { id: analysisId } });
    if (!row || row.status === 'CANCELLED' || row.status === 'COMPLETED') return;
    if (!row.uploadedAt || !row.assetStorageKey) throw new Error('Verified uploaded asset is missing');
    const claimed = await this.prisma.uploadAnalysis.updateMany({
      where: { id: analysisId, status: { in: ['QUEUED', 'FAILED'] } },
      data: { status: 'ANALYZING', failureCode: null },
    });
    if (claimed.count === 0) return;
    const directory = await mkdtemp(join(tmpdir(), 'hookd-analysis-'));
    const filePath = join(directory, 'source-video');
    let extractedFrameKeys: string[] = [];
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
      const extractedFrames = await this.visualFrames.extract(filePath, directory, row.workspaceId, analysisId, seconds, video.width ?? 512, video.height ?? 288);
      extractedFrameKeys = extractedFrames.map(frame => frame.storageKey);
      if (extractedFrames.length) {
        const retentionDays = Math.min(365, Math.max(1, Number.parseInt(process.env.UPLOAD_DERIVED_ASSET_RETENTION_DAYS || '30', 10) || 30));
        await this.prisma.uploadAnalysis.update({ where: { id: analysisId }, data: {
          visualFrames: extractedFrames as unknown as Prisma.InputJsonValue,
          derivedAssetsExpiresAt: new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000),
        } });
      }
      const visualStructure = await this.visualStructure.analyze(filePath);
      let transcription: TranscriptionOutcome = { text: null, segments: null, status: 'SKIPPED', reason: hasAudio ? 'Transcription was not attempted' : 'No audio stream detected' };
      if (hasAudio) {
        const audioPath = join(directory, 'audio.mp3');
        try {
          await this.extractAudio(filePath, audioPath);
          transcription = await this.transcribe(audioPath);
        } catch (error) {
          transcription = { text: null, segments: null, status: 'FAILED', reason: error instanceof Error ? error.message.slice(0, 500) : 'Audio extraction failed' };
        }
      }
      const localFrameNames = (await readdir(directory)).filter(name => /^visual-frame-\\d+\\.jpg$/.test(name)).sort();
      const aiFrames = await Promise.all(extractedFrames.slice(0, 6).map(async (frame, index) => {
        const name = localFrameNames[index];
        return name ? { timestampSeconds: frame.timestampSeconds, bytes: await readFile(join(directory, name)) } : null;
      }));
      const aiResult = await this.aiAnalyzer.analyze({
        consented: row.aiConsentAt !== null, title: row.title, description: row.description, tags: row.tags, durationSeconds: seconds,
        transcript: transcription.text, frames: aiFrames.filter((frame): frame is NonNullable<typeof frame> => frame !== null),
      });
      const findings: Prisma.UploadAnalysisFindingCreateManyInput[] = [{
        analysisId, category: 'MEDIA_TECHNICAL', title: 'Video technical profile',
        explanation: `Hookd verified and inspected the uploaded media. Video stream: ${resolution}; codec: ${video.codec_name ?? 'unknown'}; duration: ${seconds === null ? 'unavailable' : `${seconds}s`}; audio track: ${hasAudio ? 'present' : 'not detected'}.`,
        recommendation: hasAudio ? 'Technical inspection is complete. Review the transcript and any consented AI findings below; competitor comparisons require a separately connected evidence dataset.' : 'No audio track was detected. Confirm this is intentional before publishing; content-level recommendations require further analysis.',
        evidence: { width: video.width ?? null, height: video.height ?? null, resolution, videoCodec: video.codec_name ?? null, frameRate: video.avg_frame_rate ?? null, durationSeconds: seconds, hasAudio, fileSizeBytes: file.size, inspectedAt: new Date().toISOString() } as Prisma.InputJsonObject,
        confidence: 'HIGH' as const, priority: 1,
      }];
      if (transcription.text) findings.push({
        analysisId, category: 'SPEECH_TRANSCRIPT', title: 'Spoken content transcript',
        explanation: `Speech transcription completed with ${transcription.text.trim().split(/\\s+/).filter(Boolean).length} words. The transcript is stored with this analysis for subsequent content understanding.`,
        recommendation: 'Review the transcript for accuracy. Where AI interpretation was separately authorized and available, related evidence-backed findings appear below.',
        evidence: { wordCount: transcription.text.trim().split(/\\s+/).filter(Boolean).length, excerpt: transcription.text.slice(0, 700), providerModel: process.env.OPENAI_TRANSCRIPTION_MODEL || 'whisper-1', timedSegmentCount: transcription.segments?.length ?? 0 } as Prisma.InputJsonObject,
        confidence: 'MEDIUM' as const, priority: 2,
      });
      if (extractedFrames.length) findings.push({
        analysisId, category: 'VISUAL_KEYFRAMES', title: 'Representative visual frames extracted',
        explanation: `Hookd sampled ${extractedFrames.length} evenly spaced frames from the uploaded video and stored them privately for subsequent visual review.`,
        recommendation: 'Review sampled frames for visual context, on-screen text, scene variety and thumbnail candidates. Consented AI findings may interpret these samples, but cannot represent every frame in the full video.',
        evidence: { frameCount: extractedFrames.length, timestampsSeconds: extractedFrames.map(frame => frame.timestampSeconds), sampling: 'evenly_spaced_max_12', imageWidthLimit: 512 },
        confidence: 'HIGH' as const, priority: 3,
      });
      if (visualStructure.status === 'SUCCEEDED' && (visualStructure.sceneChangeCount || visualStructure.blackIntervalCount || visualStructure.freezeIntervalCount)) findings.push({
        analysisId, category: 'VISUAL_STRUCTURE', title: 'Visual structure signals',
        explanation: `A deterministic scan sampled the video at 2 frames per second and detected ${visualStructure.sceneChangeCount} scene-change candidates, ${visualStructure.blackIntervalCount} black-screen intervals and ${visualStructure.freezeIntervalCount} possible freeze intervals.`,
        recommendation: 'Review the flagged timestamps in context. Scene-change candidates and black/freeze thresholds are technical clues, not judgements of editing quality, storytelling or viewer retention.',
        evidence: { sampledFramesPerSecond: visualStructure.sampledFramesPerSecond, sceneChangeCount: visualStructure.sceneChangeCount, sceneChangeTimestampsSeconds: visualStructure.sceneChangeTimestampsSeconds, blackIntervalCount: visualStructure.blackIntervalCount, blackIntervals: visualStructure.blackIntervals, freezeIntervalCount: visualStructure.freezeIntervalCount, freezeIntervals: visualStructure.freezeIntervals, thresholds: { sceneChangeScore: 12, blackDurationSeconds: 1, freezeDurationSeconds: 3, freezeNoiseDb: -50 } } as unknown as Prisma.InputJsonObject,
        confidence: 'MEDIUM' as const, priority: 4,
      });
      if (transcription.text) {
        for (const signal of deriveTranscriptSignals(transcription.text)) {
          findings.push({
            analysisId, category: 'SPEECH_INSIGHT', title: signal.title,
            explanation: signal.explanation, recommendation: signal.recommendation,
            evidence: signal.evidence, confidence: 'LOW', priority: signal.priority,
          });
        }
      }
      for (const insight of aiResult.findings) {
        findings.push({
          analysisId, category: 'AI_CONTENT_INSIGHT', title: insight.title,
          explanation: insight.explanation, recommendation: insight.recommendation,
          evidence: { source: 'multimodal_ai', category: insight.category, promptVersion: aiResult.promptVersion, ...insight.evidence } as Prisma.InputJsonObject,
          confidence: insight.confidence, priority: 5,
        });
      }
      await this.prisma.$transaction([
        this.prisma.uploadAnalysisFinding.deleteMany({ where: { analysisId, category: { in: ['MEDIA_TECHNICAL', 'SPEECH_TRANSCRIPT', 'SPEECH_INSIGHT', 'VISUAL_KEYFRAMES', 'VISUAL_STRUCTURE', 'AI_CONTENT_INSIGHT'] } } }),
        this.prisma.uploadAnalysisFinding.createMany({ data: findings }),
        this.prisma.uploadAnalysis.update({ where: { id: analysisId }, data: {
          status: 'COMPLETED', durationSeconds: seconds ?? row.durationSeconds, completedAt: new Date(), failureCode: null,
          transcriptText: transcription.text, transcriptSegments: transcription.segments ? transcription.segments as unknown as Prisma.InputJsonValue : Prisma.JsonNull, visualFrames: extractedFrames.length ? extractedFrames as unknown as Prisma.InputJsonValue : Prisma.JsonNull, transcriptionStatus: transcription.status,
          aiAnalysisStatus: aiResult.status, aiProvider: aiResult.provider, aiModel: aiResult.model,
          aiPromptVersion: aiResult.promptVersion, aiInputTokens: aiResult.inputTokens,
          aiOutputTokens: aiResult.outputTokens, aiEstimatedCostUsd: aiResult.estimatedCostUsd,
          aiAnalyzedAt: aiResult.status === 'SUCCEEDED' ? new Date() : null,
          derivedAssetsExpiresAt: extractedFrames.length ? new Date(Date.now() + Math.min(365, Math.max(1, Number.parseInt(process.env.UPLOAD_DERIVED_ASSET_RETENTION_DAYS || '30', 10) || 30)) * 24 * 60 * 60 * 1000) : null,
        } }),
        this.prisma.auditLog.create({ data: { workspaceId: row.workspaceId, actorUserId: row.createdByUserId, action: 'upload_analysis.media_inspected', resource: 'upload_analysis', resourceId: analysisId, metadata: { resolution, durationSeconds: seconds, hasAudio, transcriptionStatus: transcription.status, transcriptionReason: transcription.reason ?? null, visualFrameCount: extractedFrames.length, visualStructureStatus: visualStructure.status, sceneChangeCount: visualStructure.sceneChangeCount, blackIntervalCount: visualStructure.blackIntervalCount, freezeIntervalCount: visualStructure.freezeIntervalCount, aiAnalysisStatus: aiResult.status, aiProvider: aiResult.provider, aiModel: aiResult.model, aiPromptVersion: aiResult.promptVersion, aiInputTokens: aiResult.inputTokens, aiOutputTokens: aiResult.outputTokens, aiEstimatedCostUsd: aiResult.estimatedCostUsd?.toString() ?? null, aiFindingCount: aiResult.findings.length, aiReason: aiResult.reason ?? null } } }),
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Media inspection failed';
      const frameCleanup = await Promise.allSettled(extractedFrameKeys.map(key => this.storage.deletePrivateObject(key)));
      if (frameCleanup.every(result => result.status === 'fulfilled') && extractedFrameKeys.length) {
        await this.prisma.uploadAnalysis.update({ where: { id: analysisId }, data: { visualFrames: Prisma.DbNull, derivedAssetsExpiresAt: null } });
      }
      const sourceRetentionHours = Math.min(720, Math.max(1, Number.parseInt(process.env.UPLOAD_SOURCE_VIDEO_RETENTION_HOURS || '24', 10) || 24));
      await this.prisma.uploadAnalysis.update({ where: { id: analysisId }, data: { status: 'FAILED', failureCode: 'MEDIA_INSPECTION_FAILED', assetExpiresAt: new Date(Date.now() + sourceRetentionHours * 60 * 60 * 1000) } });
      await this.prisma.auditLog.create({ data: { workspaceId: row.workspaceId, actorUserId: row.createdByUserId, action: 'upload_analysis.media_inspection_failed', resource: 'upload_analysis', resourceId: analysisId, metadata: { reason: message.slice(0, 500) } } });
      throw error;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  async onModuleDestroy(): Promise<void> { await this.worker?.close(); }
}
