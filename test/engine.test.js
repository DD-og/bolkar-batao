'use strict';
// Run with: npm test   (uses Node's built-in test runner, no dependencies)

const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/text');
const G = require('../src/grading');
const viva = require('../src/viva');
const { demoData } = require('../src/demo');

const data = demoData();
const asg = data.assignments[0];
const [qLeaves, qNeeds, qOxygen] = asg.questions;
const student = (id) => data.classes[0].students.find((s) => s.id === id);
const submission = (id) => data.submissions.find((s) => s.studentId === id);

test('accent and spelling variants count as the same term', () => {
  assert.equal(G.gradeAnswer(qLeaves, 'leaves have klorofil, a green pigment').verdict, 'correct');
  assert.equal(G.gradeAnswer(qLeaves, 'because of chloroplast').verdict, 'wrong');
  assert.ok(T.containsPhrase('fotosynthesis hota hai', 'photosynthesis'));
});

test('Devanagari speech output matches English key terms', () => {
  assert.equal(T.transliterate('क्लोरोफिल'), 'klorofil');
  assert.equal(G.gradeAnswer(qLeaves, 'पत्तियों में क्लोरोफिल होता है').verdict, 'correct');
});

test('Hinglish answers are graded on meaning', () => {
  const g = G.gradeAnswer(qNeeds, 'sunlight aur paani aur co2 chahiye');
  assert.equal(g.verdict, 'correct');
  assert.deepEqual(g.hits.sort(), ['carbon dioxide', 'sunlight', 'water']);
});

test('teacher-listed wrong idea overrides keyword hits', () => {
  assert.equal(G.gradeAnswer(qOxygen, 'oxygen comes from carbon dioxide').verdict, 'wrong');
});

test('language detection per answer', () => {
  assert.equal(T.detectLang('Because of chlorophyll'), 'en');
  assert.equal(T.detectLang('Plant sunlight se food banata hai'), 'mix');
  assert.equal(T.detectLang('पौधे धूप से खाना बनाते हैं'), 'hi');
});

test('stance: negation wins, Hindi and English', () => {
  assert.equal(T.stance('nahi, raat ko sunlight nahi hoti'), 'disagree');
  assert.equal(T.stance('नहीं'), 'disagree');
  assert.equal(T.stance('haan sahi hai'), 'agree');
});

test('spoken roll numbers in English and Hindi', () => {
  assert.equal(T.parseNumber('roll number twelve'), 12);
  assert.equal(T.parseNumber('बारह'), 12);
  assert.equal(T.parseNumber('mera roll 19 hai'), 19);
});

test('auto concepts when the teacher leaves them empty', () => {
  const q = { id: 'x', text: 'What is the capital of Gujarat?', modelAnswer: 'Gandhinagar is the capital of Gujarat.' };
  assert.equal(G.gradeAnswer(q, 'gandhinagar').verdict, 'partial');
  assert.ok(G.conceptsFor(q).some((c) => c.name === 'gandhinagar'));
});

test('weakest written answer comes first', () => {
  const order = G.weakestFirst(asg.questions, submission('stu_aarav').answers).map((x) => x.q.id);
  assert.deepEqual(order.slice(0, 2).sort(), ['q1', 'q3']);
  assert.equal(order[order.length - 1], 'q4');
});

async function run(studentId, inputs) {
  const stu = student(studentId);
  const sub = submission(studentId);
  const s = viva.makeSession({ id: 't', assignment: asg, student: stu, submission: sub });
  const ctx = { assignment: asg, submission: sub, student: stu };
  const out = [await viva.handleTurn(s, ctx, { event: 'start' })];
  for (const i of inputs) out.push(await viva.handleTurn(s, ctx, i));
  return { s, out };
}

test('first question quotes the student\'s own weakest answer', async () => {
  const { out } = await run('stu_aarav', [{ text: 'haan' }]);
  assert.match(out[1].say, /chloroplast/);
});

test('hint is given once, never the answer, then the viva moves on', async () => {
  const { s, out } = await run('stu_aarav', [{ text: 'ready' }, { text: 'chloroplast is green' }, { text: 'no idea' }]);
  assert.match(out[2].say, /hint/i);
  assert.ok(!/chlorophyll/i.test(out[2].say.replace(qLeaves.hint, '')));
  assert.equal(s.results[0].verdict, 'wrong');
});

test('planted misconception is asked once and never corrected aloud', async () => {
  const { s, out } = await run('stu_diya', [{ text: 'yes' }, { text: 'chlorophyll green pigment hai' }, { text: 'we see it in green leaves on trees' }, { text: 'haan sahi' }]);
  const asked = out.filter((o) => /night/.test(o.say));
  assert.equal(asked.length, 1);
  assert.equal(s.misconceptionRejected, false);
  assert.ok(!/wrong|galat/i.test(out[out.length - 1].say));
});

test('silence: reassure, then hint, then move on', async () => {
  const { s, out } = await run('stu_aarav', [{ text: 'ok' }, { event: 'silence' }, { event: 'silence' }]);
  assert.match(out[2].say, /aaram|take your time/i);
  assert.match(out[3].say, /hint/i);
  assert.equal(s.step, 'afterHint');
});

test('medium-confidence fuzzy key term asks for a one-tap confirmation', async () => {
  const { out } = await run('stu_aarav', [{ text: 'ok' }, { text: 'isme klorofeel hota hai jo green hai', confidence: 0.6 }]);
  assert.ok(out[2].confirm);
  assert.equal(out[2].confirm.options[0].label, 'chlorophyll');
});

test('long, fluent, above-grade answer triggers a wording follow-up and a neutral flag', async () => {
  const read = 'Leaves appear green because chlorophyll molecules absorb red and blue wavelengths while reflecting green wavelengths, ' +
    'and these pigment molecules are embedded within thylakoid membranes of chloroplasts where photochemical reactions convert ' +
    'electromagnetic energy into chemical energy stored in carbohydrate molecules for the plant';
  const { s, out } = await run('stu_aarav', [{ text: 'ok' }, { text: read, latencyMs: 9000, confidence: 0.95 }, { text: 'pata nahi' }]);
  assert.match(out[2].say, /electromagnetic|photochemical|wavelengths|carbohydrate/);
  assert.ok(s.flags.some((f) => /Check in person/.test(f)));
  assert.ok(!s.flags.some((f) => /cheat/i.test(f)));
});

test('replies follow the student language turn by turn', async () => {
  const { out } = await run('stu_aarav', [{ text: 'yes I am ready' }, { text: 'मुझे नहीं पता' }]);
  assert.match(out[1].say, /For the question/);
  assert.match(out[2].say, /[ऀ-ॿ]/);
});

test('timeout ends the viva with a summary and no score for the student', async () => {
  const { s, out } = await run('stu_aarav', [{ text: 'ok' }, { event: 'timeout' }]);
  assert.equal(s.finished, true);
  assert.ok(s.summary && ['Clear', 'Partial', 'Not yet'].includes(s.summary.level));
  assert.ok(!/Clear|Partial|Not yet|score|marks/i.test(out[out.length - 1].say));
});

test('levels: Clear needs 80% and a rejected misconception', () => {
  const r = (v) => ({ verdict: v });
  assert.equal(G.levelFor([r('correct'), r('correct')], true), 'Clear');
  assert.equal(G.levelFor([r('correct'), r('correct')], false), 'Partial');
  assert.equal(G.levelFor([r('partial'), r('wrong')], true), 'Not yet');
});

test('an on-topic answer the Hindi speech engine wrote in Devanagari is not off-topic', async () => {
  const q1 = asg.questions.find((q) => q.id === 'q1');
  assert.equal(G.isOffTopic('क्लोरोप्लास्ट मे ग्रीन कलर होता है', q1), false);
  assert.equal(G.isOffTopic('kal cricket match bahut accha tha yaar', q1), true);
  const { out } = await run('stu_aarav', [{ text: 'हाँ रेडी' }, { text: 'क्लोरोप्लास्ट मे ग्रीन कलर होता है' }]);
  assert.match(out[out.length - 1].say, /hint|संकेत/i);
});
