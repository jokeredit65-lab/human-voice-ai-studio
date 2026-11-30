import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AudioWaveform,
  FlaskConical,
  Gauge,
  History,
  Home,
  Library,
  Mic,
  Settings,
  Users,
} from 'lucide-react';
import { AudioHistoryView } from './components/AudioHistoryView.tsx';
import { HomeView, type NavSection } from './components/HomeView.tsx';
import { MultiVoiceStudioView } from './components/MultiVoiceStudioView.tsx';
import { PronunciationLabView } from './components/PronunciationLabView.tsx';
import { ProviderUsageView } from './components/ProviderUsageView.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TextToSpeechView } from './components/TextToSpeechView.tsx';
import { VoiceLibraryView } from './components/VoiceLibraryView.tsx';
import { VoiceCloneView } from './components/VoiceCloneView.tsx';
import { PERMANENT_VOICE_PROFILES } from './shared/permanentVoices.ts';
import {
  CHARACTER_COLORS,
  DEFAULT_GEMINI_CHARACTERS,
  DEFAULT_PRONUNCIATION_RULES,
  DEFAULT_STORY_CHARACTERS,
  DEFAULT_STUDIO_SETTINGS,
  SAMPLE_MULTI_SCRIPT,
  getDeliveryPresetById,
} from './shared/presets.ts';
import type {
  CharacterLanguage,
  DialogueSegment,
  GeneratedAudioResult,
  HealthResponse,
  LanguagePreference,
  PronunciationRule,
  ProsodySettings,
  ProviderCapabilities,
  ProviderId,
  StoryCharacter,
  StudioSettings,
  VoiceInfo,
} from './shared/types.ts';
import { deleteServerAudio, fetchHealth, fetchProviders, fetchVoices } from './utils/api.ts';
import {
  clearHistoryIndexedDB,
  deleteHistoryEntryFromIndexedDB,
  loadHistoryFromIndexedDB,
  saveHistoryEntryToIndexedDB,
  type HistoryAudioEntry,
} from './utils/audioStorage.ts';

const PRONUNCIATION_RULES_STORAGE_KEY = 'hv_studio_pronunciation_rules_v1';
const STUDIO_SETTINGS_STORAGE_KEY = 'hv_studio_settings_v1';

const PRIMARY_NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
  { id: 'tts', label: 'TTS Studio', shortLabel: 'TTS', icon: Mic },
  { id: 'multi', label: 'Multi Character', shortLabel: 'Multi', icon: Users },
  { id: 'library', label: 'Voice Library', shortLabel: 'Voices', icon: Library },
  { id: 'clone', label: 'Voice Cloning', shortLabel: 'Clone', icon: Mic },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

const TOOL_NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'providers', label: 'Providers & Usage', icon: Gauge },
  { id: 'lab', label: 'Pronunciation Lab', icon: FlaskConical },
  { id: 'history', label: 'Audio History', icon: History },
];

function loadInitialSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(STUDIO_SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioSettings>;
      return { ...DEFAULT_STUDIO_SETTINGS, ...parsed };
    }
  } catch {
    // Fallback
  }
  return DEFAULT_STUDIO_SETTINGS;
}

function buildInitialSegments(defaultPauseMs: number): DialogueSegment[] {
  const lines = SAMPLE_MULTI_SCRIPT.split('\n').filter((l) => l.trim().length > 0);
  return lines.map((line, idx) => {
    const m = /^\[([^\]]+)\]\s*:\s*(.+)$/.exec(line.trim());
    const label = m ? m[1].trim() : 'NARRATOR';
    const text = m ? m[2].trim() : line.trim();
    const matched =
      DEFAULT_STORY_CHARACTERS.find((c) => c.name === label) ?? DEFAULT_STORY_CHARACTERS[0];
    return {
      id: `init-seg-${idx}`,
      characterId: matched.id,
      speakerLabel: label,
      text,
      pauseAfterMs: defaultPauseMs,
    };
  });
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('home');

  const [studioSettings, setStudioSettings] = useState<StudioSettings>(loadInitialSettings);

  useEffect(() => {
    try {
      localStorage.setItem(STUDIO_SETTINGS_STORAGE_KEY, JSON.stringify(studioSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [studioSettings]);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [providers, setProviders] = useState<ProviderCapabilities[]>([]);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const [selectedProviderId, setSelectedProviderId] = useState<ProviderId>('smart-auto');
  const [voicesByProvider, setVoicesByProvider] = useState<Partial<Record<ProviderId, VoiceInfo[]>>>({
    'smart-auto': PERMANENT_VOICE_PROFILES,
    'edge-tts': PERMANENT_VOICE_PROFILES,
  });
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [voicesError, setVoicesError] = useState<string | null>(null);

  // Single TTS state seeded from StudioSettings
  const [ttsTitle, setTtsTitle] = useState('Natural Hindi, Bengali & English Narration');
  const [ttsScript, setTtsScript] = useState(
    'आज मैं तुम्हें एक बहुत ही मजेदार कहानी सुनाने वाला हूँ। এবার বাংলাতেও শুনুন — আজ আমি তোমাদের একটা খুব মজার গল্প শোনাতে চলেছি।\n\nToday, I am going to tell you a very interesting story.'
  );
  const [ttsVoiceId, setTtsVoiceId] = useState('hi-IN-MadhurNeural');
  const [ttsLanguagePref, setTtsLanguagePref] = useState<LanguagePreference>(
    () => studioSettings.defaultLanguage
  );
  const [ttsProsody, setTtsProsody] = useState<ProsodySettings>(() => {
    const p = getDeliveryPresetById(studioSettings.defaultPresetId);
    return {
      rate: studioSettings.defaultSpeed,
      pitchHz: studioSettings.defaultPitchHz,
      volumePct: 100,
      pauseMs: studioSettings.defaultPauseMs ?? p.pauseMs,
      presetId: p.id,
      naturalness: studioSettings.defaultNaturalness,
      breathingPauses: studioSettings.breathingPauses,
      stylePrompt: p.geminiStylePrompt,
    };
  });

  // Multi-Character state
  const [characters, setCharacters] = useState<StoryCharacter[]>(DEFAULT_STORY_CHARACTERS);
  const [multiRawScript, setMultiRawScript] = useState(SAMPLE_MULTI_SCRIPT);
  const [multiSegments, setMultiSegments] = useState<DialogueSegment[]>(() =>
    buildInitialSegments(studioSettings.defaultPauseMs)
  );
  const [storyTitle, setStoryTitle] = useState('Multilingual Jungle Story');
  const [globalPauseMs, setGlobalPauseMs] = useState(studioSettings.defaultPauseMs);

  // Active Audio Studio track + Session History + Custom Pronunciation Dictionary
  const [activeAudio, setActiveAudio] = useState<GeneratedAudioResult | null>(null);
  const [activeBlob, setActiveBlob] = useState<Blob | undefined>(undefined);
  const [customFileName, setCustomFileName] = useState(studioSettings.defaultFilePrefix);
  const [historyEntries, setHistoryEntries] = useState<HistoryAudioEntry[]>([]);
  const [pronunciationRules, setPronunciationRules] = useState<PronunciationRule[]>(() => {
    try {
      const saved = localStorage.getItem(PRONUNCIATION_RULES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as PronunciationRule[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Fallback to defaults
    }
    return DEFAULT_PRONUNCIATION_RULES;
  });

  useEffect(() => {
    try {
      localStorage.setItem(PRONUNCIATION_RULES_STORAGE_KEY, JSON.stringify(pronunciationRules));
    } catch {
      // Ignore storage quota errors
    }
  }, [pronunciationRules]);

  const handleUpdateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setStudioSettings((prev) => {
      const next = { ...prev, ...patch };
      if (patch.defaultPauseMs !== undefined) {
        setGlobalPauseMs(patch.defaultPauseMs);
      }
      if (patch.defaultFilePrefix !== undefined) {
        setCustomFileName(patch.defaultFilePrefix);
      }
      return next;
    });
  }, []);

  const handleApplyDefaultsToStudio = useCallback(() => {
    const preset = getDeliveryPresetById(studioSettings.defaultPresetId);
    setTtsLanguagePref(studioSettings.defaultLanguage);
    setTtsProsody((prev) => ({
      ...prev,
      rate: studioSettings.defaultSpeed,
      pitchHz: studioSettings.defaultPitchHz,
      presetId: preset.id,
      naturalness: studioSettings.defaultNaturalness,
      breathingPauses: studioSettings.breathingPauses,
      pauseMs: studioSettings.defaultPauseMs,
      stylePrompt: preset.geminiStylePrompt,
    }));
    setGlobalPauseMs(studioSettings.defaultPauseMs);
    setCustomFileName(studioSettings.defaultFilePrefix);
  }, [studioSettings]);

  const loadVoicesForProvider = useCallback(async (providerId: ProviderId, force = false) => {
    setVoicesLoading(true);
    setVoicesError(null);
    try {
      const res = await fetchVoices({ provider: providerId });
      setVoicesByProvider((prev) => ({ ...prev, [providerId]: res.voices }));
      return res.voices;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch voices.';
      setVoicesError(msg);
      if (providerId === 'edge-tts') {
        setVoicesByProvider((prev) => ({ ...prev, 'edge-tts': PERMANENT_VOICE_PROFILES }));
        return PERMANENT_VOICE_PROFILES;
      }
      if (force) {
        setVoicesByProvider((prev) => ({ ...prev, [providerId]: [] }));
      }
      return [];
    } finally {
      setVoicesLoading(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const [h, provRes] = await Promise.all([fetchHealth(), fetchProviders().catch(() => null)]);
      setHealth(h);
      const list = provRes?.providers ?? h.providers ?? [];
      setProviders(list);
      return list;
    } catch {
      setHealth(null);
      return [];
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await loadHealth();
      const initialId: ProviderId = 'smart-auto';
      setSelectedProviderId(initialId);

      const [initialVoices] = await Promise.all([
        loadVoicesForProvider(initialId),
        loadVoicesForProvider('edge-tts'),
      ]);

      if (initialVoices.length > 0) {
        const defaultVoice =
          initialVoices.find((v) => v.id === 'hi-IN-MadhurNeural')?.id ?? initialVoices[0].id;
        setTtsVoiceId(defaultVoice);
      }
    })();

    void loadHistoryFromIndexedDB().then((items) => {
      if (items.length > 0) setHistoryEntries(items);
    });
  }, [loadHealth, loadVoicesForProvider]);

  const handleSelectProvider = useCallback(
    async (nextProviderId: ProviderId) => {
      setSelectedProviderId(nextProviderId);
      setVoicesError(null);
      const cap = providers.find((p) => p.id === nextProviderId);
      const defaultModelId = cap?.models?.[0]?.id;
      setTtsProsody((p) => ({ ...p, modelId: defaultModelId }));

      const existing = voicesByProvider[nextProviderId];
      const loaded =
        existing && existing.length > 0
          ? existing
          : await loadVoicesForProvider(nextProviderId);

      if (loaded.length > 0) {
        const preferred =
          nextProviderId === 'edge-tts' || nextProviderId === 'smart-auto'
            ? loaded.find((v) => v.id === 'hi-IN-MadhurNeural')?.id ?? loaded[0].id
            : loaded[0].id;
        setTtsVoiceId(preferred);
      } else {
        setTtsVoiceId('');
      }
    },
    [providers, voicesByProvider, loadVoicesForProvider]
  );

  const activeVoices = useMemo(
    () => voicesByProvider[selectedProviderId] ?? [],
    [voicesByProvider, selectedProviderId]
  );

  const handleAudioGenerated = useCallback(
    (result: GeneratedAudioResult, blob: Blob | undefined, fileName: string) => {
      setActiveAudio(result);
      setActiveBlob(blob);
      setCustomFileName(fileName);

      const entry: HistoryAudioEntry = {
        result,
        customFileName: fileName,
        mp3Blob: blob,
      };
      setHistoryEntries((prev) => [entry, ...prev.filter((e) => e.result.id !== result.id)]);
      void saveHistoryEntryToIndexedDB(entry);
      void loadHealth();
    },
    [loadHealth]
  );

  const handleRenameHistory = (id: string, newName: string) => {
    setHistoryEntries((prev) =>
      prev.map((entry) => {
        if (entry.result.id !== id) return entry;
        const updated = { ...entry, customFileName: newName };
        void saveHistoryEntryToIndexedDB(updated);
        return updated;
      })
    );
    if (activeAudio?.id === id) {
      setCustomFileName(newName);
    }
  };

  const handleDeleteHistory = (id: string) => {
    setHistoryEntries((prev) => prev.filter((e) => e.result.id !== id));
    void deleteHistoryEntryFromIndexedDB(id);
    void deleteServerAudio(id);
    if (activeAudio?.id === id) {
      setActiveAudio(null);
      setActiveBlob(undefined);
    }
  };

  const handleClearHistory = () => {
    for (const e of historyEntries) {
      void deleteServerAudio(e.result.id);
    }
    setHistoryEntries([]);
    void clearHistoryIndexedDB();
  };

  const handleAddVoiceToMultiCast = (voice: VoiceInfo) => {
    if (characters.length >= 10) {
      setActiveNav('multi');
      return;
    }
    const lang: CharacterLanguage =
      voice.locale && voice.locale !== 'multilingual' ? voice.locale : 'hi-IN';
    const provCap = providers.find((p) => p.id === voice.providerId);
    const newChar: StoryCharacter = {
      id: `char-${Date.now()}`,
      name: voice.name.toUpperCase().slice(0, 18),
      providerId: voice.providerId,
      modelId: provCap?.models?.[0]?.id,
      language: lang,
      gender: voice.gender === 'Female' ? 'Female' : 'Male',
      voiceId: voice.id,
      speed: studioSettings.defaultSpeed,
      pitchHz: studioSettings.defaultPitchHz,
      volumePct: 100,
      styleId: studioSettings.defaultPresetId,
      colorHex: CHARACTER_COLORS[characters.length % CHARACTER_COLORS.length],
      usePronunciationDict: true,
    };
    setCharacters((prev) => [...prev, newChar]);
    setActiveNav('multi');
  };

  const allNavMeta = [...PRIMARY_NAV_ITEMS, ...TOOL_NAV_ITEMS];
  const activeNavMeta = allNavMeta.find((n) => n.id === activeNav) ?? PRIMARY_NAV_ITEMS[0];
  const geminiReady = Boolean(providers.find((p) => p.id === 'gemini-tts' && p.configured && p.available));

  return (
    <div className="min-h-screen bg-[#090B12] text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 border-r border-slate-800/80 bg-[#0C0F1A]">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-800/80">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shrink-0">
            <AudioWaveform className="w-4 h-4 text-white" />
          </div>
          <span className="text-sm font-bold tracking-tight text-white font-display whitespace-nowrap truncate">
            HUMAN VOICE AI STUDIO
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Studio Navigation">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors min-h-[44px] whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-indigo-600/20 text-white border border-indigo-500/40'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-violet-400' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-3 mt-3 border-t border-slate-800/70 space-y-1">
            {TOOL_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-medium transition-colors min-h-[40px] whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-indigo-600/20 text-white border border-indigo-500/40'
                      : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-violet-400' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                  {item.id === 'history' && historyEntries.length > 0 && (
                    <span className="ml-auto text-xs font-mono-num text-slate-400">
                      {historyEntries.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="text-xs text-slate-400 space-y-0.5">
            <div className="font-medium text-slate-300">
              {providers.find((p) => p.id === selectedProviderId)?.shortName ?? 'Cloud Neural TTS'}
            </div>
            <div>
              {geminiReady ? 'Gemini AI + 10 Permanent Voices' : '10 Permanent Voices Ready'}
            </div>
          </div>
          <PWAInstallButton />
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 md:pl-60 flex flex-col min-h-screen">
        {/* Top Header Bar (50px mobile <= 15% sticky budget with 56px bottom nav) */}
        <header className="sticky top-0 z-30 h-[50px] md:h-16 border-b border-slate-800/80 bg-[#090B12]/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="md:hidden w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shrink-0">
              <AudioWaveform className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="md:hidden text-sm font-bold text-white font-display whitespace-nowrap truncate">
              HUMAN VOICE AI STUDIO
            </span>
            <span className="hidden md:inline text-sm font-semibold text-slate-200 font-display whitespace-nowrap">
              {activeNavMeta.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveNav('providers')}
              aria-label="Open Providers and Usage Dashboard"
              className="md:hidden inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-indigo-200 min-h-[34px] cursor-pointer"
            >
              <Gauge className="w-3.5 h-3.5 text-emerald-400" />
              <span>Usage</span>
            </button>
            <div className="md:hidden">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => setActiveNav(activeNav === 'multi' ? 'tts' : 'multi')}
              className="hidden sm:inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white hover:from-indigo-500 hover:to-violet-500 transition-colors whitespace-nowrap shrink-0 min-h-[38px] cursor-pointer"
            >
              {activeNav === 'multi' ? 'Open TTS Studio' : 'Create New Story'}
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 pb-24 md:pb-10">
          {activeNav === 'home' && (
            <HomeView
              health={health}
              providers={providers}
              recentEntries={historyEntries}
              onNavigate={setActiveNav}
              onCreateNewStory={() => {
                setMultiRawScript('');
                setMultiSegments([]);
                setStoryTitle('New AI Story');
                setActiveNav('multi');
              }}
              onSelectHistoryEntry={(entry) => {
                setActiveAudio(entry.result);
                setActiveBlob(entry.mp3Blob);
                setCustomFileName(entry.customFileName);
                setActiveNav(entry.result.mode === 'multi' ? 'multi' : 'tts');
              }}
              onLoadTTSTemplate={(title, text, voiceId, presetId, langPref) => {
                setTtsTitle(title);
                setTtsScript(text);
                if (selectedProviderId === 'edge-tts') {
                  setTtsVoiceId(voiceId);
                }
                setTtsLanguagePref(langPref ?? 'auto');
                const preset = getDeliveryPresetById(presetId);
                setTtsProsody((p) => ({
                  ...p,
                  presetId,
                  pauseMs: preset.pauseMs,
                  stylePrompt: preset.geminiStylePrompt,
                }));
                setActiveNav('tts');
              }}
              onLoadMultiSample={() => {
                setMultiRawScript(SAMPLE_MULTI_SCRIPT);
                setMultiSegments(buildInitialSegments(globalPauseMs));
                setActiveNav('multi');
              }}
            />
          )}

          {activeNav === 'tts' && (
            <TextToSpeechView
              providers={providers}
              selectedProviderId={selectedProviderId}
              onSelectProvider={(id) => void handleSelectProvider(id)}
              voices={activeVoices}
              voicesLoading={voicesLoading}
              voicesError={voicesError}
              onRefreshVoices={() => void loadVoicesForProvider(selectedProviderId, true)}
              scriptTitle={ttsTitle}
              setScriptTitle={setTtsTitle}
              scriptText={ttsScript}
              setScriptText={setTtsScript}
              selectedVoiceId={ttsVoiceId}
              setSelectedVoiceId={setTtsVoiceId}
              languagePref={ttsLanguagePref}
              setLanguagePref={setTtsLanguagePref}
              prosody={ttsProsody}
              setProsody={setTtsProsody}
              audioQuality={studioSettings.defaultAudioQuality}
              defaultFilePrefix={studioSettings.defaultFilePrefix}
              pronunciationRules={pronunciationRules}
              onOpenPronunciationLab={() => setActiveNav('lab')}
              onOpenSettings={() => setActiveNav('settings')}
              onOpenProviders={() => setActiveNav('providers')}
              activeAudio={activeAudio}
              activeBlob={activeBlob}
              customFileName={customFileName}
              setCustomFileName={setCustomFileName}
              onAudioGenerated={handleAudioGenerated}
            />
          )}

          {activeNav === 'multi' && (
            <MultiVoiceStudioView
              providers={providers}
              voicesByProvider={voicesByProvider}
              onLoadProviderVoices={(pid) => void loadVoicesForProvider(pid)}
              characters={characters}
              setCharacters={setCharacters}
              rawScript={multiRawScript}
              setRawScript={setMultiRawScript}
              segments={multiSegments}
              setSegments={setMultiSegments}
              storyTitle={storyTitle}
              setStoryTitle={setStoryTitle}
              globalPauseMs={globalPauseMs}
              setGlobalPauseMs={setGlobalPauseMs}
              audioQuality={studioSettings.defaultAudioQuality}
              pronunciationRules={pronunciationRules}
              activeAudio={activeAudio}
              activeBlob={activeBlob}
              customFileName={customFileName}
              setCustomFileName={setCustomFileName}
              onAudioGenerated={handleAudioGenerated}
            />
          )}

          {activeNav === 'lab' && (
            <PronunciationLabView
              providers={providers}
              selectedProviderId={selectedProviderId}
              onSelectProvider={(id) => void handleSelectProvider(id)}
              voices={activeVoices}
              voicesLoading={voicesLoading}
              voicesError={voicesError}
              pronunciationRules={pronunciationRules}
              setPronunciationRules={setPronunciationRules}
              onUseInTTS={(text, voiceId, locale) => {
                setTtsScript(text);
                if (voiceId) setTtsVoiceId(voiceId);
                setTtsLanguagePref(locale);
                setActiveNav('tts');
              }}
            />
          )}

          {activeNav === 'clone' && (
            <VoiceCloneView
              onRefreshVoices={() => void loadVoicesForProvider('elevenlabs', true)}
              onOpenVoiceLibrary={() => setActiveNav('library')}
            />
          )}

          {activeNav === 'library' && (
            <VoiceLibraryView
              providers={providers}
              selectedProviderId={selectedProviderId}
              onSelectProvider={(id) => void handleSelectProvider(id)}
              voices={activeVoices}
              loading={voicesLoading}
              error={voicesError}
              onRefresh={() => void loadVoicesForProvider(selectedProviderId, true)}
              onUseInTTS={(voiceId, providerId) => {
                if (providerId && providerId !== selectedProviderId) {
                  void handleSelectProvider(providerId).then(() => {
                    setTtsVoiceId(voiceId);
                  });
                } else {
                  setTtsVoiceId(voiceId);
                }
                setActiveNav('tts');
              }}
              onAddToMultiCast={handleAddVoiceToMultiCast}
            />
          )}

          {activeNav === 'history' && (
            <AudioHistoryView
              entries={historyEntries}
              activeAudioId={activeAudio?.id ?? null}
              onSelectForPlayback={(entry) => {
                setActiveAudio(entry.result);
                setActiveBlob(entry.mp3Blob);
                setCustomFileName(entry.customFileName);
                setActiveNav(entry.result.mode === 'multi' ? 'multi' : 'tts');
              }}
              onRenameEntry={handleRenameHistory}
              onDeleteEntry={handleDeleteHistory}
              onClearAll={handleClearHistory}
            />
          )}

          {activeNav === 'providers' && (
            <ProviderUsageView
              selectedProviderId={selectedProviderId}
              onSelectProvider={(id) => void handleSelectProvider(id)}
              onOpenTTS={() => setActiveNav('tts')}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              settings={studioSettings}
              onUpdateSettings={handleUpdateSettings}
              onApplyDefaultsToStudio={handleApplyDefaultsToStudio}
              onOpenPronunciationLab={() => setActiveNav('lab')}
              onOpenProviders={() => setActiveNav('providers')}
              health={health}
              providers={providers}
              checkingHealth={checkingHealth}
              onRefreshHealth={() => void loadHealth()}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (Exact 5 Sections) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800/90 bg-[#0C0F1A]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 h-[56px]">
          {PRIMARY_NAV_ITEMS.map((tab) => {
            const Icon = tab.icon;
            const active = activeNav === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveNav(tab.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active ? 'text-violet-400' : 'text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
