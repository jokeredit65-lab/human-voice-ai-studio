import { pickDefaultVoiceForLocale } from '../../src/shared/language.ts';
import {
  PERMANENT_VOICE_CROSS_ENGINE_SLOTS,
  PERMANENT_VOICE_PROFILES,
} from '../../src/shared/permanentVoices.ts';
import type {
  ConcreteProviderId,
  MultilingualVoiceMap,
  ProviderCapabilities,
  ProviderId,
  VoiceInfo,
} from '../../src/shared/types.ts';
import {
  SMART_PRIORITY_ORDER,
  canUseCartesiaForChars,
  canUseGeminiForRequest,
} from '../services/usageManager.ts';
import { cartesiaProvider } from './cartesiaProvider.ts';
import { edgeTtsProvider } from './edgeTtsProvider.ts';
import { elevenLabsProvider } from './elevenLabsProvider.ts';
import { geminiTtsProvider } from './geminiTtsProvider.ts';
import { maya2Provider } from './maya2Provider.ts';
import { getActiveMithiVariant, mithiProvider } from './mithiProvider.ts';
import type { TTSProvider } from './types.ts';

const CONCRETE_PROVIDERS: Record<ConcreteProviderId, TTSProvider> = {
  'cartesia-sonic': cartesiaProvider,
  'maya2-native': maya2Provider,
  'mithi-flash': mithiProvider,
  'gemini-tts': geminiTtsProvider,
  'edge-tts': edgeTtsProvider,
  'elevenlabs': elevenLabsProvider,
};

export const ORDERED_PROVIDER_IDS: ConcreteProviderId[] = [...SMART_PRIORITY_ORDER, 'elevenlabs'];

export function isValidConcreteProviderId(raw: unknown): raw is ConcreteProviderId {
  return (
    raw === 'cartesia-sonic' ||
    raw === 'maya2-native' ||
    raw === 'mithi-flash' ||
    raw === 'gemini-tts' ||
    raw === 'edge-tts' ||
    raw === 'elevenlabs'
  );
}

export function isValidProviderId(raw: unknown): raw is ProviderId {
  return raw === 'smart-auto' || isValidConcreteProviderId(raw);
}

export interface SmartResolutionResult {
  provider: TTSProvider;
  requestedId: ProviderId;
  fallbackUsed: boolean;
  fallbackReason?: string;
}

/**
 * Evaluates Smart Free Usage priority order:
 * 1. Gemini TTS (Primary · legitimate free daily quota)
 * 2. Cartesia Sonic (Optional · active only when valid CARTESIA_API_KEY is set & within free monthly credits)
 * 3. Maya 2 Native (Optional · active only when MAYA2_SERVER_URL is configured & healthy)
 * 4. Mithi v1/v2 Flash (Optional · active only when MITHI_SERVER_URL is configured & healthy)
 * 5. Edge Neural TTS (Always-ready free fallback)
 */
export async function resolveSmartProvider(
  charCountEstimate = 100
): Promise<{ provider: TTSProvider; reason: string }> {
  const skippedReasons: string[] = [];

  // 1. Primary: Gemini TTS within official free-tier cap
  const geminiGate = canUseGeminiForRequest();
  if (geminiGate.allowed) {
    return {
      provider: geminiTtsProvider,
      reason: 'Selected Gemini TTS (Primary provider within free quota).',
    };
  }
  if (geminiTtsProvider.isConfigured() && geminiGate.reason) {
    skippedReasons.push(geminiGate.reason);
  }

  // 2. Optional: Cartesia Sonic (only when a valid key is set and free monthly credits remain)
  const cartesiaGate = canUseCartesiaForChars(charCountEstimate);
  if (cartesiaGate.allowed) {
    return {
      provider: cartesiaProvider,
      reason: 'Selected optional Cartesia Sonic (valid key & within free monthly credits).',
    };
  }
  if (cartesiaProvider.isConfigured() && cartesiaGate.reason) {
    skippedReasons.push(cartesiaGate.reason);
  }

  // 3. Optional: Maya 2 Native (only when MAYA2_SERVER_URL is configured & healthy)
  if (maya2Provider.isConfigured() && (await maya2Provider.checkHealth())) {
    return {
      provider: maya2Provider,
      reason: 'Selected optional Maya 2 Native GPU server ($0 API cost).',
    };
  }

  // 4. Optional: Mithi v1/v2 Flash (only when MITHI_SERVER_URL is configured & healthy)
  if (mithiProvider.isConfigured() && (await mithiProvider.checkServerHealth())) {
    return {
      provider: mithiProvider,
      reason: 'Selected optional Mithi Flash server ($0 API cost).',
    };
  }

  // 5. Edge Neural Free Fallback
  return {
    provider: edgeTtsProvider,
    reason:
      skippedReasons.length > 0
        ? `Using Edge Neural Free Fallback because: ${skippedReasons.join(' | ')}`
        : 'Using Edge Neural Free Fallback (all 10 permanent voices active at $0 cost).',
  };
}

/**
 * Resolves either 'smart-auto' or an explicit engine.
 * If an explicit cloud engine is out of free quota or not configured, automatically
 * falls back to the best available free/local engine while recording the exact fallback reason.
 */
export async function resolveProviderWithSmartFallback(
  requestedId: ProviderId | undefined,
  charCountEstimate = 100
): Promise<SmartResolutionResult> {
  const target: ProviderId = requestedId ?? 'smart-auto';

  if (target === 'smart-auto') {
    const smart = await resolveSmartProvider(charCountEstimate);
    return {
      provider: smart.provider,
      requestedId: 'smart-auto',
      fallbackUsed: false,
      fallbackReason: smart.reason,
    };
  }

  const chosen = CONCRETE_PROVIDERS[target];
  if (!chosen) {
    throw new Error(`Unsupported TTS provider "${String(target)}".`);
  }

  if (target === 'cartesia-sonic') {
    const gate = canUseCartesiaForChars(charCountEstimate);
    if (!gate.allowed) {
      const smart = await resolveSmartProvider(charCountEstimate);
      return {
        provider: smart.provider,
        requestedId: target,
        fallbackUsed: true,
        fallbackReason: `${gate.reason} Switched automatically to ${smart.provider.name}.`,
      };
    }
  } else if (target === 'gemini-tts') {
    const gate = canUseGeminiForRequest();
    if (!gate.allowed) {
      const smart = await resolveSmartProvider(charCountEstimate);
      return {
        provider: smart.provider,
        requestedId: target,
        fallbackUsed: true,
        fallbackReason: `${gate.reason} Switched automatically to ${smart.provider.name}.`,
      };
    }
  } else if (target === 'maya2-native') {
    const healthy = maya2Provider.isConfigured() && (await maya2Provider.checkHealth());
    if (!healthy) {
      const smart = await resolveSmartProvider(charCountEstimate);
      return {
        provider: smart.provider,
        requestedId: target,
        fallbackUsed: true,
        fallbackReason: `Optional Maya 2 Native is not configured (MAYA2_SERVER_URL missing or offline). Switched automatically to ${smart.provider.name}.`,
      };
    }
  } else if (target === 'mithi-flash') {
    const ready = mithiProvider.isConfigured() && (await mithiProvider.checkServerHealth());
    if (!ready) {
      const smart = await resolveSmartProvider(charCountEstimate);
      return {
        provider: smart.provider,
        requestedId: target,
        fallbackUsed: true,
        fallbackReason: `Optional Mithi Flash is not configured (MITHI_SERVER_URL missing or offline). Switched automatically to ${smart.provider.name}.`,
      };
    }
  }

  return {
    provider: chosen,
    requestedId: target,
    fallbackUsed: false,
  };
}

export function getProviderById(providerId: ProviderId | undefined): TTSProvider {
  if (!providerId || providerId === 'smart-auto') {
    if (canUseGeminiForRequest().allowed) return geminiTtsProvider;
    if (canUseCartesiaForChars(100).allowed) return cartesiaProvider;
    return edgeTtsProvider;
  }
  const found = CONCRETE_PROVIDERS[providerId];
  if (!found) {
    throw new Error(`Unsupported TTS provider "${String(providerId)}".`);
  }
  return found;
}

export async function getAllProviderCapabilities(): Promise<ProviderCapabilities[]> {
  const concreteCaps = await Promise.all(
    ORDERED_PROVIDER_IDS.map((id) => CONCRETE_PROVIDERS[id].getCapabilities())
  );
  const smartWinner = await resolveSmartProvider(100);

  const smartCap: ProviderCapabilities = {
    id: 'smart-auto',
    name: 'Smart Free Usage Router (Auto)',
    shortName: 'Smart Free Auto',
    tier: 'smart-router',
    priorityRank: 0,
    description:
      'Primary Gemini Free Tier first, optional Cartesia / Maya 2 / Mithi when configured, and automatic Edge Neural Free Fallback. Paid API usage is never enabled automatically.',
    requiresApiKey: false,
    configured: true,
    available: true,
    requiresInternet: false,
    isFree: true,
    supportsStylePrompt: true,
    supportsSpeed: true,
    supportsPitch: true,
    supportsVolume: true,
    models: [],
    voiceCount: 10,
    distinctNativeVoices: 10,
    voiceLimitNote:
      'Exposes all 10 Permanent Studio Voices (5 Male, 5 Female) and maps each character consistently onto the active engine.',
    quotaNote: `Currently routing to: ${smartWinner.provider.name}. Never triggers unexpected paid charges.`,
  };

  return [smartCap, ...concreteCaps];
}

export function isFemaleVoice(voiceId: string, voices?: VoiceInfo[]): boolean {
  const match = voices?.find((v) => v.id === voiceId);
  if (match) return match.gender === 'Female';
  return /Swara|Tanishaa|Nabanita|Neerja|Aria|Ava|Emma|Jenny|Sonia|Libby|Uzma|Gul|Salma|Laila|Amina|Ximena|Elvira|Dalia|Vivienne|Denise|Eloise|Tanja|Thalita|Francisca|Raquel|Nanami|SunHi|Xiaoxiao|Xiaoyi|Kore|Zephyr|Ahana|Vaidehi|Malini|Charvi|Jahnavi|Nivedita|Ishwari|Vrinda|Kayal|Tanushree/i.test(
    voiceId
  );
}

/**
 * Maps a permanent studio voice ID (or any voice ID) consistently onto the active concrete engine
 * so character gender & persona remain stable during Smart Routing or provider fallback.
 */
export function mapVoiceIdForEngine(
  requestedVoiceId: string,
  targetEngine: ConcreteProviderId,
  targetVoices: VoiceInfo[],
  preferFemale?: boolean,
  targetLocale = 'hi-IN'
): string {
  if (targetVoices.some((v) => v.id === requestedVoiceId)) {
    return requestedVoiceId;
  }

  const slot = PERMANENT_VOICE_CROSS_ENGINE_SLOTS.find(
    (s) =>
      s.edgeVoiceId === requestedVoiceId ||
      s.maya2VoiceId.toLowerCase() === requestedVoiceId.toLowerCase() ||
      s.mithiV2VoiceId.toLowerCase() === requestedVoiceId.toLowerCase() ||
      s.geminiVoiceId.toLowerCase() === requestedVoiceId.toLowerCase()
  );

  const female = preferFemale ?? (slot ? slot.gender === 'Female' : isFemaleVoice(requestedVoiceId, targetVoices));

  if (targetEngine === 'maya2-native' && slot) {
    return slot.maya2VoiceId;
  }
  if (targetEngine === 'mithi-flash' && slot) {
    return getActiveMithiVariant() === 'v1-flash' ? slot.mithiV1VoiceId : slot.mithiV2VoiceId;
  }
  if (targetEngine === 'gemini-tts' && slot) {
    return slot.geminiVoiceId;
  }
  if (targetEngine === 'edge-tts' && slot) {
    return slot.edgeVoiceId;
  }

  return selectBestVoiceForLocale(targetVoices, targetLocale, female, undefined, undefined, targetEngine);
}

function rankCandidateVoice(v: VoiceInfo, preferFemale: boolean): number {
  let score = 0;
  if ((preferFemale && v.gender === 'Female') || (!preferFemale && v.gender === 'Male')) {
    score += 100;
  }
  if (v.isExpressiveModel) score += 25;
  if (v.isMultilingualModel) score += 15;
  if (
    /Madhur|Swara|Tanishaa|Bashkar|Pradeep|Neerja|Prabhat|Andrew|Ava|Emma|Kore|Zephyr|Puck|Charon|Fenrir|Ahana|Vaidehi|Malini|Charvi|Jahnavi|Anirban|Nakul|Vasant|Siddhant|Satvik/i.test(
      v.shortName
    )
  ) {
    score += 12;
  }
  return score;
}

export function selectBestVoiceForLocale(
  voices: VoiceInfo[],
  targetLocale: string,
  preferFemale: boolean,
  customMap?: MultilingualVoiceMap,
  explicitVoiceId?: string,
  providerId: ProviderId = 'edge-tts'
): string {
  if (explicitVoiceId && voices.some((v) => v.id === explicitVoiceId)) {
    return explicitVoiceId;
  }

  if (customMap?.byLocale?.[targetLocale] && voices.some((v) => v.id === customMap.byLocale?.[targetLocale])) {
    return customMap.byLocale[targetLocale];
  }
  if (targetLocale.startsWith('hi') && customMap?.hindiVoiceId && voices.some((v) => v.id === customMap.hindiVoiceId)) {
    return customMap.hindiVoiceId;
  }
  if (targetLocale.startsWith('bn') && customMap?.bengaliVoiceId && voices.some((v) => v.id === customMap.bengaliVoiceId)) {
    return customMap.bengaliVoiceId;
  }
  if (targetLocale === 'en-IN' && customMap?.hinglishVoiceId && voices.some((v) => v.id === customMap.hinglishVoiceId)) {
    return customMap.hinglishVoiceId;
  }
  if (targetLocale.startsWith('en') && customMap?.englishVoiceId && voices.some((v) => v.id === customMap.englishVoiceId)) {
    return customMap.englishVoiceId;
  }

  if (voices.length === 0) {
    if (providerId === 'edge-tts' || providerId === 'smart-auto') {
      return pickDefaultVoiceForLocale(targetLocale, preferFemale, customMap);
    }
    if (providerId === 'maya2-native') return preferFemale ? 'Ahana' : 'Anirban';
    if (providerId === 'mithi-flash') return preferFemale ? 'charvi' : 'satvik';
    return preferFemale ? 'Kore' : 'Puck';
  }

  const normalizedTarget = targetLocale.toLowerCase();
  const langPrefix = normalizedTarget.split('-')[0];

  const exactMatches = voices.filter((v) => v.locale.toLowerCase() === normalizedTarget);
  if (exactMatches.length > 0) {
    exactMatches.sort((a, b) => rankCandidateVoice(b, preferFemale) - rankCandidateVoice(a, preferFemale));
    return exactMatches[0].id;
  }

  const familyMatches = voices.filter((v) => v.locale.toLowerCase().startsWith(`${langPrefix}-`));
  if (familyMatches.length > 0) {
    familyMatches.sort((a, b) => rankCandidateVoice(b, preferFemale) - rankCandidateVoice(a, preferFemale));
    return familyMatches[0].id;
  }

  const multilingualMatches = voices.filter(
    (v) =>
      v.isMultilingualModel ||
      v.supportedLanguages?.includes(langPrefix) ||
      v.locale === 'multilingual'
  );
  if (multilingualMatches.length > 0) {
    multilingualMatches.sort((a, b) => rankCandidateVoice(b, preferFemale) - rankCandidateVoice(a, preferFemale));
    return multilingualMatches[0].id;
  }

  if (providerId !== 'edge-tts' && providerId !== 'smart-auto') {
    const sorted = [...voices].sort((a, b) => rankCandidateVoice(b, preferFemale) - rankCandidateVoice(a, preferFemale));
    return sorted[0].id;
  }

  const fallbackPool = PERMANENT_VOICE_PROFILES;
  const fallbackMatch = fallbackPool.find(
    (v) => v.gender === (preferFemale ? 'Female' : 'Male') && v.locale.toLowerCase().startsWith(langPrefix)
  );
  return fallbackMatch?.id ?? pickDefaultVoiceForLocale(targetLocale, preferFemale, customMap);
}

export function getNativeVoicesForLocale(voices: VoiceInfo[], locale: string): VoiceInfo[] {
  const norm = locale.toLowerCase();
  const prefix = norm.split('-')[0];
  const exact = voices.filter((v) => v.locale.toLowerCase() === norm);
  const family = voices.filter((v) => v.locale.toLowerCase().startsWith(`${prefix}-`) && v.locale.toLowerCase() !== norm);
  return [...exact, ...family];
}
