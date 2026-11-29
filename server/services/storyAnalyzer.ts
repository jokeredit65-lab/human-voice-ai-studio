import { GoogleGenAI, Type } from '@google/genai';
import { detectTextLanguage } from '../../src/shared/language.ts';
import {
  MAYA2_BUILTIN_VOICES,
  MITHI_V2_VOICES,
  PERMANENT_VOICE_PROFILES,
} from '../../src/shared/permanentVoices.ts';
import {
  CHARACTER_COLORS,
  DELIVERY_PRESETS,
  getDeliveryPresetById,
} from '../../src/shared/presets.ts';
import type {
  AnalyzeStoryRequest,
  AnalyzeStoryResponse,
  DialogueSegment,
  ProviderId,
  StoryCharacter,
} from '../../src/shared/types.ts';

const GEMINI_VOICES_BY_GENDER = {
  Male: ['Charon', 'Puck', 'Fenrir'],
  Female: ['Kore', 'Zephyr'],
};

const VALID_STYLE_IDS = new Set(DELIVERY_PRESETS.map((p) => p.id));

interface AiAnalyzedCharacter {
  name: string;
  gender: 'Male' | 'Female';
  language: string;
  styleId: string;
  stylePrompt: string;
  speed: number;
  pitchHz: number;
  voiceId?: string;
}

interface AiAnalyzedSegment {
  speakerName: string;
  text: string;
  pauseAfterMs: number;
  styleId?: string;
}

interface AiStoryPlan {
  title: string;
  summary: string;
  characters: AiAnalyzedCharacter[];
  segments: AiAnalyzedSegment[];
}

function getApiKey(): string {
  return process.env.GEMINI_API_KEY?.trim() || '';
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function pickPermanentVoice(
  gender: 'Male' | 'Female',
  language: string,
  usedVoiceIds: Set<string>
): string {
  const norm = (language || 'en-US').toLowerCase();
  const candidates = PERMANENT_VOICE_PROFILES.filter((v) => v.gender === gender);
  const exactLocale = candidates.filter((v) => v.locale.toLowerCase() === norm);
  const prefix = norm.split('-')[0];
  const familyLocale = candidates.filter((v) => v.locale.toLowerCase().startsWith(`${prefix}-`));

  const ordered = [
    ...exactLocale.filter((v) => !usedVoiceIds.has(v.id)),
    ...exactLocale,
    ...familyLocale.filter((v) => !usedVoiceIds.has(v.id)),
    ...familyLocale,
    ...candidates.filter((v) => !usedVoiceIds.has(v.id)),
    ...candidates,
  ];

  const picked = ordered[0]?.id ?? (gender === 'Female' ? 'hi-IN-SwaraNeural' : 'hi-IN-MadhurNeural');
  usedVoiceIds.add(picked);
  return picked;
}

function pickMayaOrMithiVoice(
  pool: typeof MAYA2_BUILTIN_VOICES,
  gender: 'Male' | 'Female',
  usedVoiceIds: Set<string>
): string {
  const candidates = pool.filter((v) => v.gender === gender);
  const unused = candidates.find((v) => !usedVoiceIds.has(v.id));
  const picked = unused?.id ?? candidates[0]?.id ?? pool[0].id;
  usedVoiceIds.add(picked);
  return picked;
}

function pickGeminiVoice(gender: 'Male' | 'Female', index: number): string {
  const pool = GEMINI_VOICES_BY_GENDER[gender] ?? GEMINI_VOICES_BY_GENDER.Male;
  return pool[index % pool.length];
}

function defaultModelForProvider(provider: ProviderId): string {
  switch (provider) {
    case 'cartesia-sonic':
      return 'sonic-3.6';
    case 'maya2-native':
      return 'maya-research/maya2-native';
    case 'mithi-flash':
      return 'Oomni/mithi-v2-flash';
    case 'gemini-tts':
      return 'gemini-3.8-flash-lite-tts';
    default:
      return 'edge-read-aloud';
  }
}

function inferGenderFromText(name: string, lines: string[]): 'Male' | 'Female' {
  const joined = `${name} ${lines.join(' ')}`.toLowerCase();
  if (
    /\b(mother|mom|maa|ammi|didi|sister|aunty|girl|woman|queen|princess|her|she|mrs|ms)\b|माँ|मां|दीदी|बहन|बेटी|रानी|মা|দিদি|বোন|মেয়ে/i.test(
      joined
    ) ||
    /\b(priya|ananya|swara|kavya|meera|neha|pooja|ritu|sita|radha|nabanita|tanishaa|ayesha|fatima|zoya|emma|ava|sarah)\b/i.test(
      name
    )
  ) {
    return 'Female';
  }
  return 'Male';
}

function heuristicAnalyzeStory(req: AnalyzeStoryRequest, warning?: string): AnalyzeStoryResponse {
  const raw = req.story.replace(/\r\n/g, '\n').trim();
  const provider: ProviderId = req.preferredProvider || 'smart-auto';
  const defaultPauseMs = typeof req.defaultPauseMs === 'number' ? req.defaultPauseMs : 420;
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);

  const taggedRegex = /^\[([^\]]{1,40})\]\s*:\s*(.+)$/;
  const colonRegex = /^([A-Z\u0900-\u097F\u0980-\u09FF][A-Za-z0-9\s\u0900-\u097F\u0980-\u09FF]{0,26}):\s+(.+)$/;

  const extractedLines: Array<{ speaker: string; text: string }> = [];
  let hasExplicitTags = false;
  for (const line of lines) {
    const m1 = taggedRegex.exec(line);
    if (m1) {
      hasExplicitTags = true;
      extractedLines.push({ speaker: m1[1].trim().toUpperCase(), text: m1[2].trim() });
      continue;
    }
    const m2 = colonRegex.exec(line);
    if (m2) {
      hasExplicitTags = true;
      extractedLines.push({ speaker: m2[1].trim().toUpperCase(), text: m2[2].trim() });
      continue;
    }
    extractedLines.push({ speaker: 'NARRATOR', text: line });
  }

  // If raw narrative prose without explicit SPEAKER: tags, extract quoted dialogue turns cleanly
  if (!hasExplicitTags) {
    const proseLines: Array<{ speaker: string; text: string }> = [];
    const quoteRegex = /["“«]([^"”»]{2,600})["”»]/g;
    const stopNames = new Set([
      'he', 'she', 'they', 'we', 'it', 'someone', 'everyone', 'nobody', 'then', 'suddenly',
      'वह', 'उसने', 'उन्होंने', 'सब', 'फिर', 'तभी', 'से', 'ने',
      'তিনি', 'সে', 'তারা', 'সবাই', 'তারপর', 'হঠাৎ',
    ]);
    const inferSpeakerFromLead = (lead: string, prevSpeaker: string): string => {
      const cleaned = lead.replace(/[,:;।!?.\-]+$/g, '').trim();
      if (!cleaned) return prevSpeaker || 'SPEAKER 1';
      const verbMatch = /([A-Za-z\u0900-\u097F\u0980-\u09FF]{2,20})\s+(?:ने|को|से)?\s*(?:[^"“]{0,40})?\b(?:said|asked|replied|whispered|shouted|murmured|called|answered|कहा|बोली|बोला|पूछा|चिल्लाया|चिल्लाई|मुस्कुराकर कहा|बोल\s+उठी|বলল|বললেন|জিজ্ঞেস\s+করল|হেসে\s+বলল|ডাকল)\b/i.exec(cleaned);
      if (verbMatch && !stopNames.has(verbMatch[1].toLowerCase())) {
        return verbMatch[1].toUpperCase();
      }
      const words = cleaned.split(/\s+/).filter(Boolean);
      for (const w of words) {
        const cleanW = w.replace(/[^\p{L}]/gu, '');
        if (cleanW.length >= 2 && !stopNames.has(cleanW.toLowerCase())) {
          return cleanW.toUpperCase();
        }
      }
      return prevSpeaker || 'SPEAKER 1';
    };

    let lastCharacter = 'SPEAKER 1';
    for (const item of extractedLines) {
      const segmentText = item.text;
      let cursor = 0;
      let match: RegExpExecArray | null;
      quoteRegex.lastIndex = 0;
      let foundQuote = false;
      while ((match = quoteRegex.exec(segmentText)) !== null) {
        foundQuote = true;
        const narrationBefore = segmentText.slice(cursor, match.index).trim();
        const quotedSpeech = match[1].trim();
        if (narrationBefore) {
          proseLines.push({ speaker: 'NARRATOR', text: narrationBefore });
          const tailClause = narrationBefore.split(/[।.!?]+/).filter(Boolean).pop() ?? narrationBefore;
          lastCharacter = inferSpeakerFromLead(tailClause, lastCharacter);
        }
        if (quotedSpeech) {
          proseLines.push({ speaker: lastCharacter, text: quotedSpeech });
        }
        cursor = match.index + match[0].length;
      }
      const trailingNarration = segmentText.slice(cursor).trim();
      if (trailingNarration) {
        proseLines.push({ speaker: 'NARRATOR', text: trailingNarration });
      } else if (!foundQuote) {
        proseLines.push(item);
      }
    }
    if (proseLines.length > 1) {
      extractedLines.length = 0;
      extractedLines.push(...proseLines);
    }
  }

  const linesBySpeaker = new Map<string, string[]>();
  for (const item of extractedLines) {
    const arr = linesBySpeaker.get(item.speaker) ?? [];
    arr.push(item.text);
    linesBySpeaker.set(item.speaker, arr);
  }

  const usedVoiceIds = new Set<string>();
  const characters: StoryCharacter[] = [];
  const charByName = new Map<string, StoryCharacter>();
  let idx = 0;

  for (const [speakerName, speakerLines] of linesBySpeaker.entries()) {
    if (characters.length >= 10) break;
    const sampleText = speakerLines.join(' ');
    const det = detectTextLanguage(sampleText);
    const gender = inferGenderFromText(speakerName, speakerLines);
    const styleId = speakerName === 'NARRATOR' ? 'storytelling' : 'natural-conversation';
    const preset = getDeliveryPresetById(styleId);

    const voiceId =
      provider === 'gemini-tts'
        ? pickGeminiVoice(gender, idx)
        : provider === 'maya2-native'
        ? pickMayaOrMithiVoice(MAYA2_BUILTIN_VOICES, gender, usedVoiceIds)
        : provider === 'mithi-flash'
        ? pickMayaOrMithiVoice(MITHI_V2_VOICES, gender, usedVoiceIds)
        : pickPermanentVoice(gender, det.detectedLocale, usedVoiceIds);

    const charObj: StoryCharacter = {
      id: `char-ai-${idx + 1}`,
      name: speakerName.slice(0, 24),
      providerId: provider,
      modelId: defaultModelForProvider(provider),
      language: det.detectedLocale || 'hi-IN',
      gender,
      voiceId,
      speed: 1.0,
      pitchHz: 0,
      volumePct: 100,
      styleId,
      colorHex: CHARACTER_COLORS[idx % CHARACTER_COLORS.length],
      usePronunciationDict: true,
      stylePrompt: preset.geminiStylePrompt,
    };
    characters.push(charObj);
    charByName.set(speakerName, charObj);
    idx += 1;
  }

  const fallbackChar = characters[0];
  const segments: DialogueSegment[] = extractedLines.map((item, sIdx) => {
    const assigned = charByName.get(item.speaker) ?? fallbackChar;
    return {
      id: `ai-seg-${Date.now()}-${sIdx}`,
      characterId: assigned.id,
      speakerLabel: assigned.name,
      text: item.text,
      pauseAfterMs: defaultPauseMs,
    };
  });

  const firstDet = detectTextLanguage(raw.slice(0, 300));
  return {
    title: `${firstDet.label} Multi-Character Story`,
    summary: `Detected ${characters.length} speaker(s) across ${segments.length} segments using structured script parsing.`,
    analysisMethod: 'heuristic-fallback',
    warning,
    characters,
    segments,
  };
}

export async function analyzeStoryWithAI(req: AnalyzeStoryRequest): Promise<AnalyzeStoryResponse> {
  const story = req.story?.trim() || '';
  if (!story) {
    throw new Error('Please paste or write a story before analyzing.');
  }

  const apiKey = getApiKey();
  const preferredProvider: ProviderId = req.preferredProvider || 'smart-auto';
  const defaultPauseMs = typeof req.defaultPauseMs === 'number' ? req.defaultPauseMs : 420;

  if (!apiKey) {
    return heuristicAnalyzeStory(
      req,
      'Gemini AI Director unavailable (GEMINI_API_KEY not configured). Parsed speakers using built-in script parser.'
    );
  }

  const permanentCatalogSummary = PERMANENT_VOICE_PROFILES.map(
    (v) => `- ${v.id} (${v.gender}, ${v.locale}, ${v.name}: ${v.description})`
  ).join('\n');

  const maya2CatalogSummary = MAYA2_BUILTIN_VOICES.map(
    (v) => `- ${v.id} (${v.gender}, ${v.languageGroup}: ${v.description})`
  ).join('\n');

  const mithiCatalogSummary = MITHI_V2_VOICES.map(
    (v) => `- ${v.id} (${v.gender}, Indic+English: ${v.description})`
  ).join('\n');

  const geminiCatalogSummary = [
    '- Kore (Female, Multilingual: Warm clear studio narrator)',
    '- Zephyr (Female, Multilingual: Bright warm conversationalist)',
    '- Puck (Male, Multilingual: Lively expressive speaker)',
    '- Charon (Male, Multilingual: Deep authoritative narrator)',
    '- Fenrir (Male, Multilingual: Dramatic resonant storyteller)',
  ].join('\n');

  const activeCatalogSummary =
    preferredProvider === 'gemini-tts'
      ? geminiCatalogSummary
      : preferredProvider === 'maya2-native'
      ? maya2CatalogSummary
      : preferredProvider === 'mithi-flash'
      ? mithiCatalogSummary
      : permanentCatalogSummary;

  const styleList = DELIVERY_PRESETS.map((p) => `${p.id} (${p.label})`).join(', ');

  const systemPrompt = `You are a master multilingual Voice Director for Hindi, Bengali (India & Bangladesh), Hinglish, English, and global stories.
Analyze the user's raw story and optional overall direction instructions.

TASKS:
1. Detect EVERY distinct speaking character AND "NARRATOR" if there is narrative/descriptive prose. Max 10 characters total.
2. Break the ENTIRE story chronologically into ordered speech segments (never skip, summarize, rewrite, translate, or duplicate any words from the story!).
   - Keep spoken dialogue text EXACTLY as written in the story (only strip quotation marks or speaker labels like "Rahul:" / "[RAHUL]:" if they are stage directions, not spoken words).
   - For narrative attribution prose like 'said Priya softly', keep the prose assigned to NARRATOR if it reads naturally, or merge cleanly without losing story text.
3. Infer each character's gender ("Male" or "Female") and primary language locale (e.g. "hi-IN", "bn-IN", "bn-BD", "en-IN", "en-US", "ur-PK", "ar-SA") from story context and script.
4. Choose each character's consistent voiceId from the approved catalog below:
${activeCatalogSummary}
5. Choose the best styleId from: ${styleList}.
   Also write a concise acting stylePrompt (under 140 chars), speaking speed (0.85 to 1.2), and pitchHz (-6 to +6) fitting the character and the user's instructions.`;

  const userPrompt = [
    req.instructions?.trim() ? `OVERALL STORY INSTRUCTIONS:\n${req.instructions.trim()}\n` : '',
    `STORY TEXT:\n${story.slice(0, 28000)}`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const ai = createGeminiClient(apiKey);
    const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | undefined;
    let lastModelErr: unknown;

    for (const modelName of candidateModels) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          response = await ai.models.generateContent({
            model: modelName,
            contents: userPrompt,
            config: {
              systemInstruction: systemPrompt,
              temperature: 0.2,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  characters: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        gender: { type: Type.STRING },
                        language: { type: Type.STRING },
                        styleId: { type: Type.STRING },
                        stylePrompt: { type: Type.STRING },
                        speed: { type: Type.NUMBER },
                        pitchHz: { type: Type.NUMBER },
                        voiceId: { type: Type.STRING },
                      },
                      required: ['name', 'gender', 'language', 'styleId', 'stylePrompt', 'speed', 'pitchHz'],
                    },
                  },
                  segments: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        speakerName: { type: Type.STRING },
                        text: { type: Type.STRING },
                        pauseAfterMs: { type: Type.NUMBER },
                        styleId: { type: Type.STRING },
                      },
                      required: ['speakerName', 'text', 'pauseAfterMs'],
                    },
                  },
                },
                required: ['title', 'summary', 'characters', 'segments'],
              },
            },
          });
          break;
        } catch (err) {
          lastModelErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const isTransient = /\b(429|500|502|503|504|unavailable|high demand|timeout|fetch failed)\b/i.test(msg);
          if (!isTransient) throw err;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 600 * attempt));
          }
        }
      }
      if (response) break;
    }

    if (!response) {
      throw lastModelErr instanceof Error ? lastModelErr : new Error('Gemini story analysis failed.');
    }

    const rawJson = response.text?.trim();
    if (!rawJson) {
      throw new Error('Empty response from Gemini story analyzer.');
    }

    const plan = JSON.parse(rawJson) as AiStoryPlan;
    if (!Array.isArray(plan.characters) || !Array.isArray(plan.segments) || plan.segments.length === 0) {
      throw new Error('Gemini returned incomplete character/segment structure.');
    }

    const validPermanentIds = new Set(PERMANENT_VOICE_PROFILES.map((v) => v.id));
    const validMayaIds = new Set(MAYA2_BUILTIN_VOICES.map((v) => v.id));
    const validMithiIds = new Set(MITHI_V2_VOICES.map((v) => v.id));
    const validGeminiIds = new Set([...GEMINI_VOICES_BY_GENDER.Male, ...GEMINI_VOICES_BY_GENDER.Female]);
    const usedPermanentVoices = new Set<string>();

    const characters: StoryCharacter[] = plan.characters.slice(0, 10).map((c, idx) => {
      const gender: 'Male' | 'Female' = c.gender === 'Female' ? 'Female' : 'Male';
      const styleId = VALID_STYLE_IDS.has(c.styleId) ? c.styleId : 'natural-conversation';
      const preset = getDeliveryPresetById(styleId);
      const safeLang = c.language && c.language.includes('-') ? c.language : 'hi-IN';

      let voiceId = c.voiceId?.trim() || '';
      if (preferredProvider === 'gemini-tts') {
        if (!validGeminiIds.has(voiceId)) {
          voiceId = pickGeminiVoice(gender, idx);
        }
      } else if (preferredProvider === 'maya2-native') {
        if (!validMayaIds.has(voiceId)) {
          voiceId = pickMayaOrMithiVoice(MAYA2_BUILTIN_VOICES, gender, usedPermanentVoices);
        } else {
          usedPermanentVoices.add(voiceId);
        }
      } else if (preferredProvider === 'mithi-flash') {
        if (!validMithiIds.has(voiceId)) {
          voiceId = pickMayaOrMithiVoice(MITHI_V2_VOICES, gender, usedPermanentVoices);
        } else {
          usedPermanentVoices.add(voiceId);
        }
      } else {
        if (!validPermanentIds.has(voiceId)) {
          voiceId = pickPermanentVoice(gender, safeLang, usedPermanentVoices);
        } else {
          usedPermanentVoices.add(voiceId);
        }
      }

      return {
        id: `char-ai-${idx + 1}`,
        name: (c.name || `SPEAKER ${idx + 1}`).trim().toUpperCase().slice(0, 24),
        providerId: preferredProvider,
        modelId: defaultModelForProvider(preferredProvider),
        language: safeLang,
        gender,
        voiceId,
        speed:
          typeof c.speed === 'number' && Number.isFinite(c.speed)
            ? Math.max(0.8, Math.min(1.25, Number(c.speed.toFixed(2))))
            : 1.0,
        pitchHz:
          typeof c.pitchHz === 'number' && Number.isFinite(c.pitchHz)
            ? Math.max(-10, Math.min(10, Math.round(c.pitchHz)))
            : 0,
        volumePct: 100,
        styleId,
        colorHex: CHARACTER_COLORS[idx % CHARACTER_COLORS.length],
        usePronunciationDict: true,
        stylePrompt: c.stylePrompt?.trim() || preset.geminiStylePrompt,
      };
    });

    if (characters.length === 0) {
      return heuristicAnalyzeStory(req);
    }

    const charLookup = new Map(characters.map((c) => [c.name.toLowerCase(), c]));
    const segments: DialogueSegment[] = plan.segments
      .filter((s) => typeof s?.text === 'string' && s.text.trim().length > 0)
      .map((s, sIdx) => {
        const key = (s.speakerName || '').trim().toLowerCase();
        const matched =
          charLookup.get(key) ??
          characters.find((c) => key.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(key)) ??
          characters[0];

        const lineStyle = s.styleId && VALID_STYLE_IDS.has(s.styleId) ? s.styleId : undefined;
        return {
          id: `ai-seg-${Date.now()}-${sIdx}`,
          characterId: matched.id,
          speakerLabel: matched.name,
          text: s.text.trim(),
          pauseAfterMs:
            typeof s.pauseAfterMs === 'number' && Number.isFinite(s.pauseAfterMs)
              ? Math.max(150, Math.min(1500, Math.round(s.pauseAfterMs)))
              : defaultPauseMs,
          styleOverrideId: lineStyle && lineStyle !== matched.styleId ? lineStyle : undefined,
        };
      });

    if (segments.length === 0) {
      return heuristicAnalyzeStory(req);
    }

    return {
      title: plan.title?.trim() || 'AI Directed Story',
      summary:
        plan.summary?.trim() ||
        `AI cast ${characters.length} character(s) across ${segments.length} dialogue segments.`,
      analysisMethod: 'gemini-ai',
      characters,
      segments,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI analysis hit an error.';
    return heuristicAnalyzeStory(
      req,
      `Gemini AI Director fell back to local script parser (${msg.slice(0, 120)}).`
    );
  }
}
