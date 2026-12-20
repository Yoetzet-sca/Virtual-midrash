// A show on Spotify usually has a public podcast feed too, with the real audio files. Spotify's own player only plays a
// one-minute preview to anyone not signed in, so when the feed can be found the class plays in the app's own player.
// Apple's podcast directory is searched by the show's name, and a feed is accepted only when its episodes are plainly
// the same ones Spotify lists.
const plain = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9\u0590-\u05ff]+/g, ' ').trim();
const day = (d) => Date.parse(d) / 86400000;

// Which Spotify episode is which feed item: the same title, or posted the same day with the same length to 3 seconds.
export function matchEpisodes(episodes, items) {
  const byTitle = new Map();
  for (const it of items) { const k = plain(it.title); if (k && !byTitle.has(k)) byTitle.set(k, it); }
  const out = {};
  for (const e of episodes) {
    const it = byTitle.get(plain(e.title))
      || items.find((x) => e.durationSec > 60 && x.durationSec > 0 && Math.abs(x.durationSec - e.durationSec) <= 3 && Math.abs(day(x.date) - day(e.date)) <= 1.5);
    if (it?.audioUrl) out[e.id] = it.audioUrl;
  }
  return out;
}

// A feed is the show's own when most of the show's newest ten episodes are in it (at least two, or the only one).
export function isSameShow(episodes, items) {
  const newest = [...episodes].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  const hit = Object.keys(matchEpisodes(newest, items)).length;
  return newest.length > 0 && hit >= Math.min(newest.length, Math.max(2, Math.ceil(newest.length * 0.6)));
}

// Apple's search results, best first: the same name, then names that share most of their words.
export function candidates(jsonText, name) {
  const want = plain(name).split(' ').filter((w) => w.length > 2);
  return (JSON.parse(jsonText)?.results || []).filter((x) => x.feedUrl).map((x) => {
    const have = new Set(plain(x.collectionName).split(' '));
    return { url: x.feedUrl, name: x.collectionName, score: plain(x.collectionName) === plain(name) ? 2 : want.filter((w) => have.has(w)).length / Math.max(1, want.length) };
  }).filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score).slice(0, 4);
}
