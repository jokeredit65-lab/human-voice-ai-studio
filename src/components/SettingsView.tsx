import React, { useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  Gauge,
  Globe2,
  HeartHandshake,
  RefreshCw,
  RotateCcw,
  Server,
  Sliders,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { DEFAULT_STUDIO_SETTINGS, DELIVERY_PRESETS } from '../shared/presets.ts';
import type {
  AudioExportFormat,
  AudioQualityPreset,
  HealthResponse,
  NaturalnessMode,
  ProviderCapabilities,
  StudioSettings,
} from '../shared/types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface SettingsViewProps {
  settings: StudioSettings;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  onApplyDefaultsToStudio: () => void;
  onOpenPronunciationLab: () => void;
  onOpenProviders?: () => void;
  health: HealthResponse | null;
  providers: ProviderCapabilities[];
  checkingHealth: boolean;
  onRefreshHealth: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onApplyDefaultsToStudio,
  onOpenPronunciationLab,
  onOpenProviders,
  health,
  providers,
  checkingHealth,
  onRefreshHealth,
}) => {
  const [appliedBanner, setAppliedBanner] = useState(false);
  const providerList = providers.length > 0 ? providers : health?.providers ?? [];

  const moodPresets = DELIVERY_PRESETS.filter((p) => p.category === 'Delivery Mood');
  const stylePresets = DELIVERY_PRESETS.filter((p) => p.category === 'Voice Style');

  const handleApply = () => {
    onApplyDefaultsToStudio();
    setAppliedBanner(true);
    setTimeout(() => setAppliedBanner(false), 2200);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">Studio Settings</h1>
          <p className="mt-1 text-sm text-slate-400">
            Configure default language, voice speed, pitch, emotion, style, audio quality, and export settings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleApply}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:from-indigo-500 hover:to-violet-500 min-h-[44px] cursor-pointer"
          >
            {appliedBanner ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{appliedBanner ? 'Applied to Studios' : 'Apply Defaults Now'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings(DEFAULT_STUDIO_SETTINGS)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:border-slate-500 min-h-[44px] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Organized Settings Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. Language */}
        <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-white font-display">1. Language</h2>
          </div>
          <p className="text-xs text-slate-400">
            Choose default language detection or lock a preferred regional pronunciation.
          </p>
          <select
            value={settings.defaultLanguage}
            onChange={(e) => onUpdateSettings({ defaultLanguage: e.target.value })}
            aria-label="Default studio language"
            className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none min-h-[44px]"
          >
            <option value="auto">Auto-detect &amp; mix scripts (Recommended)</option>
            <option value="multilingual">Code-Switch Multilingual</option>
            <option value="hi-IN">Hindi (hi-IN)</option>
            <option value="bn-IN">Bengali India (bn-IN)</option>
            <option value="bn-BD">Bengali Bangladesh (bn-BD)</option>
            <option value="en-IN">Hinglish / Indian English (en-IN)</option>
            <option value="en-US">English US (en-US)</option>
            <option value="en-GB">English UK (en-GB)</option>
            <option value="ur-PK">Urdu (ur-PK)</option>
            <option value="ar-SA">Arabic (ar-SA)</option>
          </select>
        </section>

        {/* 2. Speaking Speed */}
        <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-violet-400" />
              <h2 className="text-base font-semibold text-white font-display">2. Speaking Speed</h2>
            </div>
            <span className="text-sm font-mono-num text-indigo-300">{settings.defaultSpeed.toFixed(2)}x</span>
          </div>
          <p className="text-xs text-slate-400">
            Default speaking cadence (0.65x slower storytelling to 1.50x crisp presentation).
          </p>
          <input
            type="range"
            min={0.65}
            max={1.5}
            step={0.05}
            value={settings.defaultSpeed}
            onChange={(e) => onUpdateSettings({ defaultSpeed: Number(e.target.value) })}
            aria-label="Default speaking speed"
            className="studio-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-500 font-mono-num">
            <span>0.65x</span>
            <span>1.00x Natural</span>
            <span>1.50x</span>
          </div>
        </section>

        {/* 3. Pitch */}
        <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-400" />
              <h2 className="text-base font-semibold text-white font-display">3. Pitch</h2>
            </div>
            <span className="text-sm font-mono-num text-indigo-300">
              {settings.defaultPitchHz >= 0 ? `+${settings.defaultPitchHz}` : settings.defaultPitchHz} Hz
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Adjust vocal tone depth (applies natively on the 10 permanent voices &amp; Edge Neural).
          </p>
          <input
            type="range"
            min={-25}
            max={25}
            step={1}
            value={settings.defaultPitchHz}
            onChange={(e) => onUpdateSettings({ defaultPitchHz: Number(e.target.value) })}
            aria-label="Default pitch offset"
            className="studio-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-500 font-mono-num">
            <span>-25 Hz Deeper</span>
            <span>0 Hz Neutral</span>
            <span>+25 Hz Lighter</span>
          </div>
        </section>

        {/* 4. Emotion & Expression */}
        <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold text-white font-display">4. Emotion &amp; Expression</h2>
          </div>
          <p className="text-xs text-slate-400">
            Select naturalness calibration and emotional tone for speech synthesis.
          </p>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0B0E18] border border-slate-800">
            {([
              { id: 'standard', label: 'Balanced' },
              { id: 'conversational', label: 'Conversational' },
              { id: 'expressive', label: 'Expressive' },
            ] as Array<{ id: NaturalnessMode; label: string }>).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => onUpdateSettings({ defaultNaturalness: mode.id })}
                className={`px-2 py-2 rounded-lg text-xs font-medium min-h-[40px] cursor-pointer ${
                  settings.defaultNaturalness === mode.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {moodPresets.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdateSettings({ defaultPresetId: m.id })}
                className={`rounded-lg border px-2 py-2 text-[11px] font-medium min-h-[38px] cursor-pointer ${
                  settings.defaultPresetId === m.id
                    ? 'border-violet-500 bg-violet-600/20 text-white'
                    : 'border-slate-800 bg-[#0B0E18] text-slate-300 hover:border-slate-700'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </section>

        {/* 5. Voice Style */}
        <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-white font-display">5. Voice Style</h2>
          </div>
          <select
            value={settings.defaultPresetId}
            onChange={(e) => onUpdateSettings({ defaultPresetId: e.target.value })}
            aria-label="Default voice style preset"
            className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none min-h-[44px]"
          >
            <optgroup label="Voice Styles">
              {stylePresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.description}
                </option>
              ))}
            </optgroup>
            <optgroup label="Delivery Moods">
              {moodPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.description}
                </option>
              ))}
            </optgroup>
          </select>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-xs text-slate-200 cursor-pointer min-h-[44px]">
            <span>Natural breathing pauses after commas &amp; paragraph breaks</span>
            <input
              type="checkbox"
              checked={settings.breathingPauses}
              onChange={(e) => onUpdateSettings({ breathingPauses: e.target.checked })}
              className="h-4 w-4 accent-indigo-500"
            />
          </label>
        </section>

        {/* 6. Audio Quality */}
        <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <AudioWaveform className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold text-white font-display">6. Audio Quality</h2>
          </div>
          <p className="text-xs text-slate-400">
            Select FFmpeg studio mastering bitrate (all tracks are loudness leveled to -16 LUFS at 44.1kHz).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {([
              {
                id: 'high' as AudioQualityPreset,
                title: 'Studio High (Recommended)',
                meta: '192 kbps MP3 · 44.1kHz · PCM WAV',
              },
              {
                id: 'standard' as AudioQualityPreset,
                title: 'Compact Standard',
                meta: '128 kbps MP3 · Smaller Downloads',
              },
            ]).map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => onUpdateSettings({ defaultAudioQuality: q.id })}
                className={`rounded-xl border p-3.5 text-left transition-colors min-h-[64px] cursor-pointer ${
                  settings.defaultAudioQuality === q.id
                    ? 'border-indigo-500 bg-indigo-600/20 text-white'
                    : 'border-slate-800 bg-[#0B0E18] text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{q.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5 font-mono-num">{q.meta}</div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* 7. Export Settings */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Download className="w-4 h-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white font-display">7. Export Settings</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <span className="block text-xs text-slate-400">Preferred Export Format</span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0E18] border border-slate-800">
              {(['mp3', 'wav'] as AudioExportFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onUpdateSettings({ defaultExportFormat: fmt })}
                  className={`py-2 rounded-lg text-xs font-semibold uppercase min-h-[38px] cursor-pointer ${
                    settings.defaultExportFormat === fmt
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="export-prefix-setting" className="block text-xs text-slate-400">
              Default Filename Prefix
            </label>
            <input
              id="export-prefix-setting"
              type="text"
              value={settings.defaultFilePrefix}
              onChange={(e) => onUpdateSettings({ defaultFilePrefix: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3 py-2 text-sm text-white min-h-[44px]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Default Pause Between Lines</span>
              <span className="font-mono-num text-indigo-300">{settings.defaultPauseMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={2000}
              step={50}
              value={settings.defaultPauseMs}
              onChange={(e) => onUpdateSettings({ defaultPauseMs: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>
        </div>
      </section>

      {/* Cloud Engines, Pronunciation Dictionary & Android PWA */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-white font-display">
              Cloud Backend Engines &amp; Tools
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenProviders && (
              <button
                type="button"
                onClick={onOpenProviders}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-600/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/25 min-h-[40px] cursor-pointer"
              >
                <Gauge className="w-3.5 h-3.5 text-indigo-300" />
                <span>Provider &amp; Usage Dashboard</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenPronunciationLab}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-indigo-500/50 min-h-[40px] cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-violet-400" />
              <span>Pronunciation Lab</span>
            </button>

            <button
              type="button"
              onClick={onRefreshHealth}
              disabled={checkingHealth}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-indigo-500/50 min-h-[40px] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
              <span>{checkingHealth ? 'Checking...' : 'Check Status'}</span>
            </button>

            <PWAInstallButton />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {providerList.map((prov) => (
            <div key={prov.id} className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">{prov.shortName}</span>
                {prov.configured && prov.available ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                  </span>
                ) : !prov.configured ? (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" /> Not Configured
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" /> Standby
                  </span>
                )}
              </div>
              <p className="text-slate-400 leading-relaxed">
                {prov.voiceCount} voices · {prov.error || prov.quotaNote || 'Keys stay strictly server-side.'}
              </p>
              {prov.usage && (
                <p className="font-mono-num text-[11px] text-indigo-300">
                  {prov.usage.requestsCount} req · {prov.usage.charactersCount.toLocaleString()} chars
                </p>
              )}
            </div>
          ))}

          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">FFmpeg Audio Mastering</span>
              {health?.ffmpegAvailable ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-400">
                  <XCircle className="w-3.5 h-3.5" /> Missing
                </span>
              )}
            </div>
            <p className="text-slate-400 leading-relaxed">
              Handles long-audio merging up to {(health?.maxScriptChars ?? 50000).toLocaleString()} chars, -16 LUFS leveling &amp; PCM WAV.
            </p>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 pt-0.5">
              <Smartphone className="w-3.5 h-3.5" />
              <span>PWA offline shell enabled</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
