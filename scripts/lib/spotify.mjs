// Spotify's official Web API, with the SCA's own app key ("client credentials": no person's account is involved).
// It finds podcast shows by name and lists a show's episodes. Episodes play in Spotify's embedded player; nothing is
// downloaded and no audio address is taken.
const API = 'https://api.spotify.com/v1';

export const showId = (url) => (/open\.spotify\.com\/show\/([A-Za-z0-9]+)/.exec(String(url || '')) || [])[1] || '';

export async function spotifyToken(id, secret, fetcher = fetch) {
  const r = await fetcher('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error(`Spotify did not accept the app key (${j.error_description || j.error || r.status})`);
  return j.access_token;
}

export function spotifyApi(token, fetcher = fetch) {
  return async (path) => {
    for (let tries = 0; ; tries++) {
      const r = await fetcher(path.startsWith('http') ? path : API + path, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
      // Told to slow down: wait a few seconds and ask again, but never for long. When Spotify asks for a long pause
      // (it can ask for hours) the request is given up, and the app keeps the episodes it found earlier.
      if (r.status === 429) {
        const wait = Number(r.headers.get('retry-after')) || 2;
        if (wait > 8 || tries >= 2) throw new Error(`Spotify asked us to slow down (try again in ${wait > 90 ? Math.round(wait / 60) + ' minutes' : wait + ' seconds'})`);
        await new Promise((ok) => setTimeout(ok, wait * 1000)); continue;
      }
      const text = await r.text();
      let j = {}; try { j = JSON.parse(text); } catch { /* not JSON */ }
      // After a change of plan, Spotify's servers disagree for a while about whether the owner has Premium: ask again.
      if (r.status === 403 && /premium/i.test(text) && tries < 4) { await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1))); continue; }
      if (!r.ok) throw new Error(`Spotify answered ${r.status}: ${j.error?.message || (typeof j.error === 'string' ? j.error : '') || text.slice(0, 200) || 'no reason given'}`);
      return j;
    }
  };
}

// One page of a show's episodes as plain class records. Episodes Spotify cannot play (removed, or not for the US) are left out.
export function parseEpisodes(body) {
  return (body?.items || []).filter((e) => e && e.id && e.is_playable !== false).map((e) => ({
    id: e.id, title: String(e.name || '').trim(), date: /^\d{4}-\d{2}-\d{2}$/.test(e.release_date || '') ? e.release_date + 'T12:00:00.000Z' : /^\d{4}/.test(e.release_date || '') ? `${e.release_date.slice(0, 4)}-01-01T12:00:00.000Z` : '',
    durationSec: Math.round((e.duration_ms || 0) / 1000), link: e.external_urls?.spotify || `https://open.spotify.com/episode/${e.id}`,
  })).filter((e) => e.title && e.date);
}

export async function showEpisodes(api, id, maxPages = 40) {
  const show = await api(`/shows/${id}?market=US`);
  const all = [];
  for (let page = 0, next = `/shows/${id}/episodes?market=US&limit=50`; next && page < maxPages; page++) {
    const body = await api(next);
    all.push(...parseEpisodes(body));
    next = body.next || '';
  }
  return { name: show.name, publisher: show.publisher, image: show.images?.[0]?.url || '', total: show.total_episodes ?? all.length, episodes: all };
}

// Does this show belong to this teacher? The teacher's first and last name must both appear in the show's name or publisher.
export function showIsBy(show, teacherName) {
  const words = String(teacherName).toLowerCase().replace(/\b(rabbi|mrs|ms|mr|dr|a"h)\b\.?/g, ' ').replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter((w) => w.length > 1);
  if (words.length < 2) return false;
  const text = ` ${show.name || ''} ${show.publisher || ''} `.toLowerCase().replace(/[^a-z\s'-]/g, ' ');
  const has = (w) => new RegExp(`\\s${w.replace(/[-']/g, '.')}\\s`).test(text.replace(/\s+/g, '  '));
  return has(words[0]) && has(words[words.length - 1]);
}

export async function findShows(api, teacherName) {
  const q = teacherName.replace(/\b(Mrs|Ms|Mr|Dr)\.?\s/g, '').replace(/ A"H$/, '');
  const body = await api(`/search?type=show&market=US&limit=10&q=${encodeURIComponent(q)}`);
  return (body.shows?.items || []).filter((s) => s && showIsBy(s, teacherName)).map((s) => ({ id: s.id, name: s.name, publisher: s.publisher, total: s.total_episodes, url: `https://open.spotify.com/show/${s.id}` }));
}
