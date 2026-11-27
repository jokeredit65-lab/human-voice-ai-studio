import React from 'react';
import { ArrowRight, AudioWaveform, FlaskConical, Globe2, Layers, Mic, ShieldCheck, Users } from 'lucide-react';
import { SAMPLE_BENGALI_TTS, SAMPLE_MULTILINGUAL_TTS } from '../shared/presets.ts';
import type { HealthResponse, ProviderCapabilities } from '../shared/types.ts';

export type NavSection = 'home' | 'tts' | 'multi' | 'lab' | 'library' | 'history' | 'settings';

interface HomeViewProps {
  health: HealthResponse | null;
  providers: ProviderCapabilities[];
  onNavigate: (section: NavSection) => void;
  onLoadTTSTemplate: (title: string, text: string, voiceId: string, presetId: string, languagePref?: 'auto' | 'multilingual') => void;
  onLoadMultiSample: () => void;
}

const TEMPLATES = [
  {
    id: 'hindi-everyday',
    title: 'Hindi Natural Everyday',
    language: 'Hindi · Native Story Sample',
    presetId: 'natural-conversation',
    voiceId: 'hi-IN-MadhurNeural',
    languagePref: 'auto' as const,
    text: 'आज मैं तुम्हें एक बहुत ही मजेदार कहानी सुनाने वाला हूँ। चलो बाहर घूमने चलते हैं और शाम को गरमा-गरम चाय पिएंगे।',
  },
  {
    id: 'bengali-story',
    title: 'Bengali Storytelling (Bangla)',
    language: 'Bengali India · Native Bangla Sample',
    presetId: 'emotional-storytelling',
    voiceId: 'bn-IN-TanishaaNeural',
    languagePref: 'auto' as const,
    text: SAMPLE_BENGALI_TTS,
  },
  {
    id: 'multilingual-mix',
    title: 'Code-Switched Hindi + Bengali + English',
    language: 'Intra-Sentence Auto-Switch · 3 Languages',
    presetId: 'natural-conversation',
    voiceId: 'hi-IN-MadhurNeural',
    languagePref: 'multilingual' as const,
    text: SAMPLE_MULTILINGUAL_TTS,
  },
  {
    id: 'urdu-everyday',
    title: 'Urdu Natural Conversation',
    language: 'Urdu · Native Conversational Sample',
    presetId: 'natural-conversation',
    voiceId: 'ur-PK-AsadNeural',
    languagePref: 'auto' as const,
    text: 'آج موسم بہت اچھا ہے۔ چلو باہر گھومنے چلتے ہیں۔',
  },
  {
    id: 'english-doc',
    title: 'English Deep Documentary',
    language: 'English · Studio Narration Sample',
    presetId: 'documentary-narration',
    voiceId: 'en-US-AndrewMultilingualNeural',
    languagePref: 'auto' as const,
    text: 'Today, I am going to tell you a very interesting story about how neural speech models capture real human breath and cadence.',
  },
  {
    id: 'bengali-bd-story',
    title: 'Bangla (Bangladesh) Narration',
    language: 'Bengali Bangladesh · Cinematic Sample',
    presetId: 'cinematic-narration',
    voiceId: 'bn-BD-PradeepNeural',
    languagePref: 'auto' as const,
    text: 'আজকের আবহাওয়াটা অনেক সুন্দর। চলো একটু ঘুরে আসি। ভোরের কুয়াশা ভেদ করে পদ্মা নদীর ওপর দিয়ে নৌকা এগিয়ে চলেছে।',
  },
];

export const HomeView: React.FC<HomeViewProps> = ({
  health,
  providers,
  onNavigate,
  onLoadTTSTemplate,
  onLoadMultiSample,
}) => {
  const providerList = providers.length > 0 ? providers : health?.providers ?? [];

  return (
    <div className="space-y-8">
      {/* Studio Hero Card */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-800/90 bg-[#111524]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-between z-10">
            <div>
              <p className="text-xs font-medium tracking-wide text-indigo-400">
                Zero Budget Edition · Google Gemini Neural TTS
              </p>
              <h1 className="mt-2.5 text-2xl sm:text-4xl font-bold tracking-tight text-white font-display text-balance">
                Natural multilingual human speech powered by Gemini TTS — no paid API keys required.
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
                Generate expressive Hindi, Bengali, and English narration using Google AI Studio managed server credentials, plus Edge Neural TTS as a free fallback. Direct acting style, adjust speed cleanly, cast 10-character stories, and export leveled MP3 &amp; 44.1kHz PCM WAV.
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('tts')}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors min-h-[44px] cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                <span>Open Text to Speech</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('multi')}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-5 py-3 text-sm font-semibold text-slate-100 hover:border-indigo-500/60 hover:bg-slate-800 transition-colors min-h-[44px] cursor-pointer"
              >
                <Users className="w-4 h-4 text-violet-400" />
                <span>Multi Voice Studio</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('lab')}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-3 text-sm font-semibold text-slate-100 hover:border-indigo-500/60 hover:bg-slate-800 transition-colors min-h-[44px] cursor-pointer"
              >
                <FlaskConical className="w-4 h-4 text-indigo-400" />
                <span>Pronunciation Lab</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[220px] lg:min-h-full bg-[#090B12]">
            <img
              src="/src/assets/images/studio_hero_backdrop_1795783056990.jpg"
              alt="Recording studio soundboard and condenser microphone under indigo lighting"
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

      {/* Connected Neural Providers Overview */}
      {providerList.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {providerList.map((prov) => (
            <button
              key={prov.id}
              type="button"
              onClick={() => onNavigate(prov.configured ? 'tts' : 'settings')}
              className="text-left rounded-2xl border border-slate-800/80 bg-[#111524] p-4 hover:border-indigo-500/40 transition-colors min-h-[88px] cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white font-display">{prov.name}</span>
                <span
                  className={`text-xs font-medium ${
                    prov.configured && prov.available
                      ? 'text-emerald-400'
                      : 'text-amber-300'
                  }`}
                >
                  {prov.configured && prov.available
                    ? `Active · ${prov.voiceCount} voices`
                    : 'Unavailable'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{prov.description}</p>
              {prov.usage && (
                <p className="mt-2 text-[11px] font-mono-num text-indigo-300">
                  Session usage: {prov.usage.requestsCount} req · {prov.usage.charactersCount.toLocaleString()} chars ({prov.usage.tierLabel})
                </p>
              )}
            </button>
          ))}
        </section>
      )}

      {/* Capabilities Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5">
          <Globe2 className="w-5 h-5 text-indigo-400" />
          <h2 className="mt-3 text-sm font-semibold text-white font-display">Native Multilingual Fidelity</h2>
          <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
            Speaks Hindi, Bengali (IN/BD), English (US/IN/UK), Urdu, Arabic, and mixed-language scripts naturally without scrambling words.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5">
          <Users className="w-5 h-5 text-violet-400" />
          <h2 className="mt-3 text-sm font-semibold text-white font-display">10-Character Dubbing Cast</h2>
          <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
            Assign dialogue lines to distinct speakers (Kore, Zephyr, Puck, Charon, Fenrir, or Edge voices) and merge with FFmpeg.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5">
          <AudioWaveform className="w-5 h-5 text-indigo-400" />
          <h2 className="mt-3 text-sm font-semibold text-white font-display">192kbps MP3 &amp; 44.1kHz WAV</h2>
          <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
            Broadcast loudness normalization (-16 LUFS), pitch-preserving speed adjustment, waveform analysis, and PCM WAV conversion.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5">
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
          <h2 className="mt-3 text-sm font-semibold text-white font-display">Zero Paid Keys Required</h2>
          <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
            No ElevenLabs or Cartesia subscriptions needed. Server credentials stay locked on Node.js with honest free-tier quota tracking.
          </p>
        </div>
      </section>

      {/* Quick-Start Templates */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-white font-display">Quick-Start Studio Scripts</h2>
            <p className="text-xs text-slate-400">
              Load Hindi, Bengali, Multilingual, or English templates directly into the editor.
            </p>
          </div>
          <button
            type="button"
            onClick={onLoadMultiSample}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-500/40 bg-violet-600/15 px-4 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-600/25 transition-colors min-h-[40px] self-start sm:self-auto cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Load Hindi + Bengali + English Multi Story</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 flex flex-col justify-between"
            >
              <div>
                <h3 className="text-sm font-semibold text-white font-display">{tpl.title}</h3>
                <p className="mt-1 text-xs text-indigo-300">{tpl.language}</p>
                <p className="mt-3 text-xs text-slate-300 leading-relaxed line-clamp-4">
                  {tpl.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onLoadTTSTemplate(tpl.title, tpl.text, tpl.voiceId, tpl.presetId, tpl.languagePref)}
                className="mt-4 w-full min-h-[42px] rounded-xl border border-slate-700/80 bg-slate-900/90 text-xs font-semibold text-slate-200 hover:border-indigo-500/60 hover:text-white transition-colors cursor-pointer"
              >
                Use Script in TTS Studio
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
