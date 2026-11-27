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
import type {
  AudioExportFormat,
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
  isValidProviderId,
  selectBestVoiceForLocale,
} from '../providers/registry.ts';
import type { TTSProvider } from '../providers/types.ts';

const MAX_SCRIPT_CHARS = 15000;
const MAX_CHARACTERS_PER_STORY = 10;

export const ttsRouter = Router();

function isValidProsody(p: Partial<ProsodySettings> | undefined, modelIdOverride?: string): ProsodySettings {
  return {
    rate: typeof p?.rate === 'number' && Number.isFinite(p.rate) ? Math.max(0.5, Math.min(1.8, p.rate)) : 1.0,
    pitchHz: typeof p?.pitchHz === 'number' && Number.isFinite(p.pitchHz) ? Math.max(-30, Math.min(30, p.pitchHz)) : 0,
    volumePct: typeof p?.volumePct === 'number' && Number.isFinite(p.volumePct) ? Math.max(50, Math.min(200, p.volumePct)) : 100,
    pauseMs: typeof p?.pauseMs === 'number' && Number.isFinite(p.pauseMs) ? Math.max(0, Math.min(3000, p.pauseMs)) : 320,
    presetId: typeof p?.presetId === 'string' && p.presetId.trim() ? p.presetId.trim() : 'natural-conversation',
    naturalness: p?.naturalness === 'conversational' || p?.naturalness === 'expressive' ? p.naturalness : 'standard',
    breathingPauses: p?.breathingPauses !== false,
    modelId: typeof modelIdOverride === 'string' && modelIdOverride.trim()
      ? modelIdOverride.trim()
      : typeof p?.modelId === 'string' && p.modelId.trim()
      ? p.modelId.trim()
      : undefined,
    stylePrompt: typeof p?.stylePrompt === 'string' && p.stylePrompt.trim() ? p.stylePrompt.trim().slice(0, 300) : undefined,
  };
}

function sanitizeRules(rules: unknown): PronunciationRule[] {
  if (!Array.isArray(rules)) return [];
  return rules
    .filter((r): r is PronunciationRule => Boolean(r && typeof r.term === 'string' && typeof r.spokenAs === 'string'))
    .slice(0, 150);
}

function resolveRequestedProvider(rawProviderId: unknown): TTSProvider {
  if (rawProviderId === undefined || rawProviderId === null || rawProviderId === '') {
    return getProviderById(undefined);
  }
  if (!isValidProviderId(rawProviderId)) {
    throw new Error(`Unknown TTS provider "${String(rawProviderId)}".`);
  }
  return getProviderById(rawProviderId);
}

function getProviderCredentialLabel(id: ProviderId): string {
  if (id === 'gemini-tts') return 'Google AI Studio Gemini credentials';
  return 'internet voice service';
}

async function getLiveVoicesSafe(provider: TTSProvider): Promise<VoiceInfo[]> {
  try {
    if (!provider.isConfigured()) return [];
    return await provider.listVoices();
  } catch {
    return [];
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
  if (msg.includes('missing') || msg.includes('not configured') || msg.includes('not active') || msg.includes('does not support')) {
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
  const [ffmpegAvailable, providers] = await Promise.all([
    checkFfmpegAvailable(),
    getAllProviderCapabilities(),
  ]);

  const anyAvailable = providers.some((p) => p.available);

  res.json({
    status: ffmpegAvailable && anyAvailable ? 'ok' : 'degraded',
    ffmpegAvailable,
    providers,
    activeCachedAudioCount: getActiveAudioCount(),
    maxScriptChars: MAX_SCRIPT_CHARS,
    maxCharactersPerStory: MAX_CHARACTERS_PER_STORY,
  });
});

ttsRouter.get('/voices', async (req: Request, res: Response) => {
  try {
    const providerParam = typeof req.query.provider === 'string' ? req.query.provider : '';
    const provider = resolveRequestedProvider(providerParam);
    const voices = await provider.listVoices();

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
      providerId: provider.id,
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
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for language analysis.' });
      return;
    }

    const provider = resolveRequestedProvider(body.providerId);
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
          : body.preferredVoiceId || selectBestVoiceForLocale(voices, seg.detectedLocale, preferFemale, undefined, undefined, provider.id),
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

ttsRouter.post('/tts/compare', async (req: Request, res: Response) => {
  try {
    await cleanupExpiredAudio();
    const body = req.body as TTSCompareRequest;
    const rawText = typeof body?.text === 'string' ? body.text.trim() : '';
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

    const provider = resolveRequestedProvider(body.providerId);
    const snippet = rawText.slice(0, 500);
    const prosody = isValidProsody(body.prosody, body.modelId);
    const rules = sanitizeRules(body.pronunciationRules);
    const voices = await getLiveVoicesSafe(provider);
    const detected = detectTextLanguage(snippet);

    const comparisons: TTSCompareResultItem[] = [];

    for (const voiceId of voiceIds) {
      const voiceMeta = voices.find((v) => v.id === voiceId);
      const effectiveLocale =
        voiceMeta && voiceMeta.locale !== 'multilingual'
          ? voiceMeta.locale
          : detected.detectedLocale;
      const spokenText = applyPronunciationDictionary(snippet, rules, effectiveLocale);

      const synth = await provider.synthesizeChunk({
        text: spokenText,
        voiceId,
        modelId: prosody.modelId,
        languageCode: detected.isMultilingual ? undefined : detected.detectedLocale,
        prosody,
      });

      const merged = await mergeAudioSegments([
        {
          audioBuffer: synth.buffer,
          ext: synth.format,
          pauseAfterMs: 0,
          rate: provider.id === 'gemini-tts' ? prosody.rate : undefined,
          volumePct: provider.id === 'gemini-tts' ? prosody.volumePct : undefined,
        },
      ]);
      const metadata: GeneratedAudioResult = {
        id: merged.id,
        title: `Compare · ${voiceMeta?.name ?? voiceId}`,
        mode: 'preview',
        voiceSummary: `${voiceMeta?.name ?? voiceId} (${effectiveLocale})`,
        providerId: provider.id,
        modelId: synth.modelId,
        detectedLanguage: getLanguageDisplayName(effectiveLocale),
        durationSec: merged.durationSec,
        sizeBytesMp3: merged.sizeBytesMp3,
        peaks: merged.peaks,
        chunksProcessed: 1,
        audioUrl: `/api/audio/${merged.id}?format=mp3`,
        mp3Url: `/api/audio/${merged.id}?format=mp3&download=1`,
        wavUrl: `/api/audio/${merged.id}?format=wav&download=1`,
        createdAt: new Date().toISOString(),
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
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const voiceId = typeof body?.voiceId === 'string' ? body.voiceId.trim() : '';

    if (!text) {
      res.status(400).json({ error: 'Preview text cannot be empty.' });
      return;
    }

    const provider = resolveRequestedProvider(body.providerId);
    if (!provider.isConfigured()) {
      res.status(400).json({
        error: `${provider.name} is not active in this runtime (${getProviderCredentialLabel(provider.id)} unavailable). Switch to Edge Neural TTS (Free Fallback) to continue without credentials.`,
      });
      return;
    }
    if (!voiceId) {
      res.status(400).json({ error: 'Please select a voice for preview.' });
      return;
    }
    const previewSnippet = text.slice(0, 450);
    const prosody = isValidProsody(body.prosody, body.modelId);
    const rules = sanitizeRules(body.pronunciationRules);
    const detected = detectTextLanguage(previewSnippet);
    const voiceLocale =
      provider.id === 'edge-tts'
        ? voiceId.split('-').slice(0, 2).join('-') || detected.detectedLocale
        : detected.detectedLocale;
    const spokenText = applyPronunciationDictionary(previewSnippet, rules, voiceLocale);

    const synth = await provider.synthesizeChunk({
      text: spokenText,
      voiceId,
      modelId: prosody.modelId,
      languageCode: detected.isMultilingual ? undefined : detected.detectedLocale,
      prosody,
    });

    const merged = await mergeAudioSegments([
      {
        audioBuffer: synth.buffer,
        ext: synth.format,
        pauseAfterMs: 0,
        rate: provider.id === 'gemini-tts' ? prosody.rate : undefined,
        volumePct: provider.id === 'gemini-tts' ? prosody.volumePct : undefined,
      },
    ]);

    const metadata: GeneratedAudioResult = {
      id: merged.id,
      title: `Preview · ${voiceId}`,
      mode: 'preview',
      voiceSummary: voiceId,
      providerId: provider.id,
      modelId: synth.modelId,
      detectedLanguage: detected.label,
      durationSec: merged.durationSec,
      sizeBytesMp3: merged.sizeBytesMp3,
      peaks: merged.peaks,
      chunksProcessed: 1,
      audioUrl: `/api/audio/${merged.id}?format=mp3`,
      mp3Url: `/api/audio/${merged.id}?format=mp3&download=1`,
      wavUrl: `/api/audio/${merged.id}?format=wav&download=1`,
      createdAt: new Date().toISOString(),
    };

    registerAudioRecord(merged.id, merged.mp3Path, metadata);
    res.json(metadata);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Preview synthesis failed.',
    });
  }
});

ttsRouter.post('/tts/generate', async (req: Request, res: Response) => {
  try {
    await cleanupExpiredAudio();
    const body = req.body as TTSGenerateRequest;
    const rawText = typeof body?.text === 'string' ? body.text : '';
    const trimmed = rawText.trim();

    if (!trimmed) {
      res.status(400).json({ error: 'Script text is empty. Please enter or import text before generating.' });
      return;
    }
    if (trimmed.length > MAX_SCRIPT_CHARS) {
      res.status(400).json({
        error: `Script exceeds the ${MAX_SCRIPT_CHARS.toLocaleString()} character session limit (${trimmed.length.toLocaleString()} characters). Split into parts to preserve reliability.`,
      });
      return;
    }

    const provider = resolveRequestedProvider(body.providerId);
    if (!provider.isConfigured()) {
      res.status(400).json({
        error: `${provider.name} is not active in this runtime (${getProviderCredentialLabel(provider.id)} unavailable). Switch to Edge Neural TTS (Free Fallback) to continue without credentials.`,
      });
      return;
    }

    const requestedVoiceId = typeof body?.voiceId === 'string' ? body.voiceId.trim() : '';
    if (!requestedVoiceId) {
      res.status(400).json({ error: 'Please select a neural voice.' });
      return;
    }

    const voices = await getLiveVoicesSafe(provider);
    const rules = sanitizeRules(body.pronunciationRules);
    const baseProsody = isValidProsody(body.prosody, body.modelId);

    const detected = detectTextLanguage(trimmed);
    let voiceId = requestedVoiceId;
    let autoSwitched = false;

    if (provider.id === 'edge-tts') {
      const resolved = resolveVoiceForLanguagePreference(
        requestedVoiceId,
        body.languagePreference,
        trimmed,
        body.multilingualVoices
      );
      voiceId = resolved.voiceId;
      autoSwitched = resolved.autoSwitched;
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

    const preferFemale = isFemaleVoice(requestedVoiceId, voices);
    const shouldMultilingualMix =
      body.languagePreference === 'multilingual' ||
      ((!body.languagePreference || body.languagePreference === 'auto') && detected.isMultilingual);

    const forcedLangCode =
      body.languagePreference && body.languagePreference !== 'auto' && body.languagePreference !== 'multilingual'
        ? body.languagePreference
        : undefined;

    const segmentsToMerge: MergeSegmentInput[] = [];
    const voicesUsed = new Set<string>();
    let modelUsed = baseProsody.modelId;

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
          const spokenText = applyPronunciationDictionary(subChunks[c].text, rules, targetLocale);
          const synth = await provider.synthesizeChunk({
            text: spokenText,
            voiceId: chosenVoice,
            modelId: baseProsody.modelId,
            languageCode: targetLocale,
            prosody: baseProsody,
          });
          modelUsed = synth.modelId ?? modelUsed;
          voicesUsed.add(chosenVoice);
          const isLast = i === manualSegments.length - 1 && c === subChunks.length - 1;
          segmentsToMerge.push({
            audioBuffer: synth.buffer,
            ext: synth.format,
            pauseAfterMs: isLast ? 0 : c === subChunks.length - 1 ? seg.pauseAfterMs : 90,
            rate: provider.id === 'gemini-tts' ? baseProsody.rate : undefined,
            volumePct: provider.id === 'gemini-tts' ? baseProsody.volumePct : undefined,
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
          const spokenText = applyPronunciationDictionary(subChunks[c].text, rules, sDet.detectedLocale);
          const synth = await provider.synthesizeChunk({
            text: spokenText,
            voiceId: sentenceVoice,
            modelId: baseProsody.modelId,
            languageCode: sDet.isMultilingual ? undefined : (forcedLangCode ?? sDet.detectedLocale),
            prosody: sentenceProsody,
          });
          modelUsed = synth.modelId ?? modelUsed;
          voicesUsed.add(sentenceVoice);
          const isLastOverall = i === sentences.length - 1 && c === subChunks.length - 1;
          segmentsToMerge.push({
            audioBuffer: synth.buffer,
            ext: synth.format,
            pauseAfterMs: isLastOverall ? 0 : c === subChunks.length - 1 ? sentenceProsody.pauseMs : 120,
            rate: provider.id === 'gemini-tts' ? sentenceProsody.rate : undefined,
            volumePct: provider.id === 'gemini-tts' ? sentenceProsody.volumePct : undefined,
          });
        }
      }
    } else if (
      (shouldMultilingualMix && provider.id === 'edge-tts') ||
      (provider.id === 'edge-tts' && baseProsody.breathingPauses && trimmed.length <= 4500)
    ) {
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
          const spokenText = applyPronunciationDictionary(subChunks[c].text, rules, part.detectedLocale);
          const synth = await provider.synthesizeChunk({
            text: spokenText,
            voiceId: partVoice,
            modelId: baseProsody.modelId,
            languageCode: part.detectedLocale,
            prosody: baseProsody,
          });
          modelUsed = synth.modelId ?? modelUsed;
          voicesUsed.add(partVoice);
          const isLast = i === naturalParts.length - 1 && c === subChunks.length - 1;
          segmentsToMerge.push({
            audioBuffer: synth.buffer,
            ext: synth.format,
            pauseAfterMs: isLast ? 0 : c === subChunks.length - 1 ? part.pauseAfterMs : 120,
          });
        }
      }
    } else {
      // Gemini Neural TTS synthesizes full paragraphs natively for organic vocal breathing & seamless code-switching.
      const chunks = chunkTextPreservingStructure(trimmed, effective.pauseMs, provider.maxChunkChars);
      for (const chunk of chunks) {
        const chunkDet = detectTextLanguage(chunk.text);
        const spokenText = applyPronunciationDictionary(chunk.text, rules, chunkDet.detectedLocale);
        const synth = await provider.synthesizeChunk({
          text: spokenText,
          voiceId,
          modelId: baseProsody.modelId,
          languageCode: chunkDet.isMultilingual ? undefined : (forcedLangCode ?? chunkDet.detectedLocale),
          prosody: baseProsody,
        });
        modelUsed = synth.modelId ?? modelUsed;
        voicesUsed.add(voiceId);
        segmentsToMerge.push({
          audioBuffer: synth.buffer,
          ext: synth.format,
          pauseAfterMs: chunk.pauseAfterMs,
          rate: provider.id === 'gemini-tts' ? baseProsody.rate : undefined,
          volumePct: provider.id === 'gemini-tts' ? baseProsody.volumePct : undefined,
        });
      }
    }

    const merged = await mergeAudioSegments(segmentsToMerge);
    const resolveDisplayVoice = (vId: string) => {
      const found = voices.find((v) => v.id === vId);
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

    let warning: string | undefined;
    if (shouldMultilingualMix && voicesUsed.size > 1) {
      warning = `Native multilingual voice switching active across ${Array.from(voicesUsed).map(resolveDisplayVoice).join(', ')}.`;
    } else if (autoSwitched) {
      warning = `Auto-language matched ${detected.label} and selected ${voiceId}.`;
    }

    const metadata: GeneratedAudioResult = {
      id: merged.id,
      title,
      mode: 'single',
      voiceSummary,
      providerId: provider.id,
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
      warning,
    };

    registerAudioRecord(merged.id, merged.mp3Path, metadata);
    res.json(metadata);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Voice generation failed.',
    });
  }
});

ttsRouter.post('/tts/multi', async (req: Request, res: Response) => {
  try {
    await cleanupExpiredAudio();
    const body = req.body as MultiVoiceGenerateRequest;

    const characters = Array.isArray(body?.characters) ? body.characters : [];
    const segments = Array.isArray(body?.segments) ? body.segments : [];
    const rules = sanitizeRules(body.pronunciationRules);
    const globalPauseMs =
      typeof body?.globalPauseMs === 'number' && Number.isFinite(body.globalPauseMs)
        ? Math.max(0, Math.min(3000, body.globalPauseMs))
        : 450;

    if (characters.length === 0 || characters.length > MAX_CHARACTERS_PER_STORY) {
      res.status(400).json({
        error: `Provide between 1 and ${MAX_CHARACTERS_PER_STORY} characters for a multi-voice story.`,
      });
      return;
    }

    const nonEmptySegments = segments.filter((s) => typeof s?.text === 'string' && s.text.trim().length > 0);
    if (nonEmptySegments.length === 0) {
      res.status(400).json({ error: 'Add at least one non-empty dialogue line before generating.' });
      return;
    }

    const totalChars = nonEmptySegments.reduce((acc, s) => acc + s.text.length, 0);
    if (totalChars > MAX_SCRIPT_CHARS) {
      res.status(400).json({
        error: `Combined dialogue script exceeds ${MAX_SCRIPT_CHARS.toLocaleString()} characters.`,
      });
      return;
    }

    const voicesCacheByProvider = new Map<ProviderId, VoiceInfo[]>();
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
    const providersUsed = new Set<ProviderId>();
    let runningSec = 0;

    for (let i = 0; i < nonEmptySegments.length; i++) {
      const seg = nonEmptySegments[i];
      const character = charMap.get(seg.characterId) ?? characters[0];
      const provider = resolveRequestedProvider(character.providerId);
      providersUsed.add(provider.id);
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
      const preferFemale = character.gender === 'Female' || isFemaleVoice(baseVoiceId, voices);
      const lineDetected = detectTextLanguage(seg.text);
      const applyDict = character.usePronunciationDict !== false;

      const shouldSplitLineByScript =
        provider.id === 'edge-tts' &&
        ((!seg.voiceOverrideId && !seg.languageOverride && lineDetected.isMultilingual) ||
          seg.languageOverride === 'auto');

      const subBuffers: MergeSegmentInput[] = [];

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
              ? baseVoiceId
              : selectBestVoiceForLocale(voices, part.detectedLocale, preferFemale, undefined, undefined, provider.id);
          const spokenText = applyDict
            ? applyPronunciationDictionary(part.text, rules, part.detectedLocale)
            : part.text;
          const synth = await provider.synthesizeChunk({
            text: spokenText,
            voiceId: partVoice,
            modelId: character.modelId,
            languageCode: part.detectedLocale,
            prosody,
          });
          subBuffers.push({
            audioBuffer: synth.buffer,
            ext: synth.format,
            pauseAfterMs: p < scriptParts.length - 1 ? 70 : 0,
          });
        }
      } else {
        let effectiveVoiceId = baseVoiceId;
        let effectiveLocale = character.language;

        if (!seg.voiceOverrideId && provider.id === 'edge-tts') {
          if (seg.languageOverride && seg.languageOverride !== 'auto' && seg.languageOverride !== character.language) {
            effectiveLocale = seg.languageOverride;
            effectiveVoiceId = selectBestVoiceForLocale(voices, seg.languageOverride, preferFemale, undefined, undefined, provider.id);
          } else {
            const voiceLangPrefix = baseVoiceId.split('-')[0];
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

        const subChunks = chunkTextPreservingStructure(seg.text.trim(), 200, provider.maxChunkChars);
        for (let c = 0; c < subChunks.length; c++) {
          if (provider.id === 'gemini-tts' && (i > 0 || c > 0)) {
            await new Promise((r) => setTimeout(r, 150));
          }
          const spokenText = applyDict
            ? applyPronunciationDictionary(subChunks[c].text, rules, effectiveLocale)
            : subChunks[c].text;
          const synth = await provider.synthesizeChunk({
            text: spokenText,
            voiceId: effectiveVoiceId,
            modelId: character.modelId,
            languageCode: lineDetected.isMultilingual ? undefined : effectiveLocale,
            prosody,
          });
          subBuffers.push({
            audioBuffer: synth.buffer,
            ext: synth.format,
            pauseAfterMs: c < subChunks.length - 1 ? 180 : 0,
            rate: provider.id === 'gemini-tts' ? segSpeed : undefined,
            volumePct: provider.id === 'gemini-tts' ? (character.volumePct ?? 100) : undefined,
          });
        }
      }

      const lineAudio = await mergeAudioSegments(subBuffers);
      const lineMeta: GeneratedAudioResult = {
        id: lineAudio.id,
        title: `${character.name}: ${seg.text.trim().slice(0, 40)}`,
        mode: 'preview',
        voiceSummary: `${character.name} (${baseVoiceId})`,
        providerId: provider.id,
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
      const isLastSegment = i === nonEmptySegments.length - 1;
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

    const master = await mergeAudioSegments(mergeInputs);
    const uniqueVoices = new Set(nonEmptySegments.map((s) => (charMap.get(s.characterId) ?? characters[0]).name));
    const title = typeof body.title === 'string' && body.title.trim()
      ? body.title.trim()
      : `Multi-Voice Story (${uniqueVoices.size} Voices)`;

    const providerSummary = Array.from(providersUsed).join(' + ');

    const masterResult: GeneratedAudioResult = {
      id: master.id,
      title,
      mode: 'multi',
      voiceSummary: `${uniqueVoices.size} Characters · ${nonEmptySegments.length} Lines`,
      providerId: providerSummary,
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
    };

    registerAudioRecord(master.id, master.mp3Path, masterResult, segmentAudioIds);
    res.json(masterResult);
  } catch (err) {
    res.status(resolveHttpErrorStatus(err)).json({
      error: err instanceof Error ? err.message : 'Multi-character story generation failed.',
    });
  }
});

ttsRouter.post('/tts/render-project', async (req: Request, res: Response) => {
  try {
    const body = req.body as MultiVoiceGenerateRequest;
    const characters = Array.isArray(body?.characters) ? body.characters : [];
    const segments = Array.isArray(body?.segments) ? body.segments : [];
    const rules = sanitizeRules(body.pronunciationRules);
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
    const providersUsed = new Set<ProviderId>();
    let runningSec = 0;

    for (let i = 0; i < nonEmptySegments.length; i++) {
      const seg = nonEmptySegments[i];
      const character = charMap.get(seg.characterId) ?? characters[0];
      const provider = resolveRequestedProvider(character.providerId);
      providersUsed.add(provider.id);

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
        if (rec) lineDurationSec = rec.metadata.durationSec;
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
        const spokenText = applyDict
          ? applyPronunciationDictionary(seg.text.trim(), rules, targetLocale)
          : seg.text.trim();
        const synth = await provider.synthesizeChunk({
          text: spokenText,
          voiceId: chosenVoice,
          modelId: character.modelId,
          languageCode: lineDetected.isMultilingual ? undefined : targetLocale,
          prosody,
        });
        const lineAudio = await mergeAudioSegments([
          {
            audioBuffer: synth.buffer,
            ext: synth.format,
            pauseAfterMs: 0,
            rate: provider.id === 'gemini-tts' ? segSpeed : undefined,
            volumePct: provider.id === 'gemini-tts' ? (character.volumePct ?? 100) : undefined,
          },
        ]);
        const lineMeta: GeneratedAudioResult = {
          id: lineAudio.id,
          title: `${character.name}: ${seg.text.trim().slice(0, 40)}`,
          mode: 'preview',
          voiceSummary: `${character.name} (${chosenVoice})`,
          providerId: provider.id,
          modelId: synth.modelId,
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

    const master = await mergeAudioSegments(mergeInputs);
    const title = typeof body.title === 'string' && body.title.trim()
      ? body.title.trim()
      : 'Re-rendered Story Project';

    const masterResult: GeneratedAudioResult = {
      id: master.id,
      title,
      mode: 'multi',
      voiceSummary: `${characters.length} Characters · ${nonEmptySegments.length} Lines`,
      providerId: Array.from(providersUsed).join(' + '),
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
