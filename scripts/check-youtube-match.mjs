// One-off check, changes nothing: are a Spotify show's episodes also on the teacher's YouTube channel?
import { readFile } from 'node:fs/promises';
const key = process.env.YOUTUBE_API_KEY;
const api = async (path) => { const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${key}`); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j; };
const plain = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const secs = (iso) => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || []; return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0); };
const found = JSON.parse(await readFile(new URL('../content/spotify-found.json', import.meta.url), 'utf8'));
const jobs = [['10st5R8iS5hnenl1jETNMZ', ['RabbiDweck']], ['4K5FOrrlOXRepm29ENnj1S', ['RabbiDweck']]];
for (const [sid, handles] of jobs) {
  const show = found[sid];
  console.log(`\n=== ${show.name.trim()} (${show.episodes.length} on Spotify)`);
  for (const h of handles) {
    try {
      const ch = (await api(`channels?part=contentDetails,snippet,statistics&forHandle=${encodeURIComponent('@' + h)}`)).items?.[0];
      if (!ch) { console.log(`  @${h}: no such channel`); continue; }
      const vids = []; let page = '';
      do {
        const r = await api(`playlistItems?part=contentDetails&maxResults=50&playlistId=${ch.contentDetails.relatedPlaylists.uploads}${page ? '&pageToken=' + page : ''}`);
        const ids = r.items.map((i) => i.contentDetails.videoId);
        if (ids.length) for (const v of (await api(`videos?part=snippet,contentDetails&id=${ids.join(',')}`)).items) vids.push({ id: v.id, title: v.snippet.title, date: v.snippet.publishedAt, sec: secs(v.contentDetails.duration) });
        page = r.nextPageToken || '';
      } while (page && vids.length < 3000);
      console.log(`  @${h}: "${ch.snippet.title}", ${vids.length} videos`);
      let byTitle = 0, byLength = 0; const miss = [], pairs = [];
      for (const e of show.episodes) {
        const t = plain(e.title), words = t.split(' ').filter((w) => w.length > 2);
        const num = (/#\s*(\d+)/.exec(e.title) || [])[1];
        const hit = vids.find((v) => plain(v.title) === t)
          || vids.find((v) => { const vt = new Set(plain(v.title).split(' ')); return words.length >= 2 && words.filter((w) => vt.has(w)).length / words.length >= 0.7 && (!num || new RegExp('#\\s*' + num + '\\b').test(v.title)); });
        const len = !hit && vids.find((v) => e.durationSec > 240 && Math.abs(v.sec - e.durationSec) <= 3);
        if (hit) { byTitle++; if (pairs.length < 4) pairs.push(`"${e.title.slice(0, 40)}" (${e.durationSec}s) = "${hit.title.slice(0, 50)}" (${hit.sec}s) ${hit.id}`); }
        else if (len) { byLength++; if (pairs.length < 6) pairs.push(`[length only] "${e.title.slice(0, 40)}" (${e.durationSec}s) = "${len.title.slice(0, 50)}" (${len.sec}s)`); }
        else miss.push(e.title.slice(0, 50));
      }
      console.log(`    matched by title: ${byTitle} · by length only: ${byLength} · not found: ${miss.length}`);
      pairs.forEach((p) => console.log('    ' + p));
      // Exact-title misses, each with the nearest video (same length to 1%, or most shared words)
      for (const e of show.episodes) {
        const t = plain(e.title); if (vids.some((v) => plain(v.title) === t)) continue;
        const words = t.split(' ').filter((w) => w.length > 2);
        const best = vids.map((v) => { const vt = new Set(plain(v.title).split(' ')); return [words.filter((w) => vt.has(w)).length / Math.max(1, words.length), v]; }).sort((x, y) => y[0] - x[0])[0];
        const len = vids.find((v) => e.durationSec > 0 && Math.abs(v.sec - e.durationSec) <= Math.max(3, e.durationSec * 0.01) && Math.abs(Date.parse(v.date) - Date.parse(e.date)) < 6 * 86400e3);
        console.log(`    X "${e.title.slice(0, 60)}" ${e.date.slice(0, 10)} ${e.durationSec}s  ~ ${best ? `${best[0].toFixed(2)} "${best[1].title.slice(0, 55)}" ${best[1].date.slice(0, 10)} ${best[1].sec}s` : '-'}${len ? `  | same length+week: "${len.title.slice(0, 40)}"` : ''}`);
      }
      console.log('    newest videos: ' + vids.slice(0, 5).map((v) => `"${v.title.slice(0, 40)}" ${v.sec}s`).join(' | '));
    } catch (e) { console.log(`  @${h}: ${e.message}`); }
  }
}
