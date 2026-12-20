// The phone's two players for our own audio: the small one that sits above the menu bar on every page, and the
// full-screen one it opens into. (On the swiping feed the card itself is the player, so neither shows there.)
import { useSyncExternalStore } from 'react';
import type { AppData } from './types';
import { usePlayer } from './player';
import { usePrefs, setPrefs, toggleIn } from './store';
import { Avatar, Badge } from './ui';
import { clock, minutes } from './util';
import { IDown, IPause, IPlay, IUp, IX } from './icons';
import { KolActs } from './states';

let full = false;
const subs = new Set<() => void>();
export const setFull = (on: boolean) => { full = on; subs.forEach((f) => f()); };
export const useFull = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => full);
export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export function MiniPlayer({ data }: { data: AppData }) {
  const p = usePlayer();
  const c = p.cls;
  if (!c) return null;
  const t = data.teachers.find((x) => x.id === c.teacherId);
  const length = p.duration || c.durationSec;
  const left = length ? Math.max(0, length - p.time) : 0;
  return (
    <div className="mini">
      <div className="mini-row">
        {/* Everything that is not a control opens the full player. */}
        <button className="mini-open" onClick={() => setFull(true)} aria-label={`Open the player: ${c.title}, ${t?.name || ''}`}>
          <Avatar t={t} size={38} />
          <span className="mini-text"><b>{c.title}</b><span>{left >= 60 ? `${minutes(left)} left` : t?.name}</span></span>
        </button>
        <button className="mini-skip" onClick={() => p.skip(-15)} aria-label="Back 15 seconds">−15</button>
        <button className="mini-btn" onClick={() => p.toggle(c)} aria-label={p.playing ? 'Pause' : 'Play'}>{p.playing ? <IPause size={20} /> : <IPlay size={20} />}</button>
        <button className="mini-skip" onClick={() => p.skip(30)} aria-label="Forward 30 seconds">+30</button>
        <button className="mini-skip mini-exp" onClick={() => setFull(true)} aria-label="Open the full player"><IUp size={20} /></button>
        <button className="mini-skip" onClick={() => { setFull(false); p.stop(); }} aria-label="Close the player"><IX size={20} /></button>
      </div>
      <div className="mini-track"><div className="mini-bar" style={{ width: `${(length ? p.time / length : 0) * 100}%` }} /></div>
    </div>
  );
}

// The down arrow puts the player back to its small size and keeps playing; the × stops and puts it away.
export function FullPlayer({ data }: { data: AppData }) {
  const p = usePlayer();
  const prefs = usePrefs();
  const open = useFull();
  const c = p.cls;
  if (!open || !c) return null;
  const t = data.teachers.find((x) => x.id === c.teacherId);
  const length = p.duration || c.durationSec;
  const following = prefs.following.includes(c.teacherId);
  return (
    <div className="full" role="dialog" aria-label={'Now playing: ' + c.title}>
      <div className="full-top">
        <button className="full-ic" onClick={() => setFull(false)} aria-label="Make the player small again"><IDown size={26} /></button>
        <span className="label">NOW PLAYING</span>
        <button className="full-ic" onClick={() => { setFull(false); p.stop(); }} aria-label="Stop and close the player"><IX size={24} /></button>
      </div>
      <div className="full-scroll">
        <div className="full-art"><Avatar t={t} size={168} /></div>
        <div><Badge c={c} date /></div>
        <h1 className="full-title">{c.title}</h1>
        <div className="spread"><a className="full-who" href={'#/teacher/' + c.teacherId} onClick={() => setFull(false)}>{t?.name}</a><button className={'follow' + (following ? ' on' : '')} aria-pressed={following} onClick={() => setPrefs({ following: toggleIn(prefs.following, c.teacherId) })}>{following ? 'Following' : '+ Follow'}</button></div>
        <div>
          <input className="full-seek" type="range" aria-label="Position in class" min={0} max={Math.max(1, Math.floor(length))} value={Math.floor(p.time)} onChange={(e) => p.seek(Number(e.target.value))} />
          <div className="full-times"><span>{clock(p.time)}</span><span>{length ? (length - p.time >= 60 ? `${minutes(length - p.time)} left` : clock(length)) : ''}</span></div>
        </div>
        <div className="full-ctl">
          <button onClick={() => p.skip(-15)} aria-label="Back 15 seconds">−15</button>
          <button className="full-play" onClick={() => p.toggle(c)} aria-label={p.playing ? 'Pause' : 'Play'}>{p.playing ? <IPause size={32} /> : <IPlay size={32} />}</button>
          <button onClick={() => p.skip(30)} aria-label="Forward 30 seconds">+30</button>
        </div>
        {p.error && <div className="card-error" role="alert">{p.error}</div>}
        <div className="spread">
          <span className="label">SPEED</span>
          <span className="full-fine"><button className="round line" onClick={() => p.setSpeed(p.rate - 0.1)} disabled={p.rate <= 0.5} aria-label="Slower">−</button><b aria-live="polite">{p.rate}×</b><button className="round line" onClick={() => p.setSpeed(p.rate + 0.1)} disabled={p.rate >= 3} aria-label="Faster">+</button></span>
        </div>
        <div className="full-speeds">{SPEEDS.map((n) => <button key={n} className={'chip' + (Math.abs(p.rate - n) < 0.01 ? ' on' : '')} aria-pressed={Math.abs(p.rate - n) < 0.01} onClick={() => p.setSpeed(n)}>{n}×</button>)}</div>
        <KolActs c={c} t={t} />
        {c.summary && <p className="answer-sum flush"><span className="ai-tag">AI summary</span> {c.summary}</p>}
        {(c.chapters || []).length > 0 && <>
          <div className="label">JUMP TO A PART</div>
          <div className="full-parts">{c.chapters!.map(([at, title]) => <button key={at} className="part" onClick={() => p.play(c, at)}><IPlay size={12} /><b>{clock(at)}</b><span>{title}</span></button>)}</div>
        </>}
      </div>
    </div>
  );
}
