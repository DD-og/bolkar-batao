'use strict';
// Text utilities for Indian classroom speech: normalisation, fuzzy matching,
// language detection (English / Hindi / Hinglish) and intent markers.

const DEVANAGARI = /[ऀ-ॿ]/g;

// Common Hinglish function words. If a Latin-script answer contains these,
// the student is mixing Hindi and English.
const HINGLISH_MARKERS = new Set([
  'hai', 'hain', 'ho', 'tha', 'thi', 'the', 'kya', 'kyun', 'kyu', 'kyunki', 'nahi', 'nahin',
  'matlab', 'aur', 'ki', 'ka', 'ke', 'ko', 'se', 'mein', 'me', 'par', 'toh', 'to', 'bhi',
  'jo', 'woh', 'wo', 'yeh', 'ye', 'isme', 'usme', 'hota', 'hoti', 'hote', 'karta', 'karti',
  'karte', 'banata', 'banati', 'milta', 'milti', 'chahiye', 'haan', 'nhi', 'pata', 'sahi',
  'galat', 'samajh', 'bolo', 'iska', 'uska', 'agar', 'lekin', 'kyonki', 'jaise', 'wala', 'wali'
]);

// Words that only make sense as "English-only" context are ignored here on purpose:
// "the", "to", "me" are shared, so we require at least two markers or one strong one.
const STRONG_HINGLISH = new Set([
  'hai', 'hain', 'kya', 'kyun', 'kyunki', 'nahi', 'nahin', 'matlab', 'mein', 'toh', 'hota',
  'hoti', 'hote', 'banata', 'banati', 'chahiye', 'haan', 'pata', 'samajh', 'kyonki', 'lekin'
]);

const FILLERS = [
  'um', 'umm', 'uh', 'uhh', 'hmm', 'matlab', 'like', 'basically', 'actually', 'na', 'yaani',
  'woh', 'ki', 'so', 'अं', 'मतलब', 'वो', 'यानी'
];

const DONT_KNOW = [
  'pata nahi', 'pata nhi', 'nahi pata', 'nhi pata', "don't know", 'dont know', 'do not know',
  'no idea', 'not sure', 'मालूम नहीं', 'पता नहीं', 'नहीं पता', 'yaad nahi', 'yaad nhi', 'skip'
];

const DISAGREE = [
  'nahi', 'nahin', 'nhi', 'no', 'not', 'galat', 'wrong', 'false', 'incorrect', 'never',
  'bilkul nahi', 'नहीं', 'ना', 'गलत', 'नही', "isn't", "doesn't", "don't", 'dont', 'doesnt', 'isnt'
];

const AGREE = [
  'haan', 'han', 'ha', 'yes', 'yeah', 'yep', 'sahi', 'right', 'correct', 'true', 'bilkul',
  'हाँ', 'हां', 'सही', 'जी', 'ji', 'theek', 'ok', 'okay'
];

function stripDiacritics(s) {
  // NFKD splits Latin accents; Devanagari combining marks are kept by the regex below.
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

// Lowercase, remove punctuation, keep Latin letters, digits and Devanagari.
function normalize(text) {
  if (!text) return '';
  return stripDiacritics(String(text))
    .toLowerCase()
    .replace(/[₂]/g, '2')
    .replace(/[^a-z0-9ऀ-ॿ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Phonetic folding so Indian-accent spellings and ASR variants line up:
// "fotosynthesis" ~ "photosynthesis", "klorofil" ~ "chlorophyll", "vater" ~ "water".
function fold(word) {
  return word
    .replace(/ph/g, 'f')
    .replace(/ch/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/th/g, 't')
    .replace(/sh/g, 's')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1')
    .replace(/h(?![aeiou])/g, '');
}

// Devanagari -> Latin, rough and phonetic. Chrome's hi-IN recogniser writes
// English science words in Devanagari ("क्लोरोफिल", "फोटोसिंथेसिस"), so we compare
// both scripts after folding.
const CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'फ़': 'f', 'ड़': 'r', 'ढ़': 'rh'
};
const VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
  'ऋ': 'ri', 'ऑ': 'o', 'ॲ': 'a'
};
const MATRAS = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e'
};

function transliterate(text) {
  if (!text || !/[ऀ-ॿ]/.test(text)) return text || '';
  const chars = Array.from(String(text).normalize('NFC'));
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i];
    if (chars[i + 1] === '़') { ch += '़'; i++; } // nukta
    if (CONS[ch] !== undefined) {
      out += CONS[ch];
      const nxt = chars[i + 1];
      const afterNext = chars[i + 2];
      const wordEnd = !nxt || /[\s.,!?;:]/.test(nxt) || (nxt && /[ंँ]/.test(nxt) && (!afterNext || /\s/.test(afterNext)));
      if (nxt === '्') { i++; continue; } // virama: no vowel
      if (MATRAS[nxt] !== undefined) continue; // matra comes next
      if (!wordEnd) out += 'a'; // inherent vowel, dropped at word end (schwa deletion)
      continue;
    }
    if (MATRAS[ch] !== undefined) { out += MATRAS[ch]; continue; }
    if (VOWELS[ch] !== undefined) { out += VOWELS[ch]; continue; }
    if (ch === 'ं' || ch === 'ँ') { out += 'n'; continue; }
    if (ch === 'ः') { out += 'h'; continue; }
    if (ch === '्' || ch === '़') continue;
    if (/[०-९]/.test(ch)) { out += '०१२३४५६७८९'.indexOf(ch); continue; }
    if (ch === '।') { out += '.'; continue; }
    out += ch;
  }
  return out;
}

function tokens(text) {
  const n = normalize(text);
  return n ? n.split(' ') : [];
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

// Two single words are "the same term" if they match exactly, after phonetic
// folding, or within a small edit distance that grows with word length.
function wordsMatch(a, b) {
  if (a === b) return 'exact';
  const fa = fold(a);
  const fb = fold(b);
  if (fa === fb) return 'fuzzy';
  if (Math.min(a.length, b.length) < 5) return null;
  const allowed = a.length >= 9 ? 2 : 1;
  return levenshtein(fa, fb) <= allowed ? 'fuzzy' : null;
}

// Does `answer` contain `phrase` (one or more words)? Returns 'exact', 'fuzzy' or null.
// Checks every script pairing: original and transliterated, both sides.
function containsPhrase(answer, phrase) {
  const answers = [answer, transliterate(answer)].filter((x, i, arr) => x && arr.indexOf(x) === i);
  const phrases = [phrase, transliterate(phrase)].filter((x, i, arr) => x && arr.indexOf(x) === i);
  let best = null;
  for (const a of answers) {
    for (const p of phrases) {
      const m = containsPhraseOne(a, p);
      if (m === 'exact') return 'exact';
      if (m === 'fuzzy') best = 'fuzzy';
    }
  }
  return best;
}

function containsPhraseOne(answer, phrase) {
  const p = tokens(phrase);
  const a = tokens(answer);
  if (!p.length || !a.length) return null;
  const joinedA = a.join(' ');
  if ((' ' + joinedA + ' ').includes(' ' + p.join(' ') + ' ')) return 'exact';
  // Devanagari words often attach endings; allow substring match for them.
  if (/[ऀ-ॿ]/.test(phrase) && joinedA.includes(p.join(' '))) return 'exact';
  // Sliding window of the same length with word-by-word fuzzy matching.
  let best = null;
  for (let i = 0; i + p.length <= a.length; i++) {
    let kind = 'exact';
    for (let j = 0; j < p.length; j++) {
      const m = wordsMatch(a[i + j], p[j]);
      if (!m) { kind = null; break; }
      if (m === 'fuzzy') kind = 'fuzzy';
    }
    if (kind === 'exact') return 'exact';
    if (kind === 'fuzzy') best = 'fuzzy';
  }
  // Compound written as one word: "carbon dioxide" vs "carbondioxide".
  if (!best && p.length > 1) {
    const glued = p.join('');
    for (const w of a) if (wordsMatch(w, glued)) return 'fuzzy';
  }
  return best;
}

function containsAny(text, list) {
  const n = ' ' + normalize(text) + ' ';
  return list.some((w) => n.includes(' ' + normalize(w) + ' '));
}

function detectLang(text) {
  if (!text) return 'en';
  const dev = (text.match(DEVANAGARI) || []).length;
  const letters = (text.match(/[A-Za-zऀ-ॿ]/g) || []).length || 1;
  if (dev / letters > 0.5) return 'hi';
  const t = tokens(text);
  let markers = 0;
  let strong = 0;
  for (const w of t) {
    if (HINGLISH_MARKERS.has(w)) markers++;
    if (STRONG_HINGLISH.has(w)) strong++;
  }
  if (dev > 0 || strong >= 1 || markers >= 2) return 'mix';
  return 'en';
}

function wordCount(text) {
  return tokens(text).length;
}

function hasFillers(text) {
  return containsAny(text, FILLERS);
}

function isDontKnow(text) {
  return containsAny(text, DONT_KNOW) || normalize(text) === 'no' || normalize(text) === 'pass';
}

// Did the student push back on a statement? Negation wins over agreement words
// because "haan, nahi hota" style answers are common.
function stance(text) {
  const disagree = containsAny(text, DISAGREE);
  const agree = containsAny(text, AGREE);
  if (disagree) return 'disagree';
  if (agree) return 'agree';
  return 'unclear';
}

// Parse a spoken roll number: digits, English words or Hindi words up to 60.
const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7,
  aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14,
  pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19, bees: 20, tees: 30, chalis: 40,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8,
  'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15,
  'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20
};

function parseNumber(text) {
  const digit = String(text).replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d)).match(/\d+/);
  if (digit) return parseInt(digit[0], 10);
  let total = 0;
  for (const w of tokens(text)) {
    if (NUMBER_WORDS[w] !== undefined) total += NUMBER_WORDS[w];
  }
  return total || null;
}

module.exports = {
  normalize, fold, tokens, levenshtein, transliterate, wordsMatch, containsPhrase, containsAny,
  detectLang, wordCount, hasFillers, isDontKnow, stance, parseNumber, FILLERS
};
