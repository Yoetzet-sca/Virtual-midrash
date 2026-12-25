// The AI step: transcribe classes and write a summary, subjects and questions for each, for search.
//
//   1. Reads the class list (public/data/app.json — run `npm run data` first).
//   2. For classes not done yet: downloads the audio to this machine only for the moment it takes to
//      shrink it, sends it to DeepInfra (or Groq, when no DeepInfra key is set) for a Whisper transcript, then sends the transcript text to Gemini.
//   3. Saves what the site publishes in content/ai/<id>.json (summary, subjects, questions, search words).
//      The full transcripts go to ai-transcripts/ (kept in the job's private cache, not in the repository).
//
// It stops cleanly when a service says "slow down" (rate limit); the next run carries on from there.
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { searchTerms, parseModelJson, summaryPrompt, timedTranscript, parseTimedTranscript, unsupported, titleNames, checkPrompt, parseCheck, KNOWN_NAMES } from './lib/ai-text.mjs';
import { weekInfo } from './lib/calendar.mjs';
import { samePerson } from './lib/youtube.mjs';

const VERSION = 6; // 6: a part title the checker rejects is dropped; only the summary's own statements can hide a summary
// was 5: // 5: every summary passes a separate meaning check against the transcript, or is not shown
// was 4: // 4: only what the teacher said (checked against the transcript), and the summary names the teacher
// was 3: // 3: the community's own names for books and people (Bereshit, not Genesis)
// was 2: // 2 adds the topic and the parts of the class; older files are redone from the saved transcript

const run = promisify(execFile);
const root = new URL('..', import.meta.url);
const GROQ = process.env.GROQ_API_KEY, GEMINI = process.env.GEMINI_API_KEY, DEEPINFRA = process.env.DEEPINFRA_API_KEY;
// Transcription: DeepInfra when its key is set (paid by the minute, no hourly allowance), otherwise Groq's free tier.
// Both run the same Whisper model, so the transcripts are the same kind either way.
const FAST = !!DEEPINFRA;
const MAX_CLASSES = Number(process.env.AI_MAX_CLASSES || 20);
// Trying out a cheaper way of working (see .github/workflows/ai-test.yml). AI_WRITE_THINKING: how much the writer "thinks"
// before answering (low, medium, high). AI_CHECK_LITE=1: the meaning check goes to a Lite model. AI_DRY=1: nothing is
// saved. AI_REFEREE=1: every finished summary is also judged by the usual full-strength checker, for comparison.
const WRITE_THINKING = process.env.AI_WRITE_THINKING || '', CHECK_LITE = process.env.AI_CHECK_LITE === '1', DRY = process.env.AI_DRY === '1', REFEREE = process.env.AI_REFEREE === '1';
const used = {}; // tokens by role and model
// Half price. Google runs the same model for half the cost when the answer may take minutes instead of seconds ("flex").
// AI_FLEX=1 asks for that. AI_RUSH_SINCE=2026-11-24 is the exception: classes dated on or after that day are done first
// and at the full-price, quick service, so the newest classes get their summaries right away.
const FLEX = process.env.AI_FLEX === '1', RUSH_SINCE = /^\d{4}-\d\d-\d\d$/.test(process.env.AI_RUSH_SINCE || '') ? process.env.AI_RUSH_SINCE : '';
const rushed = (c) => !!RUSH_SINCE && (c.date || '').slice(0, 10) >= RUSH_SINCE;
const lane = new AsyncLocalStorage(); // which service the class being worked on right now goes to
// A run has two hours on GitHub and saves its work at the end, so it must end by itself well before that: no new class
// is started after AI_WALL_MINUTES, and a class still waiting on Gemini twenty minutes later is left for the next run
// (its transcript is kept, so nothing is paid for twice).
const START = Date.now(), WALL = Number(process.env.AI_WALL_MINUTES || 75);
const ranFor = () => (Date.now() - START) / 60000;
class OutOfTime extends Error {}
class TooShort extends Error {} // a video with next to no speech: no further model is asked
class Busy extends Error {} // the half-price service had no room for this one request
let warnedTier = false;
const tally = (role, model, u = {}) => { const k = `${role} · ${model}`; const t = used[k] || (used[k] = { calls: 0, input: 0, output: 0, thinking: 0 }); t.calls++; t.input += u.promptTokenCount || 0; t.output += u.candidatesTokenCount || 0; t.thinking += u.thoughtsTokenCount || 0; };
const MAX_MINUTES = Number(process.env.AI_MAX_MINUTES || (FAST ? 6000 : 600));
const ONLY_UNDER_MIN = Number(process.env.AI_ONLY_UNDER_MINUTES || 75);
const TOTAL_CAP = Number(process.env.AI_TOTAL_CAP || 0); // stop once this many classes have summaries in all (0 = no cap)
console.log(`Keys present — DeepInfra: ${DEEPINFRA ? 'yes' : 'no'}, Groq: ${GROQ ? 'yes' : 'no'}, Gemini: ${GEMINI ? 'yes' : 'NO'}. Transcribing with ${FAST ? 'DeepInfra' : 'Groq'}.`);
if (!(GROQ || DEEPINFRA) || !GEMINI) { console.error('GEMINI_API_KEY and one of DEEPINFRA_API_KEY or GROQ_API_KEY must be set as repository secrets.'); process.exit(1); }

const data = JSON.parse(await readFile(new URL('public/data/app.json', root), 'utf8'));
const settings = JSON.parse(await readFile(new URL('content/settings.json', root), 'utf8'));
await mkdir(new URL('content/ai/', root), { recursive: true });
await mkdir(new URL('ai-transcripts/', root), { recursive: true });
await mkdir(new URL('.ai-tmp/', root), { recursive: true });
const teacherName = (id) => data.teachers.find((t) => t.id === id)?.name || id;
const aiFile = (c) => new URL(`content/ai/${c.sid}.json`, root);
// Videos filed under the SCA itself (no teacher matched) are redone once more so the summary names the speaker, not the organization.
const need = (c) => (c.teacherId === 'sca' ? VERSION + 2 : VERSION);
// Who is teaching: the teacher the class is filed under, or for an SCA-channel video the name the video itself gives.
// A show's own episodes (its hosts, or a guest who is not one of our teachers) have no teacher to name.
const isShow = (id) => !!data.teachers.find((t) => t.id === id)?.show;
// A class given by two teachers together names neither in its summary: the recording does not say who is speaking when.
const speakerOf = (c, tx) => (c.teacherId === 'sca' ? tx.speaker || '' : isShow(c.teacherId) || c.also?.length ? '' : teacherName(c.teacherId));
// A series with several presenters (Minhag of the Week): the video step's guess at which of them is speaking was wrong
// about half the time when checked against the old site's records, so it is never used. The presenter comes from the
// old site or from staff; until then the class stays under the SCA and its summary names no one.
const seriesOf = (c) => (settings.videoSeries || []).find((s) => c.title.toLowerCase().includes(s.titleHas.toLowerCase()));
const presenter = (c, name) => (seriesOf(c) ? '' : name || '');
// A summary that failed its check is hidden in the app. It gets one more try (most of the old failures were written
// under earlier instructions; the transcript is kept, so the second try costs only the writing). `tries` records it,
// so a class that fails twice is left alone for good.
const triesOf = (c) => { try { const f = JSON.parse(readFileSync(aiFile(c), 'utf8')); return f.tries || 1; } catch { return 0; } };
const upToDate = (c) => { try { const f = JSON.parse(readFileSync(aiFile(c), 'utf8')); if (f.quality === 'poor' && (f.tries || 1) < 2) return false; return (f.v || 1) >= need(c) && (f.speaker || '') === presenter(c, f.speaker); } catch { return false; } };
const txFile = (c) => new URL(`ai-transcripts/${c.sid}.json`, root);

// Take turns between teachers, newest first, so a small run covers a mix.
const todo = data.classes.filter((c) => c.kind === 'audio' && !c.film && c.sid && c.audioUrl && !upToDate(c) && c.durationSec > 120 && c.durationSec <= ONLY_UNDER_MIN * 60);
const todoAll = data.classes.filter((c) => c.kind === 'audio' && !c.film && c.sid && c.audioUrl && c.durationSec > 120 && c.durationSec <= ONLY_UNDER_MIN * 60).length;
// The order classes are done in. The free transcription allowance is small next to the whole archive, so it goes first
// to what people are about to look for:
//   0. classes already transcribed on an earlier run (only the summary is left to write)
//   1. this week's and next week's perasha, from any year
//   2. a holiday coming in the next six weeks
//   3. everything else
// and within each group, newest first, taking turns between teachers.
const nyDay = (plus = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + plus * 86400000));
const soon = [];
try {
  const a = weekInfo(nyDay(0)), b = weekInfo(nyDay(7));
  for (const p of [a.perasha, b.perasha]) for (const name of p?.search || []) soon.push({ name, tier: 1 });
  if (a.holiday && (new Date(a.holiday.date) - Date.now()) / 86400000 <= 42) soon.push({ name: a.holiday.name, tier: 2 });
  console.log(`Doing first: classes on ${soon.map((s) => s.name).join(', ') || 'nothing in particular'}.`);
} catch (e) { console.log(`(could not read the calendar, so going newest first: ${e.message})`); }
const tierOf = (c) => (rushed(c) ? -1 : existsSync(txFile(c)) ? 0 : soon.find((s) => titleNames(c.title, s.name))?.tier ?? 3);
// The order of the whole catch-up, when the SCA has set one (AI_AUDIO_FIRST_SINCE and AI_VIDEO_SINCE, as dates):
//   1. audio classes from that first date on;  2. videos from the video date on;  3. the older audio classes.
// Videos older than the video date wait until that date is changed. A stage is finished for a run once everything in
// it has been tried in that run, so a few classes that keep failing cannot hold up the next stage for ever.
const DATE = /^\d{4}-\d\d-\d\d$/;
const AUDIO_FIRST = DATE.test(process.env.AI_AUDIO_FIRST_SINCE || '') ? process.env.AI_AUDIO_FIRST_SINCE : '';
const VIDEO_SINCE = DATE.test(process.env.AI_VIDEO_SINCE || '') ? process.env.AI_VIDEO_SINCE : '';
const firstStage = (c) => !AUDIO_FIRST || rushed(c) || (c.date || '').slice(0, 10) >= AUDIO_FIRST;
let queue = [];
const later = []; // stage 3
for (const tier of [-1, 0, 1, 2, 3]) {
  const byTeacher = new Map();
  for (const c of todo) if (tierOf(c) === tier) { if (!byTeacher.has(c.teacherId)) byTeacher.set(c.teacherId, []); byTeacher.get(c.teacherId).push(c); }
  const size = [...byTeacher.values()].reduce((n, l) => n + l.length, 0);
  if (tier === -1 && size) console.log(`  ${size} waiting classes are from ${RUSH_SINCE} or later: first, at the quick full-price service.`);
  if (tier > 0 && tier < 3 && size) console.log(`  ${size} waiting classes match ${tier === 1 ? 'the perasha' : 'the holiday'}.`);
  for (let i = 0, added = 0; added < size; i++) for (const list of byTeacher.values()) if (list[i]) { (firstStage(list[i]) ? queue : later).push(list[i]); added++; }
}
console.log(`${todo.length} classes waiting; this run will try up to ${MAX_CLASSES} (or ${MAX_MINUTES} minutes of audio).`);
if (AUDIO_FIRST) console.log(`  Order: ${queue.length} audio classes from ${AUDIO_FIRST} on come first; then videos${VIDEO_SINCE ? ' from ' + VIDEO_SINCE + ' on' : ''}; then the ${later.length} older audio classes.`);

class SlowDown extends Error {}
// A spoken class runs well over a hundred words a minute. A transcript with fewer than forty a minute for a class of
// three minutes or more has been cut short, and nothing is written from it.
const tooShort = (c, tx) => c.durationSec >= 180 && tx.text.split(/\s+/).filter(Boolean).length < (c.durationSec / 60) * 40;

async function transcribe(c) {
  const src = new URL(`.ai-tmp/${c.sid}.src`, root), small = new URL(`.ai-tmp/${c.sid}.mp3`, root);
  const res = await fetch(c.audioUrl, { signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`audio download ${res.status}`);
  await writeFile(src, Buffer.from(await res.arrayBuffer()));
  // Speech only needs a small file: mono, 16 kHz. Keeps every class under the service's 25 MB limit.
  const kbps = Math.max(12, Math.min(24, Math.floor((23 * 8 * 1024) / Math.max(60, c.durationSec))));
  await run('ffmpeg', ['-v', 'error', '-y', '-i', src.pathname, '-ac', '1', '-ar', '16000', '-b:a', `${kbps}k`, small.pathname]);
  const bytes = (await stat(small)).size;
  const hint = 'A Torah class from the Sephardic community of Brooklyn. Words that may come up: Parasha, Halakha, Gemara, Mishna, Rashi, Rambam, Shulhan Arukh, Berakhot, Shabbat, Bava Batra, Arakhin, Tosafot, pasuk, Hashem, misvah, tefillah, Hakhamim.';
  const shape = (j) => ({ text: j.text || '', language: j.language || '', sentMb: +(bytes / 1048576).toFixed(1), by: FAST ? 'deepinfra' : 'groq', v: 2, segments: (j.segments || []).map((s) => ({ start: +Number(s.start).toFixed(1), end: +Number(s.end).toFixed(1), text: String(s.text || '').trim() })) });
  if (FAST) {
    const f = new FormData();
    f.append('audio', new Blob([await readFile(small)], { type: 'audio/mpeg' }), 'class.mp3');
    // No list of expected words is sent to DeepInfra. Tried on real classes, sending one made it drop about two thirds of
    // what was said (2,600 words back from a class of 7,000); without it the whole class comes back.
    f.append('temperature', '0');
    const r = await fetch(`https://api.deepinfra.com/v1/inference/${process.env.DEEPINFRA_MODEL || 'openai/whisper-large-v3-turbo'}`, { method: 'POST', headers: { authorization: `bearer ${DEEPINFRA}` }, body: f, signal: AbortSignal.timeout(600000) });
    await rm(src, { force: true }); await rm(small, { force: true });
    if (r.status === 429) throw new SlowDown(`Transcription rate limit: ${(await r.text()).slice(0, 200)}`);
    if (r.status === 401 || r.status === 402 || r.status === 403) throw new SlowDown(`Transcription account problem (${r.status}): ${(await r.text()).slice(0, 200)}`);
    if (!r.ok) throw new Error(`DeepInfra ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const out = shape(await r.json());
    // A long class that comes back nearly empty is a failed job, not a quiet class.
    if (tooShort(c, out)) throw new Error(`DeepInfra returned only ${out.text.split(/\s+/).length} words for a ${Math.round(c.durationSec / 60)}-minute class`);
    return out;
  }
  const form = new FormData();
  form.append('file', new Blob([await readFile(small)], { type: 'audio/mpeg' }), 'class.mp3');
  form.append('model', process.env.GROQ_MODEL || 'whisper-large-v3-turbo');
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  form.append('prompt', 'A Torah class from the Sephardic community of Brooklyn. Words that may come up: Parasha, Halakha, Gemara, Mishna, Rashi, Rambam, Shulhan Arukh, Berakhot, Shabbat, Bava Batra, Arakhin, Tosafot, pasuk, Hashem, misvah, tefillah, Hakhamim.');
  const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${GROQ}` }, body: form, signal: AbortSignal.timeout(300000) });
  await rm(src, { force: true }); await rm(small, { force: true });
  if (r.status === 429) throw new SlowDown(`Groq rate limit: ${(await r.text()).slice(0, 200)}`);
  if (!r.ok) throw new Error(`Groq ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return { text: j.text || '', language: j.language || '', sentMb: +(bytes / 1048576).toFixed(1), segments: (j.segments || []).map((s) => ({ start: +s.start.toFixed(1), end: +s.end.toFixed(1), text: s.text.trim() })) };
}

// Gemini model names change often, so ask the service what it offers and prefer the newest "flash" text model.
let models = null;
async function geminiModels() {
  if (process.env.GEMINI_MODEL) return [process.env.GEMINI_MODEL.replace(/^models\//, '')];
  if (models) return models;
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': GEMINI } });
  if (!r.ok) throw new Error(`Gemini model list ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const all = ((await r.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
  const version = (n) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] || 0);
  const plain = all.filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n)).sort((a, b) => version(b) - version(a) || a.length - b.length);
  const rest = all.filter((n) => /flash/.test(n) && !/(tts|image|live|audio|embedding|thinking)/.test(n) && !plain.includes(n)).sort((a, b) => version(b) - version(a));
  models = [...plain, ...rest].slice(0, 6);
  console.log(`Gemini models to try, in order: ${models.join(', ') || 'none found'}`);
  return models;
}

const drop = (model) => { if (models) models = models.filter((m) => m !== model); };

// Writing a summary, in three steps:
//   1. Ask for it. Check every meaningful word against the transcript; if it used words the teacher never said,
//      ask once more naming those words, and keep the attempt with fewer of them. (This keeps it in the teacher's terms.)
//   2. A separate request checks the meaning: does the transcript support every statement? (A different model, if there is one.)
//   3. If the checker lists anything, the summary is rewritten once with that list and checked again. If it still fails,
//      it is saved as not fit to show, and the app shows no summary for that class.
async function summarize(c, tx) {
  const shown = (ai) => [ai.summary, ...ai.chapters.map((x) => x.title)].join(' ');
  const allowed = `${c.title} ${teacherName(c.teacherId)} ${tx.speaker || ''} ${KNOWN_NAMES.join(' ')}`;
  const words = (ai) => { ai.unsupported = unsupported(shown(ai), tx.text, allowed); return ai; };
  let best = words(await askGemini(c, tx));
  if (best.unsupported.length) {
    console.log(`  (first attempt used words not in the transcript: ${best.unsupported.join(', ')}; asking again)`);
    try { const again = words(await askGemini(c, tx, { redo: best.unsupported.join(', ') })); if (again.unsupported.length < best.unsupported.length) best = again; }
    catch (e) { if (e instanceof SlowDown) throw e; }
  }
  // A part the checker rejects is simply left out. Only the summary's own statements send it back for a rewrite.
  const judge = async (ai) => {
    const { claims, badParts } = await checkMeaning(c, tx, ai);
    const bad = new Set(badParts.map((x) => x.toLowerCase()));
    const kept = ai.chapters.filter((x) => !bad.has(x.title.toLowerCase()));
    if (kept.length < ai.chapters.length) console.log(`  (left out ${ai.chapters.length - kept.length} part(s) the checker did not find in the class: ${badParts.join(' | ').slice(0, 200)})`);
    ai.chapters = kept; ai.claims = claims;
    return ai;
  };
  best = await judge(best);
  if (best.claims.length) {
    console.log(`  (meaning check found ${best.claims.length} unsupported: ${best.claims.join(' / ').slice(0, 300)}; rewriting)`);
    const again = await judge(words(await askGemini(c, tx, { fix: best.claims })));
    if (again.claims.length <= best.claims.length) best = again;
  }
  if (best.claims.length) best.quality = 'poor'; // not shown
  return best;
}

async function checkMeaning(c, tx, ai, { referee = false } = {}) {
  const transcript = (tx.segments?.length ? timedTranscript(tx.segments) : tx.text).slice(0, 140000);
  return gemini([{ text: checkPrompt({ title: c.title, transcript, summary: ai.summary, parts: ai.chapters.map((x) => x.title) }) }], (text) => parseCheck(text), { notFirst: ai.model, lite: CHECK_LITE && !referee, role: referee ? 'referee' : 'check' });
}

// One request to Gemini, trying its models in turn. `accept` turns the reply into the result, or throws to try the next model.
async function gemini(parts, accept, { json = true, seconds = 90, extra = {}, notFirst = '', lite = false, think = '', role = 'other' } = {}) {
  const flex = !!lane.getStore()?.flex;
  if (flex) { seconds = 600; role += ' (half price)'; }
  const body = { ...(flex ? { service_tier: 'flex' } : {}), contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, ...(json ? { responseMimeType: 'application/json' } : {}), ...(think ? { thinkingConfig: { thinkingLevel: think } } : {}), ...extra } };
  let last = 'no model available';
  // Who is asked. The writer, the checker and the transcriber are full-strength models only, newest first, and never more
  // than the top three: a Lite model once answered a two-minute clip the others turned down, was then put first in line,
  // and wrote real summaries (15 of them) before this was caught. Lite models are used only when asked for by name.
  const every = [...(await geminiModels())];
  const full = every.filter((m) => !/lite/.test(m)).slice(0, 3);
  const order = lite ? every : (full.length ? full : every);
  if (notFirst && order.length > 1 && order[0] === notFirst) order.push(order.shift()); // a checker should not be the writer when another model is on hand
  if (lite) order.sort((a, b) => /lite/.test(b) - /lite/.test(a)); // the Lite models first, newest first
  for (const model of order) {
    let r;
    // The half-price service answers "busy" (503 or 429) when it has no room, and never falls back to full price by
    // itself: the same model is asked again after a wait, three times, before the class is left for the next run.
    for (let attempt = 0; ; attempt++) {
      const left = (WALL + 22 - ranFor()) * 60;
      if (flex && left < 30) throw new OutOfTime('this run is out of time');
      const wait = flex ? Math.min(seconds, left) : seconds;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': GEMINI, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(wait * 1000) });
      } catch (e) { r = null; }
      if (!flex || attempt >= 3 || (r && r.status !== 503 && r.status !== 429)) break;
      await new Promise((ok) => setTimeout(ok, [20, 60, 150][attempt] * 1000));
    }
    if (!r) { last = `${model}: no answer in ${seconds} seconds`; console.log(`  (${last}${flex ? '' : '; trying the next model'})`); if (flex) throw new Busy(`the half-price service did not answer (${last})`); continue; } // one slow answer is not a reason to give up on the best model for the rest of the run
    if (flex && (r.status === 503 || r.status === 429)) throw new Busy(`the half-price service is busy (${r.status})`);
    if (r.ok) {
      const j = await r.json();
      tally(role, model, j.usageMetadata);
      if (flex && j.usageMetadata?.serviceTier && j.usageMetadata.serviceTier !== 'flex' && !warnedTier) { warnedTier = true; console.log(`  ! Asked for the half-price service but was served "${j.usageMetadata.serviceTier}": this run may be billed at full price.`); }
      const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      try { return accept(text, model); } catch (e) { last = `${model}: ${e.message}`; console.log(`  (${last})`); if (e instanceof TooShort) throw new Error(`Gemini: ${last}`); continue; }
    }
    last = `${model} ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 160)}`;
    console.log(`  (${last})`);
    // The prepaid credit has run out: no model will answer until more is added, so stop here and not class after class.
    if (r.status === 402) throw new SlowDown('Gemini credit is used up. Add credit in Google AI Studio (Billing) and the next run carries on from here.');
    if (r.status === 429 || r.status === 404) drop(model); // no free allowance, or not available: stop asking it this run
  }
  if (/ 429:/.test(last)) throw new SlowDown(`Gemini rate limit: ${last}`);
  throw new Error(`Gemini: ${last}`);
}

const lengthOf = (c, tx) => c.durationSec || (tx.segments?.length ? tx.segments[tx.segments.length - 1].start + 60 : 0);

async function askGemini(c, tx, { redo = '', fix = [] } = {}) {
  const transcript = tx.segments?.length ? timedTranscript(tx.segments) : tx.text;
  const secs = lengthOf(c, tx);
  const prompt = summaryPrompt({ title: c.title, teacher: speakerOf(c, tx), minutes: Math.round(secs / 60), transcript: transcript.slice(0, 140000), redo, fix });
  return gemini([{ text: prompt }], (text, model) => ({ ...parseModelJson(text, secs || Infinity), model }), { think: WRITE_THINKING, role: 'write' });
}

// A YouTube video has no audio file to send for transcription. Gemini is given the public link and writes the transcript
// itself; the summary is then made from that transcript exactly as for audio classes.
async function transcribeVideo(c) {
  // A series with known presenters: the names and their spelling are given, but which one it is must still come from the video.
  const series = seriesOf(c);
  const hint = series ? ' For this video, write "SPEAKER: unknown".' : '';
  const ask = `Transcribe the speech in this video word for word, in the language spoken. Do not summarize, tidy, translate or add anything; write what is said. Begin a new line about every 45 seconds, and start each line with the time in the video in square brackets, like [0:00] or [12:30]. Before the transcript, write one line: "SPEAKER: " followed by the name of the person teaching, but only if the video shows the name in writing (a title card or caption) or the name is said aloud; otherwise write "SPEAKER: unknown". Never work out who it is from how a person looks. ${hint} After that line, reply with the transcript only.`;
  // Sound is what matters here, so the picture is sampled sparsely to keep the request small.
  const parts = [{ fileData: { fileUri: `https://www.youtube.com/watch?v=${c.youtubeId}` }, videoMetadata: { fps: 0.1 } }, { text: ask }];
  let shortTries = 0;
  return gemini(parts, (text) => {
    const segments = parseTimedTranscript(text);
    const words = segments.reduce((n, s) => n + s.text.split(/\s+/).length, 0);
    if (segments.length < 3 || words < 150) { if (++shortTries >= 2) throw new TooShort(`the transcript came back too short (${words} words)`); throw new Error(`the transcript came back too short (${words} words)`); }
    const named = (text.match(/^\s*SPEAKER:\s*(.+)$/m)?.[1] || '').trim();
    const speaker = /^unknown\b|^n\/?a$|^none$/i.test(named) ? '' : named.slice(0, 60);
    return { text: segments.map((s) => s.text).join(' '), language: '', segments, by: 'gemini', speaker };
  }, { json: false, role: 'video transcript', seconds: 420, extra: { mediaResolution: 'MEDIA_RESOLUTION_LOW', maxOutputTokens: 60000 } });
}

const already = todoAll - todo.length;
if (TOTAL_CAP && already >= TOTAL_CAP) { console.log(`Trial cap reached: ${already} classes have summaries (cap ${TOTAL_CAP}). Nothing to do.`); process.exit(0); }
let done = 0, minutes = 0, failed = 0, groqResting = false, stoppedByGemini = false;
// Several classes are worked on at once (AI_PARALLEL, four by default with paid transcription): each waits mostly on
// the services, so this is several times quicker for the same cost. A class is counted when it is started, so the run
// never begins more than its limit.
const PARALLEL = Math.max(1, Number(process.env.AI_PARALLEL || (FLEX ? 18 : FAST ? 4 : 1))); // the half-price service is slow to answer, so more classes wait on it at once
let next = 0, started = 0, stop = false, outOfTime = 0, busy = 0, busyRow = 0;
async function work() {
  while (!stop && next < queue.length) {
    const c = queue[next++];
    await lane.run({ flex: FLEX && !rushed(c) }, async () => {
      started++;
      if (stop || ranFor() >= WALL || started > MAX_CLASSES || minutes >= MAX_MINUTES || (TOTAL_CAP && already + done >= TOTAL_CAP)) { stop = true; return; }
      if (groqResting && !existsSync(txFile(c))) return; // only finish ones already transcribed
      const mins = Math.round(c.durationSec / 60);
      try {
        let tx = existsSync(txFile(c)) ? JSON.parse(await readFile(txFile(c), 'utf8')) : null; // already transcribed on an earlier run
        if (tx && (tooShort(c, tx) || (tx.by === 'deepinfra' && tx.v !== 2))) { await rm(txFile(c), { force: true }); tx = null; } // a cut-short one from before: do it again
        if (!tx) { tx = await transcribe(c); await writeFile(txFile(c), JSON.stringify({ id: c.id, title: c.title, ...tx })); minutes += mins; }
        const ai = await summarize(c, tx);
        if (REFEREE) { try { const ref = await checkMeaning(c, tx, ai, { referee: true }); ai.referee = ref.claims.length ? 'FAILED — ' + ref.claims.join(' / ') : 'passed'; } catch (e) { ai.referee = 'could not run: ' + e.message; } }
        if (!DRY) await writeFile(aiFile(c), JSON.stringify({ v: need(c), tries: triesOf(c) + 1, model: ai.model, id: c.id, title: c.title, topic: ai.topic, chapters: ai.chapters, unsupported: ai.unsupported, claims: ai.claims, summary: ai.summary, subjects: ai.subjects, questions: ai.questions, quality: ai.quality, terms: searchTerms(tx.text).join(' '), words: tx.text.split(/\s+/).length, language: tx.language, made: new Date().toISOString().slice(0, 10), by: `${FAST ? "deepinfra" : "groq"} whisper + ${ai.model}` }, null, 1));
        done++; busyRow = 0;
        console.log(`\n✓ ${teacherName(c.teacherId)} — ${c.title} (${mins} min, ${tx.text.split(/\s+/).length} words${tx.sentMb ? ', sent ' + tx.sentMb + ' MB' : ''}, ${ai.model}${ai.quality === 'poor' ? ', marked POOR' : ''})`);
        console.log(`  Summary: ${ai.summary}`);
        console.log(`  Subjects: ${ai.subjects.join('; ')}`);
        console.log(`  Questions: ${ai.questions.join(' | ')}`);
        console.log(`  Meaning check: ${ai.claims.length ? 'FAILED, summary will not be shown — ' + ai.claims.join(' / ') : 'passed'}`);
        if (ai.referee) console.log(`  Referee (full-strength check of the same summary): ${ai.referee}`);
        console.log(`  Words not found in the transcript: ${ai.unsupported.length ? ai.unsupported.join(', ') : 'none'}`);
        console.log(`  Topic: ${ai.topic || 'none'} (title rules said: ${c.topic || 'none'})`);
        console.log(`  Parts: ${ai.chapters.map((x) => `${Math.floor(x.at / 60)}:${String(x.at % 60).padStart(2, '0')} ${x.title}`).join(' | ')}`);
        console.log(`  Transcript opens: ${tx.text.slice(0, 220).replace(/\s+/g, ' ')}…`);
      } catch (e) {
        if (e instanceof OutOfTime) { stop = true; outOfTime++; return; }
        // Busy is about one request, not the whole service: this class is left for the next run (its transcript is kept)
        // and the others carry on. Only a long streak of them ends the run early.
        if (e instanceof Busy) { busy++; busyRow++; console.log(`\n… ${c.title}: ${e.message}; left for the next run.`); if (busyRow >= 10) { console.log('The half-price service is busy for everything right now; ending this run.'); stop = true; } return; }
        if (e instanceof SlowDown && /^(Groq|Transcription)/.test(e.message) && !groqResting) { groqResting = true; console.log(`\n⏸ Transcription paused — ${e.message}`); return; }
        if (e instanceof SlowDown) { stoppedByGemini = true; console.log(`\n⏸ Stopping for now — ${e.message}`); stop = true; return; }
        failed++;
        console.log(`\n! ${teacherName(c.teacherId)} — ${c.title}: ${e.message}`);
        if (failed >= 6) { console.log('Too many failures; stopping.'); stop = true; }
      }
    });
  }
}
await Promise.all(Array.from({ length: PARALLEL }, work));
const stageOneDone = !stop && next >= queue.length; // everything in the first stage was tried this run
// ---- Videos (YouTube channels marked "aiSummaries" in content/settings.json) --------------------
// Videos are transcribed by Gemini straight from YouTube, one request each. On the half-price service several are
// worked on at once and a run takes many more, so a whole channel's videos do not take weeks.
const MAX_VIDEOS = Number(process.env.AI_MAX_VIDEOS ?? (FLEX ? (started <= 10 ? 120 : 60) : 3)), VIDEO_LANES = FLEX ? 6 : 1; // a run with almost no audio left to do gives its time to videos
// Videos with next to no speech (a montage, a recap with music) cannot be summarized. They are noted once and left
// alone, instead of being sent to every model again on every run.
const noneFile = new URL('content/ai-none.json', root);
const none = existsSync(noneFile) ? JSON.parse(await readFile(noneFile, 'utf8')) : {};
const videos = data.classes.filter((c) => c.kind === 'video' && c.ai && c.youtubeId && c.sid && !upToDate(c) && !none[c.id] && !(c.durationSec > 0 && c.durationSec < 100) && (!VIDEO_SINCE || rushed(c) || (c.date || '').slice(0, 10) >= VIDEO_SINCE)).sort((a, b) => rushed(b) - rushed(a) || (b.date || '').localeCompare(a.date || '')); // the newest first. (Under about a minute and a half there is too little said to summarize.)
let videosDone = 0;
if (videos.length && !stoppedByGemini) console.log(`\n${videos.length} videos waiting; this run will try up to ${MAX_VIDEOS}.`);
let vNext = 0, vStarted = 0, vStop = stoppedByGemini || (!!AUDIO_FIRST && !stageOneDone); // videos wait for the first stage of audio
const videoLane = async () => { while (!vStop && vNext < videos.length) {
  const c = videos[vNext++];
  if (++vStarted > MAX_VIDEOS || ranFor() >= WALL) { vStop = true; break; }
  try {
    let tx = existsSync(txFile(c)) ? JSON.parse(await readFile(txFile(c), 'utf8')) : null;
    if (tx && tx.speaker === undefined) tx = null; // made before the speaker's name was recorded
    if (tx) tx.speaker = presenter(c, tx.speaker);
    if (!tx) { tx = await lane.run({ flex: FLEX && !rushed(c) }, () => transcribeVideo(c)); tx.speaker = presenter(c, tx.speaker); await writeFile(txFile(c), JSON.stringify({ id: c.id, title: c.title, ...tx })); }
    const ai = await lane.run({ flex: FLEX && !rushed(c) }, () => summarize(c, tx));
    await writeFile(aiFile(c), JSON.stringify({ v: need(c), tries: triesOf(c) + 1, model: ai.model, id: c.id, title: c.title, topic: ai.topic, chapters: ai.chapters, unsupported: ai.unsupported, claims: ai.claims, summary: ai.summary, subjects: ai.subjects, questions: ai.questions, quality: ai.quality, terms: searchTerms(tx.text).join(' '), words: tx.text.split(/\s+/).length, language: '', speaker: tx.speaker || '', made: new Date().toISOString().slice(0, 10), by: `gemini (video) + ${ai.model}` }, null, 1));
    videosDone++;
    console.log(`\n✓ VIDEO ${speakerOf(c, tx) || 'speaker not named'} — ${c.title} (about ${Math.round(lengthOf(c, tx) / 60)} min, ${tx.text.split(/\s+/).length} words, ${ai.model}${ai.quality === 'poor' ? ', marked POOR' : ''})`);
    console.log(`  Summary: ${ai.summary}`);
    console.log(`  Meaning check: ${ai.claims.length ? 'FAILED, summary will not be shown — ' + ai.claims.join(' / ') : 'passed'}`);
    console.log(`  Words not found in the transcript: ${ai.unsupported.length ? ai.unsupported.join(', ') : 'none'}`);
    console.log(`  Topic: ${ai.topic || 'none'} (title rules said: ${c.topic || 'none'})`);
    console.log(`  Parts: ${ai.chapters.map((x) => `${Math.floor(x.at / 60)}:${String(x.at % 60).padStart(2, '0')} ${x.title}`).join(' | ')}`);
    console.log(`  Transcript opens: ${tx.text.slice(0, 220).replace(/\s+/g, ' ')}…`);
  } catch (e) {
    console.log(`\n! VIDEO ${c.title}: ${e.message}`);
    if (e instanceof Busy) { busy++; continue; }
    if (e instanceof SlowDown || e instanceof OutOfTime) { vStop = true; break; }
    if (/transcript came back too short/.test(e.message)) { none[c.id] = { title: c.title, why: 'almost no speech', noted: new Date().toISOString().slice(0, 10) }; await writeFile(noneFile, JSON.stringify(none, null, 1) + '\n'); }
  }
} };
await Promise.all(Array.from({ length: VIDEO_LANES }, videoLane));
// Stage 3: the older audio classes, once the videos have all been tried.
if (AUDIO_FIRST && stageOneDone && !vStop && vNext >= videos.length && later.length && !stoppedByGemini) {
  console.log(`\nThe newer audio classes and the videos have been tried; going on to the ${later.length} older audio classes.`);
  queue = later; next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, work));
}
await rm(new URL('.ai-tmp/', root), { recursive: true, force: true });
if (Object.keys(used).length) { console.log('\nGemini tokens this run (role · model: calls, input, output, of which thinking):'); for (const [k, t] of Object.entries(used).sort()) console.log(`  TOKENS ${k}: ${t.calls} calls, ${t.input} in, ${t.output + t.thinking} out, ${t.thinking} thinking`); }
if (process.env.GITHUB_OUTPUT) await writeFile(process.env.GITHUB_OUTPUT, `waiting=${todo.length - done + videos.length - videosDone}\nfast=${FAST && done + videosDone > 0 && !stoppedByGemini ? 1 : 0}\n`, { flag: 'a' });
if (busy) console.log(`\n${busy} classes were left for the next run because the half-price service was busy.`);
if (outOfTime) console.log(`\n${outOfTime} classes were still waiting on the half-price service when the run's time was up; they are first in line next run.`);
if (FLEX) console.log(`Service: half price${RUSH_SINCE ? `, except classes from ${RUSH_SINCE} on (full price, done first)` : ''}. The run took ${Math.round(ranFor())} minutes.`);
console.log(`\nDone this run: ${done} classes (${minutes} minutes transcribed) and ${videosDone} videos. Still waiting: ${todo.length - done} classes, ${videos.length - videosDone} videos.`);
