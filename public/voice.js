/* Bolkar Batao – browser voice layer.
 * Speech-to-text: Web Speech API (Chrome / Edge / Android). Text-to-speech:
 * speechSynthesis. Both are built into the browser and need no API key.
 * Audio never leaves the browser through our server; only text is sent.
 */
(function () {
  'use strict';

  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const SILENCE_MS = 10000;

  const Voice = {
    canListen: !!Rec,
    canSpeak: 'speechSynthesis' in window,
    muted: false,
    _rec: null,
    _voices: [],

    init() {
      if (!this.canSpeak) return;
      const load = () => { this._voices = window.speechSynthesis.getVoices(); };
      load();
      window.speechSynthesis.onvoiceschanged = load;
    },

    // Pick an Indian voice for the register: en-IN for English, hi-IN for Hindi / Hinglish.
    pickVoice(lang) {
      const want = lang === 'en' ? ['en-IN', 'en-GB', 'en'] : ['hi-IN', 'en-IN', 'hi'];
      for (const w of want) {
        const v = this._voices.find((x) => x.lang && x.lang.toLowerCase().startsWith(w.toLowerCase()));
        if (v) return v;
      }
      return null;
    },

    speak(text, lang) {
      return new Promise((resolve) => {
        const fallbackMs = Math.min(9000, 900 + text.length * 45);
        if (!this.canSpeak || this.muted) return setTimeout(resolve, this.muted ? 300 : fallbackMs);
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          const v = this.pickVoice(lang);
          if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = lang === 'en' ? 'en-IN' : 'hi-IN'; }
          u.rate = 0.95;
          u.pitch = 1.05;
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          u.onend = finish;
          u.onerror = finish;
          // Some Chrome builds never fire onend for long text: safety timer.
          setTimeout(finish, fallbackMs + 4000);
          window.speechSynthesis.speak(u);
        } catch (e) { setTimeout(resolve, fallbackMs); }
      });
    },

    stopSpeaking() { if (this.canSpeak) window.speechSynthesis.cancel(); },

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
