import type {
  ConcreteProviderId,
  ProsodySettings,
  ProviderCapabilities,
  VoiceInfo,
} from '../../src/shared/types.ts';

export interface ProviderSynthesisOptions {
  text: string;
  voiceId: string;
  modelId?: string;
  languageCode?: string;
  prosody: ProsodySettings;
}

export interface ProviderSynthesisResult {
  buffer: Buffer;
  format: 'mp3' | 'wav';
  modelId?: string;
}

export interface TextChunk {
  text: string;
  pauseAfterMs: number;
  isParagraphEnd: boolean;
}

export interface TTSProvider {
  readonly id: ConcreteProviderId;
  readonly name: string;
  readonly description: string;
  readonly maxChunkChars: number;

  isConfigured(): boolean;
  getCapabilities(): Promise<ProviderCapabilities>;
  listVoices(): Promise<VoiceInfo[]>;
  synthesizeChunk(options: ProviderSynthesisOptions): Promise<ProviderSynthesisResult>;
}
