import type {
  AnalyzeStoryRequest,
  AnalyzeStoryResponse,
  AudioExportFormat,
  DetectedPhraseSegment,
  GeneratedAudioResult,
  HealthResponse,
  MultiVoiceGenerateRequest,
  ProviderCapabilities,
  ProviderId,
  TTSAnalyzeRequest,
  TTSCompareRequest,
  TTSCompareResultItem,
  TTSGenerateRequest,
  TTSJobStatus,
  TTSPreviewRequest,
  UsageDashboardResponse,
  VoiceInfo,
} from '../shared/types.ts';

async function parseErrorResponse(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Fallback to status text
  }
  return `Server responded with status ${res.status} (${res.statusText || 'Error'}).`;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<HealthResponse>;
}

export async function fetchUsageDashboard(): Promise<UsageDashboardResponse> {
  const res = await fetch('/api/usage');
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<UsageDashboardResponse>;
}

export async function fetchProviders(): Promise<{ providers: ProviderCapabilities[] }> {
  const res = await fetch('/api/providers');
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<{ providers: ProviderCapabilities[] }>;
}

export async function fetchPermanentVoices(): Promise<{
  count: number;
  maleCount: number;
  femaleCount: number;
  voices: VoiceInfo[];
}> {
  const res = await fetch('/api/voices/permanent');
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<{
    count: number;
    maleCount: number;
    femaleCount: number;
    voices: VoiceInfo[];
  }>;
}

export async function fetchVoices(params?: {
  provider?: ProviderId;
  language?: string;
  gender?: string;
  q?: string;
}): Promise<{ providerId: ProviderId; totalCount: number; voices: VoiceInfo[] }> {
  const qs = new URLSearchParams();
  if (params?.provider) qs.set('provider', params.provider);
  if (params?.language && params.language !== 'all') qs.set('language', params.language);
  if (params?.gender && params.gender !== 'all') qs.set('gender', params.gender);
  if (params?.q) qs.set('q', params.q);
  const query = qs.toString();
  const res = await fetch(`/api/voices${query ? `?${query}` : ''}`);
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<{ providerId: ProviderId; totalCount: number; voices: VoiceInfo[] }>;
}

export async function analyzeTTS(payload: TTSAnalyzeRequest): Promise<{
  detected: {
    detectedLocale: string;
    label: string;
    isMultilingual: boolean;
    scriptsPresent: string[];
    confidence: 'high' | 'medium';
    method: string;
    reason: string;
  };
  segments: DetectedPhraseSegment[];
}> {
  const res = await fetch('/api/tts/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<{
    detected: {
      detectedLocale: string;
      label: string;
      isMultilingual: boolean;
      scriptsPresent: string[];
      confidence: 'high' | 'medium';
      method: string;
      reason: string;
    };
    segments: DetectedPhraseSegment[];
  }>;
}

export async function analyzeStoryAI(payload: AnalyzeStoryRequest): Promise<AnalyzeStoryResponse> {
  const res = await fetch('/api/tts/analyze-story', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<AnalyzeStoryResponse>;
}

export async function compareVoicesTTS(payload: TTSCompareRequest): Promise<{
  comparisons: TTSCompareResultItem[];
}> {
  const res = await fetch('/api/tts/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<{ comparisons: TTSCompareResultItem[] }>;
}

export async function previewTTS(payload: TTSPreviewRequest): Promise<GeneratedAudioResult> {
  const res = await fetch('/api/tts/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<GeneratedAudioResult>;
}

export async function generateTTS(payload: TTSGenerateRequest): Promise<GeneratedAudioResult> {
  const res = await fetch('/api/tts/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<GeneratedAudioResult>;
}

async function pollTTSJob(
  jobId: string,
  onProgress?: (job: TTSJobStatus) => void
): Promise<GeneratedAudioResult> {
  while (true) {
    const res = await fetch(`/api/tts/jobs/${encodeURIComponent(jobId)}`);
    if (!res.ok) {
      throw new Error(await parseErrorResponse(res));
    }
    const job = (await res.json()) as TTSJobStatus;
    onProgress?.(job);

    if (job.status === 'completed' && job.result) {
      return job.result;
    }
    if (job.status === 'failed') {
      throw new Error(job.error || 'Voice generation failed.');
    }
    await new Promise((r) => setTimeout(r, 380));
  }
}

export async function generateTTSWithProgress(
  payload: TTSGenerateRequest,
  onProgress?: (job: TTSJobStatus) => void
): Promise<GeneratedAudioResult> {
  const res = await fetch('/api/tts/generate-job', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  const data = (await res.json()) as { jobId: string; job: TTSJobStatus };
  onProgress?.(data.job);
  return pollTTSJob(data.jobId, onProgress);
}

export async function generateMultiVoiceStory(
  payload: MultiVoiceGenerateRequest
): Promise<GeneratedAudioResult> {
  const res = await fetch('/api/tts/multi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<GeneratedAudioResult>;
}

export async function generateMultiVoiceStoryWithProgress(
  payload: MultiVoiceGenerateRequest,
  onProgress?: (job: TTSJobStatus) => void
): Promise<GeneratedAudioResult> {
  const res = await fetch('/api/tts/multi-job', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  const data = (await res.json()) as { jobId: string; job: TTSJobStatus };
  onProgress?.(data.job);
  return pollTTSJob(data.jobId, onProgress);
}

export async function renderProjectAudio(
  payload: MultiVoiceGenerateRequest
): Promise<GeneratedAudioResult> {
  const res = await fetch('/api/tts/render-project', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorResponse(res));
  return res.json() as Promise<GeneratedAudioResult>;
}

export async function fetchAudioBlob(url: string): Promise<Blob | undefined> {
  try {
    const res = await fetch(url);
    if (!res.ok) return undefined;
    return await res.blob();
  } catch {
    return undefined;
  }
}

export async function deleteServerAudio(id: string): Promise<void> {
  await fetch(`/api/audio/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => undefined);
}

/**
 * Downloads MP3 or genuine WAV from the backend with real byte-level progress reporting.
 * Falls back to a cached MP3 blob if the server session cache has expired (MP3 only).
 */
export async function downloadAudioWithProgress(options: {
  audioId: string;
  format: AudioExportFormat;
  filename: string;
  fallbackMp3Blob?: Blob;
  onProgress: (pct: number) => void;
}): Promise<void> {
  const { audioId, format, filename, fallbackMp3Blob, onProgress } = options;
  const safeBase = filename.trim().replace(/\.(mp3|wav)$/i, '') || 'human-voice-studio';
  const finalName = `${safeBase}.${format}`;
  const url = `/api/audio/${encodeURIComponent(audioId)}?format=${format}&download=1&filename=${encodeURIComponent(safeBase)}`;

  onProgress(5);
  const res = await fetch(url);

  if (!res.ok) {
    if (format === 'mp3' && fallbackMp3Blob) {
      onProgress(100);
      triggerBlobDownload(fallbackMp3Blob, finalName);
      return;
    }
    throw new Error(await parseErrorResponse(res));
  }

  const contentLength = Number(res.headers.get('Content-Length') || 0);
  if (!res.body) {
    const blob = await res.blob();
    onProgress(100);
    triggerBlobDownload(blob, finalName);
    return;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.length;
      if (contentLength > 0) {
        onProgress(Math.min(98, Math.round((received / contentLength) * 100)));
      } else {
        onProgress(Math.min(90, 20 + Math.round(received / 4096)));
      }
    }
  }

  const mimeType = format === 'wav' ? 'audio/wav' : 'audio/mpeg';
  const blobParts: BlobPart[] = chunks.map((chunk) => new Uint8Array(chunk));
  const blob = new Blob(blobParts, { type: mimeType });
  onProgress(100);
  triggerBlobDownload(blob, finalName);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
