import type { AppData, ClassItem } from './types';
import type { Prefs } from './store';
import { buildIndex, searchIndex, parashaQuery, titleNamesParasha, type Index, type Parasha } from './search';

export const matchesTopic = (classTopic: string | null, chosen: string) => classTopic === chosen || (chosen === 'Gemara' && classTopic === 'Daf Yomi');

export function minutes(sec: number) {
  if (!sec) return '';
  const m = Math.max(1, Math.round(sec / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr ${m % 60 ? `${m % 60} min` : ''}`.trim();
}
// How long a class is, for a label. Under a quarter of an hour the exact time is given (4:33 and not 5 min), so a
// class listed as under five minutes visibly is; longer ones round to minutes.
// One way of saying how long a class is, everywhere: "11 min", "1 hr 5 min". (Short ones used to read 10:40 beside "46 min".)
export const lengthOf = (sec: number) => (!sec ? '' : minutes(sec));
export const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(r).padStart(2, '0')}`;
};
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const daysAgo = (iso: string, now = new Date()) => Math.round((dayStart(now) - dayStart(new Date(iso))) / 86400000);
// A recording with no known date (a teacher's Drive folder lists none) is given a placeholder year before 1990 that only
// keeps the series in order; no date is shown for it.
export const undated = (iso: string) => !iso || iso < '1990';
export function when(iso: string, now = new Date()) {
  if (undated(iso)) return '';
  const d = daysAgo(iso, now);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  // Everything older is a plain date. ("6 days ago" beside "Dec 17" read as two different kinds of thing.)
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d > 300 ? 'numeric' : undefined });
}
export const initials = (name: string) => {
  const w = name.replace(/^(Rabbi|Mrs\.|Ms\.|Mr\.|Dr\.|Hacham)\s+/i, '').replace(/^Dr\.\s+/i, '').split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
};

// Feed order: followed teachers' new classes, then picked or learned topics, then newest. Simple rules on purpose.
export function rank(data: AppData, prefs: Prefs, now = new Date()): ClassItem[] {
  const score = (c: ClassItem) => {
    const age = Math.max(0, daysAgo(c.date, now));
    let s = -Math.min(60, age * 2);
    if (age === 0) s += 15;
    if (prefs.following.includes(c.teacherId)) s += 50;
    if (c.topic && prefs.topics.some((t) => matchesTopic(c.topic, t))) s += 20;
    if (prefs.heard?.[c.id]) s -= 300; // already heard: still there, but after everything new
    s += (prefs.learned['t:' + c.teacherId] || 0) + (c.topic ? prefs.learned['k:' + c.topic] || 0 : 0);
    return s;
  };
  return [...data.classes].map((c) => [score(c), c] as const).sort((a, b) => b[0] - a[0] || b[1].date.localeCompare(a[1].date)).map((x) => x[1]);
}

// `path` is either an in-app route ('/teacher/x') or a share page ('c/abc.html') that shows a preview in WhatsApp and Messages.
export async function shareLink(title: string, path: string) {
  const base = location.href.split('#')[0].replace(/[^/]*$/, '');
  const url = path.startsWith('/') ? base + '#' + path : base + path;
  try {
    if (navigator.share) { await navigator.share({ title, text: title, url }); return 'shared'; }
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch { return 'cancelled'; }
}

export const classShare = (c: ClassItem) => (c.sid ? `c/${c.sid}.html` : '/class/' + encodeURIComponent(c.id));

// Classes posted by followed teachers since this person last checked.
export function newFromFollowed(data: AppData, prefs: Prefs) {
  const since = prefs.seenAt || new Date(new Date(data.generatedAt).getTime() - 3 * 86400000).toISOString();
  return data.classes.filter((c) => prefs.following.includes(c.teacherId) && c.date > since).slice(0, 30);
}

// Podcast artwork is often a 3000-pixel original. Phones (iPhones especially) run out of memory decoding many of those,
// so ask SoundCloud's image server for a size that fits the screen.
export const sized = (url: string | undefined, px: 200 | 500) =>
  url ? url.replace(/(sndcdn\.com\/.*)-(?:original|large|crop|t\d+x\d+)\.(jpe?g|png)/i, `$1-t${px}x${px}.$2`) : url;

// One search index per class list, built the first time it is needed and reused by Explore and the feed.
const indexes = new WeakMap<object, { full: Index; titles: Index }>();
function indexFor(data: AppData) {
  let ix = indexes.get(data.classes);
  if (!ix) {
    const name = new Map(data.teachers.map((t) => [t.id, t.name]));
    ix = { full: buildIndex(data.classes.map((c) => `${c.title} ${name.get(c.teacherId) || ''} ${c.topic || ''}`)), titles: buildIndex(data.classes.map((c) => c.title)) };
    indexes.set(data.classes, ix);
  }
  return ix;
}
// Classes matching what someone typed (title, teacher or topic, any spelling), in the app's order.
// Classes whose titles name one parasha. Worked out once per parasha and class list.
const byParasha = new WeakMap<object, Map<string, ClassItem[]>>();
function parashaClasses(data: AppData, p: Parasha) {
  let m = byParasha.get(data.classes);
  if (!m) byParasha.set(data.classes, (m = new Map()));
  let list = m.get(p.id);
  if (!list) { const docs = indexFor(data).titles.docs; list = data.classes.filter((_, i) => titleNamesParasha(docs[i], p)); m.set(p.id, list); }
  return list;
}
// A search that is exactly a parasha's name is answered from the parasha list, so Home, Explore and the weekly
// shortcut all agree. Anything else goes through the forgiving search.
export const findClasses = (data: AppData, query: string) => { const p = parashaQuery(query); return p ? parashaClasses(data, p) : searchIndex(indexFor(data).full, query).map((i) => data.classes[i]); };
// The perasha to show: this week's until Shabbat ends in New York, then next week's.
export const perashaNow = (data: AppData, now = new Date()) => {
  const sc = data.shortcuts;
  return sc?.perasha?.ends && sc.perashaNext && now.getTime() >= new Date(sc.perasha.ends).getTime() ? sc.perashaNext : sc?.perasha || null;
};

// Classes whose title names this perasha or holiday as a whole word.
export const classesNaming = (data: AppData, name: string) => { const p = parashaQuery(name); return p ? parashaClasses(data, p) : searchIndex(indexFor(data).titles, name, true).map((i) => data.classes[i]); };

// Classes that play in someone else's embedded player (Instagram's, Spotify's) rather than the app's own.
export const embedSrc = (c: { instagram?: string; spotify?: string }) => (c.instagram ? `https://www.instagram.com/reel/${c.instagram}/embed/` : c.spotify ? `https://open.spotify.com/embed/episode/${c.spotify}?utm_source=generator&theme=0` : '');

// What Community resources holds, said from the real list: its first few categories.
export const resourceLine = (data: AppData) => { const c = data.resourceCategories || []; return c.length ? c.slice(0, 3).join(', ') + (c.length > 3 ? ' and more' : '') : 'Community contacts and services'; };
