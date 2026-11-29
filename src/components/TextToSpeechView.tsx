import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileUp,
  Info,
  KeyRound,
  Languages,
  Play,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  applyPronunciationDictionary,
  detectTextLanguage,
  splitTextIntoSentences,
} from '../shared/language.ts';
import { PERMANENT_VOICE_PROFILES } from '../shared/permanentVoices.ts';
import { DELIVERY_PRESETS, getDeliveryPresetById } from '../shared/presets.ts';
import type {
  AudioQualityPreset,
  DetectedPhraseSegment,
  GeneratedAudioResult,
  LanguagePreference,
  MultilingualVoiceMap,
  NaturalnessMode,
  PronunciationRule,
  ProsodySettings,
  ProviderCapabilities,
  ProviderId,
  SentenceOverride,
  VoiceInfo,
} from '../shared/types.ts';
import { analyzeTTS, fetchAudioBlob, generateTTSWithProgress, previewTTS } from '../utils/api.ts';
import { speakWithBrowserFallback } from '../utils/audioStorage.ts';
import { AudioStudioPlayer } from './AudioStudioPlayer.tsx';

interface TextToSpeechViewProps {
  providers: ProviderCapabilities[];
  selectedProviderId: ProviderId;
  onSelectProvider: (providerId: ProviderId) => void;
  voices: VoiceInfo[];
  voicesLoading: boolean;
  voicesError: string | null;
  onRefreshVoices: () => void;
  scriptTitle: string;
  setScriptTitle: (v: string) => void;
  scriptText: string;
  setScriptText: (v: string) => void;
  selectedVoiceId: string;
  setSelectedVoiceId: (v: string) => void;
  languagePref: LanguagePreference;
  setLanguagePref: (v: LanguagePreference) => void;
  prosody: ProsodySettings;
  setProsody: React.Dispatch<React.SetStateAction<ProsodySettings>>;
  audioQuality: AudioQualityPreset;
  defaultFilePrefix: string;
  pronunciationRules: PronunciationRule[];
  onOpenPronunciationLab: () => void;
  onOpenSettings: () => void;
  onOpenProviders?: () => void;
  activeAudio: GeneratedAudioResult | null;
  activeBlob?: Blob;
  customFileName: string;
  setCustomFileName: (v: string) => void;
  onAudioGenerated: (result: GeneratedAudioResult, blob: Blob | undefined, fileName: string) => void;
}

const DEFAULT_SAMPLE_SCRIPT =
  'आज मैं तुम्हें एक बहुत ही मजेदार कहानी सुनाने वाला हूँ। এবার বাংলাতেও শুনুন — আজ আমি তোমাদের একটা খুব মজার গল্প শোনাতে চলেছি।\n\nToday, I am going to tell you a very interesting story.';

const TEST_QUICK_PHRASES = [
  {
    label: 'Hindi',
    title: 'Hindi Everyday Story',
    text: 'आज मैं तुम्हें एक बहुत ही मजेदार कहानी सुनाने वाला हूँ।',
    pref: 'hi-IN',
  },
  {
    label: 'Bengali (IN)',
    title: 'Bengali India Story',
    text: 'আজ আমি তোমাদের একটা খুব মজার গল্প শোনাতে চলেছি।',
    pref: 'bn-IN',
  },
  {
    label: 'Bengali (BD)',
    title: 'Bengali Bangladesh',
    text: 'আজকের আবহাওয়াটা অনেক সুন্দর। চলো একটু ঘুরে আসি।',
    pref: 'bn-BD',
  },
  {
    label: 'English',
    title: 'English Story',
    text: 'Today, I am going to tell you a very interesting story.',
    pref: 'en-US',
  },
  {
    label: 'Code-Switch',
    title: 'Hindi + Bengali Code-Switch',
    text: 'आज আমি তোমাকে একটা कहानी सुनाऊँगा।',
    pref: 'multilingual',
  },
];

const EDGE_QUICK_FAVORITES = PERMANENT_VOICE_PROFILES.map((v) => ({
  id: v.id,
  label: v.name,
  meta: `${v.accentLabel || v.languageGroup} · ${v.gender}`,
}));

export const TextToSpeechView: React.FC<TextToSpeechViewProps> = ({
  providers,
  selectedProviderId,
  onSelectProvider,
  voices,
  voicesLoading,
  voicesError,
  onRefreshVoices,
  scriptTitle,
  setScriptTitle,
  scriptText,
  setScriptText,
  selectedVoiceId,
  setSelectedVoiceId,
  languagePref,
  setLanguagePref,
  prosody,
  setProsody,
  audioQuality,
  defaultFilePrefix,
  pronunciationRules,
  onOpenPronunciationLab,
  onOpenSettings,
  onOpenProviders,
  activeAudio,
  activeBlob,
  customFileName,
  setCustomFileName,
  onAudioGenerated,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [voiceFilterLang, setVoiceFilterLang] = useState<
    'all' | 'hindi' | 'bengali' | 'hinglish' | 'english' | 'urdu' | 'arabic' | 'european' | 'asian'
  >('all');
  const [voiceFilterGender, setVoiceFilterGender] = useState<'All' | 'Male' | 'Female'>('All');

  const [multilingualMap, setMultilingualMap] = useState<MultilingualVoiceMap>({
    hindiVoiceId: 'hi-IN-MadhurNeural',
    bengaliVoiceId: 'bn-IN-TanishaaNeural',
    englishVoiceId: 'en-IN-PrabhatNeural',
  });

  const [showSentenceControls, setShowSentenceControls] = useState(false);
  const [sentenceOverrides, setSentenceOverrides] = useState<Record<number, SentenceOverride>>({});

  const [showDetectedSegments, setShowDetectedSegments] = useState(false);
  const [detectedSegments, setDetectedSegments] = useState<DetectedPhraseSegment[] | null>(null);
  const [analyzingSegments, setAnalyzingSegments] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);
  const [genProgressPct, setGenProgressPct] = useState(0);
  const [genStageLabel, setGenStageLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false);
  const [isBrowserSpeaking, setIsBrowserSpeaking] = useState(false);
  const stopBrowserRef = useRef<(() => void) | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const activeProvider = providers.find((p) => p.id === selectedProviderId);
  const activeModel =
    activeProvider?.models.find((m) => m.id === prosody.modelId) ??
    activeProvider?.models[0];

  const charCount = scriptText.length;
  const wordCount = useMemo(() => {
    const trimmed = scriptText.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [scriptText]);

  const detectedLang = useMemo(() => detectTextLanguage(scriptText), [scriptText]);
  const sentences = useMemo(() => splitTextIntoSentences(scriptText), [scriptText]);

  const activeRuleCount = useMemo(
    () => pronunciationRules.filter((r) => r.enabled).length,
    [pronunciationRules]
  );

  // Check if active model supports the detected/forced script
  const modelLanguageWarning = useMemo(() => {
    if (!activeModel) return null;
    const hasBengali = /[\u0980-\u09FF]/.test(scriptText) || languagePref.startsWith('bn');
    const hasUrdu = /[پچژگڑٹڈےہںھ]/.test(scriptText) || languagePref.startsWith('ur');
    if (hasBengali && !activeModel.supportedLanguages.includes('bn')) {
      const altModel = activeProvider?.models.find((m) => m.supportedLanguages.includes('bn'));
      return {
        message: `Model "${activeModel.id}" does not support Bengali (bn).`,
        suggestedModelId: altModel?.id,
      };
    }
    if (hasUrdu && !activeModel.supportedLanguages.includes('ur')) {
      const altModel = activeProvider?.models.find((m) => m.supportedLanguages.includes('ur'));
      return {
        message: `Model "${activeModel.id}" does not support Urdu (ur).`,
        suggestedModelId: altModel?.id,
      };
    }
    return null;
  }, [activeModel, activeProvider, scriptText, languagePref]);

  const visibleEdgeFavorites = useMemo(() => {
    if (selectedProviderId !== 'edge-tts' && selectedProviderId !== 'smart-auto') return [];
    return EDGE_QUICK_FAVORITES;
  }, [selectedProviderId]);

  const filteredVoices = useMemo(() => {
    return voices.filter((v) => {
      const loc = v.locale.toLowerCase();
      const supportsIso = (iso: string) =>
        loc.startsWith(`${iso}-`) ||
        loc === iso ||
        loc === 'multilingual' ||
        Boolean(v.supportedLanguages?.includes(iso));

      if (voiceFilterLang === 'hindi' && !supportsIso('hi')) return false;
      if (voiceFilterLang === 'bengali' && !supportsIso('bn')) return false;
      if (voiceFilterLang === 'hinglish' && loc !== 'en-in' && !supportsIso('hi')) return false;
      if (voiceFilterLang === 'english' && !supportsIso('en')) return false;
      if (voiceFilterLang === 'urdu' && !supportsIso('ur')) return false;
      if (voiceFilterLang === 'arabic' && !supportsIso('ar')) return false;
      if (
        voiceFilterLang === 'european' &&
        !supportsIso('es') &&
        !supportsIso('fr') &&
        !supportsIso('de') &&
        !supportsIso('pt')
      ) {
        return false;
      }
      if (
        voiceFilterLang === 'asian' &&
        !supportsIso('ja') &&
        !supportsIso('ko') &&
        !supportsIso('zh')
      ) {
        return false;
      }
      if (voiceFilterGender !== 'All' && v.gender !== voiceFilterGender) return false;
      return true;
    });
  }, [voices, voiceFilterLang, voiceFilterGender]);

  const hindiVoices = useMemo(() => voices.filter((v) => v.locale.startsWith('hi-')), [voices]);
  const bengaliVoices = useMemo(() => voices.filter((v) => v.locale.startsWith('bn-')), [voices]);
  const englishVoices = useMemo(() => voices.filter((v) => v.locale.startsWith('en-')), [voices]);

  const showMultilingualMixer =
    (selectedProviderId === 'edge-tts' || selectedProviderId === 'smart-auto') &&
    (languagePref === 'multilingual' || (languagePref === 'auto' && detectedLang.isMultilingual));

  const activePreset = getDeliveryPresetById(prosody.presetId);
  const selectedVoiceObj = voices.find((v) => v.id === selectedVoiceId);

  const handleSelectPreset = (presetId: string) => {
    const preset = getDeliveryPresetById(presetId);
    setProsody((prev) => ({
      ...prev,
      presetId,
      pauseMs: preset.pauseMs,
      stylePrompt: preset.geminiStylePrompt,
    }));
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 200 * 1024) {
      setErrorMsg('Imported script file is too large (max 200 KB).');
      return;
    }
    try {
      const content = await file.text();
      setScriptText(content);
      setScriptTitle(file.name.replace(/\.[^.]+$/, ''));
      setSentenceOverrides({});
      setDetectedSegments(null);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Failed to read the selected text file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAnalyzeSegments = async () => {
    if (!scriptText.trim()) return;
    setAnalyzingSegments(true);
    setShowDetectedSegments(true);
    setErrorMsg(null);
    try {
      const res = await analyzeTTS({
        text: scriptText,
        languagePreference: languagePref,
        preferredVoiceId: selectedVoiceId,
        providerId: selectedProviderId,
        sentencePauseMs: prosody.pauseMs,
        breathingPauses: prosody.breathingPauses,
      });
      setDetectedSegments(res.segments);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to analyze script languages.');
    } finally {
      setAnalyzingSegments(false);
    }
  };

  const handlePreviewVoice = async (snippetOverride?: string, voiceOverride?: string) => {
    const chosenVoice = voiceOverride || selectedVoiceId || 'hi-IN-MadhurNeural';

    if (!snippetOverride?.trim() && selectedVoiceObj?.previewUrl && !scriptText.trim()) {
      const el = new Audio(selectedVoiceObj.previewUrl);
      previewAudioRef.current = el;
      setIsPreviewingVoice(true);
      el.onended = () => setIsPreviewingVoice(false);
      el.onerror = () => setIsPreviewingVoice(false);
      await el.play();
      return;
    }

    const defaultByLocale = chosenVoice.startsWith('bn-')
      ? 'নমস্কার, হিউম্যান ভয়েস এআই স্টুডিওতে আপনাকে স্বাগতম।'
      : chosenVoice.startsWith('hi-')
      ? 'नमस्ते, ह्यूमन वॉयस एआई स्टूडियो में आपका स्वागत है।'
      : chosenVoice.startsWith('ur-')
      ? 'آج موسم بہت اچھا ہے۔ چلو باہر گھومنے چلتے ہیں۔'
      : chosenVoice.startsWith('ar-')
      ? 'الطقس جميل اليوم. هيا بنا نخرج في نزهة.'
      : 'Today, I am going to tell you a very interesting story.';

    const textToPreview =
      snippetOverride?.trim() ||
      (scriptText.trim() && !detectedLang.isMultilingual ? scriptText.trim().slice(0, 260) : defaultByLocale);

    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    setErrorMsg(null);
    setIsPreviewingVoice(true);

    try {
      const res = await previewTTS({
        text: textToPreview,
        voiceId: chosenVoice,
        providerId: selectedProviderId,
        modelId: activeModel?.id,
        prosody,
        pronunciationRules,
      });
      const el = new Audio(res.audioUrl);
      previewAudioRef.current = el;
      el.onended = () => setIsPreviewingVoice(false);
      el.onerror = () => {
        setIsPreviewingVoice(false);
        setErrorMsg('Preview playback failed. Check your connection or try Browser Speech Preview.');
      };
      await el.play();
    } catch (err) {
      setIsPreviewingVoice(false);
      setErrorMsg(err instanceof Error ? err.message : 'Preview synthesis failed.');
    }
  };

  const handleBrowserFallback = () => {
    if (isBrowserSpeaking) {
      stopBrowserRef.current?.();
      setIsBrowserSpeaking(false);
      return;
    }

    const text = scriptText.trim();
    if (!text) {
      setErrorMsg('Enter some text before using Browser Speech Preview.');
      return;
    }

    setErrorMsg(null);
    setIsBrowserSpeaking(true);
    const fallbackLang =
      languagePref === 'auto' || languagePref === 'multilingual'
        ? detectedLang.detectedLocale
        : languagePref;

    stopBrowserRef.current = speakWithBrowserFallback(text, {
      lang: fallbackLang,
      rate: prosody.rate,
      pitch: Math.max(0.5, Math.min(1.8, 1 + prosody.pitchHz / 40)),
      volume: Math.max(0.2, Math.min(1, prosody.volumePct / 100)),
      onEnd: () => setIsBrowserSpeaking(false),
      onError: (msg) => {
        setIsBrowserSpeaking(false);
        setErrorMsg(msg);
      },
    });
  };

  const handleGenerate = async () => {
    const trimmed = scriptText.trim();
    if (!trimmed) {
      setErrorMsg('Please enter or import script text before generating voice audio.');
      return;
    }
    if (trimmed.length > 50000) {
      setErrorMsg('Script exceeds the 50,000 character limit. Please shorten or split your script.');
      return;
    }
    const effectiveVoice = selectedVoiceId || 'hi-IN-MadhurNeural';

    setErrorMsg(null);
    setIsGenerating(true);
    setGenProgressPct(4);
    setGenStageLabel(
      `Starting ${activeProvider?.shortName ?? selectedProviderId}${activeModel ? ` (${activeModel.id})` : ''} synthesis...`
    );

    try {
      const overrideList = Object.values(sentenceOverrides).filter(
        (o) =>
          o.rate !== undefined ||
          o.pitchHz !== undefined ||
          o.pauseAfterMs !== undefined ||
          o.presetId !== undefined ||
          o.voiceId !== undefined
      );

      const result = await generateTTSWithProgress(
        {
          title: scriptTitle.trim() || `${detectedLang.label} Narration`,
          text: scriptText,
          voiceId: effectiveVoice,
          providerId: selectedProviderId,
          modelId: activeModel?.id,
          languagePreference: languagePref,
          prosody: {
            ...prosody,
            modelId: activeModel?.id,
          },
          multilingualVoices: showMultilingualMixer ? multilingualMap : undefined,
          sentenceOverrides: overrideList.length > 0 ? overrideList : undefined,
          pronunciationRules,
          manualSegments: detectedSegments ?? undefined,
          audioQuality,
        },
        (job) => {
          setGenProgressPct(job.progressPct);
          setGenStageLabel(
            job.totalChunks > 1 && job.status === 'running'
              ? `${job.stageLabel} (${job.completedChunks}/${job.totalChunks} chunks)`
              : job.stageLabel
          );
        }
      );

      setGenProgressPct(97);
      setGenStageLabel('Caching leveled studio audio...');
      const blob = await fetchAudioBlob(result.audioUrl);
      const rawPrefix = (scriptTitle.trim() || `${defaultFilePrefix}-${detectedLang.label}`)
        .replace(/[^a-zA-Z0-9_\-\u0900-\u097F\u0980-\u09FF\s]+/g, '')
        .trim()
        .replace(/\s+/g, '-');

      setGenProgressPct(100);
      onAudioGenerated(result, blob, rawPrefix || defaultFilePrefix || 'voiceover');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate audio.');
    } finally {
      setIsGenerating(false);
      setGenStageLabel('');
      setTimeout(() => setGenProgressPct(0), 400);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">Text to Speech Studio</h1>
          <p className="mt-1 text-sm text-slate-400">
            Natural Hindi, Bengali &amp; English speech — Primary Gemini Free Tier, Optional Cartesia/Maya 2/Mithi (when configured), and Edge Free Fallback.
          </p>
        </div>
        {onOpenProviders && (
          <button
            type="button"
            onClick={onOpenProviders}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-600/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/25 min-h-[40px] self-start sm:self-auto cursor-pointer"
          >
            <span>Usage &amp; Quotas</span>
          </button>
        )}
      </div>

      {/* Multi-Engine Smart Router Strip */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
            TTS Engine Provider (Smart Free Priority)
          </span>
          {activeProvider?.usage && (
            <span className="text-xs font-mono-num text-indigo-300">
              Usage: {activeProvider.usage.requestsCount} req · {activeProvider.usage.charactersCount.toLocaleString()} chars
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {providers.map((prov) => {
            const selected = prov.id === selectedProviderId;
            return (
              <button
                key={prov.id}
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  onSelectProvider(prov.id);
                }}
                className={`rounded-xl border p-3 text-left transition-colors min-h-[64px] cursor-pointer ${
                  selected
                    ? 'border-indigo-500 bg-indigo-600/20 text-white'
                    : 'border-slate-800 bg-[#0B0E18] text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-semibold truncate">{prov.shortName}</span>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      prov.configured && prov.available ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {prov.configured && prov.available
                      ? `Ready · ${prov.voiceCount}`
                      : prov.configured
                      ? 'Quota / Offline'
                      : 'Not Configured'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-1">
                  {prov.tier === 'smart-router'
                    ? 'Primary Gemini + Auto Free Fallback'
                    : prov.tier === 'optional'
                    ? 'Optional · Needs Valid API Key'
                    : prov.tier === 'self-hosted'
                    ? 'Optional · Needs Server URL'
                    : prov.tier === 'primary'
                    ? 'Primary · Free Quota Guarded'
                    : 'Always-Ready Free Fallback'}
                </div>
              </button>
            );
          })}
        </div>

        {activeProvider?.quotaNote && (
          <p className="text-[11px] text-slate-400 leading-relaxed">{activeProvider.quotaNote}</p>
        )}
        {activeProvider?.voiceLimitNote && (
          <p className="text-[11px] text-indigo-300 leading-relaxed">{activeProvider.voiceLimitNote}</p>
        )}

        {/* Standby / Fallback Info Banner */}
        {activeProvider && !activeProvider.available && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-100">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">
                  {activeProvider.name} {!activeProvider.configured ? 'is not configured.' : 'is on standby.'}{' '}
                </span>
                <span className="text-amber-200/85">
                  {activeProvider.error || 'Generating will automatically route through Primary Gemini / Edge Free Fallback without paid charges.'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenProviders && (
                <button
                  type="button"
                  onClick={onOpenProviders}
                  className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 min-h-[38px] cursor-pointer"
                >
                  Usage &amp; Host Check
                </button>
              )}
              <button
                type="button"
                onClick={onOpenSettings}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-indigo-500/50 min-h-[38px] cursor-pointer"
              >
                Settings
              </button>
            </div>
          </div>
        )}
      </section>

      {(errorMsg || voicesError) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg || voicesError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Script Editor & Sentence Controls */}
        <div className="xl:col-span-7 space-y-5">
          <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-6 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex-1">
                <label htmlFor="tts-project-title" className="sr-only">Script Title</label>
                <input
                  id="tts-project-title"
                  type="text"
                  value={scriptTitle}
                  onChange={(e) => setScriptTitle(e.target.value)}
                  placeholder="Project title (optional)..."
                  className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2 text-sm font-medium text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none min-h-[42px]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.srt"
                  onChange={(e) => void handleImportFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 min-h-[40px] cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Import .txt</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScriptText(DEFAULT_SAMPLE_SCRIPT);
                    setSentenceOverrides({});
                    setDetectedSegments(null);
                    setErrorMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white min-h-[40px] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Sample</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScriptText('');
                    setSentenceOverrides({});
                    setDetectedSegments(null);
                    setErrorMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-400 hover:text-rose-300 min-h-[40px] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {/* Quick Test Phrases */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 mr-1">Test sample:</span>
              {TEST_QUICK_PHRASES.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setScriptText(p.text);
                    setScriptTitle(p.title);
                    setLanguagePref(p.pref);
                    setDetectedSegments(null);
                    setErrorMsg(null);
                  }}
                  className="rounded-lg border border-slate-800 bg-[#0B0E18] px-2.5 py-1 text-[11px] text-slate-300 hover:border-indigo-500/50 hover:text-white cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="tts-script-textarea" className="sr-only">Script Text</label>
              <textarea
                id="tts-script-textarea"
                rows={10}
                value={scriptText}
                onChange={(e) => {
                  setScriptText(e.target.value);
                  setDetectedSegments(null);
                }}
                placeholder="Type or paste Hindi (हिंदी), Bengali (বাংলা), Urdu (اردو), Arabic, English, or mixed multilingual text..."
                className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] p-4 text-sm sm:text-base text-slate-100 leading-relaxed placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none resize-y min-h-[230px]"
              />
            </div>

            {/* Live Script Metrics & Language Mode */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between text-xs text-slate-400 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-num text-slate-300">{charCount.toLocaleString()} / 50,000 chars</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{wordCount.toLocaleString()} words</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{sentences.length} sentences</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenPronunciationLab}
                  className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>{activeRuleCount} dict rule{activeRuleCount === 1 ? '' : 's'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-400">
                  Detected: <strong className="text-indigo-300 font-medium">{detectedLang.label}</strong>
                </span>
                <select
                  value={languagePref}
                  onChange={(e) => {
                    setLanguagePref(e.target.value as LanguagePreference);
                    setDetectedSegments(null);
                  }}
                  aria-label="Language handling preference"
                  className="rounded-lg border border-slate-800 bg-[#0B0E18] px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none min-h-[36px]"
                >
                  <option value="auto">Auto-detect &amp; mix scripts</option>
                  <option value="multilingual">Code-Switch Multilingual</option>
                  <option value="hi-IN">Hindi (hi-IN)</option>
                  <option value="bn-IN">Bengali India (bn-IN)</option>
                  <option value="bn-BD">Bengali Bangladesh (bn-BD)</option>
                  <option value="en-IN">English India / Hinglish (en-IN)</option>
                  <option value="en-US">English US (en-US)</option>
                  <option value="en-GB">English UK (en-GB)</option>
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
              </div>
            </div>

            {/* Model-Language Compatibility Warning */}
            {modelLanguageWarning && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-100">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{modelLanguageWarning.message}</span>
                </div>
                {modelLanguageWarning.suggestedModelId && (
                  <button
                    type="button"
                    onClick={() =>
                      setProsody((p) => ({ ...p, modelId: modelLanguageWarning.suggestedModelId }))
                    }
                    className="shrink-0 rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 cursor-pointer"
                  >
                    Switch to {modelLanguageWarning.suggestedModelId}
                  </button>
                )}
              </div>
            )}

            {/* Inspect & Manually Correct Detected Languages Per Phrase */}
            {scriptText.trim().length > 0 && (
              <div className="pt-2 border-t border-slate-800/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!detectedSegments) {
                        void handleAnalyzeSegments();
                      } else {
                        setShowDetectedSegments((s) => !s);
                      }
                    }}
                    className="flex items-center gap-2 py-1.5 text-xs font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer min-h-[36px]"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>
                      {analyzingSegments
                        ? 'Analyzing phrases...'
                        : detectedSegments
                        ? `Detected Phrase Segments (${detectedSegments.length}) — Click to ${showDetectedSegments ? 'Hide' : 'Inspect / Correct'}`
                        : 'Inspect & Correct Detected Phrase Languages'}
                    </span>
                  </button>

                  {detectedSegments && (
                    <button
                      type="button"
                      onClick={() => setDetectedSegments(null)}
                      className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Reset Auto
                    </button>
                  )}
                </div>

                {showDetectedSegments && detectedSegments && (
                  <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                    {detectedSegments.map((seg, sIdx) => (
                      <div
                        key={seg.index}
                        className="rounded-xl border border-slate-800 bg-[#0B0E18] p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-slate-100 leading-relaxed">{seg.text}</div>
                          {activeRuleCount > 0 && (
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              Spoken: {applyPronunciationDictionary(seg.text, pronunciationRules, seg.overrideLocale || seg.detectedLocale)}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <select
                            value={seg.overrideLocale || seg.detectedLocale}
                            onChange={(e) => {
                              const nextLoc = e.target.value;
                              setDetectedSegments((prev) =>
                                prev
                                  ? prev.map((item, idx) =>
                                      idx === sIdx
                                        ? { ...item, overrideLocale: nextLoc, overrideVoiceId: undefined }
                                        : item
                                    )
                                  : prev
                              );
                            }}
                            aria-label={`Language override for phrase ${sIdx + 1}`}
                            className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-[11px] text-slate-200"
                          >
                            <option value="hi-IN">Hindi (hi-IN)</option>
                            <option value="bn-IN">Bengali IN (bn-IN)</option>
                            <option value="bn-BD">Bengali BD (bn-BD)</option>
                            <option value="en-US">English US</option>
                            <option value="en-IN">Hinglish (en-IN)</option>
                            <option value="ur-PK">Urdu (ur-PK)</option>
                            <option value="ar-SA">Arabic (ar-SA)</option>
                            <option value="es-ES">Spanish</option>
                            <option value="fr-FR">French</option>
                            <option value="de-DE">German</option>
                            <option value="pt-BR">Portuguese</option>
                            <option value="ja-JP">Japanese</option>
                            <option value="ko-KR">Korean</option>
                            <option value="zh-CN">Chinese</option>
                          </select>

                          <select
                            value={seg.overrideVoiceId ?? ''}
                            onChange={(e) => {
                              const nextVoice = e.target.value || undefined;
                              setDetectedSegments((prev) =>
                                prev
                                  ? prev.map((item, idx) =>
                                      idx === sIdx ? { ...item, overrideVoiceId: nextVoice } : item
                                    )
                                  : prev
                              );
                            }}
                            aria-label={`Voice override for phrase ${sIdx + 1}`}
                            className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-[11px] text-slate-200 max-w-[140px]"
                          >
                            <option value="">Auto / Active Voice</option>
                            {voices
                              .filter(
                                (v) =>
                                  v.locale.startsWith((seg.overrideLocale || seg.detectedLocale).split('-')[0]) ||
                                  v.locale === 'multilingual' ||
                                  v.isMultilingualModel
                              )
                              .slice(0, 40)
                              .map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name} ({v.locale})
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Sentence-Level Voice Delivery Overrides */}
            {sentences.length > 0 && (
              <div className="pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setShowSentenceControls((s) => !s)}
                  className="w-full flex items-center justify-between py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer min-h-[40px]"
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Sentence-Level Voice &amp; Pacing Overrides ({sentences.length} sentences)</span>
                  </span>
                  {showSentenceControls ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>

                {showSentenceControls && (
                  <div className="mt-2 space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                    {sentences.map((sText, idx) => {
                      const ov = sentenceOverrides[idx] ?? { index: idx, text: sText };
                      const sentLang = detectTextLanguage(sText);
                      return (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs text-slate-200 leading-relaxed">
                              <span className="font-mono-num text-indigo-400 mr-1.5">#{idx + 1}</span>
                              <span className="text-[11px] text-slate-400 mr-1.5">[{sentLang.label}]</span>
                              {sText}
                            </p>
                            <button
                              type="button"
                              onClick={() => void handlePreviewVoice(sText, ov.voiceId)}
                              className="shrink-0 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-indigo-300 hover:bg-slate-800 min-h-[30px] cursor-pointer"
                            >
                              Preview
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                            <select
                              value={ov.voiceId ?? ''}
                              onChange={(e) => {
                                const val = e.target.value || undefined;
                                setSentenceOverrides((prev) => ({
                                  ...prev,
                                  [idx]: { ...ov, index: idx, text: sText, voiceId: val },
                                }));
                              }}
                              aria-label={`Voice override for sentence ${idx + 1}`}
                              className="rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs text-slate-200"
                            >
                              <option value="">Default Voice</option>
                              {voices.slice(0, 40).map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name} ({v.locale})
                                </option>
                              ))}
                            </select>

                            {activeProvider?.supportsSpeed && (
                              <label className="flex items-center justify-between gap-2 text-slate-400">
                                <span>Rate</span>
                                <input
                                  type="number"
                                  min={0.65}
                                  max={1.5}
                                  step={0.05}
                                  placeholder={String(prosody.rate)}
                                  value={ov.rate ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value ? Number(e.target.value) : undefined;
                                    setSentenceOverrides((prev) => ({
                                      ...prev,
                                      [idx]: { ...ov, index: idx, text: sText, rate: val },
                                    }));
                                  }}
                                  className="w-16 rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs font-mono-num text-white min-h-[36px]"
                                />
                              </label>
                            )}

                            {activeProvider?.supportsPitch && (
                              <label className="flex items-center justify-between gap-2 text-slate-400">
                                <span>Pitch</span>
                                <input
                                  type="number"
                                  min={-25}
                                  max={25}
                                  step={1}
                                  placeholder={String(prosody.pitchHz)}
                                  value={ov.pitchHz ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value !== '' ? Number(e.target.value) : undefined;
                                    setSentenceOverrides((prev) => ({
                                      ...prev,
                                      [idx]: { ...ov, index: idx, text: sText, pitchHz: val },
                                    }));
                                  }}
                                  className="w-16 rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs font-mono-num text-white"
                                />
                              </label>
                            )}

                            <label className="flex items-center justify-between gap-2 text-slate-400">
                              <span>Pause</span>
                              <input
                                type="number"
                                min={0}
                                max={2500}
                                step={50}
                                placeholder={String(prosody.pauseMs)}
                                value={ov.pauseAfterMs ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value !== '' ? Number(e.target.value) : undefined;
                                  setSentenceOverrides((prev) => ({
                                    ...prev,
                                    [idx]: { ...ov, index: idx, text: sText, pauseAfterMs: val },
                                  }));
                                }}
                                className="w-16 rounded-lg border border-slate-800 bg-[#111524] px-2 py-1 text-xs font-mono-num text-white"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Primary Generate Voice CTA & Offline Fallback */}
            <div className="pt-2 space-y-3">
              {isGenerating && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-indigo-300">
                    <span>{genStageLabel}</span>
                    <span className="font-mono-num">{genProgressPct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-200"
                      style={{ width: `${genProgressPct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={isGenerating}
                  className="flex-1 inline-flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3.5 text-sm sm:text-base font-semibold text-white shadow-lg shadow-indigo-950/40 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 active:scale-[0.99] transition-all min-h-[50px] cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {isGenerating
                      ? `Generating (${activeProvider?.shortName ?? selectedProviderId})...`
                      : `Generate Voice · ${activeProvider?.shortName ?? selectedProviderId}`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleBrowserFallback}
                  title="Browser SpeechSynthesis offline fallback (live playback only, no MP3 export)"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs font-medium text-slate-200 hover:border-slate-600 min-h-[50px] cursor-pointer"
                >
                  {isBrowserSpeaking ? <Square className="w-3.5 h-3.5 text-amber-400" /> : <Volume2 className="w-4 h-4 text-slate-400" />}
                  <span>{isBrowserSpeaking ? 'Stop Browser Voice' : 'Browser Preview (Offline)'}</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Selected neural engine runs strictly via its official API and exports 44.1kHz leveled MP3 &amp; PCM WAV. Browser Preview is an offline live-only fallback.
              </p>
            </div>
          </section>

          {/* Audio Studio Player */}
          <AudioStudioPlayer
            audio={activeAudio}
            fallbackMp3Blob={activeBlob}
            customFileName={customFileName}
            onChangeFileName={setCustomFileName}
            onRegenerate={() => void handleGenerate()}
            isGenerating={isGenerating}
          />
        </div>

        {/* Right: Model, Voice Selection & Provider Controls */}
        <div className="xl:col-span-5 space-y-5">
          {/* Model & Voice Selection Panel */}
          <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white font-display">
                Model &amp; Voice Selection
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onRefreshVoices}
                  disabled={voicesLoading}
                  aria-label="Refresh provider voices"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white min-h-[36px] min-w-[36px] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${voicesLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => void handlePreviewVoice()}
                  disabled={isPreviewingVoice || !selectedVoiceId}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/25 disabled:opacity-50 min-h-[36px] cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isPreviewingVoice ? 'Playing...' : 'Preview Voice'}</span>
                </button>
              </div>
            </div>

            {/* Model Selector */}
            {activeProvider && activeProvider.models.length > 0 && (
              <div className="space-y-1.5">
                <label htmlFor="tts-model-select" className="block text-xs font-medium text-slate-400">
                  Provider Model ({activeProvider.shortName})
                </label>
                <select
                  id="tts-model-select"
                  value={activeModel?.id ?? ''}
                  onChange={(e) => setProsody((p) => ({ ...p, modelId: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-xs font-medium text-slate-100 focus:border-indigo-500 focus:outline-none min-h-[42px]"
                >
                  {activeProvider.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                {activeModel && (
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {activeModel.description}
                  </p>
                )}
              </div>
            )}

            {/* Quick Voice Favorites (Edge Free Fallback) */}
            {visibleEdgeFavorites.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {visibleEdgeFavorites.map((fav) => {
                  const selected = selectedVoiceId === fav.id;
                  return (
                    <button
                      key={fav.id}
                      type="button"
                      onClick={() => setSelectedVoiceId(fav.id)}
                      className={`rounded-xl border p-2.5 text-left transition-colors min-h-[54px] cursor-pointer ${
                        selected
                          ? 'border-indigo-500 bg-indigo-600/20 text-white'
                          : 'border-slate-800 bg-[#0B0E18] text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{fav.label}</div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">{fav.meta}</div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Multilingual Voice Assignment (Active on Edge Free Fallback when mixing scripts) */}
            {showMultilingualMixer && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-200">
                  <Languages className="w-4 h-4 text-indigo-400" />
                  <span>Edge Multilingual Voice Assignment</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Bengali text routes to a Bengali voice, Hindi to a Hindi voice, and English to an English voice automatically.
                </p>

                <div className="space-y-2 text-xs">
                  <label className="block">
                    <span className="text-slate-400 block mb-1">Hindi Voice (hi-IN)</span>
                    <select
                      value={multilingualMap.hindiVoiceId}
                      onChange={(e) => setMultilingualMap((m) => ({ ...m, hindiVoiceId: e.target.value }))}
                      className="w-full rounded-lg border border-slate-800 bg-[#0B0E18] px-2.5 py-1.5 text-slate-100"
                    >
                      {hindiVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.locale} · {v.gender})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-slate-400 block mb-1">Bengali Voice (bn-IN / bn-BD)</span>
                    <select
                      value={multilingualMap.bengaliVoiceId}
                      onChange={(e) => setMultilingualMap((m) => ({ ...m, bengaliVoiceId: e.target.value }))}
                      className="w-full rounded-lg border border-slate-800 bg-[#0B0E18] px-2.5 py-1.5 text-slate-100"
                    >
                      {bengaliVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.locale} · {v.gender})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-slate-400 block mb-1">English / Hinglish Voice</span>
                    <select
                      value={multilingualMap.englishVoiceId}
                      onChange={(e) => setMultilingualMap((m) => ({ ...m, englishVoiceId: e.target.value }))}
                      className="w-full rounded-lg border border-slate-800 bg-[#0B0E18] px-2.5 py-1.5 text-slate-100"
                    >
                      {englishVoices.slice(0, 30).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.locale} · {v.gender})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {/* Full Voice Filter & Dropdown */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={voiceFilterLang}
                  onChange={(e) => setVoiceFilterLang(e.target.value as typeof voiceFilterLang)}
                  aria-label="Filter voices by language"
                  className="rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none min-h-[40px]"
                >
                  <option value="all">All Languages ({voices.length})</option>
                  <option value="hindi">Hindi (hi)</option>
                  <option value="bengali">Bengali (bn)</option>
                  <option value="hinglish">Hinglish (en-IN / hi)</option>
                  <option value="english">English (en)</option>
                  <option value="urdu">Urdu (ur)</option>
                  <option value="arabic">Arabic (ar)</option>
                  <option value="european">Spanish / French / German / PT</option>
                  <option value="asian">Japanese / Korean / Chinese</option>
                </select>

                <select
                  value={voiceFilterGender}
                  onChange={(e) => setVoiceFilterGender(e.target.value as 'All' | 'Male' | 'Female')}
                  aria-label="Filter voices by gender"
                  className="rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none min-h-[40px]"
                >
                  <option value="All">All Genders</option>
                  <option value="Male">Male Voices</option>
                  <option value="Female">Female Voices</option>
                </select>
              </div>

              <div>
                <label htmlFor="tts-all-voices-select" className="block text-xs text-slate-400 mb-1">
                  {activeProvider?.shortName ?? 'Provider'} Voices ({filteredVoices.length})
                </label>
                <select
                  id="tts-all-voices-select"
                  value={selectedVoiceId}
                  onChange={(e) => setSelectedVoiceId(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none min-h-[44px]"
                >
                  {filteredVoices.length === 0 ? (
                    <option value="">
                      {activeProvider && !activeProvider.configured
                        ? `${activeProvider.shortName} unavailable`
                        : voicesLoading
                        ? 'Loading voices...'
                        : 'No matching voices found'}
                    </option>
                  ) : (
                    filteredVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.locale} · {v.gender}{v.accentLabel ? ` · ${v.accentLabel}` : ''})
                      </option>
                    ))
                  )}
                </select>
                {selectedVoiceObj?.description && (
                  <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">
                    {selectedVoiceObj.description}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Voice Styles & Dynamic Provider Controls */}
          <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white font-display">
                Voice Styles &amp; {activeProvider?.shortName ?? 'Provider'} Controls
              </h2>
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-slate-800 bg-[#0B0E18] p-3 text-xs text-slate-300 leading-relaxed">
                <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  {selectedProviderId === 'smart-auto'
                    ? 'Smart Free Router applies natural style cues, breathing pauses, and automatic fallback across Cartesia, Maya 2, Mithi, Gemini, and Edge.'
                    : selectedProviderId === 'gemini-tts' || selectedProviderId === 'maya2-native'
                    ? 'Delivery styles send natural style/emotion prompts to the neural engine alongside pitch-preserving speed calibration.'
                    : selectedProviderId === 'cartesia-sonic'
                    ? 'Cartesia Sonic 3.6 applies native emotion/speed controls within your free monthly credits.'
                    : 'Edge Neural & Mithi Flash apply natural sentence rhythm, breathing pauses, and studio audio mastering.'}
                </span>
              </div>
            </div>

            {/* Voice Style & Delivery Mood Select */}
            <div className="space-y-2">
              <label htmlFor="tts-preset-select" className="block text-xs font-medium text-slate-400">
                Voice Style &amp; Delivery Preset
              </label>
              <select
                id="tts-preset-select"
                value={prosody.presetId}
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none min-h-[44px]"
              >
                <optgroup label="Voice Styles">
                  {DELIVERY_PRESETS.filter((p) => p.category === 'Voice Style').map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Delivery Moods">
                  {DELIVERY_PRESETS.filter((p) => p.category === 'Delivery Mood').map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              </select>
              <p className="text-xs text-indigo-300">{activePreset.approximationNote}</p>
            </div>

            {/* Style Prompt (Smart Auto / Gemini / Maya 2 / Cartesia) */}
            {(selectedProviderId === 'smart-auto' ||
              selectedProviderId === 'gemini-tts' ||
              selectedProviderId === 'maya2-native' ||
              selectedProviderId === 'cartesia-sonic') && (
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <label htmlFor="gemini-style-prompt" className="block text-xs font-medium text-slate-300">
                  Expressive Style &amp; Acting Direction
                </label>
                <textarea
                  id="gemini-style-prompt"
                  rows={2}
                  value={prosody.stylePrompt ?? activePreset.geminiStylePrompt}
                  onChange={(e) => setProsody((p) => ({ ...p, stylePrompt: e.target.value }))}
                  placeholder="Describe delivery tone, emotion, or narrator persona..."
                  className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] p-3 text-sm sm:text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            {/* Naturalness & Breathing Pauses */}
            {(selectedProviderId === 'edge-tts' || selectedProviderId === 'smart-auto') && (
              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <div>
                  <span className="block text-xs font-medium text-slate-400 mb-1.5">
                    Naturalness &amp; Rhythm Calibration
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0B0E18] border border-slate-800">
                    {([
                      { id: 'standard', label: 'Standard' },
                      { id: 'conversational', label: 'Conversational' },
                      { id: 'expressive', label: 'Story Rhythm' },
                    ] as Array<{ id: NaturalnessMode; label: string }>).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setProsody((p) => ({ ...p, naturalness: mode.id }))}
                        className={`px-2 py-2 rounded-lg text-xs font-medium transition-colors min-h-[40px] cursor-pointer ${
                          (prosody.naturalness ?? 'conversational') === mode.id
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-xs text-slate-200 cursor-pointer min-h-[44px]">
                  <span>Breathing-like pauses after commas, full stops &amp; paragraphs</span>
                  <input
                    type="checkbox"
                    checked={prosody.breathingPauses !== false}
                    onChange={(e) => setProsody((p) => ({ ...p, breathingPauses: e.target.checked }))}
                    className="h-4 w-4 accent-indigo-500"
                  />
                </label>
              </div>
            )}

            {/* Supported Sliders: Speed, Pitch (Edge only), Volume, Sentence Pause */}
            <div className="space-y-4 pt-2 border-t border-slate-800/80">
              {activeProvider?.supportsSpeed !== false && (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-slate-300">
                      Speaking Speed {selectedProviderId === 'gemini-tts' ? '(Pitch-Preserving FFmpeg)' : ''}
                    </span>
                    <span className="font-mono-num text-indigo-300">{prosody.rate.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.65}
                    max={1.5}
                    step={0.05}
                    value={Math.max(0.65, Math.min(1.5, prosody.rate))}
                    onChange={(e) => setProsody((p) => ({ ...p, rate: Number(e.target.value) }))}
                    className="studio-slider w-full"
                  />
                </div>
              )}

              {activeProvider?.supportsPitch && (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-slate-300">Pitch Offset</span>
                    <span className="font-mono-num text-indigo-300">
                      {prosody.pitchHz >= 0 ? `+${prosody.pitchHz}` : prosody.pitchHz} Hz
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={prosody.pitchHz}
                    onChange={(e) => setProsody((p) => ({ ...p, pitchHz: Number(e.target.value) }))}
                    className="studio-slider w-full"
                  />
                </div>
              )}

              {activeProvider?.supportsVolume && (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-slate-300">Output Gain / Volume</span>
                    <span className="font-mono-num text-indigo-300">{prosody.volumePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={150}
                    step={5}
                    value={prosody.volumePct}
                    onChange={(e) => setProsody((p) => ({ ...p, volumePct: Number(e.target.value) }))}
                    className="studio-slider w-full"
                  />
                </div>
              )}

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-300">Sentence Pause Duration</span>
                  <span className="font-mono-num text-indigo-300">{prosody.pauseMs} ms</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2000}
                  step={50}
                  value={prosody.pauseMs}
                  onChange={(e) => setProsody((p) => ({ ...p, pauseMs: Number(e.target.value) }))}
                  className="studio-slider w-full"
                />
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
