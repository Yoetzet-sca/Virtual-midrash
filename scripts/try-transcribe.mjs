// A one-off check of the transcription service: sends one ten-minute class a few different ways and prints how many
// words come back from each, so the right way to call it is chosen on evidence. Saves nothing.
import { readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
const KEY = process.env.DEEPINFRA_API_KEY;
const data = JSON.parse(await readFile(new URL('../public/data/app.json', import.meta.url), 'utf8'));
const picks = [data.classes.find((c) => c.kind === 'audio' && c.audioUrl && c.durationSec > 480 && c.durationSec < 720), data.classes.find((c) => c.kind === 'audio' && c.audioUrl && c.durationSec > 2100 && c.durationSec < 2700)].filter(Boolean);
await mkdir('/tmp/try', { recursive: true });
const hint = 'A Torah class from the Sephardic community of Brooklyn. Words that may come up: Parasha, Halakha, Gemara, Mishna, Rashi, Rambam.';
for (const c of picks) {
  console.log(`\n=== ${c.title} (${Math.round(c.durationSec / 60)} min; a full transcript is roughly ${Math.round(c.durationSec / 60 * 120)} words)`);
  const res = await fetch(c.audioUrl); await writeFile('/tmp/try/src', Buffer.from(await res.arrayBuffer()));
  const kbps = Math.max(12, Math.min(24, Math.floor((23 * 8 * 1024) / Math.max(60, c.durationSec))));
  await run('ffmpeg', ['-v', 'error', '-y', '-i', '/tmp/try/src', '-ac', '1', '-ar', '16000', '-b:a', `${kbps}k`, '/tmp/try/a.mp3']);
  const bytes = await readFile('/tmp/try/a.mp3');
  console.log(`sent file: ${((await stat('/tmp/try/a.mp3')).size / 1048576).toFixed(1)} MB at ${kbps} kbps`);
  const tries = {
    'native, audio only': ['https://api.deepinfra.com/v1/inference/openai/whisper-large-v3-turbo', { audio: 1 }],
    'native + temperature 0': ['https://api.deepinfra.com/v1/inference/openai/whisper-large-v3-turbo', { audio: 1, temperature: '0' }],
    'native + initial_prompt': ['https://api.deepinfra.com/v1/inference/openai/whisper-large-v3-turbo', { audio: 1, initial_prompt: hint }],
    'native + initial_prompt + temperature': ['https://api.deepinfra.com/v1/inference/openai/whisper-large-v3-turbo', { audio: 1, initial_prompt: hint, temperature: '0' }],
    'native + language en': ['https://api.deepinfra.com/v1/inference/openai/whisper-large-v3-turbo', { audio: 1, language: 'en' }],
    'openai-style, verbose_json': ['https://api.deepinfra.com/v1/openai/audio/transcriptions', { file: 1, model: 'openai/whisper-large-v3-turbo', response_format: 'verbose_json', temperature: '0', prompt: hint }],
    'openai-style, plain': ['https://api.deepinfra.com/v1/openai/audio/transcriptions', { file: 1, model: 'openai/whisper-large-v3-turbo' }],
    'native large-v3 (not turbo), audio only': ['https://api.deepinfra.com/v1/inference/openai/whisper-large-v3', { audio: 1 }],
  };
  for (const [name, [url, fields]] of Object.entries(tries)) {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) { if (v === 1) f.append(k, new Blob([bytes], { type: 'audio/mpeg' }), 'class.mp3'); else f.append(k, v); }
    const t0 = Date.now();
    try {
      const r = await fetch(url, { method: 'POST', headers: { authorization: `bearer ${KEY}` }, body: f, signal: AbortSignal.timeout(600000) });
      const text = await r.text();
      let j = {}; try { j = JSON.parse(text); } catch { /* not json */ }
      const words = (j.text || '').split(/\s+/).filter(Boolean).length, segs = j.segments || [];
      console.log(`${name}: HTTP ${r.status}, ${((Date.now() - t0) / 1000).toFixed(0)}s, ${words} words, ${segs.length} segments, last segment ends ${segs.length ? Math.round(segs[segs.length - 1].end) + 's' : '-'}, duration field ${j.duration ?? j.input_length_ms ?? '-'}, keys [${Object.keys(j).join(',')}]${r.ok ? '' : ' — ' + text.slice(0, 160)}`);
      if (words) console.log(`   ends: …${(j.text || '').slice(-110).replace(/\s+/g, ' ')}`);
    } catch (e) { console.log(`${name}: failed — ${e.message}`); }
  }
}
await rm('/tmp/try', { recursive: true, force: true });
