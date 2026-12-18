// A one-off look for the YouTube channels of the SCA's affiliate shuls and schools (run by hand from the Actions tab).
// For each affiliate it asks YouTube for matching channels, then reads each candidate's 50 newest uploads and counts how
// many name one of our teachers in the title. Nothing is saved; the answers are printed for a person to choose from.
import { readFile } from 'node:fs/promises';
import { teacherForTitle } from './lib/youtube.mjs';

const key = process.env.YOUTUBE_API_KEY;
if (!key) { console.log('No YOUTUBE_API_KEY.'); process.exit(0); }
const root = new URL('../', import.meta.url);
const json = async (p) => JSON.parse(await readFile(new URL(p, root), 'utf8'));
const api = async (path) => { const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${key}`); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j; };
const slug = (name) => name.toLowerCase().replace(/\b(rabbi|mrs|ms|mr|dr)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const people = (await json('content/roster.json')).map((r) => ({ id: slug(r.name), name: r.name }));
const have = new Set((await json('content/settings.json')).youtube.map((y) => y.url.toLowerCase()));
const skip = /mikveh|erub|tanach study|heritage|tebah|ilead|sabra|project education|abraham/i;
const extra = (process.env.EXTRA || '').split('|').map((s) => s.trim()).filter(Boolean);
const names = [...(await json('content/affiliates.json')).map((a) => a.name).filter((n) => !skip.test(n)), ...extra];
const seen = new Set();
for (const name of names) {
  try {
    const found = await api(`search?part=snippet&type=channel&maxResults=4&q=${encodeURIComponent(name + (/(brooklyn|deal|manhattan|oakhurst|allenhurst|elberon)/i.test(name) ? '' : ' Sephardic'))}`);
    const ids = found.items.map((i) => i.snippet.channelId).filter((id) => !seen.has(id));
    if (!ids.length) { console.log(`\n## ${name}\n  no channels found`); continue; }
    ids.forEach((id) => seen.add(id));
    const info = await api(`channels?part=snippet,statistics,contentDetails&id=${ids.join(',')}`);
    console.log(`\n## ${name}`);
    for (const ch of info.items) {
      const count = Number(ch.statistics.videoCount || 0);
      if (count < 5) continue;
      const list = await api(`playlistItems?part=snippet&maxResults=50&playlistId=${ch.contentDetails.relatedPlaylists.uploads}`).catch(() => ({ items: [] }));
      const titles = list.items.map((i) => ({ t: i.snippet.title, d: (i.snippet.publishedAt || '').slice(0, 10) }));
      const who = new Map();
      for (const v of titles) { const id = teacherForTitle(v.t, people); if (id) who.set(id, (who.get(id) || 0) + 1); }
      const named = [...who.values()].reduce((a, b) => a + b, 0);
      const top = [...who.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => `${people.find((p) => p.id === id)?.name} ${n}`).join(', ');
      const handle = ch.snippet.customUrl ? `https://www.youtube.com/${ch.snippet.customUrl}` : `https://www.youtube.com/channel/${ch.id}`;
      console.log(`  - ${ch.snippet.title} | ${handle} | id ${ch.id} | ${count} videos | newest ${titles[0]?.d || '?'} | ${named}/${titles.length} recent titles name our teachers${top ? ` (${top})` : ''}${have.has(handle.toLowerCase()) ? ' | ALREADY IN APP' : ''}`);
      if (titles.length) console.log(`      e.g. "${titles[0].t.slice(0, 80)}" · "${(titles[1]?.t || '').slice(0, 80)}"`);
    }
  } catch (e) { console.log(`\n## ${name}\n  ! ${e.message}`); if (/quota/i.test(e.message)) break; }
}
