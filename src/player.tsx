// One audio player for the whole app. Audio streams straight from the teacher's own feed link.
import { claim, onOther } from './solo';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ClassItem, Teacher } from './types';
import { learn, getPrefs, setPrefs, savePosition, markHeard, shared, setShared } from './store';
import { track, listened } from './analytics';
import { markGone, reallyGone } from './gone';

type Player = {
  cls: ClassItem | null; playing: boolean; time: number; duration: number; error: string;
  rate: number;
  play: (c: ClassItem, at?: number) => void; pause: () => void; stop: () => void; toggle: (c: ClassItem) => void; seek: (t: number) => void; skip: (by: number) => void; setSpeed: (n: number) => void;
};
const Ctx = createContext<Player | null>(null);
export const usePlayer = () => useContext(Ctx)!;

// The next class in a series: the same teacher's next-posted class in the same topic (Arakhin 7 → Arakhin 8).
export function nextInSeries(c: ClassItem, classes: ClassItem[]) {
  return classes
    .filter((x) => x.kind === 'audio' && !!x.audioUrl && x.teacherId === c.teacherId && x.topic === c.topic && x.date > c.date)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}

export function PlayerProvider({ teachers, classes, children }: { teachers: Teacher[]; classes: ClassItem[]; children: React.ReactNode }) {
  const playRef = useRef<(c: ClassItem, at?: number) => void>(() => {});
  const audio = useRef<HTMLAudioElement | null>(null);
  const counted = useRef(new Set<string>());
  const [cls, setCls] = useState<ClassItem | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const [rate, setRate] = useState(getPrefs().rate || 1);
  const lastSaved = useRef(0);
  const lastTick = useRef(0);
  const resumeAt = useRef(0);
  const clsRef = useRef<ClassItem | null>(null);

  useEffect(() => {
    const a = new Audio();
    a.preload = 'none';
    audio.current = a;
    const on = (e: string, f: () => void) => a.addEventListener(e, f);
    // One thing plays at a time: the app's own audio says when it starts, and pauses when a video or Spotify does.
    on('play', () => claim('bar'));
    onOther('bar', () => { if (!a.paused) a.pause(); });
    on('play', () => setPlaying(true));
    on('pause', () => { setPlaying(false); const c = clsRef.current; if (c && a.currentTime > 5 && !a.ended) savePosition(c.id, a.currentTime); });
    on('ended', () => {
      setPlaying(false);
      const done = clsRef.current;
      if (!done) return;
      savePosition(done.id, null);
      markHeard(done.id);
      // Carry on to the next class in the series, and move the feed to it if the feed is showing.
      const next = nextInSeries(done, classes);
      if (next) {
        playRef.current(next);
        if (/^#?\/?(class\/.*)?$/.test(location.hash) && !matchMedia('(min-width: 900px)').matches) location.hash = '/class/' + encodeURIComponent(next.id);
      }
    });
    on('loadedmetadata', () => {
      setDuration(Number.isFinite(a.duration) ? a.duration : 0);
      // Pick up where they left off.
      if (resumeAt.current > 5 && (!Number.isFinite(a.duration) || resumeAt.current < a.duration - 30)) a.currentTime = resumeAt.current;
      resumeAt.current = 0;
      a.playbackRate = getPrefs().rate || 1;
    });
    on('timeupdate', () => {
      // Still loading a class that will pick up part-way in: the clock keeps showing the saved place, and nothing is
      // recorded, until the player has actually moved there.
      if (resumeAt.current > 5 || (a.seeking && a.currentTime < 1)) return;
      setTime(a.currentTime);
      const c = clsRef.current;
      // Real listening time (ignores skipping ahead): only small forward steps while playing count.
      const step = a.currentTime - lastTick.current; lastTick.current = a.currentTime;
      if (c && step > 0 && step < 2) listened(c.id, teachers.find((x) => x.id === c.teacherId)?.name || c.teacherId, step / (a.playbackRate || 1));
      if (c && Math.abs(a.currentTime - lastSaved.current) > 5) {
        lastSaved.current = a.currentTime;
        const nearEnd = Number.isFinite(a.duration) && a.currentTime > a.duration - 30;
        savePosition(c.id, nearEnd || a.currentTime < 5 ? null : a.currentTime);
        if (nearEnd && !getPrefs().heard?.[c.id]) markHeard(c.id); // the last half minute is goodbyes: it counts as heard
      }
      // Listening for a full minute counts as interest in that teacher and topic.
      if (c && a.currentTime > 60 && !counted.current.has(c.id)) {
        counted.current.add(c.id);
        learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 2);
        track('listen', `${teachers.find((x) => x.id === c.teacherId)?.name || c.teacherId} / ${c.topic || 'No topic'}`);
      }
    });
    on('error', () => {
      setPlaying(false);
      const c = clsRef.current, src = a.currentSrc || a.src;
      if (!c || !c.audioUrl || !src) return; // nothing was meant to be playing
      const notFound = a.error?.code === 4; // the file could not be opened at all
      const trouble = () => { if (clsRef.current?.id === c.id) setError('This class could not be played. Check your connection and try again.'); };
      if (!notFound) { trouble(); return; }
      // Taken down by the teacher: hide it, rather than leave a class that cannot play.
      reallyGone(c.audioUrl).then((gone) => {
        if (!gone) { trouble(); return; }
        track('unavailable', c.title);
        savePosition(c.id, null);
        markGone(c.id);
        if (clsRef.current?.id === c.id) { clsRef.current = null; setCls(null); }
        window.dispatchEvent(new CustomEvent('kol:gone', { detail: c.title }));
      });
    });
    return () => { a.pause(); a.src = ''; };
  }, []);

  const play = useCallback((c: ClassItem, at?: number) => {
    const a = audio.current!;
    setError('');
    // Spotify, Instagram and YouTube classes have their own players: there is no sound file here to play.
    if (!c.audioUrl) { a.pause(); return; }
    if (clsRef.current?.id !== c.id) {
      // Moving to another class: keep the place in the one being left, so coming back picks up where it stopped.
      const was = clsRef.current;
      if (was && a.currentTime > 5 && !a.ended && !(Number.isFinite(a.duration) && a.currentTime > a.duration - 30)) savePosition(was.id, a.currentTime);
      clsRef.current = c;
      setCls(c); setTime(0); setDuration(c.durationSec || 0);
      // Opened from a link to a moment in this class: start there (once). Otherwise, where this person left off.
      const moment = shared.id === c.id && shared.at > 0 ? shared.at : 0;
      if (shared.id === c.id) setShared('', 0); // used once; choosing your own place instead also puts it away
      resumeAt.current = at ?? (moment || getPrefs().positions[c.id]?.[0] || 0);
      lastSaved.current = resumeAt.current;
      if (resumeAt.current) setTime(resumeAt.current);
      a.src = c.audioUrl;
      if ('mediaSession' in navigator) {
        const t = teachers.find((x) => x.id === c.teacherId);
        const art = c.image || t?.photo;
        navigator.mediaSession.metadata = new MediaMetadata({ title: c.title, artist: t?.name || 'Kol SCA', album: 'Kol SCA', artwork: art ? [{ src: art }] : [] });
      }
    }
    else if (at != null) a.currentTime = at; // same class: jump to that part
    a.play().catch(() => setPlaying(false));
  }, [teachers]);
  playRef.current = play;
  const pause = useCallback(() => audio.current?.pause(), []);
  // Done listening: stop the sound and put the player away. The place in the class is already saved as it plays.
  const stop = useCallback(() => { audio.current?.pause(); setCls(null); setPlaying(false); }, []);
  const toggle = useCallback((c: ClassItem) => {
    if (clsRef.current?.id === c.id && !audio.current!.paused) audio.current!.pause(); else play(c);
  }, [play]);
  const seek = useCallback((t: number) => { if (audio.current) audio.current.currentTime = t; }, []);
  const skip = useCallback((by: number) => { const a = audio.current; if (a) a.currentTime = Math.max(0, Math.min(a.duration || Infinity, a.currentTime + by)); }, []);
  // Any speed from half to triple. The quick choices are quarters (0.75, 1.25…) and − / + moves a tenth at a time, so
  // speeds are kept to the nearest twentieth. It is remembered for the next class.
  const setSpeed = useCallback((n: number) => {
    const next = Math.round(Math.max(0.5, Math.min(3, n)) * 20) / 20;
    setPrefs({ rate: next }); setRate(next);
    if (audio.current) audio.current.playbackRate = next;
  }, []);

  // Lock-screen and headphone buttons
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const set = (a: MediaSessionAction, f: (() => void) | null) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* not supported on this phone */ } };
    set('seekbackward', () => skip(-15));
    set('seekforward', () => skip(30));
    const next = cls ? nextInSeries(cls, classes) : undefined;
    set('nexttrack', next ? () => play(next) : null);
  }, [cls, classes, skip, play]);

  const value = useMemo(() => ({ cls, playing, time, duration, error, rate, play, pause, stop, toggle, seek, skip, setSpeed }), [cls, playing, time, duration, error, rate, play, pause, stop, toggle, seek, skip, setSpeed]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
