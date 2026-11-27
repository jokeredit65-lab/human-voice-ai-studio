import { pickDefaultVoiceForLocale } from '../../src/shared/language.ts';
import type {
  MultilingualVoiceMap,
  ProviderCapabilities,
  ProviderId,
  VoiceInfo,
} from '../../src/shared/types.ts';
import { edgeTtsProvider } from './edgeTtsProvider.ts';
import { geminiTtsProvider } from './geminiTtsProvider.ts';
import type { TTSProvider } from './types.ts';

const PROVIDERS: Record<ProviderId, TTSProvider> = {
  'gemini-tts': geminiTtsProvider,
  'edge-tts': edgeTtsProvider,
};

export const ORDERED_PROVIDER_IDS: ProviderId[] = ['gemini-tts', 'edge-tts'];

export function isValidProviderId(raw: unknown): raw is ProviderId {
  return raw === 'gemini-tts' || raw === 'edge-tts';
}

/**
 * Resolves a provider strictly by ID. Never silently substitutes Edge TTS
 * when Gemini Neural TTS is explicitly requested.
 */
export function getProviderById(providerId: ProviderId | undefined): TTSProvider {
  if (!providerId) {
    return geminiTtsProvider.isConfigured() ? geminiTtsProvider : edgeTtsProvider;
  }
  const found = PROVIDERS[providerId];
  if (!found) {
    throw new Error(`Unsupported TTS provider "${String(providerId)}".`);
  }
  return found;
}

export async function getAllProviderCapabilities(): Promise<ProviderCapabilities[]> {
  return Promise.all(ORDERED_PROVIDER_IDS.map((id) => PROVIDERS[id].getCapabilities()));
}

export function isFemaleVoice(voiceId: string, voices?: VoiceInfo[]): boolean {
  const match = voices?.find((v) => v.id === voiceId);
  if (match) return match.gender === 'Female';
  return /Swara|Tanishaa|Nabanita|Neerja|Aria|Ava|Emma|Jenny|Sonia|Libby|Uzma|Gul|Salma|Laila|Amina|Ximena|Elvira|Dalia|Vivienne|Denise|Eloise|Tanja|Thalita|Francisca|Raquel|Nanami|SunHi|Xiaoxiao|Xiaoyi|Kore|Zephyr/i.test(
    voiceId
  );
}

function rankCandidateVoice(v: VoiceInfo, preferFemale: boolean): number {
  let score = 0;
  if ((preferFemale && v.gender === 'Female') || (!preferFemale && v.gender === 'Male')) {
    score += 100;
  }
  if (v.isExpressiveModel) score += 25;
  if (v.isMultilingualModel) score += 15;
  if (
    /Madhur|Swara|Tanishaa|Bashkar|Nabanita|Pradeep|Neerja|Prabhat|Andrew|Ava|Uzma|Asad|Salma|Shakir|Alvaro|Ximena|Vivienne|Remy|Christoph|Tanja|Thalita|Antonio|Nanami|Keita|SunHi|Hyunsu|Xiaoxiao|Yunxi|Kore|Zephyr|Puck|Charon|Fenrir/i.test(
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
    return providerId === 'edge-tts'
      ? pickDefaultVoiceForLocale(targetLocale, preferFemale, customMap)
      : preferFemale
      ? 'Kore'
      : 'Puck';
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

  if (providerId !== 'edge-tts') {
    const sorted = [...voices].sort((a, b) => rankCandidateVoice(b, preferFemale) - rankCandidateVoice(a, preferFemale));
    return sorted[0].id;
  }

  return pickDefaultVoiceForLocale(targetLocale, preferFemale, customMap);
}

export function getNativeVoicesForLocale(voices: VoiceInfo[], locale: string): VoiceInfo[] {
  const norm = locale.toLowerCase();
  const prefix = norm.split('-')[0];
  const exact = voices.filter((v) => v.locale.toLowerCase() === norm);
  const family = voices.filter((v) => v.locale.toLowerCase().startsWith(`${prefix}-`) && v.locale.toLowerCase() !== norm);
  return [...exact, ...family];
}
