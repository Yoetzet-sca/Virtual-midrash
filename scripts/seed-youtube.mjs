// One-off: rebuild the "last good list" of YouTube videos from an earlier published build (data/app.json and
// data/older.json), for the fallback in build-data.mjs. Usage: node scripts/seed-youtube.mjs <folder with data/>
import { readFile, writeFile } from 'node:fs/promises';
const dir = process.argv[2];
const all = [];
for (const f of ['app.json', 'older.json']) { try { all.push(...(JSON.parse(await readFile(`${dir}/data/${f}`, 'utf8')).classes || [])); } catch (e) { console.log(`no ${f}: ${e.message}`); } }
const yt = all.filter((c) => c.youtubeId).map(({ id, teacherId, title, date, durationSec, youtubeId, image, link, topic, kind, ai, film }) => ({ id, teacherId, title, date, durationSec, audioUrl: '', youtubeId, image, link, topic, kind, ...(ai ? { ai } : {}), ...(film ? { film } : {}) }));
if (yt.length < 200) { console.error(`only ${yt.length} videos found; not writing`); process.exit(1); }
await writeFile(new URL('../content/youtube-last.json', import.meta.url), JSON.stringify(yt) + '\n');
console.log(`wrote ${yt.length} videos (of ${all.length} classes)`);
