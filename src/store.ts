// Everything personal (picks, follows, likes, the community code) lives on this phone only. No sign-in.
import { useSyncExternalStore } from 'react';

export type Prefs = {
  onboarded: boolean;
  topics: string[];
  following: string[];
  hidden: string[]; // teachers this person doesn't want in their feed
  reader?: string[]; // writers picked for the Shabbat Reader; not set means everyone
  liked: string[];
  saved: string[];
  code: string;
  seenAt: string; // when this person last looked at "new from teachers you follow"
  visits: number;
  installAsked: boolean; // the add-to-home-screen card was answered or dismissed
  rate: number; // playback speed
  positions: Record<string, [number, number]>; // class id -> [seconds in, when saved] for classes not finished
  swiped: boolean; // has learned the swipe directions, so the hint can go away
  coached?: boolean; // has seen (and closed) the first-time picture of how the feed moves
  // Quiet learning: small scores per topic and teacher, nudged by what people listen to, like and skip.
  learned: Record<string, number>;
  homeView?: 'feed' | 'list'; // Home as the swiping feed (the default) or as a list
  heard: Record<string, number>; // class id -> when it was finished (or marked heard by hand)
};
const KEY = 'vm.prefs.v1';
const empty: Prefs = { onboarded: false, topics: [], following: [], hidden: [], liked: [], saved: [], code: '', seenAt: '', visits: 0, installAsked: false, rate: 1, positions: {}, swiped: false, learned: {}, heard: {} };

function read(): Prefs {
  try {
    const p: Prefs = { ...empty, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
    // The topic is "Perasha" (for a while the app spelled it "Parasha"): carry over what this phone picked and learned under that spelling.
    p.topics = [...new Set(p.topics.map((x) => (x === 'Parasha' ? 'Perasha' : x)))];
    if (p.learned['k:Parasha'] != null) { const { 'k:Parasha': old, ...rest } = p.learned; p.learned = { ...rest, 'k:Perasha': (rest['k:Perasha'] || 0) + old }; }
    return p;
  } catch { return empty; }
}
let state = read();
// Count app opens (used to time the add-to-home-screen suggestion).
try { state = { ...state, visits: (state.visits || 0) + 1 }; localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
const subs = new Set<() => void>();

export function setPrefs(patch: Partial<Prefs> | ((p: Prefs) => Partial<Prefs>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: keep in memory */ }
  subs.forEach((f) => f());
}
export const getPrefs = () => state;
export const usePrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

export const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function learn(keys: (string | null | undefined)[], by: number) {
  setPrefs((p) => {
    const learned = { ...p.learned };
    for (const k of keys) if (k) learned[k] = Math.max(-10, Math.min(10, (learned[k] || 0) + by));
    return { learned };
  });
}

// Remember how far into a class someone is, so it can pick up there. Keeps the 60 most recent.
// A class played to the end is remembered as heard, so nobody sits through it twice by accident. `on` false clears it.
export function markHeard(id: string, on = true) {
  setPrefs((p) => {
    const heard = { ...(p.heard || {}) };
    if (on) heard[id] = Date.now(); else delete heard[id];
    const keep = Object.entries(heard).sort((a, b) => b[1] - a[1]).slice(0, 3000);
    const positions = { ...p.positions }; if (on) delete positions[id];
    return { heard: Object.fromEntries(keep), positions };
  });
}

// A link that opens a class part-way in ("…?t=760"). It is held here, not saved: someone's own place in the class is
// only replaced once they press play on the shared moment.
export const shared = { id: '', at: 0 };
const sharedSubs = new Set<() => void>();
let sharedV = 0;
export function setShared(id: string, at: number) { shared.id = id; shared.at = at; sharedV++; sharedSubs.forEach((f) => f()); }
// The moment a link asked for, for this class, until it has been played (0 when there is none).
export function useSharedMoment(id: string): number {
  useSyncExternalStore((f) => { sharedSubs.add(f); return () => sharedSubs.delete(f); }, () => sharedV);
  return shared.id === id && shared.at > 0 ? shared.at : 0;
}

export function savePosition(id: string, seconds: number | null) {
  setPrefs((p) => {
    const positions = { ...p.positions };
    if (seconds === null) delete positions[id]; else positions[id] = [Math.floor(seconds), Date.now()];
    const keep = Object.entries(positions).sort((a, b) => b[1][1] - a[1][1]).slice(0, 60);
    return { positions: Object.fromEntries(keep) };
  });
}
