'use strict';
// Browser voice helpers (public/voice.js) – the pure parts, run in Node.

const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../public/voice');

const voice = (name, lang, extra = {}) => ({ name, lang, voiceURI: name, localService: true, default: false, ...extra });
const best = (voices, lang) => V.rankVoices(voices, lang)[0].voice.name;

// Roughly what Edge on Windows, Chrome and Safari on a Mac expose.
const EDGE = [
  voice('Microsoft Heera - English (India)', 'en-IN'),
  voice('Microsoft Kalpana - Hindi (India)', 'hi-IN'),
  voice('Microsoft Swara Online (Natural) - Hindi (India)', 'hi-IN', { localService: false }),
  voice('Microsoft Neerja Online (Natural) - English (India)', 'en-IN', { localService: false }),
  voice('Microsoft Aria Online (Natural) - English (United States)', 'en-US', { localService: false })
];
const CHROME_MAC = [
  voice('Lekha', 'hi-IN'),
  voice('Rishi', 'en-IN'),
  voice('Samantha', 'en-US', { default: true }),
  voice('Google हिन्दी', 'hi-IN', { localService: false }),
  voice('Google US English', 'en-US', { localService: false }),
  voice('Amélie', 'fr-CA')
];

test('natural hi-IN voice wins for Hindi and Hinglish, natural en-IN for English', () => {
  assert.match(best(EDGE, 'hi'), /Swara/);
  assert.match(best(EDGE, 'mix'), /Swara/);
  assert.match(best(EDGE, 'en'), /Neerja/);
});

test('known good names score as natural voices even without a "(Natural)" suffix', () => {
  assert.equal(best(CHROME_MAC, 'mix'), 'Google हिन्दी');
  assert.equal(best([voice('Microsoft Swara Online (Natural)', 'hi-IN'), voice('Microsoft Kalpana', 'hi-IN')], 'hi'), 'Microsoft Swara Online (Natural)');
});

test('robotic voices are penalised but still used when nothing better exists', () => {
  // Rishi (en-IN) loses to a Google English voice from another region.
  assert.equal(best(CHROME_MAC, 'en'), 'Google US English');
  // Only Lekha speaks Hindi: she still beats every non-Hindi voice for Hindi.
  assert.equal(best([voice('Lekha', 'hi-IN'), voice('Samantha', 'en-US'), voice('Amélie', 'fr-CA')], 'hi'), 'Lekha');
  const espeak = V.scoreVoice(voice('eSpeak Hindi', 'hi-IN'), 'hi');
  const plain = V.scoreVoice(voice('Kalpana', 'hi-IN'), 'hi');
  assert.ok(espeak < plain);
});

test('macOS novelty voices are unusable, old MacinTalk / Eloquence voices rank below normal ones', () => {
  const mac = [voice('Bubbles', 'en-US'), voice('Zarvox', 'en-US'), voice('Grandma (English (United Kingdom))', 'en-GB'),
    voice('Fred', 'en-US'), voice('Daniel', 'en-GB'), voice('Rishi', 'en-IN')];
  const ranked = V.rankVoices(mac, 'en').map((x) => x.voice.name);
  assert.equal(ranked[0], 'Daniel');
  assert.deepEqual(ranked.slice(-2).sort(), ['Bubbles', 'Zarvox']);
  assert.ok(V.scoreVoice(voice('Bubbles', 'en-US'), 'en') < -100);
});

test('falls back by language: Hinglish uses en-IN when no Hindi voice exists; empty list is safe', () => {
  assert.equal(best([voice('Samantha', 'en-US'), voice('Veena', 'en-IN')], 'mix'), 'Veena');
  assert.deepEqual(V.rankVoices([], 'hi'), []);
  assert.deepEqual(V.rankVoices(undefined, 'en'), []);
  // A wrong-language voice scores below the "no suitable voice" line.
  assert.ok(V.scoreVoice(voice('Amélie', 'fr-CA'), 'hi') < -100);
  assert.ok(V.scoreVoice(voice('Lekha', 'hi_IN'), 'hi') > 0, 'Android-style hi_IN is understood');
});

test('sentences split on . ? ! and । but not inside numbers', () => {
  assert.deepEqual(V.splitSentences('Achha. Ab batao, patti hari kyun hoti hai? Socho!'),
    ['Achha.', 'Ab batao, patti hari kyun hoti hai?', 'Socho!']);
  assert.deepEqual(V.splitSentences('पत्ती हरी होती है। क्यों?'), ['पत्ती हरी होती है।', 'क्यों?']);
  assert.deepEqual(V.splitSentences('Pi is about 3.14 so. Next?!'), ['Pi is about 3.14 so.', 'Next?!']);
  assert.deepEqual(V.splitSentences('no end mark'), ['no end mark']);
  assert.deepEqual(V.splitSentences(''), []);
});

test('quote marks are stripped, apostrophes inside words stay', () => {
  assert.equal(V.cleanForSpeech('You said "chlorophyll" – that\'s right.'), 'You said chlorophyll – that\'s right.');
  assert.equal(V.cleanForSpeech('“Sunlight” and ‘water’ don’t   count'), 'Sunlight and water don’t count');
});

test('long sentences are chunked under the Chrome limit; plan pauses ~180 ms between sentences', () => {
  const long = Array.from({ length: 12 }, (_, i) => `part number ${i} of a very long explanation`).join(', ') + '.';
  const chunks = V.chunkSentence(long);
  assert.ok(chunks.length > 1);
  chunks.forEach((c) => assert.ok(c.length <= V.MAX_CHUNK, c));
  assert.equal(chunks.join(' '), long);
  const noCommas = 'word '.repeat(80).trim();
  V.chunkSentence(noCommas).forEach((c) => assert.ok(c.length <= V.MAX_CHUNK));

  const plan = V.speechPlan('One. Two? Three!');
  assert.deepEqual(plan.map((p) => p.text), ['One.', 'Two?', 'Three!']);
  assert.deepEqual(plan.map((p) => p.pause), [180, 180, 0]);
});
