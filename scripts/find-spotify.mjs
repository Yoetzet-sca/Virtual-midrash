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
// First, three plain questions, so a refusal can be told apart: one known show, its episodes, and one search.
for (const [what, path] of [['a known show', '/shows/033CLcW3ktyPB75U12yOfv?market=US'], ['its episodes', '/shows/033CLcW3ktyPB75U12yOfv/episodes?market=US&limit=5'], ['a search', '/search?type=show&market=US&limit=5&q=Rabbi%20Nathan%20Dweck'], ['a search without a market', '/search?type=show&limit=5&q=Rabbi%20Nathan%20Dweck']]) {
  try { const j = await api(path); console.log(`CHECK ${what}: ok — ${j.name || j.items?.length + ' items' || (j.shows?.items || []).length + ' shows'}`); }
  catch (e) { console.log(`CHECK ${what}: ${e.message}`); }
}
let found = 0;
for (const name of names) {
  try {
    const shows = await findShows(api, name);
    for (const s of shows) { found++; console.log(`FOUND | ${name} | ${s.name} | by ${s.publisher} | ${s.total} episodes | ${s.url}${have.has(s.id) ? ' | ALREADY IN APP' : ''}`); }
  } catch (e) { console.log(`! ${name}: ${e.message}`); if (/401|403/.test(e.message)) break; }
  await new Promise((ok) => setTimeout(ok, 150));
}
console.log(`Looked up ${names.length} teachers; ${found} shows found.`);
