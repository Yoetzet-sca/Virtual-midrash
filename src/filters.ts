// The filters someone has chosen (format, length, what to show, topic, order). One set for the whole app, so it is the
// same on Home and in Search and is still there after pressing Back. It lasts until the app is reloaded.
import { useSyncExternalStore } from 'react';
import type { ClassItem } from './types';
import type { Prefs } from './store';
import { matchesTopic } from './util';

export type Filters = { format: 'all' | 'audio' | 'video' | 'kol' | 'youtube' | 'instagram' | 'spotify' | 'reading'; length: string[]; show: string[]; topic: string; sort: 'recent' | 'short' | 'long' };
export const NONE: Filters = { format: 'all', length: [], show: [], topic: '', sort: 'recent' };
let state: Filters = NONE;
const subs = new Set<() => void>();
export const setFilters = (patch: Partial<Filters>) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
export const useFilters = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
// How many filters are on (the order classes come in is not a filter).
export const activeCount = (f: Filters) => (f.format !== 'all' ? 1 : 0) + f.length.length + f.show.length + (f.topic ? 1 : 0);

export const provider = (c: ClassItem) => (c.spotify ? 'spotify' : c.instagram ? 'instagram' : c.kind === 'video' ? 'youtube' : 'audio');
export const FORMATS: [Filters['format'], string][] = [['all', 'All'], ['audio', 'Audio only'], ['video', 'Video only'], ['kol', 'Kol SCA audio'], ['youtube', 'YouTube'], ['instagram', 'Instagram'], ['spotify', 'Spotify'], ['reading', 'Reading / PDF']];
export const LENGTHS: [string, string, number, number][] = [['u5', 'Under 5 min', 1, 300], ['5', '5–15', 300, 900], ['15', '15–30', 900, 1800], ['30', '30–60', 1800, 3600], ['60', '60+', 3600, Infinity]];
export const SHOWS: [string, string][] = [['follow', 'Teachers I follow'], ['new', 'Not played'], ['going', 'In progress'], ['saved', 'Saved']];
export const SORTS: [Filters['sort'], string][] = [['recent', 'Most recent'], ['short', 'Shortest first'], ['long', 'Longest first']];

const formatOk = (c: ClassItem, f: Filters['format']) => {
  const p = provider(c);
  return f === 'all' || (f === 'audio' ? c.kind === 'audio' : f === 'video' ? c.kind === 'video' : f === 'kol' ? p === 'audio' : p === f);
};
// Every chosen filter must hold; within Length, any one of the chosen lengths. A class of unknown length (an Instagram
// video) is left out once a length is chosen. The list comes in newest first and stays that way unless sorted by length.
export function applyFilters(list: ClassItem[], f: Filters, prefs: Prefs): ClassItem[] {
  if (f.format === 'reading') return []; // written pieces only: no class is shown, the pages list the PDFs
  const lengths = LENGTHS.filter((l) => f.length.includes(l[0]));
  const out = list.filter((c) =>
    formatOk(c, f.format)
    && (!lengths.length || lengths.some((l) => c.durationSec >= l[2] && c.durationSec < l[3]))
    && (!f.topic || matchesTopic(c.topic, f.topic))
    && (!f.show.includes('follow') || prefs.following.includes(c.teacherId))
    && (!f.show.includes('new') || (!prefs.heard?.[c.id] && !prefs.positions[c.id]))
    && (!f.show.includes('going') || !!prefs.positions[c.id])
    && (!f.show.includes('saved') || prefs.saved.includes(c.id)));
  if (f.sort === 'recent') return out;
  const len = (c: ClassItem) => c.durationSec || (f.sort === 'short' ? Infinity : -1);
  return [...out].sort((a, b) => (f.sort === 'short' ? len(a) - len(b) : len(b) - len(a)));
}

// Continue listening: our own audio classes someone is at least half a minute into and has not nearly finished,
// most recently played first, ten at most.
export function continuing(classes: ClassItem[], prefs: Prefs): ClassItem[] {
  const byId = new Map(classes.map((c) => [c.id, c]));
  return Object.entries(prefs.positions).sort((a, b) => b[1][1] - a[1][1])
    .map(([id, [at]]) => { const c = byId.get(id); return c && !prefs.heard?.[id] && c.kind === 'audio' && c.audioUrl && at >= 30 && (!c.durationSec || at < c.durationSec * 0.95) ? c : null; })
    .filter(Boolean).slice(0, 10) as ClassItem[];
}

// Written pieces have no length and cannot be saved or played, so of the filters only "Teachers I follow" applies to them.
export const filterDocs = <T extends { teacherId: string }>(docs: T[], f: Filters, prefs: Prefs): T[] => (f.show.includes('follow') ? docs.filter((d) => prefs.following.includes(d.teacherId)) : docs);
// Choosing Reading drops the filters that are about classes only, so none is left working unseen on a list it cannot apply to.
export const pickFormat = (id: Filters['format']) => setFilters(id === 'reading' ? { format: id, length: [], sort: 'recent', show: state.show.filter((x) => x === 'follow') } : { format: id }); // written pieces have no length to sort by

// "Today's new recordings": the classes posted today (this device's date), newest first. None yet today: the newest thirty.
export const TODAY = 'new:today';
export function todays(list: ClassItem[]): { list: ClassItem[]; any: boolean } {
  const day = new Date().toDateString();
  const byDate = [...list].sort((a, b) => b.date.localeCompare(a.date));
  const now = byDate.filter((c) => new Date(c.date).toDateString() === day);
  return now.length ? { list: now, any: true } : { list: byDate.slice(0, 30), any: false };
}

// Written pieces (PDFs) show beside classes only when nothing about classes has been chosen, or when Reading has.
export const showsReading = (f: Filters) => f.format === 'reading' || (f.format === 'all' && !f.length.length && !f.show.length);
// The filters that are on, as words, each with what turning it off means: shown as small removable chips.
export function activeChips(f: Filters): { label: string; off: Partial<Filters> }[] {
  const out: { label: string; off: Partial<Filters> }[] = [];
  if (f.format !== 'all') out.push({ label: FORMATS.find((x) => x[0] === f.format)![1], off: { format: 'all' } });
  for (const l of f.length) { const name = LENGTHS.find((x) => x[0] === l)![1]; out.push({ label: /min/.test(name) ? name : name + ' min', off: { length: f.length.filter((x) => x !== l) } }); }
  for (const sh of f.show) out.push({ label: SHOWS.find((x) => x[0] === sh)![1], off: { show: f.show.filter((x) => x !== sh) } });
  if (f.topic) out.push({ label: f.topic, off: { topic: '' } });
  if (f.sort !== 'recent') out.push({ label: SORTS.find((x) => x[0] === f.sort)![1], off: { sort: 'recent' } });
  return out;
}
