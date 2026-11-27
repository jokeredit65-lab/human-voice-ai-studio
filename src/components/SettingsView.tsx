import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe2,
  HardDrive,
  KeyRound,
  RefreshCw,
  Server,
  Smartphone,
  XCircle,
} from 'lucide-react';
import type { HealthResponse, ProviderCapabilities } from '../shared/types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface SettingsViewProps {
  health: HealthResponse | null;
  providers: ProviderCapabilities[];
  checkingHealth: boolean;
  onRefreshHealth: () => void;
  defaultPauseMs: number;
  setDefaultPauseMs: (v: number) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  health,
  providers,
  checkingHealth,
  onRefreshHealth,
  defaultPauseMs,
  setDefaultPauseMs,
}) => {
  const providerList = providers.length > 0 ? providers : health?.providers ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">
            Studio Engines, Free-Tier Usage &amp; Diagnostics
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Zero Budget Edition uses Google AI Studio managed server credentials for Gemini Neural TTS and Edge Neural TTS as a free fallback — no external paid API keys required.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshHealth}
          disabled={checkingHealth}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-indigo-500/50 min-h-[44px] self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
          <span>{checkingHealth ? 'Checking...' : 'Refresh Engine Status'}</span>
        </button>
      </div>

      {/* Zero-Budget Managed Credentials Notice */}
      <section className="rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-5 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <KeyRound className="w-4 h-4 text-indigo-400" />
          <span>Managed Server Credentials &amp; Honest Quota Policy</span>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          All synthesis runs server-side on Node.js. Browser code never sees or stores any API keys, and you are never asked to pay for ElevenLabs or Cartesia subscriptions.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs">
          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-1">
            <div className="font-semibold text-indigo-300">Google Gemini Neural TTS (Primary)</div>
            <p className="text-slate-400 leading-relaxed">
              Uses Google AI Studio&apos;s server-side credentials with <code className="text-indigo-200">gemini-3.8-flash-lite-tts</code> and <code className="text-indigo-200">gemini-3.8-flash-tts</code>. Free-tier rate limits (requests per minute &amp; daily limits) apply — generation is not unlimited.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-1">
            <div className="font-semibold text-emerald-300">Microsoft Edge Neural TTS (Free Fallback)</div>
            <p className="text-slate-400 leading-relaxed">
              Always available without any API key when an internet connection is present, offering 300+ regional voices across Hindi, Bengali (IN/BD), Urdu, and English.
            </p>
          </div>
        </div>
      </section>

      {/* Live Engine Diagnostics */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white font-display">TTS Engines, Session Usage &amp; FFmpeg Mastering</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providerList.map((prov) => (
            <div key={prov.id} className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-white">{prov.name}</span>
                {prov.configured && prov.available ? (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready ({prov.voiceCount} voices)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" /> Unavailable
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">{prov.description}</p>
              {prov.usage && (
                <div className="rounded-lg border border-slate-800 bg-[#111524] px-3 py-2 text-xs text-slate-300 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">{prov.usage.tierLabel}</span>
                    <span className="font-mono-num text-indigo-300">
                      {prov.usage.requestsCount} req · {prov.usage.charactersCount.toLocaleString()} chars
                    </span>
                  </div>
                  {prov.usage.lastQuotaError && (
                    <p className="text-[11px] text-amber-300">{prov.usage.lastQuotaError}</p>
                  )}
                </div>
              )}
              {prov.quotaNote && (
                <p className="text-[11px] text-slate-400 leading-relaxed">{prov.quotaNote}</p>
              )}
              <div className="text-[11px] text-slate-500">
                Models: {prov.models.map((m) => m.id).join(', ')}
              </div>
              {prov.error && <p className="text-xs text-amber-300">{prov.error}</p>}
            </div>
          ))}

          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-2 md:col-span-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-white">FFmpeg Studio Mastering</span>
              {health?.ffmpegAvailable ? (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-rose-400">
                  <XCircle className="w-3.5 h-3.5" /> Missing
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Handles pitch-preserving Gemini speed adjustment (`atempo`), broadcast loudness leveling (-16 LUFS), multi-character dialogue merging, PCM waveform analysis, 44.1kHz 192kbps MP3, and 16-bit PCM WAV conversion.
            </p>
          </div>
        </div>
      </section>

      {/* Studio Preferences */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-semibold text-white font-display">Default Studio Preferences</h2>
        <div className="max-w-md space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-slate-300">Default Pause Between Dialogues / Paragraphs</span>
            <span className="font-mono-num text-indigo-300">{defaultPauseMs} ms</span>
          </div>
          <input
            type="range"
            min={0}
            max={2000}
            step={50}
            value={defaultPauseMs}
            onChange={(e) => setDefaultPauseMs(Number(e.target.value))}
            className="studio-slider w-full"
          />
        </div>
      </section>

      {/* PWA & Android Installation */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold text-white font-display">Install on Android &amp; Desktop (PWA)</h2>
          </div>
          <PWAInstallButton />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-300 leading-relaxed">
          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-1.5">
            <h3 className="font-semibold text-white">Android Chrome Installation</h3>
            <p>1. Open the app URL in Chrome on your Android phone.</p>
            <p>2. Tap the <strong className="text-white">Install App</strong> button in the header or tap Chrome&apos;s <strong className="text-white">⋮ Menu → Install app</strong>.</p>
            <p>3. Launch Human Voice AI Studio full-screen from your Android home screen.</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-1.5">
            <h3 className="font-semibold text-white">iOS Safari Installation</h3>
            <p>1. Open the app URL in Safari on iPhone or iPad.</p>
            <p>2. Tap the <strong className="text-white">Share</strong> button at the bottom of Safari.</p>
            <p>3. Tap <strong className="text-white">Add to Home Screen</strong>.</p>
          </div>
        </div>
      </section>

      {/* Architecture & Storage Notes */}
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Globe2 className="w-4 h-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white font-display">Architecture, Security &amp; Limits</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300 leading-relaxed">
          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-1.5">
            <h3 className="font-semibold text-white">Genuine Model Capabilities</h3>
            <p>
              Gemini TTS supports prebuilt speakers (<code className="text-indigo-300">Kore</code>, <code className="text-indigo-300">Zephyr</code>, <code className="text-indigo-300">Puck</code>, <code className="text-indigo-300">Charon</code>, <code className="text-indigo-300">Fenrir</code>), natural-language acting prompts, and FFmpeg speed/pause controls.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-1.5">
            <h3 className="font-semibold text-white">Clear Error Reporting</h3>
            <p>
              If Gemini hits a rate limit (HTTP 429) or is unavailable, the studio reports the exact reason clearly so you can retry or switch to Edge Free Fallback manually.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-white">
              <HardDrive className="w-3.5 h-3.5 text-slate-400" />
              <span>File Size &amp; Session Storage</span>
            </div>
            <p>
              Scripts support up to 15,000 characters and 10 characters per story. Temporary server renders expire after 30 minutes; IndexedDB caches your local history.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
