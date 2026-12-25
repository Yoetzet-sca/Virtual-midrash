import { matches } from '../search';
import { useEffect, useState } from 'react';
import type { AppData } from '../types';
import { usePrefs, setPrefs, toggleIn } from '../store';
import { Avatar } from '../ui';

// The SCA intro animation plays in full the first time the app is opened, and only then.
export function Splash({ onDone }: { onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 5400); return () => clearTimeout(t); }, [onDone]);
  return (
    <button className="splash" onClick={onDone} aria-label="Continue">
      <img src="./brand/intro.webp" alt="Sephardic Community Alliance" />
      <b>Kol SCA</b><span>Learn Torah, anytime, anywhere</span>
    </button>
  );
}

export function Welcome({ data, onDone }: { data: AppData; onDone: () => void }) {
  const prefs = usePrefs();
  const n = prefs.topics.length + prefs.following.length;
  const [all, setAll] = useState(false);
  const [find, setFind] = useState(''); // the full list is long; start with the most recent teachers
  // While the search box has the keyboard up, the Start button steps aside: on a phone the keyboard and the button
  // together left room for one row of teachers.
  const [typing, setTyping] = useState(false);
  // The surer sign on a phone is the screen itself getting shorter when the keyboard comes up (on Android the search
  // box can lose "focus" while the keyboard is still open, which brought the button back).
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    let tallest = Math.max(vv?.height || 0, window.innerHeight);
    const look = () => { const h = Math.min(vv?.height || window.innerHeight, window.innerHeight); tallest = Math.max(tallest, h); setKeyboard(h < tallest - 140); };
    vv?.addEventListener('resize', look); addEventListener('resize', look);
    return () => { vv?.removeEventListener('resize', look); removeEventListener('resize', look); };
  }, []);
  // Whoever posted most recently comes first; teachers with nothing posted yet go last, by name.
  const latest = new Map<string, string>();
  for (const c of data.classes) if ((latest.get(c.teacherId) || '') < c.date) latest.set(c.teacherId, c.date);
  const teachers = [...data.teachers].sort((a, b) => (latest.get(b.id) || '').localeCompare(latest.get(a.id) || '') || a.name.localeCompare(b.name));
  return (
    <div className={'welcome' + (typing || keyboard ? ' typing' : '')}>
      <div className="welcome-scroll">
        <div className="welcome-top"><img className="sca-logo" src="./brand/sca-logo-white.png" alt="Sephardic Community Alliance" /><span className="grow" /><button className="skip" onClick={onDone}>Skip</button></div>
        <div><h1 className="huge">What should your feed put first?</h1><p className="muted">Choose what you want up front. Everything else is still there, just further along.</p></div>
        <div className="label">TOPICS TO PUT FIRST</div>
        <div className="chips wrap">{data.topics.map((t) => <button key={t} className={'chip pick' + (prefs.topics.includes(t) ? ' on' : '')} aria-pressed={prefs.topics.includes(t)} onClick={() => setPrefs({ topics: toggleIn(prefs.topics, t) })}>{t}</button>)}</div>
        <div><div className="label">TEACHERS TO PUT FIRST</div><p className="muted small order-note">Listed by most recent class posted.</p></div>
        <label className="search"><span className="sr">Find a teacher</span><input type="search" value={find} onChange={(e) => setFind(e.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTimeout(() => setTyping(false), 250)} enterKeyHint="search" onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} placeholder={`Find a teacher (${teachers.length})`} /></label>
        {find.trim() && !teachers.some((t) => matches(find, t.name)) && <p className="muted small">No teacher by that name.</p>}
        <div className="people grid">{(find.trim() ? teachers.filter((t) => matches(find, t.name)) : all ? teachers : teachers.slice(0, 16)).map((t) => (
          <button key={t.id} className={'person' + (prefs.following.includes(t.id) ? ' on' : '')} aria-pressed={prefs.following.includes(t.id)} onClick={() => setPrefs({ following: toggleIn(prefs.following, t.id) })}><Avatar t={t} /><span>{t.name}</span></button>
        ))}</div>
        {!all && !find.trim() && teachers.length > 16 && <button className="btn wide ghost" onClick={() => setAll(true)}>Show all {teachers.length} teachers</button>}
      </div>
      <div className="welcome-foot"><button className="btn wide" onClick={onDone}>{n ? `Start learning (${n} picked)` : 'Start learning'}</button><span className="muted small">No sign-up. Your picks stay on this device.</span></div>
    </div>
  );
}
