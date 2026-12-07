import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { StorageService } from '../storage/storage.service';

export interface VisualFrameRecord {
  timestampSeconds: number;
  storageKey: string;
  width: number;
  height: number;
  contentType: 'image/jpeg';
}

@Injectable()
export class VisualFrameExtractorService {
  constructor(private readonly storage: StorageService) {}

  async extract(videoPath: string, directory: string, workspaceId: string, analysisId: string, durationSeconds: number | null, width: number, height: number): Promise<VisualFrameRecord[]> {
    if (!durationSeconds || durationSeconds <= 0) return [];
    const maximumFrames = Math.min(12, Math.max(1, Math.ceil(durationSeconds)));
    const sampleRate = Math.min(1, maximumFrames / durationSeconds);
    const outputPattern = join(directory, 'visual-frame-%02d.jpg');
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-nostdin', '-hide_banner', '-v', 'error', '-i', videoPath,
        '-vf', `fps=${sampleRate},scale=512:-2:force_original_aspect_ratio=decrease`,
        '-frames:v', String(maximumFrames), '-q:v', '5', '-an', '-sn', '-dn', '-y', outputPattern,
      ], { stdio: 'ignore' });
      child.on('error', reject);
      child.on('close', code => code === 0 ? resolve() : reject(new Error('Representative video frame extraction failed')));
    });
    const names = (await readdir(directory)).filter(name => /^visual-frame-\d+\.jpg$/.test(name)).sort();
    const frames: VisualFrameRecord[] = [];
    try {
      for (let index = 0; index < names.length; index += 1) {
      const fileName = names[index];
      if (!fileName) continue;
      const storageKey = `workspaces/${workspaceId}/upload-analyses/${analysisId}/visual-frames/frame-${String(index + 1).padStart(2, '0')}.jpg`;
      await this.storage.putPrivateImage(storageKey, await readFile(join(directory, fileName)));
      frames.push({
        timestampSeconds: Math.min(durationSeconds, index / sampleRate),
        storageKey, width: Math.min(width || 512, 512),
        height: Math.max(1, Math.round((Math.min(width || 512, 512) * (height || 1)) / (width || 1))),
        contentType: 'image/jpeg',
      });
      }
      return frames;
    } catch (error) {
      await Promise.allSettled(frames.map(frame => this.storage.deletePrivateObject(frame.storageKey)));
      throw error;
    }
  }
}
