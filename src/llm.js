'use strict';
// Optional AI layer. The app never needs it: with no key, the rule engine in
// grading.js does everything. If ANTHROPIC_API_KEY or OPENAI_API_KEY is set,
// we use a model to (a) draft key concepts / misconception / hint for a new
// question and (b) give a second opinion when grading spoken answers.
// Any error or timeout silently falls back to the rule engine.

const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 8000);

// A copied .env.example has placeholder values; treat those as "not set".
function realKey(v) {
  return !!v && !/your-|here|placeholder|xxx/i.test(v) && v.length > 15;
}

function provider() {
  if (realKey(process.env.ANTHROPIC_API_KEY)) return 'anthropic';
  if (realKey(process.env.OPENAI_API_KEY)) return 'openai';
  return null;
}

function enabled() {
  return !!provider() && process.env.LLM_DISABLED !== '1';
}

async function complete(prompt) {
  const p = provider();
  if (!p) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    if (p === 'anthropic') {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
          max_tokens: 600,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      return (data.content || []).map((c) => c.text || '').join('');
    }
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content || null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractJson(text) {
  if (!text) return null;
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch (e) { return null; }
}

// Draft concepts, a plausible misconception and a hint for one question.
async function suggestQuestionFields({ text, modelAnswer, grade, subject }) {
  const prompt = `You help an Indian school teacher (${subject || 'any subject'}, class ${grade || '6-12'}) prepare a spoken viva.
Question: ${text}
Model answer: ${modelAnswer || '(none given, write one)'}
Return ONLY JSON:
{"modelAnswer": "...", "concepts": "term1 | variant | Hindi variant ; term2 | variant",
 "misconception": "a plausible WRONG statement a student might agree with, phrased as a fact, no question mark",
 "hint": "a hint that points toward the answer without giving it",
 "wrongIdeas": "short wrong answers separated by ;"}
Concepts: 2-4 key ideas a correct answer must contain. Variants should include common Indian-accent
spellings, Hindi (Devanagari) equivalents and how speech recognition may write them.`;
  return extractJson(await complete(prompt));
}

async function gradeAnswer(question, answerText) {
  const prompt = `Grade a school student's SPOKEN answer (may be English, Hindi or Hinglish; ignore pronunciation and grammar, judge meaning only).
Question: ${question.text}
Model answer: ${question.modelAnswer || ''}
Key concepts: ${typeof question.concepts === 'string' ? question.concepts : JSON.stringify(question.concepts || '')}
Student said: "${answerText}"
Return ONLY JSON: {"verdict": "correct|partial|wrong|no_answer", "hits": ["concept names covered"], "missing": ["concept names missing"]}`;
  const out = extractJson(await complete(prompt));
  if (!out || !['correct', 'partial', 'wrong', 'no_answer'].includes(out.verdict)) return null;
  return { verdict: out.verdict, hits: Array.isArray(out.hits) ? out.hits : [], missing: Array.isArray(out.missing) ? out.missing : [] };
}

module.exports = { enabled, provider, suggestQuestionFields, gradeAnswer };
