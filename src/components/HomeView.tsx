import React from 'react';
import {
  ArrowRight,
  AudioWaveform,
  BookOpen,
  Download,
  Gauge,
  History,
  Layers,
  Mic,
  Play,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import { PERMANENT_VOICE_PROFILES } from '../shared/permanentVoices.ts';
import { SAMPLE_BENGALI_TTS, SAMPLE_MULTILINGUAL_TTS } from '../shared/presets.ts';
import type { HealthResponse, ProviderCapabilities } from '../shared/types.ts';
import type { HistoryAudioEntry } from '../utils/audioStorage.ts';

export type NavSection = 'home' | 'tts' | 'multi' | 'lab' | 'library' | 'history' | 'providers' | 'settings' | 'clone';

interface HomeViewProps {
  health: HealthResponse | null;
  providers: ProviderCapabilities[];
  recentEntries: HistoryAudioEntry[];
  onNavigate: (section: NavSection) => void;
  onCreateNewStory: () => void;
  onSelectHistoryEntry: (entry: HistoryAudioEntry) => void;
  onLoadTTSTemplate: (
    title: string,
    text: string,
    voiceId: string,
    presetId: string,
    languagePref?: 'auto' | 'multilingual'
  ) => void;
  onLoadMultiSample: () => void;
}

const TEMPLATES = [
  {
    id: 'hindi-everyday',
    title: 'Hindi Natural Everyday',
    language: 'Hindi · Madhur',
    presetId: 'natural-conversation',
    voiceId: 'hi-IN-MadhurNeural',
    languagePref: 'auto' as const,
    text: 'आज मैं तुम्हें एक बहुत ही मजेदार कहानी सुनाने वाला हूँ। चलो बाहर घूमने चलते हैं और शाम को गरमा-गरम चाय पिएंगे।',
  },
  {
    id: 'bengali-story',
    title: 'Bengali Storytelling (Bangla)',
    language: 'Bengali India · Tanishaa',
    presetId: 'emotional-storytelling',
    voiceId: 'bn-IN-TanishaaNeural',
    languagePref: 'auto' as const,
    text: SAMPLE_BENGALI_TTS,
  },
  {
    id: 'multilingual-mix',
    title: 'Hindi + Bengali + English Mix',
    language: 'Code-Switch Auto · 3 Languages',
    presetId: 'natural-conversation',
    voiceId: 'hi-IN-MadhurNeural',
    languagePref: 'multilingual' as const,
    text: SAMPLE_MULTILINGUAL_TTS,
  },
  {
    id: 'english-doc',
    title: 'English Deep Documentary',
    language: 'English · Andrew Multilingual',
    presetId: 'documentary-narration',
    voiceId: 'en-US-AndrewMultilingualNeural',
    languagePref: 'auto' as const,
    text: 'Today, I am going to tell you a very interesting story about how neural speech models capture real human breath and cadence.',
  },
];

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const HomeView: React.FC<HomeViewProps> = ({
  health,
  providers,
  recentEntries,
  onNavigate,
  onCreateNewStory,
  onSelectHistoryEntry,
  onLoadTTSTemplate,
  onLoadMultiSample,
}) => {
  const providerList = providers.length > 0 ? providers : health?.providers ?? [];
  const activeProvidersCount = providerList.filter((p) => p.id !== 'smart-auto' && p.configured && p.available).length;
  const maxChars = health?.maxScriptChars ?? 50000;

  return (
    <div className="space-y-7">
      {/* Studio Hero Card */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#121629] via-[#111524] to-[#0D101D]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-5 sm:p-8 lg:p-9 flex flex-col justify-between z-10 space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium tracking-wide text-violet-300">
                HUMAN VOICE AI STUDIO · {PERMANENT_VOICE_PROFILES.length} Permanent Neural Profiles
              </p>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white font-display text-balance leading-[1.15]">
                Expressive multilingual voices &amp; AI-directed character stories.
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
                Speak naturally in Hindi, Bengali, Hinglish, and English. Smart Free Usage Routing pairs Cartesia, Maya 2 GPU, Mithi CPU, Gemini Free, and Edge Fallback with zero unexpected charges.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={onCreateNewStory}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/50 hover:from-indigo-500 hover:to-violet-500 transition-all min-h-[48px] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create New Story</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('tts')}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-[#0B0E18] px-5 py-3 text-sm font-semibold text-slate-100 hover:border-indigo-500/60 hover:bg-slate-900 transition-colors min-h-[48px] cursor-pointer"
              >
                <Mic className="w-4 h-4 text-indigo-400" />
                <span>TTS Studio</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#0B0E18]/70 px-4 py-3 text-sm font-medium text-slate-300 hover:border-violet-500/50 hover:text-white transition-colors min-h-[48px] cursor-pointer"
              >
                <AudioWaveform className="w-4 h-4 text-violet-400" />
                <span>Voice Library</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('providers')}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#0B0E18]/70 px-4 py-3 text-sm font-medium text-slate-300 hover:border-emerald-500/50 hover:text-white transition-colors min-h-[48px] cursor-pointer"
              >
                <Gauge className="w-4 h-4 text-emerald-400" />
                <span>Usage &amp; Quotas</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400 pt-1">
              <span>{activeProvidersCount} Active Engine{activeProvidersCount === 1 ? '' : 's'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">Up to {maxChars.toLocaleString()} chars</span>
              <span aria-hidden="true">·</span>
              <span>44.1kHz MP3 &amp; PCM WAV</span>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[190px] lg:min-h-full bg-[#090B12]">
            <img
              src="/src/assets/images/studio_hero_backdrop_1795783056990.jpg"
              alt="Recording studio soundboard and microphone under purple lighting"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover lg:absolute lg:inset-0"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-[#111524] via-[#111524]/45 to-transparent" />
          </div>
        </div>
      </section>

      {/* Primary Quick Access Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('tts')}
          className="group text-left rounded-2xl border border-slate-800/80 bg-[#111524] p-5 hover:border-indigo-500/50 transition-all cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Mic className="w-5 h-5" />
            </div>
            <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-indigo-300 transition-colors" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-white font-display">TTS Studio</h2>
          <p className="mt-1 text-xs sm:text-sm text-slate-400 leading-relaxed">
            Long-form single narration up to 50,000 characters with chunk progress, 10 permanent voices, and instant MP3/WAV download.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('multi')}
          className="group text-left rounded-2xl border border-slate-800/80 bg-[#111524] p-5 hover:border-violet-500/50 transition-all cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center text-violet-400">
              <Users className="w-5 h-5" />
            </div>
            <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-violet-300 transition-colors" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-white font-display">Multi Character Story Studio</h2>
          <p className="mt-1 text-xs sm:text-sm text-slate-400 leading-relaxed">
            Paste any story — AI automatically detects characters, assigns male/female voices, selects emotions, and merges full cast audio.
          </p>
        </button>
      </section>

      {/* Recent Audio Projects & Simple Generation History */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-violet-400" />
            <div>
              <h2 className="text-base font-semibold text-white font-display">
                Recent Audio Projects &amp; History
              </h2>
              <p className="text-xs text-slate-400">
                Quickly replay, inspect, or export your latest generated tracks.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('lab')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-xs font-medium text-slate-300 hover:border-indigo-500/50 hover:text-white min-h-[40px] cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
              <span>Pronunciation Lab</span>
            </button>
            {recentEntries.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-indigo-200 hover:border-indigo-500/60 min-h-[40px] cursor-pointer"
              >
                <span>All History ({recentEntries.length})</span>
              </button>
            )}
          </div>
        </div>

        {recentEntries.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-[#0B0E18] p-6 text-center space-y-2">
            <Sparkles className="w-5 h-5 text-violet-400 mx-auto" />
            <p className="text-sm font-medium text-slate-200">No audio projects generated yet</p>
            <p className="text-xs text-slate-400">
              Start a story or load a template below to generate your first voiceover.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recentEntries.slice(0, 4).map((entry) => (
              <div
                key={entry.result.id}
                className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">
                    {entry.customFileName || entry.result.title}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                    <span>{entry.result.mode === 'multi' ? 'Multi Story' : 'TTS'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-indigo-300 truncate max-w-[140px]">
                      {entry.result.providerLabel || entry.result.providerId}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[120px]">{entry.result.voiceSummary}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatDuration(entry.result.durationSec)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectHistoryEntry(entry)}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600/20 border border-indigo-500/40 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/30 min-h-[40px] cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </button>
                  <a
                    href={entry.result.mp3Url}
                    download
                    aria-label={`Download ${entry.result.title} MP3`}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white min-h-[40px] min-w-[40px]"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Quick-Start Studio Scripts */}
      <section className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-white font-display">
              Quick-Start Multilingual Scripts
            </h2>
            <p className="text-xs text-slate-400">
              Load Hindi, Bengali, or English scripts straight into the TTS or Multi-Character editor.
            </p>
          </div>
          <button
            type="button"
            onClick={onLoadMultiSample}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-500/40 bg-violet-600/15 px-4 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-600/25 transition-colors min-h-[42px] self-start sm:self-auto cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Try Multi-Character Sample</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="rounded-2xl border border-slate-800/80 bg-[#111524] p-4 flex flex-col justify-between"
            >
              <div>
                <h3 className="text-sm font-semibold text-white font-display">{tpl.title}</h3>
                <p className="mt-1 text-xs text-violet-300">{tpl.language}</p>
                <p className="mt-2.5 text-xs text-slate-300 leading-relaxed line-clamp-3">
                  {tpl.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onLoadTTSTemplate(tpl.title, tpl.text, tpl.voiceId, tpl.presetId, tpl.languagePref)
                }
                className="mt-4 w-full min-h-[42px] rounded-xl border border-slate-700/80 bg-[#0B0E18] text-xs font-semibold text-slate-200 hover:border-indigo-500/60 hover:text-white transition-colors cursor-pointer"
              >
                Load in TTS Studio
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
