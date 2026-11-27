import React, { useMemo, useState } from 'react';
import { KeyRound, Play, Search, Square, UserPlus, Volume2 } from 'lucide-react';
import type {
  GenderFilter,
  ProviderCapabilities,
  ProviderId,
  VoiceInfo,
} from '../shared/types.ts';
import { previewTTS } from '../utils/api.ts';

interface VoiceLibraryViewProps {
  providers: ProviderCapabilities[];
  selectedProviderId: ProviderId;
  onSelectProvider: (providerId: ProviderId) => void;
  voices: VoiceInfo[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onUseInTTS: (voiceId: string) => void;
  onAddToMultiCast: (voice: VoiceInfo) => void;
}

type LibraryLangFilter =
  | 'all'
  | 'hindi'
  | 'bengali'
  | 'hinglish'
  | 'english'
  | 'urdu-arabic'
  | 'european'
  | 'east-asian';

export const VoiceLibraryView: React.FC<VoiceLibraryViewProps> = ({
  providers,
  selectedProviderId,
  onSelectProvider,
  voices,
  loading,
  error,
  onRefresh,
  onUseInTTS,
  onAddToMultiCast,
}) => {
  const [search, setSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState<LibraryLangFilter>('all');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('All');
  const [sampleText, setSampleText] = useState('');
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);

  const activeProvider = providers.find((p) => p.id === selectedProviderId);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return voices.filter((v) => {
      const loc = v.locale.toLowerCase();
      const supportsIso = (iso: string) =>
        loc.startsWith(`${iso}-`) ||
        loc === iso ||
        loc === 'multilingual' ||
        Boolean(v.supportedLanguages?.includes(iso));

      if (languageFilter === 'hindi' && !supportsIso('hi')) return false;
      if (languageFilter === 'bengali' && !supportsIso('bn')) return false;
      if (languageFilter === 'hinglish' && loc !== 'en-in' && !supportsIso('hi')) return false;
      if (languageFilter === 'english' && !supportsIso('en')) return false;
      if (languageFilter === 'urdu-arabic' && !supportsIso('ur') && !supportsIso('ar')) return false;
      if (
        languageFilter === 'european' &&
        !supportsIso('es') &&
        !supportsIso('fr') &&
        !supportsIso('de') &&
        !supportsIso('pt')
      ) {
        return false;
      }
      if (
        languageFilter === 'east-asian' &&
        !supportsIso('ja') &&
        !supportsIso('ko') &&
        !supportsIso('zh')
      ) {
        return false;
      }
      if (genderFilter !== 'All' && v.gender !== genderFilter) return false;
      if (q) {
        const hay = `${v.shortName} ${v.friendlyName} ${v.locale} ${v.languageGroup} ${v.accentLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [voices, languageFilter, genderFilter, search]);

  const displayedVoices = filtered.slice(0, 60);

  const handleSamplePlay = async (voice: VoiceInfo) => {
    if (playingVoiceId === voice.id && audioEl) {
      audioEl.pause();
      setPlayingVoiceId(null);
      return;
    }

    if (audioEl) {
      audioEl.pause();
    }
    setPreviewError(null);
    setPlayingVoiceId(voice.id);

    try {
      // If user didn't enter custom text and provider provides an official preview URL, use it directly
      if (!sampleText.trim() && voice.previewUrl) {
        const el = new Audio(voice.previewUrl);
        setAudioEl(el);
        el.onended = () => setPlayingVoiceId(null);
        el.onerror = () => {
          setPlayingVoiceId(null);
          setPreviewError(`Could not play sample for ${voice.name}.`);
        };
        await el.play();
        return;
      }

      const loc = voice.locale;
      const defaultSnippet = loc.startsWith('bn-')
        ? 'নমস্কার, আমি হিউম্যান ভয়েস এআই স্টুডিওর একটি স্বাভাবিক বাংলা কণ্ঠ।'
        : loc.startsWith('hi-')
        ? 'नमस्ते, मैं ह्यूमन वॉयस एआई स्टूडियो की एक न्यूरल आवाज़ हूँ।'
        : loc.startsWith('ur-')
        ? 'آج موسم بہت اچھا ہے۔ چلو باہر گھومنے چلتے ہیں۔'
        : loc.startsWith('ar-')
        ? 'الطقس جميل اليوم. هيا بنا نخرج في نزهة.'
        : 'Today, I am going to tell you a very interesting story.';

      const textToSpeak = sampleText.trim() || defaultSnippet;

      const res = await previewTTS({
        text: textToSpeak,
        voiceId: voice.id,
        providerId: voice.providerId,
      });

      const el = new Audio(res.audioUrl);
      setAudioEl(el);
      el.onended = () => setPlayingVoiceId(null);
      el.onerror = () => {
        setPlayingVoiceId(null);
        setPreviewError(`Could not play sample for ${voice.shortName}.`);
      };
      await el.play();
    } catch (err) {
      setPlayingVoiceId(null);
      setPreviewError(err instanceof Error ? err.message : 'Preview request failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">Neural Voice Library</h1>
          <p className="mt-1 text-sm text-slate-400">
            Browse verified prebuilt voices from Google Gemini Neural TTS and Microsoft Edge Free Fallback.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-indigo-500/60 min-h-[44px] cursor-pointer"
        >
          {loading ? 'Refreshing...' : 'Refresh Catalog'}
        </button>
      </div>

      {/* Provider Selector Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {providers.map((prov) => {
          const active = prov.id === selectedProviderId;
          return (
            <button
              key={prov.id}
              type="button"
              onClick={() => onSelectProvider(prov.id)}
              className={`rounded-xl border p-3.5 text-left transition-colors min-h-[60px] cursor-pointer ${
                active
                  ? 'border-indigo-500 bg-indigo-600/20 text-white'
                  : 'border-slate-800 bg-[#111524] text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold truncate">{prov.name}</span>
                <span
                  className={`text-xs font-medium ${
                    prov.configured && prov.available ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {prov.configured && prov.available ? `${prov.voiceCount} voices` : 'Unavailable'}
                </span>
              </div>
              <div className="text-xs text-slate-400 truncate mt-1">
                {prov.tier === 'primary' ? 'Primary Neural Voice Engine' : 'Free Fallback Voices'}
              </div>
            </button>
          );
        })}
      </div>

      {/* Unavailable Banner */}
      {activeProvider && !activeProvider.available && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-amber-100">
          <KeyRound className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">{activeProvider.name} is currently unavailable</div>
            <p className="text-amber-200/80">
              {activeProvider.error || `Select Edge Neural TTS (Free Fallback) to browse free voices.`}
            </p>
          </div>
        </div>
      )}

      {/* Filters & Test Phrase */}
      <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search voice name, accent, or locale..."
              className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] pl-10 pr-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none min-h-[44px]"
            />
          </div>

          <div className="lg:col-span-5 flex items-center gap-1 p-1 rounded-xl bg-[#0B0E18] border border-slate-800 overflow-x-auto">
            {([
              { id: 'all', label: 'All' },
              { id: 'hindi', label: 'Hindi' },
              { id: 'bengali', label: 'Bengali' },
              { id: 'urdu-arabic', label: 'Urdu / Arabic' },
              { id: 'english', label: 'English' },
              { id: 'european', label: 'EU' },
              { id: 'east-asian', label: 'Asian' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLanguageFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap min-h-[36px] cursor-pointer ${
                  languageFilter === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="lg:col-span-3 flex items-center gap-1 p-1 rounded-xl bg-[#0B0E18] border border-slate-800">
            {(['All', 'Male', 'Female'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGenderFilter(g)}
                className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap min-h-[36px] cursor-pointer ${
                  genderFilter === g
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="voice-lib-sample" className="block text-xs font-medium text-slate-400 mb-1.5">
            Custom Preview Phrase (leave blank to play provider preview or native language sample)
          </label>
          <input
            id="voice-lib-sample"
            type="text"
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
            placeholder="Optional: enter custom Hindi, Bengali, or English text to synthesize with any voice..."
            className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none min-h-[44px]"
          />
        </div>
      </div>

      {(error || previewError) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error || previewError}
        </div>
      )}

      {loading && voices.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-40 rounded-2xl border border-slate-800/80 bg-[#111524] animate-pulse" />
          ))}
        </div>
      ) : displayedVoices.length === 0 ? (
        <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-10 text-center">
          <p className="text-sm text-slate-300">
            {activeProvider && !activeProvider.configured
              ? `${activeProvider.shortName} is currently unavailable in this runtime.`
              : 'No voices matched your current filters.'}
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-400 font-mono-num">
            Showing {displayedVoices.length} of {filtered.length} voices · {activeProvider?.shortName}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {displayedVoices.map((voice) => {
              const isPlaying = playingVoiceId === voice.id;
              return (
                <div
                  key={voice.id}
                  className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-white font-display">{voice.name}</h3>
                      <Volume2 className="w-4 h-4 text-indigo-400 shrink-0" />
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {voice.languageGroup} · {voice.gender} · <span className="font-mono-num">{voice.locale}</span>
                    </p>
                    <p className="mt-2 text-xs text-slate-500 line-clamp-2">
                      {voice.description || voice.friendlyName}
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-800/70 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSamplePlay(voice)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600/20 border border-indigo-500/40 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/30 min-h-[40px] cursor-pointer"
                    >
                      {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlaying ? 'Stop' : 'Preview'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUseInTTS(voice.id)}
                      className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 min-h-[40px] cursor-pointer"
                    >
                      Use in TTS
                    </button>

                    <button
                      type="button"
                      onClick={() => onAddToMultiCast(voice)}
                      aria-label={`Add ${voice.name} to Multi-Voice Cast`}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/50 min-h-[40px] cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5 text-violet-400" />
                      <span>Cast</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
