// The in-between states every screen shares: still loading, nothing found, something failed. And the frames for
// classes that play in someone else's player (YouTube, Instagram, Spotify), which each need their own loading and
// "this isn't playing" states because the app cannot see inside those players.
import { claim, onOther, soloId } from './solo';
import { openShare } from './share';
import { useEffect, useRef, useState } from 'react';
import type { ClassItem, Teacher } from './types';
import { Avatar } from './ui';
import { usePrefs, setPrefs, toggleIn, learn, markHeard } from './store';
import { classShare, embedSrc, shareLink, sized } from './util';
import { IHeart, ISave, IShare } from './icons';

// Grey rows the shape of a class, shown while a search is still running, so "nothing found" is never said too early.
export function SkeletonRows({ n = 4, label = 'Searching…' }: { n?: number; label?: string }) {
  return (
    <div className="rows" role="status" aria-label={label}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="row skel-row" aria-hidden="true">
          <span className="skel sq" />
          <span className="skel-lines"><span className="skel line" style={{ width: `${82 - (i % 3) * 14}%` }} /><span className="skel line short" /></span>
        </div>
      ))}
    </div>
  );
}

export function SkeletonTiles({ n = 6, label = 'Searching…' }: { n?: number; label?: string }) {
  return (
    <div className="d-grid" role="status" aria-label={label}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="d-tile" aria-hidden="true"><span className="skel thumb" /><span className="skel line" style={{ width: `${88 - (i % 3) * 16}%` }} /><span className="skel line short" /></div>
      ))}
    </div>
  );
}

// Something failed, said in one line where it happened, with a way to try again and (for a video) a way round it.
export function Trouble({ text, onRetry, href, where, className = '' }: { text: string; onRetry?: () => void; href?: string; where?: string; className?: string }) {
  return (
    <div className={'trouble ' + className} role="status">
      <span>{text}</span>
      <span className="trouble-acts">
        {onRetry && <button className="btn small" onClick={onRetry}>Try again</button>}
        {href && <a className="btn small ghost" href={href} target="_blank" rel="noreferrer">Open in {where}</a>}
      </span>
    </div>
  );
}

// "No classes found", only ever shown once a search has finished with nothing, with two ways out of it.
export function NoneFound({ query, onClear, onEdit, children }: { query: string; onClear: () => void; onEdit?: () => void; children?: React.ReactNode }) {
  return (
    <div className="none-found" role="status">
      <h2>No classes found</h2>
      <p className="muted">Nothing matches “{query}”. Check the spelling, try fewer words, or search a teacher’s name.</p>
      <div className="none-acts">
        {onEdit && <button className="btn small" onClick={onEdit}>Change search</button>}
        <button className={'btn small' + (onEdit ? ' ghost' : '')} onClick={onClear}>Clear search</button>
      </div>
      {children}
    </div>
  );
}

// Asks the app to fetch the older classes again after that failed.
export const retryOlder = () => dispatchEvent(new Event('kol:older'));

// ---- YouTube ----------------------------------------------------------------------------------------------------------
// YouTube's player reports what it is doing as messages. This follows them for one open video: still loading, ready,
// playing, or failed. After ten seconds without playing, `trouble` turns on so the page can offer a way round.
// `wanted` is false while a player is only being got ready ahead of a tap: no "having trouble" until it was asked to play.
export function useTube(id: string, onEnded?: () => void, wanted = true) {
  const open = !!id;
  const frame = useRef<HTMLIFrameElement>(null);
  const [n, setN] = useState(0);
  const [phase, setPhase] = useState<'wait' | 'ready' | 'play' | 'error'>('wait');
  const [slow, setSlow] = useState(false);
  const ended = useRef(onEnded); ended.current = onEnded;
  useEffect(() => {
    setPhase('wait'); setSlow(false);
    if (!open) return;
    let capsOff = false;
    // One thing plays at a time: this video says when it starts, and pauses when anything else does.
    const me = soloId('yt'); let was = 0;
    const quiet = onOther(me, () => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'));
    const on = (e: MessageEvent) => {
      if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin) || typeof e.data !== 'string' || e.source !== frame.current?.contentWindow) return;
      try {
        const d = JSON.parse(e.data);
        if (d?.event === 'onError') { setPhase('error'); return; }
        const s = d?.info?.playerState;
        if (s === 1 || s === 2) { setPhase('play'); setSlow(false); }
        if (typeof s === 'number') { if (s === 1 && was !== 1) claim(me); was = s; }
        // Captions start switched off. YouTube turns them on by itself for some viewers (a muted phone, or their own
        // YouTube setting), and they then sit on top of anything in the lower part of the picture, such as a
        // dedication. Done once, as the video first plays, so someone who turns captions on with the CC button keeps them.
        if (s === 1 && !capsOff) {
          capsOff = true;
          const w = frame.current?.contentWindow;
          for (const m of ['captions', 'cc']) w?.postMessage(JSON.stringify({ event: 'command', func: 'unloadModule', args: [m] }), '*');
        }
        else if (typeof s === 'number') setPhase((was) => (was === 'wait' ? 'ready' : was));
        if (s === 0) ended.current?.();
      } catch { /* not a player message */ }
    };
    addEventListener('message', on);
    return () => { quiet(); removeEventListener('message', on); };
  }, [id, n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setSlow(false);
    if (!open || !wanted) return;
    const timer = setTimeout(() => setSlow(true), 10000);
    return () => clearTimeout(timer);
  }, [id, n, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  // Called when the frame has loaded: ask the player to start reporting, and to say so if the video cannot be played.
  const hello = () => {
    const w = frame.current?.contentWindow;
    w?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
    w?.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'], id: 1, channel: 'widget' }), '*');
    setPhase((was) => (was === 'wait' ? 'ready' : was));
  };
  return { frame, n, phase, hello, trouble: open && wanted && (phase === 'error' || (slow && phase !== 'play')), retry: () => setN((x) => x + 1) };
}

export const tubeSrc = (id: string, inline = false, auto = true) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=${auto ? 1 : 0}${inline ? '&playsinline=1' : ''}&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
export const tubeLink = (id: string) => `https://www.youtube.com/watch?v=${id}`;

// A YouTube video on a computer: its picture and a spinner until the player is there, and help under it if it stalls.
export function Tube({ c, className, onEnded }: { c: ClassItem; className: string; onEnded?: () => void }) {
  const tube = useTube(c.id, onEnded);
  return <>
    <div className={className + ' tube'}>
      {/* The class's own picture, or YouTube's still for the video, shows until the player is ready. */}
      <img src={c.image ? sized(c.image, 500) : `https://i.ytimg.com/vi/${c.youtubeId}/hqdefault.jpg`} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
      {tube.phase === 'wait' && <span className="spin" role="status" aria-label="Loading the video" />}
      <iframe key={tube.n} ref={tube.frame} className={tube.phase === 'wait' ? 'wait' : ''} title={c.title} src={tubeSrc(c.youtubeId!)} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen onLoad={tube.hello} />
    </div>
    {tube.trouble && <Trouble className="under" text="Having trouble playing this video?" onRetry={tube.retry} href={tubeLink(c.youtubeId!)} where="YouTube" />}
  </>;
}

// ---- Instagram and Spotify -----------------------------------------------------------------------------------------------
// Their players load only when the class is about to come into view; until then, and while they load, a light card of
// our own holds the place. The app cannot see inside either player, so a removed or sign-in-only post cannot be detected:
// instead there is always a line under the player with the way out, and a clear message if the player never arrives.
// `off` takes the player away for a while: the same class is open in a window on top, and two copies must not play.
export function Embed({ c, t, className = '', tall = false, frameRef, off = false }: { c: ClassItem; t?: Teacher; className?: string; tall?: boolean; frameRef?: React.RefObject<HTMLIFrameElement>; off?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const own = useRef<HTMLIFrameElement>(null);
  const frame = frameRef || own;
  const [seen, setSeen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [slow, setSlow] = useState(false);
  const [preview, setPreview] = useState(false);
  const [n, setN] = useState(0);
  const where = c.spotify ? 'Spotify' : 'Instagram';
  // Instagram's player cannot be asked anything, and a click inside its frame cannot be seen from here. What can be
  // seen is the keyboard focus moving into that frame, which is what a click on its play button does: that counts as
  // "this started". (A window 'blur' is not enough: going from YouTube's frame to this one never fires it.) And the only
  // way to stop it when something else starts is to load its player afresh.
  const solo = useRef(''); if (!solo.current) solo.current = soloId('ig');
  const going = useRef(false);
  useEffect(() => {
    if (c.spotify || !loaded || off) return;
    let inside = false;
    const look = () => {
      const now = !!frame.current && document.activeElement === frame.current;
      if (now && !inside) { going.current = true; claim(solo.current); }
      inside = now;
    };
    const t = setInterval(look, 300);
    const soon = () => setTimeout(look, 0);
    addEventListener('blur', soon);
    const quiet = onOther(solo.current, () => { if (going.current) { going.current = false; setN((x) => x + 1); } });
    return () => { clearInterval(t); removeEventListener('blur', soon); quiet(); };
  }, [c.spotify, loaded, off, frame, n]);
  useEffect(() => {
    const el = box.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    setLoaded(false); setSlow(false);
    if (!seen || off) return;
    const timer = setTimeout(() => setSlow(true), 10000);
    return () => clearTimeout(timer);
  }, [seen, n, c.id, off]);
  // Spotify's player says how long the thing it is playing is. When that is far shorter than the class, it is playing
  // only a preview; when it plays the real class to the end, the class counts as heard.
  useEffect(() => {
    if (!c.spotify) return;
    setPreview(false);
    const on = (e: MessageEvent) => {
      if (e.origin !== 'https://open.spotify.com' || e.source !== frame.current?.contentWindow) return;
      const d = e.data?.type === 'playback_update' ? e.data.payload : null;
      if (!d || !(d.duration > 0)) return;
      const short = c.durationSec > 120 && d.duration / 1000 < Math.min(90, c.durationSec / 2);
      setPreview(short);
      if (!short && d.duration > 60000 && d.position >= d.duration - 30000) markHeard(c.id);
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, [c.id, c.spotify, c.durationSec, frame]);
  return <>
    <div ref={box} className={`embed ${c.spotify ? 'spot' : 'insta'} ${loaded ? 'loaded' : ''} ${className}`}>
      {!loaded && (
        <div className="embed-wait" aria-hidden={seen ? undefined : true}>
          <Avatar t={t} size={c.spotify ? 56 : 96} />
          <span className="embed-wait-text"><b>{c.title}</b><small>{off ? 'Open in the window above' : slow ? `${where} is not loading` : `${c.spotify ? 'On Spotify' : 'Instagram video'} · loading…`}</small></span>
          {!slow && seen && !off && <span className="spin small" role="status" aria-label={`Loading ${where}’s player`} />}
        </div>
      )}
      {seen && !off && <iframe key={n} ref={frame} className={loaded ? '' : 'wait'} title={c.title} src={embedSrc(c)} allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen" allowFullScreen scrolling={tall ? 'yes' : 'no'} onLoad={() => setLoaded(true)} />}
    </div>
    {slow && !loaded
      ? <Trouble className="under" text={`${where}’s player is not loading.`} onRetry={() => setN((x) => x + 1)} href={c.link} where={where} />
      : preview
        ? <Trouble className="under" text="Spotify is only playing a preview here." href={c.link} where="Spotify" />
        : <p className="embed-help muted small">{c.spotify ? 'Only a preview, or it says unavailable?' : 'Not playing, removed, or asking you to log in?'} <a href={c.link} target="_blank" rel="noreferrer">Open in {where}</a></p>}
  </>;
}

// What you can do with a class in Kol SCA itself. Instagram's and Spotify's players have a heart, a share arrow and a
// save button of their own, so beside those players ours are spelled out in words: there is no mistaking which is which.
export function KolActs({ c, t, className = '', children }: { c: ClassItem; t?: Teacher; className?: string; children?: React.ReactNode }) {
  const prefs = usePrefs();
  const [note, setNote] = useState('');
  const liked = prefs.liked.includes(c.id);
  const saved = prefs.saved.includes(c.id);
  const heard = !!prefs.heard?.[c.id];
  const word = c.kind === 'video' ? 'watched' : 'heard';
  return (
    <div className={'kol-acts ' + className} role="group" aria-label="In Kol SCA">
      <button className={liked ? 'hot' : ''} aria-pressed={liked} onClick={() => { if (!liked) learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 3); setPrefs({ liked: toggleIn(prefs.liked, c.id) }); }}><IHeart size={20} fill={liked ? 'currentColor' : 'none'} /><span>{liked ? 'Liked on Kol SCA' : 'Like on Kol SCA'}</span></button>
      <button className={saved ? 'on' : ''} aria-pressed={saved} onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })}><ISave size={20} fill={saved ? 'currentColor' : 'none'} /><span>{saved ? 'Saved to Kol SCA' : 'Save to Kol SCA'}</span></button>
      <button onClick={() => openShare(c)}><IShare size={20} /><span>{note || 'Share class'}</span></button>
      <button className={heard ? 'done' : ''} aria-pressed={heard} onClick={() => markHeard(c.id, !heard)}><b aria-hidden="true">✓</b><span>{heard ? `${word[0].toUpperCase() + word.slice(1)} · clear` : `Mark as ${word}`}</span></button>
      {children}
    </div>
  );
}
