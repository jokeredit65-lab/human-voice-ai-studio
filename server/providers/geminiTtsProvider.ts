import { GoogleGenAI } from '@google/genai';
import { getDeliveryPresetById } from '../../src/shared/presets.ts';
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

export const GEMINI_TTS_MODELS: ProviderModelInfo[] = [
  {
    id: 'gemini-3.8-flash-lite-tts',
    name: 'Gemini 3.8 Flash Lite TTS (Recommended · Fast & Free-Tier Efficient)',
    description:
      'Low-latency multilingual Gemini speech supporting Hindi, Bengali, English, Urdu, Arabic, and 80+ languages with natural style direction.',
    supportedLanguages: ['hi', 'bn', 'en', 'ur', 'ar', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh'],
    supportsStyle: true,
    supportsSpeakerBoost: false,
    supportsEmotion: false,
    supportsSpeed: true,
    supportsPitch: false,
  },
  {
    id: 'gemini-3.8-flash-tts',
    name: 'Gemini 3.8 Flash TTS (Flagship Expressive Voice Design)',
    description:
      'Flagship Gemini audio model with rich dramatic phrasing, storytelling dynamics, and native multilingual pronunciation.',
    supportedLanguages: ['hi', 'bn', 'en', 'ur', 'ar', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh'],
    supportsStyle: true,
    supportsSpeakerBoost: false,
    supportsEmotion: false,
    supportsSpeed: true,
    supportsPitch: false,
  },
];

const GEMINI_PREBUILT_VOICES: VoiceInfo[] = [
  {
    id: 'Kore',
    name: 'Kore',
    shortName: 'Kore (Gemini Neural)',
    friendlyName: 'Kore — Clear, expressive studio narrator (Multilingual)',
    locale: 'multilingual',
    languageGroup: 'Multilingual (Gemini TTS)',
    gender: 'Female',
    providerId: 'gemini-tts',
    supportsNativeEmotion: true,
    isExpressiveModel: true,
    isMultilingualModel: true,
    recommendedFor: ['Storytelling', 'Narration', 'Hindi', 'Bengali', 'English'],
    supportedLanguages: GEMINI_TTS_MODELS[0].supportedLanguages,
    description:
      'Balanced, clear female studio voice supporting native Hindi, Bengali, English, Urdu, Arabic, and 80+ languages.',
  },
  {
    id: 'Zephyr',
    name: 'Zephyr',
    shortName: 'Zephyr (Gemini Neural)',
    friendlyName: 'Zephyr — Warm, bright conversational voice (Multilingual)',
    locale: 'multilingual',
    languageGroup: 'Multilingual (Gemini TTS)',
    gender: 'Female',
    providerId: 'gemini-tts',
    supportsNativeEmotion: true,
    isExpressiveModel: true,
    isMultilingualModel: true,
    recommendedFor: ['Friendly Conversation', 'Hindi', 'Bengali', 'English'],
    supportedLanguages: GEMINI_TTS_MODELS[0].supportedLanguages,
    description: 'Bright, approachable female conversational voice with natural vocal texture.',
  },
  {
    id: 'Puck',
    name: 'Puck',
    shortName: 'Puck (Gemini Neural)',
    friendlyName: 'Puck — Upbeat, lively conversational speaker (Multilingual)',
    locale: 'multilingual',
    languageGroup: 'Multilingual (Gemini TTS)',
    gender: 'Male',
    providerId: 'gemini-tts',
    supportsNativeEmotion: true,
    isExpressiveModel: true,
    isMultilingualModel: true,
    recommendedFor: ['Energetic Narration', 'Natural Conversation', 'Hindi', 'Bengali'],
    supportedLanguages: GEMINI_TTS_MODELS[0].supportedLanguages,
    description: 'Lively, expressive male speaker ideal for engaging stories and conversational delivery.',
  },
  {
    id: 'Charon',
    name: 'Charon',
    shortName: 'Charon (Gemini Neural)',
    friendlyName: 'Charon — Deep, composed documentary narrator (Multilingual)',
    locale: 'multilingual',
    languageGroup: 'Multilingual (Gemini TTS)',
    gender: 'Male',
    providerId: 'gemini-tts',
    supportsNativeEmotion: true,
    isExpressiveModel: true,
    isMultilingualModel: true,
    recommendedFor: ['Deep Documentary', 'Cinematic Narration', 'News'],
    supportedLanguages: GEMINI_TTS_MODELS[0].supportedLanguages,
    description: 'Rich, grounded documentary male voice with authoritative clarity.',
  },
  {
    id: 'Fenrir',
    name: 'Fenrir',
    shortName: 'Fenrir (Gemini Neural)',
    friendlyName: 'Fenrir — Dramatic, resonant cinematic storyteller (Multilingual)',
    locale: 'multilingual',
    languageGroup: 'Multilingual (Gemini TTS)',
    gender: 'Male',
    providerId: 'gemini-tts',
    supportsNativeEmotion: true,
    isExpressiveModel: true,
    isMultilingualModel: true,
    recommendedFor: ['Cinematic Narration', 'Suspense Narration', 'Storytelling'],
    supportedLanguages: GEMINI_TTS_MODELS[0].supportedLanguages,
    description: 'Warm, resonant male storyteller suited for dramatic, suspenseful, and emotional narration.',
  },
];

// Real session/day usage counters (never fabricated; resets each UTC day)
let usageDayKey = new Date().toISOString().slice(0, 10);
let sessionRequestsToday = 0;
let sessionCharactersToday = 0;
let lastQuotaError: string | undefined;

function syncDayWindow(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== usageDayKey) {
    usageDayKey = today;
    sessionRequestsToday = 0;
    sessionCharactersToday = 0;
    lastQuotaError = undefined;
  }
}

function getApiKey(): string {
  return process.env.GEMINI_API_KEY?.trim() || '';
}

function createClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown, modelId: string): Error {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    const quotaMsg =
      `Gemini free-tier quota or rate limit reached (${modelId}). Wait ~30–60 seconds before retrying, or switch temporarily to Edge Neural TTS (Free Fallback).`;
    lastQuotaError = quotaMsg;
    return new Error(quotaMsg);
  }
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
    return new Error(
      `Gemini server credential is invalid or lacks permission for ${modelId}. Check the AI Studio Settings > Secrets panel or use Edge Neural TTS (Free Fallback).`
    );
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return new Error(
      `Gemini TTS model "${modelId}" is currently unavailable on this account/region. Try switching to "gemini-3.8-flash-lite-tts" or Edge Neural TTS (Free Fallback).`
    );
  }
  return new Error(`Gemini TTS (${modelId}) failed: ${raw}`);
}

export class GeminiTTSProvider implements TTSProvider {
  public readonly id = 'gemini-tts' as const;
  public readonly name = 'Google Gemini Neural TTS';
  public readonly description =
    'Primary neural voice engine using Google AI Studio managed server credentials across Hindi, Bengali, English, and 80+ languages.';
  public readonly maxChunkChars = 2200;

  isConfigured(): boolean {
    return getApiKey().length > 0;
  }

  private assertKey(): string {
    const key = getApiKey();
    if (!key) {
      throw new Error(
        'Google Gemini server credentials are not active in this runtime. Switch to Edge Neural TTS (Free Fallback) or verify Settings > Secrets.'
      );
    }
    return key;
  }

  async listVoices(): Promise<VoiceInfo[]> {
    this.assertKey();
    return GEMINI_PREBUILT_VOICES;
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    syncDayWindow();
    const configured = this.isConfigured();
    return {
      id: this.id,
      name: this.name,
      shortName: 'Gemini TTS',
      tier: 'primary',
      description: this.description,
      requiresApiKey: true,
      envVarName: 'GEMINI_API_KEY',
      configured,
      available: configured,
      requiresInternet: true,
      isFree: true,
      supportsStylePrompt: true,
      supportsSpeed: true, // Pitch-preserving FFmpeg atempo
      supportsPitch: false, // Not natively supported by Gemini TTS API
      supportsVolume: true, // Studio FFmpeg gain
      models: GEMINI_TTS_MODELS,
      voiceCount: configured ? GEMINI_PREBUILT_VOICES.length : 0,
      quotaNote:
        'Uses Google AI Studio server credentials. Subject to Google free-tier requests-per-minute (RPM) and daily (RPD) limits — not unlimited.',
      usage: configured
        ? {
            requestsCount: sessionRequestsToday,
            charactersCount: sessionCharactersToday,
            tierLabel: 'AI Studio Managed Tier (RPM / RPD limits apply)',
            lastQuotaError,
          }
        : undefined,
      error: configured
        ? undefined
        : 'Server Gemini credentials not injected in this environment. Edge Neural TTS (Free Fallback) remains ready.',
    };
  }

  async synthesizeChunk(options: ProviderSynthesisOptions): Promise<ProviderSynthesisResult> {
    syncDayWindow();
    const apiKey = this.assertKey();
    const cleanText = options.text.trim();
    if (!cleanText) {
      throw new Error('Cannot synthesize empty text chunk.');
    }

    const modelId = options.modelId || options.prosody.modelId || 'gemini-3.8-flash-lite-tts';
    const preset = getDeliveryPresetById(options.prosody.presetId);
    const styleDirection = (options.prosody.stylePrompt || preset.geminiStylePrompt || '').trim();

    const validVoice = GEMINI_PREBUILT_VOICES.some((v) => v.id === options.voiceId)
      ? options.voiceId
      : 'Kore';

    const ai = createClient(apiKey);

    try {
      const response = await ai.models.generateContent({
        model: modelId,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                ...(styleDirection
                  ? {
                      speechMetadata: {
                        style: styleDirection,
                      },
                    }
                  : {}),
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: validVoice },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        throw new Error(`Gemini TTS (${modelId}) returned no audio data.`);
      }

      const wavBuffer = Buffer.from(base64Audio, 'base64');
      if (wavBuffer.length === 0) {
        throw new Error(`Gemini TTS (${modelId}) produced an empty audio buffer.`);
      }

      sessionRequestsToday += 1;
      sessionCharactersToday += cleanText.length;
      lastQuotaError = undefined;

      return {
        buffer: wavBuffer,
        format: 'wav',
        modelId,
      };
    } catch (err) {
      throw formatGeminiError(err, modelId);
    }
  }
}

export const geminiTtsProvider = new GeminiTTSProvider();
