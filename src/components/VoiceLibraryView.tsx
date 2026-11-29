import React, { useMemo, useState } from 'react';
import { Play, Search, ShieldCheck, Square, UserPlus, Volume2 } from 'lucide-react';
import { PERMANENT_VOICE_PROFILES } from '../shared/permanentVoices.ts';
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
  onUseInTTS: (voiceId: string, providerId?: ProviderId) => void;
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

function getPreviewSnippetForVoice(voice: VoiceInfo, customText: string): string {
  if (customText.trim()) return customText.trim();
  const loc = voice.locale;
  if (loc === 'bn-BD') {
    return 'নমস্কার, আজকের আবহাওয়াটা বেশ সুন্দর। হিউম্যান ভয়েস এআই স্টুডিওতে স্বাগতম।';
  }
  if (loc.startsWith('bn-')) {
    return 'নমস্কার, আমি বাংলায় স্বাভাবিকভাবে কথা বলছি। আজ একটি সুন্দর গল্প শোনাচ্ছি।';
  }
  if (loc.startsWith('hi-')) {
    return 'नमस्ते, मैं हिंदी में बिल्कुल स्वाभाविक और स्पष्ट आवाज़ में बोल रहा हूँ।';
  }
  if (loc === 'en-IN') {
    return 'Hello! Welcome to Human Voice AI Studio, ready for natural Hinglish and Indian English.';
  }
  if (loc.startsWith('ur-')) {
    return 'آج موسم بہت اچھا ہے۔ چلو باہر گھومنے چلتے ہیں۔';
  }
  if (loc.startsWith('ar-')) {
    return 'الطقس جميل اليوم. هيا بنا نخرج في نزهة.';
  }
  return 'Today, I am going to tell you a very interesting story with natural human warmth.';
}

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
  const [permGenderTab, setPermGenderTab] = useState<'All' | 'Male' | 'Female'>('All');
  const [sampleText, setSampleText] = useState('');
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);

  const activeProvider = providers.find((p) => p.id === selectedProviderId);

  const visiblePermanentProfiles = useMemo(() => {
    if (permGenderTab === 'All') return PERMANENT_VOICE_PROFILES;
    return PERMANENT_VOICE_PROFILES.filter((v) => v.gender === permGenderTab);
  }, [permGenderTab]);

  const malePermanentCount = useMemo(
    () => PERMANENT_VOICE_PROFILES.filter((v) => v.gender === 'Male').length,
    []
  );
  const femalePermanentCount = useMemo(
    () => PERMANENT_VOICE_PROFILES.filter((v) => v.gender === 'Female').length,
    []
  );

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
      const textToSpeak = getPreviewSnippetForVoice(voice, sampleText);
      const res = await previewTTS({
        text: textToSpeak,
        voiceId: voice.id,
        providerId: selectedProviderId === 'smart-auto' ? 'smart-auto' : voice.providerId,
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
    <div className="space-y-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">Voice Library</h1>
          <p className="mt-1 text-sm text-slate-400">
            10 permanent studio voices ({malePermanentCount} Male · {femalePermanentCount} Female) always ready, plus the complete neural voice catalog.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-indigo-500/60 min-h-[44px] self-start sm:self-auto cursor-pointer"
        >
          {loading ? 'Refreshing...' : 'Refresh Catalog'}
        </button>
      </div>

      {/* Custom Preview Phrase Input (Applies to both Permanent 10 & Full Catalog) */}
      <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-5 space-y-2">
        <label htmlFor="voice-lib-sample" className="block text-xs font-medium text-slate-300">
          Preview Test Sentence (optional — leave blank to preview in each voice&apos;s native language)
        </label>
        <input
          id="voice-lib-sample"
          type="text"
          value={sampleText}
          onChange={(e) => setSampleText(e.target.value)}
          placeholder="Type any Hindi, Bengali, or English phrase to audition any voice below..."
          className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none min-h-[44px]"
        />
      </div>

      {(error || previewError) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error || previewError}
        </div>
      )}

      {/* ALWAYS-AVAILABLE 10 PERMANENT VOICE PROFILES */}
      <section className="rounded-2xl border border-indigo-500/30 bg-[#111524] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-violet-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-white font-display">
                10 Permanent Studio Voices
              </h2>
              <p className="text-xs text-slate-400">
                5 Male &amp; 5 Female verified voices across Hindi, Bengali (India &amp; Bangladesh), Hinglish, and English — always available.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0E18] border border-slate-800 self-start sm:self-auto">
            {([
              { id: 'All', label: `All (${PERMANENT_VOICE_PROFILES.length})` },
              { id: 'Male', label: `Male (${malePermanentCount})` },
              { id: 'Female', label: `Female (${femalePermanentCount})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPermGenderTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium min-h-[36px] cursor-pointer ${
                  permGenderTab === tab.id
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {visiblePermanentProfiles.map((voice) => {
            const isPlaying = playingVoiceId === voice.id;
            return (
              <div
                key={voice.id}
                className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 flex flex-col justify-between hover:border-indigo-500/40 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm sm:text-base font-semibold text-white font-display">
                      {voice.name}
                    </h3>
                    <Volume2 className="w-4 h-4 text-violet-400 shrink-0" />
                  </div>
                  <p className="mt-1 text-xs text-indigo-300">
                    {voice.gender} · {voice.accentLabel || voice.languageGroup} ·{' '}
                    <span className="font-mono-num text-slate-400">{voice.locale}</span>
                  </p>
                  <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                    {voice.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800/70 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSamplePlay(voice)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600/20 border border-indigo-500/40 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/30 min-h-[42px] cursor-pointer"
                  >
                    {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'Stop' : 'Preview'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUseInTTS(voice.id, voice.providerId)}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 min-h-[42px] cursor-pointer"
                  >
                    Use in TTS
                  </button>

                  <button
                    type="button"
                    onClick={() => onAddToMultiCast(voice)}
                    aria-label={`Add ${voice.name} to Multi-Voice Cast`}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/50 min-h-[42px] cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-violet-400" />
                    <span>Cast</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Full Provider Catalog Browser */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-white font-display">
            Full Neural Engine Catalog
          </h2>
          <p className="text-xs text-slate-400">
            Browse voices across Smart Free Auto, Cartesia Sonic, Maya 2 Native (20 built-in), Mithi Flash (2 v1 / 10 v2), Gemini TTS (5), and Edge Free Fallback.
          </p>
        </div>

        {/* Provider Selector Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
                  <span className="text-sm font-semibold truncate">{prov.shortName}</span>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      prov.configured && prov.available ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {prov.configured && prov.available
                      ? `${prov.voiceCount} voices`
                      : !prov.configured
                      ? 'Not Configured'
                      : 'Standby'}
                  </span>
                </div>
                <div className="text-xs text-slate-400 truncate mt-1">
                  {prov.tier === 'smart-router'
                    ? 'Primary Gemini + Auto Free Fallback'
                    : prov.tier === 'optional'
                    ? 'Optional · Needs Valid API Key'
                    : prov.tier === 'self-hosted'
                    ? 'Optional · Needs Server URL'
                    : prov.tier === 'primary'
                    ? 'Primary · Free Quota Guard'
                    : 'Always-Ready Free Fallback'}
                </div>
              </button>
            );
          })}
        </div>

        {activeProvider && !activeProvider.available && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 px-4 py-3 text-xs text-amber-100">
            <span className="font-semibold">
              {activeProvider.name} {!activeProvider.configured ? 'is not configured.' : 'is on standby.'}{' '}
            </span>
            <span className="text-amber-200/90">
              {activeProvider.error || 'Select Smart Free Auto or Edge Free Fallback for instant voice previews.'}
            </span>
          </div>
        )}

        {activeProvider?.voiceLimitNote && (
          <p className="text-xs text-indigo-300 bg-indigo-950/30 border border-indigo-500/25 rounded-xl px-3.5 py-2.5">
            {activeProvider.voiceLimitNote}
          </p>
        )}

        {/* Catalog Filters */}
        <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 space-y-3">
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
        </div>

        {loading && voices.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-36 rounded-2xl border border-slate-800/80 bg-[#111524] animate-pulse" />
            ))}
          </div>
        ) : displayedVoices.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-8 text-center text-sm text-slate-300">
            No additional voices matched your current filters. The 10 permanent voices above remain available anytime.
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
                    key={`${voice.providerId}-${voice.id}`}
                    className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 sm:p-5 flex flex-col justify-between"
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
                        onClick={() => onUseInTTS(voice.id, voice.providerId)}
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
      </section>
    </div>
  );
};
