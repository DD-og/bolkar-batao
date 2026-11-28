'use strict';
// The viva state machine. One session = one student talking about one
// assignment. Each call to handleTurn() takes what the student said (or an
// event such as silence / low confidence) and returns what the AI says next.
//
// Flow: greeting -> own-work question (weakest answer first) -> one follow-up
// (deeper if right, one hint if not) -> planted misconception -> teach-back
// (+ one confused follow-up) -> more own-work questions while time remains -> close.

const T = require('./text');
const G = require('./grading');
const { say } = require('./phrases');
const llm = require('./llm');

const MAX_SILENCE = 3;

function now() { return Date.now(); }

function makeSession({ id, assignment, student, submission, durationMin }) {
  const answers = (submission && submission.answers) || {};
  const plan = G.weakestFirst(assignment.questions, answers).map((x) => x.q.id);
  const mins = Number(durationMin || assignment.durationMin || 3);
  return {
    id,
    assignmentId: assignment.id,
    studentId: student.id,
    startedAt: now(),
    deadline: now() + mins * 60 * 1000,
    durationMin: mins,
    lang: student.lang && ['en', 'hi', 'mix'].includes(student.lang) ? student.lang : 'mix',
    plan,
    asked: [],
    step: 'greeting',
    current: null,
    silence: 0,
    lowconf: 0,
    offTopicUsed: false,
    misconceptionDone: false,
    misconceptionRejected: undefined,
    teachBackDone: false,
    pendingConfirm: null,
    lastPrompt: '',
    turns: [],
    results: [],
    flags: [],
    finished: false,
    summary: null
  };
}

function q(assignment, qid) {
  return assignment.questions.find((x) => x.id === qid);
}

function log(session, who, text, meta) {
  session.turns.push({ who, text, at: now(), ...(meta || {}) });
}

function reply(session, text, extra = {}) {
  session.lastPrompt = text;
  log(session, 'ai', text);
  return { say: text, lang: session.lang, step: session.step, finished: session.finished, ...extra };
}

function hintFor(question, grade, lang) {
  if (question.hint) return question.hint;
  const missing = (grade && grade.missing && grade.missing[0]) || G.conceptsFor(question)[0]?.name || '';
  const start = missing.slice(0, Math.min(3, missing.length));
  return say('autoHint', lang, { start });
}

function claimFor(question, lang) {
  if (question.misconception) return question.misconception;
  const c = G.conceptsFor(question)[0];
  const name = c ? c.name : 'this';
  if (lang === 'en') return `${name} is not really needed for this`;
  if (lang === 'hi') return `इसमें ${name} की ज़रूरत नहीं होती`;
  return `isme ${name} ki zaroorat nahi hoti`;
}

function record(session, question, kind, grade, extra = {}) {
  session.results.push({
    qid: question.id,
    question: question.text,
    kind,
    verdict: grade.verdict,
    hits: grade.hits || [],
    missing: grade.missing || [],
    evidence: grade.evidence || '',
    hintUsed: !!(session.current && session.current.hintUsed),
    lang: session.lang,
    ...extra
  });
}

function startQuestion(session, assignment, submission, qid) {
  const question = q(assignment, qid);
  session.current = { qid, hintUsed: false, askedMore: false, lastAnswer: '' };
  session.silence = 0;
  session.asked.push(qid);
  session.step = 'own';
  const written = ((submission && submission.answers) || {})[qid];
  if (!written || !String(written).trim()) {
    return say('ownWorkBlank', session.lang, { question: question.text });
  }
  const short = String(written).length > 140 ? String(written).slice(0, 137) + '...' : written;
  return say('ownWork', session.lang, { question: question.text, answer: short });
}

function timeLeft(session) { return session.deadline - now(); }

// Decide what comes after a finished block.
function next(session, assignment, submission, prefix = '') {
  const joiner = prefix ? prefix + ' ' : '';
  const outOfTime = timeLeft(session) <= 0;
  const asked = new Set(session.asked);
  const remaining = session.plan.filter((id) => !asked.has(id));

  if (!outOfTime && !session.misconceptionDone && session.results.length >= 1) {
    session.misconceptionDone = true;
    const base = q(assignment, session.current ? session.current.qid : session.plan[0]);
    const withClaim = assignment.questions.find((x) => x.misconception) || base;
    session.step = 'misconception';
    session.current = { qid: withClaim.id, hintUsed: false };
    session.silence = 0;
    return reply(session, joiner + say('misconception', session.lang, { claim: claimFor(withClaim, session.lang) }));
  }
  if (!outOfTime && !session.teachBackDone && session.results.length >= 1) {
    session.teachBackDone = true;
    const pick = remaining[0] || session.plan[session.plan.length - 1];
    const question = q(assignment, pick);
    if (!asked.has(pick)) session.asked.push(pick);
    session.step = 'teachBack';
    session.current = { qid: pick, hintUsed: false, firstAnswer: '' };
    session.silence = 0;
    return reply(session, joiner + say('teachBack', session.lang, { question: question.text }));
  }
  if (!outOfTime && remaining.length) {
    return reply(session, joiner + startQuestion(session, assignment, submission, remaining[0]));
  }
  return finish(session, assignment, joiner);
}

function finish(session, assignment, prefix = '', student) {
  session.finished = true;
  session.step = 'done';
  session.endedAt = now();
  session.summary = summarize(session, assignment);
  const name = (student && student.name) || session.studentName || '';
  return reply(session, prefix + say('close', session.lang, { name: name.split(' ')[0] }));
}

function summarize(session, assignment) {
  const main = session.results.filter((r) => r.kind !== 'misconception');
  const level = G.levelFor(main, session.misconceptionRejected);
  const good = main.find((r) => r.verdict === 'correct');
  const gap = main.find((r) => r.verdict !== 'correct');
  const strength = good
    ? `explained "${shortQ(good.question)}"${good.hits[0] ? ` (${good.hits[0]})` : ''}${good.hintUsed ? ' after a hint' : ''}`
    : 'stayed engaged and attempted every question';
  const gapText = gap
    ? `${gap.verdict === 'partial' ? 'partly unclear on' : 'not yet clear on'} "${shortQ(gap.question)}"${gap.missing[0] ? ` (missing: ${gap.missing[0]})` : ''}`
    : 'no major gap found';
  const misText = session.misconceptionRejected === true
    ? 'rejected the planted wrong statement'
    : session.misconceptionRejected === false ? 'agreed with the planted wrong statement' : 'misconception check unclear';
  return {
    level,
    strength,
    gap: gapText,
    misconception: misText,
    note: `${capital(strength)}; ${gapText}; ${misText}.`,
    flags: [...new Set(session.flags)],
    concepts: conceptTally(main, assignment)
  };
}

function conceptTally(results, assignment) {
  const tally = {};
  for (const r of results) {
    const question = q(assignment, r.qid);
    for (const c of G.conceptsFor(question)) {
      tally[c.name] = tally[c.name] || { ok: 0, miss: 0 };
      if (r.hits.includes(c.name)) tally[c.name].ok++; else tally[c.name].miss++;
    }
  }
  return tally;
}

function shortQ(s) { return s.length > 60 ? s.slice(0, 57) + '...' : s; }
function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

async function grade(question, text, ctx) {
  const rule = G.gradeAnswer(question, text);
  if (!llm.enabled()) return rule;
  try {
    const ai = await llm.gradeAnswer(question, text, ctx);
    return ai ? { ...rule, ...ai } : rule;
  } catch (e) {
    return rule;
  }
}

// ---- main entry -------------------------------------------------------------
// input: { text, confidence, latencyMs, event: 'answer'|'silence'|'lowconf'|'confirm'|'noisy', value }
async function handleTurn(session, ctx, input) {
  const { assignment, submission, student } = ctx;
  session.studentName = student.name;
  if (session.finished) return reply(session, say('close', session.lang, { name: student.name.split(' ')[0] }));

  const event = input.event || 'answer';
  const text = String(input.text || '').trim();

  // Events that are not answers.
  if (event === 'start') {
    session.step = 'greeting';
    const topic = assignment.topic || assignment.title;
    return reply(session, say('greet', session.lang, { name: student.name.split(' ')[0], mins: session.durationMin, topic }));
  }
  if (event === 'noisy') {
    session.flags.push('noise fallback (push-to-talk)');
    return reply(session, say('noisy', session.lang), { pushToTalk: true, repeat: session.lastPrompt });
  }
  if (event === 'lowconf') {
    session.lowconf++;
    if (session.lowconf >= 2) {
      session.flags.push('noise fallback (typed answers)');
      return reply(session, say('typeInstead', session.lang), { showTyping: true });
    }
    return reply(session, say('lowConfidence', session.lang));
  }
  if (event === 'silence') return onSilence(session, ctx);
  if (event === 'timeout') return finish(session, assignment, '', student);
  if (event === 'confirm') {
    const pending = session.pendingConfirm;
    session.pendingConfirm = null;
    if (!pending || input.value === 'other') return reply(session, say('lowConfidence', session.lang));
    return handleTurn(session, ctx, { text: pending.text, confidence: 1, latencyMs: pending.latencyMs, event: 'answer' });
  }

  if (!text) return reply(session, say('lowConfidence', session.lang));

  // Follow the student's language turn by turn.
  session.lang = T.detectLang(text);
  log(session, 'student', text, { confidence: input.confidence, latencyMs: input.latencyMs });
  session.lowconf = 0;

  const question = session.current ? q(assignment, session.current.qid) : null;

  switch (session.step) {
    case 'greeting':
      return reply(session, startQuestion(session, assignment, submission, session.plan[0]));

    case 'own': {
      // "Haan" right after we offered a hint = give the hint.
      if (session.silence > 0 && T.stance(text) === 'agree' && T.wordCount(text) <= 3) {
        session.current.hintUsed = true;
        session.step = 'afterHint';
        return reply(session, say('hint', session.lang, { hint: hintFor(question, null, session.lang) }));
      }
      if (T.isDontKnow(text)) {
        record(session, question, 'own', { verdict: 'no_answer', hits: [], missing: G.conceptsFor(question).map((c) => c.name), evidence: text });
        return next(session, assignment, submission, say('dontKnowOk', session.lang));
      }
      if (!session.offTopicUsed && G.isOffTopic(text, question)) {
        session.offTopicUsed = true;
        return reply(session, say('offTopic', session.lang, { question: question.text }));
      }
      const g = await grade(question, text, ctx);
      const conf = Number(input.confidence);
      if (!Number.isNaN(conf) && conf >= 0.5 && conf < 0.75 && g.fuzzyHits && g.fuzzyHits.length) {
        session.pendingConfirm = { text, latencyMs: input.latencyMs };
        const a = g.fuzzyHits[0];
        return reply(session, say('confirm', session.lang, { a }), {
          confirm: { options: [{ label: a, value: 'yes' }, { label: session.lang === 'en' ? 'Something else' : 'Kuch aur', value: 'other' }] }
        });
      }
      if (T.wordCount(text) < 3 && g.verdict !== 'correct' && !session.current.askedMore) {
        session.current.askedMore = true;
        session.current.lastAnswer = text;
        return reply(session, say('moreDetail', session.lang));
      }
      const ra = G.looksReadAloud(text, Number(input.latencyMs) || 0, question);
      if (ra.flagged) {
        session.current.pending = g;
        session.current.term = ra.term;
        session.step = 'readAloud';
        return reply(session, say('readAloud', session.lang, { term: ra.term }));
      }
      if (g.verdict === 'correct') {
        session.current.pending = g;
        session.step = 'deeper';
        return reply(session, say('deeper', session.lang, { concept: g.hits[0] || question.text }));
      }
      session.current.hintUsed = true;
      session.current.firstGrade = g;
      session.step = 'afterHint';
      return reply(session, say('hint', session.lang, { hint: hintFor(question, g, session.lang) }));
    }

    case 'deeper': {
      const base = session.current.pending;
      const extra = await grade(question, text, ctx);
      const engaged = !T.isDontKnow(text) && (T.wordCount(text) >= 4 || extra.hits.length > 0);
      record(session, question, 'own', base, { depth: engaged ? 'explained further' : 'could not go deeper' });
      return next(session, assignment, submission, engaged ? say('afterHintGood', session.lang) : say('afterHintMoveOn', session.lang));
    }

    case 'afterHint': {
      const g = await grade(question, text, ctx);
      const first = session.current.firstGrade;
      const merged = first ? mergeGrades(first, g) : g;
      let verdict;
      if (merged.verdict === 'correct' || merged.verdict === 'partial') verdict = 'partial';
      else verdict = merged.verdict === 'no_answer' ? 'no_answer' : 'wrong';
      record(session, question, 'own', { ...merged, verdict, evidence: [first && first.evidence, text].filter(Boolean).join(' / ') });
      return next(session, assignment, submission, verdict === 'partial' ? say('afterHintGood', session.lang) : say('afterHintMoveOn', session.lang));
    }

    case 'readAloud': {
      const base = session.current.pending;
      const explained = !T.isDontKnow(text) && T.wordCount(text) >= 4;
      if (!explained) session.flags.push(`Check in person: answer sounded read out, could not explain "${session.current.term}"`);
      record(session, question, 'own', base, { readAloudCheck: explained ? 'explained term' : 'could not explain term' });
      return next(session, assignment, submission, explained ? say('afterHintGood', session.lang) : say('afterHintMoveOn', session.lang));
    }

    case 'misconception': {
      const s = T.stance(text);
      session.misconceptionRejected = s === 'disagree' ? true : s === 'agree' ? false : undefined;
      session.results.push({
        qid: question.id, question: question.text, kind: 'misconception',
        verdict: s === 'disagree' ? 'rejected' : s === 'agree' ? 'accepted' : 'unclear',
        hits: [], missing: [], evidence: text, claim: claimFor(question, 'en'), lang: session.lang
      });
      // Never correct the student aloud here.
      return next(session, assignment, submission, say('misconceptionAck', session.lang));
    }

    case 'teachBack': {
      const g = await grade(question, text, ctx);
      session.current.firstAnswer = text;
      session.current.firstGrade = g;
      session.step = 'teachBackFollow';
      const missing = g.missing[0];
      return reply(session, missing
        ? say('teachBackFollow', session.lang, { concept: missing })
        : say('teachBackFollowNoConcept', session.lang));
    }

    case 'teachBackFollow': {
      const g = await grade(question, text, ctx);
      const merged = mergeGrades(session.current.firstGrade, g);
      merged.evidence = [session.current.firstAnswer, text].filter(Boolean).join(' / ');
      record(session, question, 'teachback', merged);
      return next(session, assignment, submission, say('thanks', session.lang));
    }

    default:
      return finish(session, assignment, '', student);
  }
}

function mergeGrades(a, b) {
  const hits = [...new Set([...(a.hits || []), ...(b.hits || [])])];
  const all = [...new Set([...(a.hits || []), ...(a.missing || []), ...(b.missing || [])])];
  const missing = all.filter((c) => !hits.includes(c));
  const ratio = all.length ? hits.length / all.length : 0;
  const verdict = ratio >= 0.6 ? 'correct' : ratio > 0 ? 'partial' : (a.verdict === 'no_answer' && b.verdict === 'no_answer' ? 'no_answer' : 'wrong');
  return { verdict, hits, missing, ratio, evidence: b.evidence };
}

function onSilence(session, ctx) {
  const { assignment, submission } = ctx;
  session.silence++;
  const question = session.current ? q(assignment, session.current.qid) : null;
  if (session.step === 'greeting') {
    return reply(session, startQuestion(session, assignment, submission, session.plan[0]));
  }
  if (session.silence === 1) return reply(session, say('silence1', session.lang));
  if (session.silence === 2 && session.step === 'own' && question) {
    session.current.hintUsed = true;
    session.step = 'afterHint';
    return reply(session, say('hint', session.lang, { hint: hintFor(question, null, session.lang) }));
  }
  if (session.silence >= MAX_SILENCE || session.silence === 2) {
    if (question && ['own', 'afterHint', 'teachBack', 'teachBackFollow', 'deeper', 'readAloud'].includes(session.step)) {
      const pending = session.current.pending;
      const first = session.current.firstGrade;
      if (pending) record(session, question, 'own', pending);
      else if (first && session.step === 'afterHint') record(session, question, 'own', { ...first, verdict: first.verdict === 'no_answer' ? 'no_answer' : 'wrong' });
      else if (first && session.step === 'teachBackFollow') record(session, question, 'teachback', first);
      else record(session, question, session.step.startsWith('teach') ? 'teachback' : 'own',
        { verdict: 'no_answer', hits: [], missing: G.conceptsFor(question).map((c) => c.name), evidence: '' });
    }
    if (session.step === 'misconception') session.misconceptionRejected = undefined;
    return next(session, assignment, submission, say('dontKnowOk', session.lang));
  }
  return reply(session, say('silence1', session.lang));
}

module.exports = { makeSession, handleTurn, summarize, finish };
