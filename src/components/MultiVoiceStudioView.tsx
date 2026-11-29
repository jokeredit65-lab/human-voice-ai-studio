import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  UserPlus,
  Wand2,
} from 'lucide-react';
import {
  CHARACTER_COLORS,
  DEFAULT_GEMINI_CHARACTERS,
  DEFAULT_STORY_CHARACTERS,
  DELIVERY_PRESETS,
  SAMPLE_MULTI_SCRIPT,
  getDeliveryPresetById,
} from '../shared/presets.ts';
import { PERMANENT_VOICE_PROFILES } from '../shared/permanentVoices.ts';
import type {
  AudioQualityPreset,
  CharacterLanguage,
  DialogueSegment,
  GeneratedAudioResult,
  PronunciationRule,
  ProviderCapabilities,
  ProviderId,
  StoryCharacter,
  VoiceInfo,
} from '../shared/types.ts';
import {
  analyzeStoryAI,
  fetchAudioBlob,
  generateMultiVoiceStoryWithProgress,
  previewTTS,
  renderProjectAudio,
} from '../utils/api.ts';
import { AudioStudioPlayer } from './AudioStudioPlayer.tsx';

const SAMPLE_PROSE_STORY = `शाम को जब बारिश रुकी, तो अनन्या ने खिड़की से बाहर देखा और मुस्कराकर कहा, "माँ, आज मौसम कितना सुहावना हो गया है! चलो छत पर चाय पीते हैं।"

माँ रसोई से गरमा-गरम चाय के कप लेकर आईं और बोलीं, "हाँ बेटा, बहुत दिनों बाद ऐसी ठंडी हवा चली है।"

तभी दरवाज़े पर दस्तक हुई। आरव अंदर आते हुए उत्साह से बोला, "अरे वाह! लगता है मैं बिल्कुल सही समय पर आया हूँ। আজ তো গল্পের আসর জমবে!"`;

interface MultiVoiceStudioViewProps {
  providers: ProviderCapabilities[];
  voicesByProvider: Partial<Record<ProviderId, VoiceInfo[]>>;
  onLoadProviderVoices: (providerId: ProviderId) => void;
  characters: StoryCharacter[];
  setCharacters: React.Dispatch<React.SetStateAction<StoryCharacter[]>>;
  rawScript: string;
  setRawScript: (v: string) => void;
  segments: DialogueSegment[];
  setSegments: React.Dispatch<React.SetStateAction<DialogueSegment[]>>;
  storyTitle: string;
  setStoryTitle: (v: string) => void;
  globalPauseMs: number;
  setGlobalPauseMs: (v: number) => void;
  audioQuality: AudioQualityPreset;
  pronunciationRules: PronunciationRule[];
  activeAudio: GeneratedAudioResult | null;
  activeBlob?: Blob;
  customFileName: string;
  setCustomFileName: (v: string) => void;
  onAudioGenerated: (result: GeneratedAudioResult, blob: Blob | undefined, fileName: string) => void;
}

const SPEAKER_LINE_REGEX = /^\[([^\]]{1,40})\]\s*:\s*(.+)$/;

function parseScriptIntoSuggestions(
  rawScript: string,
  characters: StoryCharacter[],
  defaultPauseMs: number
): DialogueSegment[] {
  const lines = rawScript.replace(/\r\n/g, '\n').split('\n');
  const parsed: DialogueSegment[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    const match = SPEAKER_LINE_REGEX.exec(trimmed);
    if (match) {
      const label = match[1].trim();
      const text = match[2].trim();
      if (!text) continue;

      const matchedChar =
        characters.find((c) => c.name.toLowerCase() === label.toLowerCase()) ??
        characters.find((c) => label.toLowerCase().includes(c.name.toLowerCase())) ??
        characters[0];

      parsed.push({
        id: `seg-${Date.now()}-${i}`,
        characterId: matchedChar?.id ?? characters[0]?.id ?? 'char-narrator',
        speakerLabel: label,
        text,
        pauseAfterMs: defaultPauseMs,
      });
    } else {
      const narrator =
        characters.find((c) => c.name.toUpperCase() === 'NARRATOR') ?? characters[0];
      parsed.push({
        id: `seg-${Date.now()}-${i}`,
        characterId: narrator?.id ?? 'char-narrator',
        speakerLabel: narrator?.name ?? 'NARRATOR',
        text: trimmed,
        pauseAfterMs: defaultPauseMs,
      });
    }
  }

  return parsed;
}

export const MultiVoiceStudioView: React.FC<MultiVoiceStudioViewProps> = ({
  providers,
  voicesByProvider,
  onLoadProviderVoices,
  characters,
  setCharacters,
  rawScript,
  setRawScript,
  segments,
  setSegments,
  storyTitle,
  setStoryTitle,
  globalPauseMs,
  setGlobalPauseMs,
  audioQuality,
  pronunciationRules,
  activeAudio,
  activeBlob,
  customFileName,
  setCustomFileName,
  onAudioGenerated,
}) => {
  const [storyInstructions, setStoryInstructions] = useState('');
  const [aiCastProvider, setAiCastProvider] = useState<ProviderId>('smart-auto');
  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [aiSummaryBanner, setAiSummaryBanner] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isReRendering, setIsReRendering] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const charMap = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
  const providerMap = useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers]);

  const handleAddCharacter = () => {
    if (characters.length >= 10) {
      setErrorMsg('Maximum of 10 characters per multi-voice story reached.');
      return;
    }
    const idx = characters.length;
    const preferredProvider: ProviderId =
      providers.find((p) => p.id === 'gemini-tts' && p.configured && p.available)?.id ?? 'edge-tts';
    const provVoices = voicesByProvider[preferredProvider] ?? voicesByProvider['edge-tts'] ?? [];
    const defaultVoice =
      preferredProvider === 'edge-tts'
        ? provVoices.find((v) => v.locale === 'bn-IN') ?? provVoices.find((v) => v.locale === 'hi-IN') ?? provVoices[0]
        : provVoices[idx % Math.max(1, provVoices.length)];

    const newChar: StoryCharacter = {
      id: `char-${Date.now()}`,
      name: `CHARACTER ${idx + 1}`,
      providerId: preferredProvider,
      modelId: providerMap.get(preferredProvider)?.models?.[0]?.id,
      language: defaultVoice?.locale && defaultVoice.locale !== 'multilingual' ? defaultVoice.locale : 'hi-IN',
      gender: defaultVoice?.gender === 'Female' ? 'Female' : 'Male',
      voiceId: defaultVoice?.id ?? (preferredProvider === 'gemini-tts' ? 'Kore' : 'bn-IN-TanishaaNeural'),
      speed: 1.0,
      pitchHz: 0,
      volumePct: 100,
      styleId: 'natural-conversation',
      colorHex: CHARACTER_COLORS[idx % CHARACTER_COLORS.length],
    };
    setCharacters((prev) => [...prev, newChar]);
    setErrorMsg(null);
  };

  const handleApplyPresetCast = (targetProvider: ProviderId) => {
    const presetCast = targetProvider === 'gemini-tts' ? DEFAULT_GEMINI_CHARACTERS : DEFAULT_STORY_CHARACTERS;
    if (!voicesByProvider[targetProvider]) {
      onLoadProviderVoices(targetProvider);
    }
    setCharacters(presetCast);
    setSegments((prev) =>
      prev.map((seg) => {
        const matched =
          presetCast.find((c) => c.name.toLowerCase() === seg.speakerLabel.toLowerCase()) ??
          presetCast.find((c) => c.id === seg.characterId) ??
          presetCast[0];
        return { ...seg, characterId: matched.id, cachedAudioId: undefined };
      })
    );
    setErrorMsg(null);
  };

  const handleUpdateCharacter = (id: string, patch: Partial<StoryCharacter>) => {
    if (patch.providerId && !voicesByProvider[patch.providerId]) {
      onLoadProviderVoices(patch.providerId);
    }

    setCharacters((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const next: StoryCharacter = { ...c, ...patch };
        const charVoices = voicesByProvider[next.providerId] ?? [];

        if (patch.providerId) {
          const cap = providerMap.get(patch.providerId);
          next.modelId = cap?.models?.[0]?.id;
          const fallbackPool =
            charVoices.length > 0
              ? charVoices
              : patch.providerId === 'smart-auto' || patch.providerId === 'edge-tts'
              ? PERMANENT_VOICE_PROFILES
              : [];
          const firstMatch =
            fallbackPool.find((v) => v.gender === next.gender) ?? fallbackPool[0];
          next.voiceId = firstMatch?.id ?? (patch.providerId === 'gemini-tts' ? 'Kore' : 'hi-IN-MadhurNeural');
        } else if ((patch.language || patch.gender) && charVoices.length > 0 && !patch.voiceId) {
          const matching =
            charVoices.find((v) => v.locale === next.language && v.gender === next.gender) ??
            charVoices.find((v) => v.locale === next.language) ??
            charVoices.find((v) => v.locale.startsWith(next.language.slice(0, 2)) && v.gender === next.gender) ??
            charVoices.find((v) => v.gender === next.gender);
          if (matching) {
            next.voiceId = matching.id;
          }
        }

        if (patch.styleId) {
          const preset = getDeliveryPresetById(patch.styleId);
          next.stylePrompt = preset.geminiStylePrompt;
        }
        return next;
      })
    );
  };

  const handleRemoveCharacter = (id: string) => {
    if (characters.length <= 1) {
      setErrorMsg('At least 1 character is required.');
      return;
    }
    const fallback = characters.find((c) => c.id !== id)!;
    setCharacters((prev) => prev.filter((c) => c.id !== id));
    setSegments((prev) =>
      prev.map((s) => (s.characterId === id ? { ...s, characterId: fallback.id } : s))
    );
  };

  const handleDetectAndParse = () => {
    if (!rawScript.trim()) {
      setErrorMsg('Paste or type a script in [SPEAKER]: dialogue format first.');
      return;
    }
    const detected = parseScriptIntoSuggestions(rawScript, characters, globalPauseMs);
    if (detected.length === 0) {
      setErrorMsg('No dialogue lines were found.');
      return;
    }
    setSegments(detected);
    setErrorMsg(null);
  };

  const handleMoveSegment = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= segments.length) return;
    setSegments((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleAddDialogueLine = () => {
    const firstChar = characters[0];
    setSegments((prev) => [
      ...prev,
      {
        id: `seg-${Date.now()}`,
        characterId: firstChar.id,
        speakerLabel: firstChar.name,
        text: '',
        pauseAfterMs: globalPauseMs,
      },
    ]);
  };

  const handlePreviewCharacter = async (char: StoryCharacter) => {
    if (previewAudioRef.current) previewAudioRef.current.pause();
    setPreviewingId(char.id);
    setErrorMsg(null);
    try {
      const sample =
        char.language.startsWith('bn-')
          ? `নমস্কার, আমি ${char.name} বলছি। আজকের গল্পটা দারুণ হতে চলেছে।`
          : char.language === 'hi-IN'
          ? `नमस्ते, मैं ${char.name} हूँ और यह मेरी असली आवाज़ है।`
          : `Hello, I am ${char.name} speaking naturally in the studio.`;
      const res = await previewTTS({
        text: sample,
        voiceId: char.voiceId,
        providerId: char.providerId,
        modelId: char.modelId,
        prosody: {
          rate: char.speed,
          pitchHz: char.pitchHz,
          volumePct: char.volumePct,
          presetId: char.styleId,
          naturalness: 'conversational',
          stylePrompt: char.stylePrompt,
        },
        pronunciationRules: char.usePronunciationDict !== false ? pronunciationRules : undefined,
      });
      const el = new Audio(res.audioUrl);
      previewAudioRef.current = el;
      el.onended = () => setPreviewingId(null);
      el.onerror = () => setPreviewingId(null);
      await el.play();
    } catch (err) {
      setPreviewingId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Character preview failed.');
    }
  };

  const handlePreviewSegment = async (seg: DialogueSegment) => {
    const char = charMap.get(seg.characterId) ?? characters[0];
    if (!seg.text.trim()) {
      setErrorMsg('Dialogue line cannot be empty for preview.');
      return;
    }
    if (previewAudioRef.current) previewAudioRef.current.pause();
    setPreviewingId(seg.id);
    setErrorMsg(null);

    try {
      const res = await previewTTS({
        text: seg.text,
        voiceId: seg.voiceOverrideId || char.voiceId,
        providerId: char.providerId,
        modelId: char.modelId,
        prosody: {
          rate: seg.speedOverride ?? char.speed,
          pitchHz: seg.pitchOverrideHz ?? char.pitchHz,
          volumePct: char.volumePct,
          presetId: seg.styleOverrideId ?? char.styleId,
          naturalness: 'conversational',
          stylePrompt: char.stylePrompt,
        },
        pronunciationRules: char.usePronunciationDict !== false ? pronunciationRules : undefined,
      });
      setSegments((prev) =>
        prev.map((item) =>
          item.id === seg.id
            ? { ...item, cachedAudioId: res.id, durationSec: res.durationSec }
            : item
        )
      );
      const el = new Audio(res.audioUrl);
      previewAudioRef.current = el;
      el.onended = () => setPreviewingId(null);
      el.onerror = () => setPreviewingId(null);
      await el.play();
    } catch (err) {
      setPreviewingId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Dialogue line preview failed.');
    }
  };

  const handleAnalyzeStoryAI = async () => {
    if (!rawScript.trim()) {
      setErrorMsg('Paste or write a story first so the AI Voice Director can detect characters and lines.');
      return;
    }
    setIsAnalyzingAI(true);
    setErrorMsg(null);
    setAiSummaryBanner(null);

    try {
      const res = await analyzeStoryAI({
        story: rawScript,
        instructions: storyInstructions.trim() || undefined,
        preferredProvider: aiCastProvider,
        defaultPauseMs: globalPauseMs,
      });

      if (!voicesByProvider[aiCastProvider]) {
        onLoadProviderVoices(aiCastProvider);
      }

      setCharacters(res.characters);
      setSegments(res.segments);
      if (res.title) {
        setStoryTitle(res.title);
      }
      setAiSummaryBanner(
        `${res.analysisMethod === 'gemini-ai' ? 'AI Director' : 'Script Parser'}: ${res.summary}${
          res.warning ? ` (${res.warning})` : ''
        }`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to analyze story.');
    } finally {
      setIsAnalyzingAI(false);
    }
  };

  const handleGenerateStory = async (reuseCached = false) => {
    const activeSegs = segments.filter((s) => s.text.trim().length > 0);
    if (activeSegs.length === 0) {
      setErrorMsg('Add or parse at least one non-empty dialogue line first.');
      return;
    }

    setErrorMsg(null);
    if (reuseCached) {
      setIsReRendering(true);
      setProgressStage('Re-merging dialogue segments with updated order & pauses...');
      setProgressPct(25);
    } else {
      setIsGenerating(true);
      setProgressStage(`Starting synthesis across ${activeSegs.length} dialogue lines...`);
      setProgressPct(4);
    }

    try {
      const payload = {
        title: storyTitle.trim() || 'Multi-Character Story',
        characters,
        segments: activeSegs,
        globalPauseMs,
        pronunciationRules,
        audioQuality,
      };

      const result = reuseCached
        ? await renderProjectAudio(payload)
        : await generateMultiVoiceStoryWithProgress(payload, (job) => {
            setProgressPct(job.progressPct);
            setProgressStage(
              job.totalChunks > 1 && job.status === 'running'
                ? `${job.stageLabel} (${job.completedChunks}/${job.totalChunks} lines)`
                : job.stageLabel
            );
          });

      if (result.segmentTimestamps) {
        const tsMap = new Map(result.segmentTimestamps.map((t) => [t.segmentId, t]));
        setSegments((prev) =>
          prev.map((seg) => {
            const matched = tsMap.get(seg.id);
            return matched
              ? { ...seg, cachedAudioId: matched.audioId, durationSec: matched.durationSec }
              : seg;
          })
        );
      }

      setProgressPct(97);
      setProgressStage('Finalizing master story audio...');
      const blob = await fetchAudioBlob(result.audioUrl);
      const cleanName =
        (storyTitle.trim() || 'multi-voice-story')
          .replace(/[^a-zA-Z0-9_\-\u0900-\u097F\u0980-\u09FF\s]+/g, '')
          .trim()
          .replace(/\s+/g, '-') || 'multi-voice-story';

      setProgressPct(100);
      onAudioGenerated(result, blob, cleanName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate multi-voice story.');
    } finally {
      setIsGenerating(false);
      setIsReRendering(false);
      setProgressStage('');
      setTimeout(() => setProgressPct(0), 400);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">
            Multi-Character Story Studio
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Paste any story — AI detects speakers, infers gender &amp; emotions, assigns consistent voices, and merges full story audio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRawScript(SAMPLE_PROSE_STORY);
              setStoryTitle('Monsoon Evening Tea');
              setStoryInstructions('Warm Hindi family drama with calm narrator and expressive dialogue');
              setAiSummaryBanner(null);
              setErrorMsg(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-600/15 px-3.5 py-2.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/25 min-h-[44px] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Load Prose Story Sample</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRawScript(SAMPLE_MULTI_SCRIPT);
              const parsed = parseScriptIntoSuggestions(SAMPLE_MULTI_SCRIPT, characters, globalPauseMs);
              setSegments(parsed);
              setAiSummaryBanner(null);
              setErrorMsg(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-600/15 px-3.5 py-2.5 text-xs font-semibold text-violet-200 hover:bg-violet-600/25 min-h-[44px] cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Load [SPEAKER] Script</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {aiSummaryBanner && (
        <div className="flex items-start gap-2.5 rounded-xl border border-indigo-500/35 bg-indigo-950/35 px-4 py-3 text-xs sm:text-sm text-indigo-100">
          <Sparkles className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
          <span>{aiSummaryBanner}</span>
        </div>
      )}

      {/* 0. AI Story Director (Raw Story + Instructions -> Auto-Cast & Dialogue Breakdown) */}
      <section className="rounded-2xl border border-indigo-500/30 bg-[#111524] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-white font-display">
              AI Story Director (Auto Character &amp; Voice Assignment)
            </h2>
            <p className="text-xs text-slate-400">
              Write or paste ordinary story prose or tagged lines. AI detects every character, infers gender and emotions, and keeps every word intact.
            </p>
          </div>
          <select
            value={aiCastProvider}
            onChange={(e) => setAiCastProvider(e.target.value as ProviderId)}
            aria-label="Preferred voice pool for AI auto-casting"
            className="rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-xs font-medium text-indigo-200 min-h-[40px]"
          >
            <option value="smart-auto">Smart Free Auto (10 Permanent Voices)</option>
            <option value="edge-tts">Edge Neural (10 Permanent Voices)</option>
            <option value="maya2-native">Maya 2 Native (20 Built-In Voices)</option>
            <option value="mithi-flash">Mithi v2 Flash (10 Indic Voices)</option>
            <option value="gemini-tts">Gemini Neural Voices (5 Voices)</option>
          </select>
        </div>

        <textarea
          rows={6}
          value={rawScript}
          onChange={(e) => setRawScript(e.target.value)}
          placeholder="Paste any Hindi, Bengali, Hinglish, or English story here — with or without speaker labels..."
          className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 text-sm text-slate-100 leading-relaxed focus:border-indigo-500 focus:outline-none resize-y"
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-6 space-y-1">
            <label htmlFor="ai-story-instructions" className="block text-xs text-slate-400">
              Overall Story Tone &amp; Direction Instructions (optional)
            </label>
            <input
              id="ai-story-instructions"
              type="text"
              value={storyInstructions}
              onChange={(e) => setStoryInstructions(e.target.value)}
              placeholder="e.g. Emotional storytelling, slow dramatic narrator, cheerful young friend..."
              className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none min-h-[44px]"
            />
          </div>

          <div className="lg:col-span-6 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => void handleAnalyzeStoryAI()}
              disabled={isAnalyzingAI || !rawScript.trim()}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:from-indigo-500 hover:to-violet-500 disabled:opacity-55 min-h-[46px] cursor-pointer"
            >
              <Sparkles className={`w-4 h-4 ${isAnalyzingAI ? 'animate-spin' : ''}`} />
              <span>{isAnalyzingAI ? 'Analyzing Story & Casting...' : 'Analyze Story & Auto-Cast AI'}</span>
            </button>

            <button
              type="button"
              onClick={handleDetectAndParse}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:border-indigo-500/50 min-h-[46px] cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
              <span>Parse [TAG] Lines</span>
            </button>
          </div>
        </div>
      </section>

      {/* 1. Character Cast Management (Up to 10 characters) */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-white font-display">
              Character Cast ({characters.length} / 10)
            </h2>
            <p className="text-xs text-slate-400">
              Review AI-assigned voices or customize each speaker&apos;s voice identity, emotion style, speed, and pitch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleApplyPresetCast('gemini-tts')}
              disabled={!providerMap.get('gemini-tts')?.configured}
              className="inline-flex items-center justify-center rounded-xl border border-indigo-500/40 bg-indigo-600/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/25 disabled:opacity-45 min-h-[44px] cursor-pointer"
            >
              Use Gemini Cast
            </button>
            <button
              type="button"
              onClick={() => handleApplyPresetCast('edge-tts')}
              className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 min-h-[44px] cursor-pointer"
            >
              Use Permanent Cast
            </button>
            <button
              type="button"
              onClick={handleAddCharacter}
              disabled={characters.length >= 10}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-45 min-h-[44px] cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Character</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {characters.map((char) => {
            const charProvCap = providerMap.get(char.providerId);
            const loadedVoices = voicesByProvider[char.providerId] ?? [];
            const charProvVoices =
              loadedVoices.length > 0
                ? loadedVoices
                : char.providerId === 'edge-tts' || char.providerId === 'smart-auto'
                ? PERMANENT_VOICE_PROFILES
                : [];
            const localeMatches = charProvVoices.filter((v) => v.locale === char.language);
            const voiceOptions =
              (char.providerId === 'edge-tts' || char.providerId === 'smart-auto') && localeMatches.length > 0
                ? localeMatches
                : charProvVoices;

            return (
              <div
                key={char.id}
                className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: char.colorHex }}
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={char.name}
                      onChange={(e) => handleUpdateCharacter(char.id, { name: e.target.value })}
                      aria-label="Character name"
                      className="w-full rounded-lg border border-slate-800 bg-[#111524] px-2.5 py-1.5 text-xs font-semibold text-white focus:border-indigo-500 focus:outline-none min-h-[34px]"
                    />
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handlePreviewCharacter(char)}
                      title="Preview character voice"
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-700 text-indigo-300 hover:bg-slate-800 cursor-pointer"
                    >
                      <Play className={`w-3.5 h-3.5 ${previewingId === char.id ? 'animate-pulse' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveCharacter(char.id)}
                      title="Remove character"
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Provider & Model Row */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <select
                    value={char.providerId}
                    onChange={(e) =>
                      handleUpdateCharacter(char.id, {
                        providerId: e.target.value as ProviderId,
                      })
                    }
                    aria-label="Character provider"
                    className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1.5 text-indigo-200 font-medium min-h-[40px]"
                  >
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.shortName} {p.configured ? '' : '(Unavailable)'}
                      </option>
                    ))}
                  </select>

                  {charProvCap && charProvCap.models.length > 0 ? (
                    <select
                      value={char.modelId || charProvCap.models[0].id}
                      onChange={(e) => handleUpdateCharacter(char.id, { modelId: e.target.value })}
                      aria-label="Character model"
                      className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1.5 text-slate-200 min-h-[40px]"
                    >
                      {charProvCap.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1.5 text-slate-400 flex items-center">
                      Default Model
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <select
                    value={char.language}
                    onChange={(e) =>
                      handleUpdateCharacter(char.id, {
                        language: e.target.value as CharacterLanguage,
                      })
                    }
                    aria-label="Character language"
                    className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1.5 text-slate-200 min-h-[40px]"
                  >
                    <option value="hi-IN">Hindi (hi-IN)</option>
                    <option value="bn-IN">Bengali India (bn-IN)</option>
                    <option value="bn-BD">Bengali Bangladesh (bn-BD)</option>
                    <option value="en-IN">Hinglish (en-IN)</option>
                    <option value="en-US">English US</option>
                    <option value="en-GB">English UK</option>
                    <option value="ur-PK">Urdu (ur-PK)</option>
                    <option value="ar-SA">Arabic (ar-SA)</option>
                    <option value="es-ES">Spanish (es-ES)</option>
                    <option value="fr-FR">French (fr-FR)</option>
                    <option value="de-DE">German (de-DE)</option>
                    <option value="pt-BR">Portuguese (pt-BR)</option>
                    <option value="ja-JP">Japanese (ja-JP)</option>
                    <option value="ko-KR">Korean (ko-KR)</option>
                    <option value="zh-CN">Chinese (zh-CN)</option>
                  </select>

                  <select
                    value={char.gender}
                    onChange={(e) =>
                      handleUpdateCharacter(char.id, {
                        gender: e.target.value as 'Male' | 'Female',
                      })
                    }
                    aria-label="Character gender"
                    className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1.5 text-slate-200 min-h-[40px]"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-2 text-xs">
                  <select
                    value={char.voiceId}
                    onChange={(e) => handleUpdateCharacter(char.id, { voiceId: e.target.value })}
                    aria-label="Character neural voice"
                    className="w-full rounded-lg border border-slate-800 bg-[#111524] px-2 py-1.5 text-slate-100 min-h-[40px]"
                  >
                    {voiceOptions.length === 0 ? (
                      <option value={char.voiceId}>
                        {char.voiceId || 'Loading voices...'}
                      </option>
                    ) : (
                      voiceOptions.slice(0, 80).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.locale} · {v.gender})
                        </option>
                      ))
                    )}
                  </select>

                  <select
                    value={char.styleId}
                    onChange={(e) => handleUpdateCharacter(char.id, { styleId: e.target.value })}
                    aria-label="Character delivery style"
                    className="w-full rounded-lg border border-slate-800 bg-[#111524] px-2 py-1.5 text-slate-200 min-h-[40px]"
                  >
                    {DELIVERY_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {(char.providerId === 'gemini-tts' ||
                  char.providerId === 'smart-auto' ||
                  char.providerId === 'maya2-native') && (
                  <input
                    type="text"
                    value={char.stylePrompt ?? ''}
                    onChange={(e) => handleUpdateCharacter(char.id, { stylePrompt: e.target.value })}
                    placeholder="Optional acting note (e.g. warm storyteller)..."
                    aria-label="Character acting note"
                    className="w-full rounded-lg border border-slate-800 bg-[#111524] px-2.5 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 min-h-[36px]"
                  />
                )}

                {/* Provider-Specific Genuine Controls */}
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                  {charProvCap?.supportsSpeed !== false && (
                    <label className={`space-y-1 ${charProvCap?.supportsPitch ? '' : 'col-span-2'}`}>
                      <span className="flex justify-between">
                        <span>Speed</span>
                        <span className="font-mono-num text-indigo-300">{char.speed.toFixed(2)}x</span>
                      </span>
                      <input
                        type="range"
                        min={0.65}
                        max={1.5}
                        step={0.05}
                        value={char.speed}
                        onChange={(e) => handleUpdateCharacter(char.id, { speed: Number(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </label>
                  )}

                  {charProvCap?.supportsPitch && (
                    <label className="space-y-1">
                      <span className="flex justify-between">
                        <span>Pitch</span>
                        <span className="font-mono-num text-indigo-300">
                          {char.pitchHz >= 0 ? `+${char.pitchHz}` : char.pitchHz}Hz
                        </span>
                      </span>
                      <input
                        type="range"
                        min={-25}
                        max={25}
                        step={1}
                        value={char.pitchHz}
                        onChange={(e) => handleUpdateCharacter(char.id, { pitchHz: Number(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </label>
                  )}
                </div>

                <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={char.usePronunciationDict !== false}
                    onChange={(e) => handleUpdateCharacter(char.id, { usePronunciationDict: e.target.checked })}
                    className="h-3.5 w-3.5 accent-indigo-500"
                  />
                  <span>Use custom pronunciation dictionary</span>
                </label>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Script Parser + Project Dialogue Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-5 rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white font-display">Script Input</h2>
            <button
              type="button"
              onClick={handleDetectAndParse}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600/20 border border-indigo-500/40 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/30 min-h-[38px] cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Detect Speakers &amp; Parse</span>
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Format lines as <code className="text-indigo-300">[CHARACTER]: Dialogue text</code>. Works seamlessly with Hindi, Bengali, and English scripts without altering any words.
          </p>
          <textarea
            rows={12}
            value={rawScript}
            onChange={(e) => setRawScript(e.target.value)}
            placeholder="[NARRATOR]: उस रात जंगल में कुछ अजीब हुआ।"
            className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 text-sm text-slate-100 leading-relaxed focus:border-indigo-500 focus:outline-none resize-y"
          />
          <div className="space-y-2 pt-1">
            <label htmlFor="story-title-input" className="block text-xs text-slate-400">
              Story Project Title
            </label>
            <input
              id="story-title-input"
              type="text"
              value={storyTitle}
              onChange={(e) => setStoryTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none min-h-[42px]"
            />
          </div>
          <div className="pt-1">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-300">Default Pause Between Dialogues</span>
              <span className="font-mono-num text-indigo-300">{globalPauseMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={2500}
              step={50}
              value={globalPauseMs}
              onChange={(e) => setGlobalPauseMs(Number(e.target.value))}
              className="studio-slider w-full"
            />
          </div>
        </section>

        {/* Project Segment Editor */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-white font-display">
                Dialogue Project Editor ({segments.length} lines)
              </h2>
              <p className="text-xs text-slate-400">
                Assign speakers, choose manual language/voice overrides per line, reorder segments, or preview single lines.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddDialogueLine}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 min-h-[40px] self-start sm:self-auto cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Line</span>
            </button>
          </div>

          <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
            {segments.map((seg, idx) => {
              const assignedChar = charMap.get(seg.characterId) ?? characters[0];
              const assignedVoices = voicesByProvider[assignedChar?.providerId ?? 'edge-tts'] ?? [];
              const isLinePreviewing = previewingId === seg.id;

              return (
                <div
                  key={seg.id}
                  className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-mono-num text-slate-500">#{idx + 1}</span>
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: assignedChar?.colorHex ?? '#818CF8' }}
                      />
                      <select
                        value={seg.characterId}
                        onChange={(e) => {
                          const cId = e.target.value;
                          const c = charMap.get(cId);
                          setSegments((prev) =>
                            prev.map((item) =>
                              item.id === seg.id
                                ? {
                                    ...item,
                                    characterId: cId,
                                    speakerLabel: c?.name ?? item.speakerLabel,
                                    cachedAudioId: undefined,
                                  }
                                : item
                            )
                          );
                        }}
                        aria-label={`Speaker for line ${idx + 1}`}
                        className="rounded-lg border border-slate-800 bg-[#111524] px-2.5 py-1.5 text-xs font-semibold text-white min-h-[36px]"
                      >
                        {characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.providerId} · {c.language})
                          </option>
                        ))}
                      </select>
                      {seg.speakerLabel !== assignedChar?.name && (
                        <span className="text-[11px] text-amber-300">
                          detected: {seg.speakerLabel}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handlePreviewSegment(seg)}
                        title="Preview this dialogue line"
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-600/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-600/25 min-h-[34px] cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>{isLinePreviewing ? 'Playing...' : 'Preview'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleMoveSegment(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move line up"
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveSegment(idx, 1)}
                        disabled={idx === segments.length - 1}
                        aria-label="Move line down"
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSegments((prev) => prev.filter((item) => item.id !== seg.id))}
                        aria-label="Delete line"
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={seg.text}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSegments((prev) =>
                        prev.map((item) =>
                          item.id === seg.id ? { ...item, text: val, cachedAudioId: undefined } : item
                        )
                      );
                    }}
                    className="w-full rounded-lg border border-slate-800 bg-[#111524] px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <label className="flex items-center gap-1.5">
                      <span>Pause:</span>
                      <input
                        type="number"
                        min={0}
                        max={3000}
                        step={50}
                        value={seg.pauseAfterMs}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(3000, Number(e.target.value) || 0));
                          setSegments((prev) =>
                            prev.map((item) => (item.id === seg.id ? { ...item, pauseAfterMs: val } : item))
                          );
                        }}
                        className="w-16 rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs font-mono-num text-white"
                      />
                      <span>ms</span>
                    </label>

                    <select
                      value={seg.languageOverride ?? ''}
                      onChange={(e) => {
                        const val = (e.target.value || undefined) as DialogueSegment['languageOverride'];
                        setSegments((prev) =>
                          prev.map((item) =>
                            item.id === seg.id
                              ? { ...item, languageOverride: val, cachedAudioId: undefined }
                              : item
                          )
                        );
                      }}
                      aria-label="Dialogue language override"
                      className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs text-slate-300"
                    >
                      <option value="">Lang: Character ({assignedChar?.language})</option>
                      <option value="auto">Lang: Auto-detect phrases</option>
                      <option value="hi-IN">Lang: Hindi (hi-IN)</option>
                      <option value="bn-IN">Lang: Bengali India (bn-IN)</option>
                      <option value="bn-BD">Lang: Bengali Bangladesh (bn-BD)</option>
                      <option value="en-IN">Lang: Hinglish (en-IN)</option>
                      <option value="en-US">Lang: English US</option>
                      <option value="ur-PK">Lang: Urdu (ur-PK)</option>
                      <option value="ar-SA">Lang: Arabic (ar-SA)</option>
                      <option value="es-ES">Lang: Spanish</option>
                      <option value="fr-FR">Lang: French</option>
                      <option value="de-DE">Lang: German</option>
                      <option value="pt-BR">Lang: Portuguese</option>
                      <option value="ja-JP">Lang: Japanese</option>
                      <option value="ko-KR">Lang: Korean</option>
                      <option value="zh-CN">Lang: Chinese</option>
                    </select>

                    <select
                      value={seg.voiceOverrideId ?? ''}
                      onChange={(e) => {
                        const val = e.target.value || undefined;
                        setSegments((prev) =>
                          prev.map((item) =>
                            item.id === seg.id
                              ? { ...item, voiceOverrideId: val, cachedAudioId: undefined }
                              : item
                          )
                        );
                      }}
                      aria-label="Dialogue voice override"
                      className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs text-slate-300 max-w-[180px]"
                    >
                      <option value="">Voice: Character default</option>
                      {assignedVoices.slice(0, 40).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.locale})
                        </option>
                      ))}
                    </select>

                    <select
                      value={seg.styleOverrideId ?? ''}
                      onChange={(e) => {
                        const val = e.target.value || undefined;
                        setSegments((prev) =>
                          prev.map((item) =>
                            item.id === seg.id
                              ? { ...item, styleOverrideId: val, cachedAudioId: undefined }
                              : item
                          )
                        );
                      }}
                      aria-label="Line style override"
                      className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs text-slate-300"
                    >
                      <option value="">Style: Character default</option>
                      {DELIVERY_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          {(isGenerating || isReRendering) && (
            <div className="space-y-1.5 pt-2">
              <div className="flex items-center justify-between text-xs text-indigo-300">
                <span>
                  {progressStage ||
                    (isReRendering
                      ? 'Re-merging dialogue segments with updated order & silence gaps...'
                      : 'Synthesizing dialogue clips and mastering story audio...')}
                </span>
                <span className="font-mono-num">{progressPct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={() => void handleGenerateStory(false)}
              disabled={isGenerating || isReRendering}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3.5 text-sm font-semibold text-white hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 min-h-[48px] cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isGenerating ? 'Generating Story...' : 'Generate & Merge Full Story'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleGenerateStory(true)}
              disabled={isGenerating || isReRendering || segments.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs font-semibold text-slate-200 hover:border-indigo-500/50 disabled:opacity-50 min-h-[48px] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isReRendering ? 'animate-spin' : ''}`} />
              <span>Apply Reorder / Pauses</span>
            </button>
          </div>
        </section>
      </div>

      {/* 3. Master Story Audio Studio */}
      <AudioStudioPlayer
        audio={activeAudio}
        fallbackMp3Blob={activeBlob}
        customFileName={customFileName}
        onChangeFileName={setCustomFileName}
        onRegenerate={() => void handleGenerateStory(false)}
        isGenerating={isGenerating || isReRendering}
      />
    </div>
  );
};
