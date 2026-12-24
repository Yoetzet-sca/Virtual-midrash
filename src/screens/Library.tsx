import type { AppData, ClassItem } from '../types';
import { useEffect, useState } from 'react';
import { usePrefs, setPrefs, toggleIn, savePosition, markHeard } from '../store';
import { usePlayer } from '../player';
import { Avatar, ClassRow, Version } from '../ui';
import { clock, newFromFollowed } from '../util';

// Everything this person has set aside or is in the middle of. Stored on this phone only.
export function Library({ data }: { data: AppData }) {
  const prefs = usePrefs();
  const player = usePlayer();
  const [ask, setAsk] = useState(false);
  // What's new is worked out once on opening; leaving the screen marks it as seen.
  const [fresh] = useState(() => newFromFollowed(data, prefs));
  useEffect(() => () => setPrefs({ seenAt: new Date().toISOString() }), []);
  const people = (ids: string[]) => data.teachers.filter((t) => ids.includes(t.id));
  const byId = new Map(data.classes.map((c) => [c.id, c]));
  const pick = (ids: string[]) => ids.map((id) => byId.get(id)).filter(Boolean) as ClassItem[];
  const teacher = (id: string) => data.teachers.find((t) => t.id === id);
  // A class marked heard is in the Heard list; playing it again does not also put it back under Continue Listening.
  const inProgress = pick(Object.entries(prefs.positions).filter((e) => !prefs.heard?.[e[0]]).sort((a, b) => b[1][1] - a[1][1]).map((e) => e[0]));
  const saved = pick([...prefs.saved].reverse());
  const liked = pick([...prefs.liked].reverse());
  // Finished classes, most recent first (the newest 40 are listed).
  const heard = pick(Object.entries(prefs.heard || {}).sort((a, b) => b[1] - a[1]).map((e) => e[0])).slice(0, 40);
  // Taking a class off a list. A class that is playing is paused first, or the player would put its place straight back.
  const forget = (c: ClassItem) => { if (player.cls?.id === c.id) player.pause(); setTimeout(() => savePosition(c.id, null), 60); };
  // These lists are in the order you used them, not by the classes' dates, and each says so.
  const Section = ({ title, list, empty, note, remove, order }: { title: string; list: ClassItem[]; empty: string; note?: (c: ClassItem) => string; remove?: (c: ClassItem) => void; order?: string }) => (
    <>
      <div className="label">{title}</div>
      {order && list.length > 1 && <p className="muted tiny sortnote">{order}</p>}
      {list.length === 0 ? <p className="muted small">{empty}</p> : (
        <div className="rows">{list.map((c) => <div key={c.id} className={note || remove ? 'rowbox' : ''}><ClassRow c={c} teacher={teacher(c.teacherId)} />{(note || remove) && <div className="rowfoot"><span>{note ? note(c) : ''}</span>{remove && <button className="row-remove" onClick={() => remove(c)} aria-label={'Remove ' + c.title + ' from this list'}>Remove</button>}</div>}</div>)}</div>
      )}
    </>
  );
  return (
    <div className="page">
      <div className="head"><div><h1>My Classes</h1><p className="muted">Kept on this device</p></div><img className="sca" src="./brand/sca-icon-white.png" alt="Sephardic Community Alliance" /></div>
      {prefs.following.length > 0 && <Section title="NEW FROM TEACHERS YOU FOLLOW" list={fresh} empty="Nothing new since you last looked. New classes from teachers you follow will show here." />}
      <Section order="Most recently listened first" title="CONTINUE LISTENING" list={inProgress} empty="Classes you start and don’t finish will wait for you here." note={(c) => `Continue · ${clock(prefs.positions[c.id][0])}`} remove={forget} />
      <Section order="Most recently saved first" title="SAVED" list={saved} empty="Press Save (the bookmark) on a class to keep it here." remove={(c) => setPrefs({ saved: prefs.saved.filter((x) => x !== c.id) })} />
      {heard.length > 0 && <Section order="Most recently finished first" title={`HEARD · ${Object.keys(prefs.heard || {}).length}`} list={heard} empty="" remove={(c) => markHeard(c.id, false)} />}
      <Section order="Most recently liked first" title="LIKED" list={liked} empty="Classes you like show up here." remove={(c) => setPrefs({ liked: prefs.liked.filter((x) => x !== c.id) })} />

      <h2 className="sub">Your preferences</h2>
      <div className="label">TOPICS YOU PICKED</div>
      <div className="chips wrap">{data.topics.map((t) => <button key={t} className={'chip pick' + (prefs.topics.includes(t) ? ' on' : '')} aria-pressed={prefs.topics.includes(t)} onClick={() => setPrefs({ topics: toggleIn(prefs.topics, t) })}>{t}</button>)}</div>

      <div className="label">TEACHERS YOU FOLLOW</div>
      {prefs.following.length === 0 ? <p className="muted small">You’re not following anyone yet.</p> : people(prefs.following).map((t) => (
        <div className="pref" key={t.id}><a href={'#/teacher/' + t.id}><Avatar t={t} size={44} /><b>{t.name}</b></a><button className="btn small ghost" onClick={() => setPrefs({ following: prefs.following.filter((x) => x !== t.id) })}>Unfollow</button></div>
      ))}

      <div className="label">HIDDEN FROM YOUR FEED</div>
      {prefs.hidden.length === 0 ? <p className="muted small">No hidden teachers. To hide one, open the teacher’s page and choose “Hide from my feed”.</p> : people(prefs.hidden).map((t) => (
        <div className="pref" key={t.id}><a href={'#/teacher/' + t.id}><Avatar t={t} size={44} /><b>{t.name}</b></a><button className="btn small" onClick={() => setPrefs({ hidden: prefs.hidden.filter((x) => x !== t.id) })}>Show again</button></div>
      ))}

      <div className="label">START FRESH</div>
      <div className="two">
        <button className="btn small ghost" disabled={!prefs.liked.length} onClick={() => setPrefs({ liked: [] })}>Clear liked</button>
        <button className="btn small ghost" disabled={!prefs.saved.length} onClick={() => setPrefs({ saved: [] })}>Clear saved</button>
      </div>
      <button className="btn small ghost" onClick={() => setPrefs({ onboarded: false })}>Choose topics and teachers again</button>
      {ask
        ? <div className="notice"><p>Reset everything on this device? This clears your topics, follows, hidden teachers, likes, saved classes and your place in each class. It can’t be undone.</p>
            <div className="two" style={{ marginTop: 10 }}><button className="btn small" onClick={() => { setPrefs({ topics: [], following: [], hidden: [], liked: [], saved: [], positions: {}, learned: {}, onboarded: false }); setAsk(false); }}>Yes, reset</button><button className="btn small ghost" onClick={() => setAsk(false)}>Cancel</button></div></div>
        : <button className="textlink" onClick={() => setAsk(true)}>Reset everything</button>}
      <p className="muted small only-phone" style={{ marginTop: 18 }}><a href="#/privacy">Privacy &amp; terms</a></p>
      <Version />
    </div>
  );
}
