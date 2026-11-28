'use strict';
// Rule-based grading. Works with no AI key: every question carries "key concepts",
// each with spoken/written variants. Teachers type them as
//   "chlorophyll | klorofil | पर्णहरित | green pigment ; sunlight | धूप"
// or leave them empty and we extract keywords from the model answer.

const T = require('./text');

const STOPWORDS = new Set((
  'a an the is are was were be been being of in on at to for from by with and or but not ' +
  'this that these those it its as into than then so such can could will would should may might ' +
  'do does did has have had which who whom whose what when where why how all any each both few ' +
  'more most other some only own same very also just their there they them our we you your he ' +
  'she his her i me my mine us out up down over under again further once called known used use ' +
  'because due give gives given make makes made get gets got one two three'
).split(' '));

function parseConcepts(input) {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input
      .map((c) => (typeof c === 'string'
        ? { name: c.trim(), variants: [c.trim()] }
        : { name: String(c.name || '').trim(), variants: (c.variants || [c.name]).map((v) => String(v).trim()).filter(Boolean) }))
      .filter((c) => c.name);
  }
  return String(input)
    .split(/[;\n]/)
    .map((part) => part.split('|').map((v) => v.trim()).filter(Boolean))
    .filter((vs) => vs.length)
    .map((vs) => ({ name: vs[0], variants: vs }));
}

// Pick the 3 most informative words from a model answer when the teacher
// gave no concepts. Longer, rarer-looking words first; numbers/formulas kept.
function autoConcepts(modelAnswer, max = 3) {
  const words = T.tokens(modelAnswer).filter((w) => !STOPWORDS.has(w) && (w.length >= 4 || /\d/.test(w)));
  const seen = new Set();
  const unique = [];
  for (const w of words) {
    if (!seen.has(w)) { seen.add(w); unique.push(w); }
  }
  unique.sort((a, b) => b.length - a.length);
  return unique.slice(0, max).map((w) => ({ name: w, variants: [w] }));
}

function conceptsFor(question) {
  const parsed = parseConcepts(question.concepts);
  return parsed.length ? parsed : autoConcepts(question.modelAnswer || '');
}

// Grade one answer against one question.
// Returns { verdict, hits, missing, fuzzyHits, ratio, evidence }
function gradeAnswer(question, answerText) {
  const concepts = conceptsFor(question);
  const text = String(answerText || '').trim();
  if (!text || T.isDontKnow(text)) {
    return { verdict: 'no_answer', hits: [], missing: concepts.map((c) => c.name), fuzzyHits: [], ratio: 0, evidence: text };
  }
  const hits = [];
  const fuzzyHits = [];
  const missing = [];
  for (const c of concepts) {
    let found = null;
    for (const v of c.variants) {
      const m = T.containsPhrase(text, v);
      if (m === 'exact') { found = 'exact'; break; }
      if (m === 'fuzzy') found = 'fuzzy';
    }
    if (found) {
      hits.push(c.name);
      if (found === 'fuzzy') fuzzyHits.push(c.name);
    } else {
      missing.push(c.name);
    }
  }
  // A known wrong idea named by the teacher overrides keyword hits.
  const wrongIdeas = parseConcepts(question.wrongIdeas);
  const saidWrong = wrongIdeas.find((w) => w.variants.some((v) => T.containsPhrase(text, v)));
  const ratio = concepts.length ? hits.length / concepts.length : 0;
  let verdict;
  if (saidWrong && ratio < 1) verdict = 'wrong';
  else if (ratio >= 0.6) verdict = 'correct';
  else if (ratio > 0) verdict = 'partial';
  else verdict = 'wrong';
  return { verdict, hits, missing, fuzzyHits, ratio, evidence: text, saidWrong: saidWrong ? saidWrong.name : null };
}

// Order a student's questions weakest-first so the viva starts where the
// written work was weakest (blank answers first, then wrong, then partial).
function weakestFirst(questions, answers) {
  return questions
    .map((q, i) => {
      const g = gradeAnswer(q, (answers || {})[q.id]);
      const rank = { no_answer: 0, wrong: 1, partial: 2, correct: 3 }[g.verdict];
      return { q, i, g, rank };
    })
    .sort((a, b) => a.rank - b.rank || a.g.ratio - b.g.ratio || a.i - b.i);
}

// A word the student used that is long, not in the answer key and not in the
// question: the "photolysis" signal of a possibly read-out answer.
function unusualTerm(answerText, question) {
  const known = new Set([
    ...T.tokens(question.text),
    ...T.tokens(question.modelAnswer),
    ...conceptsFor(question).flatMap((c) => c.variants.flatMap((v) => T.tokens(v)))
  ]);
  const candidates = T.tokens(answerText).filter((w) => w.length >= 9 && !known.has(w) && !STOPWORDS.has(w));
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0] || null;
}

function looksReadAloud(answerText, latencyMs, question) {
  const words = T.wordCount(answerText);
  const term = unusualTerm(answerText, question);
  const flagged = latencyMs > 6000 && words > 40 && !T.hasFillers(answerText) && !!term;
  return { flagged, term };
}

function isOffTopic(answerText, question) {
  if (T.wordCount(answerText) < 4) return false;
  const g = gradeAnswer(question, answerText);
  if (g.hits.length) return false;
  const qWords = new Set(T.tokens(question.text + ' ' + (question.modelAnswer || '')).filter((w) => w.length > 3 && !STOPWORDS.has(w)));
  // Transliterate first: the Hindi speech engine writes English words in Devanagari.
  const words = T.tokens(T.transliterate(answerText));
  return !words.some((w) => qWords.has(w) || [...qWords].some((q) => T.wordsMatch(w, q)));
}

const SCORE = { correct: 1, partial: 0.5, wrong: 0, no_answer: 0, explained: 1 };

function levelFor(results, misconceptionRejected) {
  const graded = results.filter((r) => SCORE[r.verdict] !== undefined);
  if (!graded.length) return 'Not yet';
  const pct = graded.reduce((s, r) => s + SCORE[r.verdict], 0) / graded.length;
  if (pct >= 0.8 && misconceptionRejected !== false) return 'Clear';
  if (pct >= 0.4) return 'Partial';
  return 'Not yet';
}

module.exports = {
  parseConcepts, autoConcepts, conceptsFor, gradeAnswer, weakestFirst,
  unusualTerm, looksReadAloud, isOffTopic, levelFor, SCORE
};
