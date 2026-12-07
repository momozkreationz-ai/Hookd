import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';

export interface VisualInterval {
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
}

export interface VisualStructureResult {
  status: 'SUCCEEDED' | 'UNAVAILABLE';
  sampledFramesPerSecond: number;
  sceneChangeCount: number;
  sceneChangeTimestampsSeconds: number[];
  blackIntervalCount: number;
  blackIntervals: VisualInterval[];
  freezeIntervalCount: number;
  freezeIntervals: VisualInterval[];
  limitation?: string;
}

const MAX_RECORDED_EVENTS = 50;
const MAX_OUTPUT_CHARS = 250_000;

function intervalsFromLog(log: string, kind: 'black' | 'freeze'): VisualInterval[] {
  const pattern = kind === 'black'
    ? /black_start:([0-9.]+)\s+black_end:([0-9.]+)\s+black_duration:([0-9.]+)/g
    : /freeze_start:([0-9.]+)\s+freeze_end:([0-9.]+)\s+freeze_duration:([0-9.]+)/g;
  const intervals: VisualInterval[] = [];
  for (const match of log.matchAll(pattern)) {
    const startSeconds = Number(match[1]);
    const endSeconds = Number(match[2]);
    const durationSeconds = Number(match[3]);
    if (![startSeconds, endSeconds, durationSeconds].every(Number.isFinite) || endSeconds < startSeconds) continue;
    intervals.push({ startSeconds, endSeconds, durationSeconds });
    if (intervals.length >= MAX_RECORDED_EVENTS) break;
  }
  return intervals;
}

@Injectable()
export class VisualStructureAnalyzerService {
  async analyze(videoPath: string): Promise<VisualStructureResult> {
    return new Promise(resolve => {
      const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-nostdin', '-hide_banner', '-v', 'info', '-i', videoPath,
        '-vf', 'fps=2,scale=320:-2,blackdetect=d=1:pix_th=0.10,freezedetect=n=-50dB:d=3,scdet=threshold=12,metadata=print',
        '-an', '-sn', '-dn', '-f', 'null', '-',
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const append = (current: string, chunk: unknown): string => {
        const next = current + String(chunk);
        return next.length > MAX_OUTPUT_CHARS ? next.slice(-MAX_OUTPUT_CHARS) : next;
      };
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout = append(stdout, chunk); });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr = append(stderr, chunk); });
      let settled = false;
      const unavailable = (reason: string) => {
        if (settled) return;
        settled = true;
        resolve({
          status: 'UNAVAILABLE', sampledFramesPerSecond: 2, sceneChangeCount: 0,
          sceneChangeTimestampsSeconds: [], blackIntervalCount: 0, blackIntervals: [],
          freezeIntervalCount: 0, freezeIntervals: [], limitation: reason.slice(0, 240),
        });
      };
      child.on('error', () => unavailable('FFmpeg visual-structure filters could not be started'));
      child.on('close', code => {
        if (settled) return;
        if (code !== 0) return unavailable('FFmpeg visual-structure analysis was unavailable for this media or runtime');
        const sceneTimes: number[] = [];
        for (const match of stdout.matchAll(/lavfi\.scd\.time=([0-9.]+)/g)) {
          const time = Number(match[1]);
          if (Number.isFinite(time) && !sceneTimes.includes(time)) sceneTimes.push(time);
          if (sceneTimes.length >= MAX_RECORDED_EVENTS) break;
        }
        const blackIntervals = intervalsFromLog(stderr, 'black');
        const freezeIntervals = intervalsFromLog(stderr, 'freeze');
        settled = true;
        resolve({
          status: 'SUCCEEDED',
          sampledFramesPerSecond: 2,
          sceneChangeCount: sceneTimes.length,
          sceneChangeTimestampsSeconds: sceneTimes,
          blackIntervalCount: blackIntervals.length,
          blackIntervals,
          freezeIntervalCount: freezeIntervals.length,
          freezeIntervals,
        });
      });
    });
  }
}
