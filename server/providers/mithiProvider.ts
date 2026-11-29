import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { MITHI_V1_VOICES, MITHI_V2_VOICES } from '../../src/shared/permanentVoices.ts';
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

const execFileAsync = promisify(execFile);

export const MITHI_MODELS: ProviderModelInfo[] = [
  {
    id: 'Oomni/mithi-v2-flash',
    name: 'Mithi v2 Flash (99.1M · 10 Voices · CPU/GPU)',
    description:
      'Apache-2.0 lightweight TTS (~199 MB) supporting Hindi, Bengali, English, and 8 Indic languages with 10 distinct voices (5 Male, 5 Female).',
    supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'],
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsEmotion: false,
    supportsSpeed: false,
    supportsPitch: false,
  },
  {
    id: 'Oomni/mithi-v1-flash',
    name: 'Mithi v1 Flash (99.1M · 2 Voices · Ultra-Lightweight Fallback)',
    description:
      'Compact ~197 MB fallback model for 11 Indian languages & English with 2 built-in voices (Satvik Male, Charvi Female).',
    supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'],
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsEmotion: false,
    supportsSpeed: false,
    supportsPitch: false,
  },
];

let cachedMithiHealthy = false;
let cachedMithiHealthAt = 0;

function getValidatedMithiUrl(): string | null {
  const raw = process.env.MITHI_SERVER_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function getLocalMithiModelDir(): string | null {
  const raw = process.env.MITHI_MODEL_DIR?.trim();
  if (!raw) return null;
  const resolved = path.resolve(raw);
  if (fs.existsSync(path.join(resolved, 'config.json'))) {
    return resolved;
  }
  return null;
}

export function getActiveMithiVariant(): 'v1-flash' | 'v2-flash' {
  const envVar = (process.env.MITHI_MODEL_VARIANT || '').toLowerCase();
  const dir = (process.env.MITHI_MODEL_DIR || '').toLowerCase();
  if (envVar.includes('v1') || dir.includes('mithi-v1')) return 'v1-flash';
  return 'v2-flash';
}

function mapMithiLang(locale?: string): string {
  const norm = (locale || 'hi-IN').split('-')[0].toLowerCase();
  if (['hi', 'en', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'].includes(norm)) {
    return norm;
  }
  return 'en';
}

export class MithiFlashProvider implements TTSProvider {
  readonly id = 'mithi-flash' as const;
  readonly name = 'Mithi v1 / v2 Flash (Local CPU Engine)';
  readonly description =
    'Lightweight 99M-parameter Apache-2.0 model (~199 MB) for Hindi, Bengali & English that runs on CPU without a GPU.';
  readonly maxChunkChars = 650;

  isConfigured(): boolean {
    return Boolean(getValidatedMithiUrl());
  }

  async checkServerHealth(): Promise<boolean> {
    const baseUrl = getValidatedMithiUrl();
    if (!baseUrl) return false;
    const now = Date.now();
    if (now - cachedMithiHealthAt < 20_000) return cachedMithiHealthy;
    cachedMithiHealthAt = now;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
      clearTimeout(timer);
      cachedMithiHealthy = res.ok;
      return cachedMithiHealthy;
    } catch {
      cachedMithiHealthy = false;
      return false;
    }
  }

  async listVoices(): Promise<VoiceInfo[]> {
    const variant = getActiveMithiVariant();
    return variant === 'v1-flash' ? MITHI_V1_VOICES : MITHI_V2_VOICES;
  }

  async synthesizeChunk(options: ProviderSynthesisOptions): Promise<ProviderSynthesisResult> {
    const variant =
      options.modelId?.includes('v1') ? 'v1-flash' : getActiveMithiVariant();
    const validVoices = variant === 'v1-flash' ? MITHI_V1_VOICES : MITHI_V2_VOICES;
    const matchedVoice = validVoices.find(
      (v) => v.id.toLowerCase() === options.voiceId.toLowerCase()
    );
    const preferFemale = /charvi|ahana|vaidehi|malini|jahnavi|swara|tanishaa|emma|neerja|ava|kore|zephyr/i.test(
      options.voiceId
    );
    const chosenVoice = matchedVoice?.id ?? (preferFemale ? 'charvi' : 'satvik');
    const langCode = mapMithiLang(options.languageCode);

    const serverUrl = getValidatedMithiUrl();
    if (serverUrl) {
      const res = await fetch(`${serverUrl}/v1/audio/speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: options.text.trim(),
          language: langCode,
          voice: chosenVoice,
          response_format: 'wav',
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        throw new Error(`Mithi local server error (${res.status}): ${errText.slice(0, 220)}`);
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length === 0) throw new Error('Mithi server returned empty audio.');
      recordLocalProviderUsage('mithi-flash', options.text.length);
      return {
        buffer,
        format: 'wav',
        modelId: variant === 'v1-flash' ? 'Oomni/mithi-v1-flash' : 'Oomni/mithi-v2-flash',
      };
    }

    const modelDir = getLocalMithiModelDir();
    if (!modelDir) {
      throw new Error(
        'Mithi Flash is not connected locally. Set MITHI_SERVER_URL or install Python weights and set MITHI_MODEL_DIR.'
      );
    }

    const scriptPath = path.resolve(process.cwd(), 'server', 'python', 'mithi_server.py');
    const outFile = path.join(
      os.tmpdir(),
      `mithi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`
    );

    try {
      await execFileAsync(
        'python3',
        [
          scriptPath,
          '--cli',
          '--model-dir',
          modelDir,
          '--lang',
          langCode,
          '--voice',
          chosenVoice,
          '--text',
          options.text.trim(),
          '--out',
          outFile,
        ],
        { timeout: 60_000, maxBuffer: 1024 * 1024 * 8 }
      );
      const buffer = await fsp.readFile(outFile);
      recordLocalProviderUsage('mithi-flash', options.text.length);
      return {
        buffer,
        format: 'wav',
        modelId: variant === 'v1-flash' ? 'Oomni/mithi-v1-flash' : 'Oomni/mithi-v2-flash',
      };
    } finally {
      await fsp.unlink(outFile).catch(() => undefined);
    }
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    const configured = this.isConfigured();
    const serverHealthy = configured ? await this.checkServerHealth() : false;
    const variant = getActiveMithiVariant();
    const voices = await this.listVoices();
    const localUsage = getLocalProviderUsageSnapshot();
    const available = configured && serverHealthy;

    return {
      id: this.id,
      name: this.name,
      shortName: variant === 'v1-flash' ? 'Mithi v1 Flash' : 'Mithi v2 Flash',
      tier: 'self-hosted',
      priorityRank: 4,
      description: this.description,
      requiresApiKey: false,
      envVarName: 'MITHI_SERVER_URL',
      configured,
      available,
      requiresInternet: false,
      isFree: true,
      supportsStylePrompt: false,
      supportsSpeed: false,
      supportsPitch: false,
      supportsVolume: false,
      models: MITHI_MODELS,
      voiceCount: voices.length,
      distinctNativeVoices: variant === 'v1-flash' ? 2 : 10,
      voiceLimitNote:
        variant === 'v1-flash'
          ? 'Mithi v1 Flash natively has only 2 distinct voices (Satvik & Charvi). Upgrade to Oomni/mithi-v2-flash or use Permanent 10-Voice Studio for 10 distinct speakers.'
          : 'Mithi v2 Flash natively provides 10 distinct voices (5 Male, 5 Female) across Hindi, Bengali, and English.',
      hardwareRequirementNote:
        'Lightweight (~199 MB weights, ~1.5 GB RAM). Runs via your self-hosted Mithi server URL (MITHI_SERVER_URL) with zero GPU required.',
      quotaNote: available
        ? 'Self-hosted Mithi server online — unlimited generations ($0 API cost).'
        : 'Optional self-hosted engine: configure MITHI_SERVER_URL to activate Mithi Flash.',
      freeQuota: {
        limitLabel: 'Unlimited (Self-Hosted Mithi Server)',
        usedThisWindow: localUsage.mithiRequests,
        windowLimit: null,
        remainingEstimate: null,
        unit: 'unlimited',
        exhausted: false,
        resetNote: 'Apache-2.0 open weights ($0 cost)',
        allowPaidOverage: false,
        liveBalanceSource: 'self-hosted',
      },
      usage: {
        requestsCount: localUsage.mithiRequests,
        charactersCount: localUsage.mithiChars,
        tierLabel: 'Apache-2.0 Self-Hosted',
      },
      error: available
        ? undefined
        : !configured
        ? 'Optional provider not configured: MITHI_SERVER_URL is not set. Mithi activates only when its server URL is configured.'
        : 'MITHI_SERVER_URL is configured but did not respond to /health.',
    };
  }
}

export const mithiProvider = new MithiFlashProvider();
