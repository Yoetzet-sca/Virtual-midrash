// The computer layout: a menu down the left, classes to browse in the middle, and one player bar along the bottom.
// Phones and upright tablets keep the swiping feed; this takes over on a window about 900px wide or more.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, ClassItem, Teacher } from '../types';
import { usePrefs, setPrefs, toggleIn, learn, markHeard } from '../store';
import { usePlayer } from '../player';
import { Avatar, erubLabel, go } from '../ui';
import { classShare, clock, matchesTopic, minutes, newFromFollowed, rank, shareLink, sized, when, findClasses, classesNaming, perashaNow } from '../util';
import { matches } from '../search';
import { ICal, IHeart, IHome, IPause, IPeople, IPlay, ISave, ISaved, ISearch, IShare, IInfo, IGift } from '../icons';

export function useWide() {
  const q = '(min-width: 900px)';
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return wide;
}

const MENU = [
  { id: '', label: 'Home', icon: IHome },
  { id: 'explore', label: 'Search & teachers', icon: ISearch },
  { id: 'saved', label: 'Your classes', icon: ISaved },
  { id: 'week', label: 'This week', icon: ICal },
  { id: 'resources', label: 'Community resources', icon: IPeople },
  { id: 'give', label: 'Give', icon: IGift },
];

export function Sidebar({ data, tab }: { data: AppData; tab: string }) {
  const prefs = usePrefs();
  const fresh = newFromFollowed(data, prefs).length;
  const erubUp = data.erub.filter((e) => e.fresh && erubLabel(e).good);
  const followed = data.teachers.filter((t) => prefs.following.includes(t.id));
  return (
    <aside className="d-side">
      <a className="d-brand" href="#/"><span className="mark"><img src="./brand/vm-mark.png" alt="" /></span><span><strong>Kol SCA</strong><small>Sephardic Community Alliance</small></span></a>
      <nav className="d-menu" aria-label="Main">
        {MENU.map((m) => (
          <a key={m.id} href={'#/' + m.id} className={m.id === tab ? 'on' : ''} aria-current={m.id === tab ? 'page' : undefined}>
            <m.icon size={20} />{m.label}{m.id === 'saved' && fresh > 0 && <span className="d-count">{fresh > 9 ? '9+' : fresh}</span>}
          </a>
        ))}
      </nav>
      {followed.length > 0 && <>
        <div className="label d-side-label">FOLLOWING</div>
        <div className="d-follows">{followed.map((t) => <a key={t.id} href={'#/teacher/' + t.id}><Avatar t={t} size={30} /><span>{t.name}</span></a>)}</div>
      </>}
      <span className="grow" />
      {erubUp.length > 0 && <a className="erub-pill d-erub" href="#/week"><span className="dot good" />ERUB {erubUp.length === data.erub.length ? 'UP' : erubUp[0].short.toUpperCase() + ' UP'}</a>}
      <a className="muted tiny" href="#/privacy">Privacy</a>
    </aside>
  );
}

// One class as a tile. The picture plays it (or opens a video); the title opens everything about it.
function Tile({ c, t }: { c: ClassItem; t?: Teacher }) {
  const p = usePlayer();
  const prefs = usePrefs();
  const mine = p.cls?.id === c.id;
  const playing = mine && p.playing;
  const isVideo = c.kind === 'video';
  const open = '#/class/' + encodeURIComponent(c.id);
  const at = prefs.positions[c.id]?.[0];
  return (
    <article className={'d-tile' + (mine ? ' on' : '')}>
      <button className={'d-thumb' + (isVideo && c.image ? ' pic' : '')} onClick={() => (isVideo ? go(open.slice(1)) : p.toggle(c))} aria-label={(playing ? 'Pause ' : isVideo ? 'Watch ' : 'Play ') + c.title}>
        {isVideo && c.image ? <img src={sized(c.image, 500)} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Avatar t={t} size={84} />}
        <span className="d-thumb-play">{playing ? <IPause size={22} /> : <IPlay size={22} />}</span>
        <span className="d-thumb-tags">
          {prefs.heard?.[c.id] && <span className="tag heard">✓ {isVideo ? 'WATCHED' : 'HEARD'}</span>}
          {!prefs.heard?.[c.id] && at ? <span className="tag new">CONTINUE · {clock(at)}</span> : null}
          {c.instagram ? <span className="tag">INSTAGRAM</span> : isVideo ? <span className="tag">VIDEO</span> : null}
          {c.durationSec > 0 && <span className="tag">{minutes(c.durationSec).toUpperCase()}</span>}
        </span>
      </button>
      <a className="d-tile-title" href={open}>{c.title}</a>
      <div className="d-tile-meta"><a href={'#/teacher/' + c.teacherId}>{t?.name}</a>{[c.topic, when(c.date)].filter(Boolean).map((x) => ' · ' + x).join('')}</div>
    </article>
  );
}

function Grid({ list, teacher, step = 24 }: { list: ClassItem[]; teacher: (id: string) => Teacher | undefined; step?: number }) {
  const [n, setN] = useState(step);
  useEffect(() => setN(step), [list, step]);
  return <>
    <div className="d-grid">{list.slice(0, n).map((c) => <Tile key={c.id} c={c} t={teacher(c.teacherId)} />)}</div>
    {list.length > n && <button className="btn ghost d-more" onClick={() => setN(n + step * 2)}>Show more</button>}
  </>;
}

// The same timely shortcuts the phone feed has: this week's parasha, a holiday coming up, today's daf.
function useTimely(data: AppData) {
  return useMemo(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const sc = data.shortcuts;
    const daf = sc?.daf[key];
    const days = sc?.holiday ? (new Date(sc.holiday.date + 'T12:00:00').getTime() - now.getTime()) / 86400000 : 99;
    const ids = (list: ClassItem[]) => new Set(list.map((c) => c.id));
    const week = perashaNow(data, now);
    return ([
      week && { id: 'wk:perasha', label: `Parasha: ${week.name}`, ids: ids(week.search.flatMap((x) => classesNaming(data, x))) },
      sc?.holiday && days <= 42 && { id: 'wk:holiday', label: sc.holiday.name, ids: ids((sc.holiday.search || [sc.holiday.name]).flatMap((x) => classesNaming(data, x))) },
      daf && { id: 'wk:daf', label: `Today’s daf: ${daf.tractate} ${daf.page}`, ids: ids(findClasses(data, `${daf.tractate} ${daf.page}`).filter((c) => matches(`${daf.tractate} ${daf.page}`, c.title))) },
    ].filter(Boolean) as { id: string; label: string; ids: Set<string> }[]).filter((x) => x.ids.size > 0);
  }, [data]);
}

export function DesktopHome({ data, topic, setTopic }: { data: AppData; topic: string; setTopic: (t: string) => void }) {
  const prefs = usePrefs();
  const timely = useTimely(data);
  const [typed, setTyped] = useState(topic.startsWith('q:') ? topic.slice(2) : '');
  const teacher = useMemo(() => { const m = new Map(data.teachers.map((t) => [t.id, t])); return (id: string) => m.get(id); }, [data.teachers]);
  // The order is worked out when the page opens (and when the archive arrives), not on every tap, so tiles stay put.
  const ranked = useMemo(() => rank(data, prefs).filter((c) => !prefs.hidden.includes(c.teacherId)), [data, prefs.hidden, prefs.following.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const labelOf = (id: string) => (id === 'my:following' ? 'Following' : id.startsWith('q:') ? `“${id.slice(2)}”` : timely.find((x) => x.id === id)?.label || id);
  const chips = ['For You', ...(prefs.following.length ? ['my:following'] : []), ...(topic.startsWith('q:') ? [topic] : []), ...timely.map((x) => x.id), ...data.topics];
  const list = useMemo(() => {
    if (topic.startsWith('q:')) return findClasses(data, topic.slice(2)).filter((c) => !prefs.hidden.includes(c.teacherId));
    if (topic === 'my:following') return ranked.filter((c) => prefs.following.includes(c.teacherId)).sort((a, b) => b.date.localeCompare(a.date));
    const special = timely.find((x) => x.id === topic);
    if (special) return ranked.filter((c) => special.ids.has(c.id));
    return topic === 'For You' ? ranked : ranked.filter((c) => matchesTopic(c.topic, topic));
  }, [data, ranked, topic, timely, prefs.hidden, prefs.following]);

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const dedication = data.schedule.notices.find((x) => x.date === todayKey && x.dedication)?.dedication;
  const home = topic === 'For You';
  const going = home ? Object.entries(prefs.positions).sort((a, b) => b[1][1] - a[1][1]).map(([id]) => data.classes.find((c) => c.id === id)).filter(Boolean).slice(0, 4) as ClassItem[] : [];
  const fresh = home ? newFromFollowed(data, prefs).slice(0, 8) : [];
  // Teachers in the order they last posted.
  const people = useMemo(() => { const seen = new Set<string>(); const out: Teacher[] = []; for (const c of data.classes) { if (seen.has(c.teacherId)) continue; seen.add(c.teacherId); const t = teacher(c.teacherId); if (t && !prefs.hidden.includes(t.id)) out.push(t); if (out.length >= 14) break; } return out; }, [data.classes, teacher, prefs.hidden]);
  const skip = new Set([...going, ...fresh].map((c) => c.id));

  return (
    <div className="d-home">
      <form className="d-search" role="search" onSubmit={(e) => { e.preventDefault(); const q = typed.trim(); setTopic(q ? 'q:' + q : 'For You'); }}>
        <ISearch size={20} />
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search classes, teachers, topics…" aria-label="Search classes" />
        {typed && <button type="button" className="textlink" onClick={() => { setTyped(''); if (topic.startsWith('q:')) setTopic('For You'); }}>Clear</button>}
      </form>
      {dedication && <a className="ded d-ded" href="#/give"><span>Today’s learning is dedicated</span><b>{dedication}</b></a>}
      <div className="chips wrap">{chips.map((t) => <button key={t} className={'chip' + (t === topic ? ' on' : '')} aria-pressed={t === topic} onClick={() => { setTopic(t); if (!t.startsWith('q:')) setTyped(''); }}>{labelOf(t)}</button>)}</div>

      {going.length > 0 && <section><h2 className="d-h">Pick up where you left off</h2><div className="d-grid">{going.map((c) => <Tile key={c.id} c={c} t={teacher(c.teacherId)} />)}</div></section>}
      {fresh.length > 0 && <section><h2 className="d-h">New from teachers you follow</h2><div className="d-grid">{fresh.map((c) => <Tile key={c.id} c={c} t={teacher(c.teacherId)} />)}</div></section>}
      {home && <section>
        <div className="spread"><h2 className="d-h">Teachers</h2><a className="textlink" href="#/explore">See all {data.teachers.length}</a></div>
        <div className="d-people">{people.map((t) => <a key={t.id} href={'#/teacher/' + t.id}><Avatar t={t} size={76} /><span>{t.name}</span></a>)}</div>
      </section>}
      <section>
        <h2 className="d-h">{home ? 'For you' : labelOf(topic)}{!home && <small> · {list.length.toLocaleString()} {list.length === 1 ? 'class' : 'classes'}</small>}</h2>
        {list.length === 0
          ? <p className="muted">{topic === 'my:following' ? 'You are not following anyone yet. Open a teacher and press Follow.' : `Nothing for ${labelOf(topic)} right now.`}{!!data.older && ' Older classes are still loading…'}</p>
          : <Grid list={home ? list.filter((c) => !skip.has(c.id)) : list} teacher={teacher} />}
      </section>
    </div>
  );
}

// Everything about one class, opened over the page: the video itself, the summary, its parts, and what to do with it.
export function ClassPanel({ data, id, onClose }: { data: AppData; id: string; onClose: () => void }) {
  const p = usePlayer();
  const prefs = usePrefs();
  const [note, setNote] = useState('');
  const c = data.classes.find((x) => x.id === id);
  const frame = useRef<HTMLIFrameElement>(null);
  const isTube = !!c?.youtubeId;
  // A video takes over from whatever was playing in the bar. When YouTube says it reached the end, it counts as watched.
  useEffect(() => { if (c && c.kind === 'video') p.pause(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isTube) return;
    const on = (e: MessageEvent) => {
      if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin) || typeof e.data !== 'string') return;
      try { if (JSON.parse(e.data)?.info?.playerState === 0) markHeard(id); } catch { /* not a player message */ }
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, [id, isTube]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  if (!c) return (
    <div className="d-back" onClick={onClose}><div className="d-panel" role="dialog" onClick={(e) => e.stopPropagation()}>
      <h2>{data.older ? 'Finding that class…' : 'That class is no longer here'}</h2>
      {!data.older && <p className="muted">The teacher may have removed it.</p>}
      <button className="btn ghost" onClick={onClose}>Close</button>
    </div></div>
  );
  const t = data.teachers.find((x) => x.id === c.teacherId);
  const mine = p.cls?.id === c.id;
  const following = prefs.following.includes(c.teacherId);
  const liked = prefs.liked.includes(c.id);
  const saved = prefs.saved.includes(c.id);
  const heard = !!prefs.heard?.[c.id];
  const more = data.classes.filter((x) => x.teacherId === c.teacherId && x.id !== c.id).slice(0, 6);
  const word = c.kind === 'video' ? 'watched' : 'heard';
  return (
    <div className="d-back" onClick={onClose}>
      <div className={'d-panel' + (c.instagram ? ' narrow' : '')} role="dialog" aria-label={c.title} onClick={(e) => e.stopPropagation()}>
        <button className="d-x" onClick={onClose} aria-label="Close">×</button>
        {isTube && <div className="d-video"><iframe ref={frame} title={c.title} src={`https://www.youtube-nocookie.com/embed/${c.youtubeId}?autoplay=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
          onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')} /></div>}
        {c.instagram && <div className="d-insta"><iframe title={c.title} src={`https://www.instagram.com/reel/${c.instagram}/embed/`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen scrolling="yes" /></div>}
        <div className="d-panel-body">
          <div className="tags">
            {heard && <span className="tag heard">✓ {word.toUpperCase()}</span>}
            {c.instagram ? <span className="tag">INSTAGRAM VIDEO</span> : c.kind === 'video' ? <span className="tag">VIDEO</span> : null}
            {c.film && <span className="tag">SOUND ONLY</span>}
            {c.topic && <span className="tag">{c.topic.toUpperCase()}</span>}
            {c.durationSec > 0 && <span className="tag">{minutes(c.durationSec).toUpperCase()}</span>}
          </div>
          <h2>{c.title}</h2>
          <div className="d-by">
            <a href={'#/teacher/' + c.teacherId} className="d-by-who"><Avatar t={t} size={44} /><span><b>{t?.name}</b><small>Uploaded {new Date(c.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</small></span></a>
            <button className={'follow' + (following ? ' on' : '')} aria-pressed={following} onClick={() => setPrefs({ following: toggleIn(prefs.following, c.teacherId) })}>{following ? 'Following' : '+ Follow'}</button>
          </div>
          <div className="d-acts">
            {c.kind === 'audio' && <button className="btn" onClick={() => p.toggle(c)}>{mine && p.playing ? <><IPause size={18} /> Pause</> : <><IPlay size={18} /> {prefs.positions[c.id] && !mine ? 'Continue' : 'Play'}</>}</button>}
            <button className={'d-act' + (liked ? ' hot' : '')} aria-pressed={liked} onClick={() => { if (!liked) learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 3); setPrefs({ liked: toggleIn(prefs.liked, c.id) }); }}><IHeart size={20} fill={liked ? 'currentColor' : 'none'} />{liked ? 'Liked' : 'Like'}</button>
            <button className="d-act" aria-pressed={saved} onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })}><ISave size={20} fill={saved ? 'currentColor' : 'none'} />{saved ? 'Saved' : 'Save'}</button>
            <button className="d-act" onClick={async () => { const r = await shareLink(`${c.title} — ${t?.name}`, classShare(c)); if (r === 'copied') { setNote('Link copied'); setTimeout(() => setNote(''), 2200); } }}><IShare size={20} />{note || 'Share'}</button>
            <button className="d-act" onClick={() => markHeard(c.id, !heard)}>{heard ? `✓ ${word[0].toUpperCase() + word.slice(1)} · clear` : `Mark as ${word}`}</button>
            {c.instagram && <a className="d-act" href={c.link} target="_blank" rel="noreferrer">Open in Instagram</a>}
          </div>
          {mine && p.error && <div className="card-error" role="alert">{p.error}</div>}
          {c.summary && <p className="answer-sum flush"><span className="ai-tag">AI summary</span> {c.summary}</p>}
          {c.kind === 'audio' && (c.chapters || []).length > 0 && <>
            <div className="label">JUMP TO A PART</div>
            <div className="d-parts">{c.chapters!.map(([at, title]) => <button key={at} className="part" onClick={() => p.play(c, at)}><IPlay size={12} /><b>{clock(at)}</b><span>{title}</span></button>)}</div>
          </>}
          {more.length > 0 && <>
            <div className="label">MORE FROM {t?.name.toUpperCase()}</div>
            <div className="d-morelist">{more.map((x) => <a key={x.id} href={'#/class/' + encodeURIComponent(x.id)}><b>{x.title}</b><span className="muted small">{[x.kind === 'video' ? 'Video' : '', x.topic, when(x.date), minutes(x.durationSec)].filter(Boolean).join(' · ')}</span></a>)}</div>
          </>}
        </div>
      </div>
    </div>
  );
}

// The bar along the bottom: whatever is playing, wherever you are in the app.
export function PlayerBar({ data }: { data: AppData }) {
  const p = usePlayer();
  const prefs = usePrefs();
  // The space bar plays and pauses, as it does everywhere else on a computer.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || !p.cls || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName) || el.isContentEditable) return;
      e.preventDefault(); p.toggle(p.cls);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [p]);
  const c = p.cls;
  if (!c) return <footer className="d-bar empty"><span className="muted">Pick a class to start listening.</span></footer>;
  const t = data.teachers.find((x) => x.id === c.teacherId);
  const liked = prefs.liked.includes(c.id);
  const saved = prefs.saved.includes(c.id);
  const length = p.duration || c.durationSec;
  return (
    <footer className="d-bar">
      <a className="d-bar-what" href={'#/class/' + encodeURIComponent(c.id)}><Avatar t={t} size={48} /><span><b>{c.title}</b><small>{t?.name}</small></span></a>
      <div className="d-bar-mid">
        <div className="d-bar-btns">
          <button onClick={() => p.skip(-15)} aria-label="Back 15 seconds">−15</button>
          <button className="d-bar-play" onClick={() => p.toggle(c)} aria-label={p.playing ? 'Pause' : 'Play'}>{p.playing ? <IPause size={22} /> : <IPlay size={22} />}</button>
          <button onClick={() => p.skip(30)} aria-label="Forward 30 seconds">+30</button>
        </div>
        <div className="d-bar-line">
          <span>{clock(p.time)}</span>
          <input type="range" aria-label="Position in class" min={0} max={Math.max(1, Math.floor(length))} value={Math.floor(p.time)} onChange={(e) => p.seek(Number(e.target.value))} />
          <span>{length ? clock(length) : ''}</span>
        </div>
      </div>
      <div className="d-bar-side">
        <span className="d-speed" role="group" aria-label="Speed">
          <button onClick={() => p.setSpeed(p.rate - 0.1)} disabled={p.rate <= 0.5} aria-label="Slower">−</button>
          <b aria-live="polite">{p.rate}×</b>
          <button onClick={() => p.setSpeed(p.rate + 0.1)} disabled={p.rate >= 3} aria-label="Faster">+</button>
        </span>
        <button className={liked ? 'hot' : ''} aria-pressed={liked} aria-label={liked ? 'Liked' : 'Like'} onClick={() => { if (!liked) learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 3); setPrefs({ liked: toggleIn(prefs.liked, c.id) }); }}><IHeart size={20} fill={liked ? 'currentColor' : 'none'} /></button>
        <button aria-pressed={saved} aria-label={saved ? 'Saved' : 'Save'} onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })}><ISave size={20} fill={saved ? 'currentColor' : 'none'} /></button>
        <a href={'#/class/' + encodeURIComponent(c.id)} aria-label="About this class"><IInfo size={20} /></a>
      </div>
      {p.error && <div className="d-bar-error" role="alert">{p.error}</div>}
    </footer>
  );
}
