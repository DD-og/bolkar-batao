/* Bolkar Batao – browser voice layer.
 * Speech-to-text: Web Speech API (Chrome / Edge / Android). Text-to-speech:
 * speechSynthesis. Both are built into the browser and need no API key.
 * Audio never leaves the browser through our server; only text is sent.
 *
 * The helpers at the top (voice scoring, sentence splitting) do not touch the
 * browser, so the Node tests load this same file through module.exports.
 */
(function () {
  'use strict';

  // ---------- voice ranking ----------
  // Registers from the viva engine: 'en' = English, 'hi' = Hindi, 'mix' = Hinglish.
  // Hindi and Hinglish sound best on a hi-IN voice, English on an en-IN voice.
  const groupFor = (lang) => (lang === 'en' ? 'en' : 'hi');

  // Voices that sound natural for Indian classrooms.
  const KNOWN_GOOD = [
    'microsoft swara online (natural)', 'microsoft madhur online (natural)',
    'microsoft neerja online (natural)', 'microsoft prabhat online (natural)',
    'google हिन्दी', 'google english india'
  ];
  const QUALITY_BONUS = [
    [/natural/i, 60], [/neural/i, 60], [/premium/i, 45], [/enhanced/i, 45],
    [/google/i, 40], [/siri/i, 40], [/online/i, 25]
  ];
  // Older robotic-sounding voices: still used, but only when nothing better exists.
  const ROBOTIC = /lekha|rishi|espeak|compact/i;
  // Old macOS voices (MacinTalk, Eloquence) sound just as robotic.
  const OLD_MAC = ['agnes', 'bruce', 'eddy', 'flo', 'fred', 'grandma', 'grandpa', 'junior', 'kathy',
    'princess', 'ralph', 'reed', 'rocko', 'sandy', 'shelley', 'vicki', 'victoria'];
  // macOS novelty voices sing, bubble or whisper: never offered.
  const NOVELTY = ['albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'deranged',
    'good news', 'hysterical', 'jester', 'organ', 'pipe organ', 'superstar', 'trinoids', 'whisper',
    'wobble', 'zarvox'];

  const normLang = (l) => String(l || '').replace(/_/g, '-').toLowerCase();
  // "Eddy (English (United Kingdom))" -> "eddy"
  const baseName = (n) => String(n || '').replace(/\s*\(.*$/, '').trim().toLowerCase();

  // How well a voice's language fits the register. The gap between the right
  // language (~300) and the other one (~0) is bigger than all name bonuses
  // together, so a robotic Hindi voice still beats a natural English one for
  // Hindi text; quality decides only within a language. Below -100 = unusable.
  function langFit(voiceLang, group) {
    const l = normLang(voiceLang);
    if (group === 'hi') {
      if (l === 'hi-in') return 300;
      if (l.startsWith('hi')) return 270;
      if (l === 'en-in') return 30; // Indian English can still read romanised Hinglish
      if (l.startsWith('en')) return 0;
      return -500;
    }
    if (l === 'en-in') return 300;
    if (l === 'en-gb') return 245;
    if (l.startsWith('en')) return 235;
    if (l.startsWith('hi')) return 20; // hi-IN voices read English with an Indian accent
    return -500;
  }

  function scoreVoice(v, lang) {
    if (!v) return -Infinity;
    const name = String(v.name || '');
    let s = langFit(v.lang, groupFor(lang));
    for (const [re, pts] of QUALITY_BONUS) if (re.test(name)) s += pts;
    if (KNOWN_GOOD.includes(name.trim().toLowerCase())) s += 80;
    const base = baseName(name);
    if (ROBOTIC.test(name) || OLD_MAC.includes(base)) s -= 80;
    if (NOVELTY.includes(base)) s -= 1000;
    if (v.localService === false) s += 5; // cloud voices are usually the natural ones
    if (v.default) s += 3;
    return s;
  }

  // Every voice with its score, best first. Ties break by name so the order is stable.
  function rankVoices(voices, lang) {
    return Array.from(voices || [])
      .map((voice) => ({ voice, score: scoreVoice(voice, lang) }))
      .sort((a, b) => b.score - a.score || String(a.voice.name).localeCompare(String(b.voice.name)));
  }

  // ---------- text preparation ----------
  const SENTENCE_END = '.?!।';
  // Chrome stops an utterance after about 15 s; 160 characters stays well under that.
  const MAX_CHUNK = 160;

  // Drop quote marks (some voices read them out); keep apostrophes inside words.
  function cleanForSpeech(text) {
    return String(text == null ? '' : text)
      .replace(/["“”„«»]/g, '')
      .replace(/(^|[\s(\[])['‘’`]+/g, '$1')
      .replace(/['‘’`]+(?=$|[\s.,;:!?।)\]])/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Split after . ? ! । when a space or the end follows, so "3.5" stays whole.
  // A plain loop rather than a lookbehind regex, which older Safari cannot parse.
  function splitSentences(text) {
    const t = cleanForSpeech(text);
    const out = [];
    let start = 0;
    for (let i = 0; i < t.length; i++) {
      if (!SENTENCE_END.includes(t[i])) continue;
      let j = i + 1;
      while (j < t.length && SENTENCE_END.includes(t[j])) j++; // "?!" or "..."
      if (j === t.length || t[j] === ' ' || t[i] === '।') {
        const s = t.slice(start, j).trim();
        if (s) out.push(s);
        start = j;
      }
      i = j - 1;
    }
    const rest = t.slice(start).trim();
    if (rest) out.push(rest);
    return out;
  }

  // Break a long sentence at commas, semicolons or dashes, then at spaces,
  // into pieces no longer than max (a single huge word is left whole).
  function chunkSentence(sentence, max = MAX_CHUNK) {
    if (sentence.length <= max) return [sentence];
    const parts = sentence.split(/([,;:]\s+|\s+[—–-]\s+)/);
    const pieces = [];
    for (let i = 0; i < parts.length; i += 2) pieces.push((parts[i] + (parts[i + 1] || '')).trim());
    const out = [];
    let cur = '';
    const add = (p) => {
      if (!p) return;
      if (!cur) cur = p;
      else if (cur.length + 1 + p.length <= max) cur += ' ' + p;
      else { out.push(cur); cur = p; }
    };
    for (const p of pieces) {
      if (p.length <= max) add(p);
      else p.split(' ').forEach(add);
    }
    if (cur) out.push(cur);
    return out;
  }

  // [{text, pause}]: what to say and how long to wait after it, in ms.
  // About 180 ms between sentences, a short breath inside a long one.
  function speechPlan(text, pauseMs = 180) {
    const plan = [];
    for (const s of splitSentences(text)) {
      const pieces = chunkSentence(s);
      pieces.forEach((p, k) => plan.push({ text: p, pause: k === pieces.length - 1 ? pauseMs : 60 }));
    }
    if (plan.length) plan[plan.length - 1].pause = 0;
    return plan;
  }

  const Core = { groupFor, scoreVoice, rankVoices, cleanForSpeech, splitSentences, chunkSentence, speechPlan, MAX_CHUNK };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  if (typeof window === 'undefined') return; // Node tests: helpers only

  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const SILENCE_MS = 10000;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const PREF_KEY = 'bb_voice_'; // + 'hi' or 'en'

  const Voice = {
    canListen: !!Rec,
    canSpeak: 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function',
    muted: false,
    groupFor,
    core: Core,
    lastVoiceName: '',
    _rec: null,
    _voices: [],
    _voiceSig: '',
    _listeners: [],
    _ready: Promise.resolve(),
    _gen: 0,          // bumped on every speak / stop, so an old sentence loop knows to quit
    _utter: null,
    _endChunk: null,

    init() {
      if (!this.canSpeak) return;
      const synth = window.speechSynthesis;
      // Chrome returns [] on the first call and fills the list later (voiceschanged);
      // some builds never fire that event, so also poll for a few seconds.
      const load = () => {
        let list = [];
        try { list = synth.getVoices() || []; } catch (e) { /* ignore */ }
        const sig = Array.from(list).map((v) => v.voiceURI + '|' + v.lang).join(',');
        if (list.length && sig !== this._voiceSig) {
          this._voiceSig = sig;
          this._voices = Array.from(list);
          this._listeners.slice().forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
        }
        return list.length > 0;
      };
      if (synth.addEventListener) synth.addEventListener('voiceschanged', load);
      else synth.onvoiceschanged = load;
      if (!load()) {
        let tries = 0;
        const poll = setInterval(() => { if (load() || ++tries >= 20) clearInterval(poll); }, 250);
      }
      this._ready = new Promise((resolve) => {
        if (this._voices.length) return resolve();
        const off = this.onVoices(() => { off(); resolve(); });
        setTimeout(() => { off(); resolve(); }, 1500); // speak with the default voice rather than wait forever
      });
    },

    // Call fn whenever the voice list changes. Returns an unsubscribe function.
    onVoices(fn) {
      this._listeners.push(fn);
      return () => { this._listeners = this._listeners.filter((f) => f !== fn); };
    },

    getPreferred(group) {
      try { return localStorage.getItem(PREF_KEY + group) || ''; } catch (e) { return ''; }
    },
    setPreferred(group, voiceURI) {
      try {
        if (voiceURI) localStorage.setItem(PREF_KEY + group, voiceURI);
        else localStorage.removeItem(PREF_KEY + group);
      } catch (e) { /* storage blocked: the choice lasts for this page only */ }
    },

    // Voices for the picker, best first: Hindi and English voices only (a Mac
    // lists over 100 in other languages), without the novelty voices.
    listVoices(lang) {
      return rankVoices(this._voices, lang).filter(({ score }) => score > -100);
    },

    // The teacher's saved choice for this register if that voice still exists,
    // else the best-scoring voice. null = let the browser choose from u.lang.
    pickVoice(lang) {
      const pref = this.getPreferred(groupFor(lang));
      if (pref) {
        const v = this._voices.find((x) => x.voiceURI === pref || x.name === pref);
        if (v) return v;
      }
      const best = rankVoices(this._voices, lang)[0];
      return best && best.score > -100 ? best.voice : null;
    },

    // Speak sentence by sentence with short pauses. Resolves when finished, when
    // stopped, or on safety timers if the browser never fires onend.
    async speak(text, lang) {
      const gen = ++this._gen;
      const fallbackMs = Math.min(9000, 900 + String(text || '').length * 45);
      if (!this.canSpeak || this.muted) return wait(this.muted ? 300 : fallbackMs);
      try {
        const synth = window.speechSynthesis;
        const wasBusy = synth.speaking || synth.pending;
        this._stopCurrent();
        if (wasBusy) await wait(60); // Chrome can drop an utterance queued right after cancel()
        await this._ready;
        if (gen !== this._gen) return;
        const voice = this.pickVoice(lang);
        this.lastVoiceName = voice ? voice.name : '';
        const en = groupFor(lang) === 'en';
        const rate = en ? 1.0 : 0.95;
        for (const step of speechPlan(text)) {
          if (gen !== this._gen || this.muted) return;
          await this._sayOne(step.text, voice, en ? 'en-IN' : 'hi-IN', rate);
          if (step.pause && gen === this._gen) await wait(step.pause);
        }
      } catch (e) {
        if (gen === this._gen) await wait(fallbackMs);
      }
    },

    _sayOne(chunk, voice, fallbackLang, rate) {
      return new Promise((resolve) => {
        const synth = window.speechSynthesis;
        const u = new SpeechSynthesisUtterance(chunk);
        if (voice) { u.voice = voice; u.lang = voice.lang; } else { u.lang = fallbackLang; }
        u.rate = rate;
        u.pitch = 1.0;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(safety);
          if (this._utter === u) { this._utter = null; this._endChunk = null; }
          resolve();
        };
        u.onend = finish;
        u.onerror = finish;
        // Some Chrome builds never fire onend: safety timer, sized for this chunk.
        const safety = setTimeout(finish, (2000 + chunk.length * 80) / rate);
        this._utter = u; // keep a reference: Chrome can garbage-collect it and skip onend
        this._endChunk = finish;
        if (synth.paused) synth.resume();
        synth.speak(u);
      });
    },

    _stopCurrent() {
      const end = this._endChunk;
      this._utter = null;
      this._endChunk = null;
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
      if (end) end();
    },

    stopSpeaking() {
      this._gen++;
      if (this.canSpeak) this._stopCurrent();
    },

    // Listen once. Resolves with {text, confidence, latencyMs} or {event:'silence'}
    // or {event:'error', error}. Handles Chrome ending early on short pauses by
    // restarting until SILENCE_MS has passed with no speech.
    listen({ lang = 'hi-IN', onInterim, manual = false } = {}) {
      return new Promise((resolve) => {
        if (!Rec) return resolve({ event: 'error', error: 'not-supported' });
        const started = performance.now();
        let firstSpeechAt = null;
        let finalText = '';
        let confidence = 0;
        let settled = false;
        let stoppedByUser = false;

        const settle = (val) => {
          if (settled) return;
          settled = true;
          clearTimeout(silenceTimer);
          try { rec.onend = null; rec.abort(); } catch (e) { /* ignore */ }
          if (this._rec === rec) this._rec = null;
          if (this._settle === settle) this._settle = null;
          resolve(val);
        };

        const rec = new Rec();
        this._rec = rec;
        this._settle = settle;
        rec.lang = lang;
        rec.interimResults = true;
        rec.continuous = manual; // push-to-talk keeps listening until released
        rec.maxAlternatives = 1;

        const silenceTimer = manual ? null : setTimeout(() => {
          if (!firstSpeechAt) settle({ event: 'silence' });
        }, SILENCE_MS);

        rec.onspeechstart = () => { if (!firstSpeechAt) firstSpeechAt = performance.now(); };
        rec.onresult = (ev) => {
          if (!firstSpeechAt) firstSpeechAt = performance.now();
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const r = ev.results[i];
            if (r.isFinal) {
              finalText += (finalText ? ' ' : '') + r[0].transcript.trim();
              confidence = r[0].confidence || confidence;
            } else {
              interim += r[0].transcript;
            }
          }
          if (onInterim) onInterim((finalText + ' ' + interim).trim());
          if (!manual && finalText) {
            settle({ text: finalText, confidence: confidence || 1, latencyMs: Math.round(firstSpeechAt - started) });
          }
        };
        rec.onerror = (ev) => {
          if (ev.error === 'no-speech' || ev.error === 'aborted') return; // handled by onend / timers
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') return settle({ event: 'error', error: 'mic-denied' });
          if (ev.error === 'network') return settle({ event: 'error', error: 'network' });
          settle({ event: 'error', error: ev.error });
        };
        rec.onend = () => {
          if (settled) return;
          if (finalText) {
            return settle({ text: finalText, confidence: confidence || 1, latencyMs: Math.round((firstSpeechAt || performance.now()) - started) });
          }
          if (manual && stoppedByUser) return settle({ event: 'silence' });
          if (performance.now() - started < SILENCE_MS || manual) {
            try { rec.start(); } catch (e) { settle({ event: 'silence' }); }
          } else {
            settle({ event: 'silence' });
          }
        };
        rec.stopManual = () => { stoppedByUser = true; try { rec.stop(); } catch (e) { /* ignore */ } };
        try { rec.start(); } catch (e) { settle({ event: 'error', error: 'start-failed' }); }
      });
    },

    // For push-to-talk: user released the button.
    release() { if (this._rec && this._rec.stopManual) this._rec.stopManual(); },
    // Stop listening and resolve the pending listen() as cancelled, so its
    // silence timer can never fire after the student switched to typing.
    cancel() {
      const settle = this._settle;
      this._settle = null;
      if (settle) settle({ event: 'cancelled' });
      if (this._rec) { try { this._rec.onend = null; this._rec.abort(); } catch (e) { /* ignore */ } this._rec = null; }
    },

    // Two-second ambient noise check. Returns {noisy, db} or {error}.
    async noiseCheck(onLevel) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return { noisy: false, db: null, error: 'no-media' };
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } });
      } catch (e) {
        return { noisy: false, db: null, error: 'mic-denied' };
      }
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      const samples = [];
      const t0 = performance.now();
      await new Promise((res) => {
        const tick = () => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          const db = 20 * Math.log10(rms || 1e-8);
          samples.push(db);
          if (onLevel) onLevel(Math.max(0, Math.min(1, (db + 70) / 60)));
          if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res();
        };
        tick();
      });
      stream.getTracks().forEach((t) => t.stop());
      ctx.close();
      samples.sort((a, b) => a - b);
      const median = samples[Math.floor(samples.length / 2)];
      // About -32 dBFS on a tablet mic is a loud classroom (~70 dB SPL).
      let threshold = -32;
      try { threshold = Number(localStorage.getItem('bb_noise_db') || -32); } catch (e) { /* storage blocked */ }
      return { noisy: median > threshold, db: Math.round(median) };
    }
  };

  Voice.init();
  window.Voice = Voice;
})();
