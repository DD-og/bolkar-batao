/* Bolkar Batao – single-page app (no framework, no build step). */
(function () {
  'use strict';

  const $app = document.getElementById('app');
  const state = { config: null };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const levelClass = (l) => String(l || '').replace(' ', '-');

  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'content-type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 2600);
  }

  function modal(html) {
    const m = document.getElementById('modal');
    document.getElementById('modal-body').innerHTML = html;
    m.hidden = false;
    return document.getElementById('modal-body');
  }
  function closeModal() { document.getElementById('modal').hidden = true; }
  document.querySelector('.modal-close').onclick = closeModal;
  document.getElementById('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

  function setNav(name) {
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
  }

  async function loadConfig() {
    try {
      state.config = await api('/config');
      const b = document.getElementById('ai-banner');
      b.textContent = state.config.aiMessage;
      b.classList.toggle('on', !!state.config.ai);
      b.hidden = false;
    } catch (e) { /* server will show errors per screen */ }
  }

  // ---------- router ----------
  const routes = [
    [/^#?\/?$/, home],
    [/^#\/teacher$/, teacherHome],
    [/^#\/class\/([\w-]+)$/, classPage],
    [/^#\/assignment\/new\/([\w-]+)$/, (cid) => assignmentForm(cid, null)],
    [/^#\/assignment\/([\w-]+)\/edit$/, (aid) => assignmentForm(null, aid)],
    [/^#\/submissions\/([\w-]+)$/, submissionsPage],
    [/^#\/report\/([\w-]+)$/, reportPage],
    [/^#\/viva$/, vivaPick],
    [/^#\/viva\/([\w-]+)$/, vivaStudents],
    [/^#\/viva\/([\w-]+)\/([\w-]+)$/, vivaSession]
  ];

  async function route() {
    if (window.__session && window.__session.stop) window.__session.stop();
    closeModal();
    const hash = location.hash || '#/';
    for (const [re, fn] of routes) {
      const m = hash.match(re);
      if (m) {
        try { await fn(...m.slice(1)); } catch (e) { $app.innerHTML = `<div class="card"><h2>Something went wrong</h2><p>${esc(e.message)}</p><a class="btn" href="#/">Home</a></div>`; }
        window.scrollTo(0, 0);
        return;
      }
    }
    $app.innerHTML = '<div class="empty">Page not found. <a href="#/">Go home</a></div>';
  }
  window.addEventListener('hashchange', route);

  // ---------- home ----------
  function home() {
    setNav('');
    $app.innerHTML = `
      <section class="hero">
        <h1>Bolkar Batao <span class="muted">· बोलकर बताओ</span></h1>
        <p>Homework no longer shows what a student knows, because AI can write it. Bolkar Batao holds a 3-minute spoken
        check with each student about <b>their own answers</b>, in Hindi, English or Hinglish, and tells the teacher who really understood.</p>
      </section>
      <div class="grid two">
        <a class="card role-card" href="#/teacher">
          <div class="big">👩‍🏫</div>
          <h2>I am a teacher</h2>
          <p class="muted">Create a class, add homework with an answer key, enter submissions and see the class report.</p>
        </a>
        <a class="card role-card" href="#/viva">
          <div class="big">🎙️</div>
          <h2>Start a viva</h2>
          <p class="muted">Hand the tablet to a student. They say their name, then talk through their homework.</p>
        </a>
      </div>
      <div class="card" style="margin-top:1rem">
        <h3>How a viva works</h3>
        <ol class="steps">
          <li>Starts with the student's <b>weakest written answer</b> and asks them to explain it.</li>
          <li>Goes one level deeper if they are right, or gives <b>one hint</b> (never the answer) if not.</li>
          <li>Says one <b>plausible wrong statement</b> and checks whether the student pushes back.</li>
          <li><b>Teach-back</b>: the AI plays a confused classmate and the student explains it simply.</li>
          <li>The teacher gets a level (Clear / Partial / Not yet), one strength, one gap and any flags. Students never see a score.</li>
        </ol>
        <p class="small muted">Works in Chrome or Edge (speech is built into the browser, no API key needed). Other browsers use typed answers.</p>
      </div>`;
  }

  // ---------- teacher: classes ----------
  async function teacherHome() {
    setNav('teacher');
    const classes = await api('/classes');
    $app.innerHTML = `
      <div class="row spread"><h1>Your classes</h1>
        <button class="btn ghost small" id="demo-reset" title="Replace all data with the sample class">Load demo class</button></div>
      <p class="notice small">Privacy: students are minors. Audio is never stored. Only the text transcript reaches the server and is kept for the teacher.</p>
      <div class="grid two" style="margin-top:1rem">
        <div class="stack">${classes.length ? classes.map((c) => `
          <a class="card role-card" href="#/class/${c.id}">
            <h2>${esc(c.name)}</h2>
            <p class="muted">${esc(c.subject || '')}${c.grade ? ' · Class ' + esc(c.grade) : ''} · ${c.students.length} students</p>
          </a>`).join('') : '<div class="card empty">No classes yet. Create one, or load the demo class.</div>'}
        </div>
        <form class="card" id="new-class">
          <h2>New class</h2>
          <div class="field"><label>Class name</label><input name="name" placeholder="Class 7-A" required></div>
          <div class="row"><div class="field" style="flex:1"><label>Grade</label><input name="grade" placeholder="7"></div>
          <div class="field" style="flex:2"><label>Subject</label><input name="subject" placeholder="Science"></div></div>
          <div class="field"><label>Students (one per line: roll, name, language)</label>
            <textarea name="roster" rows="6" placeholder="1, Ananya Rao, en&#10;2, Vivek Kumar, mix&#10;3, Pooja Yadav, hi"></textarea>
            <div class="hint">Language is optional: en, hi or mix (Hinglish). It only sets the starting language; the viva follows whatever the student speaks.</div></div>
          <button class="btn" type="submit">Create class</button>
        </form>
      </div>`;
    document.getElementById('new-class').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const c = await api('/classes', { method: 'POST', body: Object.fromEntries(f) });
      location.hash = '#/class/' + c.id;
    };
    document.getElementById('demo-reset').onclick = async () => {
      if (!confirm('Replace all classes, homework and reports with the demo class?')) return;
      await api('/demo/reset', { method: 'POST' });
      toast('Demo class loaded');
      teacherHome();
    };
  }

  async function classPage(cid) {
    setNav('teacher');
    const [cls, assignments] = await Promise.all([api('/classes/' + cid), api('/assignments?classId=' + cid)]);
    $app.innerHTML = `
      <p><a href="#/teacher">← Classes</a></p>
      <div class="row spread"><h1>${esc(cls.name)} <span class="muted small">${esc(cls.subject || '')}</span></h1>
        <a class="btn" href="#/assignment/new/${cls.id}">+ New homework</a></div>
      <div class="grid two" style="margin-top:1rem">
        <div class="card">
          <h2>Homework</h2>
          ${assignments.length ? `<table><tbody>${assignments.map((a) => `
            <tr><td><b>${esc(a.title)}</b><br><span class="small muted">${a.questions.length} questions · ${a.durationMin} min · ${a.mode === 'home' ? 'Home practice' : 'Classroom (graded)'}</span></td>
            <td style="text-align:right">
              <a class="btn small" href="#/viva/${a.id}">Viva mode</a>
              <a class="btn small ghost" href="#/report/${a.id}">Report</a>
              <a class="btn small ghost" href="#/submissions/${a.id}">Submissions</a>
              <a class="btn small ghost" href="#/assignment/${a.id}/edit">Edit</a>
            </td></tr>`).join('')}</tbody></table>` : '<p class="muted">No homework yet.</p>'}
        </div>
        <div class="card">
          <h2>Students (${cls.students.length})</h2>
          <table><thead><tr><th>Roll</th><th>Name</th><th>Starts in</th></tr></thead><tbody>
          ${cls.students.map((s) => `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${{ en: 'English', hi: 'Hindi', mix: 'Hinglish' }[s.lang] || 'Hinglish'}</td></tr>`).join('')}
          </tbody></table>
          <form id="add-students" style="margin-top:.8rem">
            <label>Add students</label><textarea name="roster" rows="2" placeholder="24, Sana Khan, mix"></textarea>
            <button class="btn small" style="margin-top:.4rem">Add</button>
          </form>
        </div>
      </div>
      <p style="margin-top:1rem"><button class="btn danger small" id="del-class">Delete class</button></p>`;
    document.getElementById('add-students').onsubmit = async (e) => {
      e.preventDefault();
      await api(`/classes/${cid}/students`, { method: 'POST', body: { roster: new FormData(e.target).get('roster') } });
      classPage(cid);
    };
    document.getElementById('del-class').onclick = async () => {
      if (!confirm('Delete this class and its homework?')) return;
      await api('/classes/' + cid, { method: 'DELETE' });
      location.hash = '#/teacher';
    };
  }

  // ---------- teacher: homework + answer key ----------
  function qBlock(qn, i) {
    return `<div class="q-block" data-q="${i}" data-id="${esc(qn.id || '')}">
      <div class="row spread"><h3>Question ${i + 1}</h3><button type="button" class="btn small ghost" data-remove>Remove</button></div>
      <div class="field"><label>Question</label><input data-k="text" value="${esc(qn.text)}" placeholder="Where does the oxygen in photosynthesis come from?"></div>
      <div class="field"><label>Model answer</label><textarea data-k="modelAnswer" rows="2" placeholder="From water molecules split by light energy.">${esc(qn.modelAnswer)}</textarea></div>
      <div class="field"><label>Key concepts (what a right answer must contain)</label>
        <div class="row"><input data-k="concepts" style="flex:1" value="${esc(qn.concepts)}" placeholder="water | paani | पानी ; split | break | टूट">
        <button type="button" class="btn small ghost" data-assist>Suggest</button></div>
        <div class="hint">Separate concepts with <b>;</b> and spellings or Hindi words for the same concept with <b>|</b>. Leave empty to use key words from the model answer.</div></div>
      <div class="grid two">
        <div class="field"><label>Known wrong answers (optional)</label><input data-k="wrongIdeas" value="${esc(qn.wrongIdeas)}" placeholder="carbon dioxide | co2"></div>
        <div class="field"><label>Hint (optional)</label><input data-k="hint" value="${esc(qn.hint)}" placeholder="Think about what the roots absorb"></div>
      </div>
      <div class="field"><label>A plausible wrong statement to test (optional)</label><input data-k="misconception" value="${esc(qn.misconception)}" placeholder="plants give out oxygen at night also">
        <div class="hint">The viva says this once and checks whether the student pushes back. If empty, one is made from the key concepts.</div></div>
    </div>`;
  }

  async function assignmentForm(cid, aid) {
    setNav('teacher');
    let asg = { title: '', topic: '', durationMin: 3, mode: 'classroom', questions: [{ text: '', modelAnswer: '', concepts: '', wrongIdeas: '', hint: '', misconception: '' }] };
    if (aid) { asg = await api('/assignments/' + aid); cid = asg.classId; }
    const cls = await api('/classes/' + cid);
    $app.innerHTML = `
      <p><a href="#/class/${cid}">← ${esc(cls.name)}</a></p>
      <h1>${aid ? 'Edit homework' : 'New homework'}</h1>
      <form id="asg" class="card">
        <div class="grid two">
          <div class="field"><label>Title</label><input name="title" value="${esc(asg.title)}" placeholder="Photosynthesis – homework 3" required></div>
          <div class="field"><label>Topic (how the AI refers to it)</label><input name="topic" value="${esc(asg.topic)}" placeholder="photosynthesis"></div>
        </div>
        <div class="grid two">
          <div class="field"><label>Viva length</label><select name="durationMin">${[2, 3, 4, 5].map((n) => `<option ${Number(asg.durationMin) === n ? 'selected' : ''} value="${n}">${n} minutes</option>`).join('')}</select></div>
          <div class="field"><label>Mode</label><select name="mode">
            <option value="classroom" ${asg.mode !== 'home' ? 'selected' : ''}>Classroom (graded, on teacher's device)</option>
            <option value="home" ${asg.mode === 'home' ? 'selected' : ''}>Home (practice)</option></select></div>
        </div>
        <div id="qs">${asg.questions.map(qBlock).join('')}</div>
        <div class="row spread"><button type="button" class="btn ghost" id="add-q">+ Add question</button>
          <button class="btn" type="submit">${aid ? 'Save changes' : 'Create homework'}</button></div>
      </form>`;
    const qs = document.getElementById('qs');
    const wire = () => {
      qs.querySelectorAll('[data-remove]').forEach((b) => { b.onclick = () => { if (qs.children.length > 1) b.closest('.q-block').remove(); renumber(); }; });
      qs.querySelectorAll('[data-assist]').forEach((b) => {
        b.onclick = async () => {
          const blk = b.closest('.q-block');
          const get = (k) => blk.querySelector(`[data-k="${k}"]`);
          b.disabled = true; b.textContent = '…';
          try {
            const out = await api('/assist/question', { method: 'POST', body: { text: get('text').value, modelAnswer: get('modelAnswer').value, grade: cls.grade, subject: cls.subject } });
            if (out.modelAnswer && !get('modelAnswer').value) get('modelAnswer').value = out.modelAnswer;
            if (out.concepts) get('concepts').value = out.concepts;
            if (out.ai) {
              if (out.misconception && !get('misconception').value) get('misconception').value = out.misconception;
              if (out.hint && !get('hint').value) get('hint').value = out.hint;
              if (out.wrongIdeas && !get('wrongIdeas').value) get('wrongIdeas').value = out.wrongIdeas;
            }
            toast(out.ai ? 'AI suggestions added. Please check them.' : out.message);
          } catch (e) { toast(e.message); }
          b.disabled = false; b.textContent = 'Suggest';
        };
      });
    };
    const renumber = () => qs.querySelectorAll('.q-block h3').forEach((h, i) => { h.textContent = 'Question ' + (i + 1); });
    wire();
    document.getElementById('add-q').onclick = () => {
      qs.insertAdjacentHTML('beforeend', qBlock({ text: '', modelAnswer: '', concepts: '', wrongIdeas: '', hint: '', misconception: '' }, qs.children.length));
      wire();
    };
    document.getElementById('asg').onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const questions = [...qs.querySelectorAll('.q-block')].map((blk) => {
        const o = { id: blk.dataset.id || undefined };
        blk.querySelectorAll('[data-k]').forEach((el) => { o[el.dataset.k] = el.value; });
        return o;
      });
      const body = { ...f, classId: cid, questions };
      try {
        const saved = aid ? await api('/assignments/' + aid, { method: 'PUT', body }) : await api('/assignments', { method: 'POST', body });
        toast('Saved');
        location.hash = '#/submissions/' + saved.id;
      } catch (err) { toast(err.message); }
    };
  }

  // ---------- teacher: submissions ----------
  async function submissionsPage(aid) {
    setNav('teacher');
    const asg = await api('/assignments/' + aid);
    const [cls, subs] = await Promise.all([api('/classes/' + asg.classId), api('/submissions?assignmentId=' + aid)]);
    const byStudent = Object.fromEntries(subs.map((s) => [s.studentId, s.answers || {}]));
    $app.innerHTML = `
      <p><a href="#/class/${cls.id}">← ${esc(cls.name)}</a></p>
      <div class="row spread"><h1>Submissions · ${esc(asg.title)}</h1><a class="btn" href="#/viva/${aid}">Start viva mode →</a></div>
      <p class="muted">Type or paste each student's written answers. The viva starts from their weakest answer. (Photo upload with handwriting reading is planned for the full version.)</p>
      <div class="stack">${cls.students.map((s) => `
        <form class="card sub-form" data-sid="${s.id}">
          <div class="row spread"><h3>${esc(s.roll)}. ${esc(s.name)}</h3><button class="btn small">Save</button></div>
          ${asg.questions.map((qn, i) => `<div class="field"><label class="small">Q${i + 1}. ${esc(qn.text)}</label>
            <input data-qid="${esc(qn.id)}" value="${esc((byStudent[s.id] || {})[qn.id] || '')}" placeholder="(blank)"></div>`).join('')}
        </form>`).join('')}</div>`;
    document.querySelectorAll('.sub-form').forEach((form) => {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const answers = {};
        form.querySelectorAll('[data-qid]').forEach((el) => { answers[el.dataset.qid] = el.value; });
        await api('/submissions', { method: 'POST', body: { assignmentId: aid, studentId: form.dataset.sid, answers } });
        toast('Saved');
      };
    });
  }

  // ---------- teacher: report ----------
  async function reportPage(aid) {
    setNav('teacher');
    const r = await api('/reports/' + aid);
    const pct = (n) => (r.finished ? Math.round((n / r.finished) * 100) : 0);
    $app.innerHTML = `
      <p><a href="#/class/${r.class.id}">← ${esc(r.class.name)}</a></p>
      <div class="row spread"><h1>Report · ${esc(r.assignment.title)}</h1>
        <div class="row"><a class="btn ghost small" href="/api/reports/${aid}.csv">Export CSV</a><button class="btn ghost small" id="print">Print / PDF</button><a class="btn small" href="#/viva/${aid}">Viva mode</a></div></div>
      <div class="stats" style="margin:1rem 0">
        <div class="stat"><b>${r.finished}/${r.total}</b>vivas done</div>
        <div class="stat"><b style="color:var(--clear)">${r.counts.Clear || 0}</b>Clear (${pct(r.counts.Clear || 0)}%)</div>
        <div class="stat"><b style="color:var(--partial)">${r.counts.Partial || 0}</b>Partial</div>
        <div class="stat"><b style="color:var(--notyet)">${r.counts['Not yet'] || 0}</b>Not yet</div>
      </div>
      <div class="grid two">
        <div class="card"><h2>Where the class is stuck</h2>
          ${r.heatmap.filter((h) => h.total).length ? r.heatmap.filter((h) => h.total).map((h) => `
            <div class="heat"><span title="${esc(h.question)}">${esc(h.concept)}</span><div class="bar"><span style="width:${Math.round(h.missRate * 100)}%"></span></div><span class="small">${Math.round(h.missRate * 100)}%</span></div>`).join('')
            : '<p class="muted">Appears after the first viva.</p>'}
          <p class="small muted">Share of answers that missed each concept.</p>
        </div>
        <div class="card"><h2>Suggested re-teach</h2>
          ${r.reteach.length ? `<ul>${r.reteach.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted">Nothing urgent yet.</p>'}</div>
      </div>
      <div class="card" style="margin-top:1rem">
        <table><thead><tr><th>Roll</th><th>Student</th><th>Level</th><th>Teacher note</th><th>Status</th></tr></thead><tbody>
        ${r.rows.map((row) => `<tr class="${row.sessionId ? 'clickable' : ''}" data-sid="${row.sessionId || ''}">
          <td>${esc(row.roll)}</td><td><b>${esc(row.name)}</b></td>
          <td>${row.level ? `<span class="badge ${levelClass(row.level)}">${esc(row.level)}</span>` : '–'}</td>
          <td>${esc(row.note)}${(row.flags || []).map((f) => `<br><span class="flag">⚑ ${esc(f)}</span>`).join('')}</td>
          <td class="small">${esc(row.status)}</td></tr>`).join('')}
        </tbody></table>
        <p class="small muted">Tap a student to see the transcript, change the level or get a parent message.</p>
      </div>`;
    document.getElementById('print').onclick = () => window.print();
    document.querySelectorAll('tr.clickable').forEach((tr) => { tr.onclick = () => sessionModal(tr.dataset.sid, aid); });
  }

  async function sessionModal(sid, aid) {
    const s = await api('/sessions/' + sid);
    const sum = s.summary || {};
    const body = modal(`
      <h2>Viva transcript</h2>
      <p>${sum.level ? `<span class="badge ${levelClass(sum.overrideLevel || sum.level)}">${esc(sum.overrideLevel || sum.level)}</span>` : ''} ${esc(sum.note || '')}</p>
      <div class="row"><label style="margin:0">Teacher override:</label>
        <select id="ovr" style="width:auto">${['', 'Clear', 'Partial', 'Not yet'].map((l) => `<option ${sum.overrideLevel === l ? 'selected' : ''} value="${l}">${l || '(keep)'}</option>`).join('')}</select></div>
      <h3 style="margin-top:1rem">Answers</h3>
      <table><tbody>${(s.results || []).map((r) => `<tr><td>${esc(r.question)}<br><span class="small muted">${esc(r.kind === 'misconception' ? 'Planted statement: ' + r.claim : r.kind)}${r.hintUsed ? ' · hint used' : ''}</span></td>
        <td><span class="badge ${esc(r.verdict)}">${esc(r.verdict.replace('_', ' '))}</span></td><td class="small">“${esc(r.evidence)}”</td></tr>`).join('')}</tbody></table>
      <h3 style="margin-top:1rem">Conversation</h3>
      <div class="transcript">${(s.turns || []).map((t) => `<div class="turn ${t.who}"><small>${t.who === 'ai' ? 'Bolkar Batao' : 'Student'}${t.latencyMs ? ` · started after ${(t.latencyMs / 1000).toFixed(1)}s` : ''}</small>${esc(t.text)}</div>`).join('')}</div>
      <h3 style="margin-top:1rem">Message for parents</h3>
      <div class="row"><button class="btn small ghost" data-lang="en">English</button><button class="btn small ghost" data-lang="hi">हिंदी</button></div>
      <textarea id="parent-text" rows="4" style="margin-top:.5rem" readonly placeholder="Choose a language"></textarea>
      <button class="btn small" id="copy-parent" style="margin-top:.4rem">Copy for WhatsApp</button>`);
    body.querySelector('#ovr').onchange = async (e) => {
      if (!e.target.value) return;
      await api(`/sessions/${sid}/override`, { method: 'POST', body: { level: e.target.value } });
      toast('Level updated');
      reportPage(aid);
    };
    body.querySelectorAll('[data-lang]').forEach((b) => {
      b.onclick = async () => {
        const out = await api(`/parent/${sid}?lang=${b.dataset.lang}`);
        body.querySelector('#parent-text').value = out.text;
      };
    });
    body.querySelector('#copy-parent').onclick = async () => {
      const t = body.querySelector('#parent-text').value;
      if (!t) return toast('Choose a language first');
      try { await navigator.clipboard.writeText(t); toast('Copied'); } catch (e) { toast('Select the text and copy it'); }
    };
  }

  // ---------- viva: choose homework ----------
  async function vivaPick() {
    setNav('viva');
    const [classes, assignments] = await Promise.all([api('/classes'), api('/assignments')]);
    $app.innerHTML = `<h1>Start a viva</h1><p class="muted">Pick the homework to check.</p>
      <div class="grid two">${assignments.length ? assignments.map((a) => {
        const c = classes.find((x) => x.id === a.classId);
        return `<a class="card role-card" href="#/viva/${a.id}"><h2>${esc(a.title)}</h2><p class="muted">${esc(c ? c.name : '')} · ${a.questions.length} questions · ${a.durationMin} min</p></a>`;
      }).join('') : '<div class="card empty">No homework yet. <a href="#/teacher">Create one</a>.</div>'}</div>`;
  }

  // ---------- viva: who is speaking ----------
  async function vivaStudents(aid) {
    setNav('viva');
    const asg = await api('/assignments/' + aid);
    const [cls, rep] = await Promise.all([api('/classes/' + asg.classId), api('/reports/' + aid)]);
    const status = Object.fromEntries(rep.rows.map((r) => [r.studentId, r.status]));
    $app.innerHTML = `
      <div class="viva-shell">
        <p><a href="#/class/${cls.id}">← ${esc(cls.name)}</a></p>
        <h1>${esc(asg.title)}</h1>
        <div class="card" style="text-align:center">
          <div class="caption" id="id-caption"><span class="who">Bolkar Batao</span>Apna naam ya roll number bolo · Say your name or roll number</div>
          <div class="mic-wrap">
            <button class="mic" id="id-mic" aria-label="Speak your name">${micSvg()}</button>
            <div class="mic-state" id="id-state">${Voice.canListen ? 'Tap and speak' : 'Voice not supported in this browser: tap your name below'}</div>
          </div>
          <div class="confirm-row" id="id-matches"></div>
        </div>
        <h3 style="margin-top:1.2rem">Or tap your name</h3>
        <div class="student-grid">${cls.students.map((s) => `
          <button class="student-tile" data-sid="${s.id}"><b>${esc(s.name)}</b><span class="small muted">Roll ${esc(s.roll)} · ${esc(status[s.id] || '')}</span></button>`).join('')}</div>
      </div>`;
    document.querySelectorAll('.student-tile').forEach((b) => { b.onclick = () => { location.hash = `#/viva/${aid}/${b.dataset.sid}`; }; });
    const mic = document.getElementById('id-mic');
    const st = document.getElementById('id-state');
    mic.onclick = async () => {
      if (!Voice.canListen) return;
      mic.className = 'mic listening'; st.textContent = 'Listening…';
      const r = await Voice.listen({ lang: 'hi-IN', onInterim: (t) => { st.textContent = t; } });
      mic.className = 'mic';
      if (!r.text) { st.textContent = r.error === 'mic-denied' ? 'Microphone blocked. Allow it in the address bar, or tap your name.' : 'Did not hear anything. Tap and try again.'; return; }
      const { matches } = await api('/viva/identify', { method: 'POST', body: { assignmentId: aid, text: r.text } });
      if (matches.length === 1) { location.hash = `#/viva/${aid}/${matches[0].id}`; return; }
      st.textContent = matches.length ? `Heard “${r.text}”. Which one are you?` : `Heard “${r.text}”, but no match. Tap your name below.`;
      document.getElementById('id-matches').innerHTML = matches.map((m) => `<a class="btn" href="#/viva/${aid}/${m.id}">${esc(m.name)}</a>`).join('');
    };
  }

  function micSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  }

  // ---------- viva: the conversation ----------
  async function vivaSession(aid, sid) {
    setNav('viva');
    const asg = await api('/assignments/' + aid);
    const cls = await api('/classes/' + asg.classId);
    const student = cls.students.find((s) => s.id === sid);
    if (!student) throw new Error('Student not found');

    $app.innerHTML = `
      <div class="viva-shell">
        <div class="viva-top">
          <div><b>${esc(student.name)}</b> <span class="muted small">· ${esc(asg.title)}</span></div>
          <div class="timer" id="timer">${asg.durationMin}:00</div>
        </div>
        <div class="caption" id="caption"><span class="who">Bolkar Batao</span><span id="caption-text">Getting ready…</span></div>
        <div class="heard" id="heard"></div>
        <div class="confirm-row" id="confirm"></div>
        <div class="mic-wrap">
          <button class="mic idle" id="mic" aria-label="Microphone">${micSvg()}</button>
          <div class="mic-state" id="mic-state">Checking the room…</div>
          <div class="meter" id="meter"><span></span></div>
        </div>
        <form class="typebox" id="typebox" hidden><input id="typed" placeholder="Type your answer here" autocomplete="off"><button class="btn">Send</button></form>
        <div class="controls">
          <select id="mic-lang" style="width:auto" title="Speech recognition language">
            <option value="hi-IN">Mic: Hindi / Hinglish</option><option value="en-IN">Mic: English (India)</option></select>
          <button class="btn ghost small" id="ptt-toggle">Push-to-talk: off</button>
          <button class="btn ghost small" id="type-toggle">Type instead</button>
          <button class="btn ghost small" id="mute">Voice: on</button>
          <select id="voice-pick" class="voice-pick" title="Which voice Bolkar Batao speaks with" hidden></select>
          <button class="btn danger small" id="end">End viva</button>
        </div>
        <div class="voice-name muted small" id="voice-name"></div>
        <div class="card transcript" id="transcript"></div>
      </div>`;

    const el = (id) => document.getElementById(id);
    const s = {
      sessionId: null, deadline: 0, pushToTalk: false, typing: !Voice.canListen, stopped: false,
      promptEndedAt: 0, busy: false, timerId: null, waitingTyped: null
    };
    window.__session = s;
    el('mic-lang').value = student.lang === 'en' ? 'en-IN' : 'hi-IN';
    if (!Voice.canListen) {
      el('typebox').hidden = false;
      el('mic-state').textContent = 'Voice input is not supported in this browser. Type your answers (Chrome or Edge recommended).';
    }

    const setMic = (mode, label) => { el('mic').className = 'mic ' + mode; el('mic-state').innerHTML = label; };
    const addTurn = (who, text) => {
      el('transcript').insertAdjacentHTML('beforeend', `<div class="turn ${who}"><small>${who === 'ai' ? 'Bolkar Batao' : esc(student.name.split(' ')[0])}</small>${esc(text)}</div>`);
      el('transcript').scrollTop = 1e6;
    };

    // Voice picker: lists the voices for the current register (Hindi / Hinglish
    // or English), best first. The choice is saved per register in localStorage.
    let voiceLang = ['en', 'hi', 'mix'].includes(student.lang) ? student.lang : 'mix';
    const renderVoices = () => {
      const sel = el('voice-pick');
      if (!sel || !Voice.canSpeak) return;
      const group = Voice.groupFor(voiceLang);
      const list = Voice.listVoices(voiceLang);
      const pref = Voice.getPreferred(group);
      const label = group === 'en' ? 'English' : 'Hindi / Hinglish';
      sel.innerHTML = `<option value="">Voice: auto${list[0] ? ' (' + esc(list[0].voice.name) + ')' : ''}</option>` +
        list.map(({ voice }) => `<option value="${esc(voice.voiceURI)}">${esc(voice.name)} · ${esc(voice.lang)}</option>`).join('');
      sel.value = list.some(({ voice }) => voice.voiceURI === pref) ? pref : '';
      sel.title = `Voice for ${label}`;
      sel.hidden = list.length === 0;
      const cur = Voice.pickVoice(voiceLang);
      el('voice-name').textContent = cur ? `${label} voice: ${cur.name}` : 'Voice: browser default';
    };
    const offVoices = Voice.onVoices(() => { if (el('voice-pick')) renderVoices(); else offVoices(); });
    renderVoices();
    el('voice-pick').onchange = (e) => { Voice.setPreferred(Voice.groupFor(voiceLang), e.target.value); renderVoices(); };

    s.stop = () => { s.stopped = true; clearInterval(s.timerId); offVoices(); Voice.cancel(); Voice.stopSpeaking(); };
    el('end').onclick = () => { if (confirm('End this viva now? The report will use what was said so far.')) send({ event: 'timeout' }); };
    el('mute').onclick = () => {
      Voice.muted = !Voice.muted;
      if (Voice.muted) Voice.stopSpeaking(); // finish the current line silently; captions stay
      el('mute').textContent = 'Voice: ' + (Voice.muted ? 'off (captions only)' : 'on');
    };
    el('type-toggle').onclick = () => { s.typing = !s.typing; el('typebox').hidden = !s.typing; if (s.typing) { Voice.cancel(); el('typed').focus(); } };
    el('ptt-toggle').onclick = () => { s.pushToTalk = !s.pushToTalk; el('ptt-toggle').textContent = 'Push-to-talk: ' + (s.pushToTalk ? 'on' : 'off'); };
    el('typebox').onsubmit = (e) => {
      e.preventDefault();
      const t = el('typed').value.trim();
      if (!t) return;
      el('typed').value = '';
      Voice.cancel();
      addTurn('student', t);
      if (s.waitingTyped) { const fn = s.waitingTyped; s.waitingTyped = null; fn(t); }
      else send({ event: 'answer', text: t, confidence: 1, latencyMs: Date.now() - s.promptEndedAt });
    };

    // 1) silent noise check
    let noisy = false;
    if (Voice.canListen) {
      const n = await Voice.noiseCheck((lvl) => { el('meter').firstElementChild.style.width = Math.round(lvl * 100) + '%'; });
      noisy = !!n.noisy;
      if (n.error === 'mic-denied') {
        s.typing = true; el('typebox').hidden = false;
        el('mic-state').textContent = 'Microphone is blocked. Allow it from the address bar, or type your answers.';
      }
    }
    el('meter').hidden = true;
    if (s.stopped) return;

    // 2) start the session
    const first = await api('/viva/start', { method: 'POST', body: { assignmentId: aid, studentId: sid } });
    s.sessionId = first.sessionId;
    s.deadline = first.deadline;
    startTimer(first.durationMin);
    await handle(first);
    if (noisy && !s.stopped) await send({ event: 'noisy' });

    function startTimer() {
      const grace = 30 * 1000; // spoken wrap-up gets 30 extra seconds (3:00 -> hard stop 3:30)
      const tick = () => {
        const left = s.deadline - Date.now();
        const shown = Math.max(0, left);
        el('timer').textContent = `${Math.floor(shown / 60000)}:${String(Math.floor((shown % 60000) / 1000)).padStart(2, '0')}`;
        el('timer').classList.toggle('low', left < 30000);
        if (left < -grace && !s.finished && !s.busy) { clearInterval(s.timerId); Voice.cancel(); send({ event: 'timeout' }); }
      };
      tick();
      s.timerId = setInterval(tick, 500);
    }

    async function send(payload) {
      if (s.stopped && payload.event !== 'timeout') return;
      if (s.finished) return;
      s.busy = true;
      setMic('thinking', 'Thinking<span class="dots"></span>');
      try {
        const out = await api(`/viva/${s.sessionId}/turn`, { method: 'POST', body: payload });
        s.busy = false;
        await handle(out);
      } catch (e) {
        s.busy = false;
        setMic('idle', 'Connection problem. Your progress is saved.');
        el('caption-text').textContent = 'Connection gaya. Wapas aate hi wahin se shuru karenge.';
        setTimeout(() => { if (!s.stopped) send(payload); }, 3000);
      }
    }

    async function handle(out) {
      if (!out || s.stopped && !out.finished) return;
      el('confirm').innerHTML = '';
      el('caption-text').textContent = out.say;
      addTurn('ai', out.say);
      if (out.pushToTalk) { s.pushToTalk = true; el('ptt-toggle').textContent = 'Push-to-talk: on'; }
      if (out.showTyping) { s.typing = true; el('typebox').hidden = false; }
      if (out.lang && out.lang !== voiceLang) { voiceLang = out.lang; renderVoices(); }
      setMic('speaking', 'Speaking…');
      await Voice.speak(out.say, out.lang);
      s.promptEndedAt = Date.now();
      if (out.finished) return done(out);
      if (out.repeat) { el('caption-text').textContent = out.repeat; await Voice.speak(out.repeat, out.lang); s.promptEndedAt = Date.now(); }
      if (out.confirm) {
        setMic('idle', 'Tap one');
        el('confirm').innerHTML = out.confirm.options.map((o) => `<button class="btn" data-v="${esc(o.value)}">${esc(o.label)}</button>`).join('');
        el('confirm').querySelectorAll('button').forEach((b) => { b.onclick = () => { el('confirm').innerHTML = ''; send({ event: 'confirm', value: b.dataset.v }); }; });
        return;
      }
      return awaitAnswer();
    }

    async function awaitAnswer() {
      if (s.stopped || s.finished) return;
      el('heard').textContent = '';
      if (s.typing || !Voice.canListen) {
        setMic('idle', 'Type your answer below');
        el('typed').focus();
        return; // the typebox submit handler sends the answer
      }
      const lang = el('mic-lang').value;
      if (s.pushToTalk) {
        setMic('idle', 'Hold the button and speak');
        const mic = el('mic');
        const begin = async (e) => {
          e.preventDefault();
          mic.onpointerdown = null;
          setMic('listening', 'Listening… release when done');
          const p = Voice.listen({ lang, manual: true, onInterim: (t) => { el('heard').textContent = t; } });
          const end = () => { Voice.release(); mic.onpointerup = mic.onpointerleave = null; };
          mic.onpointerup = end; mic.onpointerleave = end;
          const r = await p;
          onHeard(r);
        };
        mic.onpointerdown = begin;
        return;
      }
      setMic('listening', 'Listening…');
      const r = await Voice.listen({ lang, onInterim: (t) => { el('heard').textContent = t; } });
      onHeard(r);
    }

    function onHeard(r) {
      if (s.stopped || s.finished || r.event === 'cancelled') return;
      if (s.typing && !r.text) return; // student switched to typing meanwhile
      if (r.event === 'silence') return send({ event: 'silence' });
      if (r.event === 'error') {
        if (r.error === 'mic-denied' || r.error === 'not-supported') {
          s.typing = true; el('typebox').hidden = false;
          setMic('idle', 'Microphone not available. Type your answer below.');
          return;
        }
        if (r.error === 'network') {
          setMic('idle', 'Speech service unreachable. Type your answer below.');
          s.typing = true; el('typebox').hidden = false;
          return;
        }
        return send({ event: 'lowconf' });
      }
      el('heard').textContent = '“' + r.text + '”';
      addTurn('student', r.text);
      if (r.confidence > 0 && r.confidence < 0.5) return send({ event: 'lowconf' });
      return send({ event: 'answer', text: r.text, confidence: r.confidence, latencyMs: Math.max(r.latencyMs, 0) });
    }

    function done(out) {
      s.finished = true;
      clearInterval(s.timerId);
      setMic('idle', '');
      el('typebox').hidden = true;
      el('caption').insertAdjacentHTML('afterend', `
        <div class="card done-card"><div class="tick">✓</div><h2>Done! Shabaash.</h2>
        <p class="muted">The report has gone to the teacher.</p>
        <div class="row" style="justify-content:center">
          <a class="btn" href="#/viva/${aid}">Next student</a>
          <a class="btn ghost" href="#/report/${aid}">Teacher report</a></div></div>`);
    }
  }

  // ---------- boot ----------
  loadConfig();
  route();
})();
