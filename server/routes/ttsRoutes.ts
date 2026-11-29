import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  applyPronunciationDictionary,
  buildUniversalDetectedSegments,
  detectTextLanguage,
  getLanguageDisplayName,
  resolveVoiceForLanguagePreference,
  splitTextIntoSentences,
} from '../../src/shared/language.ts';
import { PERMANENT_VOICE_PROFILES } from '../../src/shared/permanentVoices.ts';
import { prepareTextForNaturalSpeech } from '../../src/shared/speechFlow.ts';
import type {
  AnalyzeStoryRequest,
  AudioExportFormat,
  AudioQualityPreset,
  ConcreteProviderId,
  DetectedPhraseSegment,
  GeneratedAudioResult,
  MultiVoiceGenerateRequest,
  PronunciationRule,
  ProsodySettings,
  ProviderId,
  SegmentTimestamp,
  TTSAnalyzeRequest,
  TTSCompareRequest,
  TTSCompareResultItem,
  TTSGenerateRequest,
  TTSPreviewRequest,
  UsageDashboardResponse,
  VoiceInfo,
} from '../../src/shared/types.ts';
import {
  analyzeAudioWaveform,
  checkFfmpegAvailable,
  cleanupExpiredAudio,
  deleteStoredAudio,
  getActiveAudioCount,
  getOrConvertAudioFile,
  getStoredAudio,
  mergeAudioSegments,
  readSegmentMp3Buffer,
  registerAudioRecord,
  sanitizeDownloadFilename,
} from '../audio/processor.ts';
import type { MergeSegmentInput } from '../audio/processor.ts';
import {
  chunkTextPreservingStructure,
  computeEffectiveProsody,
} from '../providers/edgeTtsProvider.ts';
import {
  getAllProviderCapabilities,
  getProviderById,
  isFemaleVoice,
  isValidConcreteProviderId,
  isValidProviderId,
  mapVoiceIdForEngine,
  resolveProviderWithSmartFallback,
  resolveSmartProvider,
  selectBestVoiceForLocale,
} from '../providers/registry.ts';
import type { SmartResolutionResult } from '../providers/registry.ts';
import type { ProviderSynthesisResult, TTSProvider } from '../providers/types.ts';
import {
  completeTTSJob,
  createTTSJob,
  failTTSJob,
  getTTSJob,
  updateTTSJob,
} from '../services/jobTracker.ts';
import { analyzeStoryWithAI } from '../services/storyAnalyzer.ts';
import {
  SMART_PRIORITY_ORDER,
  getCartesiaUsageSnapshot,
  getGeminiUsageSnapshot,
  getHardwareDiagnostics,
} from '../services/usageManager.ts';

const MAX_SCRIPT_CHARS = 50000;
const MAX_CHARACTERS_PER_STORY = 10;

export const ttsRouter = Router();

type ProgressCallback = (info: {
  completedChunks: number;
  totalChunks: number;
  progressPct: number;
  stageLabel: string;
  status?: 'running' | 'merging';
}) => void;

function isValidProsody(p: Partial<ProsodySettings> | undefined, modelIdOverride?: string): ProsodySettings {
  return {
    rate: typeof p?.rate === 'number' && Number.isFinite(p.rate) ? Math.max(0.5, Math.min(1.8, p.rate)) : 1.0,
    pitchHz: typeof p?.pitchHz === 'number' && Number.isFinite(p.pitchHz) ? Math.max(-30, Math.min(30, p.pitchHz)) : 0,
    volumePct: typeof p?.volumePct === 'number' && Number.isFinite(p.volumePct) ? Math.max(50, Math.min(200, p.volumePct)) : 100,
    pauseMs: typeof p?.pauseMs === 'number' && Number.isFinite(p.pauseMs) ? Math.max(0, Math.min(3000, p.pauseMs)) : 320,
    presetId: typeof p?.presetId === 'string' && p.presetId.trim() ? p.presetId.trim() : 'natural-conversation',
    naturalness: p?.naturalness === 'conversational' || p?.naturalness === 'expressive' ? p.naturalness : 'standard',
    breathingPauses: p?.breathingPauses !== false,
    modelId:
      typeof modelIdOverride === 'string' && modelIdOverride.trim()
        ? modelIdOverride.trim()
        : typeof p?.modelId === 'string' && p.modelId.trim()
        ? p.modelId.trim()
        : undefined,
    stylePrompt:
      typeof p?.stylePrompt === 'string' && p.stylePrompt.trim()
        ? p.stylePrompt.trim().slice(0, 300)
        : undefined,
  };
}

function sanitizeRules(rules: unknown): PronunciationRule[] {
  if (!Array.isArray(rules)) return [];
  return rules
    .filter((r): r is PronunciationRule => Boolean(r && typeof r.term === 'string' && typeof r.spokenAs === 'string'))
    .slice(0, 150);
}

function resolveQuality(raw: unknown): AudioQualityPreset {
  return raw === 'standard' ? 'standard' : 'high';
}

function parseRequestedProviderId(rawProviderId: unknown): ProviderId {
  if (rawProviderId === undefined || rawProviderId === null || rawProviderId === '') {
    return 'smart-auto';
  }
  if (!isValidProviderId(rawProviderId)) {
    throw new Error(`Unknown TTS provider "${String(rawProviderId)}".`);
  }
  return rawProviderId;
}

async function getLiveVoicesSafe(provider: TTSProvider): Promise<VoiceInfo[]> {
  try {
    return await provider.listVoices();
  } catch {
    return provider.id === 'edge-tts' ? PERMANENT_VOICE_PROFILES : [];
  }
}

async function synthesizeChunkWithSafetyFallback(params: {
  resolution: SmartResolutionResult;
  requestedVoiceId: string;
  text: string;
  modelId?: string;
  languageCode?: string;
  prosody: ProsodySettings;
  preferFemale?: boolean;
  getVoicesFor: (prov: TTSProvider) => Promise<VoiceInfo[]>;
}): Promise<{
  synth: ProviderSynthesisResult;
  usedProvider: TTSProvider;
  fallbackUsed: boolean;
  fallbackReason?: string;
  effectiveVoiceId: string;
}> {
  const { resolution, requestedVoiceId, text, modelId, languageCode, prosody, preferFemale, getVoicesFor } = params;
  const primaryProvider = resolution.provider;
  const primaryVoices = await getVoicesFor(primaryProvider);
  const mappedPrimaryVoice = mapVoiceIdForEngine(
    requestedVoiceId,
    primaryProvider.id,
    primaryVoices,
    preferFemale,
    languageCode || 'hi-IN'
  );

  try {
    const synth = await primaryProvider.synthesizeChunk({
      text,
      voiceId: mappedPrimaryVoice,
      modelId: primaryProvider.id === resolution.requestedId || resolution.requestedId === 'smart-auto' ? modelId : undefined,
      languageCode,
      prosody,
    });
    return {
      synth,
      usedProvider: primaryProvider,
      fallbackUsed: resolution.fallbackUsed,
      fallbackReason: resolution.fallbackReason,
      effectiveVoiceId: mappedPrimaryVoice,
    };
  } catch (primaryErr) {
    if (primaryProvider.id === 'edge-tts') {
      throw primaryErr;
    }

    const errMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    const smart = await resolveSmartProvider(text.length);
    const fallbackProvider =
      smart.provider.id === primaryProvider.id ? getProviderById('edge-tts') : smart.provider;
    const fallbackVoices = await getVoicesFor(fallbackProvider);
    const mappedFallbackVoice = mapVoiceIdForEngine(
      requestedVoiceId,
      fallbackProvider.id,
      fallbackVoices,
      preferFemale,
      languageCode || 'hi-IN'
    );

    const synth = await fallbackProvider.synthesizeChunk({
      text,
      voiceId: mappedFallbackVoice,
      languageCode,
      prosody,
    });

    return {
      synth,
      usedProvider: fallbackProvider,
      fallbackUsed: true,
      fallbackReason: `${primaryProvider.name} switched automatically to ${fallbackProvider.name}: ${errMsg}`,
      effectiveVoiceId: mappedFallbackVoice,
    };
  }
}

function resolveHttpErrorStatus(err: unknown): number {
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  if (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota') || msg.includes('rate limit')) {
    return 429;
  }
  if (msg.includes('403') || msg.includes('permission_denied') || msg.includes('invalid')) {
    return 403;
  }
  if (msg.includes('404') || msg.includes('not_found') || msg.includes('currently unavailable')) {
    return 404;
  }
  if (
    msg.includes('missing') ||
    msg.includes('not configured') ||
    msg.includes('not active') ||
    msg.includes('does not support') ||
    msg.includes('empty') ||
    msg.includes('exceeds') ||
    msg.includes('please ')
  ) {
    return 400;
  }
  if (msg.includes('unknown tts provider') || msg.includes('unsupported tts provider')) {
    return 400;
  }
  return 502;
}

ttsRouter.get('/providers', async (_req: Request, res: Response) => {
  try {
    const providers = await getAllProviderCapabilities();
    res.json({ providers });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to query TTS providers.',
    });
  }
});

ttsRouter.get('/health', async (_req: Request, res: Response) => {
  await cleanupExpiredAudio();
  const [ffmpegAvailable, providers, hardware] = await Promise.all([
    checkFfmpegAvailable(),
    getAllProviderCapabilities(),
    getHardwareDiagnostics(),
  ]);

  const anyAvailable = providers.some((p) => p.available && p.id !== 'smart-auto');

  res.json({
    status: ffmpegAvailable && anyAvailable ? 'ok' : 'degraded',
    ffmpegAvailable,
    providers,
    activeCachedAudioCount: getActiveAudioCount(),
    maxScriptChars: MAX_SCRIPT_CHARS,
    maxCharactersPerStory: MAX_CHARACTERS_PER_STORY,
    hardware,
    smartRoutingOrder: SMART_PRIORITY_ORDER,
  });
});

ttsRouter.get('/usage', async (_req: Request, res: Response) => {
  try {
    const [providers, hardware, smartWinner] = await Promise.all([
      getAllProviderCapabilities(),
      getHardwareDiagnostics(),
      resolveSmartProvider(100),
    ]);
    const cartesia = getCartesiaUsageSnapshot();
    const gemini = getGeminiUsageSnapshot();

    const payload: UsageDashboardResponse = {
      smartPriorityOrder: SMART_PRIORITY_ORDER,
      activeSmartEngine: smartWinner.provider.id,
      activeSmartReason: smartWinner.reason,
      providers,
      hardware,
      cartesia: {
        configured: cartesia.configured,
        monthKey: cartesia.monthKey,
        monthlyFreeLimit: cartesia.monthlyFreeLimit,
        creditsUsedThisMonth: cartesia.creditsUsedThisMonth,
        remainingCredits: cartesia.remainingCredits,
        liveBalanceCredits: cartesia.liveBalanceCredits,
        allowPaidOverage: cartesia.allowPaidOverage,
        exhausted: cartesia.exhausted,
        lastError: cartesia.lastError,
      },
      gemini: {
        configured: gemini.configured,
        dayKey: gemini.dayKey,
        dailyFreeRpdLimit: gemini.dailyFreeRpdLimit,
        requestsToday: gemini.requestsToday,
        charactersToday: gemini.charactersToday,
        remainingRequestsEstimate: gemini.remainingRequestsEstimate,
        allowPaidOverage: gemini.allowPaidOverage,
        exhausted: gemini.exhausted,
        lastError: gemini.lastError,
      },
    };
    res.json(payload);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to query provider usage.',
    });
  }
});

ttsRouter.get('/voices/permanent', (_req: Request, res: Response) => {
  res.json({
    count: PERMANENT_VOICE_PROFILES.length,
    maleCount: PERMANENT_VOICE_PROFILES.filter((v) => v.gender === 'Male').length,
    femaleCount: PERMANENT_VOICE_PROFILES.filter((v) => v.gender === 'Female').length,
    voices: PERMANENT_VOICE_PROFILES,
  });
});

ttsRouter.get('/voices', async (req: Request, res: Response) => {
  try {
    const providerParam = typeof req.query.provider === 'string' ? req.query.provider.trim() : '';
    const requestedId = parseRequestedProviderId(providerParam);
    let voices: VoiceInfo[];
    let returnedProviderId: ProviderId = requestedId;

    if (requestedId === 'smart-auto') {
      voices = PERMANENT_VOICE_PROFILES.map((v) => ({ ...v, providerId: 'smart-auto' }));
      returnedProviderId = 'smart-auto';
    } else {
      const provider = getProviderById(requestedId);
      voices = await provider.listVoices();
      returnedProviderId = provider.id;
    }

    const langFilter = typeof req.query.language === 'string' ? req.query.language.toLowerCase() : 'all';
    const genderFilter = typeof req.query.gender === 'string' ? req.query.gender.toLowerCase() : 'all';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const filtered = voices.filter((v) => {
      const loc = v.locale.toLowerCase();
      if (langFilter !== 'all') {
        const supportsIso = (iso: string) =>
          loc.startsWith(`${iso}-`) ||
          loc === iso ||
          loc === 'multilingual' ||
          Boolean(v.supportedLanguages?.includes(iso));

        if (langFilter === 'hindi' && !supportsIso('hi')) return false;
        else if (langFilter === 'bengali' && !supportsIso('bn')) return false;
        else if (langFilter === 'hinglish' && loc !== 'en-in' && !supportsIso('hi')) return false;
        else if (langFilter === 'english' && !supportsIso('en')) return false;
        else if (langFilter === 'urdu' && !supportsIso('ur')) return false;
        else if (langFilter === 'arabic' && !supportsIso('ar')) return false;
        else if (langFilter === 'urdu-arabic' && !supportsIso('ur') && !supportsIso('ar')) return false;
        else if (langFilter === 'spanish' && !supportsIso('es')) return false;
        else if (langFilter === 'french' && !supportsIso('fr')) return false;
        else if (langFilter === 'german' && !supportsIso('de')) return false;
        else if (langFilter === 'portuguese' && !supportsIso('pt')) return false;
        else if (
          langFilter === 'european' &&
          !supportsIso('es') &&
          !supportsIso('fr') &&
          !supportsIso('de') &&
          !supportsIso('pt')
        ) {
          return false;
        } else if (langFilter === 'japanese' && !supportsIso('ja')) return false;
        else if (langFilter === 'korean' && !supportsIso('ko')) return false;
        else if (langFilter === 'chinese' && !supportsIso('zh')) return false;
        else if (
          langFilter === 'east-asian' &&
          !supportsIso('ja') &&
          !supportsIso('ko') &&
          !supportsIso('zh')
        ) {
          return false;
        } else if (langFilter.includes('-') && loc !== langFilter && loc !== 'multilingual') {
          return false;
        }
      }
      if (genderFilter !== 'all' && v.gender.toLowerCase() !== genderFilter) {
        return false;
      }
      if (search) {
        const hay = `${v.shortName} ${v.friendlyName} ${v.locale} ${v.languageGroup} ${v.accentLabel || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({
      providerId: returnedProviderId,
      totalCount: voices.length,
      voices: filtered,
    });
  } catch (err) {
    const status = resolveHttpErrorStatus(err) === 400 ? 400 : 503;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Unable to load voice catalog.',
    });
  }
});

ttsRouter.post('/tts/analyze', async (req: Request, res: Response) => {
  try {
    const body = req.body as TTSAnalyzeRequest;
    const text = typeof body?.text === 'string' ? prepareTextForNaturalSpeech(body.text) : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for language analysis.' });
      return;
    }

    const reqProvId = parseRequestedProviderId(body.providerId);
    const resolution = await resolveProviderWithSmartFallback(reqProvId, text.length);
    const provider = resolution.provider;
    const voices = await getLiveVoicesSafe(provider);
    const preferFemale = body.preferredVoiceId ? isFemaleVoice(body.preferredVoiceId, voices) : false;
    const detected = detectTextLanguage(text);

    const langPref = body.languagePreference ?? 'auto';
    const shouldMultilingualMix =
      langPref === 'multilingual' || (langPref === 'auto' && detected.isMultilingual);

    const segments = buildUniversalDetectedSegments(text, {
      sentencePauseMs: typeof body.sentencePauseMs === 'number' ? body.sentencePauseMs : 300,
      breathingPauses: body.breathingPauses !== false,
      multilingualSplit: shouldMultilingualMix,
      forcedLocale:
        langPref !== 'auto' && langPref !== 'multilingual' ? langPref : undefined,
    });

    const enriched: DetectedPhraseSegment[] = segments.map((seg) => ({
      ...seg,
      overrideVoiceId:
        provider.id === 'edge-tts'
          ? selectBestVoiceForLocale(voices, seg.detectedLocale, preferFemale, undefined, undefined, provider.id)
          : mapVoiceIdForEngine(
              body.preferredVoiceId || 'hi-IN-MadhurNeural',
              provider.id,
              voices,
              preferFemale,
              seg.detectedLocale
            ),
    }));

    res.json({
      detected,
      segments: enriched,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Language analysis failed.',
    });
  }
});

ttsRouter.post('/tts/analyze-story', async (req: Request, res: Response) => {
  try {
    const body = req.body as AnalyzeStoryRequest;
    const story = typeof body?.story === 'string' ? body.story.trim() : '';
    if (!story) {
      res.status(400).json({ error: 'Paste or write a story before analyzing.' });
      return;
    }
    if (story.length > MAX_SCRIPT_CHARS) {
      res.status(400).json({
        error: `Story exceeds the ${MAX_SCRIPT_CHARS.toLocaleString()} character limit.`,
      });
      return;
    }

    const preferredProvider: ProviderId = isValidProviderId(body.preferredProvider)
      ? body.preferredProvider
      : 'smart-auto';

    const result = await analyzeStoryWithAI({
      story,
      instructions: typeof body.instructions === 'string' ? body.instructions : undefined,
      preferredProvider,
      defaultPauseMs: typeof body.defaultPauseMs === 'number' ? body.defaultPauseMs : 420,
    });

    res.json(result);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'AI story analysis failed.',
    });
  }
});

ttsRouter.post('/tts/compare', async (req: Request, res: Response) => {
  try {
    await cleanupExpiredAudio();
    const body = req.body as TTSCompareRequest;
    const rawText = typeof body?.text === 'string' ? prepareTextForNaturalSpeech(body.text) : '';
    const voiceIds = Array.isArray(body?.voiceIds)
      ? body.voiceIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(0, 4)
      : [];

    if (!rawText) {
      res.status(400).json({ error: 'Enter a test sentence before comparing voices.' });
      return;
    }
    if (voiceIds.length === 0) {
      res.status(400).json({ error: 'Select at least one voice to test.' });
      return;
    }

    const reqProvId = parseRequestedProviderId(body.providerId);
    const snippet = rawText.slice(0, 500);
    const resolution = await resolveProviderWithSmartFallback(reqProvId, snippet.length * voiceIds.length);
    const prosody = isValidProsody(body.prosody, body.modelId);
    const rules = sanitizeRules(body.pronunciationRules);
    const detected = detectTextLanguage(snippet);
    const voicesCache = new Map<ConcreteProviderId, VoiceInfo[]>();
    const getVoicesFor = async (prov: TTSProvider) => {
      if (!voicesCache.has(prov.id)) {
        voicesCache.set(prov.id, await getLiveVoicesSafe(prov));
      }
      return voicesCache.get(prov.id)!;
    };

    const comparisons: TTSCompareResultItem[] = [];

    for (const voiceId of voiceIds) {
      const initialVoices = await getVoicesFor(resolution.provider);
      const voiceMeta =
        initialVoices.find((v) => v.id === voiceId) ??
        PERMANENT_VOICE_PROFILES.find((v) => v.id === voiceId);
      const effectiveLocale =
        voiceMeta && voiceMeta.locale !== 'multilingual'
          ? voiceMeta.locale
          : detected.detectedLocale;
      const spokenText = applyPronunciationDictionary(snippet, rules, effectiveLocale);

      const attempt = await synthesizeChunkWithSafetyFallback({
        resolution,
        requestedVoiceId: voiceId,
        text: spokenText,
        modelId: prosody.modelId,
        languageCode: detected.isMultilingual ? undefined : detected.detectedLocale,
        prosody,
        preferFemale: voiceMeta?.gender === 'Female' || isFemaleVoice(voiceId, initialVoices),
        getVoicesFor,
      });

      const merged = await mergeAudioSegments([
        {
          audioBuffer: attempt.synth.buffer,
          ext: attempt.synth.format,
          pauseAfterMs: 0,
          rate:
            attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
              ? prosody.rate
              : undefined,
          volumePct:
            attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
              ? prosody.volumePct
              : undefined,
        },
      ]);
      const metadata: GeneratedAudioResult = {
        id: merged.id,
        title: `Compare · ${voiceMeta?.name ?? voiceId}`,
        mode: 'preview',
        voiceSummary: `${voiceMeta?.name ?? attempt.effectiveVoiceId} (${effectiveLocale})`,
        providerId: attempt.usedProvider.id,
        providerLabel: attempt.usedProvider.name,
        requestedProviderId: reqProvId,
        fallbackUsed: attempt.fallbackUsed,
        fallbackReason: attempt.fallbackReason,
        modelId: attempt.synth.modelId,
        detectedLanguage: getLanguageDisplayName(effectiveLocale),
        durationSec: merged.durationSec,
        sizeBytesMp3: merged.sizeBytesMp3,
        peaks: merged.peaks,
        chunksProcessed: 1,
        audioUrl: `/api/audio/${merged.id}?format=mp3`,
        mp3Url: `/api/audio/${merged.id}?format=mp3&download=1`,
        wavUrl: `/api/audio/${merged.id}?format=wav&download=1`,
        createdAt: new Date().toISOString(),
        warning: attempt.fallbackUsed ? attempt.fallbackReason : undefined,
      };
      registerAudioRecord(merged.id, merged.mp3Path, metadata);

      comparisons.push({
        voiceId,
        voiceName: voiceMeta?.name ?? voiceId,
        locale: effectiveLocale,
        gender: voiceMeta?.gender ?? 'Neutral',
        audio: metadata,
      });
    }

    res.json({ comparisons });
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Voice comparison failed.',
    });
  }
});

ttsRouter.post('/tts/preview', async (req: Request, res: Response) => {
  try {
    const body = req.body as TTSPreviewRequest;
    const text = typeof body?.text === 'string' ? prepareTextForNaturalSpeech(body.text) : '';
    const voiceId = typeof body?.voiceId === 'string' ? body.voiceId.trim() : '';

    if (!text) {
      res.status(400).json({ error: 'Preview text cannot be empty.' });
      return;
    }
    if (!voiceId) {
      res.status(400).json({ error: 'Please select a voice for preview.' });
      return;
    }

    const reqProvId = parseRequestedProviderId(body.providerId);
    const previewSnippet = text.slice(0, 450);
    const resolution = await resolveProviderWithSmartFallback(reqProvId, previewSnippet.length);
    const prosody = isValidProsody(body.prosody, body.modelId);
    const rules = sanitizeRules(body.pronunciationRules);
    const detected = detectTextLanguage(previewSnippet);
    const voicesCache = new Map<ConcreteProviderId, VoiceInfo[]>();
    const getVoicesFor = async (prov: TTSProvider) => {
      if (!voicesCache.has(prov.id)) {
        voicesCache.set(prov.id, await getLiveVoicesSafe(prov));
      }
      return voicesCache.get(prov.id)!;
    };

    const voiceLocale =
      voiceId.includes('-') && !voiceId.startsWith('sonic')
        ? voiceId.split('-').slice(0, 2).join('-') || detected.detectedLocale
        : detected.detectedLocale;
    const spokenText = applyPronunciationDictionary(previewSnippet, rules, voiceLocale);

    const attempt = await synthesizeChunkWithSafetyFallback({
      resolution,
      requestedVoiceId: voiceId,
      text: spokenText,
      modelId: prosody.modelId,
      languageCode: detected.isMultilingual ? undefined : detected.detectedLocale,
      prosody,
      preferFemale: isFemaleVoice(voiceId, PERMANENT_VOICE_PROFILES),
      getVoicesFor,
    });

    const merged = await mergeAudioSegments([
      {
        audioBuffer: attempt.synth.buffer,
        ext: attempt.synth.format,
        pauseAfterMs: 0,
        rate:
          attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
            ? prosody.rate
            : undefined,
        volumePct:
          attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
            ? prosody.volumePct
            : undefined,
      },
    ]);

    const metadata: GeneratedAudioResult = {
      id: merged.id,
      title: `Preview · ${voiceId}`,
      mode: 'preview',
      voiceSummary: `${voiceId} -> ${attempt.effectiveVoiceId}`,
      providerId: attempt.usedProvider.id,
      providerLabel: attempt.usedProvider.name,
      requestedProviderId: reqProvId,
      fallbackUsed: attempt.fallbackUsed,
      fallbackReason: attempt.fallbackReason,
      modelId: attempt.synth.modelId,
      detectedLanguage: detected.label,
      durationSec: merged.durationSec,
      sizeBytesMp3: merged.sizeBytesMp3,
      peaks: merged.peaks,
      chunksProcessed: 1,
      audioUrl: `/api/audio/${merged.id}?format=mp3`,
      mp3Url: `/api/audio/${merged.id}?format=mp3&download=1`,
      wavUrl: `/api/audio/${merged.id}?format=wav&download=1`,
      createdAt: new Date().toISOString(),
      warning: attempt.fallbackUsed ? attempt.fallbackReason : undefined,
    };

    registerAudioRecord(merged.id, merged.mp3Path, metadata);
    res.json(metadata);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Preview synthesis failed.',
    });
  }
});

async function runSingleTTSGeneration(
  body: TTSGenerateRequest,
  onProgress?: ProgressCallback
): Promise<GeneratedAudioResult> {
  await cleanupExpiredAudio();
  const rawText = typeof body?.text === 'string' ? body.text : '';
  const trimmed = prepareTextForNaturalSpeech(rawText);

  if (!trimmed) {
    throw new Error('Script text is empty. Please enter or import text before generating.');
  }
  if (trimmed.length > MAX_SCRIPT_CHARS) {
    throw new Error(
      `Script exceeds the ${MAX_SCRIPT_CHARS.toLocaleString()} character session limit (${trimmed.length.toLocaleString()} characters).`
    );
  }

  const reqProvId = parseRequestedProviderId(body.providerId);
  const requestedVoiceId = typeof body?.voiceId === 'string' ? body.voiceId.trim() : '';
  if (!requestedVoiceId) {
    throw new Error('Please select a neural voice.');
  }

  let resolution = await resolveProviderWithSmartFallback(reqProvId, trimmed.length);
  const provider = resolution.provider;

  const audioQuality = resolveQuality(body.audioQuality);
  const voicesCache = new Map<ConcreteProviderId, VoiceInfo[]>();
  const getVoicesFor = async (prov: TTSProvider) => {
    if (!voicesCache.has(prov.id)) {
      voicesCache.set(prov.id, await getLiveVoicesSafe(prov));
    }
    return voicesCache.get(prov.id)!;
  };

  const voices = await getVoicesFor(provider);
  const rules = sanitizeRules(body.pronunciationRules);
  const baseProsody = isValidProsody(body.prosody, body.modelId);

  const detected = detectTextLanguage(trimmed);
  let voiceId = requestedVoiceId;
  let autoSwitched = false;

  if (provider.id === 'edge-tts') {
    const resolved = resolveVoiceForLanguagePreference(
      mapVoiceIdForEngine(requestedVoiceId, 'edge-tts', voices, undefined, detected.detectedLocale),
      body.languagePreference,
      trimmed,
      body.multilingualVoices
    );
    voiceId = resolved.voiceId;
    autoSwitched = resolved.autoSwitched;
  } else {
    voiceId = mapVoiceIdForEngine(requestedVoiceId, provider.id, voices, undefined, detected.detectedLocale);
  }

  const effective = computeEffectiveProsody(baseProsody);
  const overrides = Array.isArray(body.sentenceOverrides) ? body.sentenceOverrides : [];
  const hasSentenceOverrides = overrides.some(
    (o) =>
      o &&
      (o.rate !== undefined ||
        o.pitchHz !== undefined ||
        o.pauseAfterMs !== undefined ||
        o.presetId !== undefined ||
        o.voiceId !== undefined)
  );

  const manualSegments = Array.isArray(body.manualSegments)
    ? body.manualSegments.filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0)
    : [];

  const preferFemale = isFemaleVoice(requestedVoiceId, [...voices, ...PERMANENT_VOICE_PROFILES]);
  const shouldMultilingualMix =
    body.languagePreference === 'multilingual' ||
    ((!body.languagePreference || body.languagePreference === 'auto') && detected.isMultilingual);

  const forcedLangCode =
    body.languagePreference && body.languagePreference !== 'auto' && body.languagePreference !== 'multilingual'
      ? body.languagePreference
      : undefined;

  interface PlannedChunk {
    text: string;
    voiceId: string;
    locale?: string;
    prosody: ProsodySettings;
    pauseAfterMs: number;
  }

  const plan: PlannedChunk[] = [];

  if (manualSegments.length > 0) {
    for (let i = 0; i < manualSegments.length; i++) {
      const seg = manualSegments[i];
      const targetLocale = seg.overrideLocale || seg.detectedLocale || detected.detectedLocale;
      const chosenVoice =
        seg.overrideVoiceId ||
        (provider.id === 'edge-tts'
          ? selectBestVoiceForLocale(voices, targetLocale, preferFemale, body.multilingualVoices, undefined, provider.id)
          : voiceId);
      const subChunks = chunkTextPreservingStructure(seg.text, seg.pauseAfterMs, provider.maxChunkChars);
      for (let c = 0; c < subChunks.length; c++) {
        const isLast = i === manualSegments.length - 1 && c === subChunks.length - 1;
        plan.push({
          text: applyPronunciationDictionary(subChunks[c].text, rules, targetLocale),
          voiceId: chosenVoice,
          locale: targetLocale,
          prosody: baseProsody,
          pauseAfterMs: isLast ? 0 : c === subChunks.length - 1 ? seg.pauseAfterMs : 90,
        });
      }
    }
  } else if (hasSentenceOverrides) {
    const sentences = splitTextIntoSentences(trimmed);
    for (let i = 0; i < sentences.length; i++) {
      const sText = sentences[i];
      const ov = overrides.find((o) => o.index === i);
      const sentenceProsody: ProsodySettings = {
        ...baseProsody,
        rate: ov?.rate ?? baseProsody.rate,
        pitchHz: ov?.pitchHz ?? baseProsody.pitchHz,
        pauseMs: ov?.pauseAfterMs ?? effective.pauseMs,
        presetId: ov?.presetId ?? baseProsody.presetId,
      };
      const sDet = detectTextLanguage(sText);
      const sentenceVoice =
        ov?.voiceId ||
        (shouldMultilingualMix && provider.id === 'edge-tts'
          ? selectBestVoiceForLocale(voices, sDet.detectedLocale, preferFemale, body.multilingualVoices, undefined, provider.id)
          : voiceId);
      const subChunks = chunkTextPreservingStructure(sText, sentenceProsody.pauseMs, provider.maxChunkChars);
      for (let c = 0; c < subChunks.length; c++) {
        const isLastOverall = i === sentences.length - 1 && c === subChunks.length - 1;
        plan.push({
          text: applyPronunciationDictionary(subChunks[c].text, rules, sDet.detectedLocale),
          voiceId: sentenceVoice,
          locale: sDet.isMultilingual ? undefined : (forcedLangCode ?? sDet.detectedLocale),
          prosody: sentenceProsody,
          pauseAfterMs: isLastOverall ? 0 : c === subChunks.length - 1 ? sentenceProsody.pauseMs : 120,
        });
      }
    }
  } else if (shouldMultilingualMix && provider.id === 'edge-tts') {
    const naturalParts = buildUniversalDetectedSegments(trimmed, {
      sentencePauseMs: effective.pauseMs,
      breathingPauses: Boolean(baseProsody.breathingPauses),
      multilingualSplit: shouldMultilingualMix,
      forcedLocale: forcedLangCode,
    });
    for (let i = 0; i < naturalParts.length; i++) {
      const part = naturalParts[i];
      const partVoice = shouldMultilingualMix
        ? selectBestVoiceForLocale(voices, part.detectedLocale, preferFemale, body.multilingualVoices, undefined, provider.id)
        : voiceId;
      const subChunks = chunkTextPreservingStructure(part.text, part.pauseAfterMs, provider.maxChunkChars);
      for (let c = 0; c < subChunks.length; c++) {
        const isLast = i === naturalParts.length - 1 && c === subChunks.length - 1;
        plan.push({
          text: applyPronunciationDictionary(subChunks[c].text, rules, part.detectedLocale),
          voiceId: partVoice,
          locale: part.detectedLocale,
          prosody: baseProsody,
          pauseAfterMs: isLast ? 0 : c === subChunks.length - 1 ? part.pauseAfterMs : 120,
        });
      }
    }
  } else {
    const chunks = chunkTextPreservingStructure(trimmed, effective.pauseMs, provider.maxChunkChars);
    for (const chunk of chunks) {
      const chunkDet = detectTextLanguage(chunk.text);
      plan.push({
        text: applyPronunciationDictionary(chunk.text, rules, chunkDet.detectedLocale),
        voiceId,
        locale: chunkDet.isMultilingual ? undefined : (forcedLangCode ?? chunkDet.detectedLocale),
        prosody: baseProsody,
        pauseAfterMs: chunk.pauseAfterMs,
      });
    }
  }

  const totalChunks = Math.max(1, plan.length);
  const segmentsToMerge: MergeSegmentInput[] = [];
  const voicesUsed = new Set<string>();
  const providersActuallyUsed = new Set<ConcreteProviderId>();
  const providerLabelsUsed = new Set<string>();
  let anyFallbackUsed = resolution.fallbackUsed;
  let lastFallbackReason = resolution.fallbackReason;
  let modelUsed = baseProsody.modelId;

  for (let i = 0; i < plan.length; i++) {
    const item = plan[i];
    onProgress?.({
      completedChunks: i,
      totalChunks,
      progressPct: Math.max(5, Math.min(84, Math.round((i / totalChunks) * 80) + 5)),
      stageLabel: `Synthesizing chunk ${i + 1} of ${totalChunks} via ${resolution.provider.name}...`,
      status: 'running',
    });

    if (resolution.provider.id === 'gemini-tts' && i > 0) {
      await new Promise((r) => setTimeout(r, 120));
    }

    const attempt = await synthesizeChunkWithSafetyFallback({
      resolution,
      requestedVoiceId: item.voiceId,
      text: item.text,
      modelId: baseProsody.modelId,
      languageCode: item.locale,
      prosody: item.prosody,
      preferFemale,
      getVoicesFor,
    });

    if (attempt.usedProvider.id !== resolution.provider.id) {
      resolution = {
        provider: attempt.usedProvider,
        requestedId: reqProvId,
        fallbackUsed: true,
        fallbackReason: attempt.fallbackReason,
      };
    }

    anyFallbackUsed = anyFallbackUsed || attempt.fallbackUsed;
    if (attempt.fallbackReason) lastFallbackReason = attempt.fallbackReason;
    providersActuallyUsed.add(attempt.usedProvider.id);
    providerLabelsUsed.add(attempt.usedProvider.name);
    modelUsed = attempt.synth.modelId ?? modelUsed;
    voicesUsed.add(attempt.effectiveVoiceId);

    segmentsToMerge.push({
      audioBuffer: attempt.synth.buffer,
      ext: attempt.synth.format,
      pauseAfterMs: item.pauseAfterMs,
      rate:
        attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
          ? item.prosody.rate
          : undefined,
      volumePct:
        attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
          ? item.prosody.volumePct
          : undefined,
    });
  }

  onProgress?.({
    completedChunks: totalChunks,
    totalChunks,
    progressPct: 90,
    stageLabel: `Mastering & merging ${totalChunks} audio segment(s) (${audioQuality === 'high' ? '192kbps' : '128kbps'})...`,
    status: 'merging',
  });

  const merged = await mergeAudioSegments(segmentsToMerge, { audioQuality });
  const allLoadedVoices = Array.from(voicesCache.values()).flat();
  const resolveDisplayVoice = (vId: string) => {
    const found = allLoadedVoices.find((v) => v.id === vId);
    if (found) return found.name;
    return vId.includes('-') ? vId.split('-').slice(2).join('-').replace(/Neural$/, '') : vId;
  };

  const voiceSummary =
    voicesUsed.size > 1
      ? Array.from(voicesUsed).map(resolveDisplayVoice).join(' + ')
      : resolveDisplayVoice(Array.from(voicesUsed)[0] ?? voiceId);

  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim()
      : `${detected.label} Voiceover (${voiceSummary})`;

  const primaryUsedId = Array.from(providersActuallyUsed).join(' + ') || resolution.provider.id;
  const primaryUsedLabel = Array.from(providerLabelsUsed).join(' + ') || resolution.provider.name;

  const warningParts: string[] = [];
  if (anyFallbackUsed && lastFallbackReason) {
    warningParts.push(lastFallbackReason);
  } else if (reqProvId === 'smart-auto' && lastFallbackReason) {
    warningParts.push(lastFallbackReason);
  }
  if (shouldMultilingualMix && voicesUsed.size > 1) {
    warningParts.push(`Native multilingual voice switching active across ${Array.from(voicesUsed).map(resolveDisplayVoice).join(', ')}.`);
  } else if (autoSwitched) {
    warningParts.push(`Auto-language matched ${detected.label} and selected ${voiceId}.`);
  }

  const metadata: GeneratedAudioResult = {
    id: merged.id,
    title,
    mode: 'single',
    voiceSummary,
    providerId: primaryUsedId,
    providerLabel: primaryUsedLabel,
    requestedProviderId: reqProvId,
    fallbackUsed: anyFallbackUsed,
    fallbackReason: lastFallbackReason,
    modelId: modelUsed,
    detectedLanguage: detected.label,
    durationSec: merged.durationSec,
    sizeBytesMp3: merged.sizeBytesMp3,
    peaks: merged.peaks,
    chunksProcessed: segmentsToMerge.length,
    audioUrl: `/api/audio/${merged.id}?format=mp3`,
    mp3Url: `/api/audio/${merged.id}?format=mp3&download=1`,
    wavUrl: `/api/audio/${merged.id}?format=wav&download=1`,
    createdAt: new Date().toISOString(),
    warning: warningParts.length > 0 ? warningParts.join(' · ') : undefined,
  };

  registerAudioRecord(merged.id, merged.mp3Path, metadata);
  return metadata;
}

async function runMultiVoiceGeneration(
  body: MultiVoiceGenerateRequest,
  onProgress?: ProgressCallback
): Promise<GeneratedAudioResult> {
  await cleanupExpiredAudio();

  const characters = Array.isArray(body?.characters) ? body.characters : [];
  const segments = Array.isArray(body?.segments) ? body.segments : [];
  const rules = sanitizeRules(body.pronunciationRules);
  const audioQuality = resolveQuality(body.audioQuality);
  const globalPauseMs =
    typeof body?.globalPauseMs === 'number' && Number.isFinite(body.globalPauseMs)
      ? Math.max(0, Math.min(3000, body.globalPauseMs))
      : 450;

  if (characters.length === 0 || characters.length > MAX_CHARACTERS_PER_STORY) {
    throw new Error(`Provide between 1 and ${MAX_CHARACTERS_PER_STORY} characters for a multi-voice story.`);
  }

  const nonEmptySegments = segments.filter((s) => typeof s?.text === 'string' && s.text.trim().length > 0);
  if (nonEmptySegments.length === 0) {
    throw new Error('Add at least one non-empty dialogue line before generating.');
  }

  const totalChars = nonEmptySegments.reduce((acc, s) => acc + s.text.length, 0);
  if (totalChars > MAX_SCRIPT_CHARS) {
    throw new Error(`Combined dialogue script exceeds ${MAX_SCRIPT_CHARS.toLocaleString()} characters.`);
  }

  const voicesCacheByProvider = new Map<ConcreteProviderId, VoiceInfo[]>();
  const getVoicesFor = async (prov: TTSProvider): Promise<VoiceInfo[]> => {
    if (!voicesCacheByProvider.has(prov.id)) {
      voicesCacheByProvider.set(prov.id, await getLiveVoicesSafe(prov));
    }
    return voicesCacheByProvider.get(prov.id)!;
  };

  const charMap = new Map(characters.map((c) => [c.id, c]));
  const mergeInputs: MergeSegmentInput[] = [];
  const segmentTimestamps: SegmentTimestamp[] = [];
  const segmentAudioIds: string[] = [];
  const providersUsed = new Set<ConcreteProviderId>();
  const providerLabelsUsed = new Set<string>();
  const requestedProvidersSeen = new Set<ProviderId>();
  let anyFallbackUsed = false;
  let lastFallbackReason: string | undefined;
  let runningSec = 0;

  const totalLines = nonEmptySegments.length;

  for (let i = 0; i < totalLines; i++) {
    const seg = nonEmptySegments[i];
    const character = charMap.get(seg.characterId) ?? characters[0];
    const reqCharProvider = parseRequestedProviderId(character.providerId);
    requestedProvidersSeen.add(reqCharProvider);
    const resolution = await resolveProviderWithSmartFallback(reqCharProvider, seg.text.length);
    const provider = resolution.provider;
    if (resolution.fallbackUsed) anyFallbackUsed = true;
    if (resolution.fallbackReason) lastFallbackReason = resolution.fallbackReason;

    onProgress?.({
      completedChunks: i,
      totalChunks: totalLines,
      progressPct: Math.max(5, Math.min(84, Math.round((i / totalLines) * 80) + 5)),
      stageLabel: `Synthesizing line ${i + 1} of ${totalLines} (${character.name} via ${provider.name})...`,
      status: 'running',
    });

    const voices = await getVoicesFor(provider);

    const segPause =
      typeof seg.pauseAfterMs === 'number' && Number.isFinite(seg.pauseAfterMs)
        ? Math.max(0, Math.min(3000, seg.pauseAfterMs))
        : globalPauseMs;

    const segSpeed = seg.speedOverride ?? character.speed ?? 1.0;
    const prosody: ProsodySettings = {
      rate: segSpeed,
      pitchHz: seg.pitchOverrideHz ?? character.pitchHz ?? 0,
      volumePct: character.volumePct ?? 100,
      pauseMs: 220,
      presetId: seg.styleOverrideId ?? character.styleId ?? 'natural-conversation',
      naturalness: 'conversational',
      breathingPauses: true,
      modelId: character.modelId,
      stylePrompt: character.stylePrompt,
    };

    const baseVoiceId = seg.voiceOverrideId || character.voiceId;
    const preferFemale = character.gender === 'Female' || isFemaleVoice(baseVoiceId, [...voices, ...PERMANENT_VOICE_PROFILES]);
    const lineDetected = detectTextLanguage(seg.text);
    const applyDict = character.usePronunciationDict !== false;

    const shouldSplitLineByScript =
      provider.id === 'edge-tts' &&
      ((!seg.voiceOverrideId && !seg.languageOverride && lineDetected.isMultilingual) ||
        seg.languageOverride === 'auto');

    const subBuffers: MergeSegmentInput[] = [];
    let lineUsedProvider: TTSProvider = provider;

    if (shouldSplitLineByScript) {
      const scriptParts = buildUniversalDetectedSegments(seg.text.trim(), {
        sentencePauseMs: 180,
        breathingPauses: true,
        multilingualSplit: true,
      });
      for (let p = 0; p < scriptParts.length; p++) {
        const part = scriptParts[p];
        const partVoice =
          part.detectedLocale.split('-')[0] === character.language.split('-')[0]
            ? mapVoiceIdForEngine(baseVoiceId, provider.id, voices, preferFemale, part.detectedLocale)
            : selectBestVoiceForLocale(voices, part.detectedLocale, preferFemale, undefined, undefined, provider.id);
        const spokenText = applyDict
          ? applyPronunciationDictionary(part.text, rules, part.detectedLocale)
          : part.text;
        const attempt = await synthesizeChunkWithSafetyFallback({
          resolution,
          requestedVoiceId: partVoice,
          text: spokenText,
          modelId: character.modelId,
          languageCode: part.detectedLocale,
          prosody,
          preferFemale,
          getVoicesFor,
        });
        lineUsedProvider = attempt.usedProvider;
        providersUsed.add(attempt.usedProvider.id);
        providerLabelsUsed.add(attempt.usedProvider.name);
        if (attempt.fallbackUsed) anyFallbackUsed = true;
        if (attempt.fallbackReason) lastFallbackReason = attempt.fallbackReason;

        subBuffers.push({
          audioBuffer: attempt.synth.buffer,
          ext: attempt.synth.format,
          pauseAfterMs: p < scriptParts.length - 1 ? 70 : 0,
        });
      }
    } else {
      let effectiveVoiceId = mapVoiceIdForEngine(
        baseVoiceId,
        provider.id,
        voices,
        preferFemale,
        character.language
      );
      let effectiveLocale = character.language;

      if (!seg.voiceOverrideId && provider.id === 'edge-tts') {
        if (seg.languageOverride && seg.languageOverride !== 'auto' && seg.languageOverride !== character.language) {
          effectiveLocale = seg.languageOverride;
          effectiveVoiceId = selectBestVoiceForLocale(voices, seg.languageOverride, preferFemale, undefined, undefined, provider.id);
        } else {
          const voiceLangPrefix = effectiveVoiceId.split('-')[0];
          const detLangPrefix = lineDetected.detectedLocale.split('-')[0];
          if (
            !lineDetected.isMultilingual &&
            ['hi', 'bn', 'ur', 'ar', 'ja', 'ko', 'zh'].includes(detLangPrefix) &&
            voiceLangPrefix !== detLangPrefix
          ) {
            effectiveLocale = lineDetected.detectedLocale;
            effectiveVoiceId = selectBestVoiceForLocale(voices, lineDetected.detectedLocale, preferFemale, undefined, undefined, provider.id);
          }
        }
      } else if (seg.languageOverride && seg.languageOverride !== 'auto') {
        effectiveLocale = seg.languageOverride;
      } else if (!lineDetected.isMultilingual) {
        effectiveLocale = lineDetected.detectedLocale;
      }

      const cleanSegText = prepareTextForNaturalSpeech(seg.text);
      const subChunks = chunkTextPreservingStructure(cleanSegText, 200, provider.maxChunkChars);
      for (let c = 0; c < subChunks.length; c++) {
        if (provider.id === 'gemini-tts' && (i > 0 || c > 0)) {
          await new Promise((r) => setTimeout(r, 150));
        }
        const spokenText = applyDict
          ? applyPronunciationDictionary(subChunks[c].text, rules, effectiveLocale)
          : subChunks[c].text;
        const attempt = await synthesizeChunkWithSafetyFallback({
          resolution,
          requestedVoiceId: effectiveVoiceId,
          text: spokenText,
          modelId: character.modelId,
          languageCode: lineDetected.isMultilingual ? 'multilingual' : effectiveLocale,
          prosody,
          preferFemale,
          getVoicesFor,
        });
        lineUsedProvider = attempt.usedProvider;
        providersUsed.add(attempt.usedProvider.id);
        providerLabelsUsed.add(attempt.usedProvider.name);
        if (attempt.fallbackUsed) anyFallbackUsed = true;
        if (attempt.fallbackReason) lastFallbackReason = attempt.fallbackReason;

        subBuffers.push({
          audioBuffer: attempt.synth.buffer,
          ext: attempt.synth.format,
          pauseAfterMs: c < subChunks.length - 1 ? 180 : 0,
          rate:
            attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
              ? segSpeed
              : undefined,
          volumePct:
            attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
              ? (character.volumePct ?? 100)
              : undefined,
        });
      }
    }

    const lineAudio = await mergeAudioSegments(subBuffers, { audioQuality });
    const lineMeta: GeneratedAudioResult = {
      id: lineAudio.id,
      title: `${character.name}: ${seg.text.trim().slice(0, 40)}`,
      mode: 'preview',
      voiceSummary: `${character.name} (${baseVoiceId})`,
      providerId: lineUsedProvider.id,
      providerLabel: lineUsedProvider.name,
      requestedProviderId: reqCharProvider,
      modelId: character.modelId,
      detectedLanguage: lineDetected.label,
      durationSec: lineAudio.durationSec,
      sizeBytesMp3: lineAudio.sizeBytesMp3,
      peaks: lineAudio.peaks,
      chunksProcessed: subBuffers.length,
      audioUrl: `/api/audio/${lineAudio.id}?format=mp3`,
      mp3Url: `/api/audio/${lineAudio.id}?format=mp3&download=1`,
      wavUrl: `/api/audio/${lineAudio.id}?format=wav&download=1`,
      createdAt: new Date().toISOString(),
    };
    registerAudioRecord(lineAudio.id, lineAudio.mp3Path, lineMeta);
    segmentAudioIds.push(lineAudio.id);

    const lineBuffer = await fsp.readFile(lineAudio.mp3Path);
    const isLastSegment = i === totalLines - 1;
    const actualPauseMs = isLastSegment ? 0 : segPause;

    mergeInputs.push({
      audioBuffer: lineBuffer,
      ext: 'mp3',
      pauseAfterMs: actualPauseMs,
    });

    const startSec = Number(runningSec.toFixed(2));
    const endSec = Number((runningSec + lineAudio.durationSec).toFixed(2));
    segmentTimestamps.push({
      segmentId: seg.id,
      speakerLabel: character.name,
      characterId: character.id,
      startSec,
      endSec,
      durationSec: lineAudio.durationSec,
      audioId: lineAudio.id,
    });

    runningSec = endSec + actualPauseMs / 1000;
  }

  onProgress?.({
    completedChunks: totalLines,
    totalChunks: totalLines,
    progressPct: 90,
    stageLabel: `Merging ${totalLines} dialogue tracks & leveling master story audio...`,
    status: 'merging',
  });

  const master = await mergeAudioSegments(mergeInputs, { audioQuality });
  const uniqueVoices = new Set(nonEmptySegments.map((s) => (charMap.get(s.characterId) ?? characters[0]).name));
  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim()
      : `Multi-Voice Story (${uniqueVoices.size} Voices)`;

  const providerSummary = Array.from(providersUsed).join(' + ');
  const providerLabelSummary = Array.from(providerLabelsUsed).join(' + ');

  const masterResult: GeneratedAudioResult = {
    id: master.id,
    title,
    mode: 'multi',
    voiceSummary: `${uniqueVoices.size} Characters · ${nonEmptySegments.length} Lines`,
    providerId: providerSummary,
    providerLabel: providerLabelSummary,
    requestedProviderId: Array.from(requestedProvidersSeen).join(' + '),
    fallbackUsed: anyFallbackUsed,
    fallbackReason: lastFallbackReason,
    detectedLanguage: 'Multilingual',
    durationSec: master.durationSec,
    sizeBytesMp3: master.sizeBytesMp3,
    peaks: master.peaks,
    chunksProcessed: nonEmptySegments.length,
    audioUrl: `/api/audio/${master.id}?format=mp3`,
    mp3Url: `/api/audio/${master.id}?format=mp3&download=1`,
    wavUrl: `/api/audio/${master.id}?format=wav&download=1`,
    createdAt: new Date().toISOString(),
    segmentTimestamps,
    warning: anyFallbackUsed ? lastFallbackReason : undefined,
  };

  registerAudioRecord(master.id, master.mp3Path, masterResult, segmentAudioIds);
  return masterResult;
}

ttsRouter.post('/tts/generate', async (req: Request, res: Response) => {
  try {
    const metadata = await runSingleTTSGeneration(req.body as TTSGenerateRequest);
    res.json(metadata);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Voice generation failed.',
    });
  }
});

ttsRouter.post('/tts/generate-job', (req: Request, res: Response) => {
  const body = req.body as TTSGenerateRequest;
  const trimmed = typeof body?.text === 'string' ? prepareTextForNaturalSpeech(body.text) : '';
  if (!trimmed) {
    res.status(400).json({ error: 'Script text is empty. Please enter or import text before generating.' });
    return;
  }
  if (trimmed.length > MAX_SCRIPT_CHARS) {
    res.status(400).json({
      error: `Script exceeds the ${MAX_SCRIPT_CHARS.toLocaleString()} character session limit.`,
    });
    return;
  }

  const job = createTTSJob('single', 'Initializing neural speech chunks...');
  res.status(202).json({ jobId: job.id, job });

  void (async () => {
    try {
      const result = await runSingleTTSGeneration(body, (p) => {
        updateTTSJob(job.id, {
          status: p.status ?? 'running',
          progressPct: p.progressPct,
          completedChunks: p.completedChunks,
          totalChunks: p.totalChunks,
          stageLabel: p.stageLabel,
        });
      });
      completeTTSJob(job.id, result);
    } catch (err) {
      failTTSJob(job.id, err instanceof Error ? err.message : 'Voice generation failed.');
    }
  })();
});

ttsRouter.post('/tts/multi', async (req: Request, res: Response) => {
  try {
    const masterResult = await runMultiVoiceGeneration(req.body as MultiVoiceGenerateRequest);
    res.json(masterResult);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Multi-character story generation failed.',
    });
  }
});

ttsRouter.post('/tts/multi-job', (req: Request, res: Response) => {
  const body = req.body as MultiVoiceGenerateRequest;
  const characters = Array.isArray(body?.characters) ? body.characters : [];
  const nonEmptySegments = Array.isArray(body?.segments)
    ? body.segments.filter((s) => typeof s?.text === 'string' && s.text.trim().length > 0)
    : [];

  if (characters.length === 0 || characters.length > MAX_CHARACTERS_PER_STORY) {
    res.status(400).json({
      error: `Provide between 1 and ${MAX_CHARACTERS_PER_STORY} characters for a multi-voice story.`,
    });
    return;
  }
  if (nonEmptySegments.length === 0) {
    res.status(400).json({ error: 'Add at least one non-empty dialogue line before generating.' });
    return;
  }

  const job = createTTSJob('multi', `Preparing ${nonEmptySegments.length} dialogue lines...`);
  res.status(202).json({ jobId: job.id, job });

  void (async () => {
    try {
      const result = await runMultiVoiceGeneration(body, (p) => {
        updateTTSJob(job.id, {
          status: p.status ?? 'running',
          progressPct: p.progressPct,
          completedChunks: p.completedChunks,
          totalChunks: p.totalChunks,
          stageLabel: p.stageLabel,
        });
      });
      completeTTSJob(job.id, result);
    } catch (err) {
      failTTSJob(job.id, err instanceof Error ? err.message : 'Multi-character story generation failed.');
    }
  })();
});

ttsRouter.get('/tts/jobs/:jobId', (req: Request, res: Response) => {
  const job = getTTSJob(String(req.params.jobId));
  if (!job) {
    res.status(404).json({ error: 'Generation job not found or expired.' });
    return;
  }
  res.json(job);
});

ttsRouter.post('/tts/render-project', async (req: Request, res: Response) => {
  try {
    const body = req.body as MultiVoiceGenerateRequest;
    const characters = Array.isArray(body?.characters) ? body.characters : [];
    const segments = Array.isArray(body?.segments) ? body.segments : [];
    const rules = sanitizeRules(body.pronunciationRules);
    const audioQuality = resolveQuality(body.audioQuality);
    const globalPauseMs =
      typeof body?.globalPauseMs === 'number' && Number.isFinite(body.globalPauseMs)
        ? Math.max(0, Math.min(3000, body.globalPauseMs))
        : 450;

    const nonEmptySegments = segments.filter((s) => typeof s?.text === 'string' && s.text.trim().length > 0);
    if (nonEmptySegments.length === 0) {
      res.status(400).json({ error: 'No dialogue segments to render.' });
      return;
    }

    const charMap = new Map(characters.map((c) => [c.id, c]));
    const mergeInputs: MergeSegmentInput[] = [];
    const segmentTimestamps: SegmentTimestamp[] = [];
    const providersUsed = new Set<ConcreteProviderId>();
    const providerLabelsUsed = new Set<string>();
    const voicesCache = new Map<ConcreteProviderId, VoiceInfo[]>();
    const getVoicesFor = async (prov: TTSProvider) => {
      if (!voicesCache.has(prov.id)) {
        voicesCache.set(prov.id, await getLiveVoicesSafe(prov));
      }
      return voicesCache.get(prov.id)!;
    };
    let anyFallbackUsed = false;
    let lastFallbackReason: string | undefined;
    let runningSec = 0;

    for (let i = 0; i < nonEmptySegments.length; i++) {
      const seg = nonEmptySegments[i];
      const character = charMap.get(seg.characterId) ?? characters[0];
      const reqCharProvider = parseRequestedProviderId(character.providerId);
      const resolution = await resolveProviderWithSmartFallback(reqCharProvider, seg.text.length);
      if (resolution.fallbackUsed) anyFallbackUsed = true;
      if (resolution.fallbackReason) lastFallbackReason = resolution.fallbackReason;

      const segPause =
        typeof seg.pauseAfterMs === 'number' && Number.isFinite(seg.pauseAfterMs)
          ? Math.max(0, Math.min(3000, seg.pauseAfterMs))
          : globalPauseMs;

      let lineBuffer: Buffer | null = null;
      let lineAudioId = seg.cachedAudioId;
      let lineDurationSec = seg.durationSec ?? 0;

      if (lineAudioId) {
        lineBuffer = await readSegmentMp3Buffer(lineAudioId);
        const rec = getStoredAudio(lineAudioId);
        if (rec) {
          lineDurationSec = rec.metadata.durationSec;
          if (isValidConcreteProviderId(rec.metadata.providerId)) {
            providersUsed.add(rec.metadata.providerId);
          }
          if (rec.metadata.providerLabel) {
            providerLabelsUsed.add(rec.metadata.providerLabel);
          }
        }
      }

      if (!lineBuffer) {
        const segSpeed = seg.speedOverride ?? character.speed ?? 1.0;
        const prosody: ProsodySettings = {
          rate: segSpeed,
          pitchHz: seg.pitchOverrideHz ?? character.pitchHz ?? 0,
          volumePct: character.volumePct ?? 100,
          pauseMs: 200,
          presetId: seg.styleOverrideId ?? character.styleId ?? 'natural-conversation',
          naturalness: 'conversational',
          breathingPauses: true,
          modelId: character.modelId,
          stylePrompt: character.stylePrompt,
        };
        const chosenVoice = seg.voiceOverrideId || character.voiceId;
        const applyDict = character.usePronunciationDict !== false;
        const lineDetected = detectTextLanguage(seg.text);
        const targetLocale =
          seg.languageOverride && seg.languageOverride !== 'auto'
            ? seg.languageOverride
            : !lineDetected.isMultilingual
            ? lineDetected.detectedLocale
            : character.language;
        const cleanSegText = prepareTextForNaturalSpeech(seg.text);
        const spokenText = applyDict
          ? applyPronunciationDictionary(cleanSegText, rules, targetLocale)
          : cleanSegText;
        const attempt = await synthesizeChunkWithSafetyFallback({
          resolution,
          requestedVoiceId: chosenVoice,
          text: spokenText,
          modelId: character.modelId,
          languageCode: lineDetected.isMultilingual ? 'multilingual' : targetLocale,
          prosody,
          preferFemale: character.gender === 'Female',
          getVoicesFor,
        });
        providersUsed.add(attempt.usedProvider.id);
        providerLabelsUsed.add(attempt.usedProvider.name);
        if (attempt.fallbackUsed) anyFallbackUsed = true;
        if (attempt.fallbackReason) lastFallbackReason = attempt.fallbackReason;

        const lineAudio = await mergeAudioSegments(
          [
            {
              audioBuffer: attempt.synth.buffer,
              ext: attempt.synth.format,
              pauseAfterMs: 0,
              rate:
                attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
                  ? segSpeed
                  : undefined,
              volumePct:
                attempt.usedProvider.id === 'gemini-tts' || attempt.usedProvider.id === 'maya2-native' || attempt.usedProvider.id === 'mithi-flash'
                  ? (character.volumePct ?? 100)
                  : undefined,
            },
          ],
          { audioQuality }
        );
        const lineMeta: GeneratedAudioResult = {
          id: lineAudio.id,
          title: `${character.name}: ${seg.text.trim().slice(0, 40)}`,
          mode: 'preview',
          voiceSummary: `${character.name} (${attempt.effectiveVoiceId})`,
          providerId: attempt.usedProvider.id,
          providerLabel: attempt.usedProvider.name,
          requestedProviderId: reqCharProvider,
          modelId: attempt.synth.modelId,
          detectedLanguage: lineDetected.label,
          durationSec: lineAudio.durationSec,
          sizeBytesMp3: lineAudio.sizeBytesMp3,
          peaks: lineAudio.peaks,
          chunksProcessed: 1,
          audioUrl: `/api/audio/${lineAudio.id}?format=mp3`,
          mp3Url: `/api/audio/${lineAudio.id}?format=mp3&download=1`,
          wavUrl: `/api/audio/${lineAudio.id}?format=wav&download=1`,
          createdAt: new Date().toISOString(),
        };
        registerAudioRecord(lineAudio.id, lineAudio.mp3Path, lineMeta);
        lineAudioId = lineAudio.id;
        lineDurationSec = lineAudio.durationSec;
        lineBuffer = await fsp.readFile(lineAudio.mp3Path);
      } else if (lineDurationSec <= 0 && lineAudioId) {
        const rec = getStoredAudio(lineAudioId);
        if (rec) {
          const analysis = await analyzeAudioWaveform(rec.mp3Path, 20);
          lineDurationSec = analysis.durationSec;
        }
      }

      const isLast = i === nonEmptySegments.length - 1;
      const actualPause = isLast ? 0 : segPause;
      mergeInputs.push({ audioBuffer: lineBuffer, ext: 'mp3', pauseAfterMs: actualPause });

      const startSec = Number(runningSec.toFixed(2));
      const endSec = Number((runningSec + lineDurationSec).toFixed(2));
      segmentTimestamps.push({
        segmentId: seg.id,
        speakerLabel: character.name,
        characterId: character.id,
        startSec,
        endSec,
        durationSec: lineDurationSec,
        audioId: lineAudioId,
      });
      runningSec = endSec + actualPause / 1000;
    }

    const master = await mergeAudioSegments(mergeInputs, { audioQuality });
    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim()
        : 'Re-rendered Story Project';

    const masterResult: GeneratedAudioResult = {
      id: master.id,
      title,
      mode: 'multi',
      voiceSummary: `${characters.length} Characters · ${nonEmptySegments.length} Lines`,
      providerId: Array.from(providersUsed).join(' + ') || 'edge-tts',
      providerLabel: Array.from(providerLabelsUsed).join(' + ') || undefined,
      fallbackUsed: anyFallbackUsed,
      fallbackReason: lastFallbackReason,
      detectedLanguage: 'Multilingual',
      durationSec: master.durationSec,
      sizeBytesMp3: master.sizeBytesMp3,
      peaks: master.peaks,
      chunksProcessed: nonEmptySegments.length,
      audioUrl: `/api/audio/${master.id}?format=mp3`,
      mp3Url: `/api/audio/${master.id}?format=mp3&download=1`,
      wavUrl: `/api/audio/${master.id}?format=wav&download=1`,
      createdAt: new Date().toISOString(),
      segmentTimestamps,
      warning: anyFallbackUsed ? lastFallbackReason : undefined,
    };

    registerAudioRecord(master.id, master.mp3Path, masterResult);
    res.json(masterResult);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Project re-render failed.',
    });
  }
});

ttsRouter.get('/audio/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const formatParam = req.query.format === 'wav' ? 'wav' : 'mp3';
    const format: AudioExportFormat = formatParam;
    const isDownload = req.query.download === '1';
    const requestedName = typeof req.query.filename === 'string' ? req.query.filename : undefined;

    const { filePath, mimeType, extension } = await getOrConvertAudioFile(id, format);
    const stat = await fsp.stat(filePath);
    const fileSize = stat.size;
    const downloadName = sanitizeDownloadFilename(requestedName, extension);

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    if (isDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    } else {
      res.setHeader('Content-Disposition', `inline; filename="${downloadName}"`);
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader && !isDownload) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
        if (start <= end && start < fileSize) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
          res.setHeader('Content-Length', String(end - start + 1));
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }
      }
    }

    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Audio file unavailable.';
    const status = message.includes('expired') ? 404 : 500;
    res.status(status).json({ error: message });
  }
});

ttsRouter.delete('/audio/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const deleted = await deleteStoredAudio(id);
  res.json({ deleted, id });
});
