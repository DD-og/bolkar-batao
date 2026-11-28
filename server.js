'use strict';
// Bolkar Batao – HTTP server. Zero dependencies (Node 18+ only), so the
// Docker image starts with no npm install and no secret keys.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const store = require('./src/store');
const G = require('./src/grading');
const T = require('./src/text');
const viva = require('./src/viva');
const reports = require('./src/reports');
const llm = require('./src/llm');
const { demoData } = require('./src/demo');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json'
};

if (store.isEmpty() && process.env.DEMO_DATA !== '0') {
  store.reset(demoData());
  console.log('[boot] loaded demo class (set DEMO_DATA=0 to start empty)');
}

// ---------- helpers ----------
function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(data);
}
const ok = (res, body) => send(res, 200, body);
const bad = (res, msg, status = 400) => send(res, status, { error: msg });

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 2e6) req.destroy(); });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { resolve({}); }
    });
  });
}

function parseRoster(text) {
  // One student per line: "12, Aarav Shah, mix" (roll, name, optional language en/hi/mix)
  return String(text || '').split(/\n/).map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const parts = line.split(/[,\t]/).map((p) => p.trim()).filter(Boolean);
    let roll = i + 1; let name = line; let lang = 'mix';
    if (parts.length >= 2 && /^\d+$/.test(parts[0])) { roll = Number(parts[0]); name = parts[1]; lang = parts[2] || 'mix'; }
    else if (parts.length >= 1) { name = parts[0]; lang = parts[1] || 'mix'; }
    lang = ['en', 'hi', 'mix'].includes(lang.toLowerCase()) ? lang.toLowerCase() : 'mix';
    return { id: store.id('stu'), name, roll, lang };
  });
}

function cleanQuestion(qn, i) {
  return {
    id: qn.id || `q${i + 1}_${Math.random().toString(36).slice(2, 6)}`,
    text: String(qn.text || '').trim(),
    modelAnswer: String(qn.modelAnswer || '').trim(),
    concepts: String(qn.concepts || '').trim(),
    wrongIdeas: String(qn.wrongIdeas || '').trim(),
    misconception: String(qn.misconception || '').trim(),
    hint: String(qn.hint || '').trim()
  };
}

function ctxFor(session) {
  const assignment = store.get('assignments', session.assignmentId);
  const student = reports.findStudent(session.studentId);
  const submission = store.all('submissions').find((s) => s.assignmentId === session.assignmentId && s.studentId === session.studentId);
  return { assignment, student, submission };
}

function identify(cls, text) {
  if (!cls) return [];
  const n = T.parseNumber(text);
  if (n) {
    const byRoll = cls.students.filter((s) => Number(s.roll) === n);
    if (byRoll.length) return byRoll;
  }
  const words = T.tokens(text).filter((w) => w.length >= 3);
  const scored = cls.students.map((s) => {
    const nameWords = T.tokens(s.name);
    let score = 0;
    for (const w of words) for (const nw of nameWords) if (T.wordsMatch(w, nw) || w === nw) score++;
    return { s, score };
  }).filter((x) => x.score > 0);
  const top = Math.max(0, ...scored.map((x) => x.score));
  return scored.filter((x) => x.score === top).map((x) => x.s);
}

// ---------- API routes ----------
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // drop "api"
  const [a, b, c] = parts;
  const m = req.method;

  if (a === 'health') return ok(res, { ok: true });
  if (a === 'config') {
    return ok(res, {
      ai: llm.enabled() ? llm.provider() : null,
      aiMessage: llm.enabled() ? `AI assist on (${llm.provider()})` : 'AI key not set: using the built-in grading engine (fully working).',
      version: require('./package.json').version
    });
  }

  // Classes
  if (a === 'classes') {
    if (m === 'GET' && !b) return ok(res, store.all('classes'));
    if (m === 'POST' && !b) {
      const body = await readBody(req);
      if (!body.name) return bad(res, 'Class name is required');
      const students = Array.isArray(body.students) ? body.students.map((s) => ({ id: store.id('stu'), lang: 'mix', ...s })) : parseRoster(body.roster);
      return ok(res, store.insert('classes', { name: body.name, grade: body.grade || '', subject: body.subject || '', school: body.school || '', students }));
    }
    const cls = store.get('classes', b);
    if (!cls) return bad(res, 'Class not found', 404);
    if (m === 'GET') return ok(res, cls);
    if (m === 'POST' && c === 'students') {
      const body = await readBody(req);
      cls.students.push(...parseRoster(body.roster));
      store.update('classes', cls.id, { students: cls.students });
      return ok(res, cls);
    }
    if (m === 'DELETE') {
      store.remove('classes', cls.id);
      for (const asg of store.all('assignments').filter((x) => x.classId === cls.id)) store.remove('assignments', asg.id);
      return ok(res, { deleted: true });
    }
  }

  // Assignments
  if (a === 'assignments') {
    if (m === 'GET' && !b) {
      const classId = url.searchParams.get('classId');
      return ok(res, store.all('assignments').filter((x) => !classId || x.classId === classId));
    }
    if (m === 'POST' && !b) {
      const body = await readBody(req);
      if (!body.classId || !store.get('classes', body.classId)) return bad(res, 'Pick a class first');
      const questions = (body.questions || []).map(cleanQuestion).filter((x) => x.text);
      if (!questions.length) return bad(res, 'Add at least one question');
      return ok(res, store.insert('assignments', {
        classId: body.classId, title: body.title || 'Homework', topic: body.topic || body.title || 'homework',
        durationMin: Math.min(5, Math.max(1, Number(body.durationMin) || 3)), mode: body.mode === 'home' ? 'home' : 'classroom', questions
      }));
    }
    const asg = store.get('assignments', b);
    if (!asg) return bad(res, 'Assignment not found', 404);
    if (m === 'GET') {
      return ok(res, { ...asg, questions: asg.questions.map((x) => ({ ...x, resolvedConcepts: G.conceptsFor(x) })) });
    }
    if (m === 'PUT') {
      const body = await readBody(req);
      const patch = {};
      for (const k of ['title', 'topic', 'mode']) if (body[k] !== undefined) patch[k] = body[k];
      if (body.durationMin) patch.durationMin = Math.min(5, Math.max(1, Number(body.durationMin)));
      if (Array.isArray(body.questions)) patch.questions = body.questions.map(cleanQuestion).filter((x) => x.text);
      return ok(res, store.update('assignments', asg.id, patch));
    }
    if (m === 'DELETE') { store.remove('assignments', asg.id); return ok(res, { deleted: true }); }
  }

  // AI assist for a question (shows "key not set" when there is no key).
  if (a === 'assist' && b === 'question' && m === 'POST') {
    const body = await readBody(req);
    const fallback = { concepts: G.autoConcepts(body.modelAnswer || '').map((x) => x.name).join(' ; ') };
    if (!llm.enabled()) return ok(res, { ai: false, message: 'AI key not set. Suggested key words from your model answer instead.', ...fallback });
    const out = await llm.suggestQuestionFields(body);
    if (!out) return ok(res, { ai: false, message: 'AI did not respond. Suggested key words from your model answer instead.', ...fallback });
    return ok(res, { ai: true, ...out });
  }

  // Submissions (typed answers; photos are read in the browser with OCR or typed by the teacher)
  if (a === 'submissions') {
    if (m === 'GET') {
      const asgId = url.searchParams.get('assignmentId');
      return ok(res, store.all('submissions').filter((x) => !asgId || x.assignmentId === asgId));
    }
    if (m === 'POST') {
      const body = await readBody(req);
      if (!body.assignmentId || !body.studentId) return bad(res, 'assignmentId and studentId are required');
      const existing = store.all('submissions').find((x) => x.assignmentId === body.assignmentId && x.studentId === body.studentId);
      if (existing) return ok(res, store.update('submissions', existing.id, { answers: body.answers || {}, via: body.via || 'typed' }));
      return ok(res, store.insert('submissions', { assignmentId: body.assignmentId, studentId: body.studentId, answers: body.answers || {}, via: body.via || 'typed' }));
    }
  }

  // Viva
  if (a === 'viva') {
    if (b === 'identify' && m === 'POST') {
      const body = await readBody(req);
      const asg = store.get('assignments', body.assignmentId);
      const cls = asg && store.get('classes', asg.classId);
      return ok(res, { matches: identify(cls, body.text || '') });
    }
    if (b === 'start' && m === 'POST') {
      const body = await readBody(req);
      const assignment = store.get('assignments', body.assignmentId);
      const student = reports.findStudent(body.studentId);
      if (!assignment || !student) return bad(res, 'Unknown assignment or student', 404);
      const submission = store.all('submissions').find((s) => s.assignmentId === assignment.id && s.studentId === student.id) || { answers: {} };
      const session = viva.makeSession({ id: store.id('ses'), assignment, student, submission, durationMin: body.durationMin });
      const first = await viva.handleTurn(session, { assignment, submission, student }, { event: 'start' });
      store.insert('sessions', session);
      return ok(res, { sessionId: session.id, deadline: session.deadline, durationMin: session.durationMin, student, ...first });
    }
    if (b && c === 'turn' && m === 'POST') {
      const session = store.get('sessions', b);
      if (!session) return bad(res, 'Session not found', 404);
      const body = await readBody(req);
      const ctx = ctxFor(session);
      ctx.submission = ctx.submission || { answers: {} };
      const out = await viva.handleTurn(session, ctx, body);
      store.update('sessions', session.id, session);
      return ok(res, { ...out, summary: session.finished ? session.summary : undefined });
    }
  }

  if (a === 'sessions' && b) {
    const s = store.get('sessions', b);
    if (!s) return bad(res, 'Session not found', 404);
    if (m === 'GET') return ok(res, s);
    if (c === 'override' && m === 'POST') {
      const body = await readBody(req);
      if (!['Clear', 'Partial', 'Not yet'].includes(body.level)) return bad(res, 'Level must be Clear, Partial or Not yet');
      s.summary = { ...(s.summary || {}), overrideLevel: body.level };
      store.update('sessions', s.id, { summary: s.summary });
      return ok(res, s);
    }
  }

  if (a === 'reports' && b) {
    if (b.endsWith('.csv')) {
      const r = reports.classReport(b.replace(/\.csv$/, ''));
      if (!r) return bad(res, 'Assignment not found', 404);
      res.setHeader('content-disposition', `attachment; filename="bolkar-batao-${r.assignment.id}.csv"`);
      return send(res, 200, reports.toCsv(r), 'text/csv; charset=utf-8');
    }
    const r = reports.classReport(b);
    return r ? ok(res, r) : bad(res, 'Assignment not found', 404);
  }

  if (a === 'parent' && b && m === 'GET') {
    const text = reports.parentSummary(b, url.searchParams.get('lang') || 'en');
    return text ? ok(res, { text }) : bad(res, 'No finished viva yet', 404);
  }

  if (a === 'demo' && b === 'reset' && m === 'POST') {
    store.reset(demoData());
    return ok(res, { reset: true });
  }

  return bad(res, 'Not found', 404);
}

// ---------- static files ----------
function serveStatic(req, res, url) {
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
  if (!file.startsWith(PUBLIC)) return bad(res, 'Forbidden', 403);
  if (url.pathname === '/' || !path.extname(file)) file = path.join(PUBLIC, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    return bad(res, 'Something went wrong: ' + e.message, 500);
  }
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Bolkar Batao running on http://localhost:${PORT}`);
    console.log(llm.enabled() ? `AI assist: ${llm.provider()}` : 'AI key not set – built-in grading engine active.');
  });
  const stop = () => { store.flush(); process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { server, identify, parseRoster };
