'use strict';
// Teacher and parent reports built from finished viva sessions.

const store = require('./store');
const G = require('./grading');

function latestSession(assignmentId, studentId) {
  return store.all('sessions')
    .filter((s) => s.assignmentId === assignmentId && s.studentId === studentId)
    .sort((a, b) => b.startedAt - a.startedAt)[0] || null;
}

function classReport(assignmentId) {
  const assignment = store.get('assignments', assignmentId);
  if (!assignment) return null;
  const cls = store.get('classes', assignment.classId);
  const rows = (cls ? cls.students : []).map((stu) => {
    const s = latestSession(assignmentId, stu.id);
    const submitted = store.all('submissions').some((x) => x.assignmentId === assignmentId && x.studentId === stu.id);
    const status = !s ? (submitted ? 'Not started' : 'No submission') : s.finished ? 'Done' : 'In progress';
    const sum = s && s.summary;
    return {
      studentId: stu.id,
      name: stu.name,
      roll: stu.roll,
      status,
      sessionId: s ? s.id : null,
      level: sum ? (sum.overrideLevel || sum.level) : null,
      note: sum ? sum.note : '',
      flags: sum ? sum.flags : [],
      results: s ? s.results : []
    };
  });

  // Concept heatmap: how many finished students missed each concept.
  const heat = {};
  for (const qn of assignment.questions) {
    for (const c of G.conceptsFor(qn)) heat[c.name] = { question: qn.text, ok: 0, miss: 0 };
  }
  for (const r of rows) {
    const s = r.sessionId && store.get('sessions', r.sessionId);
    if (!s || !s.summary) continue;
    for (const [name, t] of Object.entries(s.summary.concepts || {})) {
      if (!heat[name]) continue;
      heat[name].ok += t.ok;
      heat[name].miss += t.miss;
    }
  }
  const heatmap = Object.entries(heat)
    .map(([concept, v]) => ({ concept, ...v, total: v.ok + v.miss, missRate: v.ok + v.miss ? v.miss / (v.ok + v.miss) : 0 }))
    .sort((a, b) => b.missRate - a.missRate);
  const reteach = heatmap.filter((h) => h.total && h.missRate >= 0.5).slice(0, 3)
    .map((h) => `Re-teach "${h.concept}" (from: ${h.question}) – missed in ${Math.round(h.missRate * 100)}% of answers.`);

  const done = rows.filter((r) => r.level);
  const counts = { Clear: 0, Partial: 0, 'Not yet': 0 };
  for (const r of done) counts[r.level] = (counts[r.level] || 0) + 1;

  return { assignment, class: cls, rows, heatmap, reteach, counts, finished: done.length, total: rows.length };
}

function parentSummary(sessionId, lang = 'en') {
  const s = store.get('sessions', sessionId);
  if (!s || !s.summary) return null;
  const stu = findStudent(s.studentId);
  const asg = store.get('assignments', s.assignmentId);
  const first = stu ? stu.name.split(' ')[0] : 'Your child';
  const sum = s.summary;
  const gap = s.results.find((r) => r.kind !== 'misconception' && r.verdict !== 'correct');
  const ask = gap ? gap.question : (asg ? asg.questions[0].text : '');
  if (lang === 'hi') {
    const lvl = { Clear: 'अच्छी तरह समझ गया/गई', Partial: 'कुछ हिस्सा समझा', 'Not yet': 'अभी पूरी तरह नहीं समझा' }[sum.overrideLevel || sum.level];
    return `नमस्ते! इस हफ़्ते ${first} ने "${asg ? asg.title : ''}" पर टीचर के साथ बोलकर बात की और विषय ${lvl}। ` +
      `${gap ? `एक चीज़ पर और मेहनत चाहिए: "${gap.question}"।` : 'कोई बड़ी कमी नहीं मिली।'} ` +
      `घर पर एक सवाल पूछिए: "${ask}" और अपने शब्दों में समझाने को कहिए।`;
  }
  const lvl = { Clear: 'understood it well', Partial: 'understood part of it', 'Not yet': 'has not fully understood it yet' }[sum.overrideLevel || sum.level];
  return `Hello! This week ${first} talked through "${asg ? asg.title : ''}" in a short spoken check and ${lvl}. ` +
    `${gap ? `One thing to work on: "${gap.question}".` : 'No major gap was found.'} ` +
    `At home, ask: "${ask}" and let ${first} explain it in their own words.`;
}

function findStudent(studentId) {
  for (const c of store.all('classes')) {
    const s = c.students.find((x) => x.id === studentId);
    if (s) return s;
  }
  return null;
}

function toCsv(report) {
  const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const lines = [['Roll', 'Name', 'Status', 'Level', 'Note', 'Flags'].map(esc).join(',')];
  for (const r of report.rows) {
    lines.push([r.roll, r.name, r.status, r.level || '', r.note, (r.flags || []).join(' | ')].map(esc).join(','));
  }
  return lines.join('\n');
}

module.exports = { classReport, parentSummary, toCsv, findStudent, latestSession };
