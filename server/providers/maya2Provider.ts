import { MAYA2_BUILTIN_VOICES } from '../../src/shared/permanentVoices.ts';
import {
  getHardwareDiagnostics,
  getLocalProviderUsageSnapshot,
  recordLocalProviderUsage,
} from '../services/usageManager.ts';
import type {
  ProviderCapabilities,
  ProviderModelInfo,
  VoiceInfo,
} from '../../src/shared/types.ts';
import type {
  ProviderSynthesisOptions,
  ProviderSynthesisResult,
  TTSProvider,
} from './types.ts';

export const MAYA2_MODELS: ProviderModelInfo[] = [
  {
    id: 'maya-research/maya2-native',
    name: 'Maya 2 Native (2.5B Open-Weight · 20 Voices · 12 Languages)',
    description:
      'Apache-2.0 open-weight streaming TTS by Maya Research supporting Hindi, Bengali, English, and 9 Indic languages at 24 kHz.',
    supportedLanguages: ['hi', 'bn', 'en', 'as', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'],
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsEmotion: false,
    supportsSpeed: false,
    supportsPitch: false,
  },
];

let cachedHealthy = false;
let cachedHealthCheckedAt = 0;

function getValidatedMaya2Url(): string | null {
  const raw = process.env.MAYA2_SERVER_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function mapMayaLanguage(locale?: string): string {
  const norm = (locale || 'hi-IN').split('-')[0].toLowerCase();
  if (['as', 'bn', 'en', 'gu', 'hi', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'].includes(norm)) {
    return norm;
  }
  return 'en';
}

export class Maya2NativeProvider implements TTSProvider {
  readonly id = 'maya2-native' as const;
  readonly name = 'Maya 2 Native (Self-Hosted GPU)';
  readonly description =
    'Open-weight Maya Research TTS (maya-research/maya2-native) with 20 built-in Hindi, Bengali & English voices. Runs on a self-hosted NVIDIA GPU server (12 GB VRAM).';
  readonly maxChunkChars = 850;

  isConfigured(): boolean {
    return Boolean(getValidatedMaya2Url());
  }

  async checkHealth(): Promise<boolean> {
    const baseUrl = getValidatedMaya2Url();
    if (!baseUrl) return false;
    const now = Date.now();
    if (now - cachedHealthCheckedAt < 20_000) return cachedHealthy;
    cachedHealthCheckedAt = now;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
      clearTimeout(timer);
      cachedHealthy = res.ok;
      return cachedHealthy;
    } catch {
      cachedHealthy = false;
      return false;
    }
  }

  async listVoices(): Promise<VoiceInfo[]> {
    return MAYA2_BUILTIN_VOICES;
  }

  async synthesizeChunk(options: ProviderSynthesisOptions): Promise<ProviderSynthesisResult> {
    const baseUrl = getValidatedMaya2Url();
    if (!baseUrl) {
      throw new Error(
        'Maya 2 Native is not connected. Set MAYA2_SERVER_URL to your self-hosted GPU inference server (requires ~9.2 GB peak VRAM, CUDA 12.8).'
      );
    }

    const voiceName = MAYA2_BUILTIN_VOICES.some(
      (v) => v.id.toLowerCase() === options.voiceId.toLowerCase()
    )
      ? options.voiceId
      : 'Anirban';

    const payload = {
      input: options.text.trim(),
      language: mapMayaLanguage(options.languageCode),
      voice: voiceName,
      response_format: 'wav',
      normalize: true,
    };

    const res = await fetch(`${baseUrl}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Maya 2 server returned HTTP ${res.status}: ${errText.slice(0, 220)}`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0) {
      throw new Error('Maya 2 Native returned an empty WAV response.');
    }

    recordLocalProviderUsage('maya2-native', options.text.length);
    return {
      buffer,
      format: 'wav',
      modelId: MAYA2_MODELS[0].id,
    };
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    const configured = this.isConfigured();
    const healthy = configured ? await this.checkHealth() : false;
    const hw = await getHardwareDiagnostics();
    const localUsage = getLocalProviderUsageSnapshot();

    return {
      id: this.id,
      name: this.name,
      shortName: 'Maya 2 Native',
      tier: 'self-hosted',
      priorityRank: 3,
      description: this.description,
      requiresApiKey: false,
      envVarName: 'MAYA2_SERVER_URL',
      configured,
      available: healthy,
      requiresInternet: false,
      isFree: true,
      supportsStylePrompt: false,
      supportsSpeed: false,
      supportsPitch: false,
      supportsVolume: false,
      models: MAYA2_MODELS,
      voiceCount: MAYA2_BUILTIN_VOICES.length,
      distinctNativeVoices: 20,
      voiceLimitNote: '20 genuine built-in voices (10 pan-Indic incl. Hindi/Bengali/English + 10 conversational Hindi/English).',
      hardwareRequirementNote:
        'Requires Linux + NVIDIA GPU (CUDA 12.8, ~9.2 GB peak VRAM; 12 GB VRAM recommended). Cannot run directly on Android or this CPU-only container.',
      quotaNote: healthy
        ? 'Self-hosted GPU endpoint online — unlimited local generations ($0 API cost).'
        : 'Optional self-hosted engine: configure MAYA2_SERVER_URL with your GPU server URL to activate.',
      freeQuota: {
        limitLabel: 'Unlimited (Self-Hosted GPU)',
        usedThisWindow: localUsage.maya2Requests,
        windowLimit: null,
        remainingEstimate: null,
        unit: 'unlimited',
        exhausted: false,
        resetNote: 'Apache-2.0 open weights ($0/token)',
        allowPaidOverage: false,
        liveBalanceSource: 'self-hosted',
      },
      usage: {
        requestsCount: localUsage.maya2Requests,
        charactersCount: localUsage.maya2Chars,
        tierLabel: 'Apache-2.0 Self-Hosted',
      },
      error: !configured
        ? 'Optional provider not configured: MAYA2_SERVER_URL is not set. Maya 2 activates only when a valid server URL is configured.'
        : !healthy
        ? 'MAYA2_SERVER_URL is configured but did not respond to /health.'
        : undefined,
    };
  }
}

export const maya2Provider = new Maya2NativeProvider();
