import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { ConcreteProviderId, ProviderId, UsageDashboardResponse } from '../shared/types.ts';
import { fetchUsageDashboard } from '../utils/api.ts';

interface ProviderUsageViewProps {
  selectedProviderId: ProviderId;
  onSelectProvider: (providerId: ProviderId) => void;
  onOpenTTS: () => void;
}

const ENGINE_LABELS: Record<ConcreteProviderId, string> = {
  'gemini-tts': '1. Gemini TTS (Primary · Free Quota Guard)',
  'cartesia-sonic': '2. Cartesia Sonic (Optional · Valid Key)',
  'maya2-native': '3. Maya 2 Native (Optional · Server URL)',
  'mithi-flash': '4. Mithi v1/v2 Flash (Optional · Server URL)',
  'edge-tts': '5. Edge Neural TTS (Always-Free Fallback)',
};

export const ProviderUsageView: React.FC<ProviderUsageViewProps> = ({
  selectedProviderId,
  onSelectProvider,
  onOpenTTS,
}) => {
  const [usage, setUsage] = useState<UsageDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadUsage = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchUsageDashboard();
      setUsage(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load provider usage dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsage();
  }, []);

  const cartesiaPct =
    usage && usage.cartesia.monthlyFreeLimit > 0
      ? Math.min(100, Math.round((usage.cartesia.creditsUsedThisMonth / usage.cartesia.monthlyFreeLimit) * 100))
      : 0;

  const geminiPct =
    usage && usage.gemini.dailyFreeRpdLimit > 0
      ? Math.min(100, Math.round((usage.gemini.requestsToday / usage.gemini.dailyFreeRpdLimit) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">
            Provider &amp; Free Usage Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Smart Free Routing priority, real monthly/daily quota guards, hardware compatibility, and zero unexpected billing protection.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadUsage()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:border-indigo-500/60 min-h-[44px] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh Telemetry'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectProvider('smart-auto');
              onOpenTTS();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:from-indigo-500 hover:to-violet-500 min-h-[44px] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Use Smart Free Auto</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {usage && (
        <>
          {/* Smart Free Usage Priority Chain */}
          <section className="rounded-2xl border border-indigo-500/30 bg-[#111524] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-white font-display">
                    Smart Free Usage Routing Chain
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">{usage.activeSmartReason}</p>
                </div>
              </div>
              <span className="text-xs font-medium text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-lg px-3 py-1.5 self-start sm:self-auto">
                Active Auto Winner: {usage.activeSmartEngine}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
              {usage.smartPriorityOrder.map((engineId) => {
                const isWinner = usage.activeSmartEngine === engineId;
                const cap = usage.providers.find((p) => p.id === engineId);
                return (
                  <div
                    key={engineId}
                    className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                      isWinner
                        ? 'border-emerald-500/60 bg-emerald-950/25 text-white'
                        : 'border-slate-800 bg-[#0B0E18] text-slate-400'
                    }`}
                  >
                    <div className="font-semibold text-slate-100 leading-snug">
                      {ENGINE_LABELS[engineId]}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {cap?.available ? (
                        <span className="text-emerald-400 font-medium">Available</span>
                      ) : cap?.configured ? (
                        <span className="text-amber-300 font-medium">Quota Paused</span>
                      ) : (
                        <span className="text-slate-500">Not Configured</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Cloud Free Quota Guards (Cartesia + Gemini) */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Cartesia Sonic Free Credits */}
            <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-violet-400" />
                  <h2 className="text-base font-semibold text-white font-display">
                    Cartesia Sonic Free Quota
                  </h2>
                </div>
                <span
                  className={`text-xs font-medium px-2.5 py-1 rounded-lg border ${
                    usage.cartesia.configured && !usage.cartesia.exhausted
                      ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-300'
                      : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  {!usage.cartesia.configured
                    ? 'Optional · Key Not Set'
                    : usage.cartesia.exhausted
                    ? 'Free Quota Guarded'
                    : 'Within Free Credits'}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">
                    Monthly Free Credits ({usage.cartesia.monthKey})
                  </span>
                  <span className="font-mono-num text-indigo-300">
                    {usage.cartesia.creditsUsedThisMonth.toLocaleString()} /{' '}
                    {usage.cartesia.monthlyFreeLimit.toLocaleString()} used
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-violet-500"
                    style={{ width: `${cartesiaPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-400 font-mono-num">
                  <span>
                    Remaining:{' '}
                    {usage.cartesia.remainingCredits !== null
                      ? `${usage.cartesia.remainingCredits.toLocaleString()} credits`
                      : 'N/A (no server key)'}
                  </span>
                  <span>
                    Paid Auto-Charge: {usage.cartesia.allowPaidOverage ? 'Enabled' : 'OFF (Protected)'}
                  </span>
                </div>
              </div>

              {usage.cartesia.liveBalanceCredits !== null && (
                <p className="text-xs text-emerald-300 font-mono-num">
                  Live Cartesia API Balance: {usage.cartesia.liveBalanceCredits.toLocaleString()} credits
                </p>
              )}
              {usage.cartesia.lastError && (
                <p className="text-xs text-amber-300">{usage.cartesia.lastError}</p>
              )}
              <p className="text-xs text-slate-400 leading-relaxed">
                Free tier includes ~20,000 credits/month (~1 credit per character). When remaining credits reach 0 or cannot fit a script, the router automatically switches to free/local engines without activating paid billing.
              </p>
            </div>

            {/* Gemini TTS Free Daily Quota Guard */}
            <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-indigo-400" />
                  <h2 className="text-base font-semibold text-white font-display">
                    Gemini TTS Daily Free Guard
                  </h2>
                </div>
                <span
                  className={`text-xs font-medium px-2.5 py-1 rounded-lg border ${
                    usage.gemini.configured && !usage.gemini.exhausted
                      ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-300'
                      : 'border-amber-500/35 bg-amber-950/30 text-amber-200'
                  }`}
                >
                  {!usage.gemini.configured
                    ? 'Server Key Missing'
                    : usage.gemini.exhausted
                    ? 'Daily Limit Reached'
                    : 'Free Guard Active'}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Daily Requests ({usage.gemini.dayKey})</span>
                  <span className="font-mono-num text-indigo-300">
                    {usage.gemini.requestsToday} / {usage.gemini.dailyFreeRpdLimit} requests
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-violet-500"
                    style={{ width: `${geminiPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-400 font-mono-num">
                  <span>
                    Remaining Today:{' '}
                    {usage.gemini.remainingRequestsEstimate !== null
                      ? `${usage.gemini.remainingRequestsEstimate} req`
                      : 'N/A'}
                  </span>
                  <span>
                    Paid Auto-Charge: {usage.gemini.allowPaidOverage ? 'Enabled' : 'OFF (Protected)'}
                  </span>
                </div>
              </div>

              {usage.gemini.lastError && (
                <p className="text-xs text-amber-300">{usage.gemini.lastError}</p>
              )}
              <p className="text-xs text-slate-400 leading-relaxed">
                Preview Gemini TTS models have strict free-tier RPM (~3–10) &amp; RPD limits and 5 native voices (Kore, Zephyr, Puck, Charon, Fenrir). Requests are tracked locally and fall back to Edge Neural TTS automatically on 429 or daily cap.
              </p>
            </div>
          </section>

          {/* All 6 Engine Cards + Voice/Hardware Disclosures */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-indigo-400" />
              <h2 className="text-base font-semibold text-white font-display">
                Configured Engines, Voice Counts &amp; Limits
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {usage.providers.map((prov) => {
                const isSelected = prov.id === selectedProviderId;
                return (
                  <div
                    key={prov.id}
                    className={`rounded-2xl border p-4 space-y-2.5 flex flex-col justify-between ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-950/20'
                        : 'border-slate-800/80 bg-[#111524]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-white font-display">
                          {prov.name}
                        </h3>
                        {prov.available ? (
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                          </span>
                        ) : !prov.configured ? (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-300 shrink-0">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-300" /> Not Configured
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-300 shrink-0">
                            <AlertTriangle className="w-3.5 h-3.5" /> Standby
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">{prov.description}</p>

                      {prov.envVarName && (
                        <p className="text-[11px] font-mono-num text-slate-400">
                          Env: {prov.envVarName} ({prov.tier === 'primary' ? 'Primary' : 'Optional'})
                        </p>
                      )}

                      {prov.voiceLimitNote && (
                        <p className="text-[11px] text-indigo-300 leading-relaxed">
                          Voices: {prov.voiceLimitNote}
                        </p>
                      )}

                      {prov.hardwareRequirementNote && (
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          Host: {prov.hardwareRequirementNote}
                        </p>
                      )}

                      {prov.error && (
                        <p className="text-[11px] text-amber-300 leading-relaxed">{prov.error}</p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono-num text-slate-400">
                        {prov.usage
                          ? `${prov.usage.requestsCount} req · ${prov.usage.charactersCount.toLocaleString()} chars`
                          : `${prov.voiceCount} voices`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProvider(prov.id);
                          onOpenTTS();
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[34px] cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white'
                            : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-indigo-500/60'
                        }`}
                      >
                        {isSelected ? 'Active in TTS' : 'Select'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Hardware & Android Compatibility Diagnostics */}
          <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-violet-400" />
              <h2 className="text-base font-semibold text-white font-display">
                Server Hardware &amp; Android Compatibility Check
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3">
                <div className="text-slate-400">Host CPU / Arch</div>
                <div className="mt-1 font-semibold text-white font-mono-num">
                  {usage.hardware.cpuCount} vCPU · {usage.hardware.arch}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3">
                <div className="text-slate-400">System RAM</div>
                <div className="mt-1 font-semibold text-white font-mono-num">
                  {usage.hardware.totalRamGb} GB ({usage.hardware.freeRamGb} GB free)
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3">
                <div className="text-slate-400">NVIDIA CUDA GPU</div>
                <div
                  className={`mt-1 font-semibold ${
                    usage.hardware.gpuDetected ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {usage.hardware.gpuDetected ? usage.hardware.gpuName : 'Not Detected'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3">
                <div className="text-slate-400">Python / PyTorch</div>
                <div className="mt-1 font-semibold text-white font-mono-num">
                  {usage.hardware.pythonVersion || 'Missing'} ·{' '}
                  {usage.hardware.torchInstalled ? 'Torch Ready' : 'No PyTorch'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-1">
                <div className="font-semibold text-indigo-300">Local Model Readiness</div>
                <p className="text-slate-300 leading-relaxed">{usage.hardware.recommendationNote}</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-violet-300">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Android Phone Compatibility</span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  {usage.hardware.androidCompatibilityNote}
                </p>
              </div>
            </div>
          </section>

          {/* Beginner-Friendly Environment Variables Summary */}
          <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-5 space-y-3">
            <h2 className="text-base font-semibold text-white font-display">
              Server Environment Variables (Mandatory vs Optional)
            </h2>
            <p className="text-xs text-slate-400">
              Startup is never blocked when optional provider keys or server URLs are missing. Paid overages stay disabled unless you explicitly change them.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-emerald-500/25 bg-[#0B0E18] p-3 space-y-1">
                <div className="font-semibold text-emerald-300">Primary &amp; Free Safety Defaults</div>
                <div className="font-mono-num text-slate-200">GEMINI_API_KEY — Primary (Recommended, fallback works without it)</div>
                <div className="font-mono-num text-slate-300">GEMINI_FREE_RPD_LIMIT — Optional (default: &quot;15&quot;)</div>
                <div className="font-mono-num text-slate-300">ALLOW_PAID_GEMINI — Optional (must stay &quot;false&quot;)</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0B0E18] p-3 space-y-1">
                <div className="font-semibold text-indigo-300">Optional Providers (Only Active When Set)</div>
                <div className="font-mono-num text-slate-300">CARTESIA_API_KEY — Optional (activates Cartesia Sonic only if valid)</div>
                <div className="font-mono-num text-slate-300">ALLOW_PAID_CARTESIA — Optional (must stay &quot;false&quot;)</div>
                <div className="font-mono-num text-slate-300">MAYA2_SERVER_URL — Optional (Maya 2 GPU server URL)</div>
                <div className="font-mono-num text-slate-300">MITHI_SERVER_URL — Optional (Mithi Flash server URL)</div>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
