export type ProviderId = 'gemini-tts' | 'edge-tts';

export type LanguagePreference = string; // 'auto' | 'multilingual' | 'hi-IN' | 'bn-IN' | 'bn-BD' | 'en-US' | 'ur-PK' | etc.

export type GenderFilter = 'All' | 'Male' | 'Female';

export type AudioExportFormat = 'mp3' | 'wav';

export type NaturalnessMode = 'standard' | 'conversational' | 'expressive';

export interface ProviderModelInfo {
  id: string;
  name: string;
  description: string;
  supportedLanguages: string[]; // ISO-639-1 codes e.g. 'hi', 'bn', 'en', 'ur', 'ar', etc.
  supportsStyle: boolean;
  supportsSpeakerBoost: boolean;
  supportsEmotion: boolean;
  supportsSpeed: boolean;
  supportsPitch: boolean;
}

export interface ProviderCapabilities {
  id: ProviderId;
  name: string;
  shortName: string;
  tier: 'primary' | 'free-fallback';
  description: string;
  requiresApiKey: boolean;
  envVarName?: string;
  configured: boolean;
  available: boolean;
  requiresInternet: boolean;
  isFree: boolean;
  supportsStylePrompt: boolean;
  supportsSpeed: boolean;
  supportsPitch: boolean;
  supportsVolume: boolean;
  models: ProviderModelInfo[];
  voiceCount: number;
  quotaNote?: string;
  usage?: {
    requestsCount: number;
    charactersCount: number;
    tierLabel: string;
    lastQuotaError?: string;
  };
  error?: string;
}

export interface VoiceInfo {
  id: string;
  name: string;
  shortName: string;
  friendlyName: string;
  locale: string;
  languageGroup: string;
  gender: 'Male' | 'Female' | 'Neutral';
  providerId: ProviderId;
  supportsNativeEmotion: boolean;
  isExpressiveModel: boolean;
  isMultilingualModel: boolean;
  recommendedFor: string[];
  supportedLanguages?: string[];
  previewUrl?: string;
  description?: string;
  accentLabel?: string;
}

export interface DeliveryPreset {
  id: string;
  label: string;
  category: 'Voice Style' | 'Delivery Mood';
  description: string;
  approximationNote: string;
  // Edge TTS prosody baseline
  rateDeltaPct: number;
  pitchDeltaHz: number;
  volumeDeltaPct: number;
  pauseMs: number;
  // Gemini TTS speechMetadata.style prompt
  geminiStylePrompt: string;
}

export interface PronunciationRule {
  id: string;
  term: string;
  spokenAs: string;
  languageLocale: string;
  matchWholeWord: boolean;
  caseSensitive: boolean;
  enabled: boolean;
}

export interface DetectedPhraseSegment {
  index: number;
  text: string;
  detectedLocale: string;
  languageName: string;
  confidence: 'high' | 'medium';
  method: string;
  overrideLocale?: string;
  overrideVoiceId?: string;
  pauseAfterMs: number;
  isParagraphEnd?: boolean;
}

export interface ProsodySettings {
  rate: number; // multiplier 0.5 to 1.8 (1.0 = default)
  pitchHz: number; // -30 to +30 Hz (Edge TTS)
  volumePct: number; // 50 to 150 (100 = default)
  pauseMs: number; // 0 to 2500 ms between sentences / lines
  presetId: string;
  naturalness?: NaturalnessMode;
  breathingPauses?: boolean;
  // Provider-specific real controls
  modelId?: string;
  stylePrompt?: string; // Gemini TTS speechMetadata.style
}

export interface MultilingualVoiceMap {
  hindiVoiceId?: string;
  bengaliVoiceId?: string;
  englishVoiceId?: string;
  hinglishVoiceId?: string;
  byLocale?: Record<string, string>;
}

export interface SentenceOverride {
  index: number;
  text: string;
  rate?: number;
  pitchHz?: number;
  pauseAfterMs?: number;
  presetId?: string;
  voiceId?: string;
}

export interface TTSGenerateRequest {
  text: string;
  voiceId: string;
  providerId?: ProviderId;
  modelId?: string;
  languagePreference?: LanguagePreference;
  prosody: ProsodySettings;
  sentenceOverrides?: SentenceOverride[];
  multilingualVoices?: MultilingualVoiceMap;
  pronunciationRules?: PronunciationRule[];
  manualSegments?: DetectedPhraseSegment[];
  title?: string;
}

export interface TTSPreviewRequest {
  text: string;
  voiceId: string;
  providerId?: ProviderId;
  modelId?: string;
  prosody?: Partial<ProsodySettings>;
  pronunciationRules?: PronunciationRule[];
}

export interface TTSAnalyzeRequest {
  text: string;
  languagePreference?: LanguagePreference;
  preferredVoiceId?: string;
  providerId?: ProviderId;
  sentencePauseMs?: number;
  breathingPauses?: boolean;
}

export interface TTSCompareRequest {
  text: string;
  voiceIds: string[];
  providerId?: ProviderId;
  modelId?: string;
  prosody?: Partial<ProsodySettings>;
  pronunciationRules?: PronunciationRule[];
}

export interface TTSCompareResultItem {
  voiceId: string;
  voiceName: string;
  locale: string;
  gender: string;
  audio: GeneratedAudioResult;
}

export type CharacterLanguage = string;

export interface StoryCharacter {
  id: string;
  name: string;
  providerId: ProviderId;
  modelId?: string;
  language: CharacterLanguage;
  gender: 'Male' | 'Female';
  voiceId: string;
  speed: number; // 0.5 to 1.8
  pitchHz: number; // -30 to +30
  volumePct: number; // 50 to 150
  styleId: string;
  colorHex: string;
  usePronunciationDict?: boolean;
  stylePrompt?: string;
}

export interface DialogueSegment {
  id: string;
  characterId: string;
  speakerLabel: string;
  text: string;
  pauseAfterMs: number;
  languageOverride?: CharacterLanguage | 'auto';
  voiceOverrideId?: string;
  speedOverride?: number;
  pitchOverrideHz?: number;
  styleOverrideId?: string;
  cachedAudioId?: string;
  durationSec?: number;
}

export interface MultiVoiceGenerateRequest {
  title: string;
  characters: StoryCharacter[];
  segments: DialogueSegment[];
  globalPauseMs: number;
  pronunciationRules?: PronunciationRule[];
}

export interface SegmentTimestamp {
  segmentId: string;
  speakerLabel: string;
  characterId: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  audioId?: string;
}

export interface GeneratedAudioResult {
  id: string;
  title: string;
  mode: 'single' | 'multi' | 'preview';
  voiceSummary: string;
  providerId: ProviderId | string;
  modelId?: string;
  detectedLanguage: string;
  durationSec: number;
  sizeBytesMp3: number;
  peaks: number[];
  chunksProcessed: number;
  audioUrl: string;
  mp3Url: string;
  wavUrl: string;
  createdAt: string;
  segmentTimestamps?: SegmentTimestamp[];
  warning?: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  ffmpegAvailable: boolean;
  providers: ProviderCapabilities[];
  activeCachedAudioCount: number;
  maxScriptChars: number;
  maxCharactersPerStory: number;
}
