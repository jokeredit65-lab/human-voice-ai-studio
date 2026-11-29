import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AudioExportFormat, GeneratedAudioResult } from '../../src/shared/types.ts';

const execFileAsync = promisify(execFile);

export const AUDIO_BASE_DIR = path.resolve('/tmp/human-voice-studio');
const AUDIO_TTL_MS = 1000 * 60 * 30; // 30 minutes session retention

export interface StoredAudioRecord {
  id: string;
  mp3Path: string;
  wavPath: string | null;
  createdAtMs: number;
  metadata: GeneratedAudioResult;
  segmentAudioIds?: string[];
}

const audioRegistry = new Map<string, StoredAudioRecord>();

function assertSafePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(AUDIO_BASE_DIR + path.sep)) {
    throw new Error('Unsafe filesystem path rejected.');
  }
  return resolved;
}

export async function ensureAudioWorkspace(): Promise<void> {
  await fs.mkdir(AUDIO_BASE_DIR, { recursive: true });
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 4000 });
    return true;
  } catch {
    return false;
  }
}

export function getStoredAudio(id: string): StoredAudioRecord | undefined {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(id)) {
    return undefined;
  }
  return audioRegistry.get(id);
}

export function getActiveAudioCount(): number {
  return audioRegistry.size;
}

export async function deleteStoredAudio(id: string): Promise<boolean> {
  const record = getStoredAudio(id);
  if (!record) return false;

  audioRegistry.delete(id);
  const pathsToDelete = [record.mp3Path, record.wavPath].filter((p): p is string => Boolean(p));
  for (const p of pathsToDelete) {
    try {
      const safe = assertSafePath(p);
      await fs.unlink(safe);
    } catch {
      // Ignore already-deleted file
    }
  }
  return true;
}

export async function cleanupExpiredAudio(): Promise<number> {
  const now = Date.now();
  let removed = 0;
  for (const [id, record] of audioRegistry.entries()) {
    if (now - record.createdAtMs > AUDIO_TTL_MS) {
      await deleteStoredAudio(id);
      removed += 1;
    }
  }
  return removed;
}

async function createSilenceMp3File(
  durationMs: number,
  targetPath: string,
  bitrate: '128k' | '192k' = '192k'
): Promise<void> {
  const safeOut = assertSafePath(targetPath);
  const seconds = Math.max(0.05, Math.min(durationMs / 1000, 10)).toFixed(3);
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-f', 'lavfi',
      '-i', 'anullsrc=r=44100:cl=mono',
      '-t', seconds,
      '-c:a', 'libmp3lame',
      '-b:a', bitrate,
      '-ar', '44100',
      '-ac', '1',
      safeOut,
    ],
    { timeout: 15000 }
  );
}

/**
 * Normalizes a speech clip (MP3 or WAV) with gentle broadcast loudness leveling (loudnorm)
 * and uniform 44.1kHz mono MP3 stream parameters so mixed providers and languages
 * maintain consistent studio clarity and smooth transitions.
 */
async function normalizeSpeechSegmentFile(
  inputPath: string,
  outputPath: string,
  options?: { rate?: number; volumePct?: number; bitrate?: '128k' | '192k' }
): Promise<void> {
  const safeIn = assertSafePath(inputPath);
  const safeOut = assertSafePath(outputPath);
  const bitrate = options?.bitrate ?? '192k';

  const filters: string[] = [];
  const rate = options?.rate;
  if (typeof rate === 'number' && Number.isFinite(rate) && Math.abs(rate - 1.0) >= 0.02) {
    // Clamp to valid FFmpeg atempo range [0.5, 2.0]
    const clampedRate = Math.max(0.5, Math.min(2.0, rate));
    filters.push(`atempo=${clampedRate.toFixed(2)}`);
  }

  const volumePct = options?.volumePct;
  if (typeof volumePct === 'number' && Number.isFinite(volumePct) && Math.abs(volumePct - 100) >= 2) {
    const gain = Math.max(0.4, Math.min(1.8, volumePct / 100));
    filters.push(`volume=${gain.toFixed(2)}`);
  }

  // Remove sub-audible DC offset / boundary thumps before loudness normalization
  filters.push('highpass=f=40');
  filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i', safeIn,
      '-af', filters.join(','),
      '-c:a', 'libmp3lame',
      '-b:a', bitrate,
      '-ar', '44100',
      '-ac', '1',
      safeOut,
    ],
    { timeout: 45000 }
  );
}

/**
 * Extracts genuine audio duration (in seconds) and normalized amplitude peaks [0..1]
 * by decoding MP3 to raw signed 16-bit PCM via FFmpeg.
 */
export async function analyzeAudioWaveform(
  mp3Path: string,
  barCount = 120
): Promise<{ durationSec: number; peaks: number[] }> {
  const safePath = assertSafePath(mp3Path);
  const sampleRate = 8000;

  const { stdout } = await execFileAsync(
    'ffmpeg',
    [
      '-v', 'error',
      '-i', safePath,
      '-f', 's16le',
      '-acodec', 'pcm_s16le',
      '-ac', '1',
      '-ar', String(sampleRate),
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 128 * 1024 * 1024, timeout: 60000 }
  );

  const pcmBuffer = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
  const totalSamples = Math.floor(pcmBuffer.length / 2);
  const durationSec = Number((totalSamples / sampleRate).toFixed(2));

  if (totalSamples === 0) {
    return { durationSec: 0, peaks: new Array(barCount).fill(0.08) };
  }

  const samplesPerBar = Math.max(1, Math.floor(totalSamples / barCount));
  const peaks: number[] = [];
  let maxPeak = 1;

  for (let b = 0; b < barCount; b++) {
    const startSample = b * samplesPerBar;
    const endSample = Math.min(totalSamples, startSample + samplesPerBar);
    let peak = 0;

    for (let s = startSample; s < endSample; s += 2) {
      const sampleVal = Math.abs(pcmBuffer.readInt16LE(s * 2));
      if (sampleVal > peak) peak = sampleVal;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  const normalized = peaks.map((p) => {
    const ratio = p / maxPeak;
    return Number(Math.max(0.06, Math.min(1, ratio)).toFixed(3));
  });

  return { durationSec, peaks: normalized };
}

export interface MergeSegmentInput {
  audioBuffer?: Buffer;
  mp3Buffer?: Buffer;
  ext?: 'mp3' | 'wav';
  pauseAfterMs: number;
  rate?: number;
  volumePct?: number;
}

/**
 * Merges ordered MP3/WAV buffers with consistent volume leveling and genuine FFmpeg
 * silence segments into a single standards-compliant 44.1kHz mono MP3 file.
 */
export async function mergeAudioSegments(
  segments: MergeSegmentInput[],
  options?: { audioQuality?: 'standard' | 'high' }
): Promise<{
  id: string;
  mp3Path: string;
  sizeBytesMp3: number;
  durationSec: number;
  peaks: number[];
}> {
  if (segments.length === 0) {
    throw new Error('No audio segments provided to merge.');
  }

  const bitrate: '128k' | '192k' = options?.audioQuality === 'standard' ? '128k' : '192k';
  await ensureAudioWorkspace();
  const id = `aud_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const jobDir = assertSafePath(path.join(AUDIO_BASE_DIR, `job_${id}`));
  const finalMp3Path = assertSafePath(path.join(AUDIO_BASE_DIR, `${id}.mp3`));

  await fs.mkdir(jobDir, { recursive: true });

  try {
    if (segments.length === 1 && segments[0].pauseAfterMs <= 0) {
      const segExt = segments[0].ext ?? 'mp3';
      const buf = segments[0].audioBuffer ?? segments[0].mp3Buffer;
      if (!buf) throw new Error('Empty audio segment buffer.');
      const rawIn = assertSafePath(path.join(jobDir, `single_raw.${segExt}`));
      await fs.writeFile(rawIn, buf);
      await normalizeSpeechSegmentFile(rawIn, finalMp3Path, {
        rate: segments[0].rate,
        volumePct: segments[0].volumePct,
        bitrate,
      });
    } else {
      const concatListLines: string[] = [];

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const segExt = seg.ext ?? 'mp3';
        const buf = seg.audioBuffer ?? seg.mp3Buffer;
        if (!buf) throw new Error(`Missing buffer at segment index ${i}.`);

        const segPath = assertSafePath(path.join(jobDir, `seg_${String(i).padStart(4, '0')}.${segExt}`));
        const normSegPath = assertSafePath(path.join(jobDir, `norm_${String(i).padStart(4, '0')}.mp3`));
        await fs.writeFile(segPath, buf);

        await normalizeSpeechSegmentFile(segPath, normSegPath, {
          rate: seg.rate,
          volumePct: seg.volumePct,
          bitrate,
        });
        concatListLines.push(`file '${normSegPath.replace(/'/g, "'\\''")}'`);

        if (seg.pauseAfterMs >= 50 && i < segments.length - 1) {
          const silencePath = assertSafePath(path.join(jobDir, `sil_${String(i).padStart(4, '0')}.mp3`));
          await createSilenceMp3File(seg.pauseAfterMs, silencePath, bitrate);
          concatListLines.push(`file '${silencePath.replace(/'/g, "'\\''")}'`);
        }
      }

      const listPath = assertSafePath(path.join(jobDir, 'concat.txt'));
      await fs.writeFile(listPath, concatListLines.join('\n'), 'utf8');

      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-f', 'concat',
          '-safe', '0',
          '-i', listPath,
          '-c:a', 'libmp3lame',
          '-b:a', bitrate,
          '-ar', '44100',
          '-ac', '1',
          finalMp3Path,
        ],
        { timeout: 180000 }
      );
    }

    const stat = await fs.stat(finalMp3Path);
    const { durationSec, peaks } = await analyzeAudioWaveform(finalMp3Path, 120);

    return {
      id,
      mp3Path: finalMp3Path,
      sizeBytesMp3: stat.size,
      durationSec,
      peaks,
    };
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export function registerAudioRecord(
  id: string,
  mp3Path: string,
  metadata: GeneratedAudioResult,
  segmentAudioIds?: string[]
): StoredAudioRecord {
  const record: StoredAudioRecord = {
    id,
    mp3Path: assertSafePath(mp3Path),
    wavPath: null,
    createdAtMs: Date.now(),
    metadata,
    segmentAudioIds,
  };
  audioRegistry.set(id, record);
  return record;
}

/**
 * Performs genuine MP3 -> WAV (RIFF PCM signed 16-bit LE, 44.1kHz mono) conversion
 * using FFmpeg. Never renames MP3 files as WAV.
 */
export async function getOrConvertAudioFile(
  id: string,
  format: AudioExportFormat
): Promise<{ filePath: string; mimeType: string; extension: string }> {
  const record = getStoredAudio(id);
  if (!record) {
    throw new Error('Requested audio file has expired or does not exist. Please regenerate the audio.');
  }

  if (format === 'mp3') {
    await fs.access(record.mp3Path);
    return {
      filePath: record.mp3Path,
      mimeType: 'audio/mpeg',
      extension: 'mp3',
    };
  }

  if (!record.wavPath) {
    const wavPath = assertSafePath(path.join(AUDIO_BASE_DIR, `${record.id}.wav`));
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i', record.mp3Path,
        '-acodec', 'pcm_s16le',
        '-ar', '44100',
        '-ac', '1',
        wavPath,
      ],
      { timeout: 45000 }
    );
    record.wavPath = wavPath;
  }

  await fs.access(record.wavPath);
  return {
    filePath: record.wavPath,
    mimeType: 'audio/wav',
    extension: 'wav',
  };
}

export async function readSegmentMp3Buffer(audioId: string): Promise<Buffer | null> {
  const record = getStoredAudio(audioId);
  if (!record) return null;
  try {
    return await fs.readFile(record.mp3Path);
  } catch {
    return null;
  }
}

export function sanitizeDownloadFilename(rawName: string | undefined, ext: string): string {
  const base = (rawName || 'human-voice-studio')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-zA-Z0-9_\-\s]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const safeBase = base || 'human-voice-studio';
  return `${safeBase}.${ext}`;
}
