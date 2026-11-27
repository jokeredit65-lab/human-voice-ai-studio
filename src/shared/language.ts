import type {
  DetectedPhraseSegment,
  LanguagePreference,
  MultilingualVoiceMap,
  PronunciationRule,
} from './types.ts';

const DEVANAGARI_RE = /[\u0900-\u0963\u0966-\u097F]/g;
const BENGALI_RE = /[\u0980-\u09FF]/g;
const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const KANA_RE = /[\u3040-\u30FF]/g;
const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF]/g;
const HAN_RE = /[\u4E00-\u9FFF]/g;
const LATIN_WORD_RE = /[A-Za-zÀ-ÿ]+/g;

// Urdu-distinctive Perso-Arabic letters (rare/absent in standard Arabic)
const URDU_SPECIFIC_CHARS_RE = /[پچژگڑٹڈےہںھ]/g;

const URDU_WORDS = new Set([
  'ہے', 'ہیں', 'اور', 'میں', 'کا', 'کی', 'کے', 'نہیں', 'یہ', 'وہ', 'تم', 'ہم',
  'آپ', 'کیا', 'بہت', 'اچھا', 'چلو', 'باہر', 'موسم', 'آج', 'تھا', 'تھی', 'تھے',
  'ہو', 'کر', 'رہا', 'رہی', 'گھومنے', 'چلتے', 'خوش', 'زندگی', 'کہانی',
]);

const ARABIC_WORDS = new Set([
  'في', 'من', 'على', 'إلى', 'عن', 'هذا', 'هذه', 'كان', 'كانت', 'التي', 'الذي',
  'مع', 'اليوم', 'الطقس', 'جميل', 'جدا', 'مرحبا', 'أهلا', 'كيف', 'هيا', 'بنا',
  'نخرج', 'نزهة', 'شكرا', 'جزيلا', 'سعيد', 'أنا', 'نحن',
]);

const HINGLISH_MARKERS = new Set([
  'kya', 'hai', 'hain', 'nahi', 'nhi', 'na', 'tum', 'aap', 'mera', 'meri', 'mere',
  'tera', 'teri', 'hum', 'main', 'mein', 'mai', 'aur', 'bhai', 'yaar', 'kaise',
  'kaisa', 'kaisi', 'raha', 'rahi', 'rahe', 'tha', 'thi', 'the', 'hoga', 'hogi',
  'karo', 'karna', 'krna', 'bhi', 'acha', 'achha', 'theek', 'thik', 'kyu', 'kyun',
  'kyunki', 'jab', 'tab', 'ab', 'abhi', 'kal', 'aaj', 'raat', 'subah', 'ghar',
  'maa', 'baap', 'beta', 'dost', 'chalo', 'dekho', 'suno', 'bolo', 'batao',
  'kuch', 'sab', 'bahut', 'bohot', 'thoda', 'zyada', 'lekin', 'magar', 'agar',
  'phir', 'fir', 'wala', 'wali', 'wale', 'par', 'pe', 'se', 'ko', 'ka', 'ki', 'ke',
  'ho', 'gaya', 'gayi', 'gaye', 'mat', 'toh', 'to', 'yahan', 'wahan', 'kahan',
  'jaan', 'dil', 'zindagi', 'kahani', 'awaaz', 'mausam', 'ghoomne',
]);

const BENGALI_BD_HINTS = new Set([
  'পানি', 'দাওয়াত', 'ভাইয়া', 'আপু', 'অনেক', 'আবহাওয়াটা', 'ঘুরে', 'আসি',
  'ইনশাআল্লাহ', 'আসসালামু', 'ভালোবাসি', 'ঢাকা', 'বাংলাদেশ',
]);

const SPANISH_WORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'que', 'para', 'con', 'por', 'hoy', 'hace',
  'muy', 'buen', 'tiempo', 'vamos', 'dar', 'paseo', 'fuera', 'hola', 'gracias',
  'buenos', 'días', 'tardes', 'está', 'estoy', 'porque', 'cómo', 'pero', 'más',
]);

const FRENCH_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'est', 'sont', 'il', 'elle', 'nous', 'vous',
  'fait', 'vraiment', 'beau', "aujourd'hui", 'allons', 'promener', 'dehors', 'bonjour',
  'merci', 'pour', 'avec', 'dans', 'mais', 'très', 'cette', 'être', 'avoir',
]);

const GERMAN_WORDS = new Set([
  'der', 'die', 'das', 'ein', 'eine', 'und', 'ist', 'sind', 'wetter', 'heute',
  'wunderschön', 'lass', 'uns', 'nach', 'draußen', 'gehen', 'mit', 'für', 'nicht',
  'ich', 'wir', 'sie', 'haben', 'werden', 'guten', 'tag', 'danke', 'sehr', 'schön',
]);

const PORTUGUESE_WORDS = new Set([
  'o', 'a', 'os', 'as', 'um', 'uma', 'tempo', 'está', 'lindo', 'hoje', 'vamos',
  'dar', 'volta', 'fora', 'lá', 'não', 'sim', 'para', 'com', 'muito', 'obrigado',
  'obrigada', 'bom', 'dia', 'tudo', 'bem', 'são', 'você', 'então', 'também',
]);

export const LOCALE_DISPLAY_NAMES: Record<string, string> = {
  'hi-IN': 'Hindi',
  'bn-IN': 'Bengali (India)',
  'bn-BD': 'Bengali (Bangladesh)',
  'en-US': 'English (US)',
  'en-GB': 'English (UK)',
  'en-IN': 'English (India) / Hinglish',
  'ur-PK': 'Urdu (Pakistan)',
  'ur-IN': 'Urdu (India)',
  'ar-SA': 'Arabic',
  'ar-EG': 'Arabic (Egypt)',
  'es-ES': 'Spanish (Spain)',
  'es-MX': 'Spanish (Mexico)',
  'fr-FR': 'French',
  'de-DE': 'German',
  'pt-BR': 'Portuguese (Brazil)',
  'pt-PT': 'Portuguese (Portugal)',
  'ja-JP': 'Japanese',
  'ko-KR': 'Korean',
  'zh-CN': 'Chinese (Mandarin)',
};

export function getLanguageDisplayName(locale: string): string {
  if (LOCALE_DISPLAY_NAMES[locale]) return LOCALE_DISPLAY_NAMES[locale];
  const prefix = locale.split('-')[0];
  const fallback: Record<string, string> = {
    hi: 'Hindi',
    bn: 'Bengali',
    en: 'English',
    ur: 'Urdu',
    ar: 'Arabic',
    es: 'Spanish',
    fr: 'French',
    de: 'German',
    pt: 'Portuguese',
    ja: 'Japanese',
    ko: 'Korean',
    zh: 'Chinese',
  };
  return fallback[prefix] ?? locale;
}

export interface LanguageDetectionResult {
  detectedLocale: string;
  label: string;
  isMultilingual: boolean;
  scriptsPresent: string[];
  confidence: 'high' | 'medium';
  method: string;
  reason: string;
}

function identifyArabicScriptLanguage(text: string): { locale: 'ur-PK' | 'ar-SA'; label: 'Urdu' | 'Arabic'; confidence: 'high' | 'medium'; reason: string } {
  const urduChars = (text.match(URDU_SPECIFIC_CHARS_RE) ?? []).length;
  const tokens = text.split(/\s+/);
  let urHits = 0;
  let arHits = 0;
  for (const raw of tokens) {
    const clean = raw.replace(/[،۔؟!.,:;()\[\]"']/g, '');
    if (URDU_WORDS.has(clean)) urHits++;
    if (ARABIC_WORDS.has(clean)) arHits++;
  }
  if (urduChars > 0 || urHits > arHits) {
    return {
      locale: 'ur-PK',
      label: 'Urdu',
      confidence: urduChars > 0 || urHits >= 2 ? 'high' : 'medium',
      reason: 'Arabic script + Urdu lexical/orthographic features detected',
    };
  }
  return {
    locale: 'ar-SA',
    label: 'Arabic',
    confidence: arHits >= 1 ? 'high' : 'medium',
    reason: 'Arabic script + Arabic lexical features detected',
  };
}

function identifyLatinLanguage(text: string): { locale: string; label: string; confidence: 'high' | 'medium'; reason: string } {
  const lower = text.toLowerCase();
  const words = (lower.match(LATIN_WORD_RE) ?? []);

  let esScore = (/[ñ¿¡]/.test(lower) ? 3 : 0);
  let frScore = (/[œçàâêîôûéèù]/.test(lower) ? 1.5 : 0);
  let deScore = (/[ßäöü]/.test(lower) ? 2.5 : 0);
  let ptScore = (/[ãõ]/.test(lower) ? 3 : 0) + (/ç/.test(lower) ? 1 : 0);
  let hinglishScore = 0;

  for (const w of words) {
    if (SPANISH_WORDS.has(w)) esScore += 1;
    if (FRENCH_WORDS.has(w)) frScore += 1;
    if (GERMAN_WORDS.has(w)) deScore += 1;
    if (PORTUGUESE_WORDS.has(w)) ptScore += 1;
    if (HINGLISH_MARKERS.has(w)) hinglishScore += 1.2;
  }

  // Distinct Spanish / French / German / Portuguese contractions/diacritics
  if (/\b(aujourd'hui|l'|d'|qu'|c'est|j'ai)\b/.test(lower)) frScore += 2.5;
  if (/\b(nicht|ich|und|das|ist)\b/.test(lower)) deScore += 1;
  if (/\b(não|são|você|está)\b/.test(lower)) ptScore += 2;

  const scores = [
    { locale: 'es-ES', label: 'Spanish', score: esScore },
    { locale: 'fr-FR', label: 'French', score: frScore },
    { locale: 'de-DE', label: 'German', score: deScore },
    { locale: 'pt-BR', label: 'Portuguese', score: ptScore },
    { locale: 'en-IN', label: 'Hinglish', score: hinglishScore },
  ].sort((a, b) => b.score - a.score);

  const top = scores[0];
  if (top.score >= 2.2) {
    return {
      locale: top.locale,
      label: top.label,
      confidence: top.score >= 3.5 ? 'high' : 'medium',
      reason: `Latin script + ${top.label} lexical/diacritic identification`,
    };
  }

  return {
    locale: 'en-US',
    label: 'English',
    confidence: 'high',
    reason: 'Latin script + English lexical baseline',
  };
}

function identifyBengaliLocale(text: string): 'bn-IN' | 'bn-BD' {
  const words = text.split(/\s+/);
  let bdHits = 0;
  for (const raw of words) {
    const clean = raw.replace(/[।,!?."']/g, '');
    if (BENGALI_BD_HINTS.has(clean)) bdHits++;
  }
  return bdHits >= 1 ? 'bn-BD' : 'bn-IN';
}

export function detectTextLanguage(text: string): LanguageDetectionResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      detectedLocale: 'en-US',
      label: 'English',
      isMultilingual: false,
      scriptsPresent: ['English'],
      confidence: 'medium',
      method: 'Default baseline',
      reason: 'Empty input',
    };
  }

  const devanagariCount = (trimmed.match(DEVANAGARI_RE) ?? []).length;
  const bengaliCount = (trimmed.match(BENGALI_RE) ?? []).length;
  const arabicScriptCount = (trimmed.match(ARABIC_SCRIPT_RE) ?? []).length;
  const kanaCount = (trimmed.match(KANA_RE) ?? []).length;
  const hangulCount = (trimmed.match(HANGUL_RE) ?? []).length;
  const hanCount = (trimmed.match(HAN_RE) ?? []).length;
  const latinWords = trimmed.match(LATIN_WORD_RE) ?? [];

  const scriptsPresent: string[] = [];
  if (devanagariCount >= 2) scriptsPresent.push('Hindi');
  if (bengaliCount >= 2) scriptsPresent.push('Bengali');
  if (arabicScriptCount >= 2) {
    const arOrUr = identifyArabicScriptLanguage(trimmed);
    scriptsPresent.push(arOrUr.label);
  }
  if (kanaCount >= 1) scriptsPresent.push('Japanese');
  else if (hanCount >= 2 && hangulCount === 0) scriptsPresent.push('Chinese');
  if (hangulCount >= 2) scriptsPresent.push('Korean');
  if (latinWords.length >= 2) {
    const lat = identifyLatinLanguage(trimmed);
    scriptsPresent.push(lat.label);
  }

  if (scriptsPresent.length >= 2) {
    // Pick dominant script by character weight
    const weights: Array<{ locale: string; weight: number }> = [
      { locale: 'hi-IN', weight: devanagariCount },
      { locale: identifyBengaliLocale(trimmed), weight: bengaliCount },
      { locale: arabicScriptCount >= 2 ? identifyArabicScriptLanguage(trimmed).locale : 'ar-SA', weight: arabicScriptCount },
      { locale: 'ja-JP', weight: kanaCount * 2 },
      { locale: 'ko-KR', weight: hangulCount },
      { locale: 'zh-CN', weight: kanaCount === 0 ? hanCount : 0 },
      { locale: latinWords.length >= 2 ? identifyLatinLanguage(trimmed).locale : 'en-US', weight: latinWords.length * 3 },
    ].sort((a, b) => b.weight - a.weight);

    return {
      detectedLocale: weights[0].locale,
      label: `Multilingual (${scriptsPresent.join(' + ')})`,
      isMultilingual: true,
      scriptsPresent,
      confidence: 'high',
      method: 'Script + Lexical Identification',
      reason: `Mixed languages detected: ${scriptsPresent.join(' + ')}`,
    };
  }

  if (bengaliCount >= 2) {
    const bnLocale = identifyBengaliLocale(trimmed);
    return {
      detectedLocale: bnLocale,
      label: bnLocale === 'bn-BD' ? 'Bengali (Bangladesh)' : 'Bengali (India)',
      isMultilingual: false,
      scriptsPresent: ['Bengali'],
      confidence: 'high',
      method: 'Script + Regional Lexical ID',
      reason: 'Bengali Unicode script + regional vocabulary analysis',
    };
  }

  if (devanagariCount >= 2) {
    return {
      detectedLocale: 'hi-IN',
      label: 'Hindi',
      isMultilingual: false,
      scriptsPresent: ['Hindi'],
      confidence: 'high',
      method: 'Devanagari Script ID',
      reason: 'Devanagari script detected',
    };
  }

  if (arabicScriptCount >= 2) {
    const arOrUr = identifyArabicScriptLanguage(trimmed);
    return {
      detectedLocale: arOrUr.locale,
      label: arOrUr.label,
      isMultilingual: false,
      scriptsPresent: [arOrUr.label],
      confidence: arOrUr.confidence,
      method: 'Arabic Script + Lexical Disambiguation',
      reason: arOrUr.reason,
    };
  }

  if (kanaCount >= 1) {
    return {
      detectedLocale: 'ja-JP',
      label: 'Japanese',
      isMultilingual: false,
      scriptsPresent: ['Japanese'],
      confidence: 'high',
      method: 'Kana/Kanji Script ID',
      reason: 'Japanese Hiragana/Katakana detected',
    };
  }

  if (hangulCount >= 2) {
    return {
      detectedLocale: 'ko-KR',
      label: 'Korean',
      isMultilingual: false,
      scriptsPresent: ['Korean'],
      confidence: 'high',
      method: 'Hangul Script ID',
      reason: 'Korean Hangul script detected',
    };
  }

  if (hanCount >= 2) {
    return {
      detectedLocale: 'zh-CN',
      label: 'Chinese',
      isMultilingual: false,
      scriptsPresent: ['Chinese'],
      confidence: 'high',
      method: 'Han Script ID',
      reason: 'Chinese Han characters detected (no Kana/Hangul)',
    };
  }

  const lat = identifyLatinLanguage(trimmed);
  return {
    detectedLocale: lat.locale,
    label: lat.label,
    isMultilingual: false,
    scriptsPresent: [lat.label],
    confidence: lat.confidence,
    method: 'Latin Script + Lexical Identification',
    reason: lat.reason,
  };
}

function isFemaleVoiceId(voiceId: string): boolean {
  return /Swara|Tanishaa|Nabanita|Neerja|Aria|Ava|Emma|Jenny|Sonia|Libby|Uzma|Gul|Salma|Laila|Amina|Ximena|Elvira|Dalia|Vivienne|Denise|Eloise|Tanja|Thalita|Francisca|Raquel|Nanami|SunHi|Xiaoxiao|Xiaoyi/i.test(voiceId);
}

export function pickDefaultVoiceForLocale(
  locale: string,
  preferFemale: boolean,
  customMap?: MultilingualVoiceMap
): string {
  if (customMap?.byLocale?.[locale]) return customMap.byLocale[locale];
  if (locale.startsWith('bn')) {
    if (customMap?.bengaliVoiceId) return customMap.bengaliVoiceId;
    if (locale === 'bn-BD') return preferFemale ? 'bn-BD-NabanitaNeural' : 'bn-BD-PradeepNeural';
    return preferFemale ? 'bn-IN-TanishaaNeural' : 'bn-IN-BashkarNeural';
  }
  if (locale.startsWith('hi')) {
    if (customMap?.hindiVoiceId) return customMap.hindiVoiceId;
    return preferFemale ? 'hi-IN-SwaraNeural' : 'hi-IN-MadhurNeural';
  }
  if (locale === 'en-IN') {
    if (customMap?.hinglishVoiceId) return customMap.hinglishVoiceId;
    if (customMap?.englishVoiceId) return customMap.englishVoiceId;
    return preferFemale ? 'en-IN-NeerjaExpressiveNeural' : 'en-IN-PrabhatNeural';
  }
  if (locale === 'en-GB') {
    if (customMap?.englishVoiceId) return customMap.englishVoiceId;
    return preferFemale ? 'en-GB-SoniaNeural' : 'en-GB-RyanNeural';
  }
  if (locale.startsWith('en')) {
    if (customMap?.englishVoiceId) return customMap.englishVoiceId;
    return preferFemale ? 'en-US-AvaMultilingualNeural' : 'en-US-AndrewMultilingualNeural';
  }
  if (locale.startsWith('ur')) {
    return preferFemale ? 'ur-PK-UzmaNeural' : 'ur-PK-AsadNeural';
  }
  if (locale.startsWith('ar')) {
    return preferFemale ? 'ar-EG-SalmaNeural' : 'ar-EG-ShakirNeural';
  }
  if (locale.startsWith('es')) {
    return preferFemale ? 'es-ES-XimenaNeural' : 'es-ES-AlvaroNeural';
  }
  if (locale.startsWith('fr')) {
    return preferFemale ? 'fr-FR-VivienneMultilingualNeural' : 'fr-FR-RemyMultilingualNeural';
  }
  if (locale.startsWith('de')) {
    return preferFemale ? 'de-DE-TanjaNeural' : 'de-DE-ChristophNeural';
  }
  if (locale.startsWith('pt')) {
    return preferFemale ? 'pt-BR-ThalitaMultilingualNeural' : 'pt-BR-AntonioNeural';
  }
  if (locale.startsWith('ja')) {
    return preferFemale ? 'ja-JP-NanamiNeural' : 'ja-JP-KeitaNeural';
  }
  if (locale.startsWith('ko')) {
    return preferFemale ? 'ko-KR-SunHiNeural' : 'ko-KR-HyunsuMultilingualNeural';
  }
  if (locale.startsWith('zh')) {
    return preferFemale ? 'zh-CN-XiaoxiaoNeural' : 'zh-CN-YunxiNeural';
  }

  return preferFemale ? 'en-US-AvaMultilingualNeural' : 'en-US-AndrewMultilingualNeural';
}

export function resolveVoiceForLanguagePreference(
  requestedVoiceId: string,
  languagePreference: LanguagePreference | undefined,
  text: string,
  customMap?: MultilingualVoiceMap
): { voiceId: string; detected: LanguageDetectionResult; autoSwitched: boolean } {
  const detected = detectTextLanguage(text);
  const preferFemale = isFemaleVoiceId(requestedVoiceId);

  if (languagePreference && languagePreference !== 'auto' && languagePreference !== 'multilingual') {
    const reqPrefix = requestedVoiceId.split('-')[0];
    const detPrefix = detected.detectedLocale.split('-')[0];

    // Guardrail: never read Bengali with Hindi voice, Hindi with Bengali voice, Arabic with Hindi, etc.
    if (!detected.isMultilingual && ['hi', 'bn', 'ur', 'ar', 'ja', 'ko', 'zh'].includes(detPrefix) && reqPrefix !== detPrefix) {
      return {
        voiceId: pickDefaultVoiceForLocale(detected.detectedLocale, preferFemale, customMap),
        detected,
        autoSwitched: true,
      };
    }
    return { voiceId: requestedVoiceId, detected, autoSwitched: false };
  }

  const reqPrefix = requestedVoiceId.split('-')[0];
  const detPrefix = detected.detectedLocale.split('-')[0];
  if (reqPrefix === detPrefix && !detected.isMultilingual) {
    return { voiceId: requestedVoiceId, detected, autoSwitched: false };
  }

  const picked = pickDefaultVoiceForLocale(detected.detectedLocale, preferFemale, customMap);
  return {
    voiceId: picked,
    detected,
    autoSwitched: picked !== requestedVoiceId,
  };
}

export function splitTextIntoSentences(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const sentences: string[] = [];
  const paragraphs = normalized.split(/\n+/);

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) continue;
    const parts = trimmedPara.match(/[^.!?।॥؟。！？]+(?:[.!?।॥؟。！？]+["'”’)\]]*|$)/g);
    if (parts) {
      for (const p of parts) {
        const clean = p.trim();
        if (clean) sentences.push(clean);
      }
    } else {
      sentences.push(trimmedPara);
    }
  }
  return sentences;
}

type ScriptBucket = 'bn' | 'hi' | 'ar_ur' | 'ja' | 'ko' | 'zh' | 'latin' | 'neutral';

function classifyCharBucket(ch: string): ScriptBucket {
  const code = ch.charCodeAt(0);
  if (code === 0x0964 || code === 0x0965) return 'neutral'; // Shared Danda punctuation (। ॥)
  if (code >= 0x0980 && code <= 0x09ff) return 'bn';
  if (code >= 0x0900 && code <= 0x097f) return 'hi';
  if (
    (code >= 0x0600 && code <= 0x06ff) ||
    (code >= 0x0750 && code <= 0x077f) ||
    (code >= 0xfb50 && code <= 0xfdff) ||
    (code >= 0xfe70 && code <= 0xfeff)
  ) {
    return 'ar_ur';
  }
  if (code >= 0x3040 && code <= 0x30ff) return 'ja';
  if ((code >= 0xac00 && code <= 0xd7af) || (code >= 0x1100 && code <= 0x11ff)) return 'ko';
  if (code >= 0x4e00 && code <= 0x9fff) return 'zh';
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 192 && code <= 255)) {
    return 'latin';
  }
  return 'neutral';
}

/**
 * Splits a single sentence at script code-switching boundaries
 * (e.g. "आज আমি बहुत खुश हूँ, क्योंकि আজ আমার जन्मदिन है।")
 * preserving every word, spelling, and punctuation mark intact.
 */
function splitIntraSentenceUniversal(sentence: string): Array<{
  text: string;
  detectedLocale: string;
  languageName: string;
  confidence: 'high' | 'medium';
  method: string;
}> {
  const tokens = sentence.match(/\S+\s*/g) ?? [sentence];
  const groups: Array<{ text: string; bucket: ScriptBucket }> = [];

  for (const token of tokens) {
    const counts: Record<ScriptBucket, number> = {
      bn: 0,
      hi: 0,
      ar_ur: 0,
      ja: 0,
      ko: 0,
      zh: 0,
      latin: 0,
      neutral: 0,
    };

    for (let i = 0; i < token.length; i++) {
      counts[classifyCharBucket(token[i])]++;
    }

    let dominant: ScriptBucket = 'neutral';
    let bestCount = 0;
    (['bn', 'hi', 'ar_ur', 'ja', 'ko', 'zh', 'latin'] as ScriptBucket[]).forEach((b) => {
      if (counts[b] > bestCount) {
        bestCount = counts[b];
        dominant = b;
      }
    });

    if (dominant === 'neutral') {
      dominant = groups[groups.length - 1]?.bucket ?? 'latin';
    }

    // Merge Japanese Kana + adjacent Kanji seamlessly
    const last = groups[groups.length - 1];
    if (last && (last.bucket === dominant || (last.bucket === 'ja' && dominant === 'zh') || (last.bucket === 'zh' && dominant === 'ja'))) {
      if (dominant === 'ja') last.bucket = 'ja';
      last.text += token;
    } else {
      groups.push({ text: token, bucket: dominant });
    }
  }

  return groups
    .map((g) => {
      const clean = g.text.trim();
      const det = detectTextLanguage(clean);
      return {
        text: clean,
        detectedLocale: det.detectedLocale,
        languageName: getLanguageDisplayName(det.detectedLocale),
        confidence: det.confidence,
        method: det.method,
      };
    })
    .filter((g) => g.text.length > 0);
}

/**
 * Universal segmenter for natural rhythm & multilingual code-switching:
 * - Preserves paragraphs, full stops, and original spelling/colloquial words
 * - Splits intra-sentence script transitions (e.g. Hindi <-> Bengali <-> English)
 * - Uses short 45ms micro-pauses inside code-switched sentences for smooth human flow
 * - Uses breathing pauses on long comma clauses when breathingPauses=true
 */
export function buildUniversalDetectedSegments(
  rawText: string,
  options: {
    sentencePauseMs: number;
    breathingPauses: boolean;
    multilingualSplit: boolean;
    forcedLocale?: string;
  }
): DetectedPhraseSegment[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n{2,}/);
  const results: DetectedPhraseSegment[] = [];
  const paragraphPauseMs = Math.max(options.sentencePauseMs + 320, 620);
  const commaPauseMs = options.breathingPauses
    ? Math.max(110, Math.min(200, Math.round(options.sentencePauseMs * 0.45)))
    : 0;

  let indexCounter = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx].replace(/\n+/g, ' ').trim();
    if (!para) continue;

    const sentences = para.match(/[^.!?।॥؟。！？]+(?:[.!?।॥؟。！？]+["'”’)\]]*|$)/g) ?? [para];
    const isLastPara = pIdx === paragraphs.length - 1;

    for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
      const sentence = sentences[sIdx].trim();
      if (!sentence) continue;
      const isLastSentenceInPara = sIdx === sentences.length - 1;
      const endPause = isLastSentenceInPara
        ? isLastPara
          ? 0
          : paragraphPauseMs
        : options.sentencePauseMs;

      if (options.multilingualSplit) {
        const runs = splitIntraSentenceUniversal(sentence);
        for (let rIdx = 0; rIdx < runs.length; rIdx++) {
          const run = runs[rIdx];
          const isLastRun = rIdx === runs.length - 1;
          results.push({
            index: indexCounter++,
            text: run.text,
            detectedLocale: run.detectedLocale,
            languageName: run.languageName,
            confidence: run.confidence,
            method: run.method,
            pauseAfterMs: isLastRun ? endPause : 45,
            isParagraphEnd: isLastRun && isLastSentenceInPara && !isLastPara,
          });
        }
      } else {
        const det = options.forcedLocale
          ? {
              detectedLocale: options.forcedLocale,
              label: getLanguageDisplayName(options.forcedLocale),
              confidence: 'high' as const,
              method: 'Manual Language Lock',
            }
          : detectTextLanguage(sentence);

        if (options.breathingPauses && sentence.length > 80 && /[,;—–،]/.test(sentence)) {
          const clauses = sentence.match(/[^,;—–،]+(?:[,;—–،]+|$)/g) ?? [sentence];
          let buffered = '';
          for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
            const c = clauses[cIdx].trim();
            if (!c) continue;
            buffered = buffered ? `${buffered} ${c}` : c;
            const isLastClause = cIdx === clauses.length - 1;
            if (buffered.length >= 48 || isLastClause) {
              results.push({
                index: indexCounter++,
                text: buffered,
                detectedLocale: det.detectedLocale,
                languageName: getLanguageDisplayName(det.detectedLocale),
                confidence: det.confidence,
                method: det.method,
                pauseAfterMs: isLastClause ? endPause : commaPauseMs,
                isParagraphEnd: isLastClause && isLastSentenceInPara && !isLastPara,
              });
              buffered = '';
            }
          }
        } else {
          results.push({
            index: indexCounter++,
            text: sentence,
            detectedLocale: det.detectedLocale,
            languageName: getLanguageDisplayName(det.detectedLocale),
            confidence: det.confidence,
            method: det.method,
            pauseAfterMs: endPause,
            isParagraphEnd: isLastSentenceInPara && !isLastPara,
          });
        }
      }
    }
  }

  return results;
}

/**
 * Applies user-defined Custom Pronunciation Dictionary rules non-destructively
 * strictly at synthesis time without altering the user's saved script text.
 */
export function applyPronunciationDictionary(
  text: string,
  rules: PronunciationRule[] | undefined,
  locale: string
): string {
  if (!rules || rules.length === 0) return text;
  const langPrefix = locale.split('-')[0].toLowerCase();
  let output = text;

  for (const rule of rules) {
    if (!rule.enabled || !rule.term.trim() || !rule.spokenAs.trim()) continue;
    const scope = (rule.languageLocale || 'all').toLowerCase();
    if (scope !== 'all' && scope !== locale.toLowerCase() && scope !== langPrefix) {
      continue;
    }

    const escapedTerm = rule.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isAsciiWord = /^[A-Za-z0-9_]+$/.test(rule.term);
    const pattern =
      rule.matchWholeWord && isAsciiWord
        ? `\\b${escapedTerm}\\b`
        : rule.matchWholeWord
        ? `(?<=^|[\\s.,!?;:"'()\\[\\]])${escapedTerm}(?=$|[\\s.,!?;:"'()\\[\\]])`
        : escapedTerm;

    const flags = rule.caseSensitive ? 'g' : 'gi';
    try {
      const re = new RegExp(pattern, flags);
      output = output.replace(re, rule.spokenAs);
    } catch {
      // Fallback to literal replace if lookbehind unsupported
      output = output.split(rule.term).join(rule.spokenAs);
    }
  }

  return output;
}
