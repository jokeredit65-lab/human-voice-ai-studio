import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ConcreteProviderId, HardwareDiagnostics } from '../../src/shared/types.ts';

const execFileAsync = promisify(execFile);

const USAGE_FILE = path.resolve(process.cwd(), '.audio-cache', 'usage-stats.json');

export const SMART_PRIORITY_ORDER: ConcreteProviderId[] = [
  'gemini-tts',
  'cartesia-sonic',
  'maya2-native',
  'mithi-flash',
  'edge-tts',
];

export function isNonPlaceholderCredential(raw: string | undefined): boolean {
  const trimmed = raw?.trim() || '';
  if (!trimmed) return false;
  if (/^(MY_|YOUR_|REPLACE_|ENTER_|PLACEHOLDER|CHANGEME|TEST_KEY|DUMMY)/i.test(trimmed)) {
    return false;
  }
  return trimmed.length >= 6;
}

interface PersistedUsageStats {
  cartesia: {
    monthKey: string;
    requestsThisMonth: number;
    creditsUsedThisMonth: number;
    liveBalanceCredits: number | null;
    exhausted: boolean;
    keyInvalid?: boolean;
    lastError?: string;
  };
  gemini: {
    dayKey: string;
    requestsToday: number;
    charactersToday: number;
    exhausted: boolean;
    cooldownUntil?: number;
    lastError?: string;
  };
  local: {
    maya2Requests: number;
    maya2Chars: number;
    mithiRequests: number;
    mithiChars: number;
    edgeRequests: number;
    edgeChars: number;
  };
}

function getMonthKey(): string {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

function getDayKey(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function defaultStats(): PersistedUsageStats {
  return {
    cartesia: {
      monthKey: getMonthKey(),
      requestsThisMonth: 0,
      creditsUsedThisMonth: 0,
      liveBalanceCredits: null,
      exhausted: false,
    },
    gemini: {
      dayKey: getDayKey(),
      requestsToday: 0,
      charactersToday: 0,
      exhausted: false,
    },
    local: {
      maya2Requests: 0,
      maya2Chars: 0,
      mithiRequests: 0,
      mithiChars: 0,
      edgeRequests: 0,
      edgeChars: 0,
    },
  };
}

let statsCache: PersistedUsageStats | null = null;

function loadStatsSync(): PersistedUsageStats {
  if (!statsCache) {
    try {
      if (fs.existsSync(USAGE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8')) as Partial<PersistedUsageStats>;
        const base = defaultStats();
        statsCache = {
          cartesia: { ...base.cartesia, ...(parsed.cartesia ?? {}) },
          gemini: { ...base.gemini, ...(parsed.gemini ?? {}) },
          local: { ...base.local, ...(parsed.local ?? {}) },
        };
      } else {
        statsCache = defaultStats();
      }
    } catch {
      statsCache = defaultStats();
    }
  }

  // Roll over month/day windows automatically
  const curMonth = getMonthKey();
  if (statsCache.cartesia.monthKey !== curMonth) {
    statsCache.cartesia = {
      monthKey: curMonth,
      requestsThisMonth: 0,
      creditsUsedThisMonth: 0,
      liveBalanceCredits: null,
      exhausted: false,
    };
  }
  const curDay = getDayKey();
  if (statsCache.gemini.dayKey !== curDay) {
    statsCache.gemini = {
      dayKey: curDay,
      requestsToday: 0,
      charactersToday: 0,
      exhausted: false,
    };
  }

  return statsCache;
}

function saveStatsAsync(stats: PersistedUsageStats): void {
  void fsp
    .mkdir(path.dirname(USAGE_FILE), { recursive: true })
    .then(() => fsp.writeFile(USAGE_FILE, JSON.stringify(stats, null, 2), 'utf8'))
    .catch(() => undefined);
}

export function getCartesiaQuotaConfig() {
  const monthlyFreeLimit = Math.max(
    1000,
    Number(process.env.CARTESIA_FREE_MONTHLY_CREDITS) || 20000
  );
  const allowPaidOverage = (process.env.ALLOW_PAID_CARTESIA ?? 'false').trim().toLowerCase() === 'true';
  return { monthlyFreeLimit, allowPaidOverage };
}

export function getGeminiQuotaConfig() {
  const dailyFreeRpdLimit = Math.max(
    1,
    Number(process.env.GEMINI_FREE_RPD_LIMIT) || 15
  );
  const allowPaidOverage = (process.env.ALLOW_PAID_GEMINI ?? 'false').trim().toLowerCase() === 'true';
  return { dailyFreeRpdLimit, allowPaidOverage };
}

export function getCartesiaUsageSnapshot() {
  const s = loadStatsSync().cartesia;
  const { monthlyFreeLimit, allowPaidOverage } = getCartesiaQuotaConfig();
  const configured = isNonPlaceholderCredential(process.env.CARTESIA_API_KEY);

  const localRemaining = Math.max(0, monthlyFreeLimit - s.creditsUsedThisMonth);
  const remainingCredits =
    typeof s.liveBalanceCredits === 'number'
      ? Math.max(0, Math.min(s.liveBalanceCredits, allowPaidOverage ? s.liveBalanceCredits : localRemaining))
      : localRemaining;

  const exhausted = s.exhausted || (!allowPaidOverage && remainingCredits <= 0);

  return {
    configured,
    keyInvalid: Boolean(s.keyInvalid),
    monthKey: s.monthKey,
    monthlyFreeLimit,
    requestsThisMonth: s.requestsThisMonth,
    creditsUsedThisMonth: s.creditsUsedThisMonth,
    remainingCredits: configured && !s.keyInvalid ? remainingCredits : null,
    liveBalanceCredits: s.liveBalanceCredits,
    allowPaidOverage,
    exhausted,
    lastError: s.lastError,
  };
}

export function canUseCartesiaForChars(charCount: number): { allowed: boolean; reason?: string } {
  const snap = getCartesiaUsageSnapshot();
  if (!snap.configured) {
    return {
      allowed: false,
      reason: 'Optional provider Cartesia Sonic is not configured (set a valid CARTESIA_API_KEY on the server to activate).',
    };
  }
  if (snap.keyInvalid) {
    return {
      allowed: false,
      reason: snap.lastError || 'Provided CARTESIA_API_KEY is invalid or unauthorized. Optional Cartesia remains inactive.',
    };
  }
  if (snap.allowPaidOverage && !snap.exhausted) {
    return { allowed: true };
  }
  if (snap.exhausted || (snap.remainingCredits !== null && snap.remainingCredits <= 0)) {
    return {
      allowed: false,
      reason: `Cartesia free monthly quota exhausted (0/${snap.monthlyFreeLimit.toLocaleString()} credits remaining). Paid usage stays disabled (ALLOW_PAID_CARTESIA=false).`,
    };
  }
  if (snap.remainingCredits !== null && charCount > snap.remainingCredits) {
    return {
      allowed: false,
      reason: `Request needs ~${charCount.toLocaleString()} Cartesia credits, exceeding remaining free quota (${snap.remainingCredits.toLocaleString()} credits left).`,
    };
  }
  return { allowed: true };
}

export function recordCartesiaUsage(creditsDelta: number, liveBalance?: number | null): void {
  const stats = loadStatsSync();
  stats.cartesia.requestsThisMonth += 1;
  stats.cartesia.creditsUsedThisMonth += Math.max(0, Math.round(creditsDelta));
  stats.cartesia.keyInvalid = false;
  if (typeof liveBalance === 'number' && Number.isFinite(liveBalance)) {
    stats.cartesia.liveBalanceCredits = Math.max(0, Math.round(liveBalance));
  }
  const { monthlyFreeLimit, allowPaidOverage } = getCartesiaQuotaConfig();
  if (!allowPaidOverage && stats.cartesia.creditsUsedThisMonth >= monthlyFreeLimit) {
    stats.cartesia.exhausted = true;
    stats.cartesia.lastError = `Monthly free credit cap (${monthlyFreeLimit.toLocaleString()}) reached.`;
  } else {
    stats.cartesia.exhausted = false;
    stats.cartesia.lastError = undefined;
  }
  saveStatsAsync(stats);
}

export function updateCartesiaLiveBalance(liveBalance: number | null): void {
  const stats = loadStatsSync();
  stats.cartesia.liveBalanceCredits = liveBalance;
  stats.cartesia.keyInvalid = false;
  if (typeof liveBalance === 'number' && liveBalance <= 0) {
    stats.cartesia.exhausted = true;
  }
  saveStatsAsync(stats);
}

export function setCartesiaKeyValidity(isValid: boolean, errorMessage?: string): void {
  const stats = loadStatsSync();
  stats.cartesia.keyInvalid = !isValid;
  if (!isValid) {
    stats.cartesia.lastError =
      errorMessage || 'Provided CARTESIA_API_KEY was rejected by Cartesia. Optional Cartesia remains inactive.';
  } else if (stats.cartesia.lastError && /key|unauthorized|401|403/i.test(stats.cartesia.lastError)) {
    stats.cartesia.lastError = undefined;
  }
  saveStatsAsync(stats);
}

export function markCartesiaQuotaExhausted(message: string): void {
  const stats = loadStatsSync();
  stats.cartesia.exhausted = true;
  stats.cartesia.lastError = message;
  saveStatsAsync(stats);
}

export function getGeminiUsageSnapshot() {
  const s = loadStatsSync().gemini;
  const { dailyFreeRpdLimit, allowPaidOverage } = getGeminiQuotaConfig();
  const configured = isNonPlaceholderCredential(process.env.GEMINI_API_KEY);
  const remaining = Math.max(0, dailyFreeRpdLimit - s.requestsToday);
  const inCooldown = typeof s.cooldownUntil === 'number' && Date.now() < s.cooldownUntil;
  if (s.cooldownUntil && Date.now() >= s.cooldownUntil && remaining > 0) {
    s.cooldownUntil = undefined;
    s.exhausted = false;
  }
  const exhausted = s.exhausted || inCooldown || (!allowPaidOverage && remaining <= 0);
  return {
    configured,
    dayKey: s.dayKey,
    dailyFreeRpdLimit,
    requestsToday: s.requestsToday,
    charactersToday: s.charactersToday,
    remainingRequestsEstimate: configured ? remaining : null,
    allowPaidOverage,
    exhausted,
    lastError: s.lastError,
  };
}

export function canUseGeminiForRequest(): { allowed: boolean; reason?: string } {
  const snap = getGeminiUsageSnapshot();
  if (!snap.configured) {
    return { allowed: false, reason: 'GEMINI_API_KEY is not configured on the server.' };
  }
  if (!snap.allowPaidOverage && snap.exhausted) {
    return {
      allowed: false,
      reason: snap.lastError || `Gemini TTS free daily limit reached (${snap.requestsToday}/${snap.dailyFreeRpdLimit} requests today).`,
    };
  }
  return { allowed: true };
}

export function recordGeminiRequestUsage(charCount: number): void {
  const stats = loadStatsSync();
  stats.gemini.requestsToday += 1;
  stats.gemini.charactersToday += Math.max(0, charCount);
  stats.gemini.cooldownUntil = undefined;
  stats.gemini.lastError = undefined;
  const { dailyFreeRpdLimit, allowPaidOverage } = getGeminiQuotaConfig();
  if (!allowPaidOverage && stats.gemini.requestsToday >= dailyFreeRpdLimit) {
    stats.gemini.exhausted = true;
    stats.gemini.lastError = `Daily free-tier safety limit (${dailyFreeRpdLimit} requests/day) reached.`;
  }
  saveStatsAsync(stats);
}

export function markGeminiExhausted(message: string): void {
  const stats = loadStatsSync();
  const { dailyFreeRpdLimit } = getGeminiQuotaConfig();
  const isDailyOrHardCap =
    stats.gemini.requestsToday >= dailyFreeRpdLimit ||
    /daily|per day|billing|exceeded your current quota/i.test(message);
  if (isDailyOrHardCap) {
    stats.gemini.exhausted = true;
    stats.gemini.cooldownUntil = undefined;
  } else {
    stats.gemini.cooldownUntil = Date.now() + 65_000;
  }
  stats.gemini.lastError = message;
  saveStatsAsync(stats);
}

export function recordLocalProviderUsage(
  providerId: 'maya2-native' | 'mithi-flash' | 'edge-tts',
  charCount: number
): void {
  const stats = loadStatsSync();
  if (providerId === 'maya2-native') {
    stats.local.maya2Requests += 1;
    stats.local.maya2Chars += Math.max(0, charCount);
  } else if (providerId === 'mithi-flash') {
    stats.local.mithiRequests += 1;
    stats.local.mithiChars += Math.max(0, charCount);
  } else {
    stats.local.edgeRequests += 1;
    stats.local.edgeChars += Math.max(0, charCount);
  }
  saveStatsAsync(stats);
}

export function getLocalProviderUsageSnapshot() {
  return loadStatsSync().local;
}

let cachedHardware: HardwareDiagnostics | null = null;
let cachedHardwareAt = 0;

export async function getHardwareDiagnostics(forceRefresh = false): Promise<HardwareDiagnostics> {
  const now = Date.now();
  if (!forceRefresh && cachedHardware && now - cachedHardwareAt < 30000) {
    return cachedHardware;
  }

  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));
  const cpuCount = os.cpus().length;
  const platform = os.platform();
  const arch = os.arch();

  let gpuDetected = false;
  let gpuName: string | undefined;
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader'],
      { timeout: 2500 }
    );
    const trimmed = stdout.trim();
    if (trimmed) {
      gpuDetected = true;
      gpuName = trimmed.split('\n')[0].trim();
    }
  } catch {
    gpuDetected = false;
  }

  let pythonVersion: string | undefined;
  let torchInstalled = false;
  try {
    const { stdout } = await execFileAsync('python3', ['--version'], { timeout: 2000 });
    pythonVersion = stdout.trim().replace(/^Python\s+/i, '');
    await execFileAsync('python3', ['-c', 'import torch'], { timeout: 3000 });
    torchInstalled = true;
  } catch {
    torchInstalled = false;
  }

  const mithiDir = process.env.MITHI_MODEL_DIR?.trim() || '';
  const mithiWeightsPresent = Boolean(
    mithiDir && fs.existsSync(path.join(path.resolve(mithiDir), 'config.json'))
  );
  const maya2EndpointConfigured = Boolean(process.env.MAYA2_SERVER_URL?.trim());
  const mithiEndpointConfigured = Boolean(process.env.MITHI_SERVER_URL?.trim());

  const canRunMaya2Locally = gpuDetected && totalRamGb >= 12;
  const canRunMithiLocally = mithiEndpointConfigured;

  const androidCompatibilityNote =
    'Android phones cannot run Maya 2 Native directly (requires Linux + NVIDIA CUDA 12.8 GPU with ~9.2 GB peak VRAM). Your phone works seamlessly with Primary Gemini Free Tier and Edge Free Fallback, plus any optional self-hosted Maya 2 or Mithi server URL configured on the backend.';

  const recommendationNote = maya2EndpointConfigured || mithiEndpointConfigured
    ? 'Optional self-hosted endpoint URL configured alongside Primary Gemini Free Tier and Edge Free Fallback.'
    : `Current host has ${totalRamGb} GB RAM, ${cpuCount} vCPU, and ${gpuDetected ? 'NVIDIA GPU' : 'no CUDA GPU'}. Primary Gemini TTS & Edge Free Fallback run immediately with zero local GPU; optional Maya 2 (MAYA2_SERVER_URL) and Mithi (MITHI_SERVER_URL) activate only when their server URLs are configured.`;

  cachedHardware = {
    platform,
    arch,
    cpuCount,
    totalRamGb,
    freeRamGb,
    gpuDetected,
    gpuName,
    pythonVersion,
    torchInstalled,
    mithiWeightsPresent,
    maya2EndpointConfigured,
    mithiEndpointConfigured,
    canRunMaya2Locally,
    canRunMithiLocally,
    androidCompatibilityNote,
    recommendationNote,
  };
  cachedHardwareAt = now;
  return cachedHardware;
}
