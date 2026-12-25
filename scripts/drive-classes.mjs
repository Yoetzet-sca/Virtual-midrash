// Lists the recordings in a teacher's Google Drive folder (shared by link) into content/drive/<teacher>.json, which
// the site build then reads. Nothing is downloaded: the recordings stay in the teacher's Drive and play from there.
//   node scripts/drive-classes.mjs FOLDER_ID TEACHER_ID
import { writeFile, mkdir } from 'node:fs/promises';
const [folder, teacher] = process.argv.slice(2);
const key = process.env.GOOGLE_API_KEY || process.env.YOUTUBE_API_KEY || '';
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const isAudio = (n, mime = '') => /\.(mp3|m4a|wav|aac|ogg|mp4)$/i.test(n) || /^audio\//.test(mime);
let files = [], how = '';
async function viaApi(id, path = '', depth = 0) {
  let pageToken = '';
  do {
    const q = new URLSearchParams({ q: `'${id}' in parents and trashed = false`, pageSize: '1000', fields: 'nextPageToken,files(id,name,mimeType,createdTime,modifiedTime,size)', key, ...(pageToken ? { pageToken } : {}) });
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${q}`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) { let why = ''; try { why = (await res.json()).error?.message || ''; } catch { /* none */ } throw new Error(`Drive API ${res.status}${why ? ': ' + why.replaceAll(key, '…') : ''}`); }
    const j = await res.json(); pageToken = j.nextPageToken || '';
    for (const f of j.files || []) {
      if (f.mimeType === 'application/vnd.google-apps.folder') { if (depth < 6) await viaApi(f.id, `${path}${f.name}/`, depth + 1); }
      else if (isAudio(f.name, f.mimeType)) files.push({ id: f.id, path, name: f.name, created: f.createdTime || f.modifiedTime || '', size: Number(f.size) || 0 });
    }
  } while (pageToken);
}
async function viaPage(id, path = '', depth = 0) {
  const html = await (await fetch(`https://drive.google.com/embeddedfolderview?id=${id}#list`, { signal: AbortSignal.timeout(30000) })).text();
  for (const [, fid, href, title] of html.matchAll(/<div class="flip-entry" id="entry-([\w-]+)"[\s\S]*?<a href="([^"]+)"[\s\S]*?<div class="flip-entry-title">([^<]*)<\/div>/g)) {
    const name = decode(title).trim();
    if (/\/folders\//.test(href)) { if (depth < 6) await viaPage(fid, `${path}${name}/`, depth + 1); }
    else if (isAudio(name)) files.push({ id: fid, path, name, created: '', size: 0 });
  }
}
try { if (!key) throw new Error('no Google key'); await viaApi(folder); how = 'Drive API (with dates)'; }
catch (e) { console.log(`  Drive API not usable (${String(e.message).slice(0, 160)}); reading the shared folder page instead.`); files = []; await viaPage(folder); how = 'shared folder page (no dates)'; }
await mkdir(new URL('../content/drive/', import.meta.url), { recursive: true });
await writeFile(new URL(`../content/drive/${teacher}.json`, import.meta.url), JSON.stringify({ folder, listedWith: how, files }, null, 0) + '\n');
const tops = {}; for (const f of files) { const t = f.path.split('/')[0] || '(top)'; tops[t] = (tops[t] || 0) + 1; }
const dates = files.map((f) => f.created).filter(Boolean).sort();
console.log(`✓ ${files.length} recordings listed through the ${how}. ${JSON.stringify(tops)}`);
console.log(`  Dates: ${dates.length ? dates[0].slice(0, 10) + ' to ' + dates.at(-1).slice(0, 10) + ` (${new Set(dates.map((d) => d.slice(0, 10))).size} different days)` : 'none'}; sizes known for ${files.filter((f) => f.size).length}.`);
console.log(`  e.g. ${files.slice(0, 2).concat(files.slice(-1)).map((f) => f.path + f.name).join(' | ')}`);
