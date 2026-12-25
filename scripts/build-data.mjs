// Builds public/data/app.json: everything the app shows.
// Runs on a schedule (see .github/workflows/update.yml). Nothing is downloaded or re-hosted:
// each class keeps the audio link from the teacher's own feed.
//
//   node scripts/build-data.mjs             live: reads feeds, the Google Sheet (if set) and erub sites
//   node scripts/build-data.mjs --fixtures  offline sample from scripts/fixtures (for development)
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { parseFeed, applePodcastId, appleLookupUrl, feedFromAppleLookup, isSpotifyShow, spotifyShowName, appleSearchUrl, feedFromAppleSearch, feedFromPage, looksLikeFeed } from './lib/rss.mjs';
import { topicFor, TOPICS, topicName } from './lib/topics.mjs';
import { pairUp, playable, STORAGE } from './lib/archive.mjs';
import { parseBrooklyn, parseDeal } from './lib/erub.mjs';
import { parseCsv, resourceRows, sameName } from './lib/csv.mjs';
import { lock } from './lib/lock.mjs';
import { applyOverrides } from './lib/overrides.mjs';
import { accountVideos } from './lib/instagram.mjs';
import { spotifyToken, spotifyApi, showEpisodes, showId } from './lib/spotify.mjs';
import { matchEpisodes, isSameShow, candidates } from './lib/podfeed.mjs';
import { STAFF_TABS, staffRows, applyTeacherEdits, isoDate, modeOf, dayOf, instagramCode } from './lib/staff.mjs';
import { dafFor, weekInfo } from './lib/calendar.mjs';
import { channelIdFrom, feedUrl, parseYoutube, teacherForTitle, allVideos, samePerson } from './lib/youtube.mjs';

const FIXTURES = process.argv.includes('--fixtures');
const root = new URL('..', import.meta.url);
const json = async (p) => JSON.parse(await readFile(new URL(p, root), 'utf8'));
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(';').map((s) => s.trim()).filter(Boolean));

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; VirtualMidrash/1.0; +https://virtualmidrash.com)', 'accept-language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

// A tab of the Google Sheet (published as CSV) replaces the matching file in content/ when its link is set.
async function sheetOr(envName, fallback) {
  const url = process.env[envName];
  if (!url || FIXTURES) return fallback;
  try { return parseCsv(await get(url)); }
  catch (e) { console.warn(`! Sheet ${envName} unavailable, using content/ files: ${e.message}`); return fallback; }
}

const settings = await json('content/settings.json');
const warnings = [];

// The staff tabs live in the same Google Sheet as the community resources. A tab that is missing or unreadable is
// simply skipped (null), and the files in content/ are used as before.
const sheetId = FIXTURES ? null : (process.env.SHEET_RESOURCES_URL || '').match(/\/spreadsheets\/d\/([\w-]+)/)?.[1];
async function staffTab(kind) {
  if (!sheetId) return null;
  try {
    const rows = staffRows(await get(`https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(STAFF_TABS[kind].tab)}`), kind);
    console.log(rows ? `✓ Sheet tab "${STAFF_TABS[kind].tab}": ${rows.length} rows` : `· Sheet tab "${STAFF_TABS[kind].tab}" not there yet`);
    return rows;
  } catch (e) { warnings.push(`Sheet tab "${STAFF_TABS[kind].tab}" could not be read: ${e.message.replace(sheetId, '…')}`); return null; }
}

// ---- Teachers -------------------------------------------------------------
const teachers = (await sheetOr('SHEET_TEACHERS_URL', await json('content/teachers.json')))
  .filter((t) => t.id && t.name)
  .map((t) => ({ id: t.id, name: t.name, title: t.title || '', bio: t.bio || '', photo: t.photo || '', affiliations: list(t.affiliations), feed: t.feed || '', podcastName: t.podcastName || '', defaultTopic: t.defaultTopic || '', ...(t.show ? { show: t.show } : {}) }));

// Staff edits from the sheet: a new teacher, a changed title, bio, photo or podcast, or a teacher to hide.
const slugName = (name) => name.toLowerCase().replace(/\b(rabbi|mrs|ms|mr|dr)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Teachers to leave out of the app, with all their classes: those marked Hide in the sheet, and those the SCA has
// asked to remove (settings.hiddenTeachers).
const hiddenTeachers = [...applyTeacherEdits(teachers, await staffTab('teachers'), samePerson, slugName), ...(settings.hiddenTeachers || [])];

// ---- The SCA's full list of rabbis and teachers (content/roster.json, from virtualmidrash.com) --------------------
// Used for two things: headshots and titles for the teachers above, and knowing exactly who a video's title names.
// Someone on the list who is not a teacher in the app yet gets a page the first time one of their classes turns up.
const roster = await json('content/roster.json').catch(() => []);
const slug = (name) => name.toLowerCase().replace(/\b(rabbi|mrs|ms|mr|dr)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const people = teachers.map((t) => ({ id: t.id, name: t.name }));
const waiting = new Map(); // id → roster entry, for people not in the app yet
for (const r of roster) {
  const t = teachers.find((x) => samePerson(x.name, r.name));
  if (t) { if (!t.photo) t.photo = r.photo; if (!t.title) t.title = r.title; continue; }
  const id = slug(r.name);
  if (!id || people.some((x) => x.id === id)) continue;
  people.push({ id, name: r.name }); waiting.set(id, r);
}
// Names a title or a video gives → the teacher's id, adding that person to the app if this is their first class.
// Someone on the SCA list gets their page in the app the first time one of their classes turns up.
function welcome(id) {
  if (id && waiting.has(id)) { const r = waiting.get(id); waiting.delete(id); teachers.push({ id, name: r.name, title: r.title, bio: '', photo: r.photo, affiliations: [], feed: '', podcastName: '', defaultTopic: '' }); }
  return id;
}
const whoIs = (text) => welcome(teacherForTitle(text, people));
const spokenBy = new Map(); // show → speaker named in an episode's title, for the log
// A show with many speakers: the teachers of ours that an episode's title names, in the order named. The speaker is
// read from what follows a colon ("Hukat Balak: Rabbi Joey Soffer") and, failing that, from the start of a title that
// opens with a name ("R' Harold Sutton on Vayechi: …", "Rabbi Ike Hanon – Pesahim 55b"). Never a guess: a name that is
// not on our list, or one the SCA has said not to match, leaves the episode with the show.
const speakersIn = (t, title) => {
  if (!t.show) return [];
  const tidy = String(title).replace(/\bR['’]\s*/g, 'Rabbi ');
  const cut = (x) => x.split(/\s+on\s+|—|–|\s-\s|-\s|,|\|/i)[0]; // what follows a comma or dash is the subject, not a speaker
  const tries = [];
  if (tidy.includes(':')) tries.push(cut(tidy.slice(tidy.indexOf(':') + 1)));
  if (/^\s*(Rosh Yeshivah?\s+)?(Rabbi|Rav|Hacham|Hakham|Mrs?\.?|Ms\.?|Dr\.?|Yoetzet|Rabbanit)\s/i.test(tidy)) tries.push(cut(tidy.split(':')[0]));
  if (!tries.length) tries.push(cut(tidy));
  for (const who of tries) {
    const parts = who.split(/\s*(?:&|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
    const family = (parts[parts.length - 1] || '').split(/\s+/).pop() || '';
    const ids = [];
    for (let part of parts) {
      if ((t.show.skip || []).some((n) => part.toLowerCase().includes(n.toLowerCase()))) continue;
      for (const [said, ours] of Object.entries(t.show.aliases || {})) part = part.replace(new RegExp(said, 'i'), ours);
      const id = whoIs(part) || (parts.length > 1 && !part.toLowerCase().endsWith(family.toLowerCase()) ? whoIs(`${part} ${family}`) : null);
      if (id && id !== t.id && !ids.includes(id)) ids.push(id);
    }
    if (ids.length) return ids;
  }
  return [];
};

// A full name exactly as the old site has it ("Mr. Joey Mosseri") → that person. Group names ("Panel Discussion") match nobody.
const whoNamed = (name) => welcome((people.find((x) => x.name === name) || people.find((x) => samePerson(x.name, name)))?.id || null);

// ---- Classes from each teacher's feed ---------------------------------------
const classes = [];
// Spotify: with the SCA's app key, a Spotify show is read through Spotify itself and its episodes play in Spotify's
// embedded player. A teacher's main "feed" may be a Spotify show, and "spotify" may list more shows of theirs.
let spotify = null;
if (!FIXTURES && process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET) {
  try { spotify = spotifyApi(await spotifyToken(process.env.SPOTIFY_CLIENT_ID, process.env.SPOTIFY_CLIENT_SECRET)); }
  catch (e) { warnings.push(e.message); }
}
const spotifyShows = [];
for (const t of teachers) {
  if (!t.feed) continue;
  try {
    let xml;
    if (FIXTURES) {
      const f = new URL(`scripts/fixtures/${t.id}.xml`, root);
      if (!existsSync(f)) continue;
      xml = await readFile(f, 'utf8');
    } else {
      let feedUrl = t.feed;
      const appleId = applePodcastId(feedUrl);
      if (appleId) {
        feedUrl = feedFromAppleLookup(await get(appleLookupUrl(appleId)));
        if (!feedUrl) throw new Error('Apple Podcasts did not list a feed for this show');
        console.log(`  ${t.name}: Apple Podcasts link resolves to ${feedUrl}`);
      }
      if (isSpotifyShow(feedUrl) && spotify) { spotifyShows.push({ t, url: feedUrl }); continue; }
      if (isSpotifyShow(feedUrl)) {
        const name = t.podcastName || spotifyShowName(await get(feedUrl.split('?')[0]));
        if (!name) throw new Error('could not read the show name from Spotify');
        let found = await get(appleSearchUrl(name));
        feedUrl = feedFromAppleSearch(found, name);
        if (!feedUrl) {
          // Try a shorter search, and list what Apple has so a person can pick the right one.
          found = await get(appleSearchUrl(name.split(/\s+/).slice(0, 2).join(' ') + ' ' + t.name.split(/\s+/).slice(-2).join(' ')));
          feedUrl = feedFromAppleSearch(found, name);
          const names = (JSON.parse(found).results || []).map((x) => `${x.collectionName} — ${x.artistName}`).slice(0, 8);
          if (!feedUrl) console.warn(`  ${t.name}: Apple lists these similar shows: ${names.join(' | ') || 'none'}`);
        }
        if (!feedUrl) throw new Error(`no podcast named "${name}" found in Apple's directory — paste the Apple Podcasts link or feed address instead`);
        console.log(`  ${t.name}: Spotify show "${name}" resolves to ${feedUrl}`);
      }
      xml = await get(feedUrl);
      // A link to a web page about the podcast rather than the feed itself: find the feed inside the page.
      if (!looksLikeFeed(xml)) {
        const inner = feedFromPage(xml);
        if (!inner) throw new Error('that link is a web page with no podcast feed in it');
        console.log(`  ${t.name}: page link resolves to ${inner}`);
        xml = await get(inner);
      }
    }
    const feed = parseFeed(xml);
    // Headshot supplied by SCA wins; otherwise fall back to the feed's profile picture.
    if (!t.photo) t.photo = feed.image;
    // A show with many speakers ("Hukat Balak: Rabbi Joey Soffer"): an episode is also filed under the teacher its title
    // names, when it names exactly one of ours. Two guests together, a guest who is not on our list, or a name the SCA
    // has said not to match, leave the episode with the show alone. Never a guess.
    // Returns the teachers of ours that the title names, in the order named. Two guests together ("Rabbi Albert &
    // Yoetzet Yaffa Setton") gives both; a couple sharing a family name is read as such.
    const guestsOf = (title) => speakersIn(t, title);
    let credited = 0;
    for (const it of feed.items.slice(0, settings.maxClassesPerTeacher || Infinity)) {
      const [guest, ...others] = guestsOf(it.title);
      if (guest) credited++;
      classes.push({
        id: `${t.id}:${it.guid}`, teacherId: guest || t.id, ...(t.show ? { show: t.id } : {}), ...(others.length ? { also: others } : {}), title: it.title, date: it.date, durationSec: it.durationSec,
        audioUrl: it.audioUrl, image: it.image && it.image !== feed.image ? it.image : '', link: it.link,
        topic: topicFor(it.title, t.defaultTopic || null), kind: 'audio',
      });
    }
    console.log(`✓ ${t.name}: ${feed.items.length} classes`);
    if (t.show) { const by = new Map(); for (const c of classes) if (c.show === t.id && c.teacherId !== t.id) for (const id of [c.teacherId, ...(c.also || [])]) by.set(id, (by.get(id) || 0) + 1); console.log(`  Also filed under the teacher named in the title: ${credited} of ${feed.items.length} — ${[...by].map(([id, n]) => `${teachers.find((x) => x.id === id)?.name} ${n}`).join(' · ')}`); console.log(`  Under two or more teachers: ${classes.filter((c) => c.show === t.id && c.also).map((c) => `${c.title.slice(0, 60)} → ${[c.teacherId, ...c.also].map((id) => teachers.find((x) => x.id === id)?.name).join(' + ')}`).join(' | ') || 'none'}`); console.log(`  With the show only: ${classes.filter((c) => c.show === t.id && c.teacherId === t.id).map((c) => c.title).join(' | ').slice(0, 1500)}`); }
  } catch (e) {
    warnings.push(`Feed failed for ${t.name}: ${e.message}`);
    console.warn(`! ${t.name}: ${e.message}`);
  }
}

// ---- Videos from YouTube channels ---------------------------------------------
// Each video is filed under the teacher named in its title; otherwise under the SCA itself.
let ytFailed = 0;
for (const y of settings.youtube || []) {
  try {
    let all, whole = false;
    if (FIXTURES) {
      const f = new URL('scripts/fixtures/youtube.xml', root);
      if (!existsSync(f)) continue;
      all = parseYoutube(await readFile(f, 'utf8'));
    } else {
      const channelId = y.channelId || channelIdFrom(await get(y.url));
      if (!channelId) throw new Error('could not find the channel id — set "channelId" in content/settings.json');
      // With a YouTube API key the whole channel is listed; without one (or if the API fails) the public feed's 15 newest.
      if (process.env.YOUTUBE_API_KEY) {
        try { all = await allVideos(channelId, process.env.YOUTUBE_API_KEY, y.maxPages ? { maxPages: y.maxPages } : undefined); whole = true; } // maxPages: a very large shared channel is read only so far back (50 videos a page)
        catch (e) { warnings.push(`YouTube ${y.url}: ${e.message} — showing only the newest videos`); }
      }
      if (!all) all = parseYoutube(await get(feedUrl(channelId)));
      if (process.env.YOUTUBE_API_KEY && !whole) ytFailed++; // only the newest few came through: fill the rest from the last good list
    }
    // Videos titled in Arabic are left out for now (SCA's choice).
    const kept = settings.skipArabicTitles ? all.filter((v) => !/[\u0600-\u06FF\u0750-\u077F]/.test(v.title)) : all;
    if (kept.length < all.length) console.log(`  (left out ${all.length - kept.length} videos with Arabic titles)`);
    const videos = whole ? kept : kept.slice(0, settings.maxVideosPerChannel || 15);
    const others = new Map(); // on a shared channel: the people named in titles who are not on our list, for the SCA to choose from
    for (const v of videos) {
      // A teacher's own channel files everything under that teacher; a shared channel goes by the name in the title.
      let teacherId = (y.teacherId && teachers.some((t) => t.id === y.teacherId) ? y.teacherId : null) || whoIs(v.title);
      // A shul's or school's channel ("onlyNamed") brings in only the classes whose title names one of our teachers.
      if (!teacherId && y.onlyNamed) { for (const m of v.title.matchAll(/\b(?:Rabbi|Rav|R'|Hacham|Rabbanit|Mrs\.?|Dr\.?)\s+[A-Z][\w'’.-]+(?:\s+[A-Z][\w'’.-]+){0,2}/g)) others.set(m[0], (others.get(m[0]) || 0) + 1); continue; }
      if (!teacherId) {
        teacherId = 'sca';
        if (!teachers.some((t) => t.id === 'sca')) teachers.push({ id: 'sca', name: 'Sephardic Community Alliance', title: 'Classes and events from the SCA', bio: '', photo: '', affiliations: [], feed: '', defaultTopic: '' });
      }
      classes.push({ id: `yt:${v.youtubeId}`, teacherId, title: v.title, date: v.date, durationSec: v.durationSec || 0, audioUrl: '', youtubeId: v.youtubeId, image: v.image, link: v.link, topic: topicFor(v.title, null), kind: 'video', ...(y.aiSummaries ? { ai: true } : {}) });
    }
    if (!y.teacherId) {
      const mine = classes.filter((c) => c.kind === 'video' && videos.some((v) => `yt:${v.youtubeId}` === c.id));
      const by = new Map(); for (const c of mine) by.set(c.teacherId, (by.get(c.teacherId) || 0) + 1);
      const named = [...by.entries()].filter(([id]) => id !== 'sca').sort((a, b) => b[1] - a[1]);
      console.log(`  Filed by the name in the title: ${mine.length - (by.get('sca') || 0)} videos under ${named.length} people; ${by.get('sca') || 0} left with the SCA (no single name in the title).`);
      console.log(`  ${named.map(([id, n]) => `${teachers.find((x) => x.id === id)?.name} ${n}`).join(' · ')}`);
    }
    if (others.size) console.log(`  Named in titles but not on our list (videos): ${[...others].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([n, c]) => `${n} ${c}`).join(' · ')}`);
    console.log(`✓ YouTube ${y.url}: ${videos.length} videos${whole ? ' (whole channel)' : ' (newest only)'}` + (videos[0] ? ` — newest: "${videos[0].title.slice(0, 60)}" (${videos[0].date.slice(0, 10)})` : ''));
  } catch (e) {
    ytFailed++;
    warnings.push(`YouTube failed for ${y.url}: ${e.message}`);
    console.warn(`! YouTube ${y.url}: ${e.message}`);
  }
}
// YouTube sometimes cannot be read at all (the day's allowance is used up, or it is refusing requests). The videos
// have not gone anywhere, so the list from the last time every channel was read is used rather than dropping them
// from the app until YouTube answers again.
if (!FIXTURES) {
  const lastFile = new URL('content/youtube-last.json', root);
  const now_yt = classes.filter((c) => c.youtubeId);
  if (!ytFailed && now_yt.length) await writeFile(lastFile, JSON.stringify(now_yt) + '\n');
  else if (ytFailed && existsSync(lastFile)) {
    const have = new Set(classes.map((c) => c.id));
    const kept = JSON.parse(await readFile(lastFile, 'utf8')).filter((c) => !have.has(c.id) && (c.teacherId === 'sca' || people.some((p) => p.id === c.teacherId)));
    for (const c of kept) { welcome(c.teacherId); if (c.teacherId === 'sca' && !teachers.some((t) => t.id === 'sca')) teachers.push({ id: 'sca', name: 'Sephardic Community Alliance', title: 'Classes and events from the SCA', bio: '', photo: '', affiliations: [], feed: '', defaultTopic: '' }); classes.push(c); }
    console.log(`  YouTube could not be read for ${ytFailed} channel(s): kept ${kept.length} videos from the last good list.`);
    warnings.push(`YouTube could not be read this time, so ${kept.length} videos are shown from the last good list. New videos will appear once YouTube answers again.`);
  }
}
// Links being checked before they are assigned to a teacher (content/settings.json → probe). Nothing here reaches the app.
for (const url of FIXTURES ? [] : settings.probe || []) {
  try {
    let text = await get(url), feedUrl = url;
    if (!looksLikeFeed(text)) { feedUrl = feedFromPage(text); if (!feedUrl) throw new Error('no feed found in the page'); text = await get(feedUrl); }
    const f = parseFeed(text);
    console.log(`? Probe ${url} → ${feedUrl} — "${f.title}", ${f.items.length} classes, newest "${f.items[0]?.title}" (${f.items[0]?.date.slice(0, 10)})`);
  } catch (e) { console.log(`? Probe ${url} failed: ${e.message}`); }
}
// ---- Daily Halakhah from birkathatorah.com (Mr. Morris Arking's own site, added with his agreement) -----------------
// The site has no podcast feed; its archive page reads this list, so the app reads the same one. Each halakhah is a
// short recording that stays on his site and plays from there in the app's own player. They carry no length, so the
// AI step (which only takes classes over two minutes) leaves them alone.
for (const src of settings.halakhaSites || []) {
  try {
    if (!teachers.some((t) => t.id === src.teacherId)) throw new Error(`no teacher "${src.teacherId}"`);
    const origin = new URL(src.api).origin; const found = [];
    for (let start = 0, total = Infinity; start < total && start < 20000; start += 100) {
      const q = new URLSearchParams({ 'filters[status][$eq]': 'archived', populate: 'audio', 'sort[0]': 'date:desc', 'pagination[start]': String(start), 'pagination[limit]': '100' });
      const res = await fetch(`${src.api}?${q}`, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`${res.status}`);
      const page = await res.json();
      total = page.meta?.pagination?.total ?? 0;
      if (!page.data?.length) break;
      found.push(...page.data);
    }
    let added = 0;
    for (const d of found) {
      const a = d.attributes || {}, file = a.audio?.data?.attributes?.url;
      if (!a.title || !/^\d{4}-\d{2}-\d{2}$/.test(a.date || '') || !file) continue;
      classes.push({ id: `${src.id}:${d.id}`, teacherId: src.teacherId, title: String(a.title).trim(), date: `${a.date}T12:00:00.000Z`, durationSec: 0, audioUrl: new URL(file, origin).href, image: '', link: `${origin}/halacha/${d.id}`, topic: src.topic || 'Halakha', kind: 'audio' });
      added++;
    }
    console.log(`✓ ${src.name}: ${added} recordings (of ${found.length} listed)`);
  } catch (e) { console.log(`  ! ${src.name}: could not be read (${String(e.message).split('\n')[0]}); its recordings are missing from this update`); }
}

// ---- A teacher's own Google Drive folder of recordings (content/settings.json → drive) ----------------------------------
// The folder is listed by hand (the "List a teacher's Drive folder" workflow) into content/drive/<teacher>.json. The
// recordings stay in the teacher's Drive and play from there. Drive's shared page gives no dates, so each recording
// gets a placeholder date before 1990 that only keeps the series in its own order (first recording first on the
// teacher's page); the app shows no date for these.
for (const src of settings.drive || []) {
  try {
    if (!teachers.some((t) => t.id === src.teacherId)) throw new Error(`no teacher "${src.teacherId}"`);
    const listed = await json(`content/drive/${src.teacherId}.json`);
    const files = [...listed.files].sort((a, b) => (a.path + a.name).localeCompare(b.path + b.name, 'en', { numeric: true }));
    const base = Date.UTC(1980, 0, 1);
    files.forEach((f, i) => {
      const name = f.name.replace(/\.[A-Za-z0-9]{2,4}$/, '').trim();
      classes.push({ id: `gd:${f.id}`, teacherId: src.teacherId, title: `${src.prefix ? src.prefix + ' ' : ''}${name}`, date: f.created || new Date(base + (files.length - i) * 60000).toISOString(), durationSec: 0,
        audioUrl: `https://drive.usercontent.google.com/download?id=${f.id}&export=download&confirm=t`, image: '', link: `https://drive.google.com/file/d/${f.id}/view`, topic: src.topic || null, kind: 'audio' });
    });
    console.log(`✓ ${teachers.find((t) => t.id === src.teacherId).name}: ${files.length} recordings from Google Drive`);
  } catch (e) { console.log(`  ! Drive folder for ${src.teacherId}: ${String(e.message).split('\n')[0]}`); }
}

// ---- A shul's own site of recordings (content/settings.json → shulSites), added with the shul's agreement -----------
// The site's "Shiurim" page reads this list; the app reads the same one. Each recording stays on the shul's site and
// plays from there. A rabbi already on our list (exact name) keeps his page; any other rabbi the shul lists gets one.
for (const src of settings.shulSites || []) {
  try {
    const origin = new URL(src.api).origin; const found = [];
    for (let page = 1, pages = 1; page <= pages && page <= 200; page++) {
      const res = await fetch(`${src.api}?sort=newest&limit=40&page=${page}`, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`${res.status}`);
      const j = await res.json();
      pages = Number(j.pages) || 1;
      const list = Array.isArray(j) ? j : j.items || j.shiurim || j.data || j.results || Object.values(j).find(Array.isArray) || [];
      if (!list.length) break;
      found.push(...list);
    }
    const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9\u0590-\u05ff]+/g, ' ').trim();
    const have = new Set(classes.map((c) => `${c.teacherId}|${norm(c.title)}`));
    let added = 0, same = 0; const by = new Map();
    for (const it of found) {
      const r = typeof it.rabbi === 'string' ? JSON.parse(it.rabbi) : it.rabbi;
      const name = String(r?.name || '').trim(), when = String(it.recorded_at || it.created_at || '').slice(0, 10);
      if (!/^Rabbi /.test(name) || !it.title || !it.audio_url || !/^\d{4}-\d{2}-\d{2}$/.test(when) || it.published === false) continue;
      let t = teachers.find((x) => x.name === name);
      if (!t) { t = { id: String(r.slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, title: src.name, bio: '', photo: '', affiliations: [src.name], feed: '', podcastName: '', defaultTopic: '' }; if (teachers.some((x) => x.id === t.id)) t.id = `${src.id}-${t.id}`; teachers.push(t); }
      if (have.has(`${t.id}|${norm(it.title)}`)) { same++; continue; }
      const cat = typeof it.category === 'string' ? it.category : it.category?.name || '';
      classes.push({ id: `${src.id}:${it.id}`, teacherId: t.id, title: String(it.title).trim(), date: `${when}T12:00:00.000Z`, durationSec: Number(it.duration_sec) || 0, audioUrl: new URL(it.audio_url, origin).href, image: '', link: `${origin}/browse`,
        topic: topicFor(it.title, /parasha|perasha/i.test(cat) ? 'Perasha' : /halach|halakh/i.test(cat) ? 'Halakha' : null), kind: 'audio' });
      added++; by.set(name, (by.get(name) || 0) + 1);
    }
    console.log(`✓ ${src.name} site: ${added} recordings (of ${found.length} listed${same ? `; ${same} already in the app` : ''}) — ${[...by].map(([n, c]) => `${n} ${c}`).join(' · ')}`);
  } catch (e) { console.log(`  ! ${src.name} site: could not be read (${String(e.message).split('\n')[0]}); its recordings are missing from this update`); }
}

// ---- The old site's own archive ---------------------------------------------------------------------
const docs = [];
{
  const old = await json('content/old-archive.json').catch(() => []);
  // The old site filed a few classes under the wrong teacher. Each correction is listed with its reason.
  const fixes = new Map((await json('content/archive-fixes.json').catch(() => [])).map((f) => [f.id, f.by]));
  for (const o of old) if (fixes.has(o.id)) o.by = fixes.get(o.id);
  const sca = () => { if (!teachers.some((x) => x.id === 'sca')) teachers.push({ id: 'sca', name: 'Sephardic Community Alliance', title: 'Classes and events from the SCA', bio: '', photo: '', affiliations: [], feed: '', defaultTopic: '' }); return 'sca'; };
  const nameOf = (id) => teachers.find((t) => t.id === id)?.name || '';
  const pairs = pairUp(old, classes, (c, by) => !!by && c.teacherId !== 'sca' && !!nameOf(c.teacherId) && !samePerson(nameOf(c.teacherId), by));
  // 1. A video the app already has but could not attribute: the old site knows who gave it.
  let named = 0;
  for (const [o, c] of pairs) if (c.teacherId === 'sca' && o.by) { const id = whoNamed(o.by); if (id) { c.teacherId = id; named++; } }
  // 3 (below, after 2). Written pieces: the old site's PDFs, listed with their teacher and opened from the old storage.
  for (const o of old) if (o.type === 'document' && o.active && /\.pdf$/i.test(o.file || '')) docs.push({ id: `old:${o.id}`, teacherId: whoNamed(o.by) || sca(), title: o.title, date: o.date || '', url: STORAGE + o.file });
  docs.sort((a, b) => b.date.localeCompare(a.date));
  // 2. Classes that exist only on the old system, played from its storage.
  let added = 0, skipped = 0;
  for (const o of old) {
    if (pairs.has(o)) continue;
    if (!playable(o)) { skipped++; continue; }
    const flag = o.minhag ? 'Minhag of the Week' : o.israel ? 'Land of Israel' : o.when === 'daf_yomi' ? 'Daf Yomi' : o.when === 'perashat_hashabua' ? 'Perasha' : null;
    classes.push({ id: `old:${o.id}`, teacherId: whoNamed(o.by) || sca(), title: o.title, date: `${o.date || '1990-01-01'}T12:00:00.000Z`, durationSec: o.sec || 0,
      audioUrl: STORAGE + o.file, image: '', link: '', topic: topicFor(o.title, null) || flag, kind: 'audio', ...(o.type === 'video' ? { film: true } : {}) });
    added++;
  }
  if (old.length) console.log(`✓ Old site's archive: ${old.length} uploaded items — ${pairs.size} already here from YouTube or a feed (${named} of them now filed under their teacher), ${added} added from the old storage, ${skipped} not added as classes (inactive, a format phones cannot play, or a document); ${docs.length} written pieces listed`);
  console.log(`  Still filed under the SCA itself: ${classes.filter((c) => c.teacherId === 'sca').length} classes`);
}
// ---- Instagram videos ----------------------------------------------------------
// Two ways in. Accounts listed under "instagram" in content/settings.json are read on their own, through Instagram's
// official lookup of public professional accounts (needs INSTAGRAM_TOKEN and INSTAGRAM_USER_ID). What is found is kept
// in content/instagram-found.json, so the videos stay in the app if the key lapses. A single video can also be listed
// by its link ("App - Instagram" tab, or content/instagram.json). The app plays each in Instagram's own embedded player.
{
  const found = await json('content/instagram-found.json').catch(() => ({}));
  const accounts = settings.instagram || [];
  const { INSTAGRAM_TOKEN: token, INSTAGRAM_USER_ID: asker } = process.env;
  if (accounts.length && !(token && asker)) console.log(`· Instagram: ${accounts.length} account(s) listed, waiting for INSTAGRAM_TOKEN and INSTAGRAM_USER_ID`);
  if (accounts.length && token && asker) {
    const get = async (url) => (await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) })).json().catch(() => ({ error: { message: 'no answer' } }));
    for (const a of accounts) {
      const name = String(a.username || '').replace(/^@/, '');
      const had = found[name] || [];
      // The whole account the first time; after that only the newest page.
      const { videos, problem } = await accountVideos(get, asker, name, had.length ? 1 : 20).catch((e) => ({ videos: [], problem: e.message }));
      if (problem) warnings.push(`Instagram @${name} — ${problem}`);
      const fresh = videos.filter((v) => !had.some((h) => h.code === v.code));
      found[name] = [...fresh, ...had];
      if (!problem) console.log(`✓ Instagram @${name}: ${found[name].length} videos${fresh.length ? ` (${fresh.length} new)` : ''}${found[name][0] ? ` — newest: "${found[name][0].title.slice(0, 50)}" (${found[name][0].date})` : ''}`);
    }
    await writeFile(new URL('content/instagram-found.json', root), JSON.stringify(found, null, 1) + '\n');
  }
  const auto = accounts.flatMap((a) => (found[String(a.username || '').replace(/^@/, '')] || []).map((v) => ({ link: `https://www.instagram.com/reel/${v.code}/`, teacher: a.teacher, title: v.title, date: v.date })));
  // A hand-listed video comes first, so its title and teacher win over the automatic ones.
  const rows = [...(await json('content/instagram.json').catch(() => [])), ...((await staffTab('instagram')) || []), ...auto];
  const seen = new Set(); let added = 0;
  for (const r of rows) {
    const code = instagramCode(r.link);
    if (!code || seen.has(code)) continue;
    const teacherId = whoNamed(r.teacher);
    if (!teacherId) { warnings.push(`Instagram — no teacher called "${r.teacher}", so ${code} was not added`); continue; }
    seen.add(code);
    const name = teachers.find((t) => t.id === teacherId)?.name || r.teacher;
    const day = isoDate(r.date) || now.toISOString().slice(0, 10);
    const title = r.title || `A short video from ${name}`;
    classes.push({ id: `ig:${code}`, teacherId, title, date: `${day}T17:00:00.000Z`, durationSec: 0, audioUrl: '', instagram: code, image: '', link: `https://www.instagram.com/reel/${code}/`, topic: topicFor(title, null), kind: 'video' });
    added++;
  }
  if (rows.length) console.log(`✓ Instagram: ${added} videos listed`);
}
// ---- Spotify shows ---------------------------------------------------------------
// A teacher's main "feed" may be a Spotify show, and "spotify" in content/settings.json lists more shows by teacher
// name. They are read last, so that an episode the app already has from the teacher's own podcast, SoundCloud or
// YouTube is not added a second time: the same title, or the same length within a few days, counts as the same class.
{
  for (const x of settings.spotify || []) {
    if (!spotify) break;
    const id = whoNamed(x.teacher);
    const t = teachers.find((y) => y.id === id);
    if (t) spotifyShows.push({ t, url: x.url }); else warnings.push(`Spotify — no teacher called "${x.teacher}", so ${x.url} was not read`);
  }
  const plain = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9\u0590-\u05ff]+/g, ' ').trim();
  const day = (d) => Date.parse(d) / 86400000;
  const mine = new Map();
  for (const c of classes) { if (!mine.has(c.teacherId)) mine.set(c.teacherId, []); mine.get(c.teacherId).push({ title: plain(c.title), raw: c.title, sec: c.durationSec, day: day(c.date) }); }
  const spotifyFound = await json('content/spotify-found.json').catch(() => ({}));
  let spotifySaved = false, spotifyPaused = '', spotifyAsked = 0;
  // The public podcast feed behind each Spotify show, where one exists, and the audio file for each episode in it.
  const feeds = await json('content/spotify-feeds.json').catch(() => ({}));
  let feedsSaved = false, feedLooks = 0, ownAudio = 0, spotifyOnly = 0;
  // Feed links staff pasted in the "App - Spotify feeds" tab, by show. An Apple Podcasts link works too.
  const hints = await json('content/spotify-feed-hints.json').catch(() => ({}));
  const pasted = new Map([...Object.entries(hints).filter(([k, v]) => !k.startsWith('_') && typeof v === 'string'), ...((await staffTab('feeds')) || []).filter((r) => r.feed && showId(r.spotify)).map((r) => [showId(r.spotify), r.feed.trim()])]);
  const seenShow = new Set();
  for (const { t, url } of spotifyShows) {
    if (seenShow.has(showId(url))) continue;
    seenShow.add(showId(url));
    // What was found is kept in content/spotify-found.json. A show already known is only asked for its newest page,
    // and if Spotify refuses this hour the classes found earlier stay in the app.
    const sid = showId(url), kept = spotifyFound[sid];
    let show = kept;
    try {
      if (spotifyPaused) throw new Error(spotifyPaused);
      // Spotify allows a small app few questions. A show already on file is looked at again only every six hours, at
      // most twelve shows in one update, and not at all until a pause Spotify asked for has passed.
      if (kept && (Date.now() < (spotifyFound._pausedUntil || 0) || Date.now() - (kept.checkedAt || 0) < 6 * 3600e3 || spotifyAsked >= 12)) throw new Error('not due');
      spotifyAsked++;
      const fresh = await showEpisodes(spotify, sid, kept ? 1 : 40);
      const ids = new Set(fresh.episodes.map((e) => e.id));
      show = spotifyFound[sid] = { name: fresh.name, image: fresh.image, checkedAt: Date.now(), episodes: [...fresh.episodes, ...(kept?.episodes || []).filter((e) => !ids.has(e.id))] };
      spotifySaved = true;
    } catch (e) {
      if (e.message === 'not due') { if (!kept) continue; }
      else {
      if (/slow down/.test(e.message)) { spotifyPaused = e.message; const m = /in (\d+) (minutes|seconds)/.exec(e.message); spotifyFound._pausedUntil = Date.now() + (m ? Number(m[1]) * (m[2] === 'minutes' ? 60e3 : 1e3) : 3600e3); spotifySaved = true; }
      warnings.push(`Spotify show ${kept ? 'not refreshed' : 'failed'} for ${t.name}: ${e.message}`);
      console.warn(`! ${t.name}: ${e.message}${kept ? ' — showing what was found before' : ''}`);
      if (!kept) continue;
      }
    }
    // Find the show's public feed (once; looked for again weekly if there was none), and read it when there are episodes
    // whose audio file is not known yet, or once a day. A few shows per update, so no run is slowed by this.
    const fd = feeds[sid] || (feeds[sid] = { rss: '', lookedAt: 0, readAt: 0, audio: {} });
    try {
      const link = pasted.get(sid);
      if (link && fd.pasted !== link && !FIXTURES) {
        fd.pasted = link; feedsSaved = true;
        const appleId = applePodcastId(link);
        const url = appleId ? feedFromAppleLookup(await get(appleLookupUrl(appleId))) : link;
        const items = url ? parseFeed(await get(url)).items : [];
        // A pasted link is still checked against the show's own episodes, so a wrong link cannot put the wrong audio on a class.
        if (isSameShow(show.episodes, items)) { fd.rss = url; fd.audio = matchEpisodes(show.episodes, items); fd.readAt = Date.now(); console.log(`  ✓ feed link from the sheet for "${show.name.trim()}": ${Object.keys(fd.audio).length} of ${show.episodes.length} episodes`); }
        else { warnings.push(`Spotify feeds tab: the feed link for "${show.name.trim()}" does not have the same episodes as the show, so it was not used`); console.warn(`  ! pasted feed for "${show.name.trim()}" does not match the show`); }
      }
      if (!fd.rss && Date.now() - fd.lookedAt > 7 * 86400e3 && feedLooks < 20 && !FIXTURES) {
        feedLooks++; fd.lookedAt = Date.now(); feedsSaved = true;
        const tried = [];
        for (const term of [show.name.trim(), `${show.name.trim()} ${t.name.replace(/^(Rabbi Dr\.|Rabbi|Mrs\.|Mr\.|Dr\.) /, '')}`]) {
          for (const cand of candidates(await get(appleSearchUrl(term)), show.name)) {
            if (tried.includes(cand.url)) continue;
            tried.push(cand.url);
            const items = parseFeed(await get(cand.url)).items;
            if (isSameShow(show.episodes, items)) { fd.rss = cand.url; fd.audio = matchEpisodes(show.episodes, items); fd.readAt = Date.now(); break; }
          }
          if (fd.rss) break;
        }
        console.log(fd.rss ? `  ✓ feed found for "${show.name.trim()}": ${fd.rss} (${Object.keys(fd.audio).length} of ${show.episodes.length} episodes)` : `  · no public feed found for "${show.name.trim()}" (${tried.length} looked at)`);
      } else if (fd.rss && !FIXTURES && feedLooks < 20 && (show.episodes.some((e) => !fd.audio[e.id]) ? Date.now() - fd.readAt > 3600e3 : Date.now() - fd.readAt > 86400e3)) {
        feedLooks++;
        fd.audio = { ...fd.audio, ...matchEpisodes(show.episodes, parseFeed(await get(fd.rss)).items) }; fd.readAt = Date.now(); feedsSaved = true;
      }
    } catch (e) { console.warn(`  ! feed for "${show.name.trim()}": ${e.message}`); }
    try {
      if (!t.photo) t.photo = show.image;
      const have = mine.get(t.id) || (mine.set(t.id, []), mine.get(t.id));
      let added = 0, same = 0; const pairs = [];
      for (const e of show.episodes) {
        const title = plain(e.title), d = day(e.date);
        // The same class twice means one of three things. (1) The same title with the same length or the same week —
        // a parasha title comes round every year, so the title alone is not enough. (2) Against the teacher's other
        // sources: much the same title (half its words shared), within 1% in length, posted within four days.
        // (3) Against the teacher's other sources: a class of five minutes or more, the same length to two seconds,
        // within three days. Short daily clips never match on length alone.
        const near = (h, by) => e.durationSec > 0 && h.sec > 0 && Math.abs(h.sec - e.durationSec) <= by;
        const words = new Set(title.split(' ').filter((w) => w.length > 1));
        const alike = (h) => { const hw = h.title.split(' ').filter((w) => w.length > 1); const both = hw.filter((w) => words.has(w)).length; return both >= 2 && both / Math.max(1, Math.min(hw.length, words.size)) >= 0.5; };
        const sameWords = (h) => { const hw = [...new Set(h.title.split(' ').filter((w) => w.length > 1))]; const small = hw.length <= words.size ? hw : [...words]; const big = hw.length <= words.size ? words : new Set(hw); return small.length >= 3 && small.every((w) => big.has(w)); };
        const twin = have.find((h) => (title.length > 5 && h.title === title && (near(h, Math.max(3, e.durationSec * 0.01)) || Math.abs(h.day - d) <= 3))
          || (!h.spotify && near(h, Math.max(3, e.durationSec * 0.01)) && Math.abs(h.day - d) <= 4 && alike(h))
          || (!h.spotify && e.durationSec >= 300 && near(h, 2) && Math.abs(h.day - d) <= 3)
          // (4) Put up again later under a rearranged title ("Yitro 2026 - Sinai…" / "Sinai… | Yitro 2026"): a class of
          // five minutes or more, within 1% in length, where every word of the shorter title is in the longer one.
          || (!h.spotify && e.durationSec >= 300 && near(h, Math.max(3, e.durationSec * 0.01)) && sameWords(h)));
        const dup = !!twin;
        if (twin && same < 2) pairs.push(`"${e.title.slice(0, 44)}" = "${twin.raw.slice(0, 44)}"`);
        if (dup) { same++; continue; }
        have.push({ title, raw: e.title, sec: e.durationSec, day: d, spotify: true });
        // With the audio file in hand the class plays in the app's own player; without it, in Spotify's.
        const audioUrl = fd.audio[e.id] || '';
        if (audioUrl) ownAudio++; else spotifyOnly++;
        const [guest, ...others] = speakersIn(t, e.title); // on a show with many speakers, the one the title names
        if (guest) spokenBy.set(`${t.name} → ${teachers.find((x) => x.id === guest)?.name}`, (spokenBy.get(`${t.name} → ${teachers.find((x) => x.id === guest)?.name}`) || 0) + 1);
        classes.push({ id: `sp:${e.id}`, teacherId: guest || t.id, ...(t.show ? { show: t.id } : {}), ...(others.length ? { also: others } : {}), title: e.title, date: e.date, durationSec: e.durationSec, audioUrl, ...(audioUrl ? {} : { spotify: e.id }), image: '', link: e.link, topic: topicFor(e.title, null) || topicFor(show.name, t.defaultTopic || null), kind: 'audio' });
        added++;
      }
      console.log(`✓ ${t.name}: ${added} episodes on Spotify ("${show.name.trim()}")${same ? ` — ${same} left out, already in the app, e.g. ${pairs.join('; ')}` : ''}`);
    } catch (e) {
      warnings.push(`Spotify show failed for ${t.name}: ${e.message}`);
      console.warn(`! ${t.name}: ${e.message}`);
    }
  }
  if (spotifySaved) await writeFile(new URL('content/spotify-found.json', root), JSON.stringify(spotifyFound, null, 1) + '\n');
  if (feedsSaved) await writeFile(new URL('content/spotify-feeds.json', root), JSON.stringify(feeds, null, 1) + '\n');
  if (ownAudio + spotifyOnly) console.log(`✓ Spotify shows: ${ownAudio} episodes play in the app's own player, ${spotifyOnly} still need Spotify's`);
}

classes.sort((a, b) => b.date.localeCompare(a.date));
// AI summaries (made by scripts/ai.mjs): a topic where the title gave none, the parts of the class, and the search index.
const sidOf = (id) => createHash('sha1').update(id).digest('hex').slice(0, 10);
const search = [];
{
  const ai = new Map();
  for (const f of await readdir(new URL('content/ai/', root)).catch(() => [])) {
    if (f.endsWith('.json')) try { ai.set(f.slice(0, -5), JSON.parse(await readFile(new URL('content/ai/' + f, root), 'utf8'))); } catch { warnings.push(`Could not read content/ai/${f}`); }
  }
  let topics = 0, moved = 0;
  for (const c of classes) {
    const a = ai.get(sidOf(c.id));
    if (!a || a.quality === 'poor') continue;
    // A channel video filed under the SCA itself moves to its teacher once the video has named who is teaching.
    // (Never for a series with several presenters: there the video's guess is not reliable, and a summary written around
    // a guessed name is held back until it has been redone.)
    const series = (settings.videoSeries || []).some((s) => c.title.toLowerCase().includes(s.titleHas.toLowerCase()));
    if (series && a.speaker) { if (!samePerson(a.speaker, teachers.find((t) => t.id === c.teacherId)?.name || '')) continue; }
    else if (c.teacherId === 'sca' && a.speaker) { const who = whoIs(a.speaker); if (who) { c.teacherId = who; moved++; } }
    if (!c.topic && TOPICS.includes(topicName(a.topic))) { c.topic = topicName(a.topic); topics++; }
    c.summary = a.summary;
    if (a.chapters?.length) c.chapters = a.chapters.map((x) => [x.at, x.title]);
    search.push({ i: sidOf(c.id), m: a.summary, s: (a.subjects || []).join('; '), q: (a.questions || []).join(' '), c: (a.chapters || []).map((x) => x.about || ''), t: a.terms || '' });
  }
  if (moved) console.log(`✓ ${moved} SCA-channel videos filed under the teacher named in the video`);
  if (ai.size) console.log(`✓ AI summaries: ${search.length} classes searchable by what was said; ${topics} given a topic the title did not show`);
}
// Staff corrections: fix a topic or hide a class.
{
  const rows = [...(await sheetOr('SHEET_OVERRIDES_URL', await json('content/overrides.json'))), ...((await staffTab('fixes')) || [])];
  const fixed = applyOverrides(classes, rows, whoNamed, samePerson, (id) => teachers.find((t) => t.id === id)?.name || '');
  const moved = fixed.moved;
  if (fixed.length !== classes.length || moved) console.log(`✓ Staff fixes: ${classes.length - fixed.length} classes hidden${moved ? `, ${moved} moved to another teacher` : ''}`);
  fixed.problems.forEach((m) => warnings.push('Fix a class — ' + m));
  classes.splice(0, classes.length, ...fixed);
  // Teachers staff chose to hide leave the app along with their classes.
  const gone = new Set(teachers.filter((t) => hiddenTeachers.some((n) => samePerson(t.name, n))).map((t) => t.id));
  if (gone.size) {
    const kept = classes.filter((c) => !gone.has(c.teacherId));
    for (const c of kept) if (c.also) { c.also = c.also.filter((id) => !gone.has(id)); if (!c.also.length) delete c.also; }
    console.log(`✓ Hidden by staff: ${gone.size} teachers and their ${classes.length - kept.length} classes`);
    classes.splice(0, classes.length, ...kept);
    teachers.splice(0, teachers.length, ...teachers.filter((t) => !gone.has(t.id)));
    for (let i = docs.length - 1; i >= 0; i--) if (gone.has(docs[i].teacherId)) docs.splice(i, 1);
  }
}
for (const c of classes) c.topic = topicName(c.topic);
// A short, link-safe id for each class's share page.
for (const c of classes) c.sid = sidOf(c.id);

if (spokenBy.size) console.log(`  Spotify shows, filed under the speaker named in the title: ${[...spokenBy].map(([k, n]) => `${k} ${n}`).join(' · ')}`);
// ---- Weekly schedule --------------------------------------------------------
const nyDay = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now.getTime() + offset * 86400000));
const code = process.env.COMMUNITY_CODE || '';
const sched = await json('content/schedule.json');
// The sheet's "This Week" tab, once it has rows, is the schedule; teachers are written by name there.
// A scheduled class is only shown for the dates someone has entered for it: "First date" to "Last date" (a class that
// meets once has just a first date). A row with no dates is not shown, and a row drops off by itself after its last
// date, so a schedule nobody has kept up disappears instead of going out of date.
const dayFromDate = (iso) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso + 'T12:00:00Z').getUTCDay()];
const weekTab = ((await staffTab('week')) || []).filter((r) => r.title && (dayOf(r.day) || isoDate(r.from))).map((r) => {
  const t = r.teacher ? teachers.find((x) => samePerson(x.name, r.teacher)) : null;
  const from = isoDate(r.from), through = isoDate(r.through) || from; // no last date: that one day only
  return { day: dayOf(r.day) || dayFromDate(from), time: r.time, teacherId: t?.id || '', teacherName: t ? '' : r.teacher, title: r.title, mode: modeOf(r.mode), location: r.location, from, through };
});
const noticeTab = ((await staffTab('notices')) || []).map((n) => ({ date: isoDate(n.date), text: n.text }));
const weeklyRows = weekTab.length ? weekTab : await sheetOr('SHEET_SCHEDULE_URL', sched.weekly);
const noticeRows = noticeTab.length ? noticeTab : await sheetOr('SHEET_NOTICES_URL', sched.notices);
const secret = (v) => {
  if (!v) return '';
  if (!code) { warnings.push('A private address or Zoom link was left out because COMMUNITY_CODE is not set.'); return ''; }
  return lock(v, code);
};
{ const undated = weeklyRows.filter((r) => r.title && !r.from).length; if (undated) warnings.push(`This Week: ${undated} scheduled ${undated === 1 ? 'class has' : 'classes have'} no First date, so ${undated === 1 ? 'it is' : 'they are'} not shown. Add dates in the "App - This Week" tab.`); }
const schedule = {
  weekly: weeklyRows.filter((r) => r.day && r.title && r.from && r.through >= nyDay(0) && r.from <= nyDay(13)).map((r) => ({
    day: r.day, time: r.time || '', teacherId: r.teacherId || '', teacherName: r.teacherName || '', title: r.title, from: r.from, through: r.through,
    mode: r.mode || 'inperson', location: r.location || '',
    // Zoom links and home addresses never go out in the clear.
    lockedZoom: secret(r.zoomUrl), lockedAddress: secret(r.privateAddress),
  })),
  // Announcements only. Dedications are not shown: the classes are the teachers' own, not the SCA's to dedicate.
  notices: noticeRows.filter((n) => n.date && n.text).map((n) => ({ date: n.date, text: n.text })),
};

// ---- Community resources ------------------------------------------------------
// Listed in content/resources.json (organizations with public numbers) and, when SHEET_RESOURCES_URL is set, read from
// the SCA Community Resources Google Sheet, one tab per category. People's own numbers and emails are never stored in
// this repository: they come from the Sheet at build time and are locked with the community code.
async function resourceSheet() {
  const link = process.env.SHEET_RESOURCES_URL;
  if (!link || FIXTURES) return [];
  const id = link.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1];
  if (!id || /\/pub\?|output=csv/.test(link)) return parseCsv(await get(link)); // a single published CSV tab
  const rows = [];
  for (const tab of settings.resourceSheetTabs || settings.resourceCategories) {
    try { rows.push(...resourceRows(await get(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(tab)}`), settings.resourceCategories)); }
    catch (e) { warnings.push(`Resources tab "${tab}" could not be read: ${e.message.replace(id, '…')}`); }
  }
  return rows;
}
const open = new Set((settings.openResourceCategories || []).map(sameName));
const seenResource = new Set();
const resources = [...(await resourceSheet().catch((e) => { warnings.push('Resources sheet unavailable: ' + e.message.split(' ')[0]); return []; })), ...(await json('content/resources.json'))]
  .filter((r) => r.category && r.name)
  .filter((r) => { const k = sameName(r.category) + '|' + sameName(r.name); if (seenResource.has(k)) return false; seenResource.add(k); return true; })
  .map((r) => {
    // Until SCA sets a community code, every listing is shown openly (SCA's choice); with a code, people's own details are locked.
    const isOpen = !code || open.has(sameName(r.category));
    return { category: r.category, name: r.name, area: r.area || '', note: r.note || '', open: isOpen,
      phone: isOpen ? r.phone || '' : '', email: isOpen ? r.email || '' : '', lockedPhone: isOpen ? '' : secret(r.phone), lockedEmail: isOpen ? '' : secret(r.email) };
  });
console.log(`✓ Community resources: ${resources.length} listings (${resources.filter((r) => !r.open).length} with details locked by the community code)`);

// ---- Erub ---------------------------------------------------------------------
const now = new Date();
const erub = [];
for (const e of settings.erub) {
  let r = { status: 'unknown', date: null, fresh: false };
  if (!FIXTURES) {
    try { r = (e.id === 'brooklyn' ? parseBrooklyn : parseDeal)(await get(e.url), now); }
    catch (err) { warnings.push(`Erub check failed for ${e.name}: ${err.message}`); }
  }
  erub.push({ ...e, ...r });
  console.log(`${r.status === 'unknown' ? '!' : '✓'} Erub ${e.short}: ${r.status}${r.date ? ' (' + r.date + ')' : ''}${r.fresh ? '' : ' — not shown as current'}`);
}

// ---- This week's shortcuts ------------------------------------------------------
// Dates are New York calendar dates. The daf is listed for several days so the app is right at midnight between rebuilds.
const nyDate = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now.getTime() + offset * 86400000));
let shortcuts = { daf: {}, perasha: null, holiday: null };
try {
  for (let i = -1; i <= 4; i++) shortcuts.daf[nyDate(i)] = dafFor(nyDate(i));
  Object.assign(shortcuts, weekInfo(nyDate(0)));
  console.log(`✓ Shortcuts: daf ${shortcuts.daf[nyDate(0)].tractate} ${shortcuts.daf[nyDate(0)].page}, perasha ${shortcuts.perasha?.name}, next holiday ${shortcuts.holiday?.name} (${shortcuts.holiday?.date})`);
} catch (e) { warnings.push(`Shortcuts failed: ${e.message}`); }

// ---- Schools and shuls -----------------------------------------------------------------------------
// A teacher with no affiliations listed gets them from their title ("Rabbi, Congregation Beth Torah"), named the way
// the old site's affiliates list names them. Yeshivah of Flatbush is not an SCA affiliate but is where many teach.
const AFFILIATION = [
  [/beth torah/i, 'Beth Torah'], [/mikdash eliyahu/i, 'Mikdash Eliyahu'], [/barkai/i, 'Barkai Yeshivah'], [/kol israel/i, 'Kol Israel Congregation'],
  [/b[e]?nei yitz?c?hak/i, 'Bnei Yitzhak'], [/ahaba ve ahva/i, 'Ahaba Ve Ahva'], [/moreshet yerushalayim/i, 'Yeshivat Moreshet Yerushalayim'],
  [/sephardic rabbinical college/i, 'Sephardic Rabbinical College'], [/sephardic synagogue(?! of elberon)/i, 'Sephardic Synagogue'], [/hillel yeshiva/i, 'Hillel Yeshivah'],
  [/magen david yeshiva/i, 'Magen David Yeshivah'], [/magen david,? (of )?west deal/i, 'Magen David of West Deal'], [/magen david of manhattan/i, 'Magen David of Manhattan'],
  [/safra synagogue of nj/i, 'Edmond J. Safra Synagogue of Deal'], [/edmond j\.? safra synagogue nyc/i, 'Congregation Beit Edmond'], [/midreshet eshel/i, 'Eshel Sephardic Midrasha'],
  [/allegra franco/i, 'Allegra Franco Bet Midrash & Career Fellowship'], [/ohel (shlomo and david|david and shlomo)/i, 'Ohel David and Shlomo Congregation of Manhattan Beach'],
  [/bet rachel/i, 'Bet Rachel'], [/tanach study/i, 'Tanach Study'], [/sam school|sephardic academy of manhattan/i, 'Sephardic Academy of Manhattan'],
  [/yeshivah? of flatbush|flatbush (high school|hs|es|middle)/i, 'Yeshivah of Flatbush'],
];
for (const t of teachers) if (!t.affiliations.length && t.title) t.affiliations = [...new Set(AFFILIATION.filter(([re]) => re.test(t.title)).map((x) => x[1]))];

// The app only needs to know that an entry is a show, not its matching rules.
for (const t of teachers) if (t.show) t.show = true;
const out = {
  shortcuts,
  generatedAt: now.toISOString(), topics: TOPICS, teachers, classes, docs, schedule, resources, erub,
  resourceCategories: settings.resourceCategories,
  analytics: settings.analytics || null,
  links: { giveLively: settings.giveLivelyUrl, officeEmail: settings.officeEmail, newsletter: settings.newsletterUrl, addressContact: settings.addressContact || null, connect: settings.connect || [] },
  hasLockedDetails: !!code,
};
await mkdir(new URL('public/data/', root), { recursive: true });
// The weekly Shabbat Reader (divrei Torah from the shuls' newsletters). It is published only when an issue has been put
// in content/reader/current.json; until then the app shows no sign of it.
const readerIssue = await json('content/reader/current.json').catch(() => null);
if (readerIssue?.sections?.length || readerIssue?.letters?.length) {
  readerIssue.sections ||= [];
  await writeFile(new URL('public/data/reader.json', root), JSON.stringify(readerIssue));
  out.reader = { label: readerIssue.label || '', letters: readerIssue.letters?.length || 0, pieces: [...readerIssue.sections, ...(readerIssue.closing || [])].reduce((n, x) => n + x.pieces.length, 0) };
  console.log(`✓ Shabbat Reader: ${out.reader.pieces} pieces (${out.reader.label})`);
}
await writeFile(new URL('public/data/app.json', root), JSON.stringify(out));
// Loaded by the phone only when someone searches.
// The words said in each class are the bulk of this file (up to 1,200 a class), and the phone has to download and sort
// through all of it. A word said in a quarter of all classes does not help find one, and the long tail of words said
// once adds little: each class keeps its 220 most-said words that are not common across the library. This cut the
// file to under half; without it the full library would be a download of tens of megabytes.
{
  const wordsOf = (t) => (Array.isArray(t) ? t : String(t || '').split(/[\s,;]+/)).filter(Boolean);
  const seenIn = new Map();
  for (const e of search) for (const w of new Set(wordsOf(e.t))) seenIn.set(w, (seenIn.get(w) || 0) + 1);
  const tooCommon = Math.max(8, search.length * 0.25);
  let before = 0, after = 0;
  for (const e of search) { const all = wordsOf(e.t); before += all.length; const kept = all.filter((w) => (seenIn.get(w) || 0) <= tooCommon).slice(0, 220); after += kept.length; e.t = kept.join(' '); }
  if (search.length) console.log(`✓ Search words: ${search.length} classes, ${Math.round(before / search.length)} words a class cut to ${Math.round(after / search.length)}.`);
}
await writeFile(new URL('public/data/search.json', root), JSON.stringify(search.filter((s) => classes.some((c) => c.sid === s.i))));
console.log(`\nWrote public/data/app.json — ${teachers.length} teachers, ${classes.length} classes, ${schedule.weekly.length} weekly classes.`);
[...new Set(warnings)].forEach((w) => console.warn('! ' + w));
// A total wipe-out (every feed failed) should fail the run so the last good site stays up.
if (!FIXTURES && teachers.some((t) => t.feed) && classes.length === 0) { console.error('No classes from any feed — refusing to publish an empty app.'); process.exit(1); }
