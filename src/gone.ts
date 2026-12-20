// Classes whose sound file is no longer there (the teacher took it down). They are hidden on this device for a week,
// then given another chance in case it came back.
import { useSyncExternalStore } from 'react';
const KEY = 'kol:gone', WEEK = 7 * 24 * 3600 * 1000;
const subs = new Set<() => void>();
function read(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, number>;
    return Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < WEEK));
  } catch { return {}; }
}
let state = read();
export function markGone(id: string) {
  state = { ...state, [id]: Date.now() };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: hidden until the app is closed */ }
  subs.forEach((f) => f());
}
export const useGone = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

// Did the file really go, or is it the connection? The file's server answering at all (even "not found") means the
// connection is fine, so a class that still will not load is gone.
export async function reallyGone(url: string): Promise<boolean> {
  if (!navigator.onLine) return false;
  try { await fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' }); return true; } catch { return false; }
}
