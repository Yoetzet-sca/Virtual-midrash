// A one-off look on Spotify for podcasts by each of our teachers (run by hand from the Actions tab). Prints what it
// finds for a person to choose from; changes nothing.
import { readFile } from 'node:fs/promises';
import { spotifyToken, spotifyApi, findShows, showId } from './lib/spotify.mjs';

const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) { console.log('No SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET yet.'); process.exit(0); }
const root = new URL('../', import.meta.url);
const json = async (p) => JSON.parse(await readFile(new URL(p, root), 'utf8'));
const api = spotifyApi(await spotifyToken(id, secret));
const have = new Set((await json('content/teachers.json')).flatMap((t) => [t.feed, ...(t.spotify || [])]).map(showId).filter(Boolean));
const names = [...new Set([...(await json('content/roster.json')).map((r) => r.name), ...(await json('content/teachers.json')).map((t) => t.name)])];
let found = 0;
for (const name of names) {
  try {
    const shows = await findShows(api, name);
    for (const s of shows) { found++; console.log(`FOUND | ${name} | ${s.name} | by ${s.publisher} | ${s.total} episodes | ${s.url}${have.has(s.id) ? ' | ALREADY IN APP' : ''}`); }
  } catch (e) { console.log(`! ${name}: ${e.message}`); if (/401|403/.test(e.message)) break; }
  await new Promise((ok) => setTimeout(ok, 150));
}
console.log(`Looked up ${names.length} teachers; ${found} shows found.`);
