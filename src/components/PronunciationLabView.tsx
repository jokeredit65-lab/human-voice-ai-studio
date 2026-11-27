import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Download,
  FlaskConical,
  Languages,
  Play,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import {
  applyPronunciationDictionary,
  detectTextLanguage,
  getLanguageDisplayName,
} from '../shared/language.ts';
import { PRONUNCIATION_SAMPLES } from '../shared/presets.ts';
import type {
  DetectedPhraseSegment,
  PronunciationRule,
  ProviderCapabilities,
  ProviderId,
  TTSCompareResultItem,
  VoiceInfo,
} from '../shared/types.ts';
import { analyzeTTS, compareVoicesTTS } from '../utils/api.ts';

interface PronunciationLabViewProps {
  providers: ProviderCapabilities[];
  selectedProviderId: ProviderId;
  onSelectProvider: (providerId: ProviderId) => void;
  voices: VoiceInfo[];
  voicesLoading: boolean;
  voicesError: string | null;
  pronunciationRules: PronunciationRule[];
  setPronunciationRules: React.Dispatch<React.SetStateAction<PronunciationRule[]>>;
  onUseInTTS?: (text: string, voiceId: string, locale: string) => void;
}

const SCOPE_OPTIONS = [
  { value: 'all', label: 'All Languages' },
  { value: 'hi', label: 'Hindi (hi)' },
  { value: 'bn', label: 'Bengali (bn)' },
  { value: 'en', label: 'English / Hinglish (en)' },
  { value: 'ur', label: 'Urdu (ur)' },
  { value: 'ar', label: 'Arabic (ar)' },
  { value: 'es', label: 'Spanish (es)' },
  { value: 'fr', label: 'French (fr)' },
  { value: 'de', label: 'German (de)' },
  { value: 'pt', label: 'Portuguese (pt)' },
  { value: 'ja', label: 'Japanese (ja)' },
  { value: 'ko', label: 'Korean (ko)' },
  { value: 'zh', label: 'Chinese (zh)' },
];

export const PronunciationLabView: React.FC<PronunciationLabViewProps> = ({
  providers,
  selectedProviderId,
  onSelectProvider,
  voices,
  voicesError,
  pronunciationRules,
  setPronunciationRules,
  onUseInTTS,
}) => {
  const activeProvider = providers.find((p) => p.id === selectedProviderId);
  const [selectedModelId, setSelectedModelId] = useState<string>(
    activeProvider?.models?.[0]?.id ?? ''
  );

  const [testText, setTestText] = useState(PRONUNCIATION_SAMPLES[0].text);
  const [selectedLocale, setSelectedLocale] = useState<string>('auto');
  const [selectedVoiceIds, setSelectedVoiceIds] = useState<string[]>([]);
  const [voiceSearch, setVoiceSearch] = useState('');

  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<{
    detectedLabel: string;
    detectedLocale: string;
    confidence: string;
    method: string;
    reason: string;
    segments: DetectedPhraseSegment[];
  } | null>(null);

  const [comparing, setComparing] = useState(false);
  const [comparisons, setComparisons] = useState<TTSCompareResultItem[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Dictionary rule builder state
  const [newTerm, setNewTerm] = useState('');
  const [newSpokenAs, setNewSpokenAs] = useState('');
  const [newScope, setNewScope] = useState('all');
  const [newWholeWord, setNewWholeWord] = useState(true);
  const [newCaseSensitive, setNewCaseSensitive] = useState(false);

  useEffect(() => {
    setSelectedModelId(activeProvider?.models?.[0]?.id ?? '');
  }, [selectedProviderId, activeProvider]);

  useEffect(() => {
    if (voices.length === 0) {
      setSelectedVoiceIds([]);
      return;
    }
    setSelectedVoiceIds((prev) => {
      const valid = prev.filter((id) => voices.some((v) => v.id === id));
      if (valid.length > 0) return valid;
      if (selectedProviderId === 'edge-tts') {
        const hi = voices.filter((v) => v.locale === 'hi-IN').slice(0, 2).map((v) => v.id);
        return hi.length > 0 ? hi : [voices[0].id];
      }
      return voices.slice(0, 2).map((v) => v.id);
    });
  }, [voices, selectedProviderId]);

  const liveDetected = useMemo(() => detectTextLanguage(testText), [testText]);
  const activeLocale =
    selectedLocale === 'auto' ? liveDetected.detectedLocale : selectedLocale;

  const dictionaryPreview = useMemo(
    () => applyPronunciationDictionary(testText, pronunciationRules, activeLocale),
    [testText, pronunciationRules, activeLocale]
  );
  const hasDictionaryDelta =
    dictionaryPreview.trim() !== testText.trim() && testText.trim().length > 0;

  const candidateVoices = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    const prefix = activeLocale.split('-')[0].toLowerCase();
    const native = voices.filter(
      (v) =>
        v.locale.toLowerCase().startsWith(`${prefix}-`) ||
        v.locale === 'multilingual' ||
        v.supportedLanguages?.includes(prefix)
    );
    const pool = q ? voices : native.length > 0 ? native : voices.slice(0, 40);
    return pool
      .filter((v) => {
        if (!q) return true;
        const hay = `${v.name} ${v.shortName} ${v.locale} ${v.languageGroup}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 24);
  }, [voices, activeLocale, voiceSearch]);

  const handleLoadSample = (sample: (typeof PRONUNCIATION_SAMPLES)[number]) => {
    setTestText(sample.text);
    setSelectedLocale(sample.locale);
    setComparisons([]);
    setAnalysisResult(null);
    setErrorMsg(null);

    if (selectedProviderId === 'edge-tts') {
      const targetLoc = sample.locale === 'auto' ? detectTextLanguage(sample.text).detectedLocale : sample.locale;
      const prefix = targetLoc.split('-')[0].toLowerCase();
      const matching = voices.filter((v) => v.locale.toLowerCase() === targetLoc.toLowerCase());
      const family = matching.length >= 2 ? matching : voices.filter((v) => v.locale.toLowerCase().startsWith(`${prefix}-`));
      if (family.length > 0) {
        setSelectedVoiceIds(family.slice(0, 3).map((v) => v.id));
      }
    }
  };

  const toggleVoiceSelection = (voiceId: string) => {
    setSelectedVoiceIds((prev) => {
      if (prev.includes(voiceId)) {
        return prev.length > 1 ? prev.filter((id) => id !== voiceId) : prev;
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), voiceId];
      }
      return [...prev, voiceId];
    });
  };

  const handleAnalyze = async () => {
    if (!testText.trim()) {
      setErrorMsg('Enter text before running language analysis.');
      return;
    }
    setErrorMsg(null);
    setAnalysisLoading(true);
    try {
      const res = await analyzeTTS({
        text: testText,
        languagePreference: selectedLocale,
        providerId: selectedProviderId,
        preferredVoiceId: selectedVoiceIds[0],
      });
      setAnalysisResult({
        detectedLabel: res.detected.label,
        detectedLocale: res.detected.detectedLocale,
        confidence: res.detected.confidence,
        method: res.detected.method,
        reason: res.detected.reason,
        segments: res.segments,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Language analysis failed.');
    } finally {
      setAnalysisLoading(false);
    }
  };

  const handleCompareVoices = async () => {
    if (!testText.trim()) {
      setErrorMsg('Enter a test sentence before comparing voices.');
      return;
    }
    if (selectedVoiceIds.length === 0) {
      setErrorMsg('Select at least 1 voice to test.');
      return;
    }

    setErrorMsg(null);
    setComparing(true);
    try {
      const res = await compareVoicesTTS({
        text: testText,
        voiceIds: selectedVoiceIds,
        providerId: selectedProviderId,
        modelId: selectedModelId || undefined,
        prosody: {
          rate: 1.0,
          pitchHz: 0,
          volumePct: 100,
          pauseMs: 280,
          presetId: 'natural-conversation',
          naturalness: 'conversational',
          breathingPauses: true,
        },
        pronunciationRules,
      });
      setComparisons(res.comparisons);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Side-by-side voice comparison failed.');
    } finally {
      setComparing(false);
    }
  };

  const handlePlayComparison = async (item: TTSCompareResultItem) => {
    if (playingId === item.audio.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) audioRef.current.pause();
    const el = new Audio(item.audio.audioUrl);
    audioRef.current = el;
    setPlayingId(item.audio.id);
    el.onended = () => setPlayingId(null);
    el.onerror = () => {
      setPlayingId(null);
      setErrorMsg(`Failed to play sample for ${item.voiceName}.`);
    };
    await el.play();
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const term = newTerm.trim();
    const spokenAs = newSpokenAs.trim();
    if (!term || !spokenAs) {
      setErrorMsg('Provide both the original word/phrase and its spoken pronunciation.');
      return;
    }
    const rule: PronunciationRule = {
      id: `rule-${Date.now()}`,
      term,
      spokenAs,
      languageLocale: newScope,
      matchWholeWord: newWholeWord,
      caseSensitive: newCaseSensitive,
      enabled: true,
    };
    setPronunciationRules((prev) => [rule, ...prev]);
    setNewTerm('');
    setNewSpokenAs('');
    setErrorMsg(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">
            Pronunciation Testing &amp; Custom Dictionary
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Test native Hindi, Bengali, English, Urdu, and multilingual pronunciation across Google Gemini Neural TTS and Edge Free Fallback side-by-side.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedProviderId}
            onChange={(e) => onSelectProvider(e.target.value as ProviderId)}
            aria-label="Pronunciation Lab provider"
            className="rounded-xl border border-slate-800 bg-[#111524] px-3 py-2 text-xs font-semibold text-white min-h-[44px]"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.shortName} {p.configured ? '' : '(Unavailable)'}
              </option>
            ))}
          </select>

          {activeProvider && activeProvider.models.length > 0 && (
            <select
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
              aria-label="Pronunciation Lab model"
              className="rounded-xl border border-slate-800 bg-[#111524] px-3 py-2 text-xs text-slate-200 min-h-[40px]"
            >
              {activeProvider.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {(errorMsg || voicesError) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg || voicesError}</span>
        </div>
      )}

      {/* Sample Sentence Quick Selector */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <FlaskConical className="w-4 h-4 text-indigo-400" />
          <span>Native Pronunciation Test Sentences (Click to Load)</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {PRONUNCIATION_SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleLoadSample(s)}
              className="rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/60 hover:text-white transition-colors min-h-[36px] cursor-pointer"
            >
              {s.label}
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Test Bench & Voice Comparison */}
        <div className="xl:col-span-7 space-y-5">
          <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h2 className="text-base font-semibold text-white font-display">
                Sentence Input &amp; Language Identification
              </h2>
              <select
                value={selectedLocale}
                onChange={(e) => setSelectedLocale(e.target.value)}
                aria-label="Test language locale"
                className="rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-xs text-slate-200 min-h-[38px]"
              >
                <option value="auto">Auto-detect ({liveDetected.label})</option>
                <option value="hi-IN">Hindi (hi-IN)</option>
                <option value="bn-IN">Bengali India (bn-IN)</option>
                <option value="bn-BD">Bengali Bangladesh (bn-BD)</option>
                <option value="en-US">English US (en-US)</option>
                <option value="en-GB">English UK (en-GB)</option>
                <option value="en-IN">English India / Hinglish (en-IN)</option>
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

            <textarea
              rows={4}
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              placeholder="Enter any sentence in Hindi, Bengali, English, Urdu, Arabic, or mixed languages..."
              className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] p-4 text-sm sm:text-base text-slate-100 leading-relaxed focus:border-indigo-500 focus:outline-none"
            />

            <div className="rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                Detected: <strong className="text-indigo-300">{liveDetected.label}</strong> ({liveDetected.detectedLocale}) · {liveDetected.method}
              </span>
              <span className="text-slate-400">{liveDetected.reason}</span>
            </div>

            {hasDictionaryDelta && (
              <div className="rounded-xl border border-indigo-500/35 bg-indigo-950/20 px-3.5 py-2.5 text-xs space-y-1">
                <div className="font-semibold text-indigo-300">
                  Synthesis-Time Dictionary Output (Original text above remains untouched):
                </div>
                <div className="text-slate-200">{dictionaryPreview}</div>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => void handleAnalyze()}
                disabled={analysisLoading}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-100 hover:border-indigo-500/60 min-h-[42px] cursor-pointer"
              >
                <Languages className="w-4 h-4 text-indigo-400" />
                <span>{analysisLoading ? 'Analyzing...' : 'Inspect Script & Phrase Segments'}</span>
              </button>

              {onUseInTTS && (
                <button
                  type="button"
                  onClick={() => onUseInTTS(testText, selectedVoiceIds[0] ?? '', selectedLocale)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-violet-500/60 min-h-[42px] cursor-pointer"
                >
                  <span>Open in Full TTS Studio</span>
                </button>
              )}
            </div>

            {analysisResult && (
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-white">
                  Segmented Language Plan ({analysisResult.segments.length} phrase{analysisResult.segments.length === 1 ? '' : 's'})
                </div>
                <div className="space-y-1.5">
                  {analysisResult.segments.map((seg) => (
                    <div
                      key={seg.index}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#111524] px-3 py-2 text-xs"
                    >
                      <span className="text-slate-100">{seg.text}</span>
                      <span className="text-indigo-300 shrink-0 font-mono-num">
                        {seg.languageName} ({seg.detectedLocale}) → {seg.overrideVoiceId ?? 'Auto'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Voice Selection & Side-by-Side Comparison */}
          <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-white font-display">
                  Compare {activeProvider?.shortName} Voices Side-by-Side ({selectedVoiceIds.length}/4 selected)
                </h2>
                <p className="text-xs text-slate-400">
                  Pick up to 4 voices for {getLanguageDisplayName(activeLocale)} and listen side-by-side.
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={voiceSearch}
                  onChange={(e) => setVoiceSearch(e.target.value)}
                  placeholder="Filter voices..."
                  className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] pl-8 pr-3 py-2 text-xs text-slate-100 min-h-[38px]"
                />
              </div>
            </div>

            {candidateVoices.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 text-xs text-slate-400">
                {activeProvider && !activeProvider.configured
                  ? `${activeProvider.shortName} is currently unavailable. Switch provider above to Edge Free Fallback.`
                  : 'No voices loaded for the current filter.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[240px] overflow-y-auto pr-1">
                {candidateVoices.map((v) => {
                  const picked = selectedVoiceIds.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => toggleVoiceSelection(v.id)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors min-h-[46px] cursor-pointer ${
                        picked
                          ? 'border-indigo-500 bg-indigo-600/20 text-white'
                          : 'border-slate-800 bg-[#0B0E18] text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{v.name}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {v.locale} · {v.gender}
                        </div>
                      </div>
                      {picked && <Check className="w-4 h-4 text-indigo-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleCompareVoices()}
              disabled={comparing || selectedVoiceIds.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 min-h-[48px] cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {comparing
                  ? `Synthesizing ${selectedVoiceIds.length} Voice Samples...`
                  : `Generate & Compare ${selectedVoiceIds.length} Voice Sample${selectedVoiceIds.length === 1 ? '' : 's'}`}
              </span>
            </button>

            {comparisons.length > 0 && (
              <div className="space-y-2.5 pt-2">
                {comparisons.map((item) => {
                  const isPlaying = playingId === item.audio.id;
                  return (
                    <div
                      key={item.audio.id}
                      className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {item.voiceName}
                        </div>
                        <div className="text-xs text-slate-400 font-mono-num">
                          {item.audio.providerId} · {item.locale} · {item.gender} · {item.audio.durationSec.toFixed(1)}s
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handlePlayComparison(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600/20 border border-indigo-500/40 px-3.5 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/30 min-h-[40px] cursor-pointer"
                        >
                          {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{isPlaying ? 'Stop' : 'Play'}</span>
                        </button>
                        <a
                          href={item.audio.mp3Url}
                          download
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 min-h-[40px]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>MP3</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Custom Pronunciation Dictionary */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-violet-400" />
            <div>
              <h2 className="text-base font-semibold text-white font-display">
                Custom Pronunciation Dictionary
              </h2>
              <p className="text-xs text-slate-400">
                Override ambiguous acronyms, names, or local spellings strictly during audio synthesis — your original script text is never modified.
              </p>
            </div>
          </div>

          <form onSubmit={handleAddRule} className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="dict-term" className="block text-[11px] text-slate-400 mb-1">
                  Written Word / Phrase
                </label>
                <input
                  id="dict-term"
                  type="text"
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  placeholder="e.g. ডাঃ or Dr. or live"
                  className="w-full rounded-lg border border-slate-800 bg-[#111524] px-3 py-2 text-xs text-white min-h-[38px]"
                />
              </div>
              <div>
                <label htmlFor="dict-spoken" className="block text-[11px] text-slate-400 mb-1">
                  Speak As (Natural Spelling)
                </label>
                <input
                  id="dict-spoken"
                  type="text"
                  value={newSpokenAs}
                  onChange={(e) => setNewSpokenAs(e.target.value)}
                  placeholder="e.g. ডাক্তার or Doctor or laiv"
                  className="w-full rounded-lg border border-slate-800 bg-[#111524] px-3 py-2 text-xs text-white min-h-[38px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center text-xs">
              <select
                value={newScope}
                onChange={(e) => setNewScope(e.target.value)}
                aria-label="Dictionary language scope"
                className="rounded-lg border border-slate-800 bg-[#111524] px-2.5 py-2 text-slate-200 min-h-[38px]"
              >
                {SCOPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-2 text-slate-300 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={newWholeWord}
                  onChange={(e) => setNewWholeWord(e.target.checked)}
                  className="h-4 w-4 accent-indigo-500"
                />
                <span>Whole word</span>
              </label>

              <label className="flex items-center gap-2 text-slate-300 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={newCaseSensitive}
                  onChange={(e) => setNewCaseSensitive(e.target.checked)}
                  className="h-4 w-4 accent-indigo-500"
                />
                <span>Case exact</span>
              </label>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 min-h-[40px] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Pronunciation Rule</span>
            </button>
          </form>

          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {pronunciationRules.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-6 text-center text-xs text-slate-400">
                No custom pronunciation rules yet. Add a rule above whenever a word needs custom phonetic guidance.
              </div>
            ) : (
              pronunciationRules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3 flex items-center justify-between gap-3"
                >
                  <label className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) =>
                        setPronunciationRules((prev) =>
                          prev.map((r) => (r.id === rule.id ? { ...r, enabled: e.target.checked } : r))
                        )
                      }
                      className="mt-1 h-4 w-4 accent-indigo-500 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {rule.term} <span className="text-indigo-400">→</span> {rule.spokenAs}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Scope: {rule.languageLocale}
                        {rule.matchWholeWord ? ' · Whole word' : ''}
                        {rule.caseSensitive ? ' · Case exact' : ''}
                      </div>
                    </div>
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      setPronunciationRules((prev) => prev.filter((r) => r.id !== rule.id))
                    }
                    aria-label={`Delete rule ${rule.term}`}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
