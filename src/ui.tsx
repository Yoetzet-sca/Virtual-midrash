import { openDoc } from './reader';
import { useEffect, useState } from 'react';
import type { AppData, ClassItem, Erub, Teacher, Doc } from './types';
import { usePrefs, setPrefs, toggleIn } from './store';
import { unlock } from './lock';
import { usePlayer } from './player';
import { initials, lengthOf, when, sized } from './util';
import { ICam, IFilm, IPause, IPlay, ISave, ISpot, IWave } from './icons';
import { provider } from './filters';

export const go = (hash: string) => { location.hash = hash; };

export function Avatar({ t, size = 68, ring = false }: { t?: Teacher; size?: number; ring?: boolean }) {
  const [bad, setBad] = useState(false);
  const style = { width: size, height: size, fontSize: size * 0.3 };
  return (
    <span className={'avatar' + (ring ? ' ring' : '') + (t?.photo && !bad ? '' : ' none')} style={style}>
      {/* No photo of this person (or it will not load): the SCA's tree stands in. While a photo loads, their initials. */}
      {t?.photo && !bad ? <span aria-hidden="true">{initials(t?.name || '?')}</span> : <img className="tree" src="./brand/sca-icon-white.png" alt={t?.name || ''} />}
      {t?.photo && !bad && <img src={size <= 80 && t.photoSmall ? t.photoSmall : sized(t.photo, 200)} alt={t.name} loading="lazy" decoding="async" onError={() => setBad(true)} />}
    </span>
  );
}

export function Chips({ items, value, onPick }: { items: { id: string; label: string }[]; value: string; onPick: (id: string) => void }) {
  return (
    <div className="chips">
      {items.map((i) => (
        <button key={i.id} className={'chip' + (i.id === value ? ' on' : '')} aria-pressed={i.id === value} onClick={() => onPick(i.id)}>{i.label}</button>
      ))}
    </div>
  );
}

// Where a class plays, said the same way everywhere: an icon, the name, and how long it is. The icon alone carries the
// provider's color; the name is always there too, so nothing depends on telling colors apart.
const PROVIDERS = { audio: ['Audio', IWave], youtube: ['YouTube', IFilm], instagram: ['Instagram', ICam], spotify: ['Spotify', ISpot] } as const;
export function Badge({ c, date = false }: { c: ClassItem; date?: boolean }) {
  const kind = provider(c);
  const [name, Icon] = PROVIDERS[kind];
  return <span className={'pbadge ' + kind}><Icon size={14} />{[name, lengthOf(c.durationSec), date && when(c.date)].filter(Boolean).join(' · ')}</span>;
}

// One class as a compact row: the teacher's photo, the title, who and what, the badge with the date, how far in you
// are, and two buttons: save and play. Used in search, on a teacher's page, in My Classes and in Home's list view.
export function ClassRow({ c, teacher, showTeacher = true, brief = true }: { c: ClassItem; teacher?: Teacher; showTeacher?: boolean; brief?: boolean }) {
  const p = usePlayer();
  const prefs = usePrefs();
  const heard = !!prefs.heard?.[c.id];
  const saved = prefs.saved.includes(c.id);
  const [open, setOpen] = useState(false);
  const mine = p.cls?.id === c.id;
  const active = mine && p.playing;
  const elsewhere = c.kind === 'video' || !!c.spotify;
  const act = () => (elsewhere ? go('/class/' + encodeURIComponent(c.id)) : p.toggle(c));
  const at = mine ? p.time : prefs.positions[c.id]?.[0] || 0;
  const length = (mine && p.duration) || c.durationSec;
  const row = (
    <div className={'row crow' + (mine ? ' on' : '')}>
      {/* The teacher's photo and name open their page. The title and everything else plays the class. */}
      {showTeacher && <a className="crow-who" href={'#/teacher/' + c.teacherId} aria-label={(teacher?.name || 'Teacher') + ': open their page'}><Avatar t={teacher} size={44} /></a>}
      <div className="row-text" onClick={act}>
        <span className="row-title">{c.title}</span>
        {(showTeacher || c.topic) && <span className="row-meta">{showTeacher && teacher && <a href={'#/teacher/' + c.teacherId} onClick={(e) => e.stopPropagation()}>{teacher.name}</a>}{showTeacher && teacher && c.topic ? ' · ' : ''}{c.topic}</span>}
        <span className="crow-badges"><Badge c={c} date />{heard && <b className="row-heard">✓ {c.kind === 'video' ? 'Watched' : 'Heard'}</b>}{c.film && <span className="row-meta">Sound only</span>}</span>
        {at > 0 && length > 0 && !heard && <span className="crow-bar"><i style={{ width: `${Math.min(100, (at / length) * 100)}%` }} /></span>}
      </div>
      <button className={'crow-save' + (saved ? ' on' : '')} aria-pressed={saved} aria-label={(saved ? 'Saved to Kol SCA: ' : 'Save to Kol SCA: ') + c.title} title={saved ? 'Saved to Kol SCA' : 'Save to Kol SCA'} onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })}><ISave size={22} fill={saved ? 'currentColor' : 'none'} /></button>
      <button className="crow-play" onClick={act} aria-label={(active ? 'Pause ' : elsewhere ? 'Open ' : 'Play ') + c.title}>{active ? <IPause size={18} /> : <IPlay size={18} />}</button>
    </div>
  );
  if (!brief || !c.summary) return row;
  // The AI summary sits under the class, always labelled, and opens out when tapped.
  return (
    <div className="row-box">
      {row}
      <button className={'row-sum' + (open ? ' open' : '')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="row-sum-text"><span className="ai-tag">AI summary</span>{c.summary}</span>
        <span className="row-sum-more">{open ? 'Show less' : 'Read more'}</span>
      </button>
    </div>
  );
}

// A detail locked with the community code. Shows the real value once the right code is saved on this phone.
export function useUnlocked(blob: string) {
  const { code } = usePrefs();
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!blob || !code) { setValue(null); return; }
    unlock(blob, code).then((v) => live && setValue(v));
    return () => { live = false; };
  }, [blob, code]);
  return value;
}

export function CodeBox({ data, what }: { data: AppData; what: string }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const sample = data.schedule.weekly.map((w) => w.lockedAddress || w.lockedZoom).find(Boolean) || data.resources.map((r) => r.lockedPhone).find(Boolean) || '';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sample) return;
    const ok = await unlock(sample, text);
    if (ok === null) setMsg('That code didn’t work. Check the code from the SCA office and try again.');
    else setPrefs({ code: text.trim().toLowerCase() });
  };
  return (
    <form className="codebox" onSubmit={submit}>
      <label htmlFor="vm-code">Enter the community code to see {what}</label>
      <div className="codebox-row">
        <input id="vm-code" value={text} onChange={(e) => { setText(e.target.value); setMsg(''); }} autoComplete="off" autoCapitalize="none" placeholder="Code" />
        <button className="btn small" disabled={!text.trim()}>Unlock</button>
      </div>
      {msg && <div className="codebox-msg" role="alert">{msg}</div>}
    </form>
  );
}

export function erubLabel(e: Erub) {
  if (!e.fresh) return { text: 'Not yet checked this week', good: false };
  if (e.status === 'up') return { text: 'UP', good: true };
  if (e.status === 'down') return { text: 'DOWN', good: false };
  if (e.status === 'checked') return { text: 'CHECKED', good: true };
  return { text: 'Not yet checked this week', good: false };
}

export function ErubCard({ erub, compact = false }: { erub: Erub[]; compact?: boolean }) {
  return (
    <div className={compact ? 'erub compact' : 'erub'}>
      {!compact && <div className="erub-head"><span className="label">ERUB STATUS</span><span className="muted small">Checked every Friday</span></div>}
      <div className="erub-grid">
        {erub.map((e) => {
          const l = erubLabel(e);
          return (
            <a key={e.id} className="erub-item" href={e.url} target="_blank" rel="noreferrer">
              <span className="erub-name"><span className={'dot' + (l.good ? ' good' : e.fresh ? ' bad' : '')} />{compact ? e.name : e.short}{e.fresh ? ` · ${l.text}` : ''}</span>
              <span className="muted small">{e.fresh && e.date ? `Checked ${new Date(e.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' })}` : l.text}</span>
            </a>
          );
        })}
      </div>
      <div className="muted tiny">In severe weather do not rely on the erub. Tap to confirm on the erub’s own site.</div>
    </div>
  );
}

// A written piece (PDF). It opens in the app's own reader, over the screen you are on. One the site has no copy of
// (it could not be fetched when the site was built) still opens from where it lives, in a new tab.
export function DocRow({ d, teacher }: { d: Doc; teacher?: Teacher }) {
  const inner = <>
    <span className="row-play doc-mark">PDF</span>
    <span className="row-text"><span className="row-title">{d.title}</span><span className="row-meta">{[teacher?.name, 'To read', d.date && when(d.date + 'T12:00:00Z')].filter(Boolean).join(' · ')}</span></span>
  </>;
  if (!d.file) return <a className="row doc" href={d.url} target="_blank" rel="noreferrer">{inner}</a>;
  return <button className="row doc" onClick={() => openDoc({ title: d.title, by: teacher?.name, file: d.file!, url: d.url })}>{inner}</button>;
}

// The build someone is running, small and out of the way: the first thing to ask for when something looks out of date.
declare const __BUILD__: string;
export function Version() {
  const v = typeof __BUILD__ === 'string' ? __BUILD__ : '';
  return v ? <p className="version">Kol SCA version {v}</p> : null;
}
