import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { Voice } from 'msedge-tts';
import {
  PERMANENT_VOICE_PROFILES,
  ensurePermanentVoicesIncluded,
} from '../../src/shared/permanentVoices.ts';
import { getDeliveryPresetById } from '../../src/shared/presets.ts';
import {
  guardChunkBoundaryNoOverlap,
  prepareTextForNaturalSpeech,
  splitParagraphIntoCleanSentences,
} from '../../src/shared/speechFlow.ts';
import type {
  ProsodySettings,
  ProviderCapabilities,
  ProviderModelInfo,
  VoiceInfo,
} from '../../src/shared/types.ts';
import type {
  ProviderSynthesisOptions,
  ProviderSynthesisResult,
  TextChunk,
  TTSProvider,
} from './types.ts';
import {
  getLocalProviderUsageSnapshot,
  recordLocalProviderUsage,
} from '../services/usageManager.ts';

const EDGE_MODELS: ProviderModelInfo[] = [
  {
    id: 'edge-read-aloud',
    name: 'Microsoft Edge ReadAloud Neural (Free Fallback)',
    description: 'Free internet-based neural voices with SSML rate, pitch, and volume curves (no native emotion acting tags).',
    supportedLanguages: ['hi', 'bn', 'en', 'ur', 'ar', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh'],
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsEmotion: false,
    supportsSpeed: true,
    supportsPitch: true,
  },
];

const VOICE_CACHE_TTL_MS = 1000 * 60 * 30; // 30 minutes
const MAX_CHUNK_CHARS = 850;

function classifyLanguageGroup(locale: string): VoiceInfo['languageGroup'] {
  if (locale.startsWith('hi-')) return 'Hindi';
  if (locale === 'bn-IN') return 'Bengali (India)';
  if (locale === 'bn-BD') return 'Bengali (Bangladesh)';
  if (locale === 'en-IN') return 'Hinglish / Indian English';
  if (locale.startsWith('en-')) return 'English';
  if (locale.startsWith('ur-')) return 'Urdu';
  if (locale.startsWith('ar-')) return 'Arabic';
  if (locale.startsWith('es-')) return 'Spanish';
  if (locale.startsWith('fr-')) return 'French';
  if (locale.startsWith('de-')) return 'German';
  if (locale.startsWith('pt-')) return 'Portuguese';
  if (locale.startsWith('ja-')) return 'Japanese';
  if (locale.startsWith('ko-')) return 'Korean';
  if (locale.startsWith('zh-')) return 'Chinese';
  return 'Other';
}

function buildRecommendations(voice: Voice): string[] {
  const tags: string[] = [];
  const locale = voice.Locale;
  const short = voice.ShortName;
  if (locale.startsWith('hi-')) tags.push('Hindi', 'Storytelling');
  if (locale === 'bn-IN') tags.push('Bengali India', 'Storytelling');
  if (locale === 'bn-BD') tags.push('Bengali Bangladesh', 'Narration');
  if (locale === 'en-IN') tags.push('Hinglish', 'Indian English');
  if (locale.startsWith('en-') && locale !== 'en-IN') tags.push('English', 'Narration');
  if (locale.startsWith('ur-')) tags.push('Urdu', 'Native');
  if (locale.startsWith('ar-')) tags.push('Arabic', 'Native');
  if (locale.startsWith('es-')) tags.push('Spanish');
  if (locale.startsWith('fr-')) tags.push('French');
  if (locale.startsWith('de-')) tags.push('German');
  if (locale.startsWith('pt-')) tags.push('Portuguese');
  if (locale.startsWith('ja-')) tags.push('Japanese');
  if (locale.startsWith('ko-')) tags.push('Korean');
  if (locale.startsWith('zh-')) tags.push('Chinese');
  if (short.includes('Expressive')) tags.push('Expressive Neural Model');
  if (short.includes('Multilingual')) tags.push('Multilingual Model');
  if (short.includes('Madhur') || short.includes('Bashkar') || short.includes('Pradeep') || short.includes('Andrew')) {
    tags.push('Documentary');
  }
  if (short.includes('Swara') || short.includes('Tanishaa') || short.includes('Nabanita') || short.includes('Neerja') || short.includes('Aria') || short.includes('Ava')) {
    tags.push('Conversational');
  }
  return tags;
}

function formatFriendlyName(voice: Voice): string {
  const cleaned = voice.FriendlyName
    .replace(/^Microsoft\s+/i, '')
    .replace(/\s+Online\s+\(Natural\)\s*-\s*/i, ' — ');
  return cleaned || voice.ShortName;
}

function normalizeVoice(voice: Voice): VoiceInfo {
  const gender: VoiceInfo['gender'] =
    voice.Gender === 'Male' ? 'Male' : voice.Gender === 'Female' ? 'Female' : 'Neutral';

  return {
    id: voice.ShortName,
    name: voice.ShortName.split('-').slice(2).join('-').replace(/Neural$/, ''),
    shortName: voice.ShortName,
    friendlyName: formatFriendlyName(voice),
    locale: voice.Locale,
    languageGroup: classifyLanguageGroup(voice.Locale),
    gender,
    providerId: 'edge-tts',
    supportsNativeEmotion: false, // Edge ReadAloud API supports SSML prosody, not mstts:express-as
    isExpressiveModel: voice.ShortName.includes('Expressive'),
    isMultilingualModel: voice.ShortName.includes('Multilingual'),
    recommendedFor: buildRecommendations(voice),
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeEffectiveProsody(prosody: ProsodySettings): {
  rateStr: string;
  pitchStr: string;
  volumeStr: string;
  pauseMs: number;
} {
  const preset = getDeliveryPresetById(prosody.presetId);

  // Subtle naturalness calibration avoiding robotic speed/pitch distortion
  const naturalnessRateOffset =
    prosody.naturalness === 'conversational' ? -2 : prosody.naturalness === 'expressive' ? -4 : 0;
  const naturalnessPitchOffset =
    prosody.naturalness === 'expressive' ? 1 : 0;

  const baseRatePct = Math.round((prosody.rate - 1.0) * 100);
  const totalRatePct = clamp(baseRatePct + preset.rateDeltaPct + naturalnessRateOffset, -32, 48);
  const rateStr = `${totalRatePct >= 0 ? '+' : ''}${totalRatePct}%`;

  const totalPitchHz = clamp(Math.round(prosody.pitchHz + preset.pitchDeltaHz + naturalnessPitchOffset), -25, 25);
  const pitchStr = `${totalPitchHz >= 0 ? '+' : ''}${totalPitchHz}Hz`;

  const baseVolumeDelta = Math.round(prosody.volumePct - 100);
  const totalVolumeDelta = clamp(baseVolumeDelta + preset.volumeDeltaPct, -45, 45);
  const volumeStr = `${totalVolumeDelta >= 0 ? '+' : ''}${totalVolumeDelta}%`;

  const effectivePause = clamp(
    typeof prosody.pauseMs === 'number' ? prosody.pauseMs : preset.pauseMs,
    0,
    3000
  );

  return { rateStr, pitchStr, volumeStr, pauseMs: effectivePause };
}

/**
 * Splits long text into ordered chunks <= maxChars while strictly preserving
 * sentence boundaries, punctuation, and paragraph break pause timings.
 */
export function chunkTextPreservingStructure(
  rawText: string,
  sentencePauseMs: number,
  maxChars: number = MAX_CHUNK_CHARS
): TextChunk[] {
  const normalized = prepareTextForNaturalSpeech(rawText);
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: TextChunk[] = [];
  const paragraphPauseMs = Math.max(sentencePauseMs + 320, 620);

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx].trim();
    if (!para) continue;

    const sentences = splitParagraphIntoCleanSentences(para);
    let current = '';

    for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
      const sentence = sentences[sIdx].trim();
      if (!sentence) continue;

      if (sentence.length > maxChars) {
        if (current) {
          chunks.push({ text: current, pauseAfterMs: sentencePauseMs, isParagraphEnd: false });
          current = '';
        }
        // Prefer splitting overly long sentences at natural clause boundaries before word boundaries
        const clauses = sentence.match(/[^,;—–،:]+(?:[,;—–،:]+|$)/g) ?? [sentence];
        let clauseBuf = '';
        for (const clause of clauses) {
          const cleanClause = clause.trim();
          if (!cleanClause) continue;
          if (cleanClause.length > maxChars) {
            if (clauseBuf) {
              chunks.push({ text: clauseBuf, pauseAfterMs: 40, isParagraphEnd: false });
              clauseBuf = '';
            }
            const words = cleanClause.split(/\s+/);
            let wordBuf = '';
            for (const w of words) {
              if (wordBuf.length + w.length + 1 > maxChars) {
                if (wordBuf) {
                  chunks.push({ text: wordBuf, pauseAfterMs: 0, isParagraphEnd: false });
                }
                wordBuf = w.length > maxChars ? w.slice(0, maxChars) : w;
              } else {
                wordBuf = wordBuf ? `${wordBuf} ${w}` : w;
              }
            }
            if (wordBuf) clauseBuf = wordBuf;
          } else if (clauseBuf.length + cleanClause.length + 1 > maxChars) {
            if (clauseBuf) {
              chunks.push({ text: clauseBuf, pauseAfterMs: 40, isParagraphEnd: false });
            }
            clauseBuf = cleanClause;
          } else {
            clauseBuf = clauseBuf ? `${clauseBuf} ${cleanClause}` : cleanClause;
          }
        }
        if (clauseBuf) {
          current = clauseBuf;
        }
        continue;
      }

      if (current.length + sentence.length + 1 > maxChars) {
        chunks.push({
          text: current,
          pauseAfterMs: sentencePauseMs,
          isParagraphEnd: false,
        });
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }

    if (current) {
      const isLastParagraph = pIdx === paragraphs.length - 1;
      chunks.push({
        text: current,
        pauseAfterMs: isLastParagraph ? 0 : paragraphPauseMs,
        isParagraphEnd: !isLastParagraph,
      });
    }
  }

  const guarded: TextChunk[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const item = chunks[i];
    if (i > 0) {
      const safeText = guardChunkBoundaryNoOverlap(guarded[guarded.length - 1].text, item.text);
      if (safeText) {
        guarded.push({ ...item, text: safeText });
      }
    } else {
      guarded.push(item);
    }
  }
  return guarded;
}

function sanitizeAndEscapeForSSML(text: string): string {
  // Normalize speech flow & preserve all Unicode (Hindi, Bengali, English) & punctuation,
  // then XML-escape characters so Edge TTS SSML template never breaks on '&', '<', '>'.
  const cleaned = prepareTextForNaturalSpeech(text);
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class EdgeTTSProvider implements TTSProvider {
  public readonly id = 'edge-tts' as const;
  public readonly name = 'Microsoft Edge Neural TTS (Free Fallback)';
  public readonly description = 'Free basic internet-based neural voices via Microsoft Edge Read Aloud service (SSML prosody only, no API key required).';
  public readonly maxChunkChars = MAX_CHUNK_CHARS;

  private cachedVoices: VoiceInfo[] | null = null;
  private cacheTimestamp = 0;

  isConfigured(): boolean {
    return true;
  }

  async listVoices(): Promise<VoiceInfo[]> {
    const now = Date.now();
    if (this.cachedVoices && now - this.cacheTimestamp < VOICE_CACHE_TTL_MS) {
      return this.cachedVoices;
    }

    const client = new MsEdgeTTS({ connectionTimeoutMs: 10000 });
    try {
      const rawVoices = await client.getVoices();
      const normalized = ensurePermanentVoicesIncluded(rawVoices.map(normalizeVoice));

      // Sort priority: Permanent 10 first (by Hindi -> Bengali IN/BD -> Hinglish -> English) -> Rest
      const rankGroup = (g: VoiceInfo['languageGroup']): number => {
        if (g === 'Hindi') return 0;
        if (g === 'Bengali (India)') return 1;
        if (g === 'Bengali (Bangladesh)') return 2;
        if (g === 'Hinglish / Indian English') return 3;
        if (g === 'English') return 4;
        if (g === 'Urdu') return 5;
        if (g === 'Arabic') return 6;
        if (g === 'Spanish' || g === 'French' || g === 'German' || g === 'Portuguese') return 7;
        if (g === 'Japanese' || g === 'Korean' || g === 'Chinese') return 8;
        return 9;
      };

      const permanentIds = new Set(PERMANENT_VOICE_PROFILES.map((v) => v.id));
      normalized.sort((a, b) => {
        const pa = permanentIds.has(a.id) ? 0 : 1;
        const pb = permanentIds.has(b.id) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        const ra = rankGroup(a.languageGroup);
        const rb = rankGroup(b.languageGroup);
        if (ra !== rb) return ra - rb;
        return a.shortName.localeCompare(b.shortName);
      });

      this.cachedVoices = normalized;
      this.cacheTimestamp = now;
      return normalized;
    } catch {
      // Never lose the 10 permanent voices even if Microsoft catalog listing temporarily throttles
      return PERMANENT_VOICE_PROFILES;
    } finally {
      client.close();
    }
  }

  async synthesizeChunk(options: ProviderSynthesisOptions): Promise<ProviderSynthesisResult> {
    const safeXmlText = sanitizeAndEscapeForSSML(options.text);
    if (!safeXmlText) {
      throw new Error('Cannot synthesize empty text chunk.');
    }

    const { rateStr, pitchStr, volumeStr } = computeEffectiveProsody(options.prosody);
    const maxAttempts = 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const tts = new MsEdgeTTS({
        connectionTimeoutMs: 12000,
        synthesisTimeoutMs: 35000,
      });

      try {
        await tts.setMetadata(
          options.voiceId,
          OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3
        );

        const buffer = await new Promise<Buffer>((resolve, reject) => {
          const { audioStream } = tts.toStream(safeXmlText, {
            rate: rateStr,
            pitch: pitchStr,
            volume: volumeStr,
          });

          const chunks: Buffer[] = [];
          audioStream.on('data', (chunk: Buffer) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          });
          audioStream.on('end', () => {
            const combined = Buffer.concat(chunks);
            if (combined.length === 0) {
              reject(new Error(`Edge TTS returned empty audio for voice ${options.voiceId}.`));
              return;
            }
            resolve(combined);
          });
          audioStream.on('error', (streamErr: Error) => {
            reject(streamErr);
          });
        });

        recordLocalProviderUsage('edge-tts', safeXmlText.length);
        return {
          buffer,
          format: 'mp3',
          modelId: 'edge-read-aloud',
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        lastError = new Error(message);
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      } finally {
        tts.close();
      }
    }

    // Automatic fallback if Microsoft Edge upstream rejects bn-BD-NabanitaNeural stream
    if (options.voiceId === 'bn-BD-NabanitaNeural') {
      return this.synthesizeChunk({
        ...options,
        voiceId: 'bn-IN-TanishaaNeural',
      });
    }

    throw new Error(
      `Edge Neural TTS synthesis failed for voice "${options.voiceId}": ${lastError?.message ?? 'Unknown service error'}. ` +
      `Verify your internet connection or use Browser Speech Preview as an offline fallback.`
    );
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    const localUsage = getLocalProviderUsageSnapshot();
    try {
      const voices = await this.listVoices();
      return {
        id: this.id,
        name: this.name,
        shortName: 'Edge (Free Fallback)',
        tier: 'free-fallback',
        priorityRank: 5,
        description: this.description,
        requiresApiKey: false,
        configured: true,
        available: voices.length > 0,
        requiresInternet: true,
        isFree: true,
        supportsStylePrompt: false,
        supportsSpeed: true,
        supportsPitch: true,
        supportsVolume: true,
        models: EDGE_MODELS,
        voiceCount: voices.length,
        distinctNativeVoices: voices.length,
        voiceLimitNote:
          'Always guarantees all 10 Permanent Studio Voices (5 Male, 5 Female) plus full multilingual neural catalog.',
        hardwareRequirementNote:
          'Cloud stream — 0 local GPU/RAM required; works smoothly on Android & Cloud Run.',
        quotaNote:
          'Free internet-based ReadAloud service (no API key or paid billing required).',
        freeQuota: {
          limitLabel: 'Free Cloud Fallback ($0/req)',
          usedThisWindow: localUsage.edgeRequests,
          windowLimit: null,
          remainingEstimate: null,
          unit: 'unlimited',
          exhausted: false,
          resetNote: 'Zero-cost fallback whenever cloud free quotas pause',
          allowPaidOverage: false,
          liveBalanceSource: 'local-ledger',
        },
        usage: {
          requestsCount: localUsage.edgeRequests,
          charactersCount: localUsage.edgeChars,
          tierLabel: 'Free Neural Fallback',
        },
      };
    } catch (err) {
      return {
        id: this.id,
        name: this.name,
        shortName: 'Edge (Free Fallback)',
        tier: 'free-fallback',
        priorityRank: 5,
        description: this.description,
        requiresApiKey: false,
        configured: true,
        available: false,
        requiresInternet: true,
        isFree: true,
        supportsStylePrompt: false,
        supportsSpeed: true,
        supportsPitch: true,
        supportsVolume: true,
        models: EDGE_MODELS,
        voiceCount: 0,
        distinctNativeVoices: 10,
        quotaNote: 'Free internet-based ReadAloud service (no API key required).',
        error: err instanceof Error ? err.message : 'Service unreachable',
      };
    }
  }
}

export const edgeTtsProvider = new EdgeTTSProvider();
