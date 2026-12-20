// What a screen remembers after you leave it, so pressing Back returns you to where you were: the search you typed,
// the filter you chose, how far you had scrolled and how many results were showing. It lasts until the app is reloaded.
import { useEffect, useLayoutEffect, useRef } from 'react';

const store = new Map<string, unknown>();
export const kept = <T,>(key: string, fallback: T): T => (store.has(key) ? (store.get(key) as T) : fallback);
export const keep = (key: string, value: unknown) => { store.set(key, value); };

// Puts the page back at the scroll position it was left at. `settled` changes when late content arrives (results that
// load a moment after the page opens), and the position is applied again then, unless the person has started scrolling.
export function useKeptScroll(key: string, settled: unknown = 0) {
  const want = useRef(0);
  const touched = useRef(false);
  const box = () => document.querySelector<HTMLElement>('.d-main, .main');
  useLayoutEffect(() => {
    const el = box();
    if (!el) return;
    want.current = kept('scroll:' + key, 0);
    touched.current = false;
    el.scrollTop = want.current;
    const mine = () => { touched.current = true; };
    const on = () => { if (touched.current || el.scrollTop >= want.current) keep('scroll:' + key, el.scrollTop); };
    el.addEventListener('scroll', on, { passive: true });
    for (const e of ['wheel', 'touchstart', 'pointerdown', 'keydown']) el.addEventListener(e, mine, { passive: true });
    return () => { el.removeEventListener('scroll', on); for (const e of ['wheel', 'touchstart', 'pointerdown', 'keydown']) el.removeEventListener(e, mine); };
  }, [key]);
  useEffect(() => { const el = box(); if (el && !touched.current && want.current) el.scrollTop = want.current; }, [settled]);
}
