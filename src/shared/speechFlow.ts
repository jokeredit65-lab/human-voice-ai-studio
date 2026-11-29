/**
 * Shared Natural Speech Flow & Text Normalization Engine.
 * Prepares input scripts strictly at synthesis/analysis time (non-destructively)
 * to eliminate stuttering artifacts, duplicate filler words, broken Unicode combining marks,
 * stray punctuation pauses, and mid-sentence abbreviation splits.
 */

// Common Hindi, Bengali, and English function/pronoun/auxiliary words that never form
// legitimate reduplicated compounds when repeated with comma/space stutter artifacts.
const STUTTER_FUNCTION_WORDS = new Set([
  // Hindi pronouns, auxiliaries, particles, conjunctions
  'था', 'थे', 'थी', 'थीं', 'है', 'हैं', 'हूँ', 'हूं', 'हो', 'था।',
  'मैं', 'मै', 'तुम', 'हम', 'आप', 'वो', 'वह', 'यह', 'ये', 'वे',
  'उस', 'इस', 'उन', 'इन', 'उसे', 'इसे', 'उन्हें', 'इन्हें',
  'कि', 'की', 'के', 'का', 'को', 'से', 'में', 'पर', 'ने',
  'तो', 'भी', 'ही', 'और', 'या', 'लेकिन', 'मगर', 'परंतु', 'क्योंकि',
  'जो', 'जब', 'तब', 'अगर', 'यदि', 'क्या', 'कैसे', 'कहाँ', 'कब',
  'नहीं', 'नही', 'ना', 'मत', 'हाँ', 'हां',
  // Bengali pronouns, auxiliaries, particles, conjunctions
  'আমি', 'তুমি', 'আপনি', 'সে', 'তিনি', 'ও', 'এ', 'আমরা', 'তোমরা', 'তারা', 'ওরা',
  'ছিল', 'ছিলেন', 'ছিলাম', 'হয়', 'হয়েছে', 'আছে', 'আছেন', 'নেই', 'নয়',
  'যে', 'যদি', 'তবে', 'তাই', 'এবং', 'আর', 'বা', 'কিন্তু', 'কারণ', 'কেন',
  'কি', 'কী', 'কে', 'কোন', 'এই', 'সেই', 'ওই', 'না', 'হ্যাঁ',
  // English articles, pronouns, auxiliaries, conjunctions
  'the', 'a', 'an', 'i', 'you', 'he', 'she', 'it', 'we', 'they',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'has', 'have', 'had', 'do', 'does', 'did', 'will', 'would', 'can', 'could',
  'and', 'or', 'but', 'that', 'this', 'these', 'those', 'if', 'so',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from',
]);

const ABBREVIATION_PLACEHOLDER = '\uE000';

const COMMON_ABBREVIATIONS = [
  'Dr', 'Mr', 'Mrs', 'Ms', 'Prof', 'Sr', 'Jr', 'St', 'Rev', 'Col', 'Gen', 'Capt',
  'Lt', 'Sgt', 'Hon', 'Pres', 'Gov', 'Rep', 'Sen', 'Mt', 'Ft', 'Fig', 'Eq',
  'No', 'Vol', 'Ch', 'Sec', 'Art', 'Dept', 'Est', 'Inc', 'Ltd', 'Co', 'Corp',
  'Rs', 'Re', 'Pvt', 'Shri', 'Smt', 'Km', 'Cm', 'Mm', 'Kg', 'Gm',
  'etc', 'vs', 'viz', 'approx', 'eg', 'ie', 'am', 'pm',
];

/**
 * Cleans and normalizes text for fluent, uninterrupted, stutter-free neural speech.
 * Preserves original language words, intentional Hindi/Bengali reduplications (e.g. धीरे-धीरे, कभी कभी),
 * paragraph boundaries, and expressive punctuation.
 */
export function prepareTextForNaturalSpeech(rawText: string): string {
  if (!rawText) return '';

  // 1. Canonical Unicode NFC normalization (critical for Devanagari & Bengali matras/nukta)
  let text = rawText.normalize('NFC');

  // 2. Strip invisible garbage characters while keeping Indic ZWJ (\u200D) and ZWNJ (\u200C)
  text = text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u200B\u2060\uFEFF]/g, '');

  // 3. Convert non-breaking/fancy spaces into normal space
  text = text.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ');

  // 4. Join accidental mid-sentence single line breaks inside paragraphs into smooth spaces,
  // while keeping genuine double-newline paragraph breaks intact.
  const paragraphs = text.split(/\n{2,}/);
  const normalizedParagraphs: string[] = [];

  for (const para of paragraphs) {
    let p = para.replace(/\n+/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
    if (!p) continue;

    // Remove stray space before punctuation
    p = p.replace(/\s+([,.;:!?।॥؟،])/g, '$1');

    // Collapse repeated identical punctuation (e.g. ",," -> ",", "।।" -> "।")
    p = p
      .replace(/,{2,}/g, ',')
      .replace(/;{2,}/g, ';')
      .replace(/।{2,}/g, '।')
      .replace(/॥{2,}/g, '॥')
      .replace(/\?{2,}/g, '?')
      .replace(/!{2,}/g, '!');

    // Normalize ellipsis cleanly so TTS reads a smooth pause rather than stuttering
    p = p.replace(/\.{3,}|…+/g, '… ');

    // Ensure clean space after sentence/clause punctuation when followed directly by a word/letter
    // Avoid touching decimals (3.5) or multi-dot initials (U.S.)
    p = p.replace(/([।॥؟،,;!?])([^\s"'”’)\]}।॥.,!?])/g, '$1 $2');
    p = p.replace(/([A-Za-z\u0900-\u097F\u0980-\u09FF]{2,})\.(?=[\p{L}\p{N}])/gu, '$1. ');

    // Remove comma/semicolon/ellipsis-separated stutter duplicates like "था, था", "मैं, मैं", "वो, वो", "the, the"
    // Preserves hyphenated compounds like "धीरे-धीरे" or "कभी-कभी".
    p = p.replace(
      /(^|[\s"'“(])([\p{L}\p{M}]{1,24})\s*[,;،…]+\s*\2(?=$|[\s.,!?;:।॥؟"'”)\]])/giu,
      '$1$2'
    );
    // Run twice in case of triple stutters like "था, था, था"
    p = p.replace(
      /(^|[\s"'“(])([\p{L}\p{M}]{1,24})\s*[,;،…]+\s*\2(?=$|[\s.,!?;:।॥؟"'”)\]])/giu,
      '$1$2'
    );

    // Remove space-separated exact duplicate function/pronoun/auxiliary words (e.g. "था था", "मैं मैं", "वो वो", "the the")
    // without touching legitimate Hindi/Bengali reduplicative adverbs/adjectives like "धीरे धीरे" or "छोटे छोटे".
    p = p.replace(
      /(^|[\s"'“(])([\p{L}\p{M}]{1,20})\s+\2(?=$|[\s.,!?;:।॥؟"'”)\]])/giu,
      (full, prefix: string, word: string) => {
        if (STUTTER_FUNCTION_WORDS.has(word.toLowerCase())) {
          return `${prefix}${word}`;
        }
        return full;
      }
    );

    p = p.replace(/[ \t]{2,}/g, ' ').trim();
    if (p) {
      normalizedParagraphs.push(p);
    }
  }

  return normalizedParagraphs.join('\n\n');
}

/**
 * Splits a single paragraph into complete sentences without breaking on decimals (3.5),
 * initials (A. K. Sharma, U.S.), or common abbreviations (Dr., Mr., Rs., etc.).
 */
export function splitParagraphIntoCleanSentences(paragraph: string): string[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [];

  // Temporarily protect decimals (e.g. 3.5), multi-dot abbreviations (a.m., p.m., e.g., i.e., U.S.), and titles (Dr., Mr., Rs.)
  let masked = trimmed;
  masked = masked.replace(/(\d)\.(\d)/g, `$1${ABBREVIATION_PLACEHOLDER}$2`);
  // Protect multi-dot abbreviations like p.m., a.m., e.g., i.e., U.S. when not at end of sentence before Capital
  masked = masked.replace(
    /\b(?:[A-Za-z]\.){2,}(?=\s+[a-z0-9,(])/g,
    (m) => m.replaceAll('.', ABBREVIATION_PLACEHOLDER)
  );
  masked = masked.replace(/\b([A-Za-z])\.(?=\s*[A-Za-z]\.)/g, `$1${ABBREVIATION_PLACEHOLDER}`);
  const abbrPattern = new RegExp(`\\b(${COMMON_ABBREVIATIONS.join('|')})\\.`, 'gi');
  masked = masked.replace(abbrPattern, `$1${ABBREVIATION_PLACEHOLDER}`);

  const rawParts = masked.match(/[^.!?।॥؟。！？]+(?:[.!?।॥؟。！？]+["'”’)\]]*|$)/g) ?? [masked];
  const restored = rawParts
    .map((part) => part.replaceAll(ABBREVIATION_PLACEHOLDER, '.').trim())
    .filter((part) => part.length > 0);

  // Merge tiny standalone punctuation/1-char orphan fragments back into the previous sentence
  const merged: string[] = [];
  for (const s of restored) {
    if (merged.length > 0 && /^["'”’)\].!?।॥]+$/.test(s)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]}${s}`;
    } else {
      merged.push(s);
    }
  }

  return merged;
}

/**
 * Returns a concise phonetic & language context hint for Gemini TTS style direction
 * so words are pronounced with native everyday phonetics rather than foreign accent drift.
 */
export function buildLanguagePhoneticHint(locale?: string): string {
  if (!locale || locale === 'auto' || locale === 'multilingual') {
    return 'Speak each language in its native everyday accent and accurate phonetics without accent drift.';
  }
  const lower = locale.toLowerCase();
  if (lower.startsWith('hi')) {
    return 'Speak in natural everyday Hindi with accurate Hindi phonetics, clear matras and consonants, and smooth conversational rhythm.';
  }
  if (lower === 'bn-bd') {
    return 'Speak in natural everyday Bangladeshi Bengali with authentic Bangla phonetics and smooth conversational rhythm.';
  }
  if (lower.startsWith('bn')) {
    return 'Speak in natural everyday Indian Bengali with authentic Bangla phonetics and smooth conversational rhythm.';
  }
  if (lower === 'en-in') {
    return 'Speak in clear, natural Indian English / Hinglish with accurate pronunciation of local names and words.';
  }
  if (lower.startsWith('en')) {
    return 'Speak in clear, fluent conversational English with natural connected phrasing.';
  }
  if (lower.startsWith('ur')) {
    return 'Speak in natural everyday Urdu with authentic phonetics and smooth phrasing.';
  }
  if (lower.startsWith('ar')) {
    return 'Speak in natural, clear Arabic with accurate phonetics and smooth connected flow.';
  }
  return `Speak fluently with native pronunciation for ${locale}.`;
}

/**
 * Builds the final Gemini TTS speechMetadata.style prompt combining:
 * 1. User / preset / character expressive style direction
 * 2. Language phonetic context
 * 3. Non-negotiable speech clarity, connected flow, and anti-stutter directives
 */
export function buildGeminiSpeechStylePrompt(options: {
  baseStyle?: string;
  languageCode?: string;
}): string {
  const parts: string[] = [];
  const base = options.baseStyle?.trim();
  if (base) {
    parts.push(base.replace(/[.]+$/, ''));
  }

  parts.push(buildLanguagePhoneticHint(options.languageCode));
  parts.push(
    'Pronounce every word completely and clearly with smooth, uninterrupted connected speech. Never stutter, repeat words, repeat syllables, skip words, or add unnatural mid-sentence pauses. Keep emotional expression articulate while maintaining consistent voice identity.'
  );

  return parts.join('. ').slice(0, 500);
}

/**
 * Safeguard for chunk seams: if an upstream sentence/clause splitter ever left
 * the trailing word of the previous chunk repeated at the very start of the next chunk,
 * trims the accidental seam duplicate cleanly without losing words.
 */
export function guardChunkBoundaryNoOverlap(prevChunk: string, nextChunk: string): string {
  const prevTrim = prevChunk.trim();
  const nextTrim = nextChunk.trim();
  if (!prevTrim || !nextTrim) return nextTrim;

  const prevWords = prevTrim.split(/\s+/);
  const nextWords = nextTrim.split(/\s+/);
  if (prevWords.length < 2 || nextWords.length < 3) return nextTrim;

  const lastPrev = prevWords[prevWords.length - 1].replace(/[.,!?;:।॥"'”’)\]]+$/g, '').toLowerCase();
  const firstNext = nextWords[0].replace(/^[("'“‘]+|[.,!?;:।॥"'”’)\]]+$/g, '').toLowerCase();

  if (lastPrev && firstNext && lastPrev === firstNext && STUTTER_FUNCTION_WORDS.has(firstNext)) {
    return nextWords.slice(1).join(' ').trim();
  }
  return nextTrim;
}

