# Bolkar Batao · बोलकर बताओ

**A 3-minute voice viva that shows whether a student really understood their homework, in Hindi, English or Hinglish.**

AI can now write any homework, so a correct written answer no longer tells a teacher what a child knows.
Bolkar Batao has a short spoken conversation with each student about **their own submitted answers**, and gives
the teacher a one-line verdict per student plus a class-wide "where are we stuck" view.

Theme: **Inclusive education**. Built for Indian classrooms: noisy rooms, regional accents, code-mixed speech, shared tablets.

---

## Run it (one command)

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env` file and no API keys are needed. A demo class (Class 8-B, Photosynthesis) loads on first start.

Without Docker (Node 18+, no `npm install` needed):

```bash
npm start          # http://localhost:3000
npm test           # 18 engine tests
```

> **Voice needs Chrome or Edge** (desktop or Android). Speech recognition and speech output are built into the browser, so they need no key.
> Use `http://localhost:3000` or HTTPS; browsers only allow the microphone on secure origins.
> In other browsers the app falls back to typed answers.

---

## Try it in 2 minutes

1. **Start viva** → *Photosynthesis – homework 3* → say **"roll number twelve"** (or tap *Aarav Shah*).
2. The AI quotes Aarav's weakest written answer ("Because of chloroplast") and asks him to explain it. Answer in Hindi, English or a mix:
   *"chloroplast mein green colour hota hai"* → you get **one hint**, never the answer.
3. It plants a wrong statement ("plants give out oxygen at night too, right?"). Push back: *"nahi, raat ko sunlight nahi hoti"*.
4. **Teach-back**: the AI plays a confused classmate. Explain it simply.
5. Open **Teacher → Class 8-B → Report**: level (Clear / Partial / Not yet), one strength, one gap, flags, a concept heatmap,
   a full transcript, a parent message in English or Hindi, and CSV export.

Create your own class and homework from the Teacher screen. Everything (questions, hints, misconceptions, accepted spellings) comes
from what the teacher enters; nothing is tied to the demo subject.

---

## How the viva works

| Step | What happens |
|---|---|
| Identify | Student says their name or roll number ("twelve", "बारह", "roll 12"), matched to the roster. Ambiguous names show buttons. |
| Noise check | 2 seconds of silent listening. A loud room switches to **push-to-talk**. |
| Own work | Starts with the student's **weakest written answer** and quotes it back. |
| Follow-up | Right → one step deeper. Wrong/partial → **one hint**, never the answer. |
| Misconception | One plausible wrong statement. Logs whether the student pushes back. Never corrects them aloud. |
| Teach-back | AI plays a confused classmate ("explain it like I'm in class 5"), then asks one confused follow-up. |
| Close | Warm close, **no score shown to the student**. Hard stop at the time limit + 30 s. |

### When things go wrong

| Situation | What the app does |
|---|---|
| Noisy room | Push-to-talk. After 2 unclear attempts, offers typing and flags "noise fallback". |
| Accents / mispronunciation | Grades meaning, not pronunciation: phonetic folding (*fotosynthesis = photosynthesis*, *klorofil = chlorophyll*), edit distance, teacher-listed variants. |
| Mixed languages | Detects English / Hindi / Hinglish **on every answer** and replies in the same mix. Never asks the student to switch. |
| Hindi speech engine writes English words in Devanagari | Transliterates Devanagari → Latin before matching (*क्लोरोफिल → klorofil*). |
| Misheard key term | If confidence is medium (0.5–0.75) and the match is fuzzy, asks once with two tap buttons. |
| Silence | 10 s → reassurance + offer a hint; again → gives the hint; again → moves on. "Pata nahi" is accepted kindly. |
| Off-topic | Redirects once with light humour. |
| Answer sounds read out (long delay, 40+ words, no fillers, above-grade term) | Asks what that exact term means in simple words; flags **"Check in person"**. Never accuses. |
| Mic blocked / speech service down / network drop | Typed answers, autosave, retry. |

---

## Architecture

```
public/            Browser app (vanilla JS, no build step)
  voice.js         Web Speech API wrapper: listen (silence, push-to-talk), speak, noise check
  app.js           Teacher screens, viva session, reports
server.js          Zero-dependency Node HTTP server + REST API
src/text.js        Normalisation, phonetic folding, Devanagari transliteration, language + stance detection
src/grading.js     Rule-based grading against teacher key concepts, weakest-first ordering, read-aloud signal, levels
src/viva.js        Viva state machine (greeting → own work → follow-up → misconception → teach-back → close)
src/phrases.js     Everything the AI says, in English / Hinglish / Hindi
src/reports.js     Class report, concept heatmap, re-teach suggestions, parent messages, CSV
src/llm.js         Optional AI assist (Anthropic or OpenAI). Off unless a key is set.
src/store.js       JSON-file store (data/db.json, a Docker volume)
test/              Node built-in test runner, no dependencies
```

**Dependencies and fallbacks**

| Part | Default (no key, free) | If it gets costly or stops working |
|---|---|---|
| Speech-to-text | Browser Web Speech API (`hi-IN`, `en-IN`) | Typed answers always work; full version swaps in an Indic ASR (Bhashini / IndicConformer, self-hostable) |
| Text-to-speech | Browser `speechSynthesis` | Captions are always on screen; "Voice: off" mode |
| Grading | Built-in rule engine | AI assist is optional; any AI error or timeout falls back to the rule engine |
| Storage | Local JSON file | Swap for Postgres without touching viva logic |

## Optional AI assist

Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`. Then the **Suggest** button drafts key concepts,
a misconception and a hint for each question, and spoken answers get a model second opinion. Without a key, **Suggest** shows
"AI key not set" and fills key words from the model answer instead.

## Privacy

Students are minors. Audio is processed in the browser and **never sent to or stored on our server**; only the text transcript is
saved for the teacher. (Chrome's speech recognition itself is provided by the browser vendor.) Teachers can delete a class at any time.

## Roadmap to the finale

Photo upload with handwriting OCR, self-hosted Indic speech models for offline/low-bandwidth schools, school logins, more Indian languages
(Gujarati, Marathi, Tamil, Bengali), a WhatsApp parent channel, and a pilot study comparing viva levels with supervised test scores.

## License

MIT
