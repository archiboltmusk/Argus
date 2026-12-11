// Zero-dependency lyric transliteration for Japanese Kana, Korean Hangul,
// Cyrillic, Greek, and Devanagari scripts.

const HIRAGANA: Record<string, string> = {
  あ: "a", い: "i", う: "u", え: "e", お: "o",
  か: "ka", き: "ki", く: "ku", け: "ke", こ: "ko",
  さ: "sa", し: "shi", す: "su", せ: "se", そ: "so",
  た: "ta", ち: "chi", つ: "tsu", て: "te", と: "to",
  な: "na", に: "ni", ぬ: "nu", ね: "ne", の: "no",
  は: "ha", ひ: "hi", ふ: "fu", へ: "he", ほ: "ho",
  ま: "ma", み: "mi", む: "mu", め: "me", も: "mo",
  や: "ya", ゆ: "yu", よ: "yo",
  ら: "ra", り: "ri", る: "ru", れ: "re", ろ: "ro",
  わ: "wa", を: "wo", ん: "n",
  が: "ga", ぎ: "gi", ぐ: "gu", げ: "ge", ご: "go",
  ざ: "za", じ: "ji", ず: "zu", ぜ: "ze", ぞ: "zo",
  だ: "da", ぢ: "ji", づ: "zu", で: "de", ど: "do",
  ば: "ba", び: "bi", ぶ: "bu", べ: "be", ぼ: "bo",
  ぱ: "pa", ぴ: "pi", ぷ: "pu", ぺ: "pe", ぽ: "po",
  ゃ: "ya", ゅ: "yu", ょ: "yo", っ: "", ー: "-",
};

const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

const GREEK: Record<string, string> = {
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th",
  ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p",
  ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
};

const DEVANAGARI: Record<string, string> = {
  अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo", ए: "e", ऐ: "ai", ओ: "o", औ: "au",
  क: "ka", ख: "kha", ग: "ga", घ: "gha", च: "cha", छ: "chha", ज: "ja", झ: "jha",
  ट: "ta", ठ: "tha", ड: "da", ढ: "dha", त: "ta", थ: "tha", द: "da", ध: "dha", न: "na",
  प: "pa", फ: "pha", ब: "ba", भ: "bha", म: "ma", य: "ya", र: "ra", ल: "la", व: "va",
  श: "sha", ष: "sha", स: "sa", ह: "ha",
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "े": "e", "ै": "ai", "ो": "o", "ौ": "au",
  "ं": "n", "ँ": "n", "्": "",
};

const HANGUL_INITIALS = [
  "g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h",
];
const HANGUL_MEDIALS = [
  "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i",
];
const HANGUL_FINALS = [
  "", "k", "k", "ks", "n", "nj", "nh", "d", "l", "lk", "lm", "lb", "ls", "lt", "lp", "lh", "m", "p", "ps", "t", "t", "ng", "t", "t", "k", "t", "p", "h",
];

const NON_LATIN_RX = /[\u0370-\u03ff\u0400-\u04ff\u0900-\u097f\u3040-\u30ff\uac00-\ud7af]/;

export function hasNonLatinScript(text: string): boolean {
  return NON_LATIN_RX.test(text);
}

function katakanaToHiragana(ch: string): string {
  const code = ch.charCodeAt(0);
  return code >= 0x30a1 && code <= 0x30f6 ? String.fromCharCode(code - 0x60) : ch;
}

export function romanizeLyricLine(text: string): string | null {
  if (!hasNonLatinScript(text)) return null;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = ch.charCodeAt(0);

    // Korean Hangul syllable block
    if (code >= 0xac00 && code <= 0xd7a3) {
      const offset = code - 0xac00;
      const initial = Math.floor(offset / 588);
      const medial = Math.floor((offset % 588) / 28);
      const final = offset % 28;
      out += HANGUL_INITIALS[initial] + HANGUL_MEDIALS[medial] + HANGUL_FINALS[final];
      continue;
    }

    // Japanese Hiragana / Katakana
    const hira = katakanaToHiragana(ch);
    if (hira === "っ" && i + 1 < text.length) {
      const next = HIRAGANA[katakanaToHiragana(text[i + 1])];
      if (next && /^[a-z]/.test(next)) {
        out += next[0];
        continue;
      }
    }
    if (Object.hasOwn(HIRAGANA, hira)) {
      out += HIRAGANA[hira];
      continue;
    }

    // Cyrillic
    const lower = ch.toLowerCase();
    if (Object.hasOwn(CYRILLIC, lower)) {
      const mapped = CYRILLIC[lower];
      out += ch !== lower && mapped ? mapped[0].toUpperCase() + mapped.slice(1) : mapped;
      continue;
    }

    // Greek
    if (Object.hasOwn(GREEK, lower)) {
      const mapped = GREEK[lower];
      out += ch !== lower && mapped ? mapped[0].toUpperCase() + mapped.slice(1) : mapped;
      continue;
    }

    // Devanagari
    if (Object.hasOwn(DEVANAGARI, ch)) {
      out += DEVANAGARI[ch];
      continue;
    }

    out += ch;
  }

  const cleaned = out.replace(/\s+/g, " ").trim();
  return cleaned && cleaned !== text.trim() ? cleaned : null;
}
