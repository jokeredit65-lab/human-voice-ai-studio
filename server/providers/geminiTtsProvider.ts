import { GoogleGenAI } from '@google/genai';
import { getDeliveryPresetById } from '../../src/shared/presets.ts';
import {
  buildGeminiSpeechStylePrompt,
  prepareTextForNaturalSpeech,
} from '../../src/shared/speechFlow.ts';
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
import {
  canUseGeminiForRequest,
  getGeminiUsageSnapshot,
  isNonPlaceholderCredential,
  markGeminiExhausted,
  recordGeminiRequestUsage,
} from '../services/usageManager.ts';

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
  const raw = process.env.GEMINI_API_KEY;
  return isNonPlaceholderCredential(raw) ? raw!.trim() : '';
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
      `Gemini free-tier quota or rate limit reached (${modelId}). Automatically switching or falling back to a free/local engine is recommended; paid usage is never activated automatically.`;
    lastQuotaError = quotaMsg;
    markGeminiExhausted(quotaMsg);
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
    const snap = getGeminiUsageSnapshot();
    const available = configured && !snap.exhausted;

    return {
      id: this.id,
      name: this.name,
      shortName: 'Gemini TTS',
      tier: 'primary',
      priorityRank: 1,
      description: this.description,
      requiresApiKey: true,
      envVarName: 'GEMINI_API_KEY',
      configured,
      available,
      requiresInternet: true,
      isFree: true,
      supportsStylePrompt: true,
      supportsSpeed: true, // Pitch-preserving FFmpeg atempo
      supportsPitch: false, // Not natively supported by Gemini TTS API
      supportsVolume: true, // Studio FFmpeg gain
      models: GEMINI_TTS_MODELS,
      voiceCount: configured ? GEMINI_PREBUILT_VOICES.length : 0,
      distinctNativeVoices: GEMINI_PREBUILT_VOICES.length,
      voiceLimitNote:
        'Gemini TTS offers 5 distinct native voices (Kore, Zephyr, Puck, Charon, Fenrir). For 10+ distinct voices, combine with Edge Permanent Voices, Mithi v2 Flash, or Maya 2 Native.',
      hardwareRequirementNote: 'Runs in Google Cloud via server-side GEMINI_API_KEY (0 local GPU/RAM required).',
      quotaNote: configured
        ? snap.exhausted
          ? `Free daily quota cap reached (${snap.requestsToday}/${snap.dailyFreeRpdLimit} requests today). Paid billing is not auto-activated.`
          : `${snap.remainingRequestsEstimate ?? 0}/${snap.dailyFreeRpdLimit} free-tier requests remaining today (preview tier enforces ~3-10 RPM & ~10-50 RPD).`
        : 'Uses Google AI Studio server credentials. Subject to strict free-tier RPM/RPD limits — never unlimited.',
      freeQuota: {
        limitLabel: `${snap.dailyFreeRpdLimit} free requests / day (safety cap)`,
        usedThisWindow: snap.requestsToday,
        windowLimit: snap.dailyFreeRpdLimit,
        remainingEstimate: snap.remainingRequestsEstimate,
        unit: 'requests',
        exhausted: snap.exhausted,
        resetNote: `Resets daily (UTC ${snap.dayKey})`,
        allowPaidOverage: snap.allowPaidOverage,
        liveBalanceSource: 'local-ledger',
      },
      usage: configured
        ? {
            requestsCount: Math.max(sessionRequestsToday, snap.requestsToday),
            charactersCount: Math.max(sessionCharactersToday, snap.charactersToday),
            tierLabel: snap.allowPaidOverage
              ? 'Gemini API (Paid Quota Permitted)'
              : 'Gemini Free Tier Guard (RPM/RPD Safe)',
            lastQuotaError: snap.lastError || lastQuotaError,
          }
        : undefined,
      error: !configured
        ? 'GEMINI_API_KEY is not configured. Using Edge Neural TTS (Free Fallback) automatically with zero paid charges.'
        : snap.exhausted
        ? snap.lastError || 'Gemini daily free request limit reached.'
        : undefined,
    };
  }

  async synthesizeChunk(options: ProviderSynthesisOptions): Promise<ProviderSynthesisResult> {
    syncDayWindow();
    const apiKey = this.assertKey();
    const gate = canUseGeminiForRequest();
    if (!gate.allowed) {
      throw new Error(gate.reason || 'Gemini TTS daily free quota limit reached.');
    }
    const cleanText = prepareTextForNaturalSpeech(options.text);
    if (!cleanText) {
      throw new Error('Cannot synthesize empty text chunk.');
    }

    const modelId = options.modelId || options.prosody.modelId || 'gemini-3.8-flash-lite-tts';
    const preset = getDeliveryPresetById(options.prosody.presetId);
    const rawStyle = (options.prosody.stylePrompt || preset.geminiStylePrompt || '').trim();
    const styleDirection = buildGeminiSpeechStylePrompt({
      baseStyle: rawStyle,
      languageCode: options.languageCode,
    });

    const validVoice = GEMINI_PREBUILT_VOICES.some((v) => v.id === options.voiceId)
      ? options.voiceId
      : 'Kore';

    const ai = createClient(apiKey);
    const maxAttempts = 3;
    let lastErr: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: modelId,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: styleDirection,
                  },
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
        recordGeminiRequestUsage(cleanText.length);

        return {
          buffer: wavBuffer,
          format: 'wav',
          modelId,
        };
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
        const isAuthOrMissingModel =
          msg.includes('403') ||
          msg.includes('permission_denied') ||
          msg.includes('api_key_invalid') ||
          msg.includes('404') ||
          msg.includes('not_found');
        if (isAuthOrMissingModel || attempt >= maxAttempts) {
          break;
        }
        const backoffMs = msg.includes('429') ? 1800 * attempt : 650 * attempt;
        await new Promise((r) => setTimeout(r, backoffMs));
      }
    }

    throw formatGeminiError(lastErr, modelId);
  }
}

export const geminiTtsProvider = new GeminiTTSProvider();
