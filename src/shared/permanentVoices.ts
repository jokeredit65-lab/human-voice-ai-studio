import type { VoiceInfo } from './types.ts';

/**
 * Canonical 10 Permanent Studio Voice Profiles (5 Male + 5 Female).
 * Preserves the exact existing verified neural voice IDs while providing
 * consistent cross-engine mappings for Maya 2 Native, Mithi v1/v2 Flash, and Gemini TTS.
 */
export const PERMANENT_VOICE_PROFILES: VoiceInfo[] = [
  // 5 Male Permanent Profiles
  {
    id: 'hi-IN-MadhurNeural',
    name: 'Madhur',
    shortName: 'hi-IN-MadhurNeural',
    friendlyName: 'Madhur — Natural Hindi Male Storyteller',
    locale: 'hi-IN',
    languageGroup: 'Hindi',
    gender: 'Male',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: false,
    recommendedFor: ['Hindi', 'Storytelling', 'Documentary', 'Permanent'],
    supportedLanguages: ['hi'],
    accentLabel: 'Hindi (India)',
    description: 'Warm, grounded Hindi male voice with natural everyday pronunciation and steady narrative rhythm.',
  },
  {
    id: 'bn-IN-BashkarNeural',
    name: 'Bashkar',
    shortName: 'bn-IN-BashkarNeural',
    friendlyName: 'Bashkar — Natural Bengali (India) Male Voice',
    locale: 'bn-IN',
    languageGroup: 'Bengali (India)',
    gender: 'Male',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: false,
    recommendedFor: ['Bengali India', 'Storytelling', 'Narration', 'Permanent'],
    supportedLanguages: ['bn'],
    accentLabel: 'Bengali (India)',
    description: 'Authentic Indian Bengali male voice ideal for clear narration, literature, and everyday dialogue.',
  },
  {
    id: 'bn-BD-PradeepNeural',
    name: 'Pradeep',
    shortName: 'bn-BD-PradeepNeural',
    friendlyName: 'Pradeep — Natural Bengali (Bangladesh) Male Voice',
    locale: 'bn-BD',
    languageGroup: 'Bengali (Bangladesh)',
    gender: 'Male',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: false,
    recommendedFor: ['Bengali Bangladesh', 'Documentary', 'Narration', 'Permanent'],
    supportedLanguages: ['bn'],
    accentLabel: 'Bengali (Bangladesh)',
    description: 'Deep, composed Bangladeshi Bengali male speaker with crisp articulation and balanced cadence.',
  },
  {
    id: 'en-IN-PrabhatNeural',
    name: 'Prabhat',
    shortName: 'en-IN-PrabhatNeural',
    friendlyName: 'Prabhat — Hinglish & Indian English Male Voice',
    locale: 'en-IN',
    languageGroup: 'Hinglish / Indian English',
    gender: 'Male',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: false,
    recommendedFor: ['Hinglish', 'Indian English', 'Conversational', 'Permanent'],
    supportedLanguages: ['en', 'hi'],
    accentLabel: 'English (India)',
    description: 'Clear, natural Indian English and Hinglish male voice suited for conversational narration and explainers.',
  },
  {
    id: 'en-US-AndrewMultilingualNeural',
    name: 'Andrew Multilingual',
    shortName: 'en-US-AndrewMultilingualNeural',
    friendlyName: 'Andrew — Global English & Multilingual Male Voice',
    locale: 'en-US',
    languageGroup: 'English',
    gender: 'Male',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: true,
    recommendedFor: ['English', 'Multilingual', 'Documentary', 'Permanent'],
    supportedLanguages: ['en', 'hi', 'bn', 'es', 'fr', 'de'],
    accentLabel: 'English (US · Multilingual)',
    description: 'Rich, warm multilingual English male narrator capable of smooth mixed-language phrasing.',
  },

  // 5 Female Permanent Profiles
  {
    id: 'hi-IN-SwaraNeural',
    name: 'Swara',
    shortName: 'hi-IN-SwaraNeural',
    friendlyName: 'Swara — Natural Hindi Female Voice',
    locale: 'hi-IN',
    languageGroup: 'Hindi',
    gender: 'Female',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: false,
    recommendedFor: ['Hindi', 'Conversational', 'Storytelling', 'Permanent'],
    supportedLanguages: ['hi'],
    accentLabel: 'Hindi (India)',
    description: 'Expressive, natural Hindi female speaker with clear matras and warm everyday tone.',
  },
  {
    id: 'bn-IN-TanishaaNeural',
    name: 'Tanishaa',
    shortName: 'bn-IN-TanishaaNeural',
    friendlyName: 'Tanishaa — Natural Bengali (India) Female Voice',
    locale: 'bn-IN',
    languageGroup: 'Bengali (India)',
    gender: 'Female',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: false,
    recommendedFor: ['Bengali India', 'Storytelling', 'Conversational', 'Permanent'],
    supportedLanguages: ['bn'],
    accentLabel: 'Bengali (India)',
    description: 'Warm Indian Bengali female storyteller with fluid phrasing and natural emotional inflection.',
  },
  {
    id: 'en-US-EmmaMultilingualNeural',
    name: 'Emma Multilingual',
    shortName: 'en-US-EmmaMultilingualNeural',
    friendlyName: 'Emma — Multilingual & Bengali/Hindi-Friendly Female Voice',
    locale: 'en-US',
    languageGroup: 'English',
    gender: 'Female',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: true,
    recommendedFor: ['Multilingual', 'English', 'Hindi', 'Bengali', 'Permanent'],
    supportedLanguages: ['en', 'hi', 'bn', 'es', 'fr', 'de'],
    accentLabel: 'English (US · Multilingual)',
    description: 'Clear, expressive multilingual female voice capable of seamless English, Hindi, and Bengali phrasing.',
  },
  {
    id: 'en-IN-NeerjaExpressiveNeural',
    name: 'Neerja Expressive',
    shortName: 'en-IN-NeerjaExpressiveNeural',
    friendlyName: 'Neerja — Expressive Hinglish & Indian English Female Voice',
    locale: 'en-IN',
    languageGroup: 'Hinglish / Indian English',
    gender: 'Female',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: true,
    isMultilingualModel: false,
    recommendedFor: ['Hinglish', 'Expressive Neural Model', 'Conversational', 'Permanent'],
    supportedLanguages: ['en', 'hi'],
    accentLabel: 'English (India · Expressive)',
    description: 'Vibrant, expressive Indian English female voice with lifelike conversational nuance.',
  },
  {
    id: 'en-US-AvaMultilingualNeural',
    name: 'Ava Multilingual',
    shortName: 'en-US-AvaMultilingualNeural',
    friendlyName: 'Ava — Global English & Multilingual Female Voice',
    locale: 'en-US',
    languageGroup: 'English',
    gender: 'Female',
    providerId: 'edge-tts',
    supportsNativeEmotion: false,
    isExpressiveModel: false,
    isMultilingualModel: true,
    recommendedFor: ['English', 'Multilingual', 'Storytelling', 'Permanent'],
    supportedLanguages: ['en', 'hi', 'bn', 'es', 'fr', 'de'],
    accentLabel: 'English (US · Multilingual)',
    description: 'Warm, articulate multilingual English female narrator with smooth international transitions.',
  },
];

export const PERMANENT_VOICE_IDS = new Set(PERMANENT_VOICE_PROFILES.map((v) => v.id));

/**
 * Verified 20 built-in voices from Maya Research's Maya 2 Native (maya-research/maya2-native).
 */
export const MAYA2_BUILTIN_VOICES: VoiceInfo[] = [
  { id: 'Anirban', name: 'Anirban', shortName: 'Anirban (Maya 2)', friendlyName: 'Anirban — Adult Male Steady Narrator', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Narration'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Adult male steady narrator trained on Bengali, Hindi, English, and 8 Indic languages.' },
  { id: 'Nakul', name: 'Nakul', shortName: 'Nakul (Maya 2)', friendlyName: 'Nakul — Young Male Bright Voice', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Conversational'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Young male bright, youthful voice across Hindi, Bengali, English, and Indic languages.' },
  { id: 'Vasant', name: 'Vasant', shortName: 'Vasant (Maya 2)', friendlyName: 'Vasant — Mature Male Narrator', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Documentary'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'ta', 'te'], description: 'Mature male steady narrator for long stories and documentaries.' },
  { id: 'Siddhant', name: 'Siddhant', shortName: 'Siddhant (Maya 2)', friendlyName: 'Siddhant — Adult Male Professional', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'News'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Adult male clear, professional voice trained on Hindi, Bengali, and English.' },
  { id: 'Satvik', name: 'Satvik', shortName: 'Satvik (Maya 2)', friendlyName: 'Satvik — Young Male Warm Voice', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Friendly'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Young male warm, friendly voice trained on Hindi, Bengali, and English.' },
  { id: 'Ahana', name: 'Ahana', shortName: 'Ahana (Maya 2)', friendlyName: 'Ahana — Young Female Bright Voice', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Youthful'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Young female bright, youthful voice trained on Hindi, Bengali, and English.' },
  { id: 'Vaidehi', name: 'Vaidehi', shortName: 'Vaidehi (Maya 2)', friendlyName: 'Vaidehi — Adult Female Calm Voice', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Calm Narration'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Adult female calm, gentle voice trained on Hindi, Bengali, and English.' },
  { id: 'Malini', name: 'Malini', shortName: 'Malini (Maya 2)', friendlyName: 'Malini — Mature Female Narrator', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Storytelling'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Mature female steady narrator ideal for audiobooks.' },
  { id: 'Charvi', name: 'Charvi', shortName: 'Charvi (Maya 2)', friendlyName: 'Charvi — Young Female Energetic Voice', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Energetic'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Young female energetic, upbeat voice trained on Hindi, Bengali, and English.' },
  { id: 'Jahnavi', name: 'Jahnavi', shortName: 'Jahnavi (Maya 2)', friendlyName: 'Jahnavi — Adult Female Warm Voice', locale: 'multilingual', languageGroup: 'Indic + English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English', 'Conversational'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'ta', 'te'], description: 'Adult female warm, friendly voice trained on Hindi, Bengali, and English.' },
  { id: 'Abhay', name: 'Abhay', shortName: 'Abhay (Maya 2)', friendlyName: 'Abhay — Conversational Hindi/English Male', locale: 'hi-IN', languageGroup: 'Hindi & English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'English'], supportedLanguages: ['en', 'hi'], description: 'Adult male natural conversational style (en, hi).' },
  { id: 'Nivedita', name: 'Nivedita', shortName: 'Nivedita (Maya 2)', friendlyName: 'Nivedita — Conversational Hindi/English Female', locale: 'hi-IN', languageGroup: 'Hindi & English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'English'], supportedLanguages: ['en', 'hi'], description: 'Adult female natural conversational style (en, hi).' },
  { id: 'Ishwari', name: 'Ishwari', shortName: 'Ishwari (Maya 2)', friendlyName: 'Ishwari — Natural Hindi Female', locale: 'hi-IN', languageGroup: 'Hindi (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: false, recommendedFor: ['Hindi'], supportedLanguages: ['hi'], description: 'Adult female natural conversational Hindi voice.' },
  { id: 'Ritvik', name: 'Ritvik', shortName: 'Ritvik (Maya 2)', friendlyName: 'Ritvik — Natural Hindi Male', locale: 'hi-IN', languageGroup: 'Hindi (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: false, recommendedFor: ['Hindi'], supportedLanguages: ['hi'], description: 'Adult male natural conversational Hindi voice.' },
  { id: 'Vrinda', name: 'Vrinda', shortName: 'Vrinda (Maya 2)', friendlyName: 'Vrinda — Young Hindi Female', locale: 'hi-IN', languageGroup: 'Hindi (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: false, recommendedFor: ['Hindi'], supportedLanguages: ['hi'], description: 'Young female natural conversational Hindi voice.' },
  { id: 'Sreekar', name: 'Sreekar', shortName: 'Sreekar (Maya 2)', friendlyName: 'Sreekar — Conversational Male (en/hi/te)', locale: 'en-IN', languageGroup: 'Indic + English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'English', 'Telugu'], supportedLanguages: ['en', 'hi', 'te'], description: 'Adult male natural conversational voice (en, hi, te).' },
  { id: 'Kayal', name: 'Kayal', shortName: 'Kayal (Maya 2)', friendlyName: 'Kayal — Conversational Female (en/ta)', locale: 'en-IN', languageGroup: 'Indic + English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['English', 'Tamil'], supportedLanguages: ['en', 'ta'], description: 'Adult female natural conversational voice (en, ta).' },
  { id: 'Shaunak', name: 'Shaunak', shortName: 'Shaunak (Maya 2)', friendlyName: 'Shaunak — Young Hindi/English Male', locale: 'hi-IN', languageGroup: 'Hindi & English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'English'], supportedLanguages: ['en', 'hi'], description: 'Young male natural conversational style (en, hi).' },
  { id: 'Akshat', name: 'Akshat', shortName: 'Akshat (Maya 2)', friendlyName: 'Akshat — Adult Hindi/English Male', locale: 'hi-IN', languageGroup: 'Hindi & English (Maya 2)', gender: 'Male', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'English'], supportedLanguages: ['en', 'hi'], description: 'Adult male natural conversational style (en, hi).' },
  { id: 'Tanushree', name: 'Tanushree', shortName: 'Tanushree (Maya 2)', friendlyName: 'Tanushree — Adult Hindi/English Female', locale: 'hi-IN', languageGroup: 'Hindi & English (Maya 2)', gender: 'Female', providerId: 'maya2-native', supportsNativeEmotion: false, isExpressiveModel: true, isMultilingualModel: true, recommendedFor: ['Hindi', 'English'], supportedLanguages: ['en', 'hi'], description: 'Adult female natural conversational style (en, hi).' },
];

/**
 * Verified voices from Oomni/mithi-v1-flash (2 voices) and Oomni/mithi-v2-flash (10 voices).
 */
export const MITHI_V1_VOICES: VoiceInfo[] = [
  { id: 'satvik', name: 'Satvik', shortName: 'satvik (Mithi v1)', friendlyName: 'Satvik — Male Voice (Mithi v1 Flash)', locale: 'multilingual', languageGroup: 'Indic + English (Mithi)', gender: 'Male', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Built-in male voice of Oomni/mithi-v1-flash.' },
  { id: 'charvi', name: 'Charvi', shortName: 'charvi (Mithi v1)', friendlyName: 'Charvi — Female Voice (Mithi v1 Flash)', locale: 'multilingual', languageGroup: 'Indic + English (Mithi)', gender: 'Female', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Built-in female voice of Oomni/mithi-v1-flash.' },
];

export const MITHI_V2_VOICES: VoiceInfo[] = [
  { id: 'satvik', name: 'Satvik', shortName: 'satvik (Mithi v2)', friendlyName: 'Satvik — Young Male Warm Voice', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Male', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Warm male voice in Mithi v2 Flash.' },
  { id: 'anirban', name: 'Anirban', shortName: 'anirban (Mithi v2)', friendlyName: 'Anirban — Adult Male Narrator', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Male', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Steady adult male narrator in Mithi v2 Flash.' },
  { id: 'nakul', name: 'Nakul', shortName: 'nakul (Mithi v2)', friendlyName: 'Nakul — Young Male Bright Voice', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Male', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Youthful male voice in Mithi v2 Flash.' },
  { id: 'vasant', name: 'Vasant', shortName: 'vasant (Mithi v2)', friendlyName: 'Vasant — Mature Male Narrator', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Male', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Mature male voice in Mithi v2 Flash.' },
  { id: 'siddhant', name: 'Siddhant', shortName: 'siddhant (Mithi v2)', friendlyName: 'Siddhant — Adult Male Clear Voice', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Male', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Clear professional male voice in Mithi v2 Flash.' },
  { id: 'charvi', name: 'Charvi', shortName: 'charvi (Mithi v2)', friendlyName: 'Charvi — Young Female Energetic Voice', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Female', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Energetic female voice in Mithi v2 Flash.' },
  { id: 'ahana', name: 'Ahana', shortName: 'ahana (Mithi v2)', friendlyName: 'Ahana — Young Female Bright Voice', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Female', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Bright female voice in Mithi v2 Flash.' },
  { id: 'vaidehi', name: 'Vaidehi', shortName: 'vaidehi (Mithi v2)', friendlyName: 'Vaidehi — Adult Female Calm Voice', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Female', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Calm female voice in Mithi v2 Flash.' },
  { id: 'malini', name: 'Malini', shortName: 'malini (Mithi v2)', friendlyName: 'Malini — Mature Female Narrator', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Female', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Mature female storyteller in Mithi v2 Flash.' },
  { id: 'jahnavi', name: 'Jahnavi', shortName: 'jahnavi (Mithi v2)', friendlyName: 'Jahnavi — Adult Female Warm Voice', locale: 'multilingual', languageGroup: 'Indic + English (Mithi v2)', gender: 'Female', providerId: 'mithi-flash', supportsNativeEmotion: false, isExpressiveModel: false, isMultilingualModel: true, recommendedFor: ['Hindi', 'Bengali', 'English'], supportedLanguages: ['hi', 'bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], description: 'Warm adult female voice in Mithi v2 Flash.' },
];

export interface CrossEngineVoiceSlot {
  edgeVoiceId: string;
  gender: 'Male' | 'Female';
  maya2VoiceId: string;
  mithiV2VoiceId: string;
  mithiV1VoiceId: string;
  geminiVoiceId: string;
}

export const PERMANENT_VOICE_CROSS_ENGINE_SLOTS: CrossEngineVoiceSlot[] = [
  { edgeVoiceId: 'hi-IN-MadhurNeural', gender: 'Male', maya2VoiceId: 'Satvik', mithiV2VoiceId: 'satvik', mithiV1VoiceId: 'satvik', geminiVoiceId: 'Puck' },
  { edgeVoiceId: 'bn-IN-BashkarNeural', gender: 'Male', maya2VoiceId: 'Anirban', mithiV2VoiceId: 'anirban', mithiV1VoiceId: 'satvik', geminiVoiceId: 'Charon' },
  { edgeVoiceId: 'bn-BD-PradeepNeural', gender: 'Male', maya2VoiceId: 'Vasant', mithiV2VoiceId: 'vasant', mithiV1VoiceId: 'satvik', geminiVoiceId: 'Fenrir' },
  { edgeVoiceId: 'en-IN-PrabhatNeural', gender: 'Male', maya2VoiceId: 'Nakul', mithiV2VoiceId: 'nakul', mithiV1VoiceId: 'satvik', geminiVoiceId: 'Puck' },
  { edgeVoiceId: 'en-US-AndrewMultilingualNeural', gender: 'Male', maya2VoiceId: 'Siddhant', mithiV2VoiceId: 'siddhant', mithiV1VoiceId: 'satvik', geminiVoiceId: 'Charon' },
  { edgeVoiceId: 'hi-IN-SwaraNeural', gender: 'Female', maya2VoiceId: 'Charvi', mithiV2VoiceId: 'charvi', mithiV1VoiceId: 'charvi', geminiVoiceId: 'Kore' },
  { edgeVoiceId: 'bn-IN-TanishaaNeural', gender: 'Female', maya2VoiceId: 'Ahana', mithiV2VoiceId: 'ahana', mithiV1VoiceId: 'charvi', geminiVoiceId: 'Zephyr' },
  { edgeVoiceId: 'en-US-EmmaMultilingualNeural', gender: 'Female', maya2VoiceId: 'Vaidehi', mithiV2VoiceId: 'vaidehi', mithiV1VoiceId: 'charvi', geminiVoiceId: 'Kore' },
  { edgeVoiceId: 'en-IN-NeerjaExpressiveNeural', gender: 'Female', maya2VoiceId: 'Jahnavi', mithiV2VoiceId: 'jahnavi', mithiV1VoiceId: 'charvi', geminiVoiceId: 'Zephyr' },
  { edgeVoiceId: 'en-US-AvaMultilingualNeural', gender: 'Female', maya2VoiceId: 'Malini', mithiV2VoiceId: 'malini', mithiV1VoiceId: 'charvi', geminiVoiceId: 'Kore' },
];

/**
 * Merges live provider voices with the 10 permanent voice profiles so all 10
 * permanent profiles are always guaranteed present without duplicates.
 */
export function ensurePermanentVoicesIncluded(liveVoices: VoiceInfo[]): VoiceInfo[] {
  const byId = new Map<string, VoiceInfo>();
  for (const perm of PERMANENT_VOICE_PROFILES) {
    byId.set(perm.id, perm);
  }
  for (const live of liveVoices) {
    const existing = byId.get(live.id);
    if (existing) {
      byId.set(live.id, {
        ...live,
        name: existing.name,
        accentLabel: existing.accentLabel,
        description: existing.description,
        recommendedFor: Array.from(new Set([...existing.recommendedFor, ...live.recommendedFor])),
        supportedLanguages: existing.supportedLanguages ?? live.supportedLanguages,
      });
    } else {
      byId.set(live.id, live);
    }
  }
  return Array.from(byId.values());
}
