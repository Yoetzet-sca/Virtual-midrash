// A class that lives on Spotify, played without leaving Kol SCA. Spotify's own player is still on the page (it is the
// thing that plays), but it is driven by our buttons through Spotify's iFrame API, and its picture and title, which are
// links that open Spotify, cannot be pressed. If a browser refuses to let our button start it, Spotify's player is
// unlocked so its own play button can be pressed once; after that ours work.
import { useEffect, useRef, useState } from 'react';
import type { ClassItem, Teacher } from './types';
import { Avatar } from './ui';
import { usePlayer } from './player';
import { markHeard } from './store';
import { clock, minutes } from './util';
import { IPause, IPlay } from './icons';
import { Trouble } from './states';
import { claim, onOther } from './solo';
import { soloId } from './solo';

type Controller = { play: () => void; pause: () => void; resume: () => void; togglePlay: () => void; seek: (s: number) => void; destroy: () => void; addListener: (e: string, f: (e: { data: { isPaused: boolean; isBuffering: boolean; duration: number; position: number } }) => void) => void };
type Api = { createController: (el: HTMLElement, o: { uri: string; width: string; height: number }, cb: (c: Controller) => void) => void };
let api: Promise<Api> | null = null;
const loadApi = () => api || (api = new Promise<Api>((ok, fail) => {
  (window as unknown as { onSpotifyIframeApiReady: (a: Api) => void }).onSpotifyIframeApiReady = ok;
  const s = document.createElement('script');
  s.src = 'https://open.spotify.com/embed/iframe-api/v1'; s.async = true;
  s.onerror = () => { api = null; fail(new Error('blocked')); };
  document.body.appendChild(s);
  setTimeout(() => fail(new Error('slow')), 12000);
}));

// So the tap that opens a Spotify class can also start it: phones only let sound start as part of a tap, and by the
// time a player has loaded the tap is over. A player that was got ready ahead of time is started through here, in the
// tap itself; one still loading is started the moment it is ready (which a phone may refuse, leaving the play button).
const ready = new Map<string, { start: () => void; pause: () => void }>();
const wanted = new Set<string>();
export function startSpotify(id: string) { const k = ready.get(id); if (k) k.start(); else wanted.add(id); }
export function pauseSpotify(id: string) { wanted.delete(id); ready.get(id)?.pause(); }

export function SpotifyPlayer({ c, t, className = '' }: { c: ClassItem; t?: Teacher; className?: string }) {
  const p = usePlayer();
  const box = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const ctl = useRef<Controller | null>(null);
  const [seen, setSeen] = useState(false);
  const [state, setState] = useState<'wait' | 'ready' | 'failed'>('wait');
  const [playing, setPlaying] = useState(false);
  const [asked, setAsked] = useState(0); // when our play button was last pressed
  const [unlocked, setUnlocked] = useState(false); // Spotify's own player can be pressed
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [n, setN] = useState(0);
  const started = useRef(false);
  // One thing plays at a time: this says when it starts, and pauses when anything else does.
  const solo = useRef(''); if (!solo.current) solo.current = soloId('sp');
  const sounding = useRef(false);
  useEffect(() => onOther(solo.current, () => { if (sounding.current) ctl.current?.pause(); }), []);
  useEffect(() => {
    const el = box.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    setState('wait'); setPlaying(false); setPos(0); setDur(0); started.current = false;
    const slow = setTimeout(() => live && setState((s) => (s === 'wait' ? 'failed' : s)), 12000);
    loadApi().then((a) => {
      if (!live || !holder.current) return;
      holder.current.innerHTML = '<div></div>';
      a.createController(holder.current.firstElementChild as HTMLElement, { uri: `spotify:episode:${c.spotify}`, width: '100%', height: 80 }, (k) => {
        if (!live) { k.destroy(); return; }
        ctl.current = k;
        k.addListener('ready', () => live && setState('ready'));
        k.addListener('playback_update', (e) => {
          if (!live) return;
          const d = e.data;
          setState('ready'); setPlaying(!d.isPaused); setPos(d.position / 1000); if (d.duration > 0) setDur(d.duration / 1000);
          if (!d.isPaused && !sounding.current) claim(solo.current);
          sounding.current = !d.isPaused;
          if (!d.isPaused) started.current = true;
          // The real class played to its last half minute counts as heard (a 30-second preview does not).
          if (d.duration > 120000 && d.position >= d.duration - 30000) markHeard(c.id);
        });
      });
    }).catch(() => live && setState('failed'));
    return () => { live = false; clearTimeout(slow); try { ctl.current?.destroy(); } catch { /* already gone */ } ctl.current = null; };
  }, [seen, c.spotify, c.id, n]);
  // One thing plays at a time: starting this stops our own audio, and our own audio starting pauses this.
  useEffect(() => { if (playing) p.pause(); }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lets the rest of the app know something outside our own player is playing (an update waits for it to stop).
  useEffect(() => { if (!playing) return; document.body.dataset.playing = '1'; return () => { document.body.dataset.playing = ''; }; }, [playing]);
  useEffect(() => { if (p.playing && playing) ctl.current?.pause(); }, [p.playing]); // eslint-disable-line react-hooks/exhaustive-deps
  // Our button was pressed and nothing started within three seconds: this browser wants the press to land on Spotify.
  useEffect(() => {
    if (!asked || playing) return;
    const timer = setTimeout(() => setUnlocked(true), 3000);
    return () => clearTimeout(timer);
  }, [asked, playing]);
  // Once it is playing, the press that asked for it is finished business (so a pause and a quick second play both count).
  useEffect(() => { if (playing) { setUnlocked(false); setAsked(0); } }, [playing]);
  const length = (dur > 0 ? dur : 0) || c.durationSec;
  // Spotify plays about a minute to anyone not signed in to Spotify in this browser. When what it loaded is that short
  // and the class is longer, say so plainly rather than let the class seem to end early.
  const preview = dur > 0 && dur <= 95 && c.durationSec > dur + 20;
  // One press is one request: while Spotify is starting, more presses do nothing.
  const starting = !!asked && !playing && !unlocked && Date.now() - asked < 3500;
  const toggle = () => {
    const k = ctl.current;
    if (!k || starting) return;
    if (playing) { k.pause(); return; }
    setAsked(Date.now());
    if (started.current) k.resume(); else k.play();
  };
  const toggleNow = useRef(toggle); toggleNow.current = toggle;
  const playingNow = useRef(playing); playingNow.current = playing;
  useEffect(() => {
    if (state !== 'ready') return;
    ready.set(c.id, { start: () => { if (!playingNow.current) toggleNow.current(); }, pause: () => { try { ctl.current?.pause(); } catch { /* gone */ } } });
    if (wanted.delete(c.id)) toggleNow.current();
    return () => { ready.delete(c.id); };
  }, [state, c.id]);
  const seek = (to: number) => { const s = Math.max(0, Math.min(length ? length - 1 : to, to)); setPos(s); ctl.current?.seek(Math.floor(s)); };
  return (
    <div ref={box} className={'spot-player ' + className}>
      <div className="spot-main">
        <Avatar t={t} size={56} />
        <div className="spot-text"><b>{c.title}</b><small>{t?.name}</small></div>
        <button className="spot-play" disabled={state !== 'ready'} onClick={toggle} aria-label={(playing ? 'Pause ' : 'Play ') + c.title}>{state === 'wait' || starting ? <span className="spin small" /> : playing ? <IPause size={20} /> : <IPlay size={20} />}</button>
      </div>
      <div className="spot-line">
        <button disabled={state !== 'ready'} onClick={() => seek(pos - 15)} aria-label="Back 15 seconds">−15</button>
        <span>{clock(pos)}</span>
        <input type="range" disabled={state !== 'ready'} aria-label="Position in class" min={0} max={Math.max(1, Math.floor(length))} value={Math.floor(pos)} onChange={(e) => seek(Number(e.target.value))} />
        <span>{length ? (length - pos >= 60 && pos > 0 ? `${minutes(length - pos)} left` : clock(length)) : ''}</span>
        <button disabled={state !== 'ready'} onClick={() => seek(pos + 30)} aria-label="Forward 30 seconds">+30</button>
      </div>
      {unlocked && !playing && <p className="spot-note" role="status">Press play once on Spotify’s player below. After that these buttons work.</p>}
      {preview && <Trouble text={`Spotify plays only the first ${Math.round(dur)} seconds here unless you are signed in to Spotify in this browser.`} href={c.link} where="Spotify" />}
      {state === 'failed' && <Trouble text="Spotify’s player is not loading." onRetry={() => setN(n + 1)} href={c.link} where="Spotify" />}
      {/* Spotify's player, at full strength: it is what plays. Two play buttons on one card must not be a guess, so a
          press anywhere on Spotify's player does what our button does. (Our press is passed on because Spotify's links
          would otherwise open Spotify.) When a browser insists the press land on Spotify itself, it is let through. */}
      <div className={'spot-frame' + (unlocked ? ' open' : '')} aria-hidden={unlocked ? undefined : true} onClick={unlocked ? undefined : toggle}><div ref={holder} /></div>
      <p className="spot-by muted small">{playing ? 'Playing from Spotify' : 'Available on Spotify'} · <a href={c.link} target="_blank" rel="noreferrer">Open in Spotify</a></p>
    </div>
  );
}
