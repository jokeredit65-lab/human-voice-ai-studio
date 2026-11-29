import {
  canUseCartesiaForChars,
  getCartesiaUsageSnapshot,
  isNonPlaceholderCredential,
  markCartesiaQuotaExhausted,
  recordCartesiaUsage,
  setCartesiaKeyValidity,
  updateCartesiaLiveBalance,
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

const CARTESIA_BASE_URL = 'https://api.cartesia.ai';
const CARTESIA_API_VERSION = '2026-08-14';

export const CARTESIA_MODELS: ProviderModelInfo[] = [
  {
    id: 'sonic-3.6',
    name: 'Sonic 3.6 (Recommended · 44 Languages incl. Hindi, Bengali, English)',
    description:
      'Flagship Cartesia Sonic neural model with expressive vocal texture, natural Hindi/Bengali/English fluency, and ultra-low latency.',
    supportedLanguages: ['hi', 'bn', 'en', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh', 'ar'],
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsEmotion: true,
    supportsSpeed: true,
    supportsPitch: false,
  },
  {
    id: 'sonic-2',
    name: 'Sonic 2 (Multilingual Expressive)',
    description: 'High-naturalness Cartesia multilingual voice engine.',
    supportedLanguages: ['hi', 'bn', 'en', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh'],
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsEmotion: false,
    supportsSpeed: true,
    supportsPitch: false,
  },
];

interface CartesiaVoiceRaw {
  id?: string;
  name?: string;
  description?: string;
  language?: string;
  gender?: string;
}

let cachedCartesiaVoices: VoiceInfo[] | null = null;
let cachedCartesiaVoicesAt = 0;
let cachedBalanceAt = 0;

function getCartesiaApiKey(): string {
  const raw = process.env.CARTESIA_API_KEY;
  return isNonPlaceholderCredential(raw) ? raw!.trim() : '';
}

function mapCartesiaGender(raw?: string): 'Male' | 'Female' | 'Neutral' {
  const norm = (raw || '').toLowerCase();
  if (norm === 'feminine' || norm === 'female') return 'Female';
  if (norm === 'masculine' || norm === 'male') return 'Male';
  return 'Neutral';
}

function mapCartesiaLanguageCode(locale?: string): string {
  if (!locale || locale === 'multilingual') return 'en';
  const base = locale.split('-')[0].toLowerCase();
  if (['hi', 'bn', 'en', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh', 'ar', 'ur'].includes(base)) {
    return base === 'ur' ? 'hi' : base;
  }
  return 'en';
}

async function fetchLiveBalanceSafe(apiKey: string): Promise<number | null> {
  const now = Date.now();
  if (now - cachedBalanceAt < 60_000) {
    return getCartesiaUsageSnapshot().liveBalanceCredits;
  }
  cachedBalanceAt = now;
  try {
    const res = await fetch(`${CARTESIA_BASE_URL}/balance`, {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey,
        'Cartesia-Version': CARTESIA_API_VERSION,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { remaining_credits?: number };
    if (typeof data?.remaining_credits === 'number' && Number.isFinite(data.remaining_credits)) {
      updateCartesiaLiveBalance(data.remaining_credits);
      return data.remaining_credits;
    }
  } catch {
    // /balance may require admin key scope; local monthly ledger still enforces free cap
  }
  return null;
}

export class CartesiaTTSProvider implements TTSProvider {
  readonly id = 'cartesia-sonic' as const;
  readonly name = 'Cartesia Sonic (Neural Free Tier)';
  readonly description =
    'Expressive human-like neural voice engine supporting Hindi, Bengali, and English within Cartesia’s official monthly free credits (no auto-paid overage).';
  readonly maxChunkChars = 1200;

  isConfigured(): boolean {
    return getCartesiaApiKey().length > 0;
  }

  async listVoices(): Promise<VoiceInfo[]> {
    const apiKey = getCartesiaApiKey();
    if (!apiKey) return [];

    const now = Date.now();
    if (cachedCartesiaVoices && now - cachedCartesiaVoicesAt < 1000 * 60 * 5) {
      return cachedCartesiaVoices;
    }

    try {
      const res = await fetch(`${CARTESIA_BASE_URL}/voices?limit=100`, {
        method: 'GET',
        headers: {
          'X-API-Key': apiKey,
          'Cartesia-Version': CARTESIA_API_VERSION,
        },
      });
      if (res.status === 401 || res.status === 403) {
        setCartesiaKeyValidity(
          false,
          `Provided CARTESIA_API_KEY was rejected (HTTP ${res.status}). Optional Cartesia remains inactive.`
        );
        return [];
      }
      if (!res.ok) {
        return cachedCartesiaVoices ?? [];
      }
      setCartesiaKeyValidity(true);
      const raw = (await res.json()) as CartesiaVoiceRaw[] | { data?: CartesiaVoiceRaw[] };
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
      const mapped: VoiceInfo[] = list
        .filter((v): v is CartesiaVoiceRaw & { id: string; name: string } => Boolean(v?.id && v?.name))
        .map((v) => {
          const lang = v.language || 'en';
          const gender = mapCartesiaGender(v.gender);
          return {
            id: v.id,
            name: v.name,
            shortName: `${v.name} (Cartesia Sonic)`,
            friendlyName: `${v.name} — Cartesia Sonic (${lang.toUpperCase()})`,
            locale: lang.includes('-') ? lang : lang === 'hi' ? 'hi-IN' : lang === 'bn' ? 'bn-IN' : 'en-US',
            languageGroup: `Cartesia (${lang.toUpperCase()})`,
            gender,
            providerId: 'cartesia-sonic',
            supportsNativeEmotion: true,
            isExpressiveModel: true,
            isMultilingualModel: true,
            recommendedFor: ['Cartesia Sonic', 'Expressive', 'Multilingual'],
            supportedLanguages: CARTESIA_MODELS[0].supportedLanguages,
            description: v.description || 'Official Cartesia Sonic voice from your account library.',
          };
        });

      cachedCartesiaVoices = mapped;
      cachedCartesiaVoicesAt = now;
      return mapped;
    } catch {
      return cachedCartesiaVoices ?? [];
    }
  }

  async synthesizeChunk(options: ProviderSynthesisOptions): Promise<ProviderSynthesisResult> {
    const apiKey = getCartesiaApiKey();
    if (!apiKey) {
      throw new Error(
        'Cartesia Sonic is not active because CARTESIA_API_KEY is not configured on the server.'
      );
    }

    const cleanText = options.text.trim();
    const quotaGate = canUseCartesiaForChars(cleanText.length);
    if (!quotaGate.allowed) {
      throw new Error(quotaGate.reason || 'Cartesia monthly free quota limit reached.');
    }

    const modelId = CARTESIA_MODELS.some((m) => m.id === options.modelId)
      ? options.modelId!
      : CARTESIA_MODELS[0].id;
    const langCode = mapCartesiaLanguageCode(options.languageCode);

    // Resolve UUID: if caller passed a non-UUID (e.g. a permanent slot ID), pick a matching live Cartesia voice
    let voiceUuid = options.voiceId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(voiceUuid);
    if (!isUuid) {
      const liveVoices = await this.listVoices();
      const preferFemale = /Swara|Tanishaa|Emma|Neerja|Ava|Kore|Zephyr|Ahana|Vaidehi|Malini|Charvi|Jahnavi/i.test(
        options.voiceId
      );
      const preferred =
        liveVoices.find(
          (v) =>
            v.gender === (preferFemale ? 'Female' : 'Male') &&
            (v.locale.toLowerCase().startsWith(langCode) || v.isMultilingualModel)
        ) ??
        liveVoices.find((v) => v.gender === (preferFemale ? 'Female' : 'Male')) ??
        liveVoices[0];

      if (!preferred) {
        throw new Error('No voices returned from Cartesia /voices endpoint for your API key.');
      }
      voiceUuid = preferred.id;
    }

    const payload: Record<string, unknown> = {
      model_id: modelId,
      transcript: cleanText,
      voice: {
        mode: 'id',
        id: voiceUuid,
      },
      language: langCode,
      output_format: {
        container: 'wav',
        encoding: 'pcm_s16le',
        sample_rate: 44100,
      },
    };

    if (typeof options.prosody.rate === 'number' && Math.abs(options.prosody.rate - 1.0) >= 0.05) {
      payload.speed = Number(Math.max(0.6, Math.min(1.5, options.prosody.rate)).toFixed(2));
    }

    const res = await fetch(`${CARTESIA_BASE_URL}/tts/bytes`, {
      method: 'POST',
      headers: {
        'X-API-Key': apiKey,
        'Cartesia-Version': CARTESIA_API_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      if (res.status === 401 || res.status === 403) {
        const msg = `Provided CARTESIA_API_KEY is invalid or unauthorized (HTTP ${res.status}). Optional Cartesia remains inactive.`;
        setCartesiaKeyValidity(false, msg);
        throw new Error(msg);
      }
      if (res.status === 402 || res.status === 429 || /credit|quota|limit|balance/i.test(errText)) {
        const msg = `Cartesia free quota reached or rate-limited (HTTP ${res.status}). Paid overage is blocked (ALLOW_PAID_CARTESIA=false).`;
        markCartesiaQuotaExhausted(msg);
        throw new Error(msg);
      }
      throw new Error(`Cartesia Sonic API error (${res.status}): ${errText.slice(0, 220)}`);
    }

    const audioBuffer = Buffer.from(await res.arrayBuffer());
    if (audioBuffer.length === 0) {
      throw new Error('Cartesia Sonic returned an empty audio response.');
    }

    const liveBalance = await fetchLiveBalanceSafe(apiKey);
    recordCartesiaUsage(cleanText.length, liveBalance);

    return {
      buffer: audioBuffer,
      format: 'wav',
      modelId,
    };
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    const apiKey = getCartesiaApiKey();
    const configured = Boolean(apiKey);
    const snap = getCartesiaUsageSnapshot();

    let voices: VoiceInfo[] = [];
    if (configured) {
      await fetchLiveBalanceSafe(apiKey);
      voices = await this.listVoices();
    }
    const updatedSnap = getCartesiaUsageSnapshot();
    const available = configured && !updatedSnap.keyInvalid && !updatedSnap.exhausted;

    return {
      id: this.id,
      name: this.name,
      shortName: 'Cartesia Sonic',
      tier: 'optional',
      priorityRank: 2,
      description: this.description,
      requiresApiKey: true,
      envVarName: 'CARTESIA_API_KEY',
      configured,
      available,
      requiresInternet: true,
      isFree: true,
      supportsStylePrompt: false,
      supportsSpeed: true,
      supportsPitch: false,
      supportsVolume: false,
      models: CARTESIA_MODELS,
      voiceCount: available ? voices.length : 0,
      distinctNativeVoices: available ? voices.length : 0,
      voiceLimitNote: available
        ? `${voices.length} official voice(s) loaded from your Cartesia library.`
        : 'Optional provider: add a valid server-side CARTESIA_API_KEY to activate Cartesia Sonic voices.',
      quotaNote: configured
        ? updatedSnap.keyInvalid
          ? 'Provided CARTESIA_API_KEY is invalid. Cartesia remains inactive until a valid key is supplied.'
          : updatedSnap.exhausted
          ? `Free monthly quota exhausted (${updatedSnap.creditsUsedThisMonth.toLocaleString()}/${updatedSnap.monthlyFreeLimit.toLocaleString()} credits). Auto-paid usage is disabled (ALLOW_PAID_CARTESIA=false).`
          : `${updatedSnap.remainingCredits?.toLocaleString() ?? '?'} / ${updatedSnap.monthlyFreeLimit.toLocaleString()} free monthly credits remaining (1 credit ≈ 1 char).`
        : 'Optional Cartesia free tier provides ~20,000 credits/month. Not required for startup; paid usage is always blocked (ALLOW_PAID_CARTESIA=false).',
      freeQuota: {
        limitLabel: `${updatedSnap.monthlyFreeLimit.toLocaleString()} credits / month`,
        usedThisWindow: updatedSnap.creditsUsedThisMonth,
        windowLimit: updatedSnap.monthlyFreeLimit,
        remainingEstimate: updatedSnap.remainingCredits,
        unit: 'credits',
        exhausted: updatedSnap.exhausted,
        resetNote: `Resets monthly (UTC ${updatedSnap.monthKey})`,
        allowPaidOverage: updatedSnap.allowPaidOverage,
        liveBalanceSource: updatedSnap.liveBalanceCredits !== null ? 'api' : 'local-ledger',
      },
      usage: {
        requestsCount: updatedSnap.requestsThisMonth,
        charactersCount: updatedSnap.creditsUsedThisMonth,
        tierLabel: updatedSnap.allowPaidOverage
          ? 'Paid Overage Explicitly Enabled'
          : 'Free Tier Only (ALLOW_PAID_CARTESIA=false)',
        lastQuotaError: updatedSnap.lastError,
      },
      error: !configured
        ? 'Optional provider not configured: CARTESIA_API_KEY is not set. App runs normally with Gemini Primary & Edge Fallback.'
        : updatedSnap.keyInvalid
        ? updatedSnap.lastError || 'Provided CARTESIA_API_KEY is invalid or unauthorized.'
        : updatedSnap.exhausted
        ? updatedSnap.lastError || 'Monthly free credits exhausted.'
        : undefined,
    };
  }
}

export const cartesiaProvider = new CartesiaTTSProvider();
