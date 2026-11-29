import { randomUUID } from 'node:crypto';
import type { GeneratedAudioResult, TTSJobStatus } from '../../src/shared/types.ts';

interface StoredJob extends TTSJobStatus {
  createdAtMs: number;
}

const JOB_TTL_MS = 1000 * 60 * 15;
const jobs = new Map<string, StoredJob>();

export function cleanupExpiredJobs(): void {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (now - job.createdAtMs > JOB_TTL_MS) {
      jobs.delete(id);
    }
  }
}

export function createTTSJob(mode: 'single' | 'multi', initialStage = 'Preparing synthesis...'): TTSJobStatus {
  cleanupExpiredJobs();
  const id = `job_${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const now = new Date().toISOString();
  const job: StoredJob = {
    id,
    mode,
    status: 'queued',
    progressPct: 3,
    completedChunks: 0,
    totalChunks: 0,
    stageLabel: initialStage,
    updatedAt: now,
    createdAtMs: Date.now(),
  };
  jobs.set(id, job);
  return toPublicJob(job);
}

export function updateTTSJob(
  id: string,
  patch: Partial<Omit<TTSJobStatus, 'id' | 'mode'>>
): void {
  const existing = jobs.get(id);
  if (!existing) return;
  Object.assign(existing, patch, { updatedAt: new Date().toISOString() });
}

export function completeTTSJob(id: string, result: GeneratedAudioResult): void {
  updateTTSJob(id, {
    status: 'completed',
    progressPct: 100,
    stageLabel: 'Audio ready',
    result,
  });
}

export function failTTSJob(id: string, error: string): void {
  updateTTSJob(id, {
    status: 'failed',
    stageLabel: 'Generation failed',
    error,
  });
}

export function getTTSJob(id: string): TTSJobStatus | undefined {
  if (!/^job_[a-zA-Z0-9]{6,32}$/.test(id)) return undefined;
  const found = jobs.get(id);
  return found ? toPublicJob(found) : undefined;
}

function toPublicJob(job: StoredJob): TTSJobStatus {
  const { createdAtMs: _ignore, ...rest } = job;
  return { ...rest };
}
